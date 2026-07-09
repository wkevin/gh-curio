# gh-curio — Tasks

> 最后更新: 2026-07-06
>
> **ID 格式**: `M*-T*`（里程碑 + 序号）
>
> **每条必须是 task**（user story / dev story）—— 标题是"用户能…" / "开发者能…" / "系统行为…"的视角。
> 技术点（实现细节 / 文件路径 / 函数名）放缩进子项。
> **每个 task 至少 2-3 个子项**，避免单点空壳。
>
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

- [x] **M1-T1** [P1] 开发者保存代码时编辑器即时提示 + 自动格式化
  - 写 `.eslintrc.json` 启用 `next/core-web-vitals` + `next/typescript`
  - 写 `.prettierrc` 跟 ESLint 集成（无冲突）
  - 补 `.editorconfig` 统一缩进 / 换行
- [x] **M1-T2** [P1] PR 合并前自动跑质量门禁
  - `.github/workflows/test.yml` 跑 `pnpm typecheck` + `pnpm test` + `pnpm lint`
  - Dependabot / Renovate 配依赖自动更新
  - `pnpm audit` 集成审计依赖漏洞
- [x] **M1-T3** [P1] 用户在外部编辑器（vim 等）修改 MD 后 UI 自动 reflect
  - Chokidar 监听 `$USER_ROOT/repos/` + `tags/`
  - SSE 通道推到客户端
  - 触发 `router.refresh()` 自动重拉
- [x] **M1-T4** [P2] 未捕获错误不让用户看到白屏
  - 写 `app/error.tsx` + `app/global-error.tsx` error boundary
  - 错误同时落到 stderr JSON 便于排查
- [x] **M1-T5** [P3] 新贡献者能按文档走通 dev / test / build
  - 写 CONTRIBUTING.md / DEVELOPMENT.md
  - 关键 lib 函数加 JSDoc `@example`（IDE 悬停可见）

## M2 数据层

- [x] **M2-T1** [P0] GitHub repo 改名后本地数据仍能正常访问
  - `lib/repo-store.ts:refreshMeta` 检测 GitHub 实际 owner/name 跟本地 slug 不一致
  - 不一致则 `fs.rename` 文件到新位置 + 改 frontmatter `slug` / `url` / `readme`
  - 加 rename 检测单测：mock GitHub 返回不同 owner/name，验证文件被 mv 且 frontmatter 更新
- [x] **M2-T2** [P2] 用户在 7 天内重复访问同一 repo 不重复打 GitHub
  - on-disk cache 在 `frontmatterToRepoMeta` 路径打通（`lib/cache.ts` JSDoc 自承）：当 MD frontmatter 的 `readme` 为空时（如 pre-M2 的旧文件），新 helper `getCachedRepoMeta()` 应回退读 on-disk JSON cache；`addRepoAction` / `refreshRepoAction` 接通
  - 7d TTL + 过期清理（cache.ts 已有 `META_TTL_MS` / `readCache` 主动 unlink 框架）
  - 加 cache 核心路径单测：TTL 命中 / 过期穿透 / 损坏 JSON 容错 / frontmatter 缺 readme 走 on-disk 兜底
- [x] **M2-T3** [P2] 开发模式下改缓存 / scraper / lib 代码立即生效 + 大库运行稳定
  - `getProvider()` 用 `globalThis` 缓存（HMR 不漏 SDK 客户端）+ `module.hot.dispose` 主动失效
  - `scraper.memCache` 改为 LRU（手写 Map-based，2000 条上限），过期与淘汰都要触发
  - `listRepos()` 加 5s TTL + 全局 LRU；upsert / patch / delete / refresh 时显式失效
  - 三个改动各自加单测：HMR 失效、LRU 淘汰、TTL 命中 / 写后失效
- [x] **M2-T4** [P3] `data/config.json` 字段实际生效
  - 写 `lib/config.ts` loader（zod schema 校验 + mtime 缓存 + `configAbsolutePath` caller）
  - 缺失文件返回 `DEFAULT_CONFIG`；损坏 JSON 或 schema 不匹配 → 报错
  - 应用 `theme` 字段：root layout 读 config，`theme === 'dark'` 给 `<html>` 加 `dark` class；`system` 走 inline script 读 `prefers-color-scheme`（FOUC 全套留给 M8-T2）
  - 加单测：缺失文件、损坏 JSON、未知 theme 值
- [x] **M2-T5** [P1] GitHub API 请求被识别为本工具（gh-curio），不是老的 repo-mind
  - `lib/github.ts:75` userAgent 字符串从 `repo-mind` 改为 `gh-curio`
- [x] **M2-T6** [P2] GitHub / LLM 错误路径有单测 + 鉴权日志不泄露 token / API key
  - `lib/github.ts` `fetchRepoMetaById` 404 路径单测（抛 `GitHubNotFoundError`，含 `x-ratelimit-remaining` reset 兜底分支）
  - 403/429 路径单测（抛 `GitHubRateLimitError`，含"无 reset header"兜底分支）
  - `lib/repo-filter.ts` `sortRepos` 全 8 字段单测（numeric / text / 日期）+ asc/desc + 空值永远末位
  - `lib/log-sanitizer.ts`：`sanitize(s)` 抹掉 GitHub PAT 前缀（`ghp_/gho_/ghs_/ghu_/ghr_/github_pat_`）、OpenAI/Anthropic `sk-…` 前缀、`Authorization: …` & `Bearer …`、`api_key=…` / `token=…` / `"apiKey":"…"` 等键值对
  - `sanitize` 单测覆盖以上所有 pattern + 嵌套 record 递归 + 不破坏正常文本
  - `lib/llm.ts` `logLlmCall` 走 `sanitize`（error message + 整个 record 递归抹）
  - `lib/github.ts` 错误路径帮手 `summarizeGitHubError(err)` 走 `sanitize`（供上层 log 用，本身 throw 不变）

## M3 LLM 智能打标

- [x] **M3-T1** [P2] 新用户能通过 `.env.example` / README 了解所有 LLM 相关变量及开关流程
  - `.env.example` 文档化所有 LLM 变量：`ANTHROPIC_API_KEY` / `OPENAI_API_KEY` / `OPENAI_BASE_URL` / `ANTHROPIC_BASE_URL` / `HTTPS_PROXY` / `HTTP_PROXY` / `CURIO_LLM_MODEL` / `CURIO_FALLBACK_MODEL` / `CURIO_LLM_ENABLED` / `BUB_MODEL`（legacy alias）/ `CURIO_LLM_LOG`
  - 说明 `NEXT_PUBLIC_LLM_ENABLED` 的来龙去脉：server 端 `next.config.mjs` 从 `ANTHROPIC_API_KEY` 派生，inline 到 client bundle 供 `lib/llm-status.ts:isLlmEnabled()` 用
  - `isLlmEnabled()` server (`lib/llm.ts`) vs client (`lib/llm-status.ts`) 双实现差异 + UI 上"自动打标"按钮何时隐藏 README 化
  - fallback model 触发条件文档化（5xx / 429 / `ECONNRESET` / `ETIMEDOUT` / `fetch failed`） + `CURIO_FALLBACK_MODEL=disabled` 关掉 fallback 的用法
