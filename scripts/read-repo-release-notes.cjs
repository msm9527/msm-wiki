const fs = require('node:fs');
const path = require('node:path');
const { SECTION_DEFS, parseSummary } = require('./update-release-page.cjs');

const MAX_BYTES = 80000;
const MAX_HIGHLIGHTS = 6;
const SEMVER_PATTERN = /^\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)?$/u;
const PLACEHOLDER_PATTERN = /^(?:TBD|TODO|FIXME|WIP|暂无|待补充|待完善|\.\.\.|—|-)$/iu;
const SECRET_PATTERN = /(?:ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9]{20,}|MSM-PRO-[A-Za-z0-9-]+|BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY)/u;
const RAW_HTML_PATTERN = /<\/?(?:script|iframe|style|div|span|table|img|a|p|ol|ul|li|details|summary)\b/iu;
const FORBIDDEN_CONTEXT_PATTERN = /(?:^```|^~~~|^diff --git |^@@\s|^\+\+\+ b\/|^--- a\/|提交上下文（共|Diff 摘要:)/mu;

const SECTION_ORDER = [
  'highlights',
  'deprecated',
  'security',
  'performance',
  'major',
  'added',
  'changed',
  'fixed',
  'notes',
];

function normalizeBaseVersion(rawVersion) {
  const trimmed = String(rawVersion || '').trim();
  const stripped = trimmed.replace(/^beta-/iu, '').replace(/^v/iu, '');
  if (!SEMVER_PATTERN.test(stripped)) {
    throw new Error(`无效的版本号，无法定位仓库发布日志: ${trimmed || '(空)'}`);
  }
  return stripped;
}

function resolveRepoReleaseNotesPath({ cwd = process.cwd(), version = '', baseVersion = '', channel = 'stable' } = {}) {
  if (!['stable', 'beta'].includes(channel)) {
    throw new Error('channel 仅支持 stable 或 beta');
  }
  let rawBase = String(baseVersion || version || '').trim();
  if (!rawBase) {
    const versionFile = path.join(cwd, '.version');
    if (fs.existsSync(versionFile)) {
      rawBase = fs.readFileSync(versionFile, 'utf8').trim();
    }
  }
  const base = normalizeBaseVersion(rawBase);
  const candidates = channel === 'beta'
    ? [
      path.join('docs', 'releases', `beta-${base}.md`),
      path.join('docs', 'releases', `v${base}.md`),
      path.join('docs', 'releases', `${base}.md`),
    ]
    : [
      path.join('docs', 'releases', `v${base}.md`),
      path.join('docs', 'releases', `${base}.md`),
    ];

  for (const relPath of candidates) {
    const absPath = path.join(cwd, relPath);
    if (fs.existsSync(absPath) && fs.statSync(absPath).isFile()) {
      return { baseVersion: base, relPath: relPath.replace(/\\/gu, '/'), absPath };
    }
  }
  throw new Error(
    `未找到版本 ${base} 的仓库发布日志；请在 msm 仓库新增 ${candidates[0].replace(/\\/gu, '/')}`
      + (candidates.length > 1 ? `（或 ${candidates[1].replace(/\\/gu, '/')}）` : ''),
  );
}

function detectSectionKey(headingLine) {
  const title = headingLine.trim().replace(/^###\s+/u, '');
  return SECTION_ORDER.find((key) => SECTION_DEFS.find((def) => def.key === key).match.test(title)) || null;
}

function normalizePublicTerminology(value) {
  return String(value ?? '').replace(/\bmihomo\b/giu, 'Clash');
}

function extractRepoReleaseNotesBody(rawMarkdown) {
  const raw = String(rawMarkdown ?? '');
  const byteLen = Buffer.byteLength(raw, 'utf8');
  if (byteLen === 0) throw new Error('仓库发布日志为空');
  if (byteLen > MAX_BYTES) throw new Error(`仓库发布日志超出长度上限（${byteLen} > ${MAX_BYTES} 字节）`);

  let text = raw.replace(/\r\n/gu, '\n').replace(/\r/gu, '\n').trim();
  if (text.startsWith('---\n')) {
    const end = text.indexOf('\n---\n', 4);
    if (end !== -1) text = text.slice(end + 5).replace(/^\n+/u, '');
  }

  const lines = text.split('\n');
  let startIndex = 0;
  while (startIndex < lines.length) {
    const stripped = lines[startIndex].trim();
    if (!stripped || stripped.startsWith('# ') || stripped.startsWith('> ')) {
      startIndex += 1;
      continue;
    }
    break;
  }

  const body = normalizePublicTerminology(lines.slice(startIndex).join('\n').trim());
  if (!body) throw new Error('仓库发布日志正文为空');
  if (FORBIDDEN_CONTEXT_PATTERN.test(body)) throw new Error('仓库发布日志包含禁止的代码围栏或原始 diff 上下文');
  if (RAW_HTML_PATTERN.test(body)) throw new Error('仓库发布日志包含原始 HTML 标签，请改用标准 Markdown 列表');
  if (SECRET_PATTERN.test(body)) throw new Error('仓库发布日志疑似包含密钥或授权码，已拒绝发布');

  const seenSections = new Map();
  let currentKey = null;
  for (const [index, rawLine] of body.split('\n').entries()) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('#')) {
      if (!line.startsWith('### ')) {
        throw new Error(`发布日志第 ${index + 1} 行仅允许使用三级分类标题（###），发现: ${line}`);
      }
      const key = detectSectionKey(line);
      if (!key) throw new Error(`发布日志第 ${index + 1} 行包含未识别的分类标题: ${line}`);
      if (seenSections.has(key)) throw new Error(`发布日志第 ${index + 1} 行出现重复分类: ${key}`);
      seenSections.set(key, []);
      currentKey = key;
      continue;
    }
    if (!currentKey) throw new Error(`发布日志第 ${index + 1} 行在分类标题之前出现正文内容`);
    if (!rawLine.startsWith('- ')) {
      throw new Error(`发布日志第 ${index + 1} 行必须使用顶层 "- " 列表项`);
    }
    const itemText = line.slice(2).trim();
    if (itemText.length < 4 || PLACEHOLDER_PATTERN.test(itemText)) {
      throw new Error(`发布日志第 ${index + 1} 行条目为空或为占位内容`);
    }
    if ((itemText.match(/\*\*/gu) || []).length % 2 !== 0) {
      throw new Error(`发布日志第 ${index + 1} 行存在未闭合的加粗标记 (**)`);
    }
    seenSections.get(currentKey).push(itemText);
  }

  if (!seenSections.size) throw new Error('仓库发布日志缺少有效的 ### 分类标题');
  for (const [key, items] of seenSections.entries()) {
    if (!items.length) throw new Error(`仓库发布日志分类 ${key} 没有条目`);
  }
  const highlightCount = (seenSections.get('highlights') || []).length;
  if (highlightCount > MAX_HIGHLIGHTS) {
    throw new Error(`仓库发布日志亮点条目过多（${highlightCount} > ${MAX_HIGHLIGHTS}）`);
  }
  const sections = parseSummary(body);
  const detailedCount = SECTION_DEFS
    .filter(({ key }) => !['highlights', 'notes'].includes(key))
    .reduce((sum, { key }) => sum + sections[key].length, 0);
  if (detailedCount === 0) {
    throw new Error('仓库发布日志至少需要包含一个详细更新分类（重磅功能/新增功能/功能增强/性能优化/问题修复/安全加固/兼容性变更）');
  }
  const itemCount = SECTION_DEFS.reduce((sum, { key }) => sum + sections[key].length, 0);
  return { summary: body, sections, itemCount, highlightCount, detailedCount };
}

