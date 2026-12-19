#!/usr/bin/env python3
"""Verify, restamp, and stamp cached mdns build artifacts for MSM 3.x CI/CD.

When msm/dns sources (`core_source_sha256` and `cargo_lock_sha256`) have not
changed across commits or version bumps, CI restores the cached `mdns` binary
keyed by target + toolchain + source digests, verifies all cryptographic and
target invariants, and restamps ONLY the release-binding fields (`msm_version`,
`source_sha`, `core_revision`) in `mdns.manifest` so `build-release-msm.sh`
accepts the cached binary without recompiling Rust.
"""

from __future__ import annotations

import argparse
import hashlib
import os
from pathlib import Path
import re
import shutil
import struct
import sys

HEX40 = re.compile(r"^[0-9a-f]{40}$")
HEX64 = re.compile(r"^[0-9a-f]{64}$")
SEMVER_RE = re.compile(r"^[0-9A-Za-z][0-9A-Za-z._+-]*$")
RUSTC_RE = re.compile(r"^rustc [0-9]+\.[0-9]+\.[0-9]+ ")
GLIBC_RE = re.compile(r"^[0-9]+(?:\.[0-9]+)*$")

TARGET_SPECS = {
    "linux-amd64": ("linux/amd64", "x86_64-unknown-linux-gnu", "glibc", "jemalloc,platform-roots,systemd"),
    "linux-amd64-musl": ("linux/amd64", "x86_64-unknown-linux-musl", "musl", "jemalloc,portable-roots"),
    "linux-arm64": ("linux/arm64", "aarch64-unknown-linux-gnu", "glibc", "jemalloc,platform-roots,systemd"),
    "linux-arm64-musl": ("linux/arm64", "aarch64-unknown-linux-musl", "musl", "jemalloc,portable-roots"),
    "linux-armv7": ("linux/arm/v7", "armv7-unknown-linux-gnueabihf", "glibc", "jemalloc,platform-roots,systemd"),
    "linux-armv7-musl": ("linux/arm/v7", "armv7-unknown-linux-musleabihf", "musl", "jemalloc,portable-roots"),
    "darwin-amd64": ("darwin/amd64", "x86_64-apple-darwin", "darwin", "jemalloc,platform-roots,systemd"),
    "darwin-arm64": ("darwin/arm64", "aarch64-apple-darwin", "darwin", "jemalloc,platform-roots,systemd"),
}

MANIFEST_ORDER = (
    "format",
    "product",
    "msm_version",
    "source_sha",
    "target_platform",
    "rust_target",
    "binary_version",
    "libc",
    "glibc_min",
    "sha256",
    "core_source",
    "core_revision",
    "core_source_sha256",
    "cargo_lock_sha256",
    "cargo_features",
    "rustc_version",
)
ALLOWED_KEYS = set(MANIFEST_ORDER)


class CacheError(ValueError):
    pass


def sha256_file(path: Path) -> str:
    if path.is_symlink() or not path.is_file():
        raise CacheError(f"expected regular file: {path}")
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def parse_manifest(path: Path) -> dict[str, str]:
    if path.is_symlink() or not path.is_file():
        raise CacheError(f"manifest not found: {path}")
    raw = path.read_bytes()
    if b"\r" in raw:
        raise CacheError(f"CRLF is forbidden in manifest: {path}")
    fields: dict[str, str] = {}
    for line in raw.decode("utf-8").splitlines():
        if not line:
            raise CacheError(f"empty line in manifest: {path}")
        if "=" not in line:
            raise CacheError(f"malformed manifest line: {line}")
        key, value = line.split("=", 1)
        if key not in ALLOWED_KEYS:
            raise CacheError(f"unknown manifest key: {key}")
        if key in fields:
            raise CacheError(f"duplicate manifest key: {key}")
        if not value:
            raise CacheError(f"empty manifest value for {key}")
        fields[key] = value
    missing = [key for key in MANIFEST_ORDER if key not in fields]
    if missing:
        raise CacheError(f"missing manifest fields: {', '.join(missing)}")
    return fields