- [x] **M3-T2** [P2] 用户在任何错误场景下都看到友好中文消息
  - `LlmUserError` 推广到鉴权错误
  - 推广到 scraper 404
  - 推广到 scraper 网络错误
  - Server Action throw → UI 友好映射
- [x] **M3-T3** [P2] 开发者能用 ELK / Datadog 等聚合工具消费日志 + 追踪请求
  - 写 `lib/logger.ts` 统一 pino logger（JSON 输出 + 注入 `trace_id`/`span_id` + `sanitizeForLog` 自动过敏感字段 + `CURIO_LOG_LEVEL` 控级别 + 路由走 `process.stderr.write` 让现有 `stderr.write` 单测可继续拦截）
  - 替换 `lib/llm.ts:logLlmCall` + `lib/llm-provider.ts:logFallbackTriggered` 走 pino（保持 JSON line 字段 `ts` / `model` / `status` 等不变，兼容现有单测）
  - 替换 `lib/cache.ts` / `lib/repo-store.ts` / `lib/tag-store.ts` / `lib/scraper.ts` / `lib/taxonomy.ts` 的裸 `console.warn` 走 pino（child logger 带 module 名）
  - 写 `lib/tracer.ts` 最小 W3C trace-context tracer（`startActiveSpan` + `traceparent` header + `trace_id`/`span_id` 字段），让日志和后续 OTLP exporter 都能挂上同一根 trace
  - `lib/llm.ts:suggestTags` + `lib/llm-provider.ts:structuredCall` + `lib/scraper.ts:runScraper` 包 span（属性含 model / provider / repo / cache_hit）
  - `app/error.tsx` + `app/global-error.tsx` 浏览器侧 `console.error` + 服务侧 pino 双写（保留 `digest` 作为 trace id，ELK 可借之串前后端）
  - logger / tracer 单测：pino 输出 JSON 含 `trace_id`/`span_id`、`CURIO_LLM_LOG=silent` 仍然禁声、span 嵌套 ID 正确、W3C `traceparent` 格式合规
  - `.env.example` + `DEVELOPMENT.md` 增 `CURIO_LOG_LEVEL`（默认 `info`）+ `OTEL_EXPORTER_OTLP_ENDPOINT` 文档（指向 OTel Collector / Datadog Agent）
- [x] **M3-T4** [P3] 用户能看到 LLM 月度 token 用量 + cache 命中率
  - `lib/llm-stats.ts` 累计 input/output/cacheRead/cacheWrite tokens 到 `$USER_ROOT/.llm-stats.json`，按 `YYYY-MM` 聚合，tmp + rename 原子写
  - `lib/llm.ts:suggestTags()` 成功路径调 `recordUsage(model, usage)`；失败 / skipped 不计
  - `cacheHitRate = cacheRead / (cacheRead + input)`，分母为 0 时返回 0；作为命名导出供 UI 复用
  - `app/api/llm-stats/route.ts` 返回当月 + 上月 + 30 天总量 + cache 命中率（`?month=YYYY-MM` 可指定月份）
  - `app/settings/page.tsx` + `components/llm-stats-panel.tsx` 展示，`app/layout.tsx` nav 加 Settings 入口
  - 单测：recordUsage 聚合 / 月份切换 / cacheHitRate 边界（空调用 / 全 cache / 全 input）/ 损坏 JSON 容错 / 并发 lock 不丢更新
- [x] **M3-T5** [P2] 大词表采样行为有单测保障
  - `MAX_TAGS_IN_PROMPT=80` 大词表路径补单测
  - 验证采样后 ≤ 80、按维度均匀分布
  - 小词表路径也覆盖（< 80 直接用）
  - 边界场景：80 / 81 tag 阈值、某维度为 0、各维度 size 悬殊（1 dim 占大头）

## M4 仓库列表

- [x] **M4-T1** [P1] 列表支持表头排序 / 筛选 / 键盘导航
  - 抽 client component `components/repo-list-table.tsx` 接 `useReactTable` + `@tanstack/react-table`（`app/page.tsx` 是 server component，hook 不能在里面用）
  - 用 `getCoreRowModel` / `getSortedRowModel` / `getFilteredRowModel` + 列定义（name / stars / forks / language / size / license / createdAt）
  - 列头点击排序 + 表头 `?sort=` URL 参数双向同步；保留 `defaultOrderFor` 语义
  - 全局 filter input（按 name / language / license 文本匹配，作为 M4-T3 全文搜索前的过渡）
  - WAI-ARIA grid pattern：`role="grid"` / `row` / `gridcell` / `columnheader` + `aria-sort` + `aria-rowcount` / `aria-colcount`
  - 键盘导航：roving tabindex + Arrow / Home / End / PageUp / PageDown + Enter 触发行链接；visible focus 样式
  - 保留 card / list 双视图（list 用 TanStack Table，card 维持现状）
- [x] **M4-T2** [P1] 1000+ repos 下横向 / 纵向滚动都流畅
  - name 列 column pinning（永远最左），横向滚动时不被遮
  - 行虚拟滚动（仅渲染可视区行 + buffer，滚动条仍按全表高度），不引入新 npm 依赖
- [x] **M4-T3** [P2] 用户能跨 title / description / note 全文搜索
  - 装 `minisearch`（~5KB gzip，零原生依赖；做 < 5k docs 的客户端索引合适）
  - `lib/repo-store.ts` 加 `getRepoSearchDocs()` 返回 `{slug, title, description, body}` 全量；带 TTL 缓存
  - 抽 client `components/repo-explorer.tsx`：接 `repos`（已 tag 过滤）+ `searchDocs`，建 MiniSearch 索引，渲染搜索框，按 slug 实时过滤；跟 tag 过滤取交集
  - 卡片视图改为 client 渲染（接收 filtered repos）；列表视图 `RepoListTable` 移除内置 global filter，复用 `RepoExplorer` 的搜索态
  - 高亮命中片段：用 MiniSearch `match.terms` 在 title / description 上做 substring 高亮（`components/highlight.tsx`）
  - 单测：`lib/__tests__/search.test.ts` 覆盖 buildIndex / search / 字段权重 / 空 query / 无匹配 / 跨字段
- [x] **M4-T4** [P2] 选父 tag 时自动包含子 tag + tag 按 hierarchy 分层显示
  - 三态 checkbox（include children / only this / exclude）应用到 `components/tag-filter-bar.tsx`，点击循环 off → include → only → exclude → off
  - filter 逻辑更新（`lib/repo-filter.ts` `matchesSelection` 加 children 处理 + exclude 集合；URL 用 `+`/`=`/`-` 前缀编码三态；`parseSelection` 接受 taxonomy 做 children 展开）
  - 按 taxonomy tree 分层渲染（`lib/taxonomy.ts:buildTagTree` 已在，子 tag 缩进显示，parents 排前）
- [x] **M4-T5** [P2] 详情页打开时先显示框架再加载数据（体感更快）
  - `app/repos/[...slug]/page.tsx` 拆壳：page 自身只 await `params` + 渲染静态外壳（返回链接 + slug 占位），把 `getRepoAction` / `listTags` 等慢数据 await 抽到子 async server component（如 `repo-detail-body.tsx`），用 `<Suspense>` 包住子组件
  - `app/tags/[dim]/[slug]/page.tsx` 同样拆壳：page 自身只 await `params` + 渲染 dim/slug 占位，把 `getTag` / `getTagNoteAction` / `listReposAction` 抽到子 async server component（如 `tag-detail-body.tsx`），用 `<Suspense>` 包住
  - 新增 `app/repos/[...slug]/loading.tsx` + `app/tags/[dim]/[slug]/loading.tsx` 骨架屏（路由级导航 fallback，与 `<Suspense fallback>` 共用同一形状）
