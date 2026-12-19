#!/usr/bin/env python3
"""Convert and verify MikroTik RouterOS v7 compatible classic Docker v1.2 image tarballs.

Modern Docker / Buildx `--output type=docker` exports OCI-hybrid archives with
`oci-layout`, `index.json`, and `blobs/sha256/...`, which RouterOS v7 container
import frequently rejects with `could not import` or `error getting layer file`.

This tool converts any single-arch Docker/OCI archive into a pure classic Docker
v1.2 tarball (`manifest.json`, `repositories`, `<config_sha256>.json`, and
uncompressed `<layer_id>/layer.tar` entries — zero `oci-layout`, zero
`index.json`, zero `blobs/sha256/`) and strictly verifies the resulting package.
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import io
import json
from pathlib import Path, PurePosixPath
import struct
import sys
import tarfile

ARCH_SPECS = {
    "amd64": {"docker_arch": "amd64", "variant": None, "elf_class": 2, "elf_machine": 62},
    "arm64": {"docker_arch": "arm64", "variant": None, "elf_class": 2, "elf_machine": 183},
    "armv7": {"docker_arch": "arm", "variant": "v7", "elf_class": 1, "elf_machine": 40},
}


class RouterOSTarError(ValueError):
    pass


def normalize_member_name(name: str) -> str:
    cleaned = name.strip()
    while cleaned.startswith("./"):
        cleaned = cleaned[2:]
    return cleaned.lstrip("/")


def read_member_bytes(tar: tarfile.TarFile, members_by_name: dict[str, tarfile.TarInfo], name: str) -> bytes:
    key = normalize_member_name(name)
    member = members_by_name.get(key)
    if member is None:
        raise RouterOSTarError(f"missing archive member: {key}")
    if member.issym() or member.islnk():
        target = normalize_member_name(
            PurePosixPath(key).parent.joinpath(member.linkname).as_posix()
            if not member.linkname.startswith("/")
            else member.linkname
        )
        member = members_by_name.get(target)
        if member is None:
            raise RouterOSTarError(f"broken archive link {key} -> {target}")
    extracted = tar.extractfile(member)
    if extracted is None:
        raise RouterOSTarError(f"archive member is not readable: {key}")
    return extracted.read()


def maybe_gunzip(data: bytes) -> bytes:
    if data[:2] == b"\x1f\x8b":
        return gzip.decompress(data)
    return data


def extract_single_image(input_tar: Path) -> tuple[dict, list[bytes], list[str]]:
    with tarfile.open(input_tar, "r:*") as tar:
        members = {normalize_member_name(m.name): m for m in tar.getmembers()}

        if "manifest.json" in members:
            manifest_list = json.loads(read_member_bytes(tar, members, "manifest.json").decode("utf-8"))
            if not isinstance(manifest_list, list) or len(manifest_list) != 1:
                raise RouterOSTarError("input archive must contain exactly one image in manifest.json")
            entry = manifest_list[0]
            config_bytes = read_member_bytes(tar, members, entry["Config"])
            config = json.loads(config_bytes.decode("utf-8"))
            raw_layers = [maybe_gunzip(read_member_bytes(tar, members, layer)) for layer in entry.get("Layers", [])]
            repo_tags = list(entry.get("RepoTags") or [])
            return config, raw_layers, repo_tags

        if "index.json" in members:
            index = json.loads(read_member_bytes(tar, members, "index.json").decode("utf-8"))
            manifests = index.get("manifests") or []
            if len(manifests) != 1:
                raise RouterOSTarError("OCI archive must contain exactly one manifest in index.json")
            manifest_digest = manifests[0]["digest"].split(":", 1)[1]
            img_manifest = json.loads(
                read_member_bytes(tar, members, f"blobs/sha256/{manifest_digest}").decode("utf-8")
            )
            config_digest = img_manifest["config"]["digest"].split(":", 1)[1]
            config = json.loads(
                read_member_bytes(tar, members, f"blobs/sha256/{config_digest}").decode("utf-8")
            )
            raw_layers = []
            for layer_desc in img_manifest.get("layers", []):
                layer_digest = layer_desc["digest"].split(":", 1)[1]
                raw_layers.append(maybe_gunzip(read_member_bytes(tar, members, f"blobs/sha256/{layer_digest}")))
            return config, raw_layers, []

        raise RouterOSTarError("input archive contains neither manifest.json nor index.json")


def add_bytes(tar: tarfile.TarFile, name: str, data: bytes, mode: int = 0o644) -> None:
    info = tarfile.TarInfo(name)
    info.size = len(data)
    info.mode = mode
    info.uid = 0
    info.gid = 0
    info.uname = "root"
    info.gname = "root"
    info.mtime = 0
    tar.addfile(info, io.BytesIO(data))


def add_dir(tar: tarfile.TarFile, name: str) -> None:
    info = tarfile.TarInfo(name)
    info.type = tarfile.DIRTYPE
    info.size = 0
    info.mode = 0o755
    info.uid = 0
    info.gid = 0
    info.uname = "root"
    info.gname = "root"
    info.mtime = 0
    tar.addfile(info)


def convert_to_classic_docker_tar(input_tar: Path, output_tar: Path, repo_tag: str) -> None:
    if ":" not in repo_tag:
        raise RouterOSTarError(f"repo_tag must include repository:tag, got {repo_tag}")
    repo_name, tag_name = repo_tag.rsplit(":", 1)
    if not repo_name or not tag_name:
        raise RouterOSTarError(f"invalid repo_tag: {repo_tag}")

    config, raw_layers, _ = extract_single_image(input_tar)
    if not raw_layers:
        raise RouterOSTarError("image contains no filesystem layers")

    diff_ids = [f"sha256:{hashlib.sha256(layer).hexdigest()}" for layer in raw_layers]
    config.setdefault("rootfs", {})
    config["rootfs"]["type"] = "layers"
    config["rootfs"]["diff_ids"] = diff_ids

    config_bytes = json.dumps(config, separators=(",", ":"), sort_keys=True).encode("utf-8")
    config_sha = hashlib.sha256(config_bytes).hexdigest()
    config_filename = f"{config_sha}.json"

    output_tar.parent.mkdir(parents=True, exist_ok=True)
    tmp_output = output_tar.with_suffix(output_tar.suffix + ".tmp")

    layer_paths: list[str] = []
    parent_id = ""
    with tarfile.open(tmp_output, "w", format=tarfile.USTAR_FORMAT) as out:
        add_bytes(out, config_filename, config_bytes, 0o644)

        for idx, (layer_bytes, diff_id) in enumerate(zip(raw_layers, diff_ids)):
            seed = f"{parent_id}\n{diff_id}\n{idx}".encode("utf-8")
            layer_id = hashlib.sha256(seed).hexdigest()
            add_dir(out, layer_id)
            add_bytes(out, f"{layer_id}/VERSION", b"1.0", 0o644)
            layer_meta: dict[str, object] = {
                "id": layer_id,
                "created": config.get("created", "1970-01-01T00:00:00Z"),
                "os": config.get("os", "linux"),
            }
            if parent_id:
                layer_meta["parent"] = parent_id
            if idx == len(raw_layers) - 1 and "config" in config:
                layer_meta["config"] = config["config"]
            add_bytes(
                out,
                f"{layer_id}/json",
                json.dumps(layer_meta, separators=(",", ":"), sort_keys=True).encode("utf-8"),
                0o644,
            )
            layer_rel = f"{layer_id}/layer.tar"
            add_bytes(out, layer_rel, layer_bytes, 0o644)
            layer_paths.append(layer_rel)
            parent_id = layer_id

        manifest_payload = [
            {
                "Config": config_filename,
                "RepoTags": [repo_tag],
                "Layers": layer_paths,
            }
        ]
        add_bytes(
            out,
            "manifest.json",
            (json.dumps(manifest_payload, separators=(",", ":")) + "\n").encode("utf-8"),
            0o644,
        )
        repositories_payload = {repo_name: {tag_name: parent_id}}
        add_bytes(
            out,
            "repositories",
            (json.dumps(repositories_payload, separators=(",", ":")) + "\n").encode("utf-8"),
            0o644,
        )

    tmp_output.replace(output_tar)


def validate_static_elf(binary: bytes, arch: str) -> None:
    spec = ARCH_SPECS[arch]
    if len(binary) < 64 or binary[:4] != b"\x7fELF" or binary[4] != spec["elf_class"] or binary[5] != 1:
        raise RouterOSTarError(f"/usr/local/bin/msm is not a little-endian Linux ELF for {arch}")
    if struct.unpack_from("<H", binary, 18)[0] != spec["elf_machine"]:
        raise RouterOSTarError(f"/usr/local/bin/msm ELF machine mismatch for {arch}")
    if spec["elf_class"] == 2:
        phoff = struct.unpack_from("<Q", binary, 32)[0]
        phentsize, phnum = struct.unpack_from("<HH", binary, 54)
    else:
        phoff = struct.unpack_from("<I", binary, 28)[0]
        phentsize, phnum = struct.unpack_from("<HH", binary, 42)
    if phnum == 0 or phoff + phentsize * phnum > len(binary):
        raise RouterOSTarError("malformed ELF program headers in /usr/local/bin/msm")
    for idx in range(phnum):
        off = phoff + idx * phentsize
        if struct.unpack_from("<I", binary, off)[0] == 3:  # PT_INTERP
            raise RouterOSTarError("/usr/local/bin/msm must be statically linked for RouterOS Alpine container")


def verify_routeros_tar(tar_path: Path, arch: str) -> dict[str, object]:
    if not tar_path.is_file():
        raise RouterOSTarError(f"RouterOS tar not found: {tar_path}")
    header = tar_path.read_bytes()[:4]
    if header[:2] == b"\x1f\x8b":
        raise RouterOSTarError("RouterOS container package must be uncompressed .tar, not gzip")

    spec = ARCH_SPECS[arch]
    with tarfile.open(tar_path, "r:") as tar:
        members = {normalize_member_name(m.name): m for m in tar.getmembers()}
        for forbidden in ("oci-layout", "index.json"):
            if forbidden in members:
                raise RouterOSTarError(f"forbidden OCI layout entry for RouterOS compatibility: {forbidden}")
        if any(name.startswith("blobs/") for name in members):
            raise RouterOSTarError("forbidden OCI blobs/ layout for RouterOS compatibility")
        if "manifest.json" not in members or "repositories" not in members:
            raise RouterOSTarError("classic Docker archive requires manifest.json and repositories")

        manifest_list = json.loads(read_member_bytes(tar, members, "manifest.json").decode("utf-8"))
        if not isinstance(manifest_list, list) or len(manifest_list) != 1:
            raise RouterOSTarError("manifest.json must contain exactly one image")
        entry = manifest_list[0]
        config = json.loads(read_member_bytes(tar, members, entry["Config"]).decode("utf-8"))

        if config.get("os") != "linux":
            raise RouterOSTarError(f"expected os=linux, got {config.get('os')}")
        if config.get("architecture") != spec["docker_arch"]:
            raise RouterOSTarError(f"expected architecture={spec['docker_arch']}, got {config.get('architecture')}")
        if spec["variant"] is not None and config.get("variant") != spec["variant"]:
            raise RouterOSTarError(f"expected variant={spec['variant']}, got {config.get('variant')}")

        img_cfg = config.get("config") or {}
        if img_cfg.get("Entrypoint") != ["/usr/local/bin/msm-entrypoint"]:
            raise RouterOSTarError(f"unexpected Entrypoint: {img_cfg.get('Entrypoint')}")
        env_map = dict(item.split("=", 1) for item in (img_cfg.get("Env") or []) if "=" in item)
        for key, expected in (("MSM_PORT", "7777"), ("MSM_CONFIG_DIR", "/opt/msm"), ("MSM_DOCKER", "1")):
            if env_map.get(key) != expected:
                raise RouterOSTarError(f"missing or mismatched ENV {key}={env_map.get(key)!r}")

        layers = entry.get("Layers") or []
        if not layers:
            raise RouterOSTarError("manifest.json has no layers")

        msm_binary: bytes | None = None
        entrypoint_bytes: bytes | None = None
        for layer_name in layers:
            if not layer_name.endswith("/layer.tar"):
                raise RouterOSTarError(f"expected classic <id>/layer.tar path, got {layer_name}")
            layer_data = read_member_bytes(tar, members, layer_name)
            if layer_data[:2] == b"\x1f\x8b":
                raise RouterOSTarError(f"layer must be uncompressed tar for RouterOS compatibility: {layer_name}")
            with tarfile.open(fileobj=io.BytesIO(layer_data), mode="r:") as layer_tar:
                for lm in layer_tar.getmembers():
                    clean = normalize_member_name(lm.name)
                    if clean == "usr/local/bin/msm" and lm.isfile():
                        msm_binary = layer_tar.extractfile(lm).read()
                    elif clean == "usr/local/bin/msm-entrypoint" and lm.isfile():
                        entrypoint_bytes = layer_tar.extractfile(lm).read()

        if msm_binary is None:
            raise RouterOSTarError("image layers do not contain /usr/local/bin/msm")
        validate_static_elf(msm_binary, arch)
        if entrypoint_bytes is None or b"exec /usr/local/bin/msm serve" not in entrypoint_bytes:
            raise RouterOSTarError("image layers do not contain valid /usr/local/bin/msm-entrypoint")

        return {
            "arch": arch,
            "layers": len(layers),
            "repo_tags": entry.get("RepoTags", []),
            "size_bytes": tar_path.stat().st_size,
        }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)

    conv = sub.add_parser("convert")
    conv.add_argument("--input", type=Path, required=True)
    conv.add_argument("--output", type=Path, required=True)
    conv.add_argument("--repo-tag", required=True)

    ver = sub.add_parser("verify")
    ver.add_argument("--input", type=Path, required=True)
    ver.add_argument("--arch", choices=sorted(ARCH_SPECS), required=True)

    args = parser.parse_args()
    try:
        if args.command == "convert":
            convert_to_classic_docker_tar(args.input, args.output, args.repo_tag)
            print(f"converted RouterOS classic Docker tar: {args.output} ({args.output.stat().st_size} bytes)")
        else:
            info = verify_routeros_tar(args.input, args.arch)
            print(f"verified RouterOS tar ({info['arch']}): {info['layers']} layers, {info['size_bytes']} bytes")
    except (RouterOSTarError, OSError, tarfile.TarError, json.JSONDecodeError, KeyError, struct.error) as error:
        print(f"error: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
