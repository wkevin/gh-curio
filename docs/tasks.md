# gh-curio — Backlog

> 最后更新: 2026-07-03 (M5+M6 完成 + cancelledRef bug 修复)
>
> **ID 格式**: `M*-T*`（里程碑 + 序号）
> **优先级**:
>
> - `P0` — 痛点 / 阻塞日常 / 数据正确性 bug
> - `P1` — 接下来要做的高价值项
> - `P2` — 稍后再做
> - `P3` — 远期 / nice-to-have
>
> **状态**: `[ ]` 待办 · `[~]` 进行中 · `[x]` 完成 · `[!]` 阻塞

---

## M1 项目骨架

- [ ] **M1-T1** [P1] ESLint 配置 (`.eslintrc.json` / `eslint.config.mjs`，启用 `next/core-web-vitals`)
- [ ] **M1-T2** [P1] Prettier 配置 (`.prettierrc` + 跟 ESLint 集成)
- [ ] **M1-T3** [P1] CI workflow (`.github/workflows/test.yml`，跑 `pnpm typecheck` + `pnpm test` + `pnpm lint`)
- [ ] **M1-T4** [P2] Dependabot / Renovate 配置
- [ ] **M1-T5** [P1] Chokidar 文件 watch + SSE 推送 (监听 `$USER_ROOT/repos/` + `tags/`，UI 自动 reflect) — idea.md 硬需求
- [ ] **M1-T6** [P2] `app/error.tsx` + `app/global-error.tsx` error boundary
- [ ] **M1-T7** [P2] `pnpm audit` 集成到 CI
- [ ] **M1-T8** [P3] CONTRIBUTING.md / DEVELOPMENT.md
- [ ] **M1-T9** [P3] 关键函数 JSDoc `@example`

## M2 数据层

- [ ] **M2-T1** [P0] **Rename 同步** — `lib/repo-store.ts:refreshMeta` 检测 GitHub 实际 owner/name，跟本地不一致则 `git mv` 文件 + 改 frontmatter `slug` / `url` (用户最近痛的点)
- [ ] **M2-T2** [P2] on-disk cache 在 `frontmatterToRepoMeta` 路径打通 (`lib/cache.ts:50` 注释自承)
- [ ] **M2-T3** [P2] LLM 模块级缓存在 `next dev` HMR 时失效机制
- [ ] **M2-T4** [P3] `data/config.json` 加载逻辑补全 (`configAbsolutePath` 已存在但全项目无 caller)
- [ ] **M2-T5** [P1] GitHub userAgent `'repo-mind'` → `'gh-curio'` (`lib/github.ts:69` 品牌修复)
- [ ] **M2-T6** [P2] `listRepos()` LRU 缓存 (N=1000+ 准备)
- [ ] **M2-T7** [P3] `scraper.memCache` size bound 监控
- [ ] **M2-T8** [P2] `lib/cache.ts` 7d TTL / 过期清理 / 损坏 JSON 容错 单测
- [ ] **M2-T9** [P2] `lib/github.ts` `fetchRepoMeta` 404 / 429 错误路径单测
- [ ] **M2-T10** [P2] `lib/repo-filter.ts:147` `sortRepos` 单测
- [ ] **M2-T11** [P3] 鉴权错误日志脱敏

## M3 LLM 智能打标

- [ ] **M3-T1** [P2] `.env.example` 文档化 `NEXT_PUBLIC_LLM_ENABLED` / `CURIO_LLM_MODEL` / `CURIO_FALLBACK_MODEL` 等隐藏变量
- [ ] **M3-T2** [P2] `MAX_TAGS_IN_PROMPT` 大词表采样补单测
- [ ] **M3-T3** [P2] `isLlmEnabled()` 默认 false 流程 README 化
- [ ] **M3-T4** [P2] `LlmUserError` 推广到鉴权错误 / scraper 404 / scraper 网络错误
- [ ] **M3-T5** [P2] Server Action throw → UI 友好映射 (目前 raw error message)
- [ ] **M3-T6** [P2] 结构化日志 (pino / winston) 替代裸 stderr JSON
- [ ] **M3-T7** [P3] LLM token 用量聚合
- [ ] **M3-T8** [P3] OpenTelemetry 接入

## M4 仓库列表

