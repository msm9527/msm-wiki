const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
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