def parse_sha256_file(path: Path) -> str:
    if path.is_symlink() or not path.is_file():
        raise CacheError(f"sha256 file not found: {path}")
    lines = [line.strip() for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]
    if len(lines) != 1:
        raise CacheError(f"sha256 file must contain exactly one entry: {path}")
    parts = lines[0].split()
    if len(parts) != 2 or parts[1] != "mdns" or not HEX64.fullmatch(parts[0].lower()):
        raise CacheError(f"invalid sha256 record in {path}")
    return parts[0].lower()


def version_le(left: str, right: str) -> bool:
    if not GLIBC_RE.fullmatch(left) or not GLIBC_RE.fullmatch(right):
        return False
    a = [int(x) for x in left.split(".")]
    b = [int(x) for x in right.split(".")]
    n = max(len(a), len(b))
    a.extend([0] * (n - len(a)))
    b.extend([0] * (n - len(b)))
    return a <= b


def validate_binary_header(binary_path: Path, target_key: str) -> None:
    data = binary_path.read_bytes()
    platform, _, libc, _ = TARGET_SPECS[target_key]
    if platform.startswith("linux/"):
        if len(data) < 64 or data[:4] != b"\x7fELF" or data[5] != 1:
            raise CacheError(f"mdns binary is not little-endian ELF for {target_key}")
        expected = {
            "linux/amd64": (2, 62),
            "linux/arm64": (2, 183),
            "linux/arm/v7": (1, 40),
        }[platform]
        elf_class, machine = data[4], struct.unpack_from("<H", data, 18)[0]
        if (elf_class, machine) != expected:
            raise CacheError(f"ELF arch mismatch for {target_key}: class={elf_class} machine={machine}")
        if libc == "musl":
            if elf_class == 2:
                phoff = struct.unpack_from("<Q", data, 32)[0]
                phentsize, phnum = struct.unpack_from("<HH", data, 54)
            else:
                phoff = struct.unpack_from("<I", data, 28)[0]
                phentsize, phnum = struct.unpack_from("<HH", data, 42)
            for idx in range(phnum):
                off = phoff + idx * phentsize
                if off + 4 > len(data):
                    raise CacheError("malformed ELF program headers")
                if struct.unpack_from("<I", data, off)[0] == 3:  # PT_INTERP
                    raise CacheError(f"musl mdns must be static (found PT_INTERP): {binary_path}")
    else:
        if len(data) < 8:
            raise CacheError(f"truncated Mach-O binary: {binary_path}")
        magic = struct.unpack_from("<I", data, 0)[0]
        if magic != 0xFEEDFACF:
            raise CacheError(f"mdns binary is not 64-bit thin Mach-O for {target_key}")
        cputype = struct.unpack_from("<I", data, 4)[0]
        expected_cpu = 0x01000007 if platform == "darwin/amd64" else 0x0100000C
        if cputype != expected_cpu:
            raise CacheError(f"Mach-O cputype mismatch for {target_key}: {hex(cputype)}")