function formatRepoNotesJobSummary(result) {
  return [
    '## 发布日志读取结果（仓库单源直读）',
    '',
    '| 项目 | 结果 |',
    '| --- | --- |',
    `| 通道 | ${result.channel} |`,
    `| 版本 | \`${result.version}\` |`,
    `| 来源文件 | \`${result.sourcePath}\` |`,
    `| 状态 | ✅ 直接读取仓库发布日志（未调用 AI） |`,
    `| 详细条目 / 总条目 / 亮点 | ${result.detailedCount} / ${result.itemCount} / ${result.highlightCount} |`,
    '',
    '### 公开发布日志',
    '',
    result.summary,
    '',
  ].join('\n');
}

async function loadRepoReleaseNotes({
  core,
  env = process.env,
  cwd = process.cwd(),
  artifactDirectory,
} = {}) {
  const channel = String(env.RELEASE_CHANNEL || 'stable').trim() || 'stable';
  const resolved = resolveRepoReleaseNotesPath({
    cwd,
    version: env.RELEASE_VERSION || '',
    baseVersion: env.RELEASE_BASE_VERSION || '',
    channel,
  });
  const raw = fs.readFileSync(resolved.absPath, 'utf8');
  const parsed = extractRepoReleaseNotesBody(raw);
  const version = String(env.RELEASE_VERSION || '').trim()
    || (channel === 'beta' ? `beta-${resolved.baseVersion}` : resolved.baseVersion);

  const result = {
    version,
    baseVersion: resolved.baseVersion,
    channel,
    status: 'repo',
    sourcePath: resolved.relPath,
    summary: parsed.summary,
    itemCount: parsed.itemCount,
    highlightCount: parsed.highlightCount,
    detailedCount: parsed.detailedCount,
  };

  if (core) {
    core.setOutput('summary', result.summary);
    core.setOutput('summary_base64', Buffer.from(result.summary, 'utf8').toString('base64'));
    core.setOutput('status', result.status);
    core.setOutput('source_path', result.sourcePath);
    core.setOutput('item_count', result.itemCount);
    core.setOutput('highlight_count', result.highlightCount);
    core.info(`已直接读取仓库发布日志：${result.sourcePath}（版本=${result.version}，通道=${result.channel}，条目=${result.itemCount}，亮点=${result.highlightCount}）`);
    if (core.summary) {
      await core.summary.addRaw(formatRepoNotesJobSummary(result)).write();
    }
  }

  if (artifactDirectory) {
    fs.mkdirSync(artifactDirectory, { recursive: true });
    fs.writeFileSync(path.join(artifactDirectory, 'summary.md'), `${result.summary}\n`);
    const { summary: _summary, ...metadata } = result;
    fs.writeFileSync(path.join(artifactDirectory, 'metadata.json'), `${JSON.stringify(metadata, null, 2)}\n`);
  }

  return result;
}

module.exports = {
  resolveRepoReleaseNotesPath,
  extractRepoReleaseNotesBody,
  loadRepoReleaseNotes,
};
