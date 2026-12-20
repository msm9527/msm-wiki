const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')

const root = path.resolve(__dirname, '..')
const stableWorkflow = '.github/workflows/daily-build-msm.yml'
const betaWorkflow = '.github/workflows/daily-build-msm-beta.yml'
const workflows = [stableWorkflow, betaWorkflow]

test('PanaBit release section keeps Markdown headings and tables out of code blocks', () => {
  for (const workflow of workflows) {
    const source = fs.readFileSync(path.join(root, workflow), 'utf8')
    assert.match(source, /'### 🧩 派网应用版本（APX）'/u)
    assert.match(source, /'\| 架构 \| 文件 \| 说明 \|'/u)
    assert.doesNotMatch(source, /' {4,}### 🧩 派网应用版本（APX）'/u)
    assert.doesNotMatch(source, /' {4,}<details>'/u)
    assert.match(source, /^          \| \$\{arch\} \|/mu)
  }
})

test('release workflows pass SHA256SUMS to the custom upload job', () => {
  for (const workflow of workflows) {
    const source = fs.readFileSync(path.join(root, workflow), 'utf8')
    const checksumArtifact = source.indexOf('name: msm-${{ needs.prepare.outputs.version }}-checksums')
    const uploadJob = source.indexOf('\n  upload:\n')

    assert.notEqual(checksumArtifact, -1, `${workflow} must upload the checksum artifact`)
    assert.notEqual(uploadJob, -1, `${workflow} must define the custom upload job`)
    assert.ok(checksumArtifact < uploadJob, `${workflow} must publish checksums before the upload job`)
    assert.match(source, /name: 上传 SHA256 清单供后续任务使用[\s\S]*?path: dist\/SHA256SUMS/)
    assert.match(source, /upload:[\s\S]*?needs: \[prepare, release\][\s\S]*?find dist -type f -name SHA256SUMS/)
  }
})

test('release workflows publish the merged single MSM runtime', () => {
  for (const workflow of workflows) {
    const source = fs.readFileSync(path.join(root, workflow), 'utf8')

    assert.match(source, /PACKAGE_FILES=\(msm\)/)
    assert.match(source, /tar -czf "dist\/msm-\$\{VERSION\}-\$\{\{ matrix\.target \}\}\.tar\.gz" -C dist "\$\{PACKAGE_FILES\[@\]\}"/)
    assert.match(source, /tar -tzf "dist\/msm-\$\{VERSION\}-\$\{\{ matrix\.target \}\}\.tar\.gz" \| grep -Fx msm/)
    assert.match(source, /新版发布包不应再包含 msm-edge 可执行文件/)
    assert.doesNotMatch(source, /dist\/msm-edge|BUNDLED_EDGE|EDGE_ARCHS/)
  }
})

test('Docker Agent release is fully decoupled from core MSM releases', () => {
  for (const workflow of workflows) {
    const source = fs.readFileSync(path.join(root, workflow), 'utf8')
    assert.doesNotMatch(source, /publish-docker-agent\.yml/u, `${workflow} must not couple core MSM releases to Docker Agent`)
    assert.doesNotMatch(source, /\n  docker-agent:\n/u, `${workflow} must not define a coupled docker-agent job`)
    const release = source.slice(source.indexOf('\n  release:\n'), source.indexOf('\n  docker:\n'))
    assert.doesNotMatch(release, /needs: \[[^\]]*docker-agent/u, `${workflow} release job must not be gated by docker-agent`)
  }

  const source = fs.readFileSync(path.join(root, '.github/workflows/publish-docker-agent.yml'), 'utf8')
  const deploySource = fs.readFileSync(path.join(root, '.github/workflows/deploy.yml'), 'utf8')
  assert.match(source, /^name: 发布独立 Docker Agent$/mu)
  assert.match(source, /workflow_dispatch:/u)
  assert.doesNotMatch(source, /workflow_call:/u)
  assert.match(source, /msm-source\/\.agent-version/u)
  assert.match(source, /ref: \$\{\{ needs\.prepare\.outputs\.source_commit \}\}/u)
  assert.match(source, /msmbox\/msm-agent:\$\{\{ needs\.prepare\.outputs\.release_version \}\}/u)
  assert.match(source, /msmbox\/msm-agent:\$\{\{ needs\.prepare\.outputs\.moving_tag \}\}/u)
  assert.match(source, /MOVING_TAG="latest"/u)
  assert.match(source, /MOVING_TAG="beta-latest"/u)
  assert.doesNotMatch(source, /msmbox\/msm:agent-/u)
  assert.match(source, /file: \.\/msm-source\/Dockerfile\.agent/u)
  assert.match(source, /platforms: linux\/amd64,linux\/arm64,linux\/arm\/v7/u)
  assert.match(source, /imagetools inspect --raw/u)
  assert.match(source, /docker run --rm --platform linux\/amd64 "\$IMAGE" version/u)
  assert.match(source, /package-release-docker-agent\.sh/u)
  assert.match(source, /GOAMD64=v1/u)
  assert.match(source, /SSHPASS="\$\{pass\}" sshpass -e rsync/u)
  assert.match(source, /docs\/public\/downloads\/docker-agent\/latest\.json/u)
  assert.match(source, /docs\/public\/downloads\/docker-agent\/beta-latest\.json/u)
  assert.doesNotMatch(source, /ncipollo\/release-action|gh release create|gh release upload/u)
  assert.doesNotMatch(source, /file: \.\/msm-source\/Dockerfile\n/u)
  assert.match(deploySource, /-\s*发布独立 Docker Agent/u)
})

test('release jobs download only versioned MSM artifacts', () => {
  for (const workflow of workflows) {
    const source = fs.readFileSync(path.join(root, workflow), 'utf8')
    const broadDownloads = [...source.matchAll(/- name: 下载构建产物\n\s+uses: actions\/download-artifact@v4/gu)]
    const filteredDownloads = [...source.matchAll(/- name: 下载构建产物\n\s+uses: actions\/download-artifact@v4\n\s+with:\n\s+path: dist\n\s+pattern: msm-\$\{\{ needs\.prepare\.outputs\.version \}\}-\*/gu)]
    assert.equal(broadDownloads.length, 3, `${workflow} must cover release, Docker and mirror jobs`)
    assert.equal(filteredDownloads.length, broadDownloads.length, `${workflow} must exclude Buildx records`)
  }

  const agent = fs.readFileSync(path.join(root, '.github/workflows/publish-docker-agent.yml'), 'utf8')
  assert.match(agent, /Build and publish Agent image\n\s+uses: docker\/build-push-action@v6\n\s+env:\n\s+DOCKER_BUILD_RECORD_UPLOAD: "false"/u)
})