def validate_fields(
    fields: dict[str, str],
    binary_path: Path,
    sha256_path: Path,
    *,
    target_key: str,
    core_source_sha256: str,
    cargo_lock_sha256: str,
    expected_version: str | None = None,
    expected_source_sha: str | None = None,
) -> None:
    platform, rust_target, libc, cargo_features = TARGET_SPECS[target_key]
    if fields["format"] != "msm-mdns-artifact-v2":
        raise CacheError(f"unsupported manifest format: {fields['format']}")
    if fields["product"] != "mdns":
        raise CacheError(f"unexpected product: {fields['product']}")
    if fields["target_platform"] != platform or fields["rust_target"] != rust_target:
        raise CacheError(f"target mismatch in manifest: {fields['target_platform']} / {fields['rust_target']}")
    if fields["libc"] != libc:
        raise CacheError(f"libc mismatch: expected {libc}, got {fields['libc']}")
    if fields["cargo_features"] != cargo_features:
        raise CacheError(f"cargo_features mismatch: expected {cargo_features}, got {fields['cargo_features']}")
    if libc == "glibc":
        if not version_le(fields["glibc_min"], "2.34"):
            raise CacheError(f"glibc_min exceeds 2.34 baseline: {fields['glibc_min']}")
    elif fields["glibc_min"] != "none":
        raise CacheError(f"{libc} artifact must declare glibc_min=none, got {fields['glibc_min']}")
    if not SEMVER_RE.fullmatch(fields["binary_version"]):
        raise CacheError(f"invalid binary_version: {fields['binary_version']}")
    if not RUSTC_RE.match(fields["rustc_version"]):
        raise CacheError(f"invalid rustc_version: {fields['rustc_version']}")
    if fields["core_source"] != "monorepo":
        raise CacheError(f"cached mdns must have core_source=monorepo, got {fields['core_source']}")
    if not HEX40.fullmatch(fields["core_revision"]) or fields["core_revision"] == "0" * 40:
        raise CacheError(f"invalid core_revision: {fields['core_revision']}")
    if fields["core_source_sha256"] != core_source_sha256:
        raise CacheError("cached mdns core_source_sha256 does not match current dns/ tree")
    if fields["cargo_lock_sha256"] != cargo_lock_sha256:
        raise CacheError("cached mdns cargo_lock_sha256 does not match current dns/Cargo.lock")
    if expected_version is not None and fields["msm_version"] != expected_version:
        raise CacheError(f"msm_version mismatch: expected {expected_version}, got {fields['msm_version']}")
    if expected_source_sha is not None:
        if fields["source_sha"] != expected_source_sha or fields["core_revision"] != expected_source_sha:
            raise CacheError("source_sha / core_revision does not match current commit")

    validate_binary_header(binary_path, target_key)
    actual_sha = sha256_file(binary_path)
    recorded_sha = parse_sha256_file(sha256_path)
    if actual_sha != recorded_sha or actual_sha != fields["sha256"].lower():
        raise CacheError(f"mdns SHA-256 mismatch: file={actual_sha} sha256={recorded_sha} manifest={fields['sha256']}")


def format_manifest(fields: dict[str, str]) -> str:
    return "".join(f"{key}={fields[key]}\n" for key in MANIFEST_ORDER)


def write_output_bundle(out_dir: Path, src_binary: Path, fields: dict[str, str]) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    dst_binary = out_dir / "mdns"
    if src_binary.resolve() != dst_binary.resolve():
        shutil.copyfile(src_binary, dst_binary)
    os.chmod(dst_binary, 0o755)
    sha_text = f"{fields['sha256']}  mdns\n"
    (out_dir / "mdns.sha256").write_text(sha_text, encoding="utf-8")
    manifest_text = format_manifest(fields)
    manifest_path = out_dir / "mdns.manifest"
    manifest_path.write_text(manifest_text, encoding="utf-8")
    manifest_hash = hashlib.sha256(manifest_text.encode("utf-8")).hexdigest()
    (out_dir / ".verified-mdns-artifact").write_text(f"{manifest_hash}\n", encoding="utf-8")


