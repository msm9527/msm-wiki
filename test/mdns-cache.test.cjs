const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const root = path.resolve(__dirname, '..');
const script = path.join(root, 'scripts/prepare-mdns-cache.py');
const python = process.env.PYTHON || 'python3';

function scratch(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'msm-mdns-cache-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function fakeBinary(target, { dynamic = false } = {}) {
  if (target.startsWith('darwin-')) {
    const buf = Buffer.alloc(64);
    buf.writeUInt32LE(0xfeedfacf, 0);
    buf.writeUInt32LE(target === 'darwin-amd64' ? 0x01000007 : 0x0100000c, 4);
    return buf;
  }
  const isArm32 = target.startsWith('linux-armv7');
  const buf = Buffer.alloc(isArm32 ? 96 : 128);
  buf.set([0x7f, 0x45, 0x4c, 0x46, isArm32 ? 1 : 2, 1, 1]);
  const machine = target.startsWith('linux-amd64') ? 62 : target.startsWith('linux-arm64') ? 183 : 40;
  buf.writeUInt16LE(machine, 18);
  const phoff = isArm32 ? 52 : 64;
  if (isArm32) {
    buf.writeUInt32LE(phoff, 28);
    buf.writeUInt16LE(32, 42);
    buf.writeUInt16LE(1, 44);
  } else {
    buf.writeBigUInt64LE(BigInt(phoff), 32);
    buf.writeUInt16LE(56, 54);
    buf.writeUInt16LE(1, 56);
  }
  buf.writeUInt32LE(dynamic ? 3 : 1, phoff); // PT_INTERP vs PT_LOAD
  return buf;
}

function runCache(args) {
  return spawnSync(python, [script, ...args], { encoding: 'utf8' });
}

test('stamp-native, verify, and restamp reuse cached mdns across commits and version bumps', (t) => {
  const dir = scratch(t);
  const coreSha = '1'.repeat(64);
  const lockSha = '2'.repeat(64);
  const oldCommit = 'a'.repeat(40);
  const newCommit = 'b'.repeat(40);

  for (const [target, glibcMin, dynamic] of [
    ['linux-amd64', '2.34', true],
    ['linux-amd64-musl', 'none', false],
    ['linux-arm64-musl', 'none', false],
    ['linux-armv7-musl', 'none', false],
    ['darwin-amd64', 'none', false],
    ['darwin-arm64', 'none', false],
  ]) {
    const rawBin = path.join(dir, `${target}.bin`);
    const cacheDir = path.join(dir, `cache-${target}`);
    const outDir = path.join(dir, `out-${target}`);
    const bytes = fakeBinary(target, { dynamic });
    fs.writeFileSync(rawBin, bytes, { mode: 0o755 });

    const stamped = runCache([
      'stamp-native',
      '--binary', rawBin,
      '--output-dir', cacheDir,
      '--target', target,
      '--msm-version', 'beta-3.0.0',
      '--source-sha', oldCommit,
      '--binary-version', '0.1.0',
      '--core-source-sha256', coreSha,
      '--cargo-lock-sha256', lockSha,
      '--rustc-version', 'rustc 1.97.1 (8bab26f4f 2026-07-14)',
      '--glibc-min', glibcMin,
    ]);
    assert.equal(stamped.status, 0, `${target}: ${stamped.stderr}`);

    // Cache hit on a newer commit and stable version with identical dns/ hashes.
    const restamped = runCache([
      'restamp',
      '--input-dir', cacheDir,
      '--output-dir', outDir,
      '--target', target,
      '--msm-version', '3.0.1',
      '--source-sha', newCommit,
      '--core-source-sha256', coreSha,
      '--cargo-lock-sha256', lockSha,
    ]);
    assert.equal(restamped.status, 0, `${target}: ${restamped.stderr}`);

    // Binary bytes are unchanged; manifest reflects the new release identity.
    assert.deepEqual(fs.readFileSync(path.join(outDir, 'mdns')), bytes);
    const manifest = fs.readFileSync(path.join(outDir, 'mdns.manifest'), 'utf8');
    assert.match(manifest, /^msm_version=3\.0\.1$/m);
    assert.match(manifest, new RegExp(`^source_sha=${newCommit}$`, 'm'));
    assert.match(manifest, new RegExp(`^core_revision=${newCommit}$`, 'm'));
    assert.match(manifest, new RegExp(`^core_source_sha256=${coreSha}$`, 'm'));
    assert.match(manifest, new RegExp(`^cargo_lock_sha256=${lockSha}$`, 'm'));

    const verified = runCache([
      'verify',
      '--input-dir', outDir,
      '--target', target,
      '--msm-version', '3.0.1',
      '--source-sha', newCommit,
      '--core-source-sha256', coreSha,
      '--cargo-lock-sha256', lockSha,
    ]);
    assert.equal(verified.status, 0, `${target}: ${verified.stderr}`);
  }
});