- [ ] **M4-T1** [P1] 接 TanStack Table 重写列表 (`@tanstack/react-table` 已装未用，`app/page.tsx` 改造)
- [ ] **M4-T2** [P1] 列钉选 (name 永远最左，RESEARCH.md 旧决策)
- [ ] **M4-T3** [P1] 虚拟滚动 (TanStack Virtual，1000+ repos 准备)
- [ ] **M4-T4** [P2] MiniSearch 全文搜索 (客户端索引，< 5k docs 够用)
- [ ] **M4-T5** [P2] include-children 三态 checkbox (点 `task` 自动选 `task/generation`)
- [ ] **M4-T6** [P3] 按 taxonomy tree 分层显示 tag (目前平铺)
- [ ] **M4-T7** [P2] WAI-ARIA grid pattern (`role="grid"` / `row` / `gridcell` + 键盘导航)
- [ ] **M4-T8** [P2] 详情页走 Suspense 流式渲染
- [ ] **M4-T9** [P2] `TagFilterBar` Toggle 加 `aria-pressed`
- [ ] **M4-T10** [P2] 焦点样式 + 颜色对比度 (WCAG AA)

## M5 Markdown 编辑器 (M5-T1~T4 已完成)

- [x] **M5-T1** `components/note-editor.tsx` (textarea + 防抖 + react-markdown 预览)
- [x] **M5-T2** `lib/debounce.ts` 共享 hook (`useDebouncedCallback` + `NOTES_DEBOUNCE_MS` / `TAGS_DEBOUNCE_MS`)
- [x] **M5-T3** 防抖自动保存到 `updateRepoNotesAction` (`server/actions/repos.ts:405`)
- [x] **M5-T4** `components/tag-editor.tsx` 增删 tag，调 `updateRepoTagsAction` (`server/actions/repos.ts:392`)
- [ ] **M5-T5** [P0] **bug fix**: `cancelledRef` + StrictMode 双 mount 导致 `setSaving(false)` 永远不跑 (已修，需回归测试)
- [ ] **M5-T6** [P1] 客户端组件测试 (note-editor + tag-editor，RTL + jsdom)
- [ ] **M5-T7** [P2] 组件测试：editor mount 后 value / dirty 状态正确性

## M6 标签详情页 (M6-T1~T4 已完成)

- [x] **M6-T1** 新建 `app/tags/[dim]/[slug]/page.tsx`
- [x] **M6-T2** 反向链接：列出使用此 tag 的所有 repo
- [x] **M6-T3** tag 笔记编辑器 (复用 M5-T1 的 `note-editor`)
- [x] **M6-T4** `TagChip` 全站接通 href，支持点击跳转
- [ ] **M6-T5** [P2] `TaxonomyManager` 抽屉 (手动 add/remove tag，调 `addTagAction` / `deleteTagAction`)
- [ ] **M6-T6** [P2] 组件测试 (tag detail page)

## M7 添加仓库表单

- [ ] **M7-T1** [P3] 建议 tag 改为可勾选 list (目前 `addRepoAction` 自动写全部 confidence≥0.6)

## M8 暗黑 / 快捷键 / 回收站 / 种子

- [ ] **M8-T1** [P0] 详情页 Delete 按钮 + 二次确认 dialog
- [ ] **M8-T2** [P0] `/trash` 恢复页 (列出 `$USER_ROOT/.trash/` + 恢复按钮 + 永久删除)
- [ ] **M8-T3** [P1] dark mode toggle UI (写 `document.documentElement.classList` + localStorage)
- [ ] **M8-T4** [P1] `<html>` 初始化时读 localStorage 决定 `dark` class
- [ ] **M8-T5** [P2] 键盘快捷键 (`g+a` add repo / `g+t` tags / `?` cheat sheet)
- [ ] **M8-T6** [P3] Onboarding 首次启动 banner (仓库为空时显示 3 步引导)
- [ ] **M8-T7** [P2] `<html lang="en">` → `zh-CN`
- [ ] **M8-T8** [P3] Skip-to-content link
- [ ] **M8-T9** [P2] 缓存命中率 UI 展示
- [ ] **M8-T10** [P3] 列表页空状态引导 (EmptyState 增强)

## M9+ 增强 (远期)

- [ ] **M9-T1** [P2] CSV / JSON 整库导出
- [ ] **M9-T2** [P3] `?since=ts` 增量同步 (需先有 SSE/WS 通道，依赖 M1-T5)
- [ ] **M9-T3** [P3] Anthropic Batch API 批量回填 (历史 repo 补打标)
- [ ] **M9-T4** [P3] 国际化：UI 文案中英混杂统一
- [ ] **M9-T5** [P3] 日期格式固定 `zh-CN`

## M10 测试 / 质量门禁

- [ ] **M10-T1** [P1] `server/actions/` server action 单测 (mock 写盘)
- [ ] **M10-T2** [P2] E2E (Playwright / Vitest browser mode)
- [ ] **M10-T3** [P2] `lib/__tests__/llm.test.ts` 大词表采样 (`MAX_TAGS_IN_PROMPT`) 路径