def validate_sha_arg(value: str, label: str, pattern: re.Pattern[str]) -> str:
    if not pattern.fullmatch(value):
        raise CacheError(f"invalid {label}: {value}")
    if pattern is HEX40 and value == "0" * 40:
        raise CacheError(f"{label} must not be all zeroes")
    return value


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)

    for cmd_name in ("verify", "restamp"):
        p = sub.add_parser(cmd_name)
        p.add_argument("--input-dir", type=Path, required=True)
        if cmd_name == "restamp":
            p.add_argument("--output-dir", type=Path, required=True)
        p.add_argument("--target", choices=sorted(TARGET_SPECS), required=True)
        p.add_argument("--msm-version", required=True)
        p.add_argument("--source-sha", required=True)
        p.add_argument("--core-source-sha256", required=True)
        p.add_argument("--cargo-lock-sha256", required=True)

    stamp = sub.add_parser("stamp-native")
    stamp.add_argument("--binary", type=Path, required=True)
    stamp.add_argument("--output-dir", type=Path, required=True)
    stamp.add_argument("--target", choices=sorted(TARGET_SPECS), required=True)
    stamp.add_argument("--msm-version", required=True)
    stamp.add_argument("--source-sha", required=True)
    stamp.add_argument("--binary-version", required=True)
    stamp.add_argument("--core-source-sha256", required=True)
    stamp.add_argument("--cargo-lock-sha256", required=True)
    stamp.add_argument("--rustc-version", required=True)
    stamp.add_argument("--glibc-min", default="none")

    args = parser.parse_args()
    try:
        msm_version = args.msm_version.strip()
        if not SEMVER_RE.fullmatch(msm_version):
            raise CacheError(f"invalid msm_version: {msm_version}")
        source_sha = validate_sha_arg(args.source_sha.strip(), "source_sha", HEX40)
        core_source_sha256 = validate_sha_arg(args.core_source_sha256.strip(), "core_source_sha256", HEX64)
        cargo_lock_sha256 = validate_sha_arg(args.cargo_lock_sha256.strip(), "cargo_lock_sha256", HEX64)

        if args.command == "verify":
            fields = parse_manifest(args.input_dir / "mdns.manifest")
            validate_fields(
                fields,
                args.input_dir / "mdns",
                args.input_dir / "mdns.sha256",
                target_key=args.target,
                core_source_sha256=core_source_sha256,
                cargo_lock_sha256=cargo_lock_sha256,
                expected_version=msm_version,
                expected_source_sha=source_sha,
            )
            marker_path = args.input_dir / ".verified-mdns-artifact"
            if not marker_path.is_file():
                raise CacheError(f"missing verified artifact marker: {marker_path}")
            marker = marker_path.read_text(encoding="utf-8").strip().split()[0]
            if marker != sha256_file(args.input_dir / "mdns.manifest"):
                raise CacheError("verified artifact marker mismatch")
            print(f"verified mdns ({args.target}): sha256={fields['sha256']}")
            return 0

        if args.command == "restamp":
            fields = parse_manifest(args.input_dir / "mdns.manifest")
            validate_fields(
                fields,
                args.input_dir / "mdns",
                args.input_dir / "mdns.sha256",
                target_key=args.target,
                core_source_sha256=core_source_sha256,
                cargo_lock_sha256=cargo_lock_sha256,
            )
            updated = dict(fields)
            updated["msm_version"] = msm_version
            updated["source_sha"] = source_sha
            updated["core_revision"] = source_sha
            write_output_bundle(args.output_dir, args.input_dir / "mdns", updated)
            print(f"restamped cached mdns ({args.target}): sha256={updated['sha256']} version={msm_version}")
            return 0

        if args.command == "stamp-native":
            platform, rust_target, libc, cargo_features = TARGET_SPECS[args.target]
            validate_binary_header(args.binary, args.target)
            digest = sha256_file(args.binary)
            fields = {
                "format": "msm-mdns-artifact-v2",
                "product": "mdns",
                "msm_version": msm_version,
                "source_sha": source_sha,
                "target_platform": platform,
                "rust_target": rust_target,
                "binary_version": args.binary_version.strip(),
                "libc": libc,
                "glibc_min": args.glibc_min.strip(),
                "sha256": digest,
                "core_source": "monorepo",
                "core_revision": source_sha,
                "core_source_sha256": core_source_sha256,
                "cargo_lock_sha256": cargo_lock_sha256,
                "cargo_features": cargo_features,
                "rustc_version": args.rustc_version.strip(),
            }
            write_output_bundle(args.output_dir, args.binary, fields)
            validate_fields(
                fields,
                args.output_dir / "mdns",
                args.output_dir / "mdns.sha256",
                target_key=args.target,
                core_source_sha256=core_source_sha256,
                cargo_lock_sha256=cargo_lock_sha256,
                expected_version=msm_version,
                expected_source_sha=source_sha,
            )
            print(f"stamped native mdns ({args.target}): sha256={digest}")
            return 0
    except (CacheError, OSError, UnicodeDecodeError, ValueError) as error:
        print(f"error: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