test('prepare-mdns-cache fails closed on source drift, binary tampering, dynamic musl, or high glibc', (t) => {
  const dir = scratch(t);
  const coreSha = '3'.repeat(64);
  const lockSha = '4'.repeat(64);
  const commit = 'c'.repeat(40);
  const rawBin = path.join(dir, 'mdns.bin');
  fs.writeFileSync(rawBin, fakeBinary('linux-amd64-musl', { dynamic: false }), { mode: 0o755 });

  const cacheDir = path.join(dir, 'cache');
  const stamped = runCache([
    'stamp-native',
    '--binary', rawBin,
    '--output-dir', cacheDir,
    '--target', 'linux-amd64-musl',
    '--msm-version', '3.0.0',
    '--source-sha', commit,
    '--binary-version', '0.1.0',
    '--core-source-sha256', coreSha,
    '--cargo-lock-sha256', lockSha,
    '--rustc-version', 'rustc 1.97.1 (fixture 2026-07-14)',
    '--glibc-min', 'none',
  ]);
  assert.equal(stamped.status, 0, stamped.stderr);

  // 1. Reject changed core_source_sha256
  const drifted = runCache([
    'restamp',
    '--input-dir', cacheDir,
    '--output-dir', path.join(dir, 'out-drift'),
    '--target', 'linux-amd64-musl',
    '--msm-version', '3.0.1',
    '--source-sha', 'd'.repeat(40),
    '--core-source-sha256', '9'.repeat(64),
    '--cargo-lock-sha256', lockSha,
  ]);
  assert.notEqual(drifted.status, 0);
  assert.match(drifted.stderr, /core_source_sha256/);

  // 2. Reject dynamic musl binary (PT_INTERP)
  const dynBin = path.join(dir, 'dyn.bin');
  fs.writeFileSync(dynBin, fakeBinary('linux-amd64-musl', { dynamic: true }), { mode: 0o755 });
  const dynResult = runCache([
    'stamp-native',
    '--binary', dynBin,
    '--output-dir', path.join(dir, 'dyn-out'),
    '--target', 'linux-amd64-musl',
    '--msm-version', '3.0.0',
    '--source-sha', commit,
    '--binary-version', '0.1.0',
    '--core-source-sha256', coreSha,
    '--cargo-lock-sha256', lockSha,
    '--rustc-version', 'rustc 1.97.1 (fixture 2026-07-14)',
    '--glibc-min', 'none',
  ]);
  assert.notEqual(dynResult.status, 0);
  assert.match(dynResult.stderr, /PT_INTERP/);

  // 3. Reject glibc > 2.34
  const highGlibc = runCache([
    'stamp-native',
    '--binary', dynBin,
    '--output-dir', path.join(dir, 'glibc-out'),
    '--target', 'linux-amd64',
    '--msm-version', '3.0.0',
    '--source-sha', commit,
    '--binary-version', '0.1.0',
    '--core-source-sha256', coreSha,
    '--cargo-lock-sha256', lockSha,
    '--rustc-version', 'rustc 1.97.1 (fixture 2026-07-14)',
    '--glibc-min', '2.38',
  ]);
  assert.notEqual(highGlibc.status, 0);
  assert.match(highGlibc.stderr, /2\.34/);

  // 4. Reject tampered cached binary
  const tamperedDir = path.join(dir, 'tampered');
  fs.cpSync(cacheDir, tamperedDir, { recursive: true });
  fs.appendFileSync(path.join(tamperedDir, 'mdns'), Buffer.from([0x00]));
  const tampered = runCache([
    'restamp',
    '--input-dir', tamperedDir,
    '--output-dir', path.join(dir, 'tampered-out'),
    '--target', 'linux-amd64-musl',
    '--msm-version', '3.0.0',
    '--source-sha', commit,
    '--core-source-sha256', coreSha,
    '--cargo-lock-sha256', lockSha,
  ]);
  assert.notEqual(tampered.status, 0);
  assert.match(tampered.stderr, /SHA-256 mismatch/);
  assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(cacheDir, 'mdns'))).digest('hex').length, 64);
});