- [x] **M4-T6** [P2] Toggle / 焦点 / 对比度达 a11y 标准
  - 全 Toggle 组件 `aria-pressed` 审计：`components/tag-filter-bar.tsx` TagPill（已有，验证三态模式下都为 boolean pressed/unpressed）、`components/note-editor.tsx` 预览 Toggle（已有）、`components/tag-editor.tsx` add button（已有，补 aria-label）
  - 键盘焦点样式（`focus-visible`）：`app/globals.css` 加全局 `:focus-visible { outline: 2px solid ...; outline-offset: 2px; }`（mouse 不触发），去掉 input / textarea 上的冗余 `focus:ring-foreground/20`，给所有缺焦点样式的 button（refresh / re-suggest / clear / retry / tag-chip × / tag-filter-bar Clear all 等）加 `focus:outline-none`
  - WCAG AA 对比度（主要 bg/fg）：`--muted-foreground` 从 `46.1%` 调到 `40%` 提升到 ~5.9:1；tag chip 文字对 15% alpha tag bg 暂不调整（accent 色，不影响主流程可读性）

## M5 Markdown 编辑器 (M5-T1 / T2 已完成)

- [x] **M5-T1** 用户能在 repo 详情页写 Markdown 笔记（带预览 / 防抖自动保存）
  - `components/note-editor.tsx` (textarea + react-markdown 预览)
  - `lib/debounce.ts` 共享 hook (`useDebouncedCallback` + `NOTES_DEBOUNCE_MS`)
  - 调 `server/actions/repos.ts:405` `updateRepoNotesAction`
- [x] **M5-T2** 用户能增删当前 repo 的 tag（带防抖 / aria-pressed）
  - `components/tag-editor.tsx`
  - 调 `server/actions/repos.ts:392` `updateRepoTagsAction`（复用 M5-T1 的 debounce）
- [x] **M5-T3** [P0] 修复 "Saving…" 状态卡死不消失的 bug
  - effect body 开头重置 `cancelledRef.current = false`（StrictMode 双 mount 兼容）
  - JSX `Not saved yet` 在 value 非空时改为 `Saved`（避免误报）
  - 加回归测试覆盖 StrictMode 双 mount 路径
- [x] **M5-T4** [P1] note-editor + tag-editor 有组件测试
  - `components/__tests__/note-editor.test.tsx`：mount 渲染（initialValue 落到 textarea / 预览区）、输入触发防抖（连续键入 coalesce 成一次 save）、错误后点 Retry 重发
  - `components/__tests__/tag-editor.test.tsx`：mount 渲染（current chips + 可加 list + 搜索）、点 addable 按钮加 tag 触发防抖 save、点 chip × 删 tag 触发防抖 save
  - 用现有 `@testing-library/react` + `jsdom`（dep 已就绪，vitest.config.ts 已带 jsdom include）

## M6 标签详情页 (M6-T1 已完成)

- [x] **M6-T1** 用户能访问标签详情页（含反向链接 / tag 笔记编辑 / tag chip 跳转）
  - `app/tags/[dim]/[slug]/page.tsx`
  - 反向链接列表（使用此 tag 的所有 repo）
  - 复用 M5-T1 的 `note-editor` 做 tag 笔记编辑
  - `TagChip` 全站接通 `href`，点击跳详情页
- [x] **M6-T2** [P2] 用户能手动添加 / 删除 tag
  - 新建 `components/taxonomy-manager.tsx` 抽屉 UI（client component，slide-over 面板，列表 + 表单）
  - 抽屉含 "添加 tag" 表单（slug / dimension / name / description / parent 可选），调 `addTagAction`
  - 抽屉列出现有 tag（按 dimension 分组），每行 × 按钮调 `deleteTagAction`（带二次确认，复用 native `confirm()`）
  - 在 `app/tags/page.tsx` 顶部加 "Manage tags" 按钮触发抽屉
- [x] **M6-T3** [P2] tag 详情页有组件测试
  - `app/tags/[dim]/[slug]/__tests__/tag-detail-body.test.tsx`（page.tsx 是 async server component，body 是可独立测试的 server component；stub 三个数据源：`getTag` / `getTagNoteAction` / `listReposAction`）
  - 渲染断言：hero（dim pill、name、slug、description、repos count 文本）、Tag note 编辑器、"Repos using this tag" 列表（带 `RepoCard` 链接 / 空态文案）、右侧 sidebar 两个 StatCard（metadata + Links / GitHub 搜索链接）
  - `DeleteTagButton`：mount 渲染按钮、confirm 取消时不调 `deleteTagAction`、confirm 确认时调 `deleteTagAction({ dimension, slug, cascade: true })` 并 `router.push('/tags')`、`deleteTagAction` reject 时显示错误文案
  - 用现有 `@testing-library/react` + `jsdom`（dep 已就绪，vitest.config.ts 已带 jsdom include）
  - page.tsx 同步部分（back link + dim/slug 静态 chrome）不加独立测试 — 这部分与 `tag-detail-body` 共享渲染逻辑，写一个 page-level render 即可覆盖

## M7 添加仓库表单

- [x] **M7-T1** [P3] 添加 repo 时用户能挑选 LLM 建议的 tag（而不是自动写）
  - 建议 tag 改为可勾选 list UI（带 confidence 显示）
  - 默认仍选 confidence≥0.6 的，用户可调整
  - 提交时只传选中的 tag
  - `addRepoAction` 不再 auto-apply 建议 tag 到 `tags`（仅写入 `llmSuggestedTags`），由表单在用户确认后调 `updateRepoTagsAction` 写入
  - 提供「跳过打标」入口，未勾选任何 tag 也允许直接进入详情页

## M8 暗黑 / 快捷键 / 回收站 / 可访问性

- [x] **M8-T1** [P0] 用户能删除 + 恢复误删的 repo
  - 详情页加 Delete 按钮（client component）+ 二次确认 dialog
  - 走 `deleteRepoAction`（软删到 `.trash/`）
  - 新建 `app/trash/page.tsx`（server component，列 `$USER_ROOT/.trash/` 目录）
  - 每行：Restore 按钮（mv 回 `repos/`）+ Permanently delete 按钮（hard delete）
  - `app/layout.tsx` 顶部导航加 `/trash` 链接
- [x] **M8-T2** [P1] 用户能切换 dark / light 模式且首屏无闪烁
  - 新建 `components/theme-toggle.tsx` 客户端组件（lucide `Sun` / `Moon` 图标 + hydration-safe 默认状态）
  - toggle 点击后写 `document.documentElement.classList`（`dark` 增删）+ `localStorage['gh-curio-theme']`（值 `'light'` / `'dark'`，空字符串表未设）
  - `app/layout.tsx` header 右侧加 toggle 入口（GitHub 链接旁、Add Repo 前）
  - `<head>` 内联 script 在 paint 前生效：优先读 `localStorage['gh-curio-theme']`，否则用 `config.theme`，`system` 回退到 `prefers-color-scheme`；按计算结果 add 或 remove `dark` class（FOUC-free，server-rendered class 与客户端最终态冲突时也能纠正）
