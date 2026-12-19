const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const root = path.resolve(__dirname, '..');
const converter = path.join(root, 'scripts/export-routeros-tar.py');
const python = process.env.PYTHON || 'python3';

function scratch(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'msm-routeros-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function makeFixtureBuildxTar(destTar, arch, { dynamic = false, dropEntrypoint = false, gzipLayer = true } = {}) {
  const py = `
import gzip, hashlib, io, json, struct, sys, tarfile

dest, arch, dynamic, drop_ep, gz_layer = sys.argv[1], sys.argv[2], sys.argv[3]=='1', sys.argv[4]=='1', sys.argv[5]=='1'
specs = {
  'amd64': ('amd64', None, 2, 62),
  'arm64': ('arm64', None, 2, 183),
  'armv7': ('arm', 'v7', 1, 40),
}
d_arch, variant, elf_class, machine = specs[arch]
b = bytearray(128 if elf_class == 2 else 96)
b[:7] = bytes([0x7f, 0x45, 0x4c, 0x46, elf_class, 1, 1])
struct.pack_into('<H', b, 18, machine)
if elf_class == 2:
  struct.pack_into('<Q', b, 32, 64)
  struct.pack_into('<HH', b, 54, 56, 1)
  struct.pack_into('<I', b, 64, 3 if dynamic else 1)
else:
  struct.pack_into('<I', b, 28, 52)
  struct.pack_into('<HH', b, 42, 32, 1)
  struct.pack_into('<I', b, 52, 3 if dynamic else 1)

layer_buf = io.BytesIO()
with tarfile.open(fileobj=layer_buf, mode='w') as lt:
  for name, data, mode in [
    ('usr/local/bin/msm', bytes(b), 0o755),
    *([] if drop_ep else [('usr/local/bin/msm-entrypoint', b'#!/bin/sh\\nset -eu\\nexec /usr/local/bin/msm serve -p "\${MSM_PORT:-7777}" -c "\${MSM_CONFIG_DIR:-/opt/msm}"\\n', 0o755)]),
  ]:
    info = tarfile.TarInfo(name)
    info.size = len(data)
    info.mode = mode
    lt.addfile(info, io.BytesIO(data))
layer_raw = layer_buf.getvalue()
layer_blob = gzip.compress(layer_raw) if gz_layer else layer_raw
layer_digest = hashlib.sha256(layer_blob).hexdigest()

cfg = {
  'os': 'linux',
  'architecture': d_arch,
  'config': {
    'Entrypoint': ['/usr/local/bin/msm-entrypoint'],
    'Env': ['PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin', 'MSM_PORT=7777', 'MSM_CONFIG_DIR=/opt/msm', 'MSM_DOCKER=1', 'MSM_ROUTEROS_CONTAINER=1', 'TZ=Asia/Shanghai'],
    'WorkingDir': '/opt/msm',
  },
  'rootfs': {'type': 'layers', 'diff_ids': ['sha256:' + hashlib.sha256(layer_raw).hexdigest()]},
}
if variant:
  cfg['variant'] = variant
cfg_bytes = json.dumps(cfg).encode()
cfg_digest = hashlib.sha256(cfg_bytes).hexdigest()

# Simulate modern Docker Buildx OCI-hybrid type=docker output with oci-layout + index.json + blobs/sha256/*
manifest = [{'Config': f'blobs/sha256/{cfg_digest}', 'RepoTags': [f'msmbox/msm:3.0.0-routeros-{arch}'], 'Layers': [f'blobs/sha256/{layer_digest}']}]
with tarfile.open(dest, 'w') as out:
  for name, data in [
    ('oci-layout', b'{"imageLayoutVersion":"1.0.0"}\\n'),
    ('index.json', b'{"schemaVersion":2,"manifests":[]}\\n'),
    (f'blobs/sha256/{cfg_digest}', cfg_bytes),
    (f'blobs/sha256/{layer_digest}', layer_blob),
    ('manifest.json', json.dumps(manifest).encode()),
  ]:
    info = tarfile.TarInfo(name)
    info.size = len(data)
    out.addfile(info, io.BytesIO(data))
`;
  const res = spawnSync(python, ['-c', py, destTar, arch, dynamic ? '1' : '0', dropEntrypoint ? '1' : '0', gzipLayer ? '1' : '0'], { encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr);
}

test('Dockerfile.routeros defines a lean Alpine static-musl RouterOS container without docker-cli bloat', () => {
  const dockerfile = fs.readFileSync(path.join(root, 'Dockerfile.routeros'), 'utf8');
  assert.match(dockerfile, /^FROM alpine:3\.23 AS release-payload$/m);
  assert.match(dockerfile, /^FROM alpine:3\.23$/m);
  assert.match(dockerfile, /ENTRYPOINT \["\/usr\/local\/bin\/msm-entrypoint"\]/);
  assert.match(dockerfile, /exec \/usr\/local\/bin\/msm serve/);
  assert.match(dockerfile, /MSM_DOCKER="1"/);
  assert.match(dockerfile, /MSM_ROUTEROS_CONTAINER="1"/);
  assert.doesNotMatch(dockerfile, /FROM\s+.*docker.*cli|COPY\s+--from=docker-cli|Mihomo/u);
});

test('export-routeros-tar converts OCI-hybrid Buildx output into classic Docker v1.2 tar for all RouterOS arches', (t) => {
  const dir = scratch(t);
  for (const arch of ['amd64', 'arm64', 'armv7']) {
    const rawTar = path.join(dir, `raw-${arch}.tar`);
    const outTar = path.join(dir, `msm-3.0.0-routeros-${arch}.tar`);
    makeFixtureBuildxTar(rawTar, arch);

    const converted = spawnSync(python, [
      converter, 'convert',
      '--input', rawTar,
      '--output', outTar,
      '--repo-tag', `msmbox/msm:3.0.0-routeros-${arch}`,
    ], { encoding: 'utf8' });
    assert.equal(converted.status, 0, `${arch}: ${converted.stderr}`);

    const verified = spawnSync(python, [
      converter, 'verify',
      '--input', outTar,
      '--arch', arch,
    ], { encoding: 'utf8' });
    assert.equal(verified.status, 0, `${arch}: ${verified.stderr}`);

    const members = spawnSync('tar', ['-tf', outTar], { encoding: 'utf8' }).stdout.trim().split('\n');
    assert.ok(members.includes('manifest.json'));
    assert.ok(members.includes('repositories'));
    assert.ok(members.some((m) => m.endsWith('/layer.tar')));
    assert.ok(!members.includes('oci-layout'), 'must strip oci-layout for RouterOS');
    assert.ok(!members.includes('index.json'), 'must strip index.json for RouterOS');
    assert.ok(!members.some((m) => m.startsWith('blobs/')), 'must strip blobs/sha256 for RouterOS');
  }
});

test('export-routeros-tar verify rejects raw OCI tar, wrong arch, dynamic ELF, and missing entrypoint', (t) => {
  const dir = scratch(t);
  const rawTar = path.join(dir, 'raw-oci.tar');
  makeFixtureBuildxTar(rawTar, 'arm64');
  // Unconverted OCI-hybrid archive must fail verification directly.
  const rawCheck = spawnSync(python, [converter, 'verify', '--input', rawTar, '--arch', 'arm64'], { encoding: 'utf8' });
  assert.notEqual(rawCheck.status, 0);
  assert.match(rawCheck.stderr, /forbidden OCI layout/);

  // Wrong arch mismatch
  const outArm64 = path.join(dir, 'arm64.tar');
  assert.equal(spawnSync(python, [converter, 'convert', '--input', rawTar, '--output', outArm64, '--repo-tag', 'msmbox/msm:3.0.0-routeros-arm64'], { encoding: 'utf8' }).status, 0);
  const wrongArch = spawnSync(python, [converter, 'verify', '--input', outArm64, '--arch', 'amd64'], { encoding: 'utf8' });
  assert.notEqual(wrongArch.status, 0);
  assert.match(wrongArch.stderr, /expected architecture=amd64/);

  // Dynamic ELF rejected
  const rawDyn = path.join(dir, 'raw-dyn.tar');
  const outDyn = path.join(dir, 'dyn.tar');
  makeFixtureBuildxTar(rawDyn, 'amd64', { dynamic: true });
  assert.equal(spawnSync(python, [converter, 'convert', '--input', rawDyn, '--output', outDyn, '--repo-tag', 'msmbox/msm:3.0.0-routeros-amd64'], { encoding: 'utf8' }).status, 0);
  const dynCheck = spawnSync(python, [converter, 'verify', '--input', outDyn, '--arch', 'amd64'], { encoding: 'utf8' });
  assert.notEqual(dynCheck.status, 0);
  assert.match(dynCheck.stderr, /statically linked/);

  // Missing entrypoint rejected
  const rawNoEp = path.join(dir, 'raw-noep.tar');
  const outNoEp = path.join(dir, 'noep.tar');
  makeFixtureBuildxTar(rawNoEp, 'amd64', { dropEntrypoint: true });
  assert.equal(spawnSync(python, [converter, 'convert', '--input', rawNoEp, '--output', outNoEp, '--repo-tag', 'msmbox/msm:3.0.0-routeros-amd64'], { encoding: 'utf8' }).status, 0);
  const noEpCheck = spawnSync(python, [converter, 'verify', '--input', outNoEp, '--arch', 'amd64'], { encoding: 'utf8' });
  assert.notEqual(noEpCheck.status, 0);
  assert.match(noEpCheck.stderr, /msm-entrypoint/);
});