test('release workflows update tags through the GitHub API', () => {
  for (const workflow of workflows) {
    const source = fs.readFileSync(path.join(root, workflow), 'utf8')

    assert.match(source, /name: 创建\/更新版本 tag[\s\S]*?GH_TOKEN: \$\{\{ secrets\.GITHUB_TOKEN \}\}/)
    assert.match(source, /if ! gh api --method PATCH "repos\/\$\{GITHUB_REPOSITORY\}\/git\/refs\/tags\/\$\{VERSION\}"[\s\S]*?-F force=true[\s\S]*?无法更新已有 \$\{VERSION\} tag[\s\S]*?继续更新 Release/)
    assert.match(source, /gh api --method POST "repos\/\$\{GITHUB_REPOSITORY\}\/git\/refs"[\s\S]*?-f ref="refs\/tags\/\$\{VERSION\}"/)
    assert.doesNotMatch(source, /git push (?:--force )?origin "refs\/tags\/\$\{VERSION\}"/)
  }
})

test('release page publishing reads the latest renderer and uses conflict-safe single-file commits', () => {
  for (const workflow of workflows) {
    const source = fs.readFileSync(path.join(root, workflow), 'utf8')
    const publish = source.slice(source.indexOf('      - name: Checkout 最新 Wiki 发布脚本'), source.indexOf('\n  docker:'))
    assert.match(publish, /ref: main\n\s+path: wiki-publisher\n\s+persist-credentials: false/)
    assert.match(publish, /require\('\.\/wiki-publisher\/scripts\/publish-release-page\.cjs'\)/)
    assert.match(publish, /await publishReleasePage\(/)
    assert.match(publish, /releasesPath: '\$\{\{ needs\.prepare\.outputs\.release_notes_path \}\}'/)
    assert.match(publish, /result\.status === 'superseded'[\s\S]*?throw new Error/)
    assert.doesNotMatch(publish, /ANTHROPIC_API_KEY|continue-on-error/)
    assert.doesNotMatch(source, /git pull --rebase|git push;|git add "\$\{\{ needs\.prepare\.outputs\.release_notes_path/)
  }
})

test('macOS desktop workflows isolate and retry DMG creation', () => {
  for (const workflow of [...workflows, '.github/workflows/publish-desktop-dmg.yml']) {
    const source = fs.readFileSync(path.join(root, workflow), 'utf8')

    assert.match(source, /DMG_WORK="\$\(mktemp -d\)"[\s\S]*?DMG_TEMP="\$DMG_WORK\/msm-desktop\.dmg"/)
    assert.match(source, /for attempt in 1 2 3; do[\s\S]*?hdiutil create[\s\S]*?"\$DMG_TEMP"[\s\S]*?done/)
    assert.match(source, /rm -f "\$OUTPUT_DMG"\n\s+mv "\$DMG_TEMP" "\$OUTPUT_DMG"/)
  }
})

test('Panabit packaging uses the merged single MSM musl runtime, compressed payload, and standardized APX contract', () => {
  const os = require('node:os')
  const { execFileSync } = require('node:child_process')
  const builder = fs.readFileSync(path.join(root, '.github/panabit/build-apx.sh'), 'utf8')
  const afterInstall = fs.readFileSync(path.join(root, '.github/panabit/template/afterinstall'), 'utf8')
  const afterUninstall = fs.readFileSync(path.join(root, '.github/panabit/template/afteruninstall'), 'utf8')

  assert.match(builder, /if \[\[ ! -f "\$\{PKG_DIR\}\/msm" \]\]/)
  assert.match(builder, /gzip -9 -n -c "\$\{PKG_DIR\}\/msm" > "\$\{STAGE_DIR\}\/bin\/msm\.gz"/)
  assert.match(afterInstall, /gzip -dc "\$\{SCRIPT_DIR\}\/bin\/msm\.gz" > "\$\{BINDIR\}\/msm\.new"/)
  assert.match(afterUninstall, /rm -f "\$\{WORKDIR\}\/bin\/msm"/)
  assert.doesNotMatch(afterInstall, /msm-edge/)

  for (const workflow of workflows) {
    const source = fs.readFileSync(path.join(root, workflow), 'utf8')
    assert.match(source, /name: 生成派网 APX 安装包\n\s+if: \(matrix\.target == 'linux-amd64-musl' \|\| matrix\.target == 'linux-arm64-musl'\)/)
    assert.match(source, /APX_TARGET="\$\{RAW_TARGET%-musl\}"/)
    assert.match(source, /OUTPUT_APX="dist\/msm-\$\{VERSION\}-\$\{APX_TARGET\}-panabit\.apx"/)
  }

  // Exercise real build-apx.sh end-to-end on a synthetic tarball.
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'msm-panabit-apx-'))
  try {
    const srcDir = path.join(temp, 'src')
    const outApx = path.join(temp, 'out', 'msm-3.0.1-linux-amd64-panabit.apx')
    const tarball = path.join(temp, 'msm-3.0.1-linux-amd64-musl.tar.gz')
    fs.mkdirSync(srcDir, { recursive: true })
    fs.writeFileSync(path.join(srcDir, 'msm'), '#!/bin/sh\necho fake-msm\n', { mode: 0o755 })
    fs.writeFileSync(path.join(srcDir, 'THIRD_PARTY_NOTICES.md'), 'notices\n')
    execFileSync('tar', ['-czf', tarball, '-C', srcDir, 'msm', 'THIRD_PARTY_NOTICES.md'])

    execFileSync('bash', [
      path.join(root, '.github/panabit/build-apx.sh'),
      '3.0.1',
      'linux-amd64-musl',
      tarball,
      outApx,
    ])

    const entries = execFileSync('tar', ['-tzf', outApx], { encoding: 'utf8' }).trim().split('\n')
    for (const req of [
      './app.inf',
      './app.png',
      './appctrl',
      './preinstall',
      './afterinstall',
      './afteruninstall',
      './bin/msm.gz',
      './web/cgi/webmain',
      './web/cgi/ajax_msm',
      './web/html/main.html',
      './web/html/server_config.html',
      './web/html/server_log.html',
    ]) {
      assert.ok(entries.includes(req), `missing required APX entry ${req}`)
    }
    assert.ok(!entries.includes('./bin/msm'), 'must not include uncompressed ./bin/msm')

    const appInfGb = execFileSync('tar', ['-xOzf', outApx, './app.inf'])
    const appInfUtf8 = execFileSync('iconv', ['-f', 'GB18030', '-t', 'UTF-8'], { input: appInfGb, encoding: 'utf8' })
    assert.match(appInfUtf8, /^app_version="3\.0\.1"$/m)
    assert.match(appInfUtf8, /^app_target="linux-amd64"$/m)
    assert.doesNotMatch(appInfUtf8.trimEnd(), /^\s*$/m, 'app.inf must have no blank lines')
    assert.doesNotMatch(appInfUtf8, /__APP_/)
  } finally {
    fs.rmSync(temp, { recursive: true, force: true })
  }
})