- [x] **M8-T3** [P2] 键盘用户能高效操作 + 跳过导航
  - 快捷键 `g+a` → `/repos/new`，`g+t` → `/tags`，`?` → cheat sheet dialog
  - 客户端组件 `useEffect` 监听 `keydown`；前缀式（`g` 进入 prefix 态后 1s 内按 `a`/`t` 触发）；input/textarea/contentEditable 中不抢键
  - cheat sheet dialog：列出全部快捷键 + 关闭方式（`Esc` / 点击遮罩 / 点击 close 按钮）
  - Skip-to-content link：`<a href="#main">` 默认视觉隐藏，focus 时显示在屏幕左上
  - `<main>` 加 `id="main" tabIndex={-1}"` 作为 skip 落点；`outline-none` 仅针对它去掉默认 focus ring（避免双重 outline）
  - 新增 `components/keyboard-shortcuts.tsx`（client，含 shortcut listener + cheat sheet dialog）
  - `app/globals.css` 加 `.skip-link` 与 `.sr-only-focusable` 工具样式
- [x] **M8-T4** [P2] 屏幕阅读器能正确识别页面语言
  - `<html lang="en">` → `zh-CN`
- [x] **M8-T5** [P3] 新用户首次访问有引导
  - 新建 `components/onboarding-banner.tsx`（client，可关闭）
  - 仓库列表为空时显示
  - 3 步：1. 配置 GitHub token（链接 README / `.env` 文档，token 不走 UI）/ 2. 添加第一个 repo（CTA → `/repos/new`）/ 3. 试试 tag 筛选
  - localStorage 记已显示，避免重复（key: `gh-curio-onboarding-dismissed`）
  - EmptyState 增强：现有 "Add your first repo" CTA 之外，再加 "查看 3 步引导" 链接，并加一段更详细的引导文案

## M9+ 增强 (远期)

- [x] **M9-T1** [P2] 用户能导出整个库到 CSV / JSON
  - 新建 `app/api/export/route.ts` GET 端点
  - `?format=csv|json` 参数 (缺失 / 非法时默认 `json`)
  - CSV: slug / title / stars / tags (4 个维度各一列) / 全部其它 frontmatter (RFC 4180 转义：双引号 `""` 、`,` 、换行全部加引号)
  - JSON: 完整 frontmatter 包一层 `{ exportedAt, format, count, repos }` 便于校验回导
  - `Content-Disposition: attachment; filename="gh-curio-repos-YYYY-MM-DD.{csv,json}"` 触发下载；`Content-Type` 分别 `text/csv; charset=utf-8` / `application/json; charset=utf-8`
  - `lib/repo-store.ts` 新增 `readAllFullFrontmatter()` 返回完整 `RepoFrontmatter[]`（不走 `listRepos` 摘要缓存 → 覆盖 `personalRating` / `references` / `relatedRepos` / `llmSuggestedTags` / `topics` / `pushedAt` 等 list 摘要缺失字段）
  - 抽 `lib/export.ts` 纯函数（`reposToCsv` / `reposToJson` / `parseExportFormat` / `exportFilename`），便于单测；`app/api/export/route.ts` 只读 list + 拼 headers
  - 加 `lib/__tests__/export.test.ts`：CSV 转义边界（逗号 / 换行 / 双引号 / null / undefined / NaN）、列顺序稳定、tag 4 维度并入、JSON 包装层字段齐全
- [x] **M9-T2** [P3] 客户端能增量同步（since 上次时间）
  - 新建 `app/api/repos/route.ts` GET 端点，支持 `?since=ISO_DATETIME`
  - 返回 `listRepos()` 中 `fetchedAt > since` 的项；`since` 缺失 / 非法时回退为全量（首次 bootstrap）
  - 响应带 `serverTime`（ISO）作为下次 `since` 游标 + `count`，`Cache-Control: no-store`
  - 抽 `lib/repos-sync.ts` 纯函数（`parseSince` / `filterReposSince` / `buildReposSyncResponse`），route 只做薄壳；加 `lib/__tests__/repos-sync.test.ts`
  - SSE 通道已有（M1-T3），本项只补 REST 兜底（客户端断线重连后拉增量）
- [x] **M9-T3** [P3] 历史 repo 能批量补打标
  - 新建 `lib/llm-batch.ts` 包装 Anthropic Message Batches API：构建 batch request（每条 `custom_id` 唯一）、`messages.batches.create` 提交、`messages.batches.retrieve` 轮询到 `processing_status === 'ended'`、`messages.batches.results` 流式 jsonl 解码
  - 复用 `lib/llm.ts` 的 system prompt + 闭词表渲染（`taxonomyForPrompt`）+ `SUGGEST_TAGS_SCHEMA`（Batch API 支持 `output_config.format`）；cache_control 在 batch 里无效，跳过
  - 新建 `scripts/batch-retag.ts` CLI：`tsx scripts/batch-retag.ts [--dry-run] [--limit N]` 扫 `$USER_ROOT/repos/`，跳过 `tags` 已非空 或 `llmNeedsReview=false` 已有建议 的 repo，调 `submitBatch()` 拿到 `batch_id` 后台轮询，结果回来后用 `patchRepo()` 写 `llmSuggestedTags` + `llmNeedsReview`
  - `--dry-run` 模式只打"将提交 N 条 / 已跳过 M 条"统计，不实际调 API
  - 进度日志走 `childLogger('llm-batch')`，token 用量走 `recordUsage`（累加每个 succeeded 行的 usage）
  - 单测：`lib/__tests__/llm-batch.test.ts` mock Anthropic SDK：build requests 形状（每个 request 含 `custom_id` slug、`params` 走 Messages API shape）、轮询到 `in_progress` → `ended` 才解析、单个 request 失败/取消/过期不抛整体（容错标记 `dropped`）、results.jsonl 解析对齐 custom_id；CLI 行为测试聚焦 `selectTargetsToRetag()` 纯函数（已打满 / 已有建议 / 空 readme 的 repo 是否被跳过）
