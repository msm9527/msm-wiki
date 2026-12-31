const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')

const root = path.resolve(__dirname, '..')
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8')

const proxyCoreWorkflows = [
  '.github/workflows/release-mihomo.yml',
  '.github/workflows/release-mihomo-smart.yml',
  '.github/workflows/release-sing-box-ref1nd.yml',
]

const fixedProxyTags = [
  'mihomo',
  'mihomo-smart',
  'sing-box-reF1nd',
  'sing-box-reF1nd-testing',
]

const msmReleaseTagPattern =
  /^(?:beta-)?v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/i

test('proxy-core release tags never collide with MSM stable or beta release tags', () => {
  for (const tag of fixedProxyTags) {
    assert.equal(msmReleaseTagPattern.test(tag), false, `${tag} must not match MSM semver release tags`)
    assert.equal(/^beta-/i.test(tag), false, `${tag} must not start with beta-`)
  }
})

test('proxy-core workflows update fixed releases in place without claiming latest', () => {
  for (const workflow of proxyCoreWorkflows) {
    const content = read(workflow)
    assert.match(content, /make_latest:\s*'false'/, `${workflow} must explicitly keep make_latest: 'false'`)
    assert.doesNotMatch(content, /deleteRelease\s*\(/, `${workflow} must update releases in place instead of deleting them`)
    assert.match(content, /--clobber/, `${workflow} must upload replacement assets with --clobber`)
    assert.match(content, /scripts\/upload_release_assets\.sh/, `${workflow} must upload assets sequentially with retry helper`)
    assert.doesNotMatch(content, /gh release upload\s+.*\.\/*\*/, `${workflow} must not bulk-upload ./* without per-file retry`)
    assert.match(content, /async function withRetry\(/, `${workflow} must retry transient GitHub API failures during release verification/update`)
    assert.match(content, /findReleaseByTag/, `${workflow} must support first-run draft release lookup`)
    assert.match(content, /listReleases/, `${workflow} must fall back to listReleases for draft releases`)
    assert.match(content, /error\.status !== 404 && error\.status !== 422/, `${workflow} must handle HTTP 422 on missing tag ref before createRef`)
    assert.doesNotMatch(content, /msm9527\/mosdns/, `${workflow} must not reference retired msm9527/mosdns`)
  }
})

test('proxy-core workflows use staggered off-peak schedules and keep mirror upload hooks', () => {
  const crons = proxyCoreWorkflows.map((workflow) => {
    const match = read(workflow).match(/cron:\s*'([^']+)'/)
    assert.ok(match, `${workflow} must define a schedule cron`)
    return match[1]
  })
  assert.equal(new Set(crons).size, proxyCoreWorkflows.length, 'proxy-core workflows must not share the exact same cron minute')
  for (const expr of crons) {
    const minute = Number(expr.split(/\s+/)[0])
    assert.ok(Number.isInteger(minute) && minute % 15 !== 0, `cron ${expr} should avoid :00/:15/:30/:45 rush`)
  }

  assert.match(read('.github/workflows/release-mihomo.yml'), /TARGET_PATH_OVERRIDE:\s*\$\{\{\s*env\.MIHOMO_SERVER_PATH\s*\}\}/)
  assert.match(read('.github/workflows/release-sing-box-ref1nd.yml'), /TARGET_PATH_OVERRIDE:\s*\$\{\{\s*env\.SINGBOX_SERVER_PATH\s*\}\}\/\$\{\{\s*matrix\.channel\s*\}\}/)
  assert.match(read('.github/workflows/release-sing-box-ref1nd.yml'), /\.github\/workflows\/release-sing-box-ref1nd\.yml/)
})

test('proxy-core helper scripts exist and Smart mirror integrity tests pass', () => {
  const requiredFiles = [
    'scripts/mihomo/resolve-ref.sh',
    'scripts/mihomo/build-upstream.sh',
    'scripts/mihomo/targets.py',
    'scripts/mihomo/mirror-smart.py',
    'scripts/mihomo/test_mirror_smart.py',
    'scripts/singbox/build-upstream.sh',
    'scripts/singbox/runtime_udp.py',
    'scripts/verify_singbox_runtime.py',
    'scripts/upload_release_assets.sh',
    'scripts/upload_release_to_server.sh',
  ]
  for (const file of requiredFiles) {
    assert.ok(fs.existsSync(path.join(root, file)), `missing ${file}`)
  }

  execFileSync(
    'python3',
    ['-m', 'unittest', 'discover', '-s', 'scripts/mihomo', '-p', 'test_mirror_smart.py'],
    { cwd: root, env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' }, stdio: 'pipe' }
  )
})

test('upload_release_assets.sh uploads sequentially with retries and publishes manifests last', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'msm-upload-assets-'))
  try {
    const binDir = path.join(tmpDir, 'bin')
    const assetDir = path.join(tmpDir, 'assets')
    const logPath = path.join(tmpDir, 'gh.log')
    const statePath = path.join(tmpDir, 'state.json')
    fs.mkdirSync(binDir)
    fs.mkdirSync(assetDir)
    fs.writeFileSync(path.join(assetDir, 'SHA256SUMS'), 'sum\n')
    fs.writeFileSync(path.join(assetDir, 'source.json'), '{}\n')
    fs.writeFileSync(path.join(assetDir, 'sing-box-reF1nd-linux-amd64.tar.gz'), 'amd64')
    fs.writeFileSync(path.join(assetDir, 'sing-box-reF1nd-linux-arm64.tar.gz'), 'arm64')
    fs.writeFileSync(statePath, JSON.stringify({ viewCalls: 0, failOnce: ['sing-box-reF1nd-linux-arm64.tar.gz'] }))

    const fakeGh = path.join(binDir, 'gh')
    fs.writeFileSync(
      fakeGh,
      `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
const logPath = process.env.FAKE_GH_LOG;
const statePath = process.env.FAKE_GH_STATE;
const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
fs.appendFileSync(logPath, JSON.stringify(args) + '\\n');
if (args[0] === 'release' && args[1] === 'view') {
  state.viewCalls += 1;
  fs.writeFileSync(statePath, JSON.stringify(state));
  if (state.viewCalls === 1) {
    process.stderr.write('HTTP 500 (transient view failure)\\n');
    process.exit(1);
  }
  if (process.env.FAKE_GH_MISSING === '1' && state.viewCalls === 2) {
    process.stderr.write('release not found\\n');
    process.exit(1);
  }
  process.exit(0);
}
if (args[0] === 'release' && args[1] === 'create') {
  process.exit(0);
}
if (args[0] === 'release' && args[1] === 'upload') {
  const file = path.basename(args[3]);
  const idx = state.failOnce.indexOf(file);
  if (idx !== -1) {
    state.failOnce.splice(idx, 1);
    fs.writeFileSync(statePath, JSON.stringify(state));
    process.stderr.write('HTTP 500 (https://api.github.com/repos/msm9527/msm-wiki/releases/assets/968802957)\\n');
    process.exit(1);
  }
  process.exit(0);
}
process.exit(1);
`,
      { mode: 0o755 }
    )

    execFileSync(
      'bash',
      [
        path.join(root, 'scripts/upload_release_assets.sh'),
        '--repo', 'msm9527/msm-wiki',
        '--tag', 'sing-box-reF1nd',
        '--dir', assetDir,
        '--target', 'deadbeef',
        '--draft-notes', 'test draft',
        '--clobber',
      ],
      {
        cwd: root,
        env: {
          ...process.env,
          PATH: `${binDir}:${process.env.PATH}`,
          FAKE_GH_LOG: logPath,
          FAKE_GH_STATE: statePath,
          FAKE_GH_MISSING: '1',
          UPLOAD_RETRY_DELAY: '0',
          UPLOAD_MAX_ATTEMPTS: '3',
        },
        stdio: 'pipe',
      }
    )

    const calls = fs.readFileSync(logPath, 'utf8').trim().split('\n').map((line) => JSON.parse(line))
    const viewCalls = calls.filter((c) => c[1] === 'view')
    const createCalls = calls.filter((c) => c[1] === 'create')
    const uploadCalls = calls.filter((c) => c[1] === 'upload')

    assert.equal(viewCalls.length, 2, 'should retry transient HTTP 500 on gh release view before inspecting 404')
    assert.equal(createCalls.length, 1, 'should create draft release once release not found is returned')
    assert.deepEqual(
      uploadCalls.map((c) => path.basename(c[3])),
      [
        'sing-box-reF1nd-linux-amd64.tar.gz',
        'sing-box-reF1nd-linux-arm64.tar.gz',
        'sing-box-reF1nd-linux-arm64.tar.gz',
        'SHA256SUMS',
        'source.json',
      ],
      'should upload binaries first, retry HTTP 500 per file, and publish manifests last'
    )
    for (const call of uploadCalls) {
      assert.ok(call.includes('--clobber'), 'every per-file upload must pass --clobber')
      assert.equal(call.length, 7, 'must upload one asset per gh release upload invocation')
    }

    // Persistent failure must stop after exhausting UPLOAD_MAX_ATTEMPTS.
    fs.writeFileSync(statePath, JSON.stringify({ viewCalls: 2, failAlways: ['sing-box-reF1nd-linux-amd64.tar.gz'], failOnce: [] }))
    fs.writeFileSync(
      fakeGh,
      `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
const state = JSON.parse(fs.readFileSync(process.env.FAKE_GH_STATE, 'utf8'));
if (args[0] === 'release' && args[1] === 'view') process.exit(0);
if (args[0] === 'release' && args[1] === 'upload') {
  const file = path.basename(args[3]);
  if ((state.failAlways || []).includes(file)) {
    process.stderr.write('HTTP 500 persistent failure\\n');
    process.exit(1);
  }
  process.exit(0);
}
process.exit(1);
`,
      { mode: 0o755 }
    )
    assert.throws(
      () =>
        execFileSync(
          'bash',
          [
            path.join(root, 'scripts/upload_release_assets.sh'),
            '--repo', 'msm9527/msm-wiki',
            '--tag', 'sing-box-reF1nd',
            '--dir', assetDir,
            '--clobber',
          ],
          {
            cwd: root,
            env: {
              ...process.env,
              PATH: `${binDir}:${process.env.PATH}`,
              FAKE_GH_STATE: statePath,
              UPLOAD_RETRY_DELAY: '0',
              UPLOAD_MAX_ATTEMPTS: '2',
            },
            stdio: 'pipe',
          }
        ),
      /failed after 2 attempts/
    )
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})