test('custom server uploads keep the mirror installer scripts synchronized', () => {
  const expectedInstallers = new Map([
    ['.github/workflows/daily-build-msm.yml', 'install_cn.sh'],
    ['.github/workflows/daily-build-msm-beta.yml', 'install_beta_cn.sh'],
  ])

  for (const [workflow, installer] of expectedInstallers) {
    const source = fs.readFileSync(path.join(root, workflow), 'utf8')

    assert.ok(
      source.includes(`cp ${installer} upload/install.sh`),
      `${workflow} must upload ${installer} as the mirror install.sh`,
    )
    assert.match(source, /chmod 0755 upload\/install\.sh/)
  }
})

test('all Pages workflows run Wiki regression tests before building and avoid duplicate daily deploys', () => {
  const deploySource = fs.readFileSync(path.join(root, '.github/workflows/deploy.yml'), 'utf8')
  const regressionTests = deploySource.indexOf('name: Run Wiki regression tests')
  const docsBuild = deploySource.indexOf('name: Build with VitePress')

  assert.notEqual(regressionTests, -1, 'deploy.yml must run Wiki regression tests')
  assert.notEqual(docsBuild, -1, 'deploy.yml must build the Wiki')
  assert.ok(regressionTests < docsBuild, 'deploy.yml must test before building')
  assert.match(deploySource, /\n  workflow_call:\n/)
  assert.doesNotMatch(deploySource, /每日构建 MSM（稳定版）|每日构建 MSM（Beta）/)

  for (const workflow of workflows) {
    const source = fs.readFileSync(path.join(root, workflow), 'utf8')
    const pagesJob = source.slice(source.indexOf('\n  pages:\n'))
    assert.match(pagesJob, /if: needs\.prepare\.outputs\.skip == '0'/)
    assert.match(pagesJob, /uses: \.\/\.github\/workflows\/deploy\.yml/)
    assert.doesNotMatch(pagesJob, /actions\/deploy-pages@/)
    assert.doesNotMatch(source, /sshpass -p /)
  }
})

