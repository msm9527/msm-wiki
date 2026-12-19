const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const {
  resolveRepoReleaseNotesPath,
  extractRepoReleaseNotesBody,
  loadRepoReleaseNotes,
} = require('../scripts/read-repo-release-notes.cjs');
const { renderReleasePage } = require('../scripts/update-release-page.cjs');

function makeTempRepo(t, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'msm-repo-notes-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [relPath, content] of Object.entries(files)) {
    const absPath = path.join(dir, relPath);
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    fs.writeFileSync(absPath, content, 'utf8');
  }
  return dir;
}

const VALID_NOTES = `# MSM v3.0.0 发布日志

> 对应 \`.version\`：\`3.0.0\`

### 🎉 本次亮点

- **内置原生 Rust DNS 引擎（\`mdns\`）**：正式取代外置 MosDNS，单二进制开箱即用。
- **2.x ↔ 3.0 无损升级与回退**：宿主机、Docker 与 OpenWrt 均支持无损回退。

### 🆕 新增功能

- **双机主备高可用（HA）**：支持 Floating VIP 与自动配置同步。

### 🐛 问题修复

- **代理核心兼容修复**：修复 Mihomo Meta 与 Sing-Box 规则投影边界问题。

### 📌 升级提醒

- **升级提示**：建议确认核心运行状态正常后再切换主路由流量。
`;

test('resolveRepoReleaseNotesPath prefers beta-specific notes for beta channel and falls back to v<version>.md', (t) => {
  const repo = makeTempRepo(t, {
    '.version': '3.0.0\n',
    'docs/releases/v3.0.0.md': VALID_NOTES,
  });

  const stable = resolveRepoReleaseNotesPath({ cwd: repo, channel: 'stable' });
  assert.equal(stable.baseVersion, '3.0.0');
  assert.equal(stable.relPath, 'docs/releases/v3.0.0.md');

  const betaFallback = resolveRepoReleaseNotesPath({ cwd: repo, version: 'beta-3.0.0', channel: 'beta' });
  assert.equal(betaFallback.relPath, 'docs/releases/v3.0.0.md');

  fs.writeFileSync(path.join(repo, 'docs/releases/beta-3.0.0.md'), VALID_NOTES);
  const betaSpecific = resolveRepoReleaseNotesPath({ cwd: repo, version: 'beta-3.0.0', channel: 'beta' });
  assert.equal(betaSpecific.relPath, 'docs/releases/beta-3.0.0.md');
});

test('extractRepoReleaseNotesBody strips H1/quotes, normalizes public Clash naming, and validates structure', () => {
  const parsed = extractRepoReleaseNotesBody(VALID_NOTES);
  assert.ok(parsed.summary.startsWith('### 🎉 本次亮点'));
  assert.doesNotMatch(parsed.summary, /^# MSM/mu);
  assert.doesNotMatch(parsed.summary, /Mihomo/u);
  assert.match(parsed.summary, /Clash Meta/u);
  assert.equal(parsed.highlightCount, 2);
  assert.equal(parsed.detailedCount, 2);
  assert.equal(parsed.itemCount, 5);

  assert.throws(() => extractRepoReleaseNotesBody('### 未知分类\n\n- 内容\n'), /未识别的分类标题/u);
  assert.throws(() => extractRepoReleaseNotesBody('### 🆕 新增功能\n\n```sh\necho hi\n```\n'), /代码围栏/u);
  assert.throws(() => extractRepoReleaseNotesBody('### 🆕 新增功能\n\n- <div>raw</div>\n'), /原始 HTML/u);
  assert.throws(() => extractRepoReleaseNotesBody('### 🆕 新增功能\n\n- 激活码 MSM-PRO-1234567890-ABCD\n'), /密钥或授权码/u);
  assert.throws(() => extractRepoReleaseNotesBody('### 🎉 本次亮点\n\n- 仅有亮点没有详细分类\n'), /至少需要包含一个详细更新分类/u);
});

test('loadRepoReleaseNotes emits Actions outputs, writes preview artifacts, and renders cleanly into Wiki release pages', async (t) => {
  const repo = makeTempRepo(t, {
    '.version': '3.0.0\n',
    'docs/releases/v3.0.0.md': VALID_NOTES,
  });
  const artifactDir = path.join(repo, 'preview-out');
  const outputs = {};
  const summaryChunks = [];
  const core = {
    setOutput(key, value) { outputs[key] = value; },
    info() {},
    summary: {
      addRaw(text) { summaryChunks.push(text); return this; },
      async write() {},
    },
  };

  const result = await loadRepoReleaseNotes({
    core,
    cwd: repo,
    env: {
      RELEASE_VERSION: '3.0.0',
      RELEASE_BASE_VERSION: '3.0.0',
      RELEASE_CHANNEL: 'stable',
    },
    artifactDirectory: artifactDir,
  });

  assert.equal(result.status, 'repo');
  assert.equal(result.sourcePath, 'docs/releases/v3.0.0.md');
  assert.equal(outputs.status, 'repo');
  assert.equal(outputs.source_path, 'docs/releases/v3.0.0.md');
  assert.equal(Buffer.from(outputs.summary_base64, 'base64').toString('utf8'), result.summary);
  assert.match(summaryChunks.join('\n'), /未调用 AI/u);
  assert.equal(fs.readFileSync(path.join(artifactDir, 'summary.md'), 'utf8').trim(), result.summary);
  const metadata = JSON.parse(fs.readFileSync(path.join(artifactDir, 'metadata.json'), 'utf8'));
  assert.equal(metadata.status, 'repo');
  assert.equal(metadata.sourcePath, 'docs/releases/v3.0.0.md');

  // Verify rendered output integrates cleanly into docs/zh/guide/releases.md.
  const currentReleases = fs.readFileSync(path.join(__dirname, '..', 'docs/zh/guide/releases.md'), 'utf8');
  const nextReleases = renderReleasePage(currentReleases, {
    version: '3.0.0',
    baseVersion: '3.0.0',
    channel: 'stable',
    channelName: '稳定版',
    aiSummary: result.summary,
    commitSha: '6174834',
    commitShaFull: '6174834610000000000000000000000000000000',
    commitMessage: 'release: v3.0.0',
    commitAuthor: 'msm',
    commitDate: '2026-12-19 19:00:00 CST',
    releaseDownloadNote: '同一发布页内提供各平台二进制与校验清单',
    latestVersionMarker: '## 🚀 最新稳定版本',
    historyVersionMarker: '## 📚 历史版本',
    releasesPath: 'docs/zh/guide/releases.md',
  });
  assert.match(nextReleases, /data-version="3\.0\.0"/u);
  assert.match(nextReleases, /双机主备高可用/u);
  assert.doesNotMatch(nextReleases, /Mihomo/u);
});

test('loadRepoReleaseNotes fails clearly when the repository release notes file is missing', async (t) => {
  const repo = makeTempRepo(t, { '.version': '3.0.1\n' });
  await assert.rejects(
    () => loadRepoReleaseNotes({
      cwd: repo,
      env: { RELEASE_VERSION: '3.0.1', RELEASE_BASE_VERSION: '3.0.1', RELEASE_CHANNEL: 'stable' },
    }),
    /未找到版本 3\.0\.1 的仓库发布日志.*docs\/releases\/v3\.0\.1\.md/u,
  );
});
