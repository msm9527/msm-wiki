const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { test } = require('node:test');

const root = path.resolve(__dirname, '..');
const scripts = [
  'install.sh',
  'install_cn.sh',
  'install_beta.sh',
  'install_beta_cn.sh',
];

function withFunctionsOnly(scriptName, callback) {
  const source = fs.readFileSync(path.join(root, scriptName), 'utf8')
    .replace(/\nmain "\$@"\s*$/, '\n');
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'msm-install-test-'));
  const tempPath = path.join(tempDir, scriptName);
  fs.writeFileSync(tempPath, source, { mode: 0o700 });

  try {
    return callback(tempPath);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

function callFunction(scriptName, functionCall, extraEnv = {}) {
  return withFunctionsOnly(scriptName, (scriptPath) => execFileSync(
    'bash',
    ['-c', '. "$SCRIPT_PATH"; ' + functionCall],
    {
      cwd: root,
      env: { ...process.env, ...extraEnv, SCRIPT_PATH: scriptPath },
      encoding: 'utf8',
    },
  ).trim());
}

test('all installer scripts pass bash syntax validation and avoid BusyBox-broken tr classes', () => {
  for (const script of scripts) {
    const filePath = path.join(root, script);
    execFileSync('bash', ['-n', filePath]);
    const source = fs.readFileSync(filePath, 'utf8');
    // BusyBox tr without CONFIG_FEATURE_TR_CLASSES corrupts 'Linux' -> 'Linlx' and hex digests.
    assert.doesNotMatch(source, /tr\s+['"]\[:upper:\]['"]\s+['"]\[:lower:\]['"]/, `${script} must use tr 'A-Z' 'a-z'`);
    // local x=$(detect_os) masks exit 1 under set -e in bash.
    assert.doesNotMatch(source, /local\s+(?:os|arch)=\$\(detect_(?:os|arch)\)/, `${script} must not mask detect_* exit codes via local assignment`);
  }
});

test('stable installers normalize and reject versions safely', () => {
  for (const script of ['install.sh', 'install_cn.sh']) {
    assert.equal(callFunction(script, 'normalize_version 1.2.6'), '1.2.6');
    assert.equal(callFunction(script, 'normalize_version v1.2.6'), '1.2.6');
    assert.throws(() => callFunction(script, 'normalize_version ../1.2.6'));
  }
});

test('beta installers normalize and reject versions safely', () => {
  for (const script of ['install_beta.sh', 'install_beta_cn.sh']) {
    assert.equal(callFunction(script, 'normalize_version 1.2.6'), 'beta-1.2.6');
    assert.equal(callFunction(script, 'normalize_version beta-1.2.6'), 'beta-1.2.6');
    assert.equal(callFunction(script, 'normalize_version vbeta-1.2.6'), 'beta-1.2.6');
    assert.throws(() => callFunction(script, 'normalize_version ../1.2.6'));
  }
});

test('installers accept 3.x Linux single-binary, macOS mdns companion, and legacy Edge archives', () => {
  const currentEntries = [
    'msm',
    'THIRD_PARTY_NOTICES.md',
    'OSS_PROVENANCE.md',
    'licenses/CADDY-APACHE-2.0.txt',
    'licenses/GORM-MIT.txt',
    'licenses/GIN-MIT.txt',
    'licenses/CAST-MIT.txt',
  ].join('\n');
  const macEntries = [
    'msm',
    'mdns',
    'mdns.sha256',
    'mdns.manifest',
    'Resources/mdns',
    'Resources/mdns.sha256',
    'Resources/mdns.manifest',
    'THIRD_PARTY_NOTICES.md',
    'OSS_PROVENANCE.md',
    'licenses/GORM-MIT.txt',
    'licenses/GIN-MIT.txt',
    'licenses/CAST-MIT.txt',
  ].join('\n');

  for (const script of scripts) {
    assert.doesNotThrow(() => callFunction(
      script,
      'validate_archive_entries "$ARCHIVE_ENTRIES"',
      { ARCHIVE_ENTRIES: currentEntries },
    ));
    assert.doesNotThrow(() => callFunction(
      script,
      'validate_archive_entries "$ARCHIVE_ENTRIES"',
      { ARCHIVE_ENTRIES: macEntries },
    ));
    assert.doesNotThrow(() => callFunction(
      script,
      'validate_archive_entries "$ARCHIVE_ENTRIES"',
      { ARCHIVE_ENTRIES: 'msm-edge\nmsm' },
    ));
    assert.doesNotThrow(() => callFunction(
      script,
      'validate_archive_entries "$ARCHIVE_ENTRIES"',
      { ARCHIVE_ENTRIES: 'msm' },
    ));
    assert.throws(() => callFunction(
      script,
      'validate_archive_entries "$ARCHIVE_ENTRIES"',
      { ARCHIVE_ENTRIES: 'msm\nunauthorized-file' },
    ));
  }
});

test('installers auto-select static musl when glibc < 2.34, respect MSM_FORCE_LIBC, and reject 32-bit ARM', () => {
  for (const script of scripts) {
    assert.equal(callFunction(script, 'detect_arch x86_64'), 'amd64');
    assert.equal(callFunction(script, 'detect_arch aarch64'), 'arm64');
    assert.throws(() => callFunction(script, 'detect_arch armv7l'), /32 位 ARM/);
    assert.throws(() => callFunction(script, 'detect_arch armv6l'), /32 位 ARM/);

    for (const oldGlibc of ['2.17', '2.28', '2.31', '2.33']) {
      assert.equal(callFunction(script, `select_linux_libc_for_glibc ${oldGlibc}`), 'musl');
    }
    for (const modernGlibc of ['2.34', '2.35', '2.36', '2.39']) {
      assert.equal(callFunction(script, `select_linux_libc_for_glibc ${modernGlibc}`), 'glibc');
    }
    assert.equal(callFunction(script, 'select_linux_libc_for_glibc ""'), 'glibc');
    assert.equal(callFunction(script, 'detect_libc', { MSM_FORCE_LIBC: 'musl' }), 'musl');
    assert.equal(callFunction(script, 'detect_libc', { MSM_FORCE_LIBC: 'glibc' }), 'glibc');
    assert.throws(() => callFunction(script, 'detect_libc', { MSM_FORCE_LIBC: 'invalid' }));
  }
});

test('install_msm pre-validates binaries, installs macOS mdns companions, and cleans stale Linux mdns sidecars', (t) => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'msm-install-msm-'));
  t.after(() => fs.rmSync(work, { recursive: true, force: true }));

  for (const script of scripts) {
    const installDir = path.join(work, `bin-${script}`);
    fs.mkdirSync(installDir, { recursive: true });

    // Pre-seed stale Linux dual-binary sidecars; single-binary 3.x Linux install must remove them.
    fs.writeFileSync(path.join(installDir, 'mdns'), 'old-mdns');
    fs.writeFileSync(path.join(installDir, 'mdns.sha256'), 'old-sha');
    fs.writeFileSync(path.join(installDir, 'mdns.manifest'), 'old-manifest');

    const linuxStage = path.join(work, `stage-linux-${script}`);
    fs.mkdirSync(linuxStage, { recursive: true });
    fs.writeFileSync(path.join(linuxStage, 'msm'), '#!/bin/sh\necho "msm 3.0.0"\n', { mode: 0o755 });
    callFunction(script, `install_msm "${linuxStage}" linux`, {
      MSM_INSTALL_DIR: installDir,
      MSM_SKIP_SERVICE: '1',
    });
    assert.ok(fs.existsSync(path.join(installDir, 'msm')));
    assert.equal(fs.existsSync(path.join(installDir, 'mdns')), false);
    assert.equal(fs.existsSync(path.join(installDir, 'mdns.sha256')), false);
    assert.equal(fs.existsSync(path.join(installDir, 'mdns.manifest')), false);

    // macOS archive installs msm + mdns + mdns.sha256 + mdns.manifest atomically.
    const macStage = path.join(work, `stage-mac-${script}`);
    fs.mkdirSync(path.join(macStage, 'Resources'), { recursive: true });
    fs.writeFileSync(path.join(macStage, 'msm'), '#!/bin/sh\necho "msm 3.0.0"\n', { mode: 0o755 });
    fs.writeFileSync(path.join(macStage, 'mdns'), '#!/bin/sh\necho "mdns 0.1.0"\n', { mode: 0o755 });
    fs.writeFileSync(path.join(macStage, 'mdns.sha256'), `${'a'.repeat(64)}  mdns\n`);
    fs.writeFileSync(path.join(macStage, 'mdns.manifest'), 'format=msm-mdns-artifact-v2\n');
    callFunction(script, `install_msm "${macStage}" darwin`, {
      MSM_INSTALL_DIR: installDir,
      MSM_SKIP_SERVICE: '1',
    });
    assert.ok(fs.existsSync(path.join(installDir, 'mdns')));
    assert.ok(fs.existsSync(path.join(installDir, 'mdns.sha256')));
    assert.ok(fs.existsSync(path.join(installDir, 'mdns.manifest')));

    // Broken binary must fail BEFORE replacing the previously working /msm binary.
    const badStage = path.join(work, `stage-bad-${script}`);
    fs.mkdirSync(badStage, { recursive: true });
    fs.writeFileSync(path.join(badStage, 'msm'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    assert.throws(() => callFunction(script, `install_msm "${badStage}" linux`, {
      MSM_INSTALL_DIR: installDir,
      MSM_SKIP_SERVICE: '1',
    }));
    assert.match(fs.readFileSync(path.join(installDir, 'msm'), 'utf8'), /msm 3\.0\.0/);
  }
});