- [x] **M9-T4** [P3] UI 文案中英混杂统一为中文
  - 用 grep 扫描 `app/` + `components/` + `server/` 下用户可见字符串（label / placeholder / aria-label / button text / status / error），列出中英混杂清单（参考 `server/actions/repos.ts:58` 已用中文 + `lib/llm.ts:73` 还是英文的对比）
  - 区分技术词保留（`ANTHROPIC_API_KEY` / `GITHUB_TOKEN` / `Claude` / `Markdown` / slug / kebab-case / `JSON` / `pino` 等）与用户文案的英文——后者统一改成中文
  - 改：layout nav（Repos/Tags/Settings/Trash/Add Repo）、home view toggle、empty state、repo detail（GitHub metrics/Activity/My rating 所有 Stat label + "Open on GitHub"）、repo card（review / created / fetched）、repo-explorer（搜索/clear/No matches）、repo-list-table（列名 + "No rows match..."）、tag-filter-bar（Filter tags / Clear all / Active:）、tag-editor（Tags / Add tags / Filter addable tags / No tags yet / No addable tags / Every taxonomy tag is already applied / Saving… / Failed to save tags）、note-editor（placeholder / Markdown notes / Hide preview / Show preview / Saving… / Saved / Not saved yet / Failed to save / Retry / Saved Xs ago）、taxonomy-manager（Manage tags / Add a new tag / Existing tags / All field label / Add tag / Reset / Delete 确认）、re-suggest-button（Preparing… / Asking Claude… / Saving… / ✓ Done / Re-suggest）、refresh-button（Refresh + title）、delete-repo-button（Delete + title + confirm）、delete-tag-button（Delete tag + title + confirm）、theme-toggle（Switch to light/dark mode）、onboarding-banner 已中文为主，留英文 "Onboarding 引导" aria-label 改中文、repos/new（Back / Add a repo / fetch/suggest/import 状态）、repos/[...slug]/page.tsx（All repos）、tags page（Tags + 描述 + Back to repos）、tag detail body（Tag note / placeholder / Tag metadata / Slug / Dimension / Parent / Color / Links / Search on GitHub / All tags / No repos are tagged with this yet / N repos use this tag）、settings page（Settings + 描述）、trash page（Trash / Trash is empty / 描述 / Corrupt file / Deleted）、llm-stats-panel（LLM calls / Input tokens / Output tokens / Cache hit rate / Token breakdown / Recent months / total tokens / cache hit / No cache reads yet / Input (paid) / Cache read / Cache write / Output / Total ... tokens across ... calls / refreshed / Stats persist in）
  - 同步修测试断言里依赖的英文文案（`components/__tests__/tag-editor.test.tsx` 的 `getByLabelText('Remove ... tag from this repo')` / `getByText('Tags')` 等）——把测试断言也改成中文
  - 不动：tech tokens / 标识符（`ANTHROPIC_API_KEY`、`JSON`、`pino`、`Claude`、slug、`kebab-case` 等）、server 端 JSDoc 注释、system prompt（LLM 内部用的英文）
  - 跑 `pnpm typecheck` + `pnpm test` 验证；已有 `pnpm lint` pre-existing 7 错跳过
- [x] **M9-T5** [P3] 日期格式固定 `zh-CN`
  - 在 `lib/date-format.ts` 新建 zh-CN locale 的共享日期格式化 helper：`formatLocalDate(iso)` / `formatLocalDateTime(iso)` / `formatLocalTime(iso)` —— 把所有 Date 类型的 `toLocaleDateString()` / `toLocaleString()` / `toLocaleTimeString()` 调用替换进去
  - 涉及文件：`app/trash/page.tsx`（1 处 `toLocaleString()`）、`app/repos/[...slug]/repo-detail-body.tsx`（3 处 `toLocaleDateString()` / `toLocaleString()`）、`components/llm-stats-panel.tsx`（1 处 `toLocaleTimeString()`）
  - 不动：`n.toLocaleString('en-US')` / `n.toLocaleString()` 这类纯数字调用（已在 `app/repos/[...slug]/repo-detail-body.tsx` 用于 stars/forks/watchers/issues 计数、`components/llm-stats-panel.tsx` 用于 tokens 计数）
  - 不动：`components/repo-card.tsx` 和 `components/repo-list-table.tsx` 里的 `formatDate()` —— 它们已经返回 ISO 风格的 `YYYY-MM-DD`，本就跟 locale 无关
  - 加 vitest 单测 `lib/__tests__/date-format.test.ts` 验证三个 helper 在固定 ISO 输入下的 zh-CN 输出（用 `Intl` 默认 `zh-CN` 格式断言）

## M10 测试 / 质量门禁

- [x] **M10-T1** [P1] Server actions 有单测覆盖
  - 新建 `server/actions/__tests__/`
  - `addRepoAction` / `refreshRepoAction` / `updateRepoTagsAction` / `updateRepoNotesAction` / `deleteRepoAction` / `updateTagNoteAction` 单测
  - mock `repo-store.ts` / `tag-store.ts` 写盘
  - happy + 错误路径（lock timeout / 损坏 MD）
- [x] **M10-T2** [P2] E2E 覆盖核心流程
  - 装 `@playwright/test` 作为 devDependency（不下载 browser binary，类型 + 配置即可）
  - `playwright.config.ts` 基础配置：`testDir=e2e` / `baseURL=localhost:3636` / `webServer=pnpm dev` / 单 worker / `trace: retain-on-failure`
  - `e2e/global-setup.ts`：临时 `CURIO_USER_DIR`（`mkdtempSync`）+ 把 fake scraper 复制到 `scripts/scraper/index.js`，teardown 删 stub + 删 tmpdir；`CURIO_LLM_ENABLED=false` 避免 CI 拨 Anthropic
  - `e2e/fixtures/scraper-stub.mjs`：fake scraper，emit deterministic `RepoMeta` JSON（含 readme / topics / license 等），让 `addRepo` 流程不依赖真实 GitHub
  - `e2e/core-flow.spec.ts`：单 test 串 6 个 `test.step`（添加 repo → 编辑笔记（`NOTES_DEBOUNCE_MS=800` 防抖）→ 编辑 tag（`TAGS_DEBOUNCE_MS=300` 防抖）→ 跳转 home + 点 card → soft delete 走 `/trash` → restore）
- [x] **M10-T3** [P2] LLM 大词表采样路径有单测
  - `lib/__tests__/llm.test.ts` 加 `MAX_TAGS_IN_PROMPT` 路径测试（assert 渲染后的 user prompt）
  - 验证 100-tag 大词表采样后 ≤ 80、按维度均匀分布（per-dim fair share）
  - 小词表路径也覆盖（4 tag、79 tag 直通，零采样）
  - 边界场景：80 / 81 tag 阈值、某维度为 0（空 dim）、各维度 size 悬殊（1 dim 占大头）

## M11 数据存储模型重构

> **范围**：repo 存储、tag taxonomy、tag 笔记三个层面的 schema / 路径 / 行为变更。整体可一波迁移脚本处理，强烈建议按 T1 → T3 → T4 → T5 → T6 → T2 顺序实施（README 保存依赖 schema 稳定）。

