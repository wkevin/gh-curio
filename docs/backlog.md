# gh-curio — Backlog

> 最后更新: 2026-07-03
> 状态约定: `[ ]` 待办 · `[~]` 进行中 · `[x]` 完成 · `[!]` 阻塞

## TL;DR — P0 (必须先做)

最高 ROI 与最痛点的交集。

- [ ] **B-01** 详情页 Markdown 笔记编辑器 (M5) — `components/note-editor.tsx` + 防抖自动保存
- [ ] **B-02** 详情页 tag 编辑器 (M5) — `components/tag-editor.tsx`，增删 shape/modality/task/domain-app
- [ ] **B-03** `/tags/[dim]/[slug]` 详情页 + 笔记编辑器 (M6) — 复用 B-01
- [ ] **B-04** Rename 同步：GitHub repo 改名后本地文件跟随 (用户最近痛的点)
- [ ] **B-05** 详情页删除按钮 + `/trash` 恢复页 (M8)

## TL;DR — P1 (接下来)

- [ ] **B-06** 接 TanStack Table 重写列表 (M4)
- [ ] **B-07** Chokidar 文件 watch + SSE 推送"实时刷新" (idea.md 硬需求)
- [ ] **B-08** Dark mode toggle UI (M8)
- [ ] **B-09** GitHub userAgent 改 `'gh-curio'` (安全/品牌，目前还是 `'repo-mind'`)
- [ ] **B-10** `.github/workflows/test.yml` + `.eslintrc.json` + `.prettierrc`

## 按里程碑

### M1 骨架 (剩 5%)

- [ ] B-10 ESLint / Prettier 配置 + CI workflow
- [ ] B-10 Dependabot 配置

### M2 数据层 (剩 10%)

- [ ] on-disk cache 在 `frontmatterToRepoMeta` 路径打通（`lib/cache.ts:50` 注释自承）
- [ ] LLM 模块级缓存在 `next dev` HMR 时失效机制
- [ ] `data/config.json` 加载逻辑补全（`configAbsolutePath` 已存在但全项目无 caller）

### M3 LLM 智能打标 (剩 5%)

- [ ] `.env.example` 文档化 `NEXT_PUBLIC_LLM_ENABLED` / `CURIO_LLM_MODEL` / `CURIO_FALLBACK_MODEL` 等隐藏变量
- [ ] `MAX_TAGS_IN_PROMPT` 大词表采样补单测
- [ ] 客户端 `isLlmEnabled()` 默认 `false`，需要 server 提前设置 `NEXT_PUBLIC_LLM_ENABLED=true` 这条流程要 README 化

### M4 仓库列表 (剩 60%) ← 大头

- [ ] B-06 改 `app/page.tsx` 接 `useReactTable` + `@tanstack/react-table`
- [ ] B-06 列钉选（name 永远最左，RESEARCH.md 旧决策）
- [ ] B-06 虚拟滚动（TanStack Virtual，1000+ repos 准备）
- [ ] MiniSearch 全文搜索（客户端索引，< 5k docs 够用）
- [ ] include-children 三态 checkbox（点 `task` 自动选 `task/generation`）
- [ ] 按 taxonomy tree 分层显示 tag（目前平铺）

### M5 Markdown 编辑器 (剩 85%) ← 大头

- [ ] B-01 `components/note-editor.tsx`（textarea + 防抖 + react-markdown 预览）
- [ ] B-01 `lib/debounce.ts` 共享 hook
- [ ] B-01 防抖自动保存到 `updateRepoNotesAction` (server/actions/repos.ts:405)
- [ ] B-02 `components/tag-editor.tsx` 增删 tag，调 `updateRepoTagsAction` (server/actions/repos.ts:392)
- [ ] B-01/B-02 客户端组件测试 (`components/__tests__/`)

### M6 标签详情页 (剩 80%) ← 大头

- [ ] B-03 新建 `app/tags/[dim]/[slug]/page.tsx`
- [ ] B-03 反向链接：列出使用此 tag 的所有 repo
- [ ] B-03 tag 笔记编辑器（复用 B-01 的 `note-editor`）
- [ ] `TaxonomyManager` 抽屉（手动 add/remove tag，调 `addTagAction` / `deleteTagAction`）
- [ ] `TagChip` 全站接通 href，支持点击跳转 (目前是 `<span>`)

### M7 添加仓库表单 (剩 5%)

- [ ] 建议 tag 改为可勾选 list（目前 `addRepoAction` 自动写全部 confidence>=0.6 的，用户没机会编辑）

### M8 暗黑 / 快捷键 / 回收站 / 种子 (剩 85%) ← 大头

- [ ] B-05 详情页 Delete 按钮 + 二次确认 dialog
- [ ] B-05 `app/trash/page.tsx` 列出 `$USER_ROOT/.trash/` + 恢复按钮 + 永久删除按钮
- [ ] B-08 dark mode toggle UI（写 `document.documentElement.classList` + localStorage）
- [ ] B-08 `<html>` 初始化时读 localStorage 决定 `dark` class
- [ ] 键盘快捷键：`g+a` (add repo) / `g+t` (tags) / `?` (cheat sheet)
- [ ] Onboarding 首次启动 banner（仓库为空时显示 3 步引导）