test('stable and Beta releases read repository release notes directly without AI commit summarization', () => {
  for (const workflow of workflows) {
    const source = fs.readFileSync(path.join(root, workflow), 'utf8')
    const notesStep = source.slice(source.indexOf('      - name: 读取仓库发布日志'), source.indexOf('\n  mdns:\n'))

    assert.match(notesStep, /id: release_notes/)
    assert.match(notesStep, /RELEASE_VERSION: \$\{\{ steps\.meta\.outputs\.version \}\}/)
    assert.match(notesStep, /RELEASE_BASE_VERSION: \$\{\{ steps\.meta\.outputs\.base_version \}\}/)
    assert.match(notesStep, /RELEASE_CHANNEL: \$\{\{ steps\.meta\.outputs\.channel \}\}/)
    assert.match(notesStep, /require\('\.\/msm-wiki\/scripts\/read-repo-release-notes\.cjs'\)/)
    assert.match(notesStep, /await loadRepoReleaseNotes\(\{ core \}\)/)
    assert.match(source, /release_notes_base64: \$\{\{ steps\.release_notes\.outputs\.summary_base64 \}\}/)
    assert.match(source, /__MSM_RELEASE_NOTES_PLACEHOLDER__/)
    assert.doesNotMatch(source, /AI_API_KEY|AI_BASE_URL|AI_MODEL|MODELSCOPE_API_KEY|generate-release-summary\.cjs|__MSM_AI_SUMMARY_PLACEHOLDER__/)
    assert.doesNotMatch(notesStep.slice(notesStep.indexOf('script: |')), /\$\{\{/)
  }
})

test('AI health check exercises real inference without publishing or exposing provider errors', () => {
  const source = fs.readFileSync(path.join(root, '.github/workflows/modelscope-health-check.yml'), 'utf8')
  assert.match(source, /workflow_dispatch:/)
  assert.match(source, /permissions:\n\s+contents: read/)
  assert.match(source, /AI_API_KEY: \$\{\{ secrets\.AI_API_KEY \}\}/)
  assert.match(source, /AI_BASE_URL: \$\{\{ secrets\.AI_BASE_URL \|\| vars\.AI_BASE_URL \|\| '' \}\}/)
  assert.match(source, /AI_WIRE_API: \$\{\{ secrets\.AI_WIRE_API \|\| vars\.AI_WIRE_API \|\| 'responses' \}\}/)
  assert.match(source, /AI_REQUIRES_OPENAI_AUTH: \$\{\{ secrets\.AI_REQUIRES_OPENAI_AUTH \|\| vars\.AI_REQUIRES_OPENAI_AUTH \|\| 'true' \}\}/)
  assert.match(source, /run: node test-modelscope-api\.js/)
  assert.doesNotMatch(source, /contents: write|gh release|git push|schedule:/)
  const script = fs.readFileSync(path.join(root, 'test-modelscope-api.js'), 'utf8')
  assert.match(script, /publicModelAttempts\(error\?\.attempts, process\.env\)/)
  assert.doesNotMatch(script, /console\.error\([^\n]*error\?\.message/)
})

test('all MSM build checkouts use the exact source commit selected during prepare', () => {
  for (const workflow of workflows) {
    const source = fs.readFileSync(path.join(root, workflow), 'utf8')
    const checkouts = [...source.matchAll(/repository: msm9527\/msm\n\s+ref: ([^\n]+)/g)]

    assert.equal(checkouts.length, 7, `${workflow}: prepare, mdns cache/build, server build, frontend build, image runtime, desktop build and desktop manifest`)
    assert.equal(checkouts[0][1], workflow === stableWorkflow ? 'main' : 'dev')
    for (const checkout of checkouts.slice(1)) {
      assert.equal(checkout[1], '${{ needs.prepare.outputs.commit_sha }}')
    }
    assert.doesNotMatch(source, /ref: \$\{\{ needs\.prepare\.outputs\.branch \}\}/)
  }
})

test('summary preview reads repository release notes directly without AI or publishing', () => {
  const source = fs.readFileSync(path.join(root, '.github/workflows/release-summary-preview.yml'), 'utf8')

  assert.match(source, /source_ref:[\s\S]*?default: dev/)
  assert.match(source, /version:/)
  assert.match(source, /channel:[\s\S]*?type: choice[\s\S]*?- beta[\s\S]*?- stable/)
  assert.match(source, /permissions:\n\s+contents: read/)
  assert.match(source, /validateReleaseSummaryInputs\(\{/)
  assert.ok(source.indexOf('validateReleaseSummaryInputs') < source.indexOf('repository: msm9527/msm'))
  assert.match(source, /ref: \$\{\{ steps\.inputs\.outputs\.source_ref \}\}/)
  assert.match(source, /token: \$\{\{ secrets\.MSM_REPO_TOKEN \}\}/)
  assert.match(source, /persist-credentials: false/)
  assert.match(source, /require\('\.\/msm-wiki\/scripts\/read-repo-release-notes\.cjs'\)/)
  assert.match(source, /await loadRepoReleaseNotes\(\{[\s\S]*?cwd: path\.resolve\('msm-source'\)/)
  assert.match(source, /name: 上传公开摘要与非敏感计数\n\s+if: always\(\)/)
  assert.match(source, /path: \|\n\s+release-summary-preview\/summary\.md\n\s+release-summary-preview\/metadata\.json\n/)
  assert.doesNotMatch(source, /AI_API_KEY|AI_BASE_URL|AI_MODEL|contents: write|pages:|id-token:|schedule:|workflow_run:|softprops\/|deploy-pages|gh release|git push|go build|npm run docs:build/)
  assert.equal((source.match(/uses: actions\/upload-artifact@/g) || []).length, 1)
})

test('release summary code has a dedicated pull request validation workflow', () => {
  const source = fs.readFileSync(path.join(root, '.github/workflows/release-summary-check.yml'), 'utf8')
  for (const watched of [
    "'scripts/read-repo-release-notes.cjs'",
    "'scripts/ai-release-summary.cjs'",
    "'scripts/release-prompt-budget.cjs'",
    "'scripts/generate-release-summary.cjs'",
    "'test/read-repo-release-notes.test.cjs'",
    "'test/ai-release-summary.test.cjs'",
    "'test/release-prompt-budget.test.cjs'",
    "'test/generate-release-summary.test.cjs'",
    "'.github/workflows/release-summary-preview.yml'",
  ]) assert.match(source, new RegExp(watched.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
  assert.match(source, /node --test[\s\S]*test\/read-repo-release-notes\.test\.cjs[\s\S]*test\/ai-release-summary\.test\.cjs[\s\S]*test\/generate-release-summary\.test\.cjs[\s\S]*test\/release-workflow\.test\.cjs/)
  assert.match(source, /node-version: '24'/)
})

test('3.x releases cache mdns by dns/ source digest, pass explicit libc, and build all 64-bit platform targets without 32-bit arm', () => {
  for (const workflow of workflows) {
    const source = fs.readFileSync(path.join(root, workflow), 'utf8')
    const mdnsJob = source.slice(source.indexOf('\n  mdns:\n'), source.indexOf('\n  build:\n'))
    const buildJob = source.slice(source.indexOf('\n  build:\n'), source.indexOf('\n  frontend:\n'))

    assert.match(source, /mdns_core_source_sha256:/)
    assert.match(source, /mdns_cargo_lock_sha256:/)
    assert.match(mdnsJob, /uses: actions\/cache@v4/)
    assert.match(mdnsJob, /key: mdns-v2-\$\{\{ matrix\.mdns_target \}\}-\$\{\{ needs\.prepare\.outputs\.mdns_toolchain \}\}-\$\{\{ needs\.prepare\.outputs\.mdns_core_source_sha256 \}\}-\$\{\{ needs\.prepare\.outputs\.mdns_cargo_lock_sha256 \}\}/)
    assert.match(mdnsJob, /python3 msm-wiki\/scripts\/prepare-mdns-cache\.py restamp/)
    assert.match(mdnsJob, /--file Dockerfile\.mdns-release/)
    assert.match(mdnsJob, /mdns_target: linux-arm64-musl/)
    assert.match(buildJob, /target: linux-arm64-musl/)
    assert.match(buildJob, /MSM_TARGET_LIBC: \$\{\{ matrix\.libc \}\}/)
    assert.match(buildJob, /MSM_SOURCE_SHA: \$\{\{ needs\.prepare\.outputs\.commit_sha \}\}/)
    assert.match(buildJob, /MSM_RELEASE_MDNS_BINARY/)
    assert.doesNotMatch(mdnsJob, /linux-armv7|linux-armv6|setup-qemu-action/)
    assert.doesNotMatch(buildJob, /linux-armv7|linux-armv6/)
  }
})

test('OpenWrt and RouterOS packaging are mandatory in both stable and Beta and reuse static musl Linux builds', () => {
  for (const workflow of workflows) {
    const source = fs.readFileSync(path.join(root, workflow), 'utf8')
    const openwrt = source.slice(source.indexOf('\n  openwrt:\n'), source.indexOf('\n  routeros:\n'))
    const routeros = source.slice(source.indexOf('\n  routeros:\n'), source.indexOf('\n  release:\n'))
    const release = source.slice(source.indexOf('\n  release:\n'), source.indexOf('\n  docker:\n'))

    assert.match(openwrt, /needs: \[prepare, build\]/)
    assert.match(openwrt, /target: \[linux-amd64-musl, linux-arm64-musl\]/)
    assert.match(openwrt, /name: msm-\$\{\{ needs\.prepare\.outputs\.version \}\}-\$\{\{ matrix\.target \}\}/)
    assert.match(openwrt, /python3 \.github\/openwrt\/build-packages\.py[\s\S]*?--format all/)
    assert.match(openwrt, /dist\/openwrt\/\*\.ipk\n\s+dist\/openwrt\/\*\.apk/)
    assert.match(openwrt, /if-no-files-found: error/)
    assert.doesNotMatch(openwrt, /continue-on-error|if-no-files-found: ignore/)

    assert.match(routeros, /needs: \[prepare, build\]/)
    assert.match(routeros, /source_target: linux-amd64-musl/)
    assert.match(routeros, /source_target: linux-arm64-musl/)
    assert.doesNotMatch(routeros, /linux-armv7|setup-qemu-action/)
    assert.match(routeros, /--file \.\/Dockerfile\.routeros/)
    assert.match(routeros, /python3 scripts\/export-routeros-tar\.py convert/)
    assert.match(routeros, /python3 scripts\/export-routeros-tar\.py verify/)
    assert.match(routeros, /if-no-files-found: error/)

    assert.match(release, /needs: \[prepare, build, openwrt, routeros\]/)
    assert.match(release, /\$\{\{ steps\.release_assets\.outputs\.openwrt_section \}\}/)
    assert.match(release, /\$\{\{ steps\.release_assets\.outputs\.routeros_section \}\}/)
    assert.match(source, /CGO_ENABLED: \$\{\{ matrix\.goos == 'darwin' && '1' \|\| '0' \}\}/)
    assert.match(source, /if \[ -f \.\.\/scripts\/prepare-embedded-frontend\.sh \]; then\n\s+bash \.\.\/scripts\/prepare-embedded-frontend\.sh\n\s+else/)
  }
})

function workflowShellStep(source, name) {
  const marker = `      - name: ${name}\n`
  const start = source.indexOf(marker)
  assert.notEqual(start, -1, `missing step ${name}`)
  const remaining = source.slice(start + marker.length)
  const step = remaining.split(/\n      - name:|\n  [a-z]/, 1)[0]
  const run = step.split('        run: |\n')[1]
  assert.ok(run, `missing run script in ${name}`)
  return run.replace(/^          /gm, '')
}

function withReleaseFixture(workflow, callback) {
  const os = require('node:os')
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'msm-release-openwrt-'))
  const version = workflow.includes('-beta') ? 'beta-1.5.0' : '1.5.0'
  const apkVersion = workflow.includes('-beta') ? '1.5.0_beta' : '1.5.0'
  const ipkVersion = workflow.includes('-beta') ? '1.5.0_beta' : '1.5.0'
  const names = [
    `msm-${version}-linux-amd64.tar.gz`,
    `msm-${version}-linux-arm64.tar.gz`,
    `msm-${version}-linux-amd64-panabit.apx`,
    `msm-${version}-routeros-amd64.tar`,
    `msm-${version}-routeros-arm64.tar`,
    `msm_${ipkVersion}-r1_x86_64.ipk`,
    `msm-${apkVersion}-r1_x86_64.apk`,
    `msm_${ipkVersion}-r1_aarch64_generic.ipk`,
    `msm-${apkVersion}-r1_aarch64_generic.apk`,
    `luci-app-msm_${ipkVersion}-r2_all.ipk`,
    `luci-app-msm-${apkVersion}-r2_all.apk`,
  ]
  fs.mkdirSync(path.join(temp, 'dist', 'fixture'), { recursive: true })
  for (const name of names) fs.writeFileSync(path.join(temp, 'dist', 'fixture', name), `${name}\n`)
  fs.writeFileSync(path.join(temp, 'install_cn.sh'), '#!/bin/sh\n')
  fs.writeFileSync(path.join(temp, 'install_beta_cn.sh'), '#!/bin/sh\n')
  try {
    callback({ temp, version, names })
  } finally {
    fs.rmSync(temp, { recursive: true, force: true })
  }
}

function runWorkflowScript(source, name, { temp, version, target = 'linux-amd64' }) {
  const { spawnSync } = require('node:child_process')
  // GitHub uses Bash 5 and GNU coreutils. Supply their small missing pieces on macOS.
  const compatibility = `
if [ "\${BASH_VERSINFO[0]}" -lt 4 ]; then
  mapfile() {
    local map_name="$2" map_value map_quoted map_index=0
    eval "$map_name=()"
    while IFS= read -r map_value; do
      printf -v map_quoted '%q' "$map_value"
      eval "$map_name[$map_index]=$map_quoted"
      map_index=$((map_index + 1))
    done
  }
fi
if ! command -v sha256sum >/dev/null 2>&1; then
  sha256sum() { shasum -a 256 "$@"; }
fi
`
  const script = workflowShellStep(source, name)
    .replaceAll('${{ needs.prepare.outputs.version }}', version)
    .replaceAll('${{ matrix.target }}', target)
  assert.doesNotMatch(script, /\$\{\{/)
  return spawnSync('bash', ['-c', compatibility + script], {
    cwd: temp,
    env: { ...process.env, GITHUB_OUTPUT: path.join(temp, 'step-output') },
    encoding: 'utf8',
  })
}

test('both stable and Beta releases attach, checksum and mirror OpenWrt, RouterOS, and CLI packages', () => {
  const { createHash } = require('node:crypto')
  for (const workflow of workflows) {
    const source = fs.readFileSync(path.join(root, workflow), 'utf8')
    withReleaseFixture(workflow, (fixture) => {
      const collected = runWorkflowScript(source, '收集 Release 附件', fixture)
      assert.equal(collected.status, 0, collected.stderr)
      const outputs = fs.readFileSync(path.join(fixture.temp, 'step-output'), 'utf8')
      const checksums = fs.readFileSync(path.join(fixture.temp, 'dist', 'SHA256SUMS'), 'utf8')
      assert.match(outputs, /openwrt_section<<EOF/)
      assert.match(outputs, /routeros_section<<EOF/)
      assert.match(outputs, /OpenWrt IPK\/APK、LuCI 插件、RouterOS 容器包/)
      for (const name of fixture.names) {
        assert.ok(outputs.includes(`dist/fixture/${name}\n`), `missing attachment ${name}`)
        assert.ok(checksums.includes(`${createHash('sha256').update(`${name}\n`).digest('hex')}  ${name}\n`))
        if (/\.(?:ipk|apk|tar)$/.test(name)) {
          assert.ok(outputs.includes(`/releases/download/${fixture.version}/${name}`), `missing download link ${name}`)
        }
      }
      const uploaded = runWorkflowScript(source, '准备上传文件', fixture)
      assert.equal(uploaded.status, 0, uploaded.stderr)
      assert.deepEqual(fs.readdirSync(path.join(fixture.temp, 'upload', fixture.version)).sort(),
        [...fixture.names, 'SHA256SUMS'].sort())
      assert.equal(fs.readFileSync(path.join(fixture.temp, 'upload', fixture.version, 'SHA256SUMS'), 'utf8'), checksums)
    })
  }
})

test('stable and Beta releases refuse missing OpenWrt or RouterOS artifacts and still succeed without optional Panabit', () => {
  for (const workflow of workflows) {
    const source = fs.readFileSync(path.join(root, workflow), 'utf8')
    withReleaseFixture(workflow, (fixture) => {
      for (const name of fixture.names.filter((name) => name.endsWith('.apx'))) {
        fs.unlinkSync(path.join(fixture.temp, 'dist', 'fixture', name))
      }
      const withoutPanabit = runWorkflowScript(source, '收集 Release 附件', fixture)
      assert.equal(withoutPanabit.status, 0, withoutPanabit.stderr)
      const outputs = fs.readFileSync(path.join(fixture.temp, 'step-output'), 'utf8')
      assert.match(outputs, /openwrt_section<<EOF/)
      assert.match(outputs, /routeros_section<<EOF/)
      assert.match(outputs, /download_note=.*OpenWrt IPK\/APK、LuCI 插件、RouterOS 容器包/)

      for (const name of fixture.names.filter((name) => name.endsWith('.tar'))) {
        fs.unlinkSync(path.join(fixture.temp, 'dist', 'fixture', name))
      }
      const missingRouteros = runWorkflowScript(source, '收集 Release 附件', fixture)
      assert.notEqual(missingRouteros.status, 0)
      assert.match(missingRouteros.stderr, /缺少 RouterOS 容器离线包/)

      for (const name of fixture.names.filter((name) => /\.(?:ipk|apk)$/.test(name))) {
        fs.unlinkSync(path.join(fixture.temp, 'dist', 'fixture', name))
      }
      const missingOpenwrt = runWorkflowScript(source, '收集 Release 附件', fixture)
      assert.notEqual(missingOpenwrt.status, 0)
      assert.match(missingOpenwrt.stderr, /缺少 OpenWrt 安装包/)
    })
  }
})

test('Beta builds do not require the removed OpenWrt backport compatibility script', () => {
  for (const workflow of [betaWorkflow]) {
    const source = fs.readFileSync(path.join(root, workflow), 'utf8')
    assert.equal(source.includes('验证 OpenWrt 运行时兼容性'), false)
    assert.equal(source.includes('check-openwrt-compatibility.sh'), false)
    assert.ok(source.indexOf('      - name: 编译 MSM（发布加固版）') > source.indexOf('\n  build:\n'))
  }
})

test('CLI packaging supports pre-Caddy sources and requires complete notices for Caddy builds', () => {
  const { execFileSync } = require('node:child_process')
  const notices = new Map([
    ['THIRD_PARTY_NOTICES.md', 'THIRD_PARTY_NOTICES.md'],
    ['docs/OSS_PROVENANCE.md', 'OSS_PROVENANCE.md'],
    ['licenses/CADDY-APACHE-2.0.txt', 'licenses/CADDY-APACHE-2.0.txt'],
  ])
  for (const workflow of workflows) {
    const source = fs.readFileSync(path.join(root, workflow), 'utf8')
    for (const scenario of ['legacy', 'optional notice', 'caddy', 'caddy single-line', 'gorm patched', 'gorm license missing', ...notices.keys()]) {
      withReleaseFixture(workflow, (fixture) => {
        fs.mkdirSync(path.join(fixture.temp, 'scripts'))
        fs.mkdirSync(path.join(fixture.temp, 'backend'))
        fs.writeFileSync(path.join(fixture.temp, 'scripts', 'build-release-msm.sh'), '#!/bin/sh\nprintf "MSM fixture\\n" > "$1"\n')
        fs.writeFileSync(path.join(fixture.temp, 'scripts', 'embed-executable-sha256.sh'), '#!/bin/sh\nexit 0\n')
        fs.writeFileSync(path.join(fixture.temp, 'scripts', 'verify-executable-sha256.sh'), '#!/bin/sh\ntest -s "$1"\n')
        const hasCaddy = scenario !== 'legacy' && scenario !== 'optional notice'
        fs.writeFileSync(path.join(fixture.temp, 'backend', 'go.mod'),
          `module msm\n${hasCaddy ? (scenario === 'caddy single-line' ? 'require github.com/caddyserver/caddy/v2 v2.11.4\n' : 'require (\n\tgithub.com/caddyserver/caddy/v2 v2.11.4\n)\n') : ''}`)
        const patchedGorm = scenario.startsWith('gorm ')
        if (patchedGorm) {
          fs.appendFileSync(path.join(fixture.temp, 'backend', 'go.mod'), 'replace gorm.io/gorm => ./third_party/gorm\n')
          if (scenario !== 'gorm license missing') {
            fs.mkdirSync(path.join(fixture.temp, 'licenses'), { recursive: true })
            fs.writeFileSync(path.join(fixture.temp, 'licenses/GORM-MIT.txt'), 'GORM upstream MIT fixture\n')
          }
        }
        const included = []
        for (const [notice, destination] of notices) {
          if (scenario === 'legacy' || scenario === notice) continue
          if (scenario === 'optional notice' && notice !== 'THIRD_PARTY_NOTICES.md') continue
          fs.mkdirSync(path.dirname(path.join(fixture.temp, notice)), { recursive: true })
          fs.writeFileSync(path.join(fixture.temp, notice), `${notice} original contents\n`)
          included.push(destination)
        }
        const packaged = runWorkflowScript(source, '编译 MSM（发布加固版）', fixture)
        if (scenario === 'gorm license missing') {
          assert.notEqual(packaged.status, 0)
          assert.match(packaged.stderr, /local GORM source requires licenses\/GORM-MIT.txt/)
          return
        }
        if (patchedGorm) included.push('licenses/GORM-MIT.txt')
        if (notices.has(scenario)) {
          assert.notEqual(packaged.status, 0, `Caddy build must reject missing ${scenario}`)
          assert.ok(packaged.stderr.includes(`含 Caddy 的发布版本缺少开源声明: ${scenario}`), packaged.stderr)
          return
        }
        assert.equal(packaged.status, 0, `${scenario}: ${packaged.stderr}`)
        const archive = path.join(fixture.temp, 'dist', `msm-${fixture.version}-linux-amd64.tar.gz`)
        const entries = execFileSync('tar', ['-tzf', archive], { encoding: 'utf8' }).trim().split('\n')
        assert.deepEqual(entries, ['msm', ...included], `${workflow}: ${scenario}`)
        if (patchedGorm) {
          assert.equal(execFileSync('tar', ['-xOzf', archive, 'licenses/GORM-MIT.txt'], { encoding: 'utf8' }), 'GORM upstream MIT fixture\n')
        }
        for (const [notice, destination] of notices) {
          if (!included.includes(destination)) continue
          assert.equal(execFileSync('tar', ['-xOzf', archive, destination], { encoding: 'utf8' }), `${notice} original contents\n`)
        }
      })
    }
  }
})

test('CLI packaging enforces 3.x Gin/Cast MIT notices and includes macOS mdns + Resources/mdns sidecars', () => {
  const { execFileSync } = require('node:child_process')
  for (const workflow of workflows) {
    const source = fs.readFileSync(path.join(root, workflow), 'utf8')
    // 1. Missing GIN-MIT.txt / CAST-MIT.txt when local replace exists must fail.
    for (const [mod, dir, license] of [
      ['github.com/gin-gonic/gin', './third_party/gin', 'licenses/GIN-MIT.txt'],
      ['github.com/spf13/cast', './third_party/cast', 'licenses/CAST-MIT.txt'],
    ]) {
      withReleaseFixture(workflow, (fixture) => {
        fs.mkdirSync(path.join(fixture.temp, 'scripts'))
        fs.mkdirSync(path.join(fixture.temp, 'backend'))
        fs.writeFileSync(path.join(fixture.temp, 'scripts', 'build-release-msm.sh'), '#!/bin/sh\nprintf "MSM fixture\\n" > "$1"\n')
        fs.writeFileSync(path.join(fixture.temp, 'scripts', 'embed-executable-sha256.sh'), '#!/bin/sh\nexit 0\n')
        fs.writeFileSync(path.join(fixture.temp, 'scripts', 'verify-executable-sha256.sh'), '#!/bin/sh\ntest -s "$1"\n')
        fs.writeFileSync(path.join(fixture.temp, 'backend', 'go.mod'), `module msm\nreplace ${mod} => ${dir}\n`)
        const res = runWorkflowScript(source, '编译 MSM（发布加固版）', fixture)
        assert.notEqual(res.status, 0)
        assert.ok(res.stderr.includes(license), res.stderr)
      })
    }

    // 2. macOS 3.x packaging includes mdns + Resources/mdns + sha256 + manifest + GORM/GIN/CAST MIT licenses.
    withReleaseFixture(workflow, (fixture) => {
      fs.mkdirSync(path.join(fixture.temp, 'scripts'))
      fs.mkdirSync(path.join(fixture.temp, 'backend'))
      fs.mkdirSync(path.join(fixture.temp, 'licenses'))
      fs.writeFileSync(path.join(fixture.temp, 'scripts', 'build-release-msm.sh'), `#!/bin/sh
set -eu
out="$1"
dir="$(dirname "$out")"
printf "MSM darwin fixture\\n" > "$out"
printf "mdns darwin fixture\\n" > "$dir/mdns"
chmod 0755 "$dir/mdns"
printf "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa  mdns\\n" > "$dir/mdns.sha256"
printf "format=msm-mdns-artifact-v2\\n" > "$dir/mdns.manifest"
mkdir -p "$dir/Resources"
cp "$dir/mdns" "$dir/Resources/mdns"
cp "$dir/mdns.sha256" "$dir/Resources/mdns.sha256"
cp "$dir/mdns.manifest" "$dir/Resources/mdns.manifest"
`)
      fs.writeFileSync(path.join(fixture.temp, 'scripts', 'embed-executable-sha256.sh'), '#!/bin/sh\nexit 0\n')
      fs.writeFileSync(path.join(fixture.temp, 'scripts', 'verify-executable-sha256.sh'), '#!/bin/sh\ntest -s "$1"\n')
      fs.writeFileSync(path.join(fixture.temp, 'backend', 'go.mod'),
        'module msm\nreplace gorm.io/gorm => ./third_party/gorm\nreplace github.com/gin-gonic/gin => ./third_party/gin\nreplace github.com/spf13/cast => ./third_party/cast\n')
      fs.writeFileSync(path.join(fixture.temp, 'THIRD_PARTY_NOTICES.md'), 'notices\n')
      for (const lic of ['GORM-MIT.txt', 'GIN-MIT.txt', 'CAST-MIT.txt']) {
        fs.writeFileSync(path.join(fixture.temp, 'licenses', lic), `${lic}\n`)
      }
      const origGoos = process.env.GOOS
      process.env.GOOS = 'darwin'
      try {
        const res = runWorkflowScript(source, '编译 MSM（发布加固版）', { ...fixture, target: 'darwin-arm64' })
        assert.equal(res.status, 0, res.stderr)
      } finally {
        if (origGoos === undefined) delete process.env.GOOS
        else process.env.GOOS = origGoos
      }
      const archive = path.join(fixture.temp, 'dist', `msm-${fixture.version}-darwin-arm64.tar.gz`)
      const entries = execFileSync('tar', ['-tzf', archive], { encoding: 'utf8' }).trim().split('\n')
      assert.deepEqual(entries, [
        'msm',
        'mdns',
        'mdns.sha256',
        'mdns.manifest',
        'Resources/mdns',
        'Resources/mdns.sha256',
        'Resources/mdns.manifest',
        'THIRD_PARTY_NOTICES.md',
        'licenses/GORM-MIT.txt',
        'licenses/GIN-MIT.txt',
        'licenses/CAST-MIT.txt',
      ])
    })
  }
})

test('stable and Beta releases require real APK lifecycle checks in the amd64-musl OpenWrt job', () => {
  for (const workflow of workflows) {
    const source = fs.readFileSync(path.join(root, workflow), 'utf8')
    const openwrt = source.slice(source.indexOf('\n  openwrt:\n'), source.indexOf('\n  routeros:\n'))
    assert.match(openwrt, /name: Setup Node\.js for OpenWrt checks\n\s+if: matrix\.target == 'linux-amd64-musl'\n\s+uses: actions\/setup-node@v4\n\s+with:\n\s+node-version: '22'/)
    assert.match(openwrt, /name: 验证真实 APK 安装、升级和卸载\n\s+if: matrix\.target == 'linux-amd64-musl'\n\s+env:\n\s+MSM_TEST_APK: '1'\n\s+run: node --test test\/openwrt-package\*\.test\.cjs/)
    assert.ok(openwrt.indexOf('name: 验证真实 APK 安装、升级和卸载') < openwrt.indexOf('name: 上传 OpenWrt IPK / APK 产物'))
    assert.doesNotMatch(openwrt, /continue-on-error/)
  }
})

test('OpenWrt pull request checks are path-scoped, read-only and exercise real APK packages', () => {
  const source = fs.readFileSync(path.join(root, '.github/workflows/openwrt-check.yml'), 'utf8')
  assert.match(source, /pull_request:\n\s+paths:/)
  assert.match(source, /push:\n\s+branches: \[main\]\n\s+paths:/)
  const triggers = source.slice(source.indexOf('\non:\n'), source.indexOf('\npermissions:\n'))
  for (const watchedPath of [
    '.github/openwrt/**',
    '.github/workflows/openwrt-check.yml',
    ...workflows,
    'Dockerfile.routeros',
    'scripts/prepare-mdns-cache.py',
    'scripts/export-routeros-tar.py',
    'test/openwrt-*.test.cjs',
    'test/release-workflow.test.cjs',
    'test/mdns-cache.test.cjs',
    'test/routeros-package.test.cjs',
  ]) {
    assert.equal(triggers.split(`'${watchedPath}'`).length - 1, 2, `${watchedPath} must trigger pull requests and branch pushes`)
  }
  assert.match(source, /permissions:\n\s+contents: read/)
  assert.match(source, /persist-credentials: false/)
  assert.match(source, /node-version: '22'/)
  assert.match(source, /actionlint_1\.7\.12_linux_amd64\.tar\.gz/)
  assert.match(source, /sha256sum -c -/)
  assert.match(source, /MSM_TEST_APK: '1'\n\s+run: node --test test\/openwrt-\*\.test\.cjs test\/release-workflow\.test\.cjs test\/mdns-cache\.test\.cjs test\/routeros-package\.test\.cjs/)
  assert.doesNotMatch(source, /pull_request_target|secrets\.|contents: write|npm ci|continue-on-error|git push|gh release|upload-artifact|deploy-pages/)
})


test('forced releases update existing assets and fail if any attachment cannot be published', () => {
  for (const workflow of workflows) {
    const source = fs.readFileSync(path.join(root, workflow), 'utf8')
    assert.match(source, /if \[ "\$\{FORCE_UPDATE\}" != "true" \]; then[\s\S]*?echo "skip=1"/)
    assert.match(source, /echo "skip=0"/)
    assert.match(source, /needs\.prepare\.outputs\.skip == '0'/)
    assert.match(source, /makeLatest: (?:true|false)/)
    assert.match(source, /prerelease: (?:true|false)/)
    assert.match(source, /uses: ncipollo\/release-action@v1[\s\S]*?allowUpdates: true\n\s+replacesArtifacts: true\n\s+artifactErrorsFailBuild: true\n\s+artifacts: \$\{\{ steps\.release_assets\.outputs\.paths \}\}/)
    assert.doesNotMatch(source, /removeArtifacts: true|skipIfReleaseExists: true|updateOnlyUnreleased: true/)
  }
})

test('native macOS desktop publishing builds SwiftUI bundles, reuses hardened CLI, and publishes manifest last', () => {
  for (const workflow of [...workflows, '.github/workflows/publish-desktop-dmg.yml']) {
    const source = fs.readFileSync(path.join(root, workflow), 'utf8')
    assert.doesNotMatch(source, /dtolnay\/rust-toolchain|src-tauri|tauri build|TAURI_SIGNING_PRIVATE_KEY|"pubkey"\s*:|Cargo\.lock/)
    assert.match(source, /runs_on: macos-26-intel/)
    assert.match(source, /runs_on: macos-26\n/)
    assert.match(source, /swift test/)
    assert.match(source, /MSM_PREBUILT_BACKEND_BIN="\$DIST_ROOT\/msm"[\s\S]*?bash scripts\/build-macos-app\.sh[\s\S]*?--skip-backend/)
    assert.match(source, /cmp -s "\$DIST_ROOT\/msm" "\$BUNDLED_MSM"/)
    assert.match(source, /codesign --verify --deep --strict --verbose=4 "\$APP_PATH"/)
    assert.match(source, /codesign --verify --strict --verbose=4 "\$BUNDLED_MSM"/)
    assert.match(source, /COPYFILE_DISABLE=1 tar --no-xattrs -czf "\$UPDATER_TEMP" -C "\$APP_OUT" "msm-desktop\.app"/)
    assert.match(source, /gh release upload[\s\S]*?\.dmg/)

    const manifestJob = source.slice(source.indexOf('\n  desktop-manifest:\n'))
    assert.notEqual(source.indexOf('\n  desktop-manifest:\n'), -1, `${workflow} must define desktop-manifest job`)
    assert.match(manifestJob, /needs: \[[^\]]*desktop\]/)
    assert.match(manifestJob, /node scripts\/generate-desktop-update-manifest\.mjs/)
    const archiveUpload = manifestJob.indexOf('"$ARM64_ARCHIVE"')
    const manifestUpload = manifestJob.indexOf('"dist/msm-desktop-latest.json"')
    assert.ok(archiveUpload !== -1 && manifestUpload !== -1 && archiveUpload < manifestUpload,
      `${workflow} must upload both updater archives before msm-desktop-latest.json`)
  }
})

test('DMG repair pins source to the published release and verifies CLI checksums', () => {
  const source = fs.readFileSync(path.join(root, '.github/workflows/publish-desktop-dmg.yml'), 'utf8')
  const checkouts = [...source.matchAll(/repository: msm9527\/msm\n\s+ref: ([^\n]+)/g)]
  assert.equal(checkouts.length, 2, 'publish-desktop-dmg must pin both desktop and desktop-manifest checkouts')
  for (const checkout of checkouts) {
    assert.equal(checkout[1], '${{ inputs.source_commit }}')
  }
  assert.match(source, /grep -Fq "https:\/\/github\.com\/msm9527\/msm\/commit\/\$\{SOURCE_COMMIT\}\)"/)
  assert.match(source, /source version does not match release/)
  assert.match(source, /found != 1/)
  assert.match(source, /shasum -a 256 -c expected\.sha256/)
  assert.doesNotMatch(source, /force_update|gh release create|git push/)
})

test('core release baseline lookup ignores standalone companion tags like assistant-v*', () => {
  const stableSource = fs.readFileSync(path.join(root, stableWorkflow), 'utf8')
  const betaSource = fs.readFileSync(path.join(root, betaWorkflow), 'utf8')

  assert.match(stableSource, /\.tag_name \| test\("\^v\?\[0-9\]\+\\\\\.\[0-9\]\+\\\\\.\[0-9\]\+\$"\)/)
  assert.match(stableSource, /\.tag_name \| test\("\^beta-\[0-9\]\+\\\\\.\[0-9\]\+\\\\\.\[0-9\]\+\$"\)/)
  assert.match(betaSource, /\.tag_name \| test\("\^beta-\[0-9\]\+\\\\\.\[0-9\]\+\\\\\.\[0-9\]\+\$"\)/)
})

test('standalone MSM Assistant publish workflow distributes static assets without creating msm-wiki GitHub Releases', () => {
  const source = fs.readFileSync(path.join(root, '.github/workflows/publish-assistant.yml'), 'utf8')
  const deploySource = fs.readFileSync(path.join(root, '.github/workflows/deploy.yml'), 'utf8')
  const guideDoc = fs.readFileSync(path.join(root, 'docs/zh/guide/assistant.md'), 'utf8')
  const releasesDoc = fs.readFileSync(path.join(root, 'docs/zh/guide/releases-assistant.md'), 'utf8')

  assert.match(source, /repository: msm9527\/msm-assistant/)
  assert.match(source, /TARGET_REL_DIR="docs\/public\/downloads\/assistant\/v\$\{VERSION\}"/)
  assert.match(source, /docs\/public\/downloads\/assistant\/latest\.json/)
  assert.doesNotMatch(source, /ncipollo\/release-action|gh release create|gh release upload/)
  assert.match(deploySource, /-\s*发布 MSM Assistant 浏览器扩展/)

  for (const doc of [guideDoc, releasesDoc]) {
    assert.match(doc, /https:\/\/doc\.msmbox\.net\/downloads\/assistant\/v2\.1\.0\/msm-assistant-2\.1\.0-chrome\.zip/)
    assert.doesNotMatch(doc, /github\.com\/msm9527\/msm-wiki\/releases\/(?:tag|download)\/assistant-/)
  }

  for (const version of ['2.0.0', '2.1.0']) {
    const dir = path.join(root, `docs/public/downloads/assistant/v${version}`)
    const sums = fs.readFileSync(path.join(dir, 'SHA256SUMS'), 'utf8')
    for (const browser of ['chrome', 'edge', 'firefox']) {
      const filename = `msm-assistant-${version}-${browser}.zip`
      assert.ok(fs.existsSync(path.join(dir, filename)), `missing static assistant package ${filename}`)
      assert.match(sums, new RegExp(`[0-9a-f]{64}\\s+${filename.replace(/\./g, '\\.')}`, 'i'))
    }
  }
})