- [x] **M11-T1** [P1] repo 拆分为 `info.json` + `notes.md` + `readme.md` 三个文件
  - **路径**：
    - `$USER_ROOT/.gh-curio/repos/<owner>__<name>/info.json`（GitHub API 抓取的**原始字段**，不含 tags / 派生数据；mtime = 抓取时间）
    - `$USER_ROOT/.gh-curio/repos/<owner>__<name>/readme.md`（GitHub README 完整原文，写入逻辑见 M11-T2）
    - `$USER_ROOT/.gh-curio/repos/<owner>__<name>/notes.md`（**派生数据** frontmatter + 用户笔记 body；可选）
  - **关键设计**：**tag 等用户 / LLM 编辑字段全部移到 `notes.md` frontmatter**，`info.json` 只承载 GitHub 抓取的事实字段（避免重抓覆盖用户编辑的数据）。详细切分见 prd §5.1。
  - **目录式**而非顶层并列（`info/` + `notes/` + `readme/`）：未来可在 `<owner>__<name>/` 下放 `attachments/`；git diff 上三类变更天然分文件
  - **info.json schema**（`lib/info-schema.ts`，原 `frontmatter.ts` 拆分为 `info-schema.ts` + `notes-schema.ts`）：仅 GitHub 字段（slug / url / title / description / stars / forks / watchers / openIssues / language / languages / license / createdAt / pushedAt / sizeKB / topics）；Zod 校验
  - **notes.md frontmatter schema**（`lib/notes-schema.ts`）：tags / llmSuggestedTags / llmNeedsReview / reviewStatus / priority / confidence / personalRating / relatedRepos / references
  - **存在性约束**：
    - `info.json`：每次 `addRepo` / `refreshMeta` 必须写；list 时无 `info.json` 跳过 + warn
    - `readme.md`：可选；无 README 时不创建
    - `notes.md`：无任何派生字段 + 无笔记时**不创建**；删空（无 tag + 无 body）后 `rm` 而不是写空文件
  - `lib/path.ts` 加 `repoDirPath(slug)` / `repoInfoPath(slug)` / `repoNotesPath(slug)` / `repoReadmePath(slug)` helper
  - `lib/repo-store.ts`：`readRepo()` / `writeRepoInfo()` / `readRepoNotes()` / `writeRepoNotes()` / `readRepoReadme()` / `writeRepoReadme()` / `hasNotes(slug)` 拆开；`writeRepoInfo` 走 `JSON.stringify` + 原子写；`writeRepoNotes` 走 gray-matter；`listRepos()` 扫描改为"递归目录、读 `info.json`"
  - `server/actions/repos.ts`：tag 编辑只动 `notes.md` frontmatter；删除所有 tag + 清空 body 时 `rm notes/<slug>.md`
  - `components/note-editor.tsx` / `tag-editor.tsx`：写入目标改为 `notes.md`（body / frontmatter）
  - **迁移**：检测 `repos/*.md`（扁平）→ 拆分为 `<slug>/info.json` + `<slug>/notes.md` + `<slug>/readme.md`（原 frontmatter.readme 种入；完整版由 M11-T2 重抓覆盖）；lazy migration + pino 日志
  - **兼容**：读路径保留 fallback，写入强制走新路径
  - **单测**：info / notes schema 校验；info JSON round-trip；notes frontmatter+body round-trip；删空 notes → rm；list 跳过无 info.json；迁移脚本多种情况
  - **E2E**（M10-T2）：编辑笔记 → 删空 → notes.md 不存在；编辑 tag → 重抓 info → tags 不被覆盖；refresh 后 info.json mtime 更新但 notes.md 未动

- [x] **M11-T2** [P1] repo README 完整保存并作为 LLM tagger 输入依据
  - `lib/github.ts:fetchRepoMetaById` 放开 ≤2KB readme 截断；新增 `fetchRepoReadme(owner, repo)` 单独拿完整 README
  - `lib/repo-store.ts:writeRepoReadme(slug, content)` 写 `<slug>/readme.md`；空 README 不创建；mtime 同步刷新
  - `lib/llm.ts:suggestTags` 输入路径改为读 `readme.md` 完整文件；不存在时回退 `info.json` 的 `description` + `topics`
  - `addRepoAction` / `refreshRepoAction`：并行 `fetchRepoMeta` + `fetchRepoReadme`；info 失败整体失败，readme 失败仅 warn
  - `M11-T1` 迁移期间原 frontmatter `readme` 字段保留为兼容（≤2KB 种子）；迁移完成后清掉 info.json 的 readme 字段
  - `MAX_README_BYTES` 上限（512KB）+ 超限 `<!-- truncated -->` 标记
  - **单测**：readme 输入路径（完整 / 不存在回退）；`writeRepoReadme` 写 / 删空 / mtime 同步
  - **E2E**：添加 repo 后断言 `repos/<slug>/readme.md` 内容匹配 stub README fixture

- [x] **M11-T3** [P1] taxonomy schema 升级为 path-style slug + 多语言 `name_i18n`
  - `lib/taxonomy-schema.ts`：tag.slug 改为 path-style（`^[a-z0-9-]+(\/[a-z0-9-]+)*$`）；tag.name 改为 `name_i18n: Record<Locale, string>`（Locale 至少 `zh` / `en`）
  - 保留 4 dimension 顶层 namespace（slug 跨 dim 可重名，如 `shape/lib` 和 `task/lib` 都合法）
  - `lib/taxonomy.ts:loadTaxonomy()` 解析新 schema；缺 `name_i18n.zh` 回退 `name_i18n.en` → `name`（向后兼容旧 taxonomy.yml）；加载日志 warn 缺翻译
  - **迁移**：`data/taxonomy.yml` 现有扁平 slug 不变（`lib` 等已是合法单段 path-style）；`name` → `name_i18n.zh`（同步保留 `name` 字段做兜底）
  - `components/tag-chip.tsx`：按当前 locale 取 `name_i18n[locale]` → fallback `name_i18n.zh` → fallback slug
  - `components/taxonomy-manager.tsx`：编辑表单支持 zh + en 双 input（可扩更多 locale）
  - **单测**：合法 slug（含 `/`）/ 非法 slug（`..` / 连续 `/` / 中文）/ 缺 `name_i18n.zh` 回退

- [x] **M11-T4** [P1] tag 笔记文件路径改造为 `<dim>/<slug-path>.md`
  - 路径从 `$USER_ROOT/tags/<dim>/<slug>.md`（扁平）改为 `$USER_ROOT/.gh-curio/tags/<dim>/<slug-path>.md`（path-style；`/` 创建子目录）
  - `lib/path.ts:tagNoteAbsolutePath(dim, slug)`：`foo/bar` → `$USER_ROOT/.gh-curio/tags/<dim>/foo/bar.md`；自动 `mkdir -p` 中间目录
  - `lib/tag-store.ts` 读写路径改造；新增迁移：旧 `tags/<dim>/<slug>.md` → 新路径
  - taxonomy 编辑（重命名 slug / 改 parent）：原子写 `taxonomy.yml` + 移动 tag 笔记文件
  - **双写策略**：tag 笔记和 `taxonomy.yml` 的 `name_i18n` / `parent` / `description` 字段保持一致，store 层做原子写 + 失败回滚
  - **单测**：`tagNoteAbsolutePath('shape', 'foo/bar')` 正确；`mkdir -p` 中间目录；旧路径迁移；tag 改名时文件移动正确

- [x] **M11-T5** [P1] tag 筛选默认 include children + path-style slug 显示
  - `components/tag-filter-bar.tsx`：三态默认值从 `off` 改为 `include`（点击循环仍是 off → include → only → exclude → off，但点选新建条目时默认 include）
  - TagPill label 显示 path-style slug（`foo` / `foo/bar`，`/` 视觉提示层级）
  - `lib/repo-filter.ts`：默认 state 从 `off` 改为 `include`，让 `matchesSelection` 自动展开 children
  - **单测**：默认 include 时筛选 `foo` 命中 `foo` + `foo/bar`；显式选 only 时只命中 `foo`

- [x] **M11-T6** [P2] taxonomy-manager 拖拽改层级 + 多语言编辑
  - `components/taxonomy-manager.tsx`：tag 列表支持 HTML5 drag-and-drop（`draggable` + `onDragStart/onDrop`），拖到另一个 tag 上 → source 的 parent 改为 target；拖到列表顶部 → parent 改为 null
  - **校验**：拖动后深度 ≤ 3（`a/b/c/d` 禁止）；循环引用检测（A 拖到 B 之下但 B 是 A 的后代 → 拒绝）
  - 多语言编辑（zh + en 双 input 在表单里），与 M11-T3 联动
  - 同步重写 `taxonomy.yml` + 移动 tag 笔记文件（与 M11-T4 联动）
  - **单测**：拖动改 parent 成功；深度超限拒绝；循环引用拒绝；双 locale 编辑往返