### M9+ 增强 (0%)

- [ ] MiniSearch 全文搜索 (M4 子项)
- [ ] CSV / JSON 整库导出
- [ ] `?since=ts` 增量同步 (需先有 SSE/WS 通道，B-07)
- [ ] Anthropic Batch API 批量回填（给历史 repo 补打标）

### Cross-cutting (idea.md 核心需求)

- [ ] B-04 Rename 同步：`refreshMeta` 检测 GitHub 实际 owner/name，不匹配则 `git mv` 文件 + 更新 frontmatter slug/url
- [ ] B-07 Chokidar + SSE 实时刷新（用户在 vim 改 MD，UI 自动 reflect）
- [ ] `app/error.tsx` + `app/global-error.tsx` error boundary
- [ ] `<html lang="en">` 改为 `<html lang="zh-CN">`（用户界面全是中文）
- [ ] Skip-to-content link 加 `<a href="#main" class="skip">`
- [ ] WAI-ARIA grid pattern（键盘导航 + `role="grid"`/`row`/`gridcell`）

## 加固 / 打磨

### 错误处理

- [ ] LlmUserError 推广到鉴权错误 / scraper 404 / scraper 网络错误
- [ ] Server Action throw → UI 友好映射（目前 raw error message）
- [ ] `app/error.tsx` / `app/repos/error.tsx` / `app/global-error.tsx` error boundary
- [ ] 结构化日志 (pino 或 winston) 替代裸 stderr JSON

### 测试覆盖

- [ ] `app/` 组件测试 (React Testing Library + jsdom)
- [ ] `components/` 组件测试
- [ ] `server/actions/` server action 单测 (mock 写盘)
- [ ] `lib/cache.ts` 7 天 TTL / 过期清理 / 损坏 JSON 容错
- [ ] `lib/github.ts` fetchRepoMeta 404 / 429 错误路径
- [ ] `lib/repo-filter.ts:147` sortRepos 单测
- [ ] `lib/__tests__/llm.test.ts` 大词表采样 (MAX_TAGS_IN_PROMPT) 路径
- [ ] E2E (Playwright / Vitest browser mode)
- [ ] CI workflow (`pnpm typecheck` + `pnpm test` + `pnpm lint`)

### Accessibility

- [ ] `<html lang>` 改 zh-CN
- [ ] Skip-to-content link
- [ ] 键盘导航 (arrow keys / Home/End / PageUp/PageDown)
- [ ] WAI-ARIA grid pattern 全套
- [ ] `TagFilterBar` Toggle 加 `aria-pressed`
- [ ] 焦点样式 + 颜色对比度 (WCAG AA)

### 国际化

- [ ] UI 文案中英混杂统一（`server/actions/repos.ts:58` 中文 + `lib/llm.ts:73` 英文）
- [ ] 日期格式固定 `zh-CN`

### 安全

- [ ] B-09 GitHub userAgent `'repo-mind'` → `'gh-curio'`
- [ ] 鉴权错误日志脱敏
- [ ] `pnpm audit` 集成到 CI

### 性能

- [ ] `listRepos()` 在 N=1000+ 加 LRU 缓存（目前每次 re-scan）
- [ ] `app/repos/[...slug]` 走 Suspense 流式渲染
- [ ] `scraper.memCache` 加 size bound 监控

### DevEx

- [ ] CONTRIBUTING.md / DEVELOPMENT.md
- [ ] `.env.example` 补全所有变量（README 已说要填的 + 实际用的）
- [ ] 关键函数加 JSDoc `@example`
- [ ] `RESEARCH.md` → `docs/research.md` 已迁移并加历史警告 ✓

### 监控 / 观测

- [ ] LLM token 用量统计聚合 (目前散在 stderr)
- [ ] 缓存命中率 UI 展示
- [ ] OpenTelemetry 接入（可选）

## ID 索引

| ID | 主题 | 里程碑 | 优先级 | 主要文件 |
|---|---|---|---|---|
| B-01 | 笔记编辑器 | M5 | P0 | `components/note-editor.tsx` (新), `lib/debounce.ts` (新) |
| B-02 | Tag 编辑器 | M5 | P0 | `components/tag-editor.tsx` (新) |
| B-03 | Tag 详情页 | M6 | P0 | `app/tags/[dim]/[slug]/page.tsx` (新) |
| B-04 | Rename 同步 | Cross-cutting | P0 | `lib/repo-store.ts` (`refreshMeta`) |
| B-05 | 回收站 UI | M8 | P0 | `app/trash/page.tsx` (新), `app/repos/[...slug]/page.tsx` |
| B-06 | TanStack Table | M4 | P1 | `app/page.tsx`, `components/repo-list-header.tsx` |
| B-07 | Chokidar + SSE | Cross-cutting | P1 | `server/watcher.ts` (新), `lib/sse.ts` (新) |
| B-08 | Dark mode toggle | M8 | P1 | `app/layout.tsx`, `components/theme-toggle.tsx` (新) |
| B-09 | userAgent 修复 | 安全 | P1 | `lib/github.ts:69` |
| B-10 | CI / Lint | M1 | P1 | `.github/workflows/test.yml`, `.eslintrc.json` |
