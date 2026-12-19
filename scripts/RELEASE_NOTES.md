# 发布日志维护

稳定版（`daily-build-msm.yml`）、Beta 版（`daily-build-msm-beta.yml`）与“发布日志预览（不构建、不发布）”均通过 `scripts/read-repo-release-notes.cjs` **直接读取 MSM 主仓库中的版本发布日志文件**，不再调用 AI 总结提交记录；Wiki 排版和历史归档仍由 `update-release-page.cjs` 与 `publish-release-page.cjs` 维护。

## 仓库单源发布日志约定

1. **源文件位置（`msm9527/msm` 主仓库）**：
   - 稳定版通道按 `.version` 读取 `docs/releases/v<版本号>.md`。
   - Beta 通道优先读取 `docs/releases/beta-<版本号>.md`，不存在时自动复用 `docs/releases/v<版本号>.md`。
2. **标准结构与校验**：
   - 文件顶部可写 `# MSM v<版本号> 发布日志` 与 `> ...` 简短元信息行，CI 读取时自动剥离并仅提取标准 `###` 分类正文。
   - 正文仅允许使用 `update-release-page.cjs` 支持的标准 `###` 分类（`🎉 本次亮点`、`🎉 重磅功能`、`🆕 新增功能`、`✨ 功能增强`、`⚡ 性能优化`、`🐛 问题修复`、`🛡️ 安全加固`、`⚠️ 兼容性变更`、`📌 升级提醒`）与 `- ` Markdown 列表；禁止代码围栏、原始 HTML、占位文案与敏感凭据。
   - 缺失目标版本发布日志或格式不合规范时，发布流水线在 `prepare` 阶段直接报错中止，不会发布空白或残缺的 Release / Wiki 页面。
3. **术语归一化与归档**：
   - 读取器与 `update-release-page.cjs` 均自动执行公开术语归一化，确保 Wiki 页面术语门禁通过。
   - 当前页的 HTML 注释 `msm-release-data` 保存用于下一次归档的结构化数据；新版本会自动归档前一版全部分类，同版本重跑仅覆盖当前内容而不重复归档。

## 调整后如何验证

1. 在 `msm` 主仓库运行 `python3 scripts/test-release-notes.py`，确认当前 `.version` 对应发布日志存在且合规。
2. 在 `msm-wiki` 运行 `npm test` 与 `npm run docs:build`。
3. 如需在线演练，可手动触发 `发布日志预览（不构建、不发布）`（`release-summary-preview.yml`），无需配置任何 AI API 密钥。