## M12 键盘快捷键

- [x] **M12-T1** [P1] 用户能用键盘快捷键完成常见页面操作
  - 复用 M8-T3 的 `components/keyboard-shortcuts.tsx`（client + prefix state + cheat sheet dialog）作为注册入口，按操作分组扩展
  - 列表导航：`j` / `k` 上下移动选中行（repo list / table 共用）、`g g` 跳到顶部、`G` 跳到底、`o` / `Enter` 进入当前行详情
  - 添加 repo：`n` 直跳 `/repos/new`（替代或并存现有的 `g+a` prefix 快捷键）
  - 搜索：`/` 聚焦 repo explorer 搜索框、`Cmd/Ctrl+K` 打开命令面板
  - 标签筛选：`f` 聚焦 tag filter、`c` 清空全部筛选
  - 主题切换：`Shift+D`（避开与 `d` 删除冲突）
  - 编辑模式：详情页 `e` 进入 note-editor 编辑态（沿用现有 textarea 焦点）
  - cheat sheet dialog（`?`）扩展列出全部新增快捷键 + 触发场景 + 平台差异
  - 跨平台 `Cmd` (macOS) / `Ctrl` (Win/Linux) 修饰键兼容
  - 不抢 input / textarea / contenteditable 中的键位（沿用 M8-T3 的 target 检测）
  - **单测**：按键 → 操作映射（j/k 改变选中 index、`o`/`n` 触发 router.push、`c` 清空筛选、`?` 打开 dialog 等）；input 中按键被忽略

## M13 管理页面 + 鉴权

> **两 task 一起构成完整的"日常浏览 vs 集中管理"分层**：T1 控普通页 button 可见性 + server action 防御；T2 控 admin 页入口鉴权（即便手动访问 `/admin` URL 也要 token）。

- [x] **M13-T1** [P1] 写操作按 `config.uiVisibility` 矩阵控制普通页可见性 + server action 防御
  - **数据模型**：`lib/config.ts` schema 加 `uiVisibility` 字段（Zod），9 个 boolean：
    - `canAddRepo` / `canDeleteRepo` / `canEditRepoTags` / `canEditRepoNotes`
    - `canAddTag` / `canDeleteTag` / `canManageTaxonomy`
    - `canViewTrash` / `canEmptyTrash`
  - **默认值**（config 缺失 / 损坏 / 字段缺失时回退）：
    ```ts
    const DEFAULT_UI_VISIBILITY = {
      canAddRepo: true,        // 入库是核心场景
      canDeleteRepo: false,    // 破坏性
      canEditRepoTags: true,   // 日常动作
      canEditRepoNotes: true,  // 日常动作
      canAddTag: false,        // 低频 + 需谨慎
      canDeleteTag: false,     // 高风险
      canManageTaxonomy: false,
      canViewTrash: true,      // 兜底入口
      canEmptyTrash: false,    // 高风险
    };
    ```
  - **`lib/ui-visibility.ts`**：`getUiVisibility()` helper（mtime 缓存 + schema 校验失败回退默认），给 RSC 与 server action 共用
  - **server action 防御**：每个写操作 server action 头部检查对应 uiVisibility 字段，越权时抛 `PermissionDeniedError`（新错误类型，业务码 `PERMISSION_DENIED`），即使 client 直接 fetch 也无法 bypass：
    - `addRepoAction` 守卫 `canAddRepo`
    - `deleteRepoAction` 守卫 `canDeleteRepo`
    - `updateRepoTagsAction` 守卫 `canEditRepoTags`
    - `updateRepoNotesAction` 守卫 `canEditRepoNotes`
    - `addTagAction` / `deleteTagAction` 守卫 `canAddTag` / `canDeleteTag`
  - **普通页面 UI 按矩阵渲染**：
    - nav 栏（`app/layout.tsx`）：`canAddRepo=false` 时隐藏"添加 repo"按钮；`canViewTrash=false` 时隐藏"回收站"链接
    - 仓库列表（`app/page.tsx` / `?view=list`）：`canAddRepo=false` 时隐藏空态 / toolbar 的 "添加 repo" CTA
    - 详情页（`app/repos/[...slug]/page.tsx`）：`canDeleteRepo=false` 时隐藏 Delete 按钮；`canEditRepoTags=false` 时 tag-editor 改成只读；`canEditRepoNotes=false` 时 note-editor 改成只读
    - tag 详情（`app/tags/[dim]/[slug]/page.tsx`）：`canDeleteTag=false` 时隐藏 Delete tag 按钮
    - tag 管理抽屉（`components/taxonomy-manager.tsx`）：`canAddTag=false` 时隐藏添加表单；`canManageTaxonomy=false` 时整体抽屉入口在 tag 页不可见（仅 admin 页可达）
    - 回收站（`app/trash/page.tsx`）：`canEmptyTrash=false` 时隐藏"清空"按钮（仅 Restore / 单个 Permanent delete 可用）
  - **单测**：
    - `lib/__tests__/ui-visibility.test.ts`：默认值、缺失字段回退、损坏 JSON 回退、mtime 缓存命中
    - `server/actions/__tests__/permissions.test.ts`：每个 server action 配 uiVisibility=true/false 两种 case，越权时抛 `PermissionDeniedError` 且不调用底层 store
  - **E2E**（扩展 M10-T2 core-flow）：默认配置下走"添加 → 编辑 → 详情"主流程；admin 页关闭 `canEditRepoTags` 后 tag-editor 变只读；admin 页关闭 `canAddRepo` 后 nav 与列表 CTA 隐藏；模拟 client bypass 验证 server action 被拒绝

- [x] **M13-T2** [P1] admin 页面 + token 鉴权
  - **鉴权机制**：`.env` `CURIO_ADMIN_TOKEN=<random-secret>`（生成方式 `openssl rand -hex 32`，写入 `.env.example`）；Next.js middleware (`middleware.ts`) 拦截 `/admin*` 与 `/api/admin*`：
    - 未带 admin cookie → 跳 `/admin/login`
    - 带 cookie 但 token 不匹配 → 清 cookie + 跳 `/admin/login`
  - **`/admin/login` 页面**：单 input + submit（client component），调 server action `verifyAdminTokenAction(input)`：服务端读 `.env` 的 `CURIO_ADMIN_TOKEN`，匹配则写 httpOnly cookie `gh-curio-admin`（HMAC 签名 + 24h 过期），跳 `/admin`
  - **关键安全**：token 比对只在 server-side 做；httpOnly + Secure + SameSite=Lax cookie；登出走 `/api/admin/logout` 清 cookie
  - **失败防御**：暴力破解防护（同一 IP 5 分钟内 5 次失败 → 15 分钟冷却，写 pino log）
  - **管理页面 UI**（`app/admin/page.tsx`，client + server hybrid）：
    - 顶部说明"管理页面始终可用所有操作，与 `uiVisibility` 矩阵无关"
    - **Part 1**: 9 个 boolean uiVisibility 字段 + toggle switch（手写 button 即可）
    - toggle 触发 `updateUiVisibilityAction` server action，写 `config.json`（mtime 失效 → 下次读拿到新值；写盘走 `proper-lockfile` 原子写）
    - 配以"恢复默认值"按钮
    - 列表底部加一段说明："这是 UI 可见性控制 + 单密码鉴权，不是完整认证系统。可直接编辑 `data/config.json` 绕过 UI；泄露 `CURIO_ADMIN_TOKEN` 等于失去 admin 保护。"
    - **Part 2**（远期扩展占位）：admin token rotate、session 列表、audit log 展示（v2 考虑）
  - **nav 加管理入口**（`app/layout.tsx`）：顶部右侧新增"管理"图标按钮（lucide `Shield`），始终显示（个人项目，admin 总是可达），跳 `/admin/login`（未登录态）或 `/admin`（已登录）
  - **单测**：middleware 路径分流（`/admin` vs `/admin/login`）；token 校验（正确 / 错误 / 缺失）；cookie 过期 / 清除；admin 页 toggle 触发 server action；按钮 hidden 状态对应 uiVisibility=false
  - **文档**：`docs/prd.md` §9 范围外补："admin token 是单密码鉴权，不构成完整认证系统（无密码重置 / 无邮箱验证 / 无 2FA / 无 multi-tenant）；用于防止误触 + 旁观者改 admin settings"

