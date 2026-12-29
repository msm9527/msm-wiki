const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.join(__dirname, '../.github/openwrt');

test('service_stopped runs fail-open network cleanup with configured directory and propagates errors', () => {
  const template = fs.readFileSync(path.join(root, 'files/msm/etc/init.d/msm'), 'utf8').replaceAll('/usr/bin/msm', 'fake_msm');
  for (const code of [0, 7]) {
    const result = spawnSync('sh', ['-s'], {
      encoding: 'utf8',
      env: { ...process.env, CLEANUP_CODE: String(code) },
      input: `config_load() { :; }
fake_msm() { printf '<%s>' "$@"; return "$CLEANUP_CODE"; }
${template}
config_get() { config_dir='/tmp/msm data'; }
service_stopped
`,
    });
    assert.equal(result.status, code, result.stderr);
    assert.equal(result.stdout, '<network><cleanup><-c></tmp/msm data>');
  }
});

test('package hooks propagate stop and uninstall cleanup errors', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'msm-dns-recovery-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const init = path.join(dir, 'init');
  const fakeMsm = path.join(dir, 'msm');
  const fakeUci = path.join(dir, 'uci');
  fs.writeFileSync(init, '#!/bin/sh\n[ "$1" != stop ] || exit 7\nexit 0\n', { mode: 0o755 });
  fs.writeFileSync(fakeMsm, '#!/bin/sh\nprintf "<%s>" "$@"\nexit "${CLEANUP_CODE:-0}"\n', { mode: 0o755 });
  fs.writeFileSync(fakeUci, '#!/bin/sh\nprintf "/tmp/msm data\\n"\n', { mode: 0o755 });
  for (const script of ['msm-prerm', 'msm-pre-upgrade']) {
    const body = fs.readFileSync(path.join(root, 'scripts', script), 'utf8')
      .replaceAll('/etc/init.d/msm', init)
      .replaceAll('/usr/bin/msm', fakeMsm);
    const result = spawnSync('sh', ['-s'], {
      input: body,
      encoding: 'utf8',
      env: { ...process.env, PATH: dir + ':' + process.env.PATH },
    });
    assert.equal(result.status, 7, `${script}: ${result.stderr}`);
  }

  // On removal (not upgrade), msm-prerm must run --stop-services cleanup and propagate failures.
  fs.writeFileSync(init, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  const prermBody = fs.readFileSync(path.join(root, 'scripts', 'msm-prerm'), 'utf8')
    .replaceAll('/etc/init.d/msm', init)
    .replaceAll('/usr/bin/msm', fakeMsm);
  for (const code of [0, 9]) {
    const removeResult = spawnSync('sh', ['-s', '--', 'remove'], {
      input: prermBody,
      encoding: 'utf8',
      env: { ...process.env, PATH: dir + ':' + process.env.PATH, CLEANUP_CODE: String(code) },
    });
    assert.equal(removeResult.status, code, removeResult.stderr);
    assert.equal(removeResult.stdout, '<network><cleanup><--stop-services><-c></tmp/msm data><--timeout><40s>');
  }

  // On upgrade, msm-prerm must preserve live data-plane cores (must not call --stop-services).
  const upgradeResult = spawnSync('sh', ['-s', '--', 'upgrade'], {
    input: prermBody,
    encoding: 'utf8',
    env: { ...process.env, PATH: dir + ':' + process.env.PATH, CLEANUP_CODE: '9' },
  });
  assert.equal(upgradeResult.status, 0, upgradeResult.stderr);
  assert.equal(upgradeResult.stdout, '');
});

test('msm-pre-upgrade bypasses legacy recover-dns init script deadlock via ubus service delete', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'msm-legacy-pre-upgrade-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const init = path.join(dir, 'init');
  const ubus = path.join(dir, 'ubus');
  const log = path.join(dir, 'calls');
  fs.writeFileSync(init, '#!/bin/sh\n# legacy hook: /usr/bin/msm service recover-dns -c /etc/msm --wait 40s\nexit 42\n', { mode: 0o755 });
  fs.writeFileSync(ubus, `#!/bin/sh\nprintf '%s\\n' "$*" >> '${log}'\nexit 0\n`, { mode: 0o755 });
  const body = fs.readFileSync(path.join(root, 'scripts', 'msm-pre-upgrade'), 'utf8')
    .replaceAll('/etc/init.d/msm', init);
  const result = spawnSync('sh', ['-s'], {
    input: body,
    encoding: 'utf8',
    env: { ...process.env, PATH: dir + ':' + process.env.PATH },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(fs.readFileSync(log, 'utf8').trim(), 'call service delete {"name":"msm"}');
});