## M14 AI 建议术语统一 + tag 框内集成

> **设计原则**：把"AI 建议"从详情页独立 section 改成 tag 框内集成按钮 + 被建议 tag 做标记，让用户**点击带标记的 tag 直接完成添加**（不需要先看 section 再去 tag 框选）。rationale 通过 mouse hover tag chip 时 tooltip 显示，不占固定屏幕空间。

- [ ] **M14-T1** [P1] "AI 建议" 术语统一 + tag 框内集成入口 + hover rationale + 一键应用
  - **术语统一**（保留"AI"作为通用术语，去 Claude 品牌名）：
    - `app/repos/[...slug]/repo-detail-body.tsx:129` "Claude 建议的 tag" → "AI 建议的 tag"
    - `app/repos/[...slug]/repo-detail-body.tsx:175` 同上
    - `app/repos/[...slug]/repo-detail-body.tsx:179` 提示语 "让 Claude 基于 MD 文件..." → "让 AI 基于 MD 文件..."
    - `app/repos/new/page.tsx:18` "并让 Claude 从你的词表中推荐 tag" → "并让 AI 从你的词表中推荐 tag"
    - `app/page.tsx:179` 同上
    - `components/onboarding-banner.tsx:71` 同上
    - `components/refresh-button.tsx:55` tooltip "重跑 Claude tag 建议" → "重跑 AI tag 建议"
    - `components/re-suggest-button.tsx:93` "询问 Claude 中…" → "询问 AI 中…"
    - `components/re-suggest-button.tsx:111` tooltip 同 refresh-button
    - **保留**：`Claude` 在 system prompt + JSDoc 注释中作为技术引用（"claude API"等），按 M9-T4 规则不动；用户可见文案全改
  - **删除独立"AI 建议的 tag" section**（`app/repos/[...slug]/repo-detail-body.tsx:126-167`）：
    - 移除 "Claude/AI 建议的 tag" h2 + 整段 ul 列表
    - 移除空态的 "暂无建议" 区块（因为入口移到 tag 框内，不再"独立"）
    - 保留 `re-suggest-button`（**改名 + 移位**：从原 section 标题旁移到 `tag-editor` 顶部）
  - **tag-editor 顶部集成"AI 建议"按钮**（`components/tag-editor.tsx`）：
    - 在 "已应用 tag" 区域 + "添加 tag" 区域之间加一条横栏：左边 "AI 建议（5）" + 右边 "✦ 重新建议" 按钮
    - 横栏默认折叠 / 空（"AI 建议" 未触发时显示 "✦ AI 建议" 一个按钮，点了展开 + 调 reSuggestTagsAction）
    - 点 "✦ AI 建议" / "✦ 重新建议" → 调 reSuggestTagsAction（已有）
    - 触发后：横栏展示"AI 建议的 N 个 tag"+ 列表（仅做标记，不预选）
  - **被建议的 tag 在 tag-editor 里做标记**：
    - 在 `components/tag-chip.tsx` 加 `suggested?: boolean` prop
    - `suggested=true` 时：
      - 加 `Sparkles` 图标（lucide）前缀
      - 边框变 dashed（`border-dashed`）
      - 加 data attribute `data-llm-suggested="true"` + `data-llm-rationale="..."`（用于 tooltip）
    - 不强制选中 / 不阻止用户修改——仅视觉提示
  - **rationale 通过 hover tooltip 显示**：
    - 简版：用原生 `title={rationale}` attribute（最简单，但样式受限）
    - 推荐：装 `@radix-ui/react-tooltip`（~10KB gzip，a11y 完整）或手写一个 `HoverCard` client component
    - hover tag chip 300ms 后显示气泡，content 是 rationale（≤ 280 字符）+ confidence %
  - **点击被标记的 tag → 一键添加到已选 tags**：
    - tag-editor `onRemove` / `onAdd` 现有逻辑保持
    - `suggested=true` 的 tag 在 tag-editor 列表中**显示但未选中**（与现状 addable list 一致）
    - 用户点 tag chip 上的"+ 应用"按钮（或 chip 自身）→ 加到 `tags` 字段，触发防抖 save
    - 应用成功后该 tag 的 `suggested` 标记消失（state 同步）
    - rationale 标记的 tag 应用后从"AI 建议"列表移除（避免重复）
  - **添加 tag 后自动消失**：
    - tag-editor 维护 `suggestedSlugs: Set<string>` state（点 "AI 建议" 按钮后填入）
    - 用户点 chip 应用 → 从 `suggestedSlugs` 删除 + 加到已选 tags
    - `suggestedSlugs` 为空时横栏的 tag 列表区域折叠
  - **单测**：
    - `components/__tests__/tag-editor.test.tsx`：扩展加 `data-llm-suggested` / `data-llm-rationale` 断言
    - `components/__tests__/re-suggest-button.test.tsx`（新）：点 → 调 server action → 等待 → 看到 suggested tag 列表
  - **E2E**（扩展 M10-T2 core-flow）：
    - 添加 repo → tag-editor 默认状态（无 suggested）
    - 点 "✦ AI 建议" → loading → 看到 N 个 suggested tag chip（虚线 border + Sparkles）
    - hover 某个 suggested tag → 看到 tooltip 显示 rationale
    - 点该 suggested tag → 立即加到已选 tags + 该 chip suggested 标记消失
    - 提交 → `tags` 字段含刚才点的 tag
  - **server action 复用**：`reSuggestTagsAction` 不变（已支持返回 enriched suggestions + llmError）
  - **数据契约**：
    - `llmSuggestedTags` 数组仍存于 notes.md frontmatter（不变）
    - 详情页 RSC 读取 `doc.llmSuggestedTags` 直接传给 `tag-editor`（作为初始 suggestedSlugs state）
    - 用户首次进详情页：tag-editor 自动展开"AI 建议"横栏 + 显示已存的 suggested tags（无需再点）
    - 但用户主动点 "✦ 重新建议" 才会调 server action 覆盖
  - **迁移兼容**：M14-T1 上线后，旧的 `Claude 建议的 tag` section 的展示代码删除（一次性 cleanup commit）
