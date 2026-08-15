# ADD(Architecture Design Document) 架构设计文档

## 视图导航

| #   | 视图                       | 章节                                             | 回答的问题                                               |
| --- | -------------------------- | ------------------------------------------------ | -------------------------------------------------------- |
| 0   | **Context & Mental Model** | [§0](#0-context--mental-model)                   | 这个项目为什么存在？浓缩成一句话是什么？                 |
| 1   | **Logical**                | [§1](#1-logical-view--领域职责)                  | 系统由哪些模块组成？各自管什么？                         |
| 2   | **Data**                   | [§2](#2-data-view--数据契约与存储)               | 数据长什么样？存在哪？怎么一致？                         |
| 3   | **Development**            | [§3](#3-development-view--代码组织与技术栈)      | 代码怎么组织？用了什么栈？刻意没用啥？                   |
| 4   | **Runtime**                | [§4](#4-runtime-view--运行时流程与并发)          | 请求怎么走完？并发怎么管？                               |
| 5   | **Physical**               | [§5](#5-physical-view--部署与资源)               | 跑在哪？怎么部署？怎么扩？                               |
| +1  | **Scenarios**              | [§6](#6-scenarios--核心用例)                     | 用户的关键路径怎么走？                                   |
| 6   | **Decision**               | [§7](#7-decision-view--架构决策)                 | 为什么这么做？放弃了什么？什么时候会崩？                 |
| 7   | **Behavior (AI 专属)**     | [§8](#8-behavior-view--llm-行为视图-ai-项目专属) | Prompt 在哪？token 怎么省？LLM 自主 vs 强约束怎么分？    |
| —   | **Synthesis**              | [§9](#9-synthesis--核心抽象与骨架)               | 一句话核心抽象？3 个骨架决策？作者最不希望被改坏的部分？ |
| —   | **Critical Lens**          | [§10](#10-critical-lens--批判性视角)             | 3 个最大毛病？hype 风险？二次开发陷阱？                  |

> **图例**: 📋 = 事实层 · 💭 = 判断层（基于经验的合理推测）· ❓ = 需用户确认 · ⚠️ = 已识别但暂未修的问题

---

## 0. Context & Mental Model

### 0.1 根本痛点 📋

重度刷 GitHub 的开发者被自己的 star / fork 淹没——`github.com/stars` 只有"按时间倒序"一维视图，外部"知识库"工具（Notion / Obsidian）没有 GitHub 元数据，AI 代码搜索工具（Phind / Cursor）解决的是"找代码"不是"管收藏"。gh-curio 占据**"个人化 GitHub 收藏 + AI 打标 + 多维标签 + Markdown 笔记"**这个空缺。

### 0.2 核心信念 / 隐含假设

| #   | 信念                                                                        | 出处                    |
| --- | --------------------------------------------------------------------------- | ----------------------- |
| 1   | **Local-first > cloud**——一份 git 仓库就是完整备份                          | README §"数据完全本地"  |
| 2   | **文件即数据库 > 真数据库**——单文件 diff 友好、可手编、零运维               | DEVELOPMENT §6 DA-1     |
| 3   | **字段归属是契约**——重抓 GitHub 永远不能覆盖用户编辑                        | DEVELOPMENT §5.3 / DA-6 |
| 4   | **Schema-constrained LLM > free-form LLM**——防止"幻觉标签"污染闭集 taxonomy | DA-7                    |
| 5   | **单用户简单 > 多用户复杂**——不做 auth / 多设备 / 协作                      | PRD §3 / §9             |

### 0.3 与同类项目的差异化

- **vs Obsidian GitHub 插件**：Obsidian 是"通用笔记 + 双链"，GitHub 数据是附件；gh-curio 是"GitHub 数据一等公民 + LLM 建议 + 闭集 taxonomy"。
- **vs GitHub Stars 自身**：GH 只有一维时间序；gh-curio 4 维交叉筛选 + 私笔记 + AI 增援。
- **vs Raindrop.io / Pocket**：通用书签；gh-curio 代码专属元数据（语言 / license / stars / topics / push recency） + LLM 阅读 README。
- **vs DeepWiki / Cursor**：解决"找 / 读代码"，gh-curio 解决"管收藏"。

### 0.4 一句话核心抽象 💭

> **"你的 GitHub 收藏，以 Markdown 文件的形式被你自己的 git 仓库备份，让 LLM 帮你按闭集 taxonomy 整理成可多维检索的知识库。"**

### 0.5 项目类型识别 → checklist 加载

- [x] **AI / Agent 项目**（LLM 调用 for auto-tag）→ 触发 Phase 3 Behavior View
- [x] **Web 应用**（Next.js 15 App Router + RSC + Server Actions）
- [ ] CLI 工具 / 数据基础设施 / 框架 / SDK

---

## 1. Logical View — 领域职责

### 1.1 分层与职责

| 层              | 模块                                                                                          | 职责                                            | **WHY 这层独立**                                      | 边界                                  |
| --------------- | --------------------------------------------------------------------------------------------- | ----------------------------------------------- | ----------------------------------------------------- | ------------------------------------- |
| **入口**        | `app/**` (RSC + Client)                                                                       | 渲染 + 路由 + 表单                              | Next.js 15 强制分层；UI 不能直接调用 IO               | 不调外部 IO；写操作只走 Server Action |
| **写边界**      | `server/actions/*`                                                                            | 错误映射 / 鉴权 / 重新校验路径                  | 把"用户可见错误 + 文件锁 + 原子写"集中到一处          | 不读 MD 业务逻辑；纯编排              |
| **存储 (CRUD)** | `lib/repo-store.ts`, `lib/tag-store.ts`, `lib/taxonomy.ts`                                    | MD 读写 + frontmatter Zod 校验                  | 单一变更面 = 改一处就改所有写                         | 不调外部 HTTP；只调 `lock` / `cache`  |
| **外部 IO**     | `lib/github.ts`, `lib/scraper.ts`, `lib/llm-provider.ts`, `lib/llm.ts`                        | GitHub / LLM HTTP 调用                          | IO 易换 vendor（Anthropic→OpenAI→本地）；业务不应耦合 | 不写 MD；不读 frontmatter 业务字段    |
| **横切关注点**  | `lib/lock.ts`, `lib/frontmatter.ts`, `lib/logger.ts`, `lib/tracer.ts`, `lib/log-sanitizer.ts` | 锁 / 序列化 / 日志 / 追踪 / 脱敏                | 同一份语义跨多个 store 复用                           | 不依赖业务类型                        |
| **UI 桥**       | `lib/repo-filter.ts`, `lib/debounce.ts`, `lib/search.ts`                                      | 客户端安全纯逻辑（client + server 都能 import） | 不引 `node:fs` 等 server-only API                     | 不写文件                              |
| **数据契约**    | `lib/path.ts`, `lib/tag-types.ts`, `lib/frontmatter.ts`                                       | URL/slug 解析 + 维度枚举 + Zod schema           | 改字段先改这里；下游靠 schema 校验                    | 不调 IO                               |

### 1.2 关键设计取舍

- **写入必须走 Server Action**（DA 的隐含约束）：RSC 直接 import lib 读，但**写操作必须**经 `server/actions/*`——这条边界是 friendly-error、withFileLock、atomicWrite 的强制汇合点。绕过它 = 绕过鉴权 + 错误处理。
- **client / server 双实现 `isLlmEnabled()`**：因 client bundle 不能 import `node:fs`，需要一个纯 env-var 检测。代价：同一份语义两份实现，必须手动保持一致。
- **后台 refresh scheduler 是进程内 daemon,不是 cron job**（DA-22 重写）：`lib/refresh-scheduler.ts` 在 Next.js 进程内用 `setTimeout(decisionInterval, computeNextDelayMs())` 动态间隔(每次 run 后按"最早过期时间 - now"重排),不引入外部 cron job / API route trigger / cluster 协调;`lib/refresh-log.ts` 写 `$USER_ROOT/refresh-log.jsonl`(rotate 90d)与 stderr 结构化日志。手动 trigger 走 server action `refreshStaleReposAction` 与 daemon 共享同一 `refreshOne` 核心函数(沿用 UC-01-04 既有建议;详见 §4.3 进程模型 + §DA-22 决策重写)。

---

## 2. Data View — 数据契约与存储

### 2.1 核心实体（v1 = IF-01-01(3-file split)之后的目录布局）

```
┌─────────────────────────────────────┐
│             Repo                     │
├─────────────────────────────────────┤
│ slug: 'owner/name'  (身份)           │
│ title / description / language       │
│ stars / forks / openIssues            │
│ topics: string[]                     │
│ createdAt / pushedAt                  │
│ info.json mtime = 抓取时间真相       │
└─────────────────────────────────────┘
            │ 1
            ▼ N
┌─────────────────────────────────────┐
│      TagBuckets (4 维度)             │
├─────────────────────────────────────┤
│ shape: string[]                      │
│ modality: string[]                   │
│ task: string[]                       │
│ domain-app: string[]                  │
└─────────────────────────────────────┘
            ▲ N (反向链接)
            │
┌─────────────────────────────────────┐
│             Tag (path-style)         │
├─────────────────────────────────────┤
│ slug: 'lib/cli/parser' (path-style)  │
│ dimension: 'shape' | 'modality' |...  │
│ parent: string | null                 │
│ name_i18n: { zh, en, ... }           │
│ description: string | null            │
└─────────────────────────────────────┘
```

### 2.2 文件级数据契约 📋

每个 repo 一个目录，三个文件，**互不重叠的字段归属**：

| 文件                              | 字段归属                         | 内容                                                                                                                                                                                                        | Zod schema                         | **WHY 拆三个**                                                            |
| --------------------------------- | -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- | ------------------------------------------------------------------------- |
| `repos/<owner>__<name>/info.json` | **GitHub-sourced**（不可变快照） | `slug` / `url` / `name` / `owner` / `description` / `language` / `license` / `stars` / `forks` / `watchers` / `openIssues` / `defaultBranch` / `topics` / `createdAt` / `pushedAt` / `fetchedAt` / `sizeKB` | `lib/info-schema.ts`               | 重抓只动这一个文件；JSON 比 YAML 快；不含用户/LLM 字段 = 物理隔离防误覆盖 |
| `repos/<owner>__<name>/readme.md` | **GitHub-sourced**               | README 原文（无 frontmatter，body 即 README）                                                                                                                                                               | 无 schema（纯文本）                | 512KB 截断；不解析不展示直到详情页                                        |
| `repos/<owner>__<name>/notes.md`  | **User-owned + LLM-suggested**   | frontmatter: `tags` / `llmSuggestedTags` / `reviewStatus` / `priority` / `personalRating` / `relatedRepos` / `references` / `llmNeedsReview` + body 自由 Markdown                                           | `lib/notes-schema.ts`              | 用户/LLM 数据集中一个文件 = git diff 看得到"AI 建议"vs"用户编辑"          |
| `tags/<dim>/<slug>.md`            | **User-owned**                   | tag 笔记                                                                                                                                                                                                    | `lib/notes-schema.ts`（同 schema） | 笔记 = body 字段，git diff 友好                                           |
| `data/taxonomy.yml`               | **Shipped-default（git 入库）**  | 闭集 4 维标签词典                                                                                                                                                                                           | `lib/taxonomy-schema.ts`           | 用户数据写 `~/.gh-curio/taxonomy.json` 覆盖                               |

### 2.3 字段归属契约（最关键的 invariant）

📋 **三条 partition**：

| 归属               | 字段                                                                                                                                                                             | 谁写              | 谁能覆盖                         |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- | -------------------------------- |
| **GitHub-sourced** | `stars` / `forks` / `watchers` / `openIssues` / `defaultBranch` / `language` / `languages` / `license` / `createdAt` / `pushedAt` / `fetchedAt` / `sizeKB` / `topics` / `readme` | scraper / refresh | `mergeGitHubMeta` 仅覆盖这些 key |
| **User-owned**     | `slug` / `url` / `title` / `description`（title/desc 可编辑）/ `tags` / `reviewStatus` / `priority` / `confidence` / `personalRating` / `relatedRepos` / `references` / `body`   | UI / 用户         | 永不通过 refreshMeta 覆盖        |
| **LLM-suggested**  | `llmSuggestedTags` / `llmNeedsReview`                                                                                                                                            | LLM（重打标覆盖） | re-suggest 时整体覆盖            |

💭 **WHY 这条契约存在**：v0 单文件 MD 时，`refreshMeta` 把整个 frontmatter 序列化写回 = 用户编辑被无声覆盖；v1 三文件拆分 + `mergeGitHubMeta` 白名单 key = 物理 + 逻辑双层防御。**代价**：加新 GitHub 字段要改 4 处（`RepoMeta` / `RepoFrontmatterSchema` / `GitHubSourcedKeys` / `mergeGitHubMeta`），漏一处就破坏契约。

### 2.4 存储选型

| 数据类型          | 选型                                                                | **WHY 不用 X（典型替代）**                                                                                                             |
| ----------------- | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| 用户数据          | **本地 Markdown + JSON + YAML frontmatter**                         | ❌ SQLite：二进制 diff vs 纯文本 diff，git 友好性差；schema 升级需双源同步。❌ PostgreSQL/MySQL：完全超出"个人 + 单设备"场景的运维成本 |
| LLM 调用统计      | **JSON 文件 `$USER_ROOT/.llm-stats.json`**（tmp + rename 原子写）   | ❌ SQLite：单文件统计不值得；JSON 一目了然                                                                                             |
| GitHub 元数据缓存 | **JSON 文件 `$USER_ROOT/.cache/`**（7d TTL）                        | ❌ Redis：本地应用无 Redis 进程；❌ IndexedDB：与"git 可备份"理念冲突                                                                  |
| 锁                | **`proper-lockfile`**（基于 lockfile 包，跨进程）                   | ❌ Node `fs.openSync` 标志：进程内锁，不防外部编辑器                                                                                   |
| 配置              | **`data/config.json`（git）+ `$USER_ROOT/config.json`（override）** | ❌ 纯 env var：不支持复杂结构（uiVisibility 矩阵）；❌ DB：杀鸡用牛刀                                                                  |

### 2.5 数据一致性

- **写盘原子性**：`atomicWrite` = tmp file + rename（`lib/frontmatter.ts`），断电不会半写。
- **跨进程互斥**：`proper-lockfile` + 5s 超时抛 `LockBusyError`，**不重试**——让用户感知冲突而非沉默延迟（DA-3）。
- **frontmatter 解析失败**：`listRepos` / `listTagNotes` **skip + warn 单文件**，不抛（DA-5）——一个坏文件不能拖死列表加载。
- **MD ↔ info.json 一致性**：三文件**互相独立**——`info.json` 可独立被 scraper 重写，`notes.md` 可独立被用户编辑；`mergeGitHubMeta` 强制只动 info.json。
- **懒迁移**（v0 扁平 MD → v1 目录布局）：`getRepo()` 检测到旧布局时**就地升级**到新布局（`lib/repo-store.ts`）。💭 推测：当前代码路径在每次读时执行迁移检查，IO 开销可忽略。

---

## 3. Development View — 代码组织与技术栈

### 3.1 目录结构

```
gh-curio/
├── app/                # Next.js 15 App Router（RSC + Server Actions）
│   ├── repos/         # 仓库列表 / 详情 / 添加 / 编辑
│   ├── tags/          # 标签列表 / 详情
│   ├── admin/         # 管理工作区（login + settings / audit / tags/reconcile【tag doctor 统一入口：misbucketed + orphan + 未来类别】，token 鉴权）
│   ├── settings/      # 看板（LLM 用量统计）
│   ├── trash/         # 软删除回收站
│   ├── api/           # REST 端点（events SSE / admin login / llm-stats / export / repos）
│   └── globals.css + layout.tsx + error.tsx + global-error.tsx
├── components/         # 共享 UI（client components, 多 'use client'）
│   ├── repo-card / repo-list-table / repo-explorer  # 列表与卡片
│   ├── note-editor / tag-editor / tag-chip          # 编辑器
│   ├── stat-card / llm-stats-panel / taxonomy-manager
│   ├── fs-event-listener (SSE 客户端) / keyboard-shortcuts
│   └── admin-* / onboarding-banner / theme-toggle
├── server/             # Server Actions（隔离 fs / 业务逻辑边界）
│   └── actions/
│       ├── repos.ts    # addRepo / refresh / updateTags / delete
│       └── tags.ts     # addTag / deleteTag / updateNote
├── lib/                # 业务库（client-safe + server-only 混合）
│   ├── 存储: repo-store / tag-store / taxonomy*
│   ├── 外部 IO: github / scraper / llm* (provider, llm, llm-config, llm-status, llm-stats)
│   ├── 横切: lock / frontmatter / cache / logger / tracer / log-sanitizer / debounce / config
│   ├── 数据契约: path / tag-types / info-schema / notes-schema / taxonomy-schema / ai-schemas
│   ├── UI 桥: repo-filter / search / tag-tree / date-format / friendly-error / utils / shortcut-map
│   └── 管理: admin-auth / admin-config / admin-shared / admin-token / admin-token-edge / permissions / ui-visibility
├── e2e/                # Playwright E2E（globalSetup 装 scraper stub + tmp user root）
├── data/               # 仓库配置（git 入库：taxonomy.yml / config.json）
├── content/            # seed 内容（tag 笔记模板）
├── docs/               # prd / tasks / add / README 规范
├── scripts/            # CLI 工具（scraper stub）
├── .claude/            # Claude Code 集成（commands / skills / settings.local.json）
└── middleware.ts       # admin 鉴权（/admin* 路径拦截）
```

### 3.2 技术栈矩阵

| 类别            | 技术                                                     | 版本    | **WHY 选这个 vs 替代**                                                                                                                        |
| --------------- | -------------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Runtime         | Node.js 20+                                              | LTS     | ✅ 单语言栈；❌ Deno：生态小（Octokit/Anthropic SDK 兼容）；❌ Bun：生产稳定性                                                                |
| Framework       | **Next.js 15 App Router**                                | ^15.1.3 | ✅ RSC + Server Actions 一站式解决"读 RSC + 写 Server Action"边界；❌ Remix：loader/action 模型等同但生态略小；❌ Vite + 单独后端：自己写边界 |
| Language        | TypeScript 5.7                                           | strict  | ✅ 路径别名 `@/*`；❌ JS：Zod / frontmatter 解析错误难定位                                                                                    |
| UI              | React 19 + Tailwind 3.4                                  | latest  | ✅ 与 Next 15 配套；`clsx` + `tailwind-merge` 拼 class；❌ CSS-in-JS：RSC 不友好                                                              |
| Icons           | lucide-react                                             | ^0.469  | ✅ tree-shakable；❌ react-icons：包大、tree-shake 差                                                                                         |
| Schema          | Zod 3.24                                                 | latest  | ✅ 同时给前端 form / 后端 action / LLM output 三处用；❌ Yup / Joi：类型推导弱                                                                |
| GitHub API      | @octokit/rest 21                                         | latest  | ✅ 官方 SDK；❌ 直接 fetch：rate-limit / ETag / 重试要自己写                                                                                  |
| LLM             | @anthropic-ai/sdk 0.40 + openai 4.50                     | latest  | ✅ 双 vendor 防单点 + 支持 fallback；❌ LangChain：抽象层太厚、本项目只要"调一次拿 JSON"，加 LangChain 是 over-engineering                    |
| 锁              | proper-lockfile 4                                        | latest  | ✅ 跨进程；❌ fs.openSync flags：进程内锁，外编编辑器改 MD 时无法互斥                                                                         |
| 文件监听        | chokidar                                                 | latest  | ✅ 跨平台；❌ fs.watch：macOS 事件丢失；❌ inotify：Linux only                                                                                |
| 搜索            | MiniSearch 7                                             | latest  | ✅ 客户端足够（v1 < 5k repos）；❌ ElasticSearch / MeiliSearch：单用户杀鸡用牛刀                                                              |
| Markdown        | react-markdown 9 + remark-gfm 4                          | latest  | ✅ RSC 安全（不 eval）；❌ marked：纯字符串不安全                                                                                             |
| 脑图            | markmap-view 0.16 + markmap-lib 0.16                     | latest  | ✅ 输入 Markdown → 自动按 `#/##/###` 层级构建节点树，与现有笔记 body 零额外解析；❌ mermaid：需改写为 mermaid 语法，破坏现有笔记即写即得      |
| 日志            | pino 9                                                   | latest  | ✅ 结构化 JSON + child logger；❌ console.log：测试不可拦截                                                                                   |
| Test            | vitest 2.1 + @testing-library/react 16 + Playwright 1.61 | latest  | ✅ Vitest 与 Vite 共配置快；Playwright 唯一覆盖真浏览器 E2E                                                                                   |
| Package manager | pnpm 9.15                                                | latest  | ✅ 锁文件内容寻址；❌ npm：lockfile 噪声大；❌ yarn：phases 已不再维护                                                                        |

### 3.3 刻意没引入的依赖（Roads Not Taken — Development 视角）

| 没引入                      | 替代选择                                   | **WHY 不引入**                                                                        |
| --------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------- |
| **LangChain / LangGraph**   | 直接用 Anthropic + OpenAI SDK              | 单次"读 README → 返回 JSON"流程；框架抽象层 = 多一层 bug 面                           |
| **Drizzle / Prisma**        | 直接读写 MD 文件                           | 数据量 100-1000；ORM 反而要写 schema 同步代码                                         |
| **Zustand / Redux / Jotai** | RSC + useState + useTransition             | 状态 = "读 MD → 渲染"，文件改 → chokidar → SSE → `router.refresh()` 已经是 state sync |
| **react-icons**             | lucide-react                               | tree-shake 差，包体积大                                                               |
| **next-auth**               | middleware + CURIO_ADMIN_TOKEN 自写        | 单密码场景 next-auth 90% 功能用不到                                                   |
| **Docker / docker-compose** | `pnpm dev` 直接起                          | 单用户本地应用，容器化纯属增加摩擦（IF-08-05 后写了 Dockerfile + compose 作为可选 self-host,不强制） |
| **tRPC**                    | 直接调 Server Action                       | Server Action 本身就是 typed RPC；tRPC 套一层是冗余                                   |
| **Vitest jsdom 全局默认**   | 按文件 `// @vitest-environment jsdom` 标注 | 大多数 lib 测试是纯 Node，jsdom boot 成本不该全员付                                   |

### 3.4 模块依赖图

```mermaid
graph TB
  subgraph "入口 (RSC + Client)"
    A[app/page.tsx<br/>app/repos/*<br/>app/tags/*]
    B[components/*]
  end
  subgraph "写边界"
    C[server/actions/repos.ts]
    D[server/actions/tags.ts]
  end
  subgraph "存储 (CRUD)"
    E[lib/repo-store.ts]
    F[lib/tag-store.ts]
    G[lib/taxonomy*.ts]
  end
  subgraph "外部 IO"
    H[lib/github.ts]
    I[lib/scraper.ts]
    J[lib/llm-provider.ts]
    K[lib/llm.ts]
  end
  subgraph "横切"
    L[lib/lock.ts]
    M[lib/frontmatter.ts]
    N[lib/cache.ts]
    O[lib/logger.ts / tracer.ts]
  end
  A --> E & F & G
  B -.->|UI bridge| P[lib/repo-filter.ts / debounce.ts / search.ts]
  A --> C & D
  C --> E & F & K & H & I
  D --> F & G
  E --> L & M & N
  F --> L & M
  K --> J & G
  J --> O
  H --> N
  I --> H
  E & F & G & K -.->|脱敏日志| O
```

**解读 (📋)**：`app/*` (RSC) 是唯一可以直接 import `lib/*` 读数据的层；写操作必经 `server/actions/*`。`lib/repo-store.ts` 是 load-bearing 文件（~1400 行），改动需小心回归测试。

**解读 (💭)**：依赖方向无环——`lib/*` 不反向依赖 `app/*` 或 `server/actions/*`。这种"读依赖 RSC，写依赖 Server Action"是边界设计的物理证据，CI 里加 `dependency-cruiser` 规则可强制。

---

## 4. Runtime View — 运行时流程与并发

### 4.1 关键链路：AddRepo

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant RSC as app/repos/new<br/>(RSC form)
  participant SA as server/actions<br/>repos.ts:addRepoAction
  participant SC as lib/scraper
  participant GH as lib/github<br/>(Octokit)
  participant CA as lib/cache<br/>(7d TTL)
  participant LLM as lib/llm<br/>suggestTags
  participant PR as lib/llm-provider
  participant RS as lib/repo-store<br/>upsertRepo
  participant LK as lib/lock
  participant FW as lib/fs-watcher
  participant SSE as app/api/events

  U->>RSC: 粘贴 URL / owner__name
  RSC->>SA: form submit (RSC action)
  SA->>SC: runScraper(slug)
  SC->>GH: fetchRepoMeta + fetchRepoReadme
  GH-->>CA: getCache / setCache
  GH-->>SC: RepoMeta + readme
  SC-->>SA: enriched meta
  SA->>LLM: suggestTags(SuggestInput)
  LLM->>PR: structuredCall(system+user+schema)
  PR-->>LLM: parsed JSON (validated by Zod)
  LLM-->>SA: {tags, needsReview, dropped}
  SA->>RS: upsertRepo (info + notes + readme)
  RS->>LK: withFileLock(target, fn)
  LK-->>RS: lock acquired
  RS->>RS: atomicWrite (tmp + rename)
  RS-->>SA: done
  SA-->>RSC: revalidatePath('/repos/<slug>')
  FW-->>SSE: file change event
  SSE-->>U: router.refresh() (其他打开的 tab)
```

**解读 (📋)**：链路 7-9 步全部串行，LLM 是最慢的（典型 1-3s）。AddRepo 总耗时 = GitHub HTTP × 2 + LLM × 1 + 文件 IO ≈ 2-5s。

**解读 (💭)**：链路**没有**任何并行优化——`fetchRepoMeta` 和 `fetchRepoReadme` 可并行但当前串行（DA 的"单用户场景够用"权衡）。`buildSuggestInputForSlug` 读 `readme.md` 后才送 LLM——意味着 README 先落盘，**写盘路径本身就是 LLM 的输入源**。如果想做 streaming LLM + 并行写盘，需要重构为 Promise.all + 显式 join。

### 4.2 并发 / 一致性机制

| 机制                 | 实现                        | 位置                                            | **WHY**                                       | **失败模式**                                                                     |
| -------------------- | --------------------------- | ----------------------------------------------- | --------------------------------------------- | -------------------------------------------------------------------------------- |
| 跨进程文件锁         | `proper-lockfile` + 5s 超时 | `lib/lock.ts`                                   | 外编编辑器（vim）+ Next.js 同写同 MD 不撕文件 | 超时抛 `LockBusyError` → UI 提示；用户被告知而非沉默等待                         |
| 原子写盘             | `tmp + rename`              | `lib/frontmatter.ts:atomicWrite`                | 断电 / 进程被杀不会半写损坏 frontmatter       | rename 在同一 fs 才是原子的；tmp 与 target 跨 fs = 退化（mount 检测缺失 ⚠️）     |
| LLM HTTP 重试        | `maxRetries: 5` 指数退避    | `lib/llm-provider.ts`                           | 429 / 5xx 自动恢复                            | 不会重试 auth 错误（401/403 立即抛）——防止"错配 key 被重试 5 次"                 |
| LLM Fallback         | `FallbackLlmProvider`       | `lib/llm-provider.ts`                           | Anthropic 区域 outage 时换 OpenAI vendor      | 只在**瞬时**错误（5xx/429/transport）触发；auth/parse 错误立即抛——防"掩盖真 bug" |
| GitHub 缓存          | 7d TTL on-disk JSON         | `lib/cache.ts`                                  | 避免 60/h 限速                                | 7d 后 metadata 过期；用户手动 Refresh 强制                                       |
| 文件变更广播         | chokidar + SSE              | `lib/fs-watcher.ts` + `app/api/events/route.ts` | 外编编辑 MD 后 UI 自动 reflect                | 单 Next.js 进程订阅；多副本部署需引入 Redis pub/sub（当前未支持 ⚠️）             |
| Frontmatter 解析容错 | skip + warn 单文件          | `lib/repo-store.ts:listRepos`                   | 一个坏文件不拖死列表                          | 用户看不到坏文件；需手动 `cat` + 修                                              |

### 4.3 进程模型

- **dev (HMR)**：单 Node.js 进程。`lib/llm-provider` 用 `globalThis` 缓存 SDK 客户端 + `module.hot.dispose` 主动失效(IF-01-04 防 HMR 漏 SDK 客户端)。`lib/refresh-scheduler.ts` 进程内 daemon 同样 `globalThis` 缓存 timer handle + `module.hot.dispose` 主动 `clearTimeout`(IF-25-01 防 HMR 漏旧 timer 重复注册);`lib/refresh-log.ts` append 流同理。
- **prod**：单 Node.js 进程（自包含）。**无外部 worker / queue / cron job**——但**内置** `lib/refresh-scheduler.ts` refresh scheduler daemon(进程内 `setTimeout` 动态间隔,启动后从 `$USER_ROOT` 扫首批过期 repo,run 完按"最早过期时间 - now"重排下次 run);无 cluster / Redis 协调(单用户本地应用,多副本 = 多个 daemon 各自跑,接受重复执行代价换取 0 外部依赖;`CURIO_AUTO_REFRESH=off` opt-out 完全关闭)。
- **LLM / GitHub 调用**：同步 HTTP。💭 推测：v2 候选 streaming LLM（已注释于 §3.1 链路）。
- **SSE 通道**：`app/api/events/route.ts` 推 chokidar 事件 → 客户端 `components/fs-event-listener.tsx` 收 → `router.refresh()`;refresh scheduler daemon 写完 info.json / readme.md 触发 chokidar → SSE → 详情页实时反映新数据(共享已有通道,不引新通道)。

---

## 5. Physical View — 部署与资源

### 5.1 部署拓扑

```mermaid
graph TB
  subgraph "User machine (单用户本地)"
    N[Next.js 15<br/>dev / prod<br/>Node.js<br/>:3636 dev / :3000 prod]
    subgraph "SDK Clients (globalThis cached)"
      A1[Anthropic SDK]
      O1[OpenAI SDK]
      OK[Octokit]
    end
    FS[$USER_ROOT = ~/.gh-curio/<br/>repos/ + tags/<br/>.trash/ + .cache/ + .locks/<br/>.llm-stats.json]
    CFG[data/taxonomy.yml<br/>data/config.json<br/>in git]
  end
  N --> A1 & O1 & OK & FS & CFG
  A1 -.HTTPS / HTTPS_PROXY.-> EXT1[Anthropic /<br/>compatible gateway]
  O1 -.HTTPS.-> EXT2[OpenAI /<br/>compatible]
  OK -.HTTPS.-> EXT3[api.github.com]
```

### 5.2 数据存储

- **`data/`**——仓库配置（`taxonomy.yml` + `config.json`），**git 入库**
- **`~/.gh-curio/`**——用户运行时数据（`repos/` + `tags/` + `.trash/` + `.cache/` + `.llm-stats.json`），**不入 git**

### 5.3 环境变量

| 变量                                         | 必需   | 用途                                                 | **WHY**                                                   |
| -------------------------------------------- | ------ | ---------------------------------------------------- | --------------------------------------------------------- |
| `GITHUB_TOKEN`                               | 推荐   | 5000/h 限速 vs 60/h                                  | 批量 addRepo 时缺 token 必触发 60/h 限制                  |
| `ANTHROPIC_API_KEY` / `ANTHROPIC_AUTH_TOKEN` | 二选一 | LLM 调用                                             | 兼容新旧 SDK 变量名 + 自动从 `~/.claude/settings.json` 读 |
| `ANTHROPIC_BASE_URL`                         | 否     | 代理（如 `https://api.minimaxi.com/anthropic`）      | 国内 / 私有部署                                           |
| `OPENAI_API_KEY`                             | 否     | OpenAI vendor 或 fallback                            | 双 vendor 防单点                                          |
| `OPENAI_BASE_URL`                            | 否     | OpenAI 代理                                          | 同上                                                      |
| `CURIO_LLM_MODEL`                            | 否     | 默认 `anthropic:claude-haiku-4-5`（或 `MiniMax-M3`） | `provider:model` 语法支持 codex 子 provider               |
| `CURIO_FALLBACK_MODEL`                       | 否     | 默认 `openai:gpt-4o-mini`                            | `disabled` 可关                                           |
| `CURIO_LLM_LOG`                              | 否     | `silent` 禁 LLM JSON 日志                            | CI / 测试用                                               |
| `CURIO_LLM_ENABLED`                          | 否     | `false` 完全关 LLM                                   | offline / 批量导入                                        |
| `CURIO_AUTO_REFRESH`                         | 否     | `off` 关闭后台 refresh scheduler daemon(默认 ON)    | 单进程内有 / 关闭后等价于纯手动触发                       |
| `CURIO_REFRESH_THRESHOLD_DAYS`               | 否     | 默认 `7`;`fetchedAt` 超过此阈值列入后台刷新目标池   | 低于默认值的 stale 2K readme 自动修复需要靠 readme 截断检测 |
| `CURIO_ADMIN_TOKEN`                          | 推荐   | `/admin` 鉴权                                        | 单密码；生成 `openssl rand -hex 32`                       |
| `CURIO_USER_DIR`                             | 否     | 用户数据根（默认 `~/.gh-curio/`）                    | 测试隔离 + 多实例                                         |
| `HTTPS_PROXY` / `HTTP_PROXY`                 | 否     | undici ProxyAgent                                    | 走公司代理 / 国内                                         |
| `CURIO_LOG_LEVEL`                            | 否     | `trace`/`debug`/`info`/`warn`/`error`                | 全局 pino level                                           |
| `OTEL_EXPORTER_OTLP_ENDPOINT`                | 否     | OTel Collector / Datadog Agent 接入                  | 应用不发 OTLP；agent 通过 trace_id 字段 join 日志         |

### 5.4 水平扩展瓶颈 💭

| 瓶颈                     | 当前状态                      | 限制                                                 |
| ------------------------ | ----------------------------- | ---------------------------------------------------- |
| **文件锁 single-host**   | `proper-lockfile` 基于本机 fs | 多副本部署 = 锁失效 = 写覆盖。**单用户场景不会触发** |
| **SSE 单进程订阅**       | chokidar 在 Next.js 进程内    | 多副本 = 只有挂载同一 fs 的实例能订阅到              |
| **LLM 月配额无中心限速** | 每实例独立调用                | 批量打标时多副本并发可能超额                         |
| **无 CDN / 边缘**        | 纯本地                        | 当前目标场景不需要                                   |

---

## 6. Scenarios — 核心用例

### 6.1 日常浏览（主流程）

```
[User] → 首页（卡片/列表视图，j/k 键导航，M12）
       → sidebar 选 tag 筛选(UC-02-01;点击按 UC-13-03 在 off / include / exclude 间循环,旧 `=` 前缀主动迁移到 `+`)
       → 每个维度标题旁选择 OR / AND(UC-20-01;默认 OR,维度间固定 AND,exclude 不受开关影响)
       → 运算符随筛选 URL + UC-05-04 标签集合保存 / 恢复
       → 点 repo card → 详情页
       → 看 README 渲染 + tag 列表 + 笔记（tag-editor 内联 UC-04-07 / v0.5 落 taxonomy 覆盖）
       → Esc 退出(输入框 Esc UC-12-02 修)
```

### 6.1.1 导出当前 repo list 快照（UC-19-01）

```
[User] → 当前 repo list（已筛选 + 已排序）
       → 点击「导出」
       → 导出面板实时选择列 + md / csv / txt
       → 选择「复制到剪切板」或「下载文件」
       → client-safe formatter 生成快照
       → 末行追加「导出时间: ISO 8601」
```

边界与规则：

- 导出只消费当前列表已经筛选、排序后的结果，不重新查询、不切换到全量 repo。
- 列选择属于本次导出交互，不写入 admin 配置，也不新增服务端存储。
- `txt` 使用固定宽度 column 风格：数字列右对齐，非数字列左对齐；`md` 用 Markdown 对齐标记表达相同语义；`csv` 保留列顺序并转义逗号、引号和换行。
- 剪切板与下载都在客户端完成；浏览器能力不可用时显示可理解的 fallback 错误，不白屏。
- 导出时间在导出动作发生时生成，避免格式化纯函数依赖运行时环境。

### 6.1.2 筛选 URL 编码协议(UC-02-01 升级,2026-07-28 flesh)

**旧 wire format → 新 wire format**:

| 旧(浏览器二次编码后)           | 新(浏览器不编码)         | 含义                     |
| ------------------------------ | ------------------------ | ------------------------ |
| `?tag=%2Bshape%2Flib`          | `?tag=+shape:lib`        | include shape=lib        |
| `?tag=%2Bshape%2Fs-ai%2F02-skill` | `?tag=+shape:s-ai:02-skill` | include shape=s-ai/02-skill (path) |
| `?tag=-task%2Fgeneration`      | `?tag=-task:generation`  | exclude task=generation  |
| `?tag=%2Bmodality%2Ftext%2B+task%2Fgeneration` | `?tag=+modality:text+task:generation` | include modality=text + include task=generation |

**协议规则**:

- **分隔符**:`:` 统一替代 `/` 作 dim / slug / 路径分隔符(RFC 3986 sub-delim,浏览器不编码)
- **mode prefix**:`+` include / `-` exclude / `=` legacy-only(同旧,不被编码)
- **dim 名称**:`shape` / `modality` / `task` / `domain`,全是单词不含 `:`,可安全作前缀
- **slug 内 path**:层级用 `:` 拼(原 `/`);`s-ai:02-skill` 内部 normalize 为 `s-ai/02-skill` 后再去 taxonomy 查
- **read 兼容**:`lib/repo-filter.ts:parseOneTag` 同时识别 `:` 与 `/`;用户手敲 `?tag=+shape/lib` 仍能工作,旧书签不爆
- **write 仅新**:`serializeFilterState` 写出的所有 `?tag=` value 都用 `:` 分隔;老格式 `?tag=%2F...` 不再被产生

**影响范围**:

- `lib/repo-filter.ts:parseOneTag` / `serializeFilterState` 主路径(UC-02-01 + IF-23-01)
- `lib/repo-filter.ts:serializeOperatorParam` 不受影响(`?op=` 内容是 `shape:AND` 之类,不需改)
- `lib/repo-filter.ts:serializeSort` 不受影响(`?sort=` 内容是 `stars-desc` 之类)
- `components/compare-bar.tsx:25` 的 `?slug=` 单独审查(repo slug 不含 `:`,但若未来 taxonomy 演进含 `:` 需要 revisit)
- `?view=` / `?saved=` / `?collection=` 都是 UUID 编码,不涉及
- 旧 URL `?tag=%2Bshape%2Fs-ai%2F02-skill` 仍能正常打开(read 兼容)

**为什么不用 `_`**:`_` 与 taxonomy slug 用的 `-` 视觉上粘连,`:` 是更明显的层级分隔;`_` 在 taxonomy 演进后可能成合法字符,避开未来冲突。

```
[User] → /repos/new
       → 粘贴 URL（owner/name 或 https://github.com/...）
       → form submit
       → addRepoAction:
          1. parseGitHubUrl → {owner, name}
          2. scraper → Octokit fetchRepoMeta + fetchRepoReadme（并行机会 💭）
          3. cache 写入（7d TTL）
          4. suggestTags → LLM provider → JSON 校验
          5. writeRepoInfo + writeRepoReadme + writeRepoNotes
       → 跳详情页
       → 用户手动勾选 LLM 建议 → updateRepoTagsAction
```

#### 6.2.1 批量添加(多 URL 一次性 submit,UC-12)

```
[User] → /repos/new
       → textarea 粘贴多 URL(分隔符: , ; \ 空格 换行 任意混用)
       → form submit
       → addRepoBatchAction:
          1. parseRepoUrls(text)  → [{owner, name}]   (IF-12-01 纯函数,前端/SSR 复用)
          2. for each input:
             - addRepoAction({ llmSync: false })  (顺序执行,串行避免 GitHub 限流 + 文件锁争用)
             - 成功:revalidatePath('/repos/new'),toast 显示 "已添加 N 个"
             - 失败:累加到 errors[],不中断后续
          3. 后台 detached 任务(IF-12-02 fire-and-forget):
             - lib/llm.suggestTags() → lib/repo-store.patchLlmSuggested()    (Promise resolve 后后台跑)
             - 通过 fs-watcher / SSE 推到详情页(复用现有 app/api/events)
          4. return { added: N, failed: [{url, reason}, ...] }
       → 前端:进度列表,逐个显示 added / failed
       → 表单底部:固定高度可滚动的结构化 log 面板
          - 客户端按 IF-12-03 逐 repo 结果追加 `{ time, repo, stage, status, duration, message }`
          - 自动滚到最新项;仅保留当前提交,新提交先清空
          - message 只用友好错误映射后的安全摘要,不展示 token / stack / 原始响应
       → 失败的 repo 允许 retry-only 那一条
```

**关键设计**:
- LLM 调用走 fire-and-forget,不阻塞 addRepoBatchAction 返回(详见 §7.X ADR-DA-17)
- 顺序写避免 GitHub API 限流 + `withFileLock` 争用
- 错误用错误数组收集,不让单条失败中断整个 batch
- 批量进度 log 是**客户端当前提交态**,从 IF-12-03 结构化逐项结果派生并追加,不传输或渲染服务端原始日志;固定高度滚动区自动跟随最新事件,刷新 / 离页 / 新提交即丢弃,不新增 SSE、持久化存储或 ADR

### 6.3 复习老 repo + 重新打标

```
[User] → 详情页
       → 改笔记 / 改 tag / 加 related repos
       → 点"重新建议"按钮（或详情页首次加载有缓存的 llmSuggestedTags）
       → reSuggestTagsAction:
          1. buildSuggestInputForSlug (读 readme.md + info.json)
          2. suggestTags → patchRepo (覆盖 llmSuggestedTags)
          3. revalidatePath('/repos/<slug>')
       → tag-editor 顶部出现 "AI 建议（N）" 横栏（默认折叠）
       → 用户点 `✦ AI 建议` 展开 → 被建议的 tag 在列表里做标记（Sparkles + 虚线 border）
       → rationale 通过 hover tag chip 的 tooltip 显示（≤ 280 字符 + confidence %）
       → 用户点被标记的 tag → 一键加到 `tags` 字段 + 该 chip `suggested` 标记消失
       → 笔记预览区上方 tab 切换 "Markdown / 脑图"
       → 选脑图 → markmap 渲染当前 body 为可缩放节点树（只读）
       → 切换状态写 localStorage（key=`note-preview-mode`，值=`markdown|mindmap`），下次打开详情页沿用
```

**与原设计的取舍**：AI 建议入口放在 tag-editor 内部（横栏）而非详情页独立 section（详见 §7.X ADR），避免用户视线在"已选 tags"与"建议 list"之间来回跳转。

### 6.4 管理工作区导航（admin token）

```
[User] → nav 盾牌（默认色）
       ├─ 未登录点击 → /admin/login
       │              → 输入 CURIO_ADMIN_TOKEN
       │              → 服务端 HMAC 签名 → 写 httpOnly cookie
       │              → 登录成功 → /admin/settings
       └─ 已登录 → 盾牌显示明显激活色
                  → 全局 nav 渲染与仓库 / 标签 / 看板同级的「审计日志 / Settings」tab
                  ├─ Settings → /admin/settings → 按「权限 / 功能开关」分组渲染现有真实配置
                  │                              → toggle uiVisibility → updateUiVisibilityAction
                  ├─ 审计日志 → /admin/audit
                  ├─ 数据刷新 → /admin/refresh(UC-01-04 升级,2026-08-05 flesh):7/30/90d 统计 + refresh-log viewer + Refresh All Stale Now + daemon 状态
                  ├─ 标签 → admin-only 功能按钮组 → tag 体检(Tag Doctor) → /admin/tags/reconcile
                  └─ 再点激活盾牌 → 清 admin cookie → 回仓库页（/）
                                     → 盾牌恢复默认色 + 管理 tab 隐藏
```

**路由约束**:
- `/admin` 只作兼容入口,鉴权通过后重定向 `/admin/settings`;不再维护一份重复的管理首页。
- 「审计日志 / Settings」仅在有效 admin cookie 下进入全局顶级导航;未登录时不渲染,而不是显示 disabled 项。
- tag 体检等领域专属维护入口归所属页面的 admin-only 功能按钮组,不扩张为全局 tab;既有维护路由与 server action 不变。
- 标签页本身是**交互式管理工作台**(而非只读 list):浏览 taxonomy 与调整结构在同一页完成 —— 主区可直接拖拽 tag 改父子、inline 新增 / 编辑 tag,admin 的 tag 体检入口从页面底部上移到首屏显眼处。以上均为呈现层重构,复用既有 `addTag` / `moveTag` / reconcile server action,不新增存储或写接口。
- 盾牌是登录 / 登出的唯一常驻入口,不再单独渲染「登出」按钮;桌面与移动端共享同一状态语义。

### 6.5 软删除 + 恢复

```
[User] → 详情页 → Delete → 二次确认
       → deleteRepoAction: mv repos/<slug> → .trash/<slug>.<ts>/
       → 跳 /trash → 看到所有已删除 repo
       → Restore → mv 回 repos/
       或
       → Permanently delete → rm -rf
```

### 6.6 多 repo 并排对比

```
[User] → 列表页勾选 2-4 个 repo 的"加入对比"
       → sessionStorage 维护 compare-set
       → 点"对比(N)"按钮 → router.push('/compare?a=&b=&c=&d=')
       → /compare (RSC) 调 getRepo(slug) × N
       → 表格化横排:列 = slug,行 = stars / forks / language / topics / pushedAt / personalRating / notes 前 200 字符
       → topics 重叠字段高亮(便于看差异)
       → 不持久化对比集合(刷页即清)
```

### 6.7 Audit log 调查误操作

```
[Admin] → 顶级 nav 点「审计日志」（HMAC cookie 通过）→ /admin/audit
        → 服务端读 $USER_ROOT/.audit-log.jsonl(append-only)
        → 倒序渲染时间线(ts / action / slug / 变动 fields / ip / result)
        → 按 action / slug 过滤
        → 定位误操作 → 用 Restore 流程或手动改回
[后台 hook] → 任意 server action 写路径入口 append 一行
            → withFileLock 保证并发追加不丢行
            → 文件 > 10MB 自动归档 .audit-log.<ts>.jsonl.gz
```

### 6.8 知识库全量备份 / 恢复(UC-06-03 + UC-06-04,2026-07-28 flesh)

**6.8.1 备份 — GET /api/backup(admin only)**

```
[Admin] → /admin 面板「知识库备份」卡片点「下载完整备份」
        → 中间件校验 HMAC cookie(IF-08-05)
        → app/api/backup/route.ts GET
        → lib/backup.ts:streamBackup(userRoot) 启动流
            ├─ 写首 entry MANIFEST.json
            │   { version, generatedAt, userRoot(绝对路径),
            │     entryCount, totalBytes, includesAuditLog:false }
            ├─ 遍历 $USER_ROOT 目录树(repos / tags / .trash / 根级 yml/json)
            ├─ 跳过 .audit-log.jsonl + .locks/*(空锁目录)
            ├─ 每个 entry: 流式 pack tar header(512B 固定头 + 路径 +
            │   mode/mtime/size)+ 紧跟文件内容 + padding 到 512B 边界
            └─ 全部 entry 经 zlib.createGzip() pipe 到 Response body
        → Response headers:
            Content-Type: application/gzip
            Content-Disposition: attachment; filename="gh-curio-backup-YYYY-MM-DD.tar.gz"
            Cache-Control: no-store
        → 浏览器自动下载
```

边界与规则:

- 不引入第三方 tar 库;tar header 手写 512 字节(USTAR 格式),`zlib.createGzip()` 流式压缩;每 entry 写完立即 flush,大 `readme.md`(几十 KB × 数百 repo)不堆积内存。
- `MANIFEST.json` 是元数据,不入 `$USER_ROOT`(备份/恢复时由 lib 主动写入 tar 第一 entry)。
- 备份时 `$USER_ROOT/.locks/` 仅保留空目录快照(锁状态运行时变化,重启后由 proper-lockfile 重建)。
- 1000+ repo 库实测 Node 堆 < 200MB(`memoryUsage()` 峰值采自 gzip 内部 buffer,与 entry 数线性相关)。
- admin middleware(IF-08-05)复用,未登录返 401/302 到 login。

**6.8.2 恢复 — POST /api/backup(admin only + 二次确认)**

```
[Admin] → /admin 面板「知识库恢复」卡片:
        → 选本地 .tar.gz → 上传 (multipart/form-data)
        → server 第一阶段: 解压到 $USER_ROOT/.restore-staging/<uuid>/
            ├─ 边读边解压 tar entry
            ├─ 每个 entry 校验 path.normalize(p) 必须以 ${userRootRelative}/ 开头
            ├─ 任何 .. / 绝对路径 / symlink 跳出 → 整次 abort + 删 staging
            │   + 抛 ZipSlipError(无原子副作用)
            ├─ 拒绝 .audit-log.jsonl entry(必须 opt-in 后重传)
            └─ 解压完毕读 MANIFEST.json 校验必填字段
        → server 返回 stagingId + MANIFEST 内容(去掉敏感 userRoot 绝对路径)
        → UI 显示「源 host / 生成时间 / entry 数」+ 大输入框「键入 RESTORE 确认」
        → Admin 键入"RESTORE" + 点确认 → 调 server action restoreFromStaging()
            ├─ atomic mv $USER_ROOT → $USER_ROOT/.restore-staging/.pre-restore-<ts>/
            │   (兜底快照,30 天后随 .trash 周期清理)
            ├─ atomic mv $USER_ROOT/.restore-staging/<uuid>/ → $USER_ROOT
            ├─ 失败回滚: 反向 mv 把 .pre-restore-<ts>/ 移回 $USER_ROOT
            └─ 成功后 fs-watcher 触发 SSE 全量推送
        → UI 跳回 /admin 首屏,显示恢复成功 + 新 entryCount
```

边界与规则:

- **destructive 操作必须有二次确认**——键入 `RESTORE`(大小写敏感)才能解锁执行。普通按钮点击只回显 MANIFEST + 提示,不写盘。
- zip-slip 防御在解压入口逐 entry 校验,**任何一项失败整次 abort,不进入半恢复态**。
- pre-restore 兜底快照(`$USER_ROOT/.restore-staging/.pre-restore-<ts>/`)与 `.trash/` 共用 30 天清理周期(IF-08-05)。
- admin middleware(IF-08-05)复用,未登录返 401/302 到 login;multipart 文件大小上限(默认 200MB)与 Next.js `bodyParser.sizeLimit` 一致。
- **与 `/api/export` 关系**:`/api/export`(UC-06-01)是 metadata + 列快照,给 spreadsheet / 版本化用;`/api/backup`(本节)是文件系统真相源,给单点故障兜底用。两者并存不互替。

### 6.9 RSS 订阅输出(UC-21-01,2026-08-15 flesh)

**6.9.1 数据流 — `GET /feed.xml`(公开 Route Handler)**

```
[RSS reader] → GET /feed.xml
              → app/feed.xml/route.ts GET handler (runtime=nodejs)
                  ├─ 读 rss 配置:lib/load-effective-config.ts 合并链
                  │   USER_ROOT/config.json → ROOT/data/config.json → DEFAULT
                  │   拿 rss.enabled (缺省 true) + rss.actions (缺省 ['addRepo'])
                  ├─ 若 rss.enabled === false → 404 Response
                  ├─ 拿 cache: $USER_ROOT/.cache/feed.xml
                  │   ├─ 若存在 + 未过期 → 直接返回 (Response, Cache-Control: public, max-age=60)
                  │   └─ 否则 → lib/rss.ts:generateFeedXml(actions)
                  │       ├─ lib/audit-log.ts:readAudit({ limit: 100 }) 取最近 100 条
                  │       ├─ 按 actions 字段过滤
                  │       ├─ 遍历转 <item> (title/pubDate/link/guid 最小化)
                  │       ├─ escapeXml 全部字段(防 XML 注入)
                  │       ├─ 写 $USER_ROOT/.cache/feed.xml (atomic write)
                  │       └─ 返回 RSS 2.0 字符串
                  └─ Response(xml, { headers: { 'Content-Type': 'application/rss+xml; charset=utf-8', 'Cache-Control': 'public, max-age=60' } })
[浏览器]   → 看到 Content-Type 正确 + body 是合法 RSS 2.0 XML
```

**6.9.2 配置流 — 用户覆盖 actions**

```
[用户编辑] $USER_ROOT/config.json
        {
          "rss": {
            "enabled": true,
            "actions": ["addRepo", "updateRepoTags", "addTag"]
          }
        }
[lib/load-effective-config.ts] → mergeWithDefaults(ROOT/config.json + USER_ROOT/config.json)
                                → 合并链: USER_ROOT 覆盖 ROOT → 兜底 DEFAULT
                                → 校验 rss.actions 全部 ∈ AuditAction 枚举
                                → 非法值启动 warn + 落默认 ['addRepo']
[下一次 /feed.xml 请求] 立即生效(无需重启 dev)
```

**6.9.3 缓存失效 — fs-watcher 触发**

```
[server action 写路径] → recordAudit(...) → appendAudit(...) → fs.appendFile(.audit-log.jsonl, ...)
[chokidar]           → lib/fs-watcher.ts 已 watch .audit-log.jsonl
                      → debounce 100ms → fs.rm($USER_ROOT/.cache/feed.xml, { force: true })
[下次 RSS reader 拉 /feed.xml] → cache miss → 重新 generateFeedXml(actions)
                              → 新事件出现在 feed (≤ 1s 反映)
```

**6.9.4 Header RSS icon**

```
[app/layout.tsx]   → <head> 加 <link rel="alternate" type="application/rss+xml"
                                   href="/feed.xml"
                                   title="gh-curio activity">
                  → <header> 右上角 (rss.enabled === true ? render RSSIcon : null)
                       <a href="/feed.xml" target="_blank"
                          rel="alternate" type="application/rss+xml"
                          aria-label="RSS feed">
                         <RSSIcon />  (inline SVG 16x16)
                       </a>
[所有页面] (首页 / 详情 / 比较 / 管理) header 一致出现
```

**边界与规则:**

- **item 字段最小**——只暴露 title + pubDate + link + guid,**严禁** notes / readme / description 等用户私有字段进 feed。
- **0 鉴权**——`/feed.xml` 假设部署在内网 / VPN 后(符合 N-3 单用户本地),无远程攻击面;若公网部署需用户自行加 reverse proxy 鉴权。
- **actions 配置强制 Zod 校验**——`rss.actions` 数组每项必须是 `AuditAction` 枚举(`addRepo` / `updateRepoTags` / `deleteRepo` / ...),非法值启动 warn + 落默认。
- **actions 缺省最小集**——仅 `addRepo`,避免 `updateRepoNotes` 等敏感 metadata 改动默认曝光。
- **cache 失效即时**——chokidar 监听 `.audit-log.jsonl` 变化即清 cache,RSS reader ≤ 1s 看到新事件。
- **空 audit log 合法**——`.audit-log.jsonl` 缺失或 0 条时返回空 `<channel>`(RSS 2.0 spec 允许),不 500。
- **baseUrl derive**——从 `process.env.NEXT_PUBLIC_BASE_URL` 或 request URL `Origin` header derive,缺省 `http://localhost:3636`。
- **AuditAction re-import**——`lib/rss.ts` 从 `lib/audit-log.ts` re-import `AuditAction` 类型,RSS 输出 action 与审计日志字面一致,后续加新 action 自动同步。

### 6.10 浏览器 favicon(UC-22-01,2026-08-15 flesh)

**6.10.1 favicon.ico 数据流 — `GET /icon`**

```
[浏览器 tab 加载] → GET /icon
                    → Next.js 自动识别 app/icon.tsx
                    → runtime='edge' ImageResponse(<div>g</div>, { width: 32, height: 32 })
                    → 返回 image/png 32x32
[<head>]        → Next.js 自动注入 <link rel="icon" type="image/png"
                                          sizes="32x32" href="/icon?xxx">
[浏览器 tab]    → 显示 蓝底白字 "g" favicon
```

**6.10.2 apple-touch-icon 数据流 — `GET /apple-icon`**

```
[PWA "添加到主屏幕"] → 浏览器取 <link rel="apple-touch-icon" sizes="180x180"
                                href="/apple-icon?xxx">
                  → Next.js 自动识别 app/apple-icon.tsx
                  → runtime='edge' ImageResponse(<div>g</div>, { width: 180, height: 180 })
                  → 返回 image/png 180x180
[iOS / Android home screen] → 显示 180x180 蓝底白字 "g" 图标
```

**6.10.3 brand 色源**

```
lib/theme-presets.ts → PRESET_PALETTES = { default: { accent: '#3b82f6', ... }, 'ocean-blue': {...}, ... }
app/icon.tsx / app/apple-icon.tsx → 硬编码 background: '#3b82f6' (default preset)
                              ↓
                              后续可读 cookies() 取 preset 切换色 (UC-22-01 优化升级预留)
```

**边界与规则:**

- **0 静态资源文件**——不提交 `public/favicon.ico` / `public/icon.png` / `app/favicon.ico`,全部由 `app/icon.tsx` / `app/apple-icon.tsx` 动态生成。
- **brand 色硬编码**——首期 v1 用 `#3b82f6`(default preset),后续 theme-preset 联动是优化升级项(IF-27-01 优化升级)。
- **0 新依赖**——`next/og` 是 Next.js 自带模块,`ImageResponse` API 已被 Next.js metadata icon 标准化。
- **runtime=edge**——无 filesystem / 无 IO,edge runtime ImageResponse 比 nodejs 快;项目无其他 edge 冲突。
- **字体系统 fallback**——用 `system-ui, sans-serif` + bold,避免引入 `next/font/google` 网络字体下载;首期 v1 字体不一定要 Geist Mono。
- **Next.js 自动 `<link>` 注入**——不需要在 `app/layout.tsx` 手动 `<link rel="icon">`,文件名约定 (`icon.tsx` / `apple-icon.tsx`) 已足够;layout 不改。
- **尺寸契约**——`app/icon.tsx` 必须是 32x32(favicon.ico 通用尺寸),`app/apple-icon.tsx` 必须是 180x180(iOS apple-touch-icon 规范);其他尺寸如 16x16 / 192x192 留给优化升级。

---

## 7. Decision View — 架构决策

### 7.1 ADR 摘要表

| #     | 决策点                          | 选了什么                                                                                                 | 核心取舍                                               | 状态              |
| ----- | ------------------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ | ----------------- |
| DA-1  | 数据存储                        | **Markdown + frontmatter**（不上 DB）                                                                    | git diff / 手编友好 vs 查询性能                        | ✅ v0 即定        |
| DA-2  | `$USER_ROOT` vs `$ROOT` 分离    | 用户数据独立根 + gitignore                                                                               | 部署清晰 vs 多一处路径配置                             | ✅ v0 即定        |
| DA-3  | 写操作文件锁                    | `proper-lockfile` + 5s 超时（不重试）                                                                    | 跨进程互斥 vs 用户感知等待                             | ✅                |
| DA-4  | 写盘                            | `atomicWrite`（tmp + rename）                                                                            | 防半写 vs tmp 跨 fs 退化 ⚠️                            | ✅                |
| DA-5  | Frontmatter 解析失败            | skip + warn（不抛）                                                                                      | 单坏文件不拖死列表 vs 坏文件静默                       | ✅                |
| DA-6  | `refreshMeta` 字段白名单        | 仅 GitHub-sourced 覆盖                                                                                   | 用户编辑永不丢 vs 加字段要改 4 处                      | ✅                |
| DA-7  | LLM 输出 schema 约束            | JSON Schema enum + Zod 二次校验                                                                          | 防标签幻觉 vs prompt 维护成本                          | ✅                |
| DA-8  | LLM 双 vendor 抽象              | Anthropic + OpenAI + Fallback                                                                            | 单点抗性 vs 双 SDK 维护                                | ✅                |
| DA-9  | 笔记不分两张表                  | 直接复用 MD body                                                                                         | git diff 友好 vs 无结构化笔记能力                      | ✅                |
| DA-10 | 客户端搜索                      | MiniSearch（非服务端索引）                                                                               | v1 < 5k repos 够用 vs 10k+ 性能悬崖 ⚠️                 | ✅                |
| DA-11 | 文件监听                        | chokidar + SSE（非 WebSocket）                                                                           | 单向广播够用 vs 双向通信缺                             | ✅                |
| DA-12 | 无多用户 / 无云端 / 无协作      | 单用户本地                                                                                               | 简单 vs 协作场景不支持                                 | ✅ v1 不做        |
| DA-13 | AI 建议入口位置(UC-04-07)       | tag-editor 内部横栏(vs 独立 section)                                                                   | 视线零跳转 vs 组件改造 + 术语统一                      | ✅ v0.5 已实施     |
| DA-14 | Locale 配置(IF-10-06 / IF-10-07)              | `$USER_ROOT/config.json` per-user + server-side read + client-side React Context;默认 zh 兜底           | 跨会话稳定 vs 启动需读一次文件                         | ✅ v0.3 已实施     |
| DA-15 | Audit log 存储格式（v0.4+）     | JSONL append-only 到 `$USER_ROOT/.audit-log.jsonl`，> 10MB 自动 gzip 归档；不存字段值，只存变动 key 列表 | 简单可读 + git 友好 vs 查询需自实现                    | 🟡 Backlog 待实施 |
| DA-16 | Tag 维度依赖规则表达形式(UC-10) | `taxonomy.yml` 内独立 `dependencies` 段(vs 独立 rules.json / hard-code)                                  | 单源 truth + 复用同一加载器 vs 增加 yaml schema 复杂度 | 🟡 v0.4 待实施    |
| DA-17 | LLM 打标异步化(UC-12)    | Fire-and-forget 后台 + Promise resolve 后跑 + 通过 fs-watcher / SSE 推送(不阻塞 addRepo/ addRepoBatch) | 多 repo 顺序添加无 AI 阻塞 vs 失去同步错误反馈 / 需要失败容错 | 🟡 Backlog 待实施 |
| DA-18 | 用户 taxonomy 覆盖(UC-04-07) | `$USER_ROOT/taxonomy.yml` 全量补充 + `disabledDeps` 列表(vs 三段式 override/add/remove;vs .env JSON 点状) | 单一文件 + 文件 diff 友好 + 升级不丢 vs 无差异化覆盖能力 | 🟡 v0.5 待实施 |
| DA-19 | AI top-1 自动入库(UC-04-08) | admin 模式 + 纯函数 `applyLlmTop1()` + 人优先(vs re-suggest 也自动 / vs N>1 阈值过滤) | 复用现成 actions + 单点开关 vs 失去人工纠错窗口 | 🟡 v0.5 待实施 |
| DA-20 | Taxonomy 4-dim 重构(UC-15) | 4 维结构调整(加 cli / 精简 modality / task 10+12 父子一致 / domain 2 级层次 + 改名) + 复合 slug `text/code` 独立 enum + 断骨重生(无迁移脚本) | 一次性结构清晰 + LLM 打标边界更明确 + 2 级层次贴近 GitHub Topics vs 跨 ~15 文件 rename + 旧 `domain-app` 数据需用户手动重打 | 🟡 Backlog 待实施 |
| DA-21 | Path-style slug 单源父子关系(IF-15-01 扩展) | slug 自带 parent(eg `ocr/scene-text` 替代 `parent: ocr, slug: scene-text`),`parent` 字段降级为可选 schema 字段;父子关系从 slug 第一段 derive | 数据单源 / 避免命名重复(`code-generation` 缩短为 `generation/code`) / 加载器/store O(1) 取 parent vs 现 O(n) 扫表 vs 加载器需额外一致性校验 | ✅ v0.6 已实施 |
| DA-22 | Repo info + readme 刷新调度(UC-01-04 升级,2026-08-05 flesh 重写) | 手动刷新(info+readme 完整重写)+ **内置 daemon**(`lib/refresh-scheduler.ts` 进程内 `setTimeout` 动态间隔,默认 ON,`CURIO_AUTO_REFRESH=off` opt-out)+ **`CURIO_REFRESH_THRESHOLD_DAYS` 阈值默认 7d** + readme 截断检测(`<!-- truncated -->` 结尾 OR size < 5KB,**保持 IF-16-01 既有规则 2 短路重拉**)+ **per-run limit 5**(原 10 更保守)+ **抓取记录写 `$USER_ROOT/refresh-log.jsonl` rotate 90d + admin UI viewer**(stderr 结构化日志同时输出)+ 详情页 UI 提示 + 单进程内 daemon 无 cluster 协调;**删除**外部 cron route `/api/cron/refresh-stale-repos` + `CRON_SECRET` env | 解决 IF-16-01 关联的 stale 2K readme bug + 自动化避免逐个手动刷新 vs 外部 cron 依赖(本 flesh 消除)+ 抓取记录可查 vs 仅 stderr + GH API 配额风险(per-run limit 5 更保守兜底)+ 用户原文「后台自动执行」「日志中可以查询到」一次命中 | 🟢 已决(本 flesh) |
| DA-23 | 派系 A 整页单滚动 layout(IF-01-07 / UC-01-02 + UC-02-01) | 根级 `display: flex; min-height: 100dvh` + 主区 `flex: 1; min-height: 0; overflow-y-auto` + 侧边栏 `position: sticky; top: 0; height: 100dvh`(默认折叠,展开超 100dvh 才滚)| 整页 1 个浏览器原生滚动条 vs 当前 `max-h-* + overflow-y-auto` 双滚 | 跟 Linear / Vercel Dashboard 模式一致;**避免 `max-h-*` in flex item**(默认 min-height: auto 撑破 flex) | 🟡 v0.8 待实施 |
| DA-24 | 视图存储双源 admin server / user localStorage(UC-05-04,2026-07-18 flesh;2026-07-25 收敛到筛标签区下拉) | admin 视图保留 server-stored(`lib/view-store.ts`)+ user 视图 localStorage(`lib/local-views.ts`);UI 收敛到筛标签区 `<TagCollectionsDropdown>` 下拉(取代顶部 `TagsPanel` 平铺);紫色 brand 高亮 admin;**不折叠**;CRUD 双源各自独立;UC-17-01 仓库集合同期从界面隐退 | admin override 全开(共享视图) vs 完全私域(每浏览器独享)+ UI 默认全部平铺而非折叠区 | 单用户多账号 + 单浏览器多用户两种使用模式并存;UI 简洁优先于可折叠分组;UC-17-01 一并隐退以避免「两个集合概念」认知负担 | 🟢 已决(本 flesh) |
| DA-25 | 用户级 config override(UC-15-01,2026-07-20 flesh) | `data/config.json` 作 shipped default + `$USER_ROOT/config.json` 作 override;admin 写切到 USER_ROOT;读链 USER_ROOT → ROOT → DEFAULT | 用户修改不被 `git pull` 打翻 vs `data/config.json` 单源(升级丢用户改动);复用 IF-10-07 现成 USER_ROOT 模式 vs 重写一套 | 已存在 `lib/user-config.ts` + `lib/path.ts:userConfigAbsolutePath()` 同款模式,本 ADR 等同于「AppConfig 走 UserConfig 同款 USER_ROOT 覆盖」 | 🟢 已决(本 flesh) |

| DA-30 | 列表导出格式与边界(UC-19-01,2026-07-23 flesh) | 客户端复用当前筛选 / 排序结果;导出时临时选择列与 md / csv / txt;txt column 数字右对齐、文本左对齐;md 表达对齐;csv 正确转义;复制 / 下载均客户端完成并末行附 ISO 时间 | 不新增 server action / 存储,保持导出即时且不污染 admin 配置 vs 持久化模板更省重复选择但增加配置复杂度与双源问题 | 纯格式化函数易测试;浏览器 API 失败可 fallback;导出只表达当前视图快照 | 🟢 已决(本 flesh) |
| DA-31 | 维度内 OR / AND 组合筛选(UC-20-01,2026-07-25 flesh) | 每个 taxonomy 维度作为一个条件组,include 运算符可选 OR / AND 且默认 OR;维度之间固定 AND;per-dimension operator map 进入 `FilterState`、筛选 URL 与 UC-05-04 标签集合;exclude 仍按任一命中即排除 | 复用现有维度模型 + 有限 operator map,保持旧 URL 向后兼容 vs 通用 boolean AST / DSL 可表达任意括号但 UI、序列化与编辑复杂度过高 | URL 仅需表达非默认状态,具体 query 编码沿现有 tag 参数惯例实现;明确不支持同维度多组或任意括号 | 🟢 已决(本 flesh) |
| DA-32 | 全量备份与恢复边界(UC-06-03 / UC-06-04,2026-07-28 flesh) | `GET /api/backup`(admin only)流式 tar.gz `$USER_ROOT` 全量目录;`POST /api/backup`(admin only)接收 multipart/form-data + "RESTORE" 二次确认 → 解压到 `$USER_ROOT/.restore-staging/<uuid>/` → zip-slip 校验 → pre-restore 兜底快照 mv → atomic move 覆盖。**与 `/api/export` 关系**:`/api/export` 是 metadata + 列快照(CSV/JSON,给 spreadsheet / 版本化用,UC-06-01);`/api/backup` 是文件系统真相源(.tar.gz,给单点故障兜底用,UC-06-03)。**排除**:`.audit-log.jsonl` 默认不带(opt-in);`.locks/` 仅空目录快照(锁状态丢弃,重启后重建)。**安全**:admin middleware(IF-08-05)复用,zip-slip 防御(`path.normalize` 必须以 `${userRootRelative}/` 开头,否则 abort + 删 staging + 抛 `ZipSlipError`),破坏性二次确认 | 复用 `proper-lockfile` + `atomicWrite` + admin middleware(零新依赖,纯 Node `zlib.createGzip` 流式)vs 引入第三方 tar 库 + 多层 packaging 抽象 | tar header 手写 512 字节固定头,避免依赖膨胀;`.audit-log` 默认排除避免隐私敏感 + 体积过大(单库可 GB 级);pre-restore 兜底与 `.trash` 共用清理逻辑(IF-08-05 30 天周期) | 🟢 已决(本 flesh) |
| DA-33 | 筛选 URL 编码协议(UC-02-01 升级,2026-07-28 flesh) | `?tag=` 等含 `encodeURIComponent` 的 URL 参数统一用 `:` 作 dim / slug / path 分隔符(RFC 3986 unreserved,浏览器不编码);旧 wire format `+shape/s-ai/02-skill`(`/` 被编码为 `%2F`)→ 新 wire format `+shape:s-ai:02-skill`。**read 兼容**:`lib/repo-filter.ts:parseOneTag` 同时识别 `/` 与 `:`,内部统一 normalize 为 `/`(与 taxonomy 存储路径一致);**write 仅新**:`serializeFilterState` 只产 `:`。**安全**:`:` 在 RFC 3986 query 里是 sub-delim,不被浏览器编码;taxonomy slug 全用 `-` 不含 `:`,无冲突 | 选 `:` 而非 `_`(用户提的备选):`_` 会让 dim 与 slug path 视觉粘连,`:` 是更明显的"层级分隔";`_` 在 taxonomy 演进后可能成合法字符(避开未来风险);`#` `=` `&` 都会跟 query 语法冲突;base64 太丑 | read 兼容零迁移成本;write 仅新格式让分享 / 书签逐步自然替换;`+` / `-` / `=` mode prefix 保留(也不被编码,语义清晰) | 🟢 已决(本 flesh) |
| DA-33b | 筛选 URL wire format v2(UC-02-01 + IF-23-01 升级,2026-08-05 flesh) | include 改用缺省无前缀(RFC 3986 unreserved,`URLSearchParams.toString()` 不编码);exclude 改用 `~` 前缀(RFC 3986 unreserved,同样不编码);旧 `+` / `-` / `=` mode prefix 在 parse 端仍识别,迁移旧 URL 不爆。**v2 wire format**:include = `dim:slug`(例 `?tag=domain:d-ai/02-skill`);exclude = `~dim:slug`(例 `?tag=~task:11-llm`);完全无任何 `%xx` 转义 | 选 `~` 而非 `!`:`!` 是 sub-delim 一些环境会编码(`URLSearchParams` 不会,但部分后端会),`~` 严格 unreserved;`!` 在 shell 中有历史含义(历史扩展),`~` 仅作"非"用,语义直接;`x` / `e` 短字母易与未来 dim 缩写冲突 | 上一版 DA-33 误判"`+` 也不被编码"——`+` 在 query string 语义是空格,`URLSearchParams.toString()` 必编码为 `%2B`,这是 RFC 3986 行为;`~` 是真正 unreserved | 🟢 已决(本 flesh) |
| DA-34 | industry 维度锚定与 5-dim 扩展(UC-14-06,2026-07-28 flesh) | 4 维扩 5 维,新增 `industry` 维度表达"repo 服务 / 隶属的业务行业"(fintech / healthtech / edtech / govtech / gamedev / ecommerce ...)。**与 domain 边界**:`domain` = "软件应用领域"(devtools / cloud / ML / web),`industry` = "为哪个行业服务"(fintech / healthtech);同一 repo 可同时 `domain=fintech` + `industry=finance`(语义正交不冗余)。**初始空 list**:`data/taxonomy.yml` 的 industry 段只写 description 占位 + 空 tags list,沿用 UC-04-07 用户 taxonomy 覆盖机制扩充;不开初始枚举避免锁死未来演进。**位置**:维度排序 shape / modality / task / domain / industry(放最后,业务上下文作为最外层封装)。**数据迁移**:现有 repo 全部 `industry=[]` 不回填,用户手动后填或 LLM 批量补(IF-15-01 扩展支持) | 选"独立维度"而非"塞进 domain 子级":双层 `domain/finance/fintech` 强迫两层语义挤一个 dim,选择 + LLM 打标都困难;空 list 起步而非初始枚举避免 lock-in,与 UC-04-07 用户覆盖机制自然对齐 | 5 维 union type 改 + taxonomy.yml 加 dim + Zod schema 加 optional field(默认 `[]`);LLM prompt 加 industry 维度;tag-editor / filter-bar / chip / tree / export 全部 5 维化;0 新 IF,IF-15-01(4-dim 重构后端)扩展到 5-dim | 🟢 已决(本 flesh) |
| DA-35 | RSS feed 来源与公开边界(UC-21-01,2026-08-15 flesh) | 数据源复用 `lib/audit-log.ts:readAudit({ limit: 100 })`(append-only JSONL)+ `data/config.json` 加 `rss: { enabled: true, actions: ['addRepo'] }` 字段(沿用 IF-18-01 `$USER_ROOT/config.json` 覆盖路径);`/feed.xml` 公开 Route Handler 无鉴权(假设部署在内网 / VPN 后,符合 N-3 单用户本地),`Content-Type: application/rss+xml; charset=utf-8`;item 字段最小化:`<title>[<action>] <slug></title>` + `<pubDate>ISO 8601</pubDate>` + `<link>/repos/<slug></link>` + `<guid>/repos/<slug></guid>`,**不暴露** notes / readme / description 等用户私有字段;header 全局右上角恒定 RSS icon link(`<a href="/feed.xml" target="_blank" rel="alternate" type="application/rss+xml">`)+ `<head>` 含 `<link rel="alternate" type="application/rss+xml" href="/feed.xml" title="gh-curio activity">` 给 reader 自动发现;`rss.enabled: false` 时 `/feed.xml` 返 404 + icon 隐藏;磁盘缓存 `$USER_ROOT/.cache/feed.xml`(60s `Cache-Control` 同时给浏览器)+ chokidar 监听 `.audit-log.jsonl` 变化即 `fs.rm(cacheFile)` 失效(沿用 IF-25-02 同款 append 风格 + DA-11 fs-watcher 通道);`AuditAction` 类型从 `lib/audit-log.ts` re-import,RSS 输出 action 与审计日志 action 字面一致 | 复用 audit-log 而非新建独立 RSS-log vs 新建独立文件双写(代码复用最大,无第二份存储);公开无鉴权 vs admin token URL 参数(单用户本地应用部署在内网后无远程攻击面,token 模式让 RSS reader 永久带 token 不优雅);item 最小化 vs 暴露 description / tags / stars(默认配置下 user 不希望 tag 编辑历史等敏感 metadata 通过 feed 泄漏,标题 + 时间 + 链接足够标识事件);磁盘缓存 vs 内存缓存(进程重启不丢 cache,RSS reader 拉取走 cache 后无 IO);fs-watcher 失效 vs TTL 失效(写 audit 即时可见,RSS reader 拉到的是「当下最新」而非「60s 前」)| `lib/rss.ts` 三个纯函数 (`escapeXml` / `auditRecordToItem` / `generateFeedXml`) 易测试,无 React / 无 Node IO;XML 转义兜底 `<` / `>` / `&` / 引号 + emoji;header RSS icon 用 inline SVG 无新依赖;`AuditAction` 枚举驱动 `rss.actions` Zod 校验防拼写错;baseUrl 从 `process.env.NEXT_PUBLIC_BASE_URL` 或 request URL derive,缺省 `http://localhost:3636`;与 N-3 单用户本地 + DA-11 chokidar + IF-18-01 配置覆盖 + IF-09-05 audit log 全部正交,0 新 IF 入口(只加 IF-26-01 一个) | 🟢 已决(本 flesh) |
| DA-36 | favicon 动态生成(UC-22-01,2026-08-15 flesh) | Next.js 15 原生 `app/icon.tsx`(32x32 favicon,`runtime='edge'`)+ `app/apple-icon.tsx`(180x180 apple-touch-icon)两个 RSC 文件,各自 `export default async () => ImageResponse(...)`(`next/og` 模块,Next.js 自带,0 新依赖);背景填充 `--accent` brand 色(默认 `#3b82f6` blue-500,即 `lib/theme-presets.ts` `PRESET_PALETTES.default.accent`)+ 居中白色 "g" 字(系统字体 weight 700,32x32 用 24px / 180x180 用 130px)+ 圆角 6 / 22px;Next.js 自动识别 `icon.tsx` / `apple-icon.tsx` 文件名 → 自动给 `<head>` 注入 `<link rel="icon" type="image/png" sizes="32x32" href="/icon">` + `<link rel="apple-touch-icon" sizes="180x180" href="/apple-icon">`,layout 不改;**0 静态资源文件**(不提交 `public/favicon.ico` / `public/icon.png` / `app/favicon.ico`) | Next.js 动态 `app/icon.tsx` vs 静态 `public/favicon.ico`(动态生成与 Next.js 路由同源,改设计只改 JSX 不重 build 静态资产;静态 ICO 需要 PS/Figma 出图 + 多尺寸托管);`next/og` ImageResponse vs `@vercel/og` / `sharp` / `canvas`(0 新依赖,Next.js 自带 ImageResponse 直接出 PNG);`runtime='edge'` vs `nodejs`(无 filesystem 依赖,edge 更快;无 LLM / no IO);brand 色硬编码 `#3b82f6` vs theme-preset 联动(`cookies()` 读 preset 让 favicon 跟主题,首期 v1 用 hardcode 简单)| 浏览器 tab / 收藏夹 / PWA 添加到桌面立即看到品牌 favicon,无需 Figma 出图;0 静态资源文件,build 体积不增;`next/og` 已被项目其他路由 / OG image 使用,模式成熟;`runtime='edge'` 与项目无冲突;与 UC-07-05 theme-preset 正交,后续可读 cookie 升级 | 🟢 已决(本 flesh) |
| DA-37 | 纯前端 SPA 部署模型(UC-23-01..08,2026-08-15 flesh) | 静态 SPA 部署到 GitHub Pages(`<user>.github.io/gh-curio`)+ 1 个 Cloudflare Worker(仅 OAuth code 换 token + 可选 LLM proxy)。SPA = Next.js 15 `output: 'export'` 模式(`next.config.mjs` 加 `output: 'export'`,删除 `server/actions/*` 与 `app/api/*` mutate 路由,SSE route 删除,`middleware.ts` 删除)。Client routing 用 `next/navigation` 的 `notFound` + `useRouter`。| 静态 SPA + serverless 函数 vs 完整 Docker 部署(v0.x)| 部署成本 = $0(GitHub Pages 公开 repo 免费 + Cloudflare Worker 免费额度 100k req/天);无需运维 Node 进程;DBA / 反代 / TLS 证书全免;备份 = 用户自己 git push;多设备同步天然解决;RSS feed.xml 可静态托管 | 🟢 已决(本 flesh) |
| DA-38 | GitHub App OAuth over PAT(UC-23-01,2026-08-15 flesh) | 用户认证用 GitHub App + OAuth,不用 Personal Access Token(PAT)| GitHub App OAuth vs PAT | UX:用户点按钮跳转授权,无需复制 token 粘贴;生命周期:GitHub App 自动 refresh token,PAT 过期用户感知不到;权限最小化:GitHub App 只申请 `contents:write` + `metadata:read`,PAT 默认是 `repo` 全权限过度授权;install 一次多 repo,PAT 一 repo 一 token 烦;`anthropic-dangerous-direct-browser-access` 风格的安全披露可在 GitHub App 设置页托管,无需 README 警告 | 🟢 已决(本 flesh) |
| DA-39 | 浏览器 Octokit for Contents API(零数据路径代理)(IF-28-02 / IF-28-03,2026-08-15 flesh) | 数据读写全部走 `@octokit/rest` browser bundle(`@octokit/rest` 21.x 支持 browser export),从浏览器直接打 `api.github.com` Contents API。OAuth 代理函数**只**做 code exchange + LLM proxy,**不**做 Contents API proxy。| 浏览器直连 Contents API vs 全代理 | Contents API 在浏览器直接调无 CORS 限制(GitHub API 默认允许所有 Origin);零额外网络跳 = 延迟最低;代理函数职责单一 = 部署最简;`@octokit/rest` browser bundle 仅 ~50KB gzip,体积可接受 | 🟢 已决(本 flesh) |
| DA-40 | 乐观并发:Contents API 409-retry 替代 proper-lockfile(IF-28-02 / IF-28-03,2026-08-15 flesh) | 并发写冲突检测走 Contents API 的 `expected_sha` 机制 + 自动 retry 最多 3 次(指数退避 100ms/300ms/900ms),彻底删除 `lib/lock.ts` / `proper-lockfile` 依赖。| 乐观并发(409-retry) vs 悲观锁(proper-lockfile) | 浏览器端无 fs = `proper-lockfile` 物理不可用;Contents API 的 `expected_sha` 缺失 → server 返 409 + current SHA 是天然 compare-and-swap;多 tab / 多浏览器并发在 git-as-DB 模型下天然需要 optimistic locking,而不是 pessimistic lock;retry 策略简单清晰(3 次指数退避),无死锁风险 | 🟢 已决(本 flesh) |
| DA-41 | BroadcastChannel 取代 SSE(UC-23-06 / IF-28-05,2026-08-15 flesh) | 跨 tab / 跨视图数据同步用 `BroadcastChannel('gh-curio')` + `localStorage` `storage` 事件 fallback,删除 `app/api/events/route.ts`(SSE)+ `lib/fs-watcher.ts`(chokidar 在静态部署中无意义,因为没有进程内 fs 可监听)| BroadcastChannel vs SSE vs WebSocket | SPA 无 Node 进程 = 无 chokidar;BroadcastChannel API W3C 标准,Chrome/Firefox/Safari/Edge 全支持;同源 tab 间零延迟消息;payload 可控(只传 slug + sha,正文由接收端 re-fetch) | 🟢 已决(本 flesh) |
| DA-42 | Anthropic `anthropic-dangerous-direct-browser-access` 直连(UC-23-05 / IF-28-04,2026-08-15 flesh) | Anthropic provider 调用自动加 `anthropic-dangerous-direct-browser-access: true` request header,从浏览器直接打 `https://api.anthropic.com/v1/messages`,**不**经 LLM proxy。| Anthropic 浏览器直连 vs 全部经 proxy | Anthropic 2024 官方支持浏览器直连(`anthropic-dangerous-direct-browser-access` 是官方 CORS 解决方案);用户责任自担 key 暴露风险。OpenAI / Custom 因 CORS 限制仍走 `/api/llm-proxy`(IF-28-08) | 🟢 已决(本 flesh) |
| DA-43 | LLM provider 矩阵:Anthropic + OpenAI + Custom(UC-23-05 / IF-28-04,2026-08-15 flesh) | Settings 提供三 provider tab(Anthropic / OpenAI / Custom OpenAI-compatible),每个含 `baseUrl` / `apiKey` / `model` 三字段,API key 各自存 `localStorage['gh-curio.llm.<provider>.apiKey']`。| Anthropic-only vs Anthropic + OpenAI + Custom | Anthropic 是 default(given CORS 直连,DA-42);OpenAI 用户量大,加之 CORS 限制用 `/api/llm-proxy` 兜底;Custom 兼容 OpenAI-compatible 国内代理(zhipu / moonshot / minimax 等),开放生态 | 🟢 已决(本 flesh) |
| DA-44 | 刷新调度:浏览器 setInterval OR GitHub Action cron(二选一,Settings 切换)(IF-28-06,2026-08-15 flesh) | Settings 提供 toggle:① `browser` 模式 = `setInterval` 客户端调度(tab 关闭即停);② `github-action` 模式 = 用户自己配置 `.github/workflows/refresh.yml`,按 cron 周期 commit 触发刷新,SPA 读最新 `.gh-curio/refresh-log.jsonl` 展示历史。| 浏览器调度 vs GitHub Action cron vs 进程内 daemon | 浏览器模式简单(默认),dev 期零配置;GitHub Action 模式适合「我想要 24/7 自动刷,即使浏览器没开」的用户;两种模式互斥,默认 `browser`,可切换;不强制 commit `.github/workflows/refresh.yml` 到 gh-curio 仓库(它是用户仓库,模板化提供)。DA-22 进程内 daemon 彻底废弃 | 🟢 已决(本 flesh) |

> **§7.1 v2 升级总览(2026-08-15 flesh)**:
> - **DA-2 / DA-11 / DA-12 / DA-15 / DA-17 / DA-22** 各自加 `**优化升级**` 段(详见 §7.2 各 ADR long-form)
> - **DA-32 全量备份与恢复**:**deprecated**(v2 数据天然在用户 git repo,「备份 = `git clone`,恢复 = `git pull` 或 clone 到新浏览器 + OAuth 登录);`/api/backup` route handler 删除;`lib/backup.ts` / `lib/restore.ts` 归档;Settings 显式显示 git clone 命令
> - **DA-35 RSS feed 来源与公开边界**:`/feed.xml` 公开 route handler 删除;改走 [IF-28-07 浏览器端 RSS 生成](./tasks.md) 三选项(`repo` commit / `download` blob / `off`);默认 `off`(防意外公开)
> - **DA-1 / DA-6 / DA-7**(灵魂约束 — 字段归属 + LLM schema)零变化;v2 字段归属物理落地 = SHA-compare + 409-retry([DA-40](./add.md))

### 7.2 关键 ADR 详解

#### DA-1: Markdown + frontmatter（v0 即定）

📋 **Context**：个人知识库要"git 仓库即可备份" + "手编可读"。

💭 **Decision**：每个实体一个 `.md` 文件 + YAML frontmatter；不用 SQLite / PostgreSQL。

**Consequences**：

- ✅ git diff 友好（text diff）
- ✅ 手编（vim / Obsidian 直接改）
- ✅ 无运维（无 db 进程）
- ⚠️ 大量数据查询慢（10k+ repos 时 list 性能悬崖）
- ⚠️ 无事务（原子写只到文件级，跨文件无原子性）

#### DA-3: 文件锁 + 5s 超时（不重试）

📋 **Context**：用户可能在外部编辑器（vim / VS Code）改 MD，Next.js 进程也写同 MD。

💭 **Decision**：`proper-lockfile` 5s 超时；超时不重试，直接抛 `LockBusyError`。

**Consequences**：

- ✅ 跨进程互斥
- ✅ 用户被告知冲突（比"卡住无响应"友好）
- ⚠️ 慢 IO + 频繁重试场景体验差

#### DA-6 + DA-7: 字段归属 + LLM schema 双层防御

📋 **Context**：v0 单文件 MD 时，`refreshMeta` 把整个 frontmatter 序列化写回，用户编辑被无声覆盖。

💭 **Decision**：

1. 三文件拆分（info.json / notes.md / readme.md）——物理隔离
2. `mergeGitHubMeta` 白名单 GitHub-sourced keys——逻辑隔离
3. LLM 输出强制 JSON Schema enum + Zod 二次校验——防幻觉标签污染闭集 taxonomy

**Consequences**：

- ✅ 用户编辑永不丢
- ✅ LLM 不能"创造" taxonomy 之外的标签
- ⚠️ 加新 GitHub 字段要改 4 处（漏一处即破坏契约）
- ⚠️ 加新 LLM 字段同样要 schema + Zod 双改

> 完整 5 个核心 ADR 详见旧版 §6（迁移过程中保留），包括：6.1 LLM cache 7d TTL、6.2 dark mode FOUC-free inline script、6.3 repo 三文件拆分、6.4 tag path-style slug + name_i18n 多语言、6.5 admin token 鉴权。

#### DA-13: AI 建议入口放在 tag-editor 内部(横栏)而非详情页独立 section

📋 **Context**：v1 的 AI 建议以"详情页独立 section"展示（`app/repos/[...slug]/repo-detail-body.tsx:126-167` 一整段 ul 列表）。每次用户想用建议都要在"已选 tags 区"和"建议 section"之间滚屏 + 视线跳转；当用户处于 tag-editor 焦点态时这个距离更远。

💭 **Decision**：将"AI 建议"入口合并到 `tag-editor` 顶部作为可折叠横栏（默认折叠 / 空）；被建议的 tag 不另起 section 而是在 tag-editor 的"已添加 / 可添加"列表里**就地标记**（Sparkles 图标 + 虚线 border + `data-llm-suggested="true"` + `data-llm-rationale`）；用户**直接点击被标记的 tag** 即完成添加，无需离开编辑器。

**Consequences**：

- ✅ 视线零跳转：用户在 tag-editor 内部完成"看建议 → 应用"全流程
- ✅ rationale 通过 hover tooltip 显示（不占固定屏幕空间；@radix-ui/react-tooltip 或手写 HoverCard）
- ✅ 横栏默认折叠不挤占屏幕；首次进详情页自动展开（如已有缓存的 `llmSuggestedTags`）
- ⚠️ 需要前端组件改造：`tag-editor` 加 `suggestedSlugs: Set<string>` state + 应用后从 set 移除
- ⚠️ 术语统一：用户可见文案"Claude 建议"→"AI 建议"（Claude 品牌名仅保留在 system prompt / JSDoc）
- ⚠️ 删除独立"AI 建议的 tag" section 是一次性 cleanup commit，不可逆

#### DA-14: Locale 持久化与切换机制（M15）

📋 **Context**：v1 至今所有 UI 文案硬编码中文，TagChip 通过 `displayName(tag, locale='zh')` 默认取 `name_i18n.zh`。`name_i18n` 字段已存在（`data/taxonomy.yml` + `lib/tag-types.ts` + `lib/frontmatter.ts` 三处一致），但**用户的全局语言偏好从未被存储**，每个组件各自传 `locale='zh'` 硬编码。需要：① 一处权威存储；② server 端首屏即拿到正确 locale（避免 hydrate 后闪烁）；③ client 端切换后**整页立即重渲染**（不 reload、不走 server round-trip）。

💭 **Decision**：

- **存储位置**：`$USER_ROOT/config.json`（per-user 持久化）。理由：① 已存在（`lib/ui-visibility.ts` 同文件读它）；② 不是敏感数据，无需加密；③ git 备份随其他用户数据一起走。
- **server 端读**：每个 server component（RSC + server action）通过新增 `lib/locale.ts:readLocale()` 同步读 `config.json` 的 `locale` 字段；首屏 SSR 出来的 HTML 就是目标语言。
- **client 端切换**：新增 `LocaleProvider`（React Context）+ `useLocale()` hook 包在 `<body>` 下方。切换时写 `config.json` + 更新 Context；所有 `t('key')` 调用的组件通过 `useLocale()` 重新订阅，立即重渲染。
- **默认 `zh`**：与 v1 现状对齐（全部 UI 文案默认中文），不读浏览器 `Accept-Language`。理由：个人项目，对"多语言自动检测"需求弱；反而是显式选择更可控。
- **覆盖范围**：所有 user-facing 字符串（UI 文案 / 错误消息 / TagChip 显示名 / 提示文案）；**不翻译**：笔记正文、repo 描述、用户输入的字符串、tag slug。
- **API 边界**：文案集中在新增的 `lib/i18n/messages.ts`（`Record<Locale, Record<string, string>>`），新增 locale 仅需加一个 key。组件不直接写中文，统一 `t('add_tag')`。

**Consequences**：

- ✅ 首屏无闪烁：server 端按目标 locale 渲染 HTML
- ✅ 切换即时：Context 推送 → 所有订阅组件重渲染，无 server round-trip
- ✅ 跨会话稳定：写一次 config.json，下次启动沿用
- ✅ 未来扩展 locale（ja / ko / fr...）只需加 `messages.<locale>` 键，无需改组件代码
- ⚠️ 每个 user-facing 字符串都要走 `t()`，是一次性 cleanup（不可逆；commit 前需 grep 完整）
- ⚠️ `lib/i18n/messages.ts` 体积随功能增长；超过 ~50 KB 时考虑按需加载（当前规模不需要）
- ⚠️ TagChip 的 `displayName(tag, locale)` 已存在(v0 引入 `name_i18n` 时就埋好了),UC-07-07 只需把硬编码的 `locale="zh"` 替换为 `useLocale()` 返回值

#### DA-15: Audit log 格式(v0.4+)

📋 **Context**：单人项目走向长期生产可用后，"误改 / 误删"是最大的可避免事故源。需要一个 append-only 时间线记录"谁、何时、改了什么"，能在 admin 入口快速定位 + 还原。但又不能引入完整 audit 框架（操作复杂、依赖重），也不能写进 frontmatter（污染用户数据 / git diff 噪声）。

💭 **Decision**：

- **存储格式**：JSON Lines (`$USER_ROOT/.audit-log.jsonl`)，每行一条 audit 记录。理由：① append-only 天然契合 JSONL（崩溃不破坏后续行）；② 比 SQLite / 二进制 log 简单且 git diff 友好（虽然 gitignored，但仍可用 `tail` / `grep` 直读）；③ 体积小（典型一行 < 200 字节）。
- **记录字段**：`ts` (ISO 8601) / `action` / `slug?` / `fields?`（仅变动的 key 列表，**不存值**避免敏感字段） / `ip?` / `result` (`success` / `denied` / `error`)。
- **写路径 hook**：每个 server action 入口(`addRepo` / `deleteRepo` / `updateRepoTags` / `updateRepoNotes` / `addTag` / `deleteTag` / `setUiVisibility` / `setLocale` / `setTaxonomyVariant`) append 一行；`withFileLock` 保证并发追加不丢行。
- **体积控制**：文件 > 10MB 自动归档为 `.audit-log.<ts>.jsonl.gz`；最多保留最近 5 个归档，老的删除。
- **不存字段值**：避免误把用户笔记 / description / token 等敏感字段落 audit；定位后用 git log + frontmatter diff 即可还原（git 已经是事实 audit）。
- **admin 渲染**：`/admin/audit` 倒序时间线 + `action` / `slug` 过滤；~150 行自写 + file lock，不引入第三方 audit 库。

**Consequences**：

- ✅ append-only 写路径极简：一次 `fs.appendFile` + lock = 1 行代码
- ✅ gitignore 但可手动 `tail -f` 实时跟；归档可 `zcat | jq`
- ✅ 不污染 `$USER_ROOT/config.json` / frontmatter
- ⚠️ 不存字段值意味着 admin 不能直接看"改前改后" → 需结合 git 还原，但这是 feature（不是 bug）防止敏感字段进 audit
- ⚠️ 单进程 append 安全，多进程部署需换 OTLP / Sentry 等外部聚合（v1 不涉及）
- ⚠️ `fields?` 仅 key 列表的设计需要在每个 action 入口显式维护 → 漏一处即静默；靠 unit test + code review 把关

**优化升级(v2,2026-08-15 flesh)**:
- [ ] audit log 路径从 `$USER_ROOT/.audit-log.jsonl` 移到 git repo 内 `.gh-curio/audit.jsonl`(append via Contents API,每 N 条 batch commit 一次,默认 N=10 或 60s 强制 flush)
- [ ] 隐私边界:audit log 默认**不** commit 到公开 repo,Settings 提供 toggle「commit audit log to repo」(默认 off;开了即等同 RSS 公开 — [IF-28-07](./tasks.md) 同样默认 off)
- [ ] 写入路径:`recordAudit()` 改造为 `git-store/contents.appendJsonl(path, entry)`([IF-28-02](./tasks.md) 子方法),自动 SHA-compare + 409-retry

#### DA-16: Tag 维度依赖规则表达形式(UC-10)

📋 **Context**：四个 tag 维度（shape / modality / task / domain-app）之间存在语义依赖——例如 `shape=lib/framework` 时 `modality` 字段没有意义；`shape=model/dataset` 时才需要 `modality` + `task`。当前 `data/taxonomy.yml` 只记录每个维度的 enum 值，没有任何形式表达维度间依赖。结果：① TagEditor 编辑时强迫用户面对不适用维度的空编辑区；② LLM `suggestTags` 收到完整 enum 提示但不知道哪些维度在当前 shape 下应该被排除，乱填；③ 筛选 `shape=model + modality=text` 等"按预期应有结果"的组合时，遇到空结果无法预期是"无数据"还是"组合非法"。需要在不破坏 v1 数据兼容性的前提下引入依赖规则。

💭 **Decision**：依赖规则作为同一 `data/taxonomy.yml` 里的额外 YAML 字段（独立 `dependencies` 段），由同一加载器在 `lib/taxonomy.ts:loadTaxonomy()` 里连同 enum 列表一起读出。规则形式：

```yaml
dependencies:
  - when: { dim: shape, op: in, values: [lib, framework] }
    hide: [modality]
  - when: { dim: shape, op: in, values: [model, dataset] }
    require: [modality, task]
  - when: { dim: shape, op: eq, value: prompt }
    require: [modality, task]
```

软提示策略（非硬约束）：UI（TagEditor / 列表列）按规则灰显占位 + tooltip，不阻止用户/老数据保留违例 tag；LLM 提示词注入依赖规则作为禁填清单，输出仍走 Zod 二次校验（DA-7）兜底。三处（UI / LLM / 筛选）共用同一份加载的 rules，无双源同步风险。

**Consequences**：

- ✅ 单源 truth：`taxonomy.yml` 一个文件同时管 enum + 依赖；加载器一次读完
- ✅ 向后兼容：旧数据违例 tag 不被强制清空；UI 隐藏 + LLM 禁填即可渐进改进
- ✅ 三处共用：UI / LLM / 筛选读同一份 rules，未来加新维度依赖只需扩 yaml
- ✅ 规则表达力足以覆盖 v0.4 典型场景（hide / require / when-by-shape）；未来可扩 op 类型（`not-in` / `and`）
- ⚠️ 增加 `taxonomy.yml` schema 复杂度（从纯 enum 列表变成 enum + 规则图），需扩 Zod 校验（`lib/frontmatter.ts` `TaxonomySchema`）
- ⚠️ 规则覆盖不全时 LLM 仍可能漏掉某种 shape 的依赖 → 用 Zod 二次校验（DA-7）兜底防止违例 tag 写入
- ⚠️ UI 灰显占位而非完全隐藏 → 历史 tag 仍可见；完全隐藏会破坏"我的数据在哪"的预期

> 不选独立 `rules.json`(两源同步风险);不选 hard-code 在 `lib/tag-taxonomy.ts`(用户想加新维度依赖得改代码,违反 v1 "taxonomy 是用户数据"原则)。
>
> 关联条目:`taxonomy.yml dependencies 段 + 加载器` / `UI 动态隐藏维度编辑区` / `LLM 提示词注入依赖规则` / `tag-dependencies + useTagDependencies hook` / `LLM 注入必填 + 禁填清单`。具体 UC/IF 编号见下游 tasks.md(本架构文档不展开)。

#### DA-17: LLM 打标异步化(UC-12,Fire-and-forget)

📋 **Context**：当前 `addRepoAction` 在 server-side 串行执行 `parseUrl → fetchMeta → suggestTags(LLM) → writeRepo`，其中 `suggestTags` 是同步阻塞调用，单次 5-15s。批量添加 N 个 repo 时若串行执行，用户等待时间 = N × (GitHub fetch + LLM call)，N=5 即 60+ 秒，期间 UI 卡死，体验差。问题是：AI 打标是"加分项"（用户最终手动决定是否采用），不应阻塞"主流程"。同时 v0.x 已支持 SSE/fs-watcher 推送（DA-11），具备把后台结果推到详情页的基础设施。

💭 **Decision**：LLM 打标改为 **Fire-and-forget 后台执行**：

1. `lib/llm.ts:suggestTags` 在 server-side 提取为可独立调度的小函数，调用方立即返回
2. `addRepo` / `addRepoBatchAction` 在写完 repo 信息 + initial `tags=[]` 后立刻 `revalidatePath` 返回
3. LLM 调用通过 `void Promise.resolve().then(() => suggestTags(...))` 异步触发，或放入最小化的 background dispatcher（`lib/llm-background.ts`），不在 HTTP request lifecycle 内
4. LLM 完成后调用 `lib/repo-store.patchLlmSuggestedTags(slug, llmResult)`（细粒度 patchRepo，走 withFileLock）
5. fs-watcher 检测到 `repos/<slug>/notes.md` 变更 → SSE 推到详情页 → 详情页自动渲染 "AI 建议横栏"

**Consequences**：

- ✅ 多 repo 顺序添加无 AI 阻塞，submit ≤ 2s 返回（GH07 体验目标）
- ✅ 复用现有 fs-watcher / SSE 通道（DA-11），无新基础设施
- ✅ 单 repo 链路成本几乎不变（LLM 本就在后台跑，只是 UI 不再卡死等待）
- ✅ `FallBackLlmProvider`（DA-8）错误处理链继续生效——只是搬到后台，不影响错误语义
- ⚠️ 失去同步错误反馈：LLM 失败不再 throw 给 UI 端，改为写入 `.llm-stats.json` 的 `lastError` 字段 / `lib/llm-status.ts` 暴露（已存在的 `isLlmEnabled` 模式参考）
- ⚠️ 用户首次进入详情页可能看到"AI 建议正在生成..."的过渡态——需 UI 标识（UC-12-02 实现细节）
- ⚠️ server 进程退出（`pnpm dev` Ctrl-C）会丢失进行中的 LLM 调用——可在重启后由前端触发 `re-suggest` 补救，不需持久化任务队列（单用户本地应用，复杂度不值得）

> **不选**独立 worker 进程 / BullMQ（单用户本地不需要，运维成本高）
> **不选**客户端 fetch 后台请求（破坏 Server Action 即写边界的一致性，UC-B-v2 仍然走 server action 入口）
>
> 关联条目：`lib/llm.ts:suggestTags` 改造 / `lib/llm-background.ts`(新)/ `lib/repo-store.patchLlmSuggestedTags`(新)/ `server/actions/repos.ts:addRepoBatchAction`(新)/ `components/add-repo-form.tsx` 多行 textarea + 分隔符 placeholder。具体 UC/IF 见 tasks.md UC-12 / IF-12。

**优化升级(v2,2026-08-15 flesh)**:
- [ ] 「后台跑」worker 从 Next.js 进程内 Promise 搬到浏览器 Web Worker(避免主线程卡 UI);[IF-28-04 浏览器 LLM provider 抽象](./tasks.md) 异步化调用已天然支持 worker
- [ ] 「结果推送」从 SSE 改走 [DA-41 BroadcastChannel](./add.md)(同 tab / 多 tab)+ SWR `mutate`(单 tab)
- [ ] LLM 调用从 server SDK 改为浏览器 `fetch`(IF-28-04);API key 从 env 改 `localStorage['gh-curio.llm.<provider>.apiKey']`

#### DA-2: `$USER_ROOT` vs `$ROOT` 分离（v0 即定）

📋 **Context**:用户数据要"git 仓库即可备份",但又不想污染 git 入库。

💭 **Decision**:`$ROOT`(项目根,git 入库)只放 `data/taxonomy.yml` / `data/config.json` / content 模板;`$USER_ROOT`(默认 `~/.gh-curio`,env `CURIO_USER_DIR` 覆盖,**gitignored**)放 `repos/` / `tags/` / `.trash/` / `.cache/` / `.llm-stats.json` / `config.json`(override)。

**Consequences**:

- ✅ 仓库代码克隆下来 = 跑得起来(只需 `pnpm install`);用户数据独立可备份
- ✅ 单用户多设备通过 `CURIO_USER_DIR` 指向不同路径(测试隔离)
- ✅ 测试用 `setRoot(tmpdir)` + `setUserRoot(tmpdir)` 切根
- ⚠️ 部署/首次跑要确认 `$USER_ROOT` 权限 + 路径存在(middleware 不强制)
- ⚠️ 用户需理解"git 备份 = 备份 `$USER_ROOT`,不是 `$ROOT`"——README 已强调

**优化升级(v2,2026-08-15 flesh)**:
- [ ] `$USER_ROOT` 在纯前端部署下重新定义为 `{ owner, repo, branch }` 三元组,存 `localStorage['gh-curio.target']`,取代 v0.x 文件系统路径;`.gh-curio/` 在 git repo 内是子目录而非 `~/.gh-curio/`
- [ ] `CURIO_USER_DIR` 环境变量在静态部署中无意义,代码中保留兼容层(Settings 提示「请在 Settings 选择目标 repo」)
- [ ] 数据搬迁路径(详见 [DA-37 §纯前端 SPA 部署模型](./add.md) + [tasks.md UC-23-02 选目标 repo](./tasks.md)):首次 OAuth 后 Settings 选目标 repo → IF-28-02 自动 commit init 三件套(`taxonomy.yml` + `.gh-curio/README.md` + `.gh-curio/audit.jsonl`)

#### DA-4: 写盘走 `atomicWrite`(tmp + rename)

📋 **Context**:断电 / 进程被杀时,直接 `fs.writeFileSync` 会留下半行 YAML / 半行 JSON,frontmatter 解析失败 = 文件变成"坏文件",`listRepos` 静默 skip(DA-5)用户感知不到。

💭 **Decision**:`atomicWrite`(`lib/frontmatter.ts`)先写 `.tmp` 文件 + `fs.rename` 到目标。rename 在同一 fs 是原子操作。

**Consequences**:

- ✅ 防半写损坏 frontmatter
- ✅ 进程被杀在 `fsync` 之前 → 下次启动读旧文件,无数据丢失
- ⚠️ `tmp` 与 `target` 跨 fs(如 bind mount)时 `rename` 抛 `EXDEV` → 退化 copy + delete,语义不再原子
- ⚠️ **当前缺 mount 检测**:EXDEV 异常被吞,实际是 copy + delete 但日志没标注——已在 v0.3 `b752713` 修了,但 §10.1 毛病 1 的类似问题在 dependency rule 链路仍存在

> **反模式**:不要用 `fs.writeFileSync` 直接写 MD/JSON——会让 `atomicWrite` 的不变量失效。

#### DA-5: Frontmatter 解析失败 skip + warn 单文件(不抛)

📋 **Context**:一个坏 MD frontmatter 文件(用户手编改坏了 / 半写未清理)不应该让 `listRepos()` 整个挂掉。

💭 **Decision**:`lib/repo-store.ts:listRepos` + `listTagNotes` 解析失败 → skip + warn 单文件,继续返回其余条目。

**Consequences**:

- ✅ 一个坏文件不拖死列表加载
- ✅ 用户的"剩下 999 个 repo"仍可访问
- ⚠️ 坏文件静默:用户看不到提示,需手动 `cat` 修
- ⚠️ 没有"修复 + 自动备份坏文件"机制;坏文件原地保留但被列表忽略
- **缓解**:`pino` warn 日志带 `slug` + error reason,排查时 `grep slug <pino.log>` 可定位

#### DA-8: LLM 双 vendor + FallbackLlmProvider

📋 **Context**:Anthropic / OpenAI 任一家 region outage 时,批量打标就完全瘫了;但同时引入完整 LangChain 又过重。

💭 **Decision**:`LlmProvider` 接口 + `AnthropicProvider` / `OpenAiProvider` + `FallbackLlmProvider` 装饰器;主 vendor 瞬时失败时 fallback。

**Consequences**:

- ✅ 单点抗性:Anthropic 区域 outage → 自动切 OpenAI
- ✅ SDK `maxRetries: 5` 指数退避(429/5xx),fallback 只对**瞬时**错误生效
- ✅ 接口零侵入:业务 `suggestTags` 只调 `LlmProvider.call()`,不知道下面有几个 vendor
- ⚠️ 双 SDK 维护:Anthropic SDK 版本升级 / OpenAI SDK 版本升级都要同步测
- ⚠️ fallback 触发的 audit:目前无结构化日志,fallback 发生时 `lib/logger.ts` 应记 warn
- **反模式**:不要 fallback **所有**错误——fallback auth 错误(401/403)= 错配 key 被掩盖 5 次;fallback parse 失败 = schema bug 被掩盖

#### DA-9: 笔记不分两张表(直接复用 MD body)

📋 **Context**:GitHub-style 知识库常见设计是"metadata 一张表 + body 一张表",这样可以"全 title 搜索不带 body"。但本项目决定不引入第二张表。

💭 **Decision**:笔记 = MD body;metadata = frontmatter;**不**建 `notes_body` 独立文件或表。

**Consequences**:

- ✅ git diff 友好(一个文件 = 一件事)
- ✅ 编辑器友好(vim 直接改 md,无"两文件同步"问题)
- ✅ 零架构复杂度(没有"哪个是真源"问题)
- ⚠️ 无结构化笔记能力:不能"按段落定位",只能全文搜索
- ⚠️ 大文档(`notes.md` > 100KB)会影响 `listRepos` 全文件 read 性能
- **缓解**:MiniSearch 客户端索引 + `NOTES_BODY_MAX_CHARS` 截断(若有需要)

#### DA-10: 客户端搜索 MiniSearch(非服务端索引)

📋 **Context**:v1 数据量预期 100-1000 repos;服务端搜索(ElasticSearch / MeiliSearch)需要单独进程 + 索引同步。

💭 **Decision**:客户端 `MiniSearch` 索引 `title` + `description` + `notes body`;无服务端索引。

**Consequences**:

- ✅ v1 < 5k repos 够用,首屏 < 100ms 完成索引
- ✅ 零运维:无独立搜索进程
- ✅ git 同步时索引重建 = 无状态同步(下次打开自动 rebuild)
- ⚠️ **10k+ repos 性能悬崖**:MiniSearch 索引 100MB 文本需 1-2 秒,首屏 FCP 退步
- ⚠️ 无服务端索引 = 不能"远程搜索"(手机 PWA 不能搜)
- **何时重评估**:数据量上 10k+ 时迁移 SQLite FTS5(已留 backlog)

#### DA-11: 文件监听走 chokidar + SSE(非 WebSocket)

📋 **Context**:外编编辑 MD 后,UI 需要 reflect 这个变化(IF-03-02 已实施 chokidar + SSE);WebSocket 是另一选择。

💭 **Decision**:`chokidar` 监听 `$USER_ROOT` + `app/api/events/route.ts` 推 SSE → 客户端 `fs-event-listener.tsx` 收 → `router.refresh()`。

**Consequences**:

- ✅ 单向广播够用(file → UI),WS 是 overkill
- ✅ chokidar 跨平台(fs.watch macOS 事件丢失)
- ✅ SSE 走 HTTP,无独立 WS 端口
- ⚠️ 单 Next.js 进程订阅:多副本部署 = 只有挂载同 fs 的实例能订阅
- ⚠️ 进程内 chokidar:重启 dev server 需重新订阅
- **何时重评估**:多副本部署或需要客户端 → 服务端推送(评论 / 协作)时换 WS

**优化升级(v2,2026-08-15 flesh)**:
- [ ] **deprecated**: 纯前端部署下 `lib/fs-watcher.ts` + `app/api/events/route.ts` 删除;改走 [DA-41 BroadcastChannel 取代 SSE](./add.md) + [IF-28-05 跨 tab 同步](./tasks.md)
- [ ] 外部编辑器(MAS / Vim)改 markdown 文件后,SPA 不自动反映;用户需在 SPA 内编辑(回归 git commit-as-write)

#### DA-12: 单用户本地(无多用户 / 无云端 / 无协作)

📋 **Context**:v1 PRD §3 已声明"v1 始终本地 + 自己的 Git"——这是产品定位的**灵魂约束**。

💭 **Decision**:**不做** auth / 多设备自动同步 / 协作编辑 / 云端 SaaS;单密码 `CURIO_ADMIN_TOKEN` 仅 UI 切换,不做身份验证。

**Consequences**:

- ✅ 单用户简单:无 RBAC 设计 / 无审计(除 M2 引入 append-only log)/ 无 sync 冲突解决
- ✅ 部署简单:`pnpm dev` + `pnpm start` 即可,无 Docker / 无 DB
- ✅ 数据本地:用户对数据 100% 控制权
- ⚠️ 团队/协作场景不适用(详见 §7.6 适用边界 #1-#6)
- ⚠️ 跨设备需用户手动 `git pull/push`
- ⚠️ 误删 `~/.gh-curio` = 数据全失(README 警告 + 软删除兜底,但仍是用户责任)

**优化升级(v2,2026-08-15 flesh)**:
- [ ] reframe 为「单用户;数据在用户自己的 GitHub git repo」,协作场景 = 多 GitHub App collaborator 共享同一 repo(`gh-curio-data` 仓库多人可读可写)+ 各浏览器独立 token
- [ ] 多设备同步天然 = 同一 git repo + GitHub Contents API,无需手动 push/pull(原 [UC-03-03](./tasks.md) 升级 → [UC-23-04 自动 commit](./tasks.md))

#### DA-18: 用户 taxonomy 覆盖(UC-04-07)

📋 **Context**:v0.3 之后用户已经能在 `data/taxonomy.yml` 看到 8 条默认 dependency 规则 + 4 维 ~50 个 tag。但**个人开发者**的使用场景(研究 / 写代码 / 工作流模板)会引入**项目没有预见的 shape**(如 `workflow` / `plugin` / `research`)或**项目默认的 dependency 规则不符合个人习惯**(比如有人希望 shape=lib 时**不**隐 modality)。让用户改源码 PR 显然不友好,且 `data/taxonomy.yml` 位于 `$ROOT` 跟代码一起 git,升级 gh-curio 时可能被覆盖。

💭 **Decision**:**双源 taxonomy** —— 系统默认 `data/taxonomy.yml`(只读,跟代码走) + 用户补充 `$USER_ROOT/taxonomy.yml`(gitignored,跨设备随身)。合并语义:

- **同名 slug** —— 用户的 `tags[]` 整个覆盖系统的(同 dimension+slug 则 user 胜)
- **不同名 slug** —— 用户的 `tags[]` 追加在系统 `tags[]` 之后(同一 dim 下作为子节点)
- **`disabledDeps` 列表** —— 用户可在自己的文件里列出要禁用的系统 dependency 规则 hash(详见 §IF-04-11 的 hash 规则)
- **dependencies 全量补充** —— 用户可加自己的 dependency 规则(全量追加在系统 deps 之后,无 hash 冲突则都生效)

`loadTaxonomy()` 读两份 → merge → Zod 验证 → 内存缓存。mtime 缓存:两者任一变化即失效。**改完需重启 `pnpm dev`** 让 mtime 重新读取(不做热重载,避免 fs-watcher 多路 + SSE 重复推送)。

**Consequences**:

- ✅ **可迁移**:用户把 `$USER_ROOT/` 整个 git 起来,新设备 clone 后 `pnpm install && pnpm dev` 即恢复个人 taxonomy
- ✅ **升级无冲**:gh-curio 升级不会动 `data/taxonomy.yml`(代码层),用户自己的 tag 也不会被冲掉
- ✅ **diff 友好**:一个文件 = 一份配置;git diff 干净
- ✅ **复盘低代价**:用户可以对比 `data/taxonomy.yml` vs `$USER_ROOT/taxonomy.yml` 看到默认 vs 自己的差异
- ⚠️ **无 UI 编辑**:仍然要手编 YAML;admin 页面加个 "Reload taxonomy" 按钮(读两个文件,推 SSE),**不**做可视化编辑(避免 UC-04-06 跟 UC-04-07 重叠)
- ⚠️ **disabledDeps 用 hash 标识**:规则改一个字段 hash 就变了,用户需要从文档示例复制 hash;下一版可换成"按 when 内容匹配"
- ⚠️ **零热重载**:重启 dev 才有新效果;不与 SSE 实时推送冲突
- ⚠️ **可读性 vs 表达力**:全量补充 + disabledDeps 比"3 段 override/add/remove"简单,但少了一层"明确删除某条系统规则"的能力(可暂时用 disabledDeps 模拟)

> **不选** 三段式 `override/add/remove`(schema 复杂度高,实际场景中"override"= user 全文件;少"remove"用例可由 disabledDeps 覆盖)
>
> **不选** `.env` JSON 点状覆盖(`CURIO_TAXONOMY_EXTRA_TAGS=[...]`)(env 难 git diff + 不便多 tag 多 dep 维护;YAML 表达力更强)
>
> **不选** admin 页可视化编辑器(vs UC-04-06 重复;UX 复杂度高于手编 YAML 的便利)
>
> **关联条目**:`$USER_ROOT/taxonomy.yml` 加载器 / merge 策略(同 when.hash 去重) / 升级 README 章节。UC/IF 见下游 tasks.md UC-04-07 / IF-04-10 / IF-04-11。

### 7.3 显式取舍（Trade-offs）

| 放弃                  | 换来了什么                      | **WHY**                                                            |
| --------------------- | ------------------------------- | ------------------------------------------------------------------ |
| 强一致性 / 跨文件事务 | 单文件原子写 + 跨进程锁         | 单用户场景不存在并发；事务复杂度 > 价值                            |
| 流式 LLM (streaming)  | 同步一次调用 + JSON 解析        | v1 数据量小；streaming 复杂度不值得                                |
| WebSocket             | SSE 单向广播                    | v1 文件 → 客户端推送是单向；WS 是 overkill                         |
| 类型安全 ORM          | Zod schema + 手写 merge         | ORM 要写 schema + entity + migration；本项目数据 schema 与 MD 共生 |
| 多用户 / 协作         | 单密码 + uiVisibility 矩阵      | PRD §3 / §9 明示"v1 不做"                                          |
| 实时协作（CRDT）      | chokidar → SSE → router.refresh | 单用户无并发写                                                     |

#### DA-19: AI top-1 自动入库(UC-04-08)

📋 **Context**:v0.3 的 LLM 智能打标流程是"AI 建议 → 用户勾选 → 提交"的二段式,适合普通用户(避免 LLM 幻觉直接污染数据)。但**单用户在 admin 模式下**的痛点:批量加 N 个 repo 时,90% 的 AI 选择是对的,但每个 repo 都要点 2 次("应用 tag"按钮 + 跳详情)让流程变慢。是否能省去这一段?

💭 **Decision**:**admin 模式 + 纯函数 + 人优先** 三条约束:

- **admin 模式** —— 仅 `uiVisibility.canAddRepo && canEditRepoTags` 双向开启时,普通 UI 隐藏入口,防误触
- **纯函数** —— `lib/llm-apply.ts:applyLlmTop1(suggestions, currentBuckets)` 接受 LLM 建议 + 现状 buckets,返回新 buckets;`addRepoAction` 内决定是否 `patchRepo` 写回
- **人优先** —— 老 repo(已有任何 tag)不 apply,只对**首次入库**的 repo 生效;**不覆盖**用户手动编辑
- **无置信度阈值** —— 直接取每个 dim 的 top-1(> 0),信 AI 选
- 开关:`$USER_ROOT/config.json:isAutoApplyTop1Tags` (bool,默认 `false`),admin 页加 toggle

**Consequences**:

- ✅ 批量加 N 个 repo 时省 2N 次点击;submit 后 1 步到详情页,tag 已好
- ✅ 纯函数 + 单测覆盖 4 个 dim 的所有边界(空 / 已选 / LLM 在 hidden dim / 多建议)
- ✅ 退路简单:开关默认 `false`,用户没开 = 跟现在一样;开了不喜欢可在 admin 关掉
- ✅ 老 repo 不动,re-suggest 不动:可逆性 100%
- ⚠️ 90% 选对但 10% 选错需要详情页调整:在 admin 模式用户已预料(明确选过此功能)
- ⚠️ 极少数 LLM 完全无建议时(`suggestions.tags` 空),`applyLlmTop1` 返回空 buckets —— `addRepo` 仍正常入库,只是 `tags` 留空
- ⚠️ 跟 DA-7 + IF-11-02 的"软约束"协调:被 dependency `hide` 的 dim 上 LLM 不会硬塞(纯函数提前 skip),DA-7 枚举仍是硬门槛

> **不选** re-suggest 也自动 apply —— re-suggest 是用户主动点"重新建议"按钮,行为预期是"看新建议后决定",不该自动入库(会出人意外)
>
> **不选** per-dim 置信度阈值(0.6/0.7) —— 复杂度高、用户难调,90% top1 已够准;少数在详情页可调
>
> **不选** apply N>1 个 tag (top-3) —— 多 tag 入库让用户难一眼判断"为啥这几个",top-1 简洁明确
>
> **关联条目**:`addRepoAction` 内联(无新 server action) + admin toggle UI / `lib/ui-visibility.ts` 增 `isAutoApplyTop1Tags` 字段 / 与 IF-11-01 `useTagDependencies` 协同(灰显 dim 不被 apply)。具体 UC/IF 见下游 tasks.md UC-04-08 / IF-04-12。

##### DA-19 扩展:批处理路径(UC-04-08 / IF-17-01,2026-07-18 flesh)

📋 **Context**:DA-19 仅覆盖**新 repo 首次入库**的隐式 apply。但早期未打标的老 repo(4 dim 任何一个空)无法借此回填,只能逐个进详情页手动 re-suggest,admin 模式下仍是负担。

💭 **Decision**:**新增显式批处理路径**,与 DA-19 隐式 apply **并列而非替换**:

- **触发** —— 列表页 admin-only「一键回填」按钮,显式触发(不与 `isAutoApplyTop1Tags` 开关耦合);非 admin 完全看不到按钮,server 端 `await isAdminRequest()` 二次守门
- **范围** —— 仅作用于**4 dim 全空**的 repo(部分 dim 已打的跳过,**人优先原则不变**)
- **复用** —— 串行 `for (slug of emptySlugs) await reSuggestTagsAction(slug)` 复用现有 LLM 调用链,**不重写** suggestTags 路径;复用 `IF-04-12 applyLlmTop1` 纯函数(人优先 / hidden 跳过已就位)
- **串行** —— 而非并行(避 LLM 限流 + 文件锁竞争);典型 N ≤ 20,单次 ≤ 60s
- **进度可观察** —— 返回 `{ processed, failed, errors[] }` 让前端做进度条 / toast 反馈;失败 repo 不中断其他 repo
- **审计** —— 走 `recordAudit('reSuggestTags', { slug })`(已存在 hook),admin 回填全程留痕

**Consequences**:

- ✅ 早期空 tag repo 一次性清洗;不污染已打标 repo(只挑 4 dim 全空)
- ✅ 复用 IF-04-12 + reSuggestTagsAction = 无新核心逻辑,新 server action 仅是循环编排
- ✅ 审计 log 天然支持(走 `reSuggestTags` action 名,与"详情页 re-suggest"在 timeline 同一类)
- ⚠️ 单次 N 大时可能超时:N ≤ 20 预计 ≤ 60s;超大库需分批(可在 v2 加进度续跑)
- ⚠️ LLM 调用次数 = N(每个 repo 一次 suggestTags),预算告警(IF-03-08)可能触发:admin 操作前应预估
- ⚠️ 一次性跑完整批仍会浪费 LLM 请求(GH 有 cache 也免不了 suggestTags):v1.1 升级为**批量标注** + 共用审核队列,逐个惰性生成、写入前确认(UC-04-08 + UC-16-01,2026-07-25 flesh)

> **不选** 复用 `isAutoApplyTop1Tags` 开关 —— 隐式(每次 addRepo)与显式(一次回填 N 个)语义不同;混合会让用户难理解"何时生效"
>
> **不选** 并行处理 —— LLM 调用有 rate limit + 文件锁竞争,串行更安全
>
> **不选** 进度报告 page(放到 UC-04-08 优化升级段,先实现最小可用版本)
>
> **关联条目**:`server/actions/repos.ts:batchAutoTagAction()` + admin gated 客户端按钮。具体 UC/IF 见下游 tasks.md UC-04-08 / IF-17-01。

#### DA-20: Taxonomy 4-dim 重构 + 2 级层次 + 复合 slug 决策(UC-15,2026-07-16 flesh)

📋 **Context**:v0.1 至今的 4 维 taxonomy 在实际使用中暴露三类系统性问题:① **可扩展性不足** —— 新形态(如 CLI)无合适 tag 可挂,被勉强归类到 `app` / `lib`;② **可理解性不一致** —— task 维度父子粒度不齐,用户和 LLM 都无法预测"细化到哪一层";③ **真实有效性偏差** —— 部分 tag 表达的不是该维度真正该表达的概念(`tabular` / `graph` 是数据建模概念不是 LLM 模态;`domain-app` 名实不符且扁平无层次)。LLM 自动打标时,这三类问题直接体现为标签边界模糊、AI 打偏、用户手动纠正成本高。

💭 **Decision**:四维以**原则**而非 tag list 为锚,各自聚焦一类问题:

1. **shape:可扩展性** —— 维度语义锚 = "软件发布或运行的形态",新形态(CLI / TUI / IDE extension / notebook 等)有独立 tag 可挂,不勉强归类到 `app` / `lib`;`infra` 这种名实不符的 slug 移除(实际是 k8s 应用场景,不属于 shape 范畴);补齐缺 description 的 tag(`model` / `dataset`);`dependencies` 段清理死引用。
2. **modality:真实有效性** —— 维度语义锚 = "LLM / Model / Dataset 处理什么数据",不混入数据建模概念或其他维度语义;`tabular` / `graph` / `code` 这种"非 LLM 模态"或"复合语义"的 tag 重构;`text/code` / `text/chat` 用斜杠作**独立 enum slug**(`parent: null`)而非 path-style 父子 —— path-style slug regex `^[a-z0-9-]+(\/[a-z0-9-]+)*$` 本就支持,且独立 slug 比 path-style 更精准表达"X 类型的 Y"复合语义。
3. **task:可理解性** —— 维度语义锚 = "AI / ML 能力类型",顶层 = 通用类别(与模态无关),子级 = 该类别下的具体形态或常用别名;每个顶层有清晰"是否下挂子级"语义,父子粒度可预测。**(2026-07-21 起 task 语义锚已扩容为"功能/能力类型",见 DA-26 supersede)**
4. **domain:真实有效性 + 可理解性** —— 维度语义锚 = "应用领域(在哪用 / 为谁用)",单一语义(涵盖业务 + 场景);`domain-app` 改名 `domain`(去掉 `app` 后缀暗示);结构 = 大类 + 小类 两级层次,贴近 GitHub Topics 真实生态;大类覆盖面基于 Gartner / IDC / GitHub Topics 头部,冷门领域不预设(留给用户 `$USER_ROOT/taxonomy.yml` 自加,IF-04-10)。

**5. 原则优先于 snapshot** —— UC-15-01~04 关注**原则**(可扩展性 / 可理解性 / 真实有效性),具体 tag list 是 IF-15-01 实现细节的产物(因 LLM 时代 / GitHub Topics 头部会持续演化);ADR 也不再枚举具体 tag,只锚定原则 + 决策策略。

**5. 断骨重生策略** —— **不写迁移脚本**,旧 `domain-app: [...]` 数据被 Zod 默认值 `[]` 覆盖(因为 `TagBucketsSchema` 改 key 后 `'domain-app'` 字段被 Zod 当未知字段忽略,`'domain'` 字段缺失回退为 `[]`);用户在 README §"升级"段被告知需手动重打 domain tags。理由:① 改 key 是结构性变更,数据语义已变(从"业务域"扩到"业务域 + 场景"),自动映射容易误导;② 单用户项目,迁移收益 < 维护成本;③ IF-04-10 已支持 `$USER_ROOT/taxonomy.yml` 用户级覆盖,长期迭代成本可控。

**6. 死引用清理** —— `dependencies` 段里 `when: dim: shape, op: eq, value: prompt` 和 `shape ∈ {app, agent, infra, tutorial}` 里的 `infra` 是 v0.1 规划时埋下但从未真正实现的 slug,清理掉避免运行时校验失败。

**Consequences**:

- ✅ **原则锚定后,后续 tag 增减不再需要新 ADR** —— 只要符合维度语义锚(可扩展性 / 真实有效性 / 可理解性),增减 tag 是日常 taxonomy 维护,不需要再次走 flesh 流程
- ✅ **LLM 打标边界明确** —— modality 收紧到 LLM 真实模态后,`Codex` 仓库被打 `text/code` 而非空 `modality`,准确率提升
- ✅ **task 粒度统一** —— 所有顶层 task 都有子级或保留为顶层,AI 知道细化到哪一层
- ✅ **domain 2 级层次贴近 GitHub Topics** —— 用户熟悉的语义层级(大类 + 小类)
- ✅ **维度语义自洽** —— `shape` = "软件发布/运行形态",`modality` = "LLM/Model/Dataset 数据形态",`domain` = "应用领域"
- ⚠️ **跨 ~15 文件 rename** —— `domain-app` → `domain` 涉及 lib/server/components/scripts/app/tailwind/config/css,需 grep 联动改全(IF-15-01 详列)
- ⚠️ **CSS variable 重命名** —— `--tag-domain-app` / `--tag-domain-app-fg` → `--tag-domain` / `--tag-domain-fg`,新旧主题 preset 字段同步
- ⚠️ **断骨重生** —— 旧 user data 中 `domain-app` 字段被无声丢弃,用户需手动重打;在 release notes 中显著提示
- ⚠️ **复合 slug 的 `text/code` 与 path-style 的 `image/something` 在 UI 上视觉相似** —— description 必须明确"独立 enum 而非父子"

> **不选** 写迁移脚本(graph→image、code→text/code、domain-app→domain 全局重映射)—— 理由:① 改 key 是结构性变化,语义已变,自动映射会误导;② 单用户项目,迁移 ROI 低;③ IF-04-10 用户级 taxonomy 覆盖机制已经给"长期迭代成本"留口
>
> **不选** `text/code` 作为 path-style 真父子(parent: text)—— 理由:`text/code` 表达的是"LLM 类型"(code LLM)而非"data 父子关系";独立 slug 更精准,且符合 `parent` 字段本意(同一 dim 内的父子)
>
> **不选** 新加维度"应用场景"单独存在 —— 理由:应用场景 (k8s / browser / vscode) 与业务领域 (finance / healthcare) 都是"在哪/为谁使用",合并到 `domain` 大类下(比如 `devtools` / `cloud`)已覆盖,无需拆维;且 v1 4 维定锚不变符合 G-3
>
> **不选** 在 PRD §idea 段改写具体 tag list —— §idea 是用户的"初心纪念",保留 v0.1 原貌;原则放在 UC-15-01~04 + DA-20,snapshot 放在 IF-15-01 实现细节,**文档层级清晰**(初心 / 原则 / 实现)
>
> **关联条目**:data/taxonomy.yml 完整重写;lib/tag-types.ts + lib/frontmatter.ts + lib/taxonomy-schema.ts + lib/notes-schema.ts + lib/tag-dependencies-core.ts dimension enum 同步;lib/theme-presets.ts + app/globals.css + tailwind.config.ts + lib/config.ts + data/config.json dimension 字面值同步;所有 __tests__/* fixture 同步。具体 UC/IF 见 tasks.md UC-15-01~04 / IF-15-01。

#### DA-21: Path-style slug 单源父子关系(IF-15-01 扩展,2026-07-16 flesh)

📋 **Context**:v0.3 至今的 taxonomy schema 用 `parent: <slug>` 字段独立表达父子关系,与 `slug` 字段并列(`slug: scene-text, parent: ocr`)。这种"双字段表达同一关系"的写法暴露三个问题:① **数据冗余 / 单源原则违背** —— parent 和 slug 第一段本质是同一关系,两份字段必须手动同步,任一不一致就破坏父子结构;② **命名重复** —— 子 tag 的 slug 经常重复父级语义(如 `code-generation` / `ocr-document`),冗长且违反 DRY;③ **加载器 / 业务逻辑多处直接读 parent 字段**(`lib/taxonomy.ts:findChildren` 用 `tag.parent === slug` 扫表 O(n²),`lib/tag-store.ts:166/192/260/266/293/299/301/329/578` rename 时 parent 同步逻辑散布),维护成本高且易出 bug。

💭 **Decision**:**path-style slug 自带父子关系** —— `slug` 字段从扁平字符串升级为带 `/` 分隔的路径(如 `ocr/scene-text`、`generation/code`),父子关系从 slug 第一段 `split('/')[0]` 推导。`parent` 字段保留在 schema 但降级为 optional(向后兼容旧 yaml / `$USER_ROOT/taxonomy.yml`),加载时以 slug 为准(parent 字段冗余但不再被业务逻辑读取)。

**具体改造**:

1. **schema 改造** —— `lib/taxonomy-schema.ts:TagSchema` 的 `parent` 字段改 `z.string().nullable().optional()`,加载器在加载时:若 `parent` 字段存在且 ≠ `slug.split('/')[0]`,报 warn(数据不一致,以 slug 为准);若 `parent` 缺失,从 slug 推导并填回内存中的 `tag.parent`(保持下游兼容)。
2. **加载器改造** —— `lib/taxonomy.ts:loadTaxonomy()` 增加 helper `deriveParent(slug) = slug.includes('/') ? slug.split('/').slice(0, -1).join('/') : null`,加载时若 yaml 写 `parent: ocr, slug: ocr/scene-text`,内部归一为 `parent: ocr, slug: ocr/scene-text`(冗余但不破坏)。
3. **业务逻辑改造** —— 现有 O(n) / O(n²) 的 parent 扫表逻辑替换为:
   - `findChildren(parentSlug)`:`tags.filter(t => t.slug.startsWith(parentSlug + '/') && !t.slug.slice(parentSlug.length + 1).includes('/'))`(直接子,不含孙子)→ 复杂度 O(n) 一次扫,语义清晰
   - `getParentPath(slug)`:简化为 `slug.split('/').slice(0, -1).join('/')`(O(1) 直接取段),**取代 IF-13-01 的 O(n) 扫表实现**(IF-13-01 函数保留但实现改为 split)
4. **rename 联动** —— `lib/tag-store.ts:renameTagAction` 检测:若被 rename 的 tag 有 `slug.startsWith(oldSlug + '/')` 的子 tag,**子 tag 的 slug 同步更新**(基于新父 slug 重写前缀);现有"parent 字段同步"逻辑改为 slug 前缀扫描,避免 parent 字段与 slug 字段脱钩的不一致 bug。
5. **存储 layout 不变** —— `tags/<dim>/<full-path>.md`,文件系统天然支持多级目录(`/` 是合法 path separator),loader 读时按 slug 路径定位,**不**拆成多文件(单 tag 仍是单 MD 文件)。
6. **UI 简化** —— `components/taxonomy-manager.tsx` 添加/编辑表单的 `parent` 字段 UI **保留**(向后兼容 UX),但后端写入只认 slug 推导(parent 字段填了也忽略,以 slug 第一段为准);父级改名 UI 提示"子级 slug 也会自动更新",用户有预期。
7. **IF-04-10 完全兼容** —— `$USER_ROOT/taxonomy.yml` 仍可写 `parent: <slug>`(旧风格),加载器兼容;**但**推荐用 path-style slug,以保持单源原则;README §"自定义 taxonomy" 段更新建议写法。

**Consequences**:

- ✅ **数据单源** —— slug 即真相,parent 字段是 derive 结果;没有"两边写不一致"的 bug 面
- ✅ **避免命名重复** —— `code-generation` → `generation/code`,`ocr-document` → `ocr/document`,slug 更短更清晰
- ✅ **O(1) parent 取值** —— `slug.split('/')` 取代 O(n) 扫表,加载性能 + 业务逻辑性能提升
- ✅ **rename 联动清晰** —— 基于 slug 前缀扫描,语义"子继承父 rename"自然表达,无需额外 parent 字段同步逻辑
- ✅ **存储 layout 不变** —— 现有 `tags/<dim>/<full-path>.md` 路径已支持,无需迁移存储
- ✅ **IF-04-10 完全向后兼容** —— 旧 yaml 用 parent 字段仍可加载,无破坏性变更
- ⚠️ **schema 改造影响面广** —— `lib/tag-store.ts` 多处需要扫表逻辑改前缀匹配;测试 fixtures 需要从 `{slug: scene-text, parent: ocr}` 改为 `{slug: ocr/scene-text}`
- ⚠️ **`parent` 字段降级但不删除** —— schema 保留 optional,加载器冗余处理;增加约 10 行兼容代码
- ⚠️ **UI 上 parent 字段视觉残留** —— taxonomy-manager 表单还显示 parent 字段;用户体验不直观(用户可能困惑"为什么我填的 parent 没生效?")— **必须** 在表单下方加 helper text:"实际父子关系由 slug 第一段决定"

> **不选** 删 `parent` 字段(不留 optional)—— 理由:`$USER_ROOT/taxonomy.yml` 是用户手编文件,跨版本兼容比 schema 严格更重要;保留 optional 字段是"读旧文件时不报错"的最低成本
>
> **不选** parent 字段作为冗余 backup(双源校验而非单源)—— 理由:违背单源原则,反而引入"两边不一致"的 bug 面;path-style slug 是更直接的单源选择
>
> **不选** 把 `parent: generation, slug: code-generation` 简化为 `slug: generation/code` 之外的其他路径(如 `slug: gen.code` 用 `.` 分隔)—— 理由:`/` 是 URL/文件路径/JSON Pointer 等多场景通用分隔符,生态最广;`.` 容易与 slug 自身字符冲突
>
> **关联条目**:data/taxonomy.yml 现有 yaml 一次性 rewrite 为 path-style(随 IF-15-01 一并);lib/taxonomy-schema.ts parent 字段改 optional + helper derive;lib/taxonomy.ts 加载器兼容旧 yaml;lib/taxonomy.ts findChildren / getParentPath 改前缀匹配;lib/tag-store.ts rename 联动改 slug 前缀扫描;components/taxonomy-manager.tsx parent UI 加 helper text;IF-13-01 getParentPath 实现改 split;IF-04-10 完全兼容无需改动。具体 UC/IF 见 tasks.md IF-15-01 段文扩展。

#### DA-22: Repo info + readme 刷新调度(UC-01-04 升级,2026-07-17 flesh;2026-08-05 flesh 重写)

📋 **Context**:UC-01-04 (手动刷新元数据) v0.1 至今只刷新 `info.json`,且 readme 长期未刷新 — 暴露 3 个问题:① **stale readme** — IF-16-01 关联:之前用 `slice(0, 2000)` 截断的 2K readme 长期遗留,LLM 输入太短导致 ⚠️"需要复核"误判(典型:facebook/react 这种 well-known repo 也被标 stale);② **手动负担** — 收藏 ≥ 10 个 repo 后,逐个点"刷新"按钮不现实,数据新鲜度逐月下降;③ **缺调度机制** — 单用户本地应用,无内置 cron daemon。本 2026-08-05 flesh 闭环 2026-07-17 flesh 留下的"用外部 cron"选择 — 实际部署中要求用户配 cron-job.org / GitHub Actions,违反"单用户本地应用零运维"愿景;且抓取记录仅 stderr,用户原文「后台自动执行」「日志中可以查询到」无法一次命中。本重写把外部 cron route (`/api/cron/refresh-stale-repos` + `CRON_SECRET`) 整体删除,换成 Next.js 进程内 daemon + `$USER_ROOT/refresh-log.jsonl` + admin UI viewer 一条龙。

💭 **Decision**:**手动 + daemon 双触发 + 7d 阈值 + 截断短路 + JSONL + admin viewer**,具体六条:

1. **手动刷新覆盖完整 readme**(沿用 2026-07-17 flesh)— `lib/repo-store.ts:refreshMeta()` 同时调 `writeRepoReadme(id, fullReadme)` 完整重写 `<slug>/readme.md`(不只是 info.json)。IF-16-01 引的 512KB cap + `<!-- truncated -->` marker 一起复用,作为截断检测信号。

2. **后台调度 = Next.js 进程内 daemon + 动态间隔**(2026-08-05 flesh 改写取代原"外部 cron route"):
   - `lib/refresh-scheduler.ts` 单文件,挂在 Next.js 进程启动钩子上(`instrumentation.ts` 注册;同进程 if (process.env.NEXT_RUNTIME === 'nodejs') 二次确认防 edge runtime 误启);daemon 主体是 `setTimeout(decisionInterval, computeNextDelayMs())`,每次 run 完后按"最早过期时间 - now"重排下次 delay(早于 now 则立即跑)
   - 默认 ON;`CURIO_AUTO_REFRESH=off` opt-out(此时等同于纯手动触发)
   - 阈值通过 `CURIO_REFRESH_THRESHOLD_DAYS` env 配置,默认 `7`(原 DA-22 14d 更激进 — 用户原文命中 7d;7 天 vs 14 天不与 GH 是否有新 commit gate 耦合,见规则 1 简化)
   - HMR 安全:`globalThis` 单例缓存 timer handle + `module.hot.dispose` 主动 `clearTimeout`(IF-25-01 子细节,防 dev 模式下 HMR 多次重注册多个 daemon)
   - **不**新增外部 cron route `/api/cron/refresh-stale-repos`(删除原 2026-07-17 flesh 规划),不引 `CRON_SECRET` env,不引 daemon 集群 / Redis pub-sub 协调(单用户本地应用,多副本 = 多个 daemon 各跑,接受重复执行代价换 0 外部依赖)
   - **手动 trigger 走 server action**:`server/actions/refresh-stale-repos.ts:refreshStaleReposAction()` 走 admin middleware 鉴权 + 与 daemon 共享同一 `refreshOne` 核心函数(只触发,不更改阈值 / 不动 daemon timer)

3. **阈值规则(简化,2026-08-05 flesh)**— `lib/refresh-scheduler.ts:shouldRefresh(repoMeta, readmeMeta): boolean`:
   - **规则 1**:`fetchedAt > CURIO_REFRESH_THRESHOLD_DAYS`(默认 7 天;**去掉原 DA-22 的 GH `latestCommitDate > repoMeta.pushedAt` gate** — 多 1 次 `/repos/{id}/commits` 调用,且与"过期就刷"用户预期不符,接受无新 commit 时的空刷)
   - **规则 2**(短路,保留):`readmeMeta.truncated === true` (即 `<!-- truncated -->` marker 结尾) **OR** `readmeMeta.sizeBytes < 5 * 1024` — 解决 stale 2K readme 问题
   - 任一规则满足就刷

4. **per-run limit 5**(原 10 更保守,2026-08-05 flesh)— 单次 daemon run 最多刷 5 条,防 GH API 配额被吃光(7d 阈值比 14d 触发率高 2×,更保守 limit 平衡)。剩余的留到下次;`pickRefreshTargets()` 纯函数化可单测。

5. **抓取记录落 `$USER_ROOT/refresh-log.jsonl`(2026-08-05 flesh 新增,user 原文「日志中可以查询到」)**:
   - `lib/refresh-log.ts` append-only JSONL writer,rotate 90 天(单文件 > 1MB 触发 gzip 归档到 `$USER_ROOT/.refresh-log.archive/<ts>.jsonl.gz`)
   - 每行格式:`{ ts: ISO8601, trigger: 'daemon' | 'manual' | 'admin', slug, reason: 'fetchedAt>7d' | 'readme-truncated' | 'size<5kb', result: 'ok' | 'failed', error?: string, durationMs: number }` — 全部结构化字段便于 admin viewer filter
   - 同时 stderr 结构化日志(沿用 `lib/logger.ts` pino,加 `lib/log-sanitizer.ts` 脱敏)输出同一行 JSON,`CURIO_LOG_LEVEL=info` 默认可观察
   - **不**暴露:GitHub token、LLM key、原始栈、原始 HTTP 响应

6. **admin "数据刷新" 区块(2026-08-05 flesh 新增)**— `app/admin/refresh/page.tsx` 新增路由 + 页面 section:
   - **状态卡**:未来 7d / 30d / 90d 跑过的刷新总数 + 失败率(`refresh-log.jsonl` 数派生,无新 IO)
   - **历史记录 viewer**:分页(50 条/页) + slug filter + 时间范围 filter + result filter;`grep` 风格搜索,显示完整字段 + 错误摘要
   - **手动 trigger 按钮**:"Refresh All Stale Now" — 调 `refreshStaleReposAction()` 后弹 progress overlay(progress bar + 当前 slug + 实时追加新日志行,基于同 SSE 通道)
   - **daemon 状态指示**:`enabled / disabled / last-run: 2h ago / next-run: in 5h`(从 `refresh-scheduler.ts` 暴露 `getStatus()` 派生,纯 fs state,无新增 SSE)
   - **详情页 UI**(沿用 2026-07-17 flesh):
     - "上次刷新: <相对时间>" (从 `info.json.fetchedAt` 推导)
     - 横幅: "⚠️ readme 不完整,刷新?" — `shouldRefresh` 返回 true 时显示

**Consequences**:

- ✅ **stale 2K readme 自动修复** — facebook/react 触发规则 2 (size < 5KB) → 下次 daemon run 自动重写为完整 5-7KB → LLM 输入充足 → ⚠️ 消失
- ✅ **零手动负担** — 收藏 50+ repo 也无感,daemon 自动维护数据新鲜度
- ✅ **零外部运维** — 不依赖 cron-job.org / GitHub Actions;首次使用 gh-curio 即自动跑;README 不再需要 onboarding cron 配置段
- ✅ **抓取记录可查** — admin viewer 任意筛选条件可见;从「看 stderr tail」升级为「结构化 UI 查询」
- ✅ **GH 配额风险可控** — per-run limit 5(7d 阈值更保守兜底)+ 单一 run 内串行(避免并发 GH 调用撞 60/h 限速)
- ✅ **默认 ON,易关闭** — `CURIO_AUTO_REFRESH=off` 单 env opt-out,与 `CURIO_LLM_ENABLED` 等已有 env 一致语义
- ⚠️ **HMR 多注册风险** — dev 模式下多次 HMR 可能重复 timer,需 `module.hot.dispose` 主动清理(IF-25-01 子细节;prod 单进程无此问题)
- ⚠️ **首批 daemon 跑时** — 收藏 N 个 repo 全部超过 7d,首批 ≤ 5 条(per-run limit),剩余 N-5 条跨 run 渐进刷;用户可能发现"列表里有些还没刷",属于正常节奏
- ⚠️ **多副本 daemon 重复执行** — 同 N≥2 进程部署时,每个 daemon 各自跑(共享 `$USER_ROOT`,刷同一文件 = 文件锁串行化,无数据冲突;但 GH API 配额消耗 × N)— 与现有 `proper-lockfile` 单 host 锁一致,残留问题移到 §5.4 水平扩展瓶颈段

> **不选** 外部 cron route + cron-job.org / GitHub Actions(原 2026-07-17 flesh) — 理由:① 违反"单用户本地应用零运维"愿景,要求用户额外配外网 service;② 与本产品目标用户(刷 GH 重度用户) onboarding 摩擦过大;③ GH token 暴露给外网 cron service = 多一层泄露风险
>
> **不选** node-cron / @nestjs/schedule / croner 等 cron 库 — 理由:① 即使引入也是周期触发(本决策用 dynamic interval 按"最早过期"调度,语义不同);② cron 表达式 + 触发器配置多一层心智负担;③ setTimeout + 静态 nextDelay 计算 1 函数就够,引库过头
>
> **不选** Web Worker / Service Worker 客户端定时 — 理由:浏览器关闭就不跑;且不能写文件系统;本地应用不该用 client-side scheduler
>
> **不选** per-repo 自定义频率 — 理由:增加 UX 复杂度(用户得为每个 repo 配);7d 是合理 default,单用户场景无需 fine-tune
>
> **不选** GH webhook 触发 — 理由:需要公网 endpoint 接收 GH POST + 用户配 webhook,setup 比 cron 复杂;且不是所有 repo 都是 GH 关注的(关注成本高)
>
> **关联条目**:`lib/refresh-scheduler.ts` 新增(`shouldRefresh` / `pickRefreshTargets` / `runBatchRefresh` / `getStatus` / `setEnabled`,纯函数 + 单例 daemon 装钉);`lib/refresh-log.ts` 新增(append + rotate 90d + gzip > 1MB);`lib/repo-store.ts:refreshMeta()` 扩展(沿用 — 同时写 readme);`server/actions/refresh-stale-repos.ts:refreshStaleReposAction()` 新增(admin middleware 鉴权 + 调用 daemon 共享 `refreshOne`);`app/admin/refresh/page.tsx` 新增 admin "数据刷新" 区块 / 路由(状态卡 + viewer + 手动 trigger + daemon 状态);`app/repos/[slug]/page.tsx` 加 "上次刷新" + ⚠️ 横幅(沿用);`instrumentation.ts` 注册 daemon 启动(防 edge 误启);`data/config.json` / `$USER_ROOT/config.json`(via IF-18-01)增加 `autoRefresh: true | false` 与 `refreshThresholdDays: number` 配置项(env 优先);`docs/README.md` 删除 2026-07-17 flesh 计划的 "cron 配置 onboarding 段"(无外部 cron 了)。具体 UC/IF 见 tasks.md UC-01-04 升级 + IF-25-01 / IF-25-02 / IF-25-03。

**优化升级(v2,2026-08-15 flesh)**:
- [ ] **deprecated**: `lib/refresh-scheduler.ts` 进程内 daemon 删除;改走 [DA-44 浏览器 setInterval OR GitHub Action cron 二选一](./add.md) + [IF-28-06 浏览器刷新调度器](./tasks.md)
- [ ] `CURIO_AUTO_REFRESH=off` env 在静态部署中无意义;Settings 显式 toggle 替代
- [ ] `$USER_ROOT/refresh-log.jsonl` 移到 `.gh-curio/refresh-log.jsonl`(同 [DA-15 v2 升级](./add.md));UI viewer 同款迁移;走 IF-28-02 Contents API append 模式

#### DA-23: 派系 A 整页单滚动 layout(IF-01-07,2026-07-18 flesh)

📋 **Context**:v0.6 之前首页 list 容器 + 侧边栏 tag 区域各自用 `max-h-*` + `overflow-y-auto` 形成内嵌滚动条 — repo 一多(>20)就出现两个独立滚动条,既不直观也不符合现代审美(Linear / Vercel Dashboard / Notion 都是整页 1 个滚动条)。问题根因:flex item 默认 `min-height: auto`,父容器用 `max-h` 截断 + `overflow-y-auto` 会让 flex item 撑破父 flex,产生内嵌滚动条,无法根治。

💭 **Decision**:**派系 A — 整页单滚动 + sticky aside**。具体三条:
1. **根 layout 改 flex** — `app/page.tsx` 根容器 `display: flex; min-height: 100dvh`(全屏高度);主内容区 `flex: 1; min-height: 0; overflow-y: auto`(撑满剩余空间,内部可滚);侧边栏 `position: sticky; top: 0; height: 100dvh; max-height: 100dvh; overflow-y: auto`(默认折叠不滚,4 dim 全展开超 100dvh 才侧边栏内部滚)。
2. **删除 `max-h-*` 限制** — `components/repo-list-table.tsx` / `components/repo-card.tsx` / `components/tag-filter-bar.tsx` 容器去 `max-h-screen` / `max-h-[600px]` 等限制,改用 `min-h-0` 让 flex 自然撑高。
3. **避免 flex item 撑破** — 关键 CSS:`min-height: 0` 给 flex item 允许其父 flex 容器正确计算剩余空间,无 `min-height: 0` 时 flex item 默认 min-content 撑破父。

**WHY 派系 A 不 B / C**:
- **不选 B(Sticky 头 + 主区滚动)** — 单文件模式用不到 dashboard 那种多区层级;B 适合"顶部 + 主体 + 底部" 3 段式
- **不选 C(虚拟滚动 react-virtuoso)** — 当前 1000+ repo 用户少,虚拟滚动引入 ~10KB 包 + 测试复杂度,过早优化;**优化升级 项预留**未来真正到性能瓶颈再加

**具体改造**(IF-01-07 子任务):
1. `app/page.tsx` 根 layout → flex + 100dvh + min-h-0
2. `components/repo-list-table.tsx` 容器去 `max-h-*` → `flex-1 min-h-0 overflow-y-auto`
3. `components/repo-card.tsx` 卡片网格容器同上
4. `components/tag-filter-bar.tsx` 侧边栏 sticky + 默认折叠(避免 4 dim 全平铺 100dvh 不够用)
5. `app/repos/[slug]/page.tsx` 详情页主区同 1-3(README 渲染 + 笔记区独立 Suspense 包装)

> **不选** window-level `document.body.style.overflow = 'hidden'` 这种 dirty hack — 锁定 body 滚动会同时锁住 sticky 元素,破坏 UX。
>
> **不选** `position: fixed` 全屏 aside — 占用 layout 流,屏幕宽度被永久切分,无响应式断点。

#### DA-24: 视图存储双源 admin server / user localStorage(UC-05-04,2026-07-18 flesh)

📋 **Context**:当前视图实现 (`lib/view-store.ts` + `components/saved-views-bar.tsx`) 全部走 server-stored,下拉菜单展示;问题有三:
1. **使用频率高 + 隐藏式 UI** — 视图是高频切换,下拉菜单多 1 次点击,且默认看不到全部视图
2. **admin / user 视图混在一起** — admin 共享视图(所有人可见)与个人视图(隐私)在同一列表无视觉区分
3. **个人视图没必要上服务器** — localStorage 即可;admin 视图保留 server 共享;两者**双源存储**

💭 **Decision**:四要素并列:

1. **双源存储**
   - admin 视图 = server-stored(`lib/view-store.ts` 保留原状,admin 账号共享)
   - user 视图 = localStorage(`lib/local-views.ts` 新增,单浏览器私有)
   - 两源 schema 一致(`SavedView` Zod),前端合并去重(按 id)
2. **UI 同级平铺**(而非折叠区) — `components/views-panel.tsx` 取代下拉,所有视图默认可见;无需点开 dropdown,1 秒找到目标
3. **颜色区分** — admin 视图紫色 brand 高亮(`bg-foreground/90 text-background`);user 视图 default neutral 边框 + 透明背景;视觉一眼区分,避免误用
4. **CRUD 双源独立** — 增/删/改在两源各自工作;admin server action 走原 server path,user 走 localStorage 纯 client;互不污染

**WHY 双源而不是单源**:

- **不选 admin 视图也 localStorage(完全单源)** — 失去「admin 共享视图」语义(多 admin 账号看不到对方定义的视图);当前 `view-store.ts` server path 已经实现且工作,推翻成本高
- **不选 user 视图也 server(完全单源)** — 失去「个人视图隐私」语义(任何有 admin cookie 的人能看到所有用户视图);违反"个人偏好不上服务器"的常识
- **不选"默认 localStorage,可选同步服务器"** — 增加用户理解成本;"私有就是私有,共享就是共享"语义清晰

**WHY 同级平铺而不是折叠区**:

- 视图总数预期 < 30(分类 + 排序 + sort 组合后);平铺视觉负担可承受
- 折叠区需要"拖拽到外部"或"右键 pin"等操作,UX 复杂
- 用户明确选择"默认全部平铺"

**Consequences**:

- ✅ 高频切换 UX 提升 — 1 秒找到目标(展开式平铺)vs 多次点击(下拉)
- ✅ 视觉一眼区分 — admin / user 不混淆
- ✅ 隐私分层 — admin 共享 / user 私有互不污染
- ✅ 旧 `view-store.ts` server path 不推翻 — admin 视图零成本迁移
- ⚠️ localStorage 容量限制(~5MB,远超视图 schema 实际大小,可忽略)
- ⚠️ 跨浏览器 / 跨设备 user 视图不同步 — 接受为代价(隐私换同步)
- ⚠️ 旧 dropdown 完全替换 — 一次迁移成本(无 backward compat,单用户应用)

> **不选** IndexedDB 替代 localStorage — 视图数据小(<1KB/条),localStorage 足够;IndexedDB 引入异步 API 复杂度,不值
>
> **不选** 拖拽排序(放优化升级段) — v1 先平铺固定顺序;后续按使用频率重排
>
> **不选** 视图"外部/折叠区"分组 — 用户选全部平铺;折叠区是 polish 候选,不当 v1 必备
>
> **关联条目**:`lib/local-views.ts` 新增(纯 client);`components/saved-views-bar.tsx` → `components/views-panel.tsx` 重构;`app/page.tsx` 调用方读双源并去重;旧 dropdown 移除。具体 UC/IF 见 tasks.md UC-05-04 / IF-04-13。

#### DA-25: 用户级 config override(UC-15-01 / IF-18-01,2026-07-20 flesh)

📋 **Context**:当前 `lib/admin-config.ts:setUiVisibilityField()` + `restoreUiVisibilityDefaults()` 写 `configAbsolutePath()` = `$ROOT/data/config.json`(源码仓库 git 入库的文件),问题有二:
1. **`git pull` 升级打翻用户改动** — 用户在 UI 改 uiVisibility / defaultSort / columnsVisible,落源码仓库文件;升级时 `data/config.json` 是 git-tracked,源码版本可能改默认值,用户改动被覆盖
2. **admin 写污染源码仓库** — 写路径触达 git-tracked 文件,即便是单人项目也制造「工作树不干净」噪音,违反根目录「用户数据上 USER_ROOT / 静态资源在 ROOT」分隔原则

`lib/user-config.ts:loadUserConfig()` + `saveUserConfig()` 已经为 `UserConfig`(locale / theme)实现 USER_ROOT 覆盖机制,但 `AppConfig`(uiVisibility / defaultSort / columnsVisible)还没走同款覆盖。

💭 **Decision**:**四要素并列**:

1. **路径分级**
   - `$ROOT/data/config.json`(git) → **shipped default**,只读
   - `$USER_ROOT/config.json`(gitignored) → **user override**,读写
   - 二者 schema **一致**(`ConfigSchema` 同一份,Zod 严格校验)
2. **写路径切到 USER_ROOT**
   - `lib/admin-config.ts:setUiVisibilityField()` + `restoreUiVisibilityDefaults()` 改用 `userConfigAbsolutePath()`
   - 原子写 + `withFileLock` 不变(`atomicWrite` + `withFileLock` 整套复用)
3. **读链合并**
   - 新增 `loadEffectiveConfig()` 纯函数,读链 `USER_ROOT/config.json` 优先 → `$ROOT/data/config.json` fallback → `DEFAULT_CONFIG`(若两者都无)
   - 多缺失 key 逐 key 回退,不抛错(`UserConfig` 现成模式可镜像)
4. **`lib/config.ts:loadConfig()` 保持向后兼容**
   - 内部调 `loadEffectiveConfig()`,对外 API 不变
   - `app/layout.tsx` / `lib/ui-visibility.ts` / 各 Server Action 不动

**WHY 改造而不是另起一套**:

- **不选 ENV var 单独指定 override path**(DA-25 候选 B) — 用户体验割裂(改配置要走环境变量,不是 UI 一键);失去 atomicWrite + 文件锁 + mtime 缓存的成熟链路
- **不选完全移除 `$ROOT/data/config.json` 单 USER_ROOT**(DA-25 候选 C) — 失去 shipped default 单源;升版时 hot-load 复杂(用户已改的不被覆盖,但 ROOT 中新加的默认 key 怎么到 USER_ROOT?)
- **不选「user 改也走 git」**(理论上单人项目可) — 仍是污染工作树噪音,且 `data/config.json` 是已 push 的种子文件不能任意改

**Consequences**:

- ✅ 升级 `git pull` 不丢用户改动 — USER_ROOT 文件以 user 优先,ROOT 默认更新只对缺 key 项生效
- ✅ admin 写不污染源码仓库 — `git status` 干净
- ✅ 复用 IF-10-07 成熟链路 — atomicWrite + mtime cache + 文件锁 + Zod 校验,**不重写**
- ✅ `lib/config.ts` API 不变,所有现有调用方零改动
- ⚠️ 现有 `lib/__tests__/config.test.ts` / `lib/__tests__/admin-config.test.ts` 需改造 — 从「单文件测试」改为「USER_ROOT + ROOT 双文件场景」(预期测试覆盖率提升,不是回归)
- ⚠️ 首次升级迁移 — 老用户的 `data/config.json` 已有改动,「首次启动时若 USER_ROOT 文件不存在,以 ROOT 默认初始化」语义保持平滑(老用户什么也不发生,因为 USER_ROOT 文件原本也没人写;新行为对他们透明)

> **不选** 拆 `config.json` 为 `app-config.json`(UI / sort 等)+ `user-config.json`(locale / theme)— schema 不同,代码两份;当前 `lib/user-config.ts` 的 `UserConfig` 与 `lib/config.ts` 的 `AppConfig` schema 分离是历史正确决策,**合并** 比 **拆分** 风险高
>
> **关联条目**:`lib/config.ts:loadConfig()` 改用 `loadEffectiveConfig()`(新增);`lib/admin-config.ts` 写路径切到 `userConfigAbsolutePath()`;`lib/__tests__/config.test.ts` + `lib/__tests__/admin-config.test.ts` 测试场景更新。具体 UC/IF 见 tasks.md UC-15-01 / IF-18-01。

✅ 通过 30 秒测试:打开 50+ repo 的首页,侧边栏 dim 全部展开,主列表区滚动条上下移动,侧边栏同时 sticky 不动;缩窗到 mobile 时 aside 自动隐藏(后续 IF-05-02 mobile 适配接续)。

#### DA-26: task 语义扩容为「功能/能力类型」+ office 归 task(UC-14-05,2026-07-21 flesh)

📋 **Context**:DA-20 §3 把 `task` 锚定为 "AI / ML 能力类型",10 个顶层全是模型管线能力(understanding / ocr / generation / transformation / retrieval / reasoning / embedding / finetuning / inference / eval)。但 `shape` 已进"工具时代"(含 agent / skill / mcp / cli),这类工具的**功能**——如"信息收集""网络文章分析""生成 PPT/slides"——既非模型能力(`task` 装不下),又非应用领域(`domain` = finance / healthcare 那种行业),4 维里无处安放。副作用:用户被迫把 `office` / `office/slides` 硬塞进 `domain`(名实不符——"做文档"是功能不是领域),印证 `domain` 在错误地兜底 function-类概念。

💭 **Decision**:

1. **task 语义锚扩容** —— 从 "AI / ML 能力类型" 扩为 **"软件提供的功能 / 能力类型"**(涵盖 AI 模型能力 **+** agent / skill / mcp / cli 工具功能)。**supersedes DA-20 §3 的 task 锚**。
2. **重构为 4 大类 + 2 级**:当前 model task 全部下沉为 2 级,新增 4 个功能群作 1 级 —— `content`(内容处理)/ `knowledge`(信息与知识)/ `mlops`(模型工程)/ `automation`(自动化编排);新增 `content/analysis`(文章分析)、`knowledge/collection`(信息收集)、`automation/*` 给工具功能落点。
3. **删 modality-冗余子级** —— `generation/image|video|audio`、`ocr` 的图像属性等由 `modality` 表达,`task` 不再重复细分(消除 task×modality 冗余;这也是保留只到 2 级的另一动因)。
4. **office 归 task** —— `office` / `office/slides` 从 `domain`(用户 taxonomy)移除,改打 `task=content/document`;`domain` 收紧回**纯应用领域**,不再兜底 function-类概念。
5. **断骨重生** —— 旧 task slug(understanding / finetuning …)失效靠重打,沿用 DA-20 §5 策略,不写迁移脚本。

**Consequences**:

- ✅ **工具型 repo 有 task 落点** —— skill / agent 的功能(信息收集 → `knowledge/collection`、文章分析 → `content/analysis`、PPT 生成 → `content/document`)不再无处可挂
- ✅ **消除 task×modality 冗余** —— image / video / audio 交给 `modality`,`task` 只表达"做什么"
- ✅ **domain 语义纯净** —— 只表达"在哪用 / 为谁用",不再收 function-类
- ⚠️ **断骨重生** —— 旧 task 标(understanding / generation / finetuning …)失效,需手动重打
- ⚠️ **dependency 同步** —— `data/taxonomy.yml` 里 `dim: task, values: [understanding, ocr]` 规则改为 `[content/understanding, content/ocr]`

> **不选** 新增第 5 维("功能"维)—— 4 维是闭集(CLAUDE.md 约束),且"功能"本就是 task 的应有之义,扩容语义锚比加维更内聚
> **不选** 把工具功能塞 domain —— domain = 应用领域,功能塞进去就是 office/slides 那种名实不符
>
> **关联条目**:`data/taxonomy.yml` task 段重写(4 大类 + 17 小类)+ dependency task 引用同步;`$USER_ROOT/taxonomy.yml` 删 office/*。具体见 tasks.md UC-14-05。

#### DA-27: tag 对账清理机制(D 检测 + A 面板 + C LLM 重打标,手动触发)(UC-16-01,2026-07-21 flesh)

📋 **Context**:taxonomy 是活的(本轮就把 domain 60→15、task 全重构),但 `lib/frontmatter.ts:TagBucketsSchema` 把 repo tag 存为 `z.array(z.string())`,**不校验 taxonomy**。后果:slug 从 taxonomy 移除/改名后,repo 上的旧 slug 被**静默保留** → 渲染成无 displayName / 无颜色的 orphan chip,且与新 slug 的筛选不匹配(旧 `understanding` 不匹配新 `model/understanding`)。当前无任何检测或修复机制。

💭 **Decision**:**D + A + C 组合,手动触发,不做 alias 表**:

1. **D 检测** —— `findOrphanTags(tags, known)` 纯函数(**读时计算,不改 `TagBucketsSchema`、不落盘标记**,保持 IF-01-02 field ownership 契约);加载期派生 `hasOrphanTags` 供 UI 警示 chip + 「仅看含失效 tag」筛选。
2. **A 面板** —— admin gated 维护页 + `reconcileTagsAction`,扫全库按 orphan slug 聚合(`slug: N repos`),每 slug 三动作:**删除 / 映射到现存 slug / 重打标**。
3. **C 重打标** —— 复用 IF-17-01 `batchAutoTagAction` / re-suggest:orphan repo 清失效维后按当前 taxonomy 重打。
4. **手动触发** —— 不做「保存 taxonomy 即自动 reconcile」:删 tag 是破坏性动作,自动化风险高,且 taxonomy 编辑中间态可能误删;单用户低频,手动 + D 的加载标记提醒足够。
5. **不做 alias / renamedFrom 表** —— 映射为面板内一次性手工动作;维护 alias 条目成本 > 单用户偶发 rename 收益(与 DA-20 §5「原则优先 snapshot / 断骨重生」一致)。

**Consequences**:

- ✅ taxonomy 演进后可一键盘点 + 修复,repo 分类不漂移
- ✅ **检测零副作用** —— 读时计算,不动 schema / frontmatter,不破坏 IF-01-02 field ownership
- ✅ 复用 IF-17-01 LLM 管线,不新增 LLM 机制
- ⚠️ 手动触发 = 用户得记得跑(靠 D 的加载期标记做提醒兜底)
- ⚠️ 「映射」不持久化,同一 rename 反复出现需重复手工映射(接受:单用户低频)
- ⚠️ 当前一次跑完整批可能写入与 LLM 误判同时放大:升级为**批量纠错** + 共用审核队列,逐个动作(删除 / 映射 / 重新标注 / 跳过)经管理员确认后再落盘(UC-16-01 + IF-19-02,2026-07-25 flesh)
- ✅ 共用审核队列扩为**批量标注 / 批量纠错 / 批量复核三来源**(2026-07-27 flesh):候选扫描后以 repo slug 去重,把 `reviewStatus` 待复核、`llmNeedsReview`、orphan / 错误 tag 等命中原因聚合成一个 repo 级审核项;队列外壳只消费归一后的审核项,来源负责候选条件与可执行动作。确认通过可将 `reviewStatus` 设为已复核并清除 `llmNeedsReview`,但标签异常是事实性阻塞,必须先走 IF-19-02 删除 / 映射 / 重新标注,不能被“通过”直接清除
- ⚠️ 多来源归一要求状态转换保持显式:跳过不写盘、关闭不持久化队列;同一 repo 命中多个原因时只处理一次,避免重复 LLM 请求与相互覆盖
- ⚠️ 2026-08-05 flesh scope 扩:本 ADR 原始口径仅覆盖 **orphan**(slug 已从 taxonomy 移除);本次 flesh 扩为 **tag doctor** 统一入口,新增 **misbucketed**(slug 在 taxonomy 中存在但放在错 bucket,例 `s-sdk/workflow` 出现在 `task` 桶)类别,与 orphan 走同一 scan/preview/apply 闭环 — misbucketed 走纯函数 `rebucketTags()` 自动检测,`fixMisbucketedTagsAction` 一键 apply(无 per-row 决策);UI 合并到 `/admin/tags/reconcile` 的 Tag Doctor 主面板 + 2 子 section(Misbucketed 一键应用 / Orphan 逐个决策);底层 server actions 复用(`fixMisbucketedTagsAction` + `reconcileTagsAction` + `reSuggestTagsAction`);`runTagDoctorScan()` 在 UI 层聚合多类别输出到 `TagDoctorReport`(`categories: { misbucketed: Issue[], orphan: Issue[] }`);变量 / 类型以 `tagDoctor` 为后缀(TagDoctorReport / TagDoctorIssueCategory / runTagDoctorScan);zh UI 仍 "tag 体检" / en UI "Tag Doctor";新类别(未来:slug 已 deprecated、dim conflict)走 `TagDoctorIssueCategory` 枚举 + `addCategory()` 扩展点,只写 detection 纯函数 + 一个 action,UI 自动出现新子 section,无需新增 panel

> **不选** B(taxonomy 内置 alias/renamedFrom 自动迁移)—— 声明式虽 rename-safe,但要长期维护映射条目;单用户 + 断骨重生哲学下 ROI 低
> **不选** 保存 taxonomy 即自动 reconcile —— 破坏性动作自动化风险高,编辑中间态可能误删
>
> **关联条目**:`lib/tag-reconcile.ts:findOrphanTags`(IF-19-01);`server/actions:reconcileTagsAction`(IF-19-02);重打标复用 IF-17-01。具体见 tasks.md UC-16-01。

#### DA-37: 纯前端 SPA 部署模型(UC-23-01..08,2026-08-15 flesh)

📋 **Context**:v0.x 单进程 Next.js + 本地 fs 模型下,部署需要 Node.js runtime + 持久 volume + DBA + 反代 + TLS 证书,运维成本与个人项目定位不匹配;GitHub Pages 静态托管完全不能用(`$USER_ROOT` fs 写、Server Actions、长跑 daemon 都不兼容)。用户希望把 gh-curio 重构为"纯前端 SPA,直接部署到 GitHub Pages,所有数据进入用户自己的 GitHub 仓库",实现零 Node 运行时 + $0 部署成本 + 跨设备天然同步。

💭 **Decision**:**静态 SPA(GitHub Pages)+ 1 个 serverless OAuth 代理函数(Cloudflare Worker / Vercel Function)**:

- **SPA**:Next.js 15 `output: 'export'` 模式,`next.config.mjs` 加 `output: 'export'` + `images.unoptimized: true`;删除 `server/actions/*` 整目录(写边界下放 IF-28-02);删除 `app/api/*` mutate 路由(SSE / admin / backup / cron 全部删除);删除 `middleware.ts`(无 server 来验证 HMAC cookie);保留 `app/icon.tsx` / `app/apple-icon.tsx`(Next.js 静态生成仍支持,UC-22-01 不受影响)
- **OAuth 代理函数**(IF-28-08):**唯一**非静态组件;`POST /api/oauth/exchange` 接受 `{ code, code_verifier }` → 用 `GITHUB_CLIENT_SECRET` 换 `access_token` → 返回 JSON;env 持 `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` / `ALLOWED_ORIGIN`(CORS 白名单);`POST /api/llm-proxy` 同模式,仅 OpenAI / Custom LLM 因 CORS 兜底用(IF-28-04 + DA-43);Cloudflare Worker / Vercel Function 二选一,5 分钟 deploy
- **数据存储**:100% 在用户 GitHub repo 的 `repos/` + `tags/` + `.gh-curio/{audit,refresh-log,feed.xml}/` + `taxonomy.yml` + `config.json`;Contents API 直连(DA-39),SHA-compare + 409-retry 实现乐观并发(DA-40 + IF-28-02)
- **跨 tab 同步**:BroadcastChannel + localStorage `storage` 事件 fallback(DA-41 + IF-28-05),取代 SSE / chokidar(DA-11 deprecated)
- **LLM 调用**:浏览器原生 `fetch`;Anthropic 直连(DA-42,`anthropic-dangerous-direct-browser-access: true`);OpenAI / Custom 经 LLM proxy
- **API key + token 存储**:`localStorage['gh-curio.token']` / `localStorage['gh-curio.llm.<provider>.apiKey']` / `localStorage['gh-curio.target']`

**Consequences**:

- ✅ 部署成本 = $0(GitHub Pages 公开 repo 免费 + Cloudflare Worker 免费额度 100k req/天);无需运维 Node 进程;DBA / 反代 / TLS 证书全免;备份 = 用户自己 `git push`;多设备同步天然解决(同 git repo);RSS feed.xml 可静态托管
- ✅ `lib/repo-store.ts` / `lib/tag-store.ts` / `lib/taxonomy.ts` 整层替换为 `lib/git-store/`(IF-28-02 / IF-28-03);字段归属契约(DA-6)灵魂约束保留,只是落地点从 fs 切到 git(详见 prd.md §5.3)
- ✅ GitHub App + 1 个 OAuth proxy = 标准化部署模式;OAuth App 注册成本 = 开发者侧一次性(`docs/github-app-permissions.md` 文档化)
- ⚠️ OAuth code exchange 必须有 server component(用户接受此 trade-off,R-8 风险:Worker 宕机 = SPA 完全不可用);OpenAI / Custom LLM 因 CORS 必须经 proxy(R-6:多 1 个 serverless 部署成本;`LLM_PROXY_ENABLED` env 可关);进程内 daemon(IF-25-01)消失,刷新调度降级到客户端 setInterval 或 GitHub Action cron(DA-44);Next.js 15 部分特性(`runtime='edge'` 的 `app/icon.tsx` 仍支持,Server Actions / `revalidatePath` 删除)
- ⚠️ OAuth scope 必须含 `contents:write` + `metadata:read`(`IF-28-09` 启动校验);用户撤销权限后 SPA 进入只读态,UI 显式提示
- ⚠️ v0.x → v2 数据迁移需 F-13 Settings 数据迁移向导(Backlog);v0.x 用户 tar.gz 备份 → 序列化 commits → push 到新 repo 一次性迁移

**不选** 完全纯静态(GitHub Pages + 无 server)
—— OAuth code → token 兑换必须 server-side 持 `client_secret`;完全无 server 不可行,1 个 Worker 是最小代价
**不选** Vercel Functions / Netlify Functions / Cloudflare Pages Functions
—— 部署选项各异;Cloudflare Worker 是当前最便宜 + 最快 + 全球 CDN 部署最简单的选项;用户可视偏好替换

> **关联条目**:`tasks.md UC-23-01..08`(6 条 User Case);`tasks.md IF-28-01..09`(8 条 Inner Feature);`docs/prd.md §2 G-19/G-20/G-21` + §4 UC-V/UC-W/UC-X + §5.1 + §5.3 v2 列;`README.md` Architecture v2 + Deploy 段。

#### DA-38: GitHub App OAuth over PAT(UC-23-01,2026-08-15 flesh)

📋 **Context**:v0.x 用户认证通过 `.env` 配 `GITHUB_TOKEN`(PAT,Personal Access Token);PAT 缺点:① 用户必须手动在 GitHub settings 生成 + 复制粘贴;② token 过期用户感知不到(易静默失效);③ PAT 默认是 `repo` 全权限过度授权,OAuth 模型下可申请 `contents:write` 最小权限;④ 一 PAT 一 repo 烦,GitHub App install 一次多 repo。v2 决定用 GitHub App + OAuth 替代 PAT。

💭 **Decision**:**GitHub App + OAuth 跳转授权**,用户点按钮跳转授权,无需复制粘贴 token:

- **GitHub App 注册**(开发者侧一次性):Homepage URL = `https://<user>.github.io/gh-curio`,Callback URL = `https://<user>.github.io/gh-curio/oauth/callback`,Permissions = `Contents` Read & write + `Metadata` Read-only
- **OAuth flow**:PKCE(IF-28-01)+ state 防 CSRF;`github.com/login/oauth/authorize?client_id=...&scope=repo,read:user&state=...&code_challenge=...` → 用户授权 → callback `?code=...&state=...` → 调 `/api/oauth/exchange` 换 token → 写 localStorage
- **Token 生命周期**:access_token + refresh_token;access_token 过期前 5 分钟自动 refresh(IF-28-01 `refresh.ts`);GitHub App 比 PAT 优势在:用户授权一次,token 自动续期
- **scope 最小化**:`contents:write`(写仓库)+ `metadata:read`(读 repo 元数据)+ `read:user`(获取当前 GitHub 用户身份判定 admin);无 `admin:org` / `delete_repo` 等危险 scope

**Consequences**:

- ✅ UX:用户点按钮跳转授权,无需复制 token 粘贴
- ✅ 生命周期:GitHub App 自动 refresh token,PAT 过期用户感知不到
- ✅ 权限最小化:GitHub App 只申请 `contents:write` + `metadata:read`,PAT 默认是 `repo` 全权限过度授权
- ✅ install 一次多 repo,PAT 一 repo 一 token 烦
- ✅ `anthropic-dangerous-direct-browser-access` 风格的安全披露可在 GitHub App 设置页托管,无需 README 警告
- ⚠️ GitHub App 注册需要 GitHub Org owner(开发者侧一次性成本;F-13 README 文档化)
- ⚠️ 用户侧多一步「Install GitHub App」在 first run(可接受)
- ⚠️ 某些企业环境禁用第三方 GitHub App,fallback 路径留 PAT(F-9 PAT fallback,Backlog)
- ⚠️ OAuth scope 必须包含完整,启动校验 token scope,缺 `repo` 提示重新授权

**不选** GitHub OAuth App(非 GitHub App)
—— OAuth App 与 GitHub App 区别:GitHub App 可安装到 org 多个 repo + 细粒度权限 + 用 installation token;OAuth App 必须每 repo 单独授权;v2 多 repo 需求下 GitHub App 更合适
**不选** 设备流(Device Flow)
—— 设备流仍需 server 端做 token exchange,与 OAuth 一样需 Worker;用户必须另开设备输入 code,UX 比 OAuth 跳转差

> **关联条目**:`tasks.md UC-23-01`(User Case);`tasks.md IF-28-01 / IF-28-08`(Inner Feature);`docs/prd.md §4 UC-V 首次访问与 OAuth onboarding 场景`。

#### DA-39: 浏览器 Octokit for Contents API — 零数据路径代理(IF-28-02 / IF-28-03,2026-08-15 flesh)

📋 **Context**:v0.x 模型下,所有数据读写通过 server-side `lib/repo-store.ts` + `lib/tag-store.ts` 经 server actions 调到 Node fs;v2 模型下,无 server runtime,数据读写必须在浏览器里完成。需要决定:Contents API 调用是浏览器直连 vs 全经 OAuth proxy。

💭 **Decision**:**浏览器直连 GitHub Contents API**,OAuth 代理函数**只**做 code exchange + LLM proxy,**不**做 Contents API proxy:

- **Octokit browser bundle**:`@octokit/rest` 21.x 支持 browser export;浏览器直接 import 即可;体积 ~50KB gzip,可接受
- **直连安全性**:token 直接出现在浏览器 `localStorage` + network panel(用户责任,与 v0 「用户数据自己控制」一致)
- **OAuth 代理函数职责单一**:只做 OAuth code exchange(IF-28-08)+ LLM proxy(IF-28-04 因 CORS 兜底);**不**做 Contents API proxy = 部署最简 + 延迟最低

**Consequences**:

- ✅ Contents API 在浏览器直接调无 CORS 限制(GitHub API 默认允许所有 Origin)
- ✅ 零额外网络跳 = 延迟最低(直连 GitHub)
- ✅ 代理函数职责单一 = 部署最简 + 维护简单
- ✅ `lib/git-store/contents.ts` 等纯函数可独立 unit test,无需 mock server
- ⚠️ GitHub token 直接暴露在浏览器 `localStorage`(用户责任);浏览器 DevTools 可读 → 不在共享机器上登录
- ⚠️ Rate limit 60/h(未认证)/ 5000/h(token 认证)在浏览器直接命中,无服务端集中缓存 = 多 tab 多浏览器并发易触顶(DA-40 + rate limit 处理是 IF-28-02 DOD 6)
- ⚠️ token 过期需自动 refresh(IF-28-01 `refresh.ts`)或重新授权

**不选** 全代理 Contents API
—— 数据量大,代理函数需 streaming + 缓存 + 并发控制 = 部署复杂;GitHub API 本身支持高 QPS,无需 proxy 优化
**不选** Cloudflare Worker 反向代理 GitHub API(只代理读不代理写)
—— 不一致模型增加复杂度;rate limit 仍由 token quota 决定,与是否代理无关

> **关联条目**:`tasks.md IF-28-02`(git store Contents API 包装);`tasks.md IF-28-03`(tag store 包装);`docs/prd.md §5.3 v2 写入路径`。

#### DA-40: 乐观并发:Contents API 409-retry 替代 proper-lockfile(UC-23-04 / IF-28-02,2026-08-15 flesh)

📋 **Context**:v0.x 模型下,文件锁 `proper-lockfile` 5s 超时不重试(DA-3),保证同一文件不会被两个写操作并发破坏。v2 模型下,浏览器无 fs = `proper-lockfile` 物理不可用;需要替代机制。

💭 **Decision**:**乐观并发**走 Contents API 的 `expected_sha` 机制 + 自动 retry 最多 3 次:

- **写入前必读最新 SHA**:`GET /repos/{owner}/{repo}/contents/{path}` 拿 `sha` 字段
- **PUT 时传 `expected_sha`**:`PUT /repos/{owner}/{repo}/contents/{path}` body 含 `sha: <latest>`
- **冲突检测**:server 端 `expected_sha` 与当前不一致 → 返 `409 Conflict` + 当前最新 SHA
- **重试策略**:指数退避 100ms / 300ms / 900ms,最多 3 次;每次重试前读最新 SHA + 与本地 patch 重新合并
- **超过 3 次冲突**:UI 显式提示「请稍后手动重试」,**不留半成品**(info.json 成功 + readme.md 失败时,info.json commit 保留,readme 不出现)

**Consequences**:

- ✅ 浏览器端无 fs = `proper-lockfile` 物理不可用;乐观并发天然适配 git-as-DB 模型
- ✅ Contents API `expected_sha` 缺失 → server 返 409 + current SHA = 天然 compare-and-swap
- ✅ 多 tab / 多浏览器并发天然需要 optimistic locking;不是 pessimistic lock
- ✅ retry 策略简单清晰(3 次指数退避),无死锁风险
- ✅ 字段归属契约(DA-6)继续生效,只是从「文件锁 + atomicWrite」切换为「SHA-compare + 409-retry」
- ⚠️ 极端冲突下(> 3 次)UI 需显示「请稍后手动重试」
- ⚠️ Contents API `expected_sha` 仅在 update 路径(create path 不需要)强制 → 老路径冲突检测能力弱(可以容忍,create path 失败返 422 即可)
- ⚠️ retry 期间用户感知到「慢」(100-900ms + UI 进度条);高并发场景需更长超时

**不选** Pessimistic lock(proper-lockfile 浏览器端实现)
—— IndexedDB 锁 = 复杂 API + 不可靠 + 浏览器间不共享锁;乐观并发简单清晰
**不选** 无并发控制(直接 PUT)
—— 多浏览器同时改同一文件 = 后写覆盖先写,字段归属契约破坏

> **关联条目**:`tasks.md UC-23-04`(User Case);`tasks.md IF-28-02`(Inner Feature);`docs/prd.md §5.3 v2 写入路径`。

#### DA-41: BroadcastChannel 取代 SSE(UC-23-06 / IF-28-05,2026-08-15 flesh)

📋 **Context**:v0.x 模型下,跨 tab 同步走 `lib/fs-watcher.ts`(chokidar)+ `app/api/events/route.ts`(SSE 单向广播)。v2 模型下,SPA 无 Node 进程 = 无 chokidar 可监听 fs = 无 SSE 推送。需要替代机制。

💭 **Decision**:**BroadcastChannel + localStorage `storage` 事件 fallback**:

- **BroadcastChannel('gh-curio')**:W3C 标准,Chrome / Firefox / Safari ≥ 15.4 / Edge 全支持;单实例,关闭 tab 自动清理
- **payload 约束**:≤ 1KB,只传 `{ type, slug, sha, ts }`,正文由接收端重新 `getContent` 拉取
- **fallback**:老 Safari / iframe 嵌套场景 BroadcastChannel 不可用,降级到 `localStorage` `storage` 事件(语义等价但慢一点)
- **message type**:`repo-upserted` / `repo-deleted` / `tag-upserted` / `config-changed`;接收端去重(同 ts + slug 重复消息只处理一次)

**Consequences**:

- ✅ SPA 无 Node 进程 = 无 chokidar;BroadcastChannel API 跨浏览器全支持
- ✅ 同源 tab 间零延迟消息(无 server hop)
- ✅ payload 可控(只传 slug + sha,正文由接收端 re-fetch)
- ✅ 跨浏览器实例同步无解(必须靠 git,这是设计而非缺陷)
- ⚠️ 跨浏览器 / 跨设备同步不实时:必须靠 git commit 触发下次访问 reflect;BroadcastChannel 只在同源 tab 间
- ⚠️ iframe 嵌套场景主 frame 收不到子 frame 消息(已知限制,文档说明)
- ⚠️ 老 Safari < 15.4 缺 BroadcastChannel,降级到 `storage` 事件

**不选** WebSocket / SSE 浏览器→浏览器
—— WebSocket 需要 server;SSE 同样;纯静态下不可行
**不选** `localStorage` `storage` 事件单通道
—— 跨 frame 兼容性差(同 tab 内跨 iframe 不可达);BroadcastChannel 优先 + fallback 模式更优

> **关联条目**:`tasks.md UC-23-06`(User Case);`tasks.md IF-28-05`(Inner Feature);DA-11(chokidar + SSE)deprecated 指针。

#### DA-42: Anthropic `anthropic-dangerous-direct-browser-access` 直连(UC-23-05 / IF-28-04,2026-08-15 flesh)

📋 **Context**:v0.x 模型下,LLM 调用通过 `@anthropic-ai/sdk` / `openai` Node SDK,server-side 调用。v2 模型下,LLM 必须在浏览器调用,但 OpenAI 拒绝浏览器 CORS,Anthropic 支持浏览器 CORS(需 `anthropic-dangerous-direct-browser-access: true` header)。需决定是否让部分 provider 直连 vs 全部经 LLM proxy。

💭 **Decision**:**Anthropic 浏览器直连**(DA-42);**OpenAI / Custom 走 `/api/llm-proxy`**(IF-28-08):

- **Anthropic 直连**:自动加 `anthropic-dangerous-direct-browser-access: true` request header;`POST https://api.anthropic.com/v1/messages` 浏览器 CORS 通过;key 仅在 `x-api-key` header,绝不进 URL
- **OpenAI / Custom 经 proxy**:`POST https://api.openai.com/v1/chat/completions` CORS 拒绝 → 自动 fallback 到 `/api/llm-proxy`(IF-28-08);body 透传 + Authorization 头透传
- **Custom 端点契约**:OpenAI chat completions API 兼容(zhipu / moonshot / minimax / OpenRouter / 自部署 LiteLLM 等)

**Consequences**:

- ✅ Anthropic 用户零 server 成本:浏览器 fetch 直连,key 完全留本机
- ✅ `anthropic-dangerous-direct-browser-access` 是 Anthropic 官方 CORS 解决方案(2024+ 支持)
- ✅ Anthropic 调用自动加 header,用户无感
- ✅ Custom endpoint 开放生态(国内代理 / 自部署)
- ⚠️ API key 直接出现在浏览器 network panel(用户责任);DevTools 可读 → 不在共享机器上登录
- ⚠️ OpenAI / Custom 必须 deploy `/api/llm-proxy` Worker(多 1 个 serverless 部署成本,R-6)
- ⚠️ header 名拼写风险(`anthropic-dangerous-direct-browser-access` 易拼错;SDK 没内置,需手加,IF-28-04 unit test 覆盖)

**不选** 全部经 LLM proxy(Anthropic 也走)
—— Anthropic 官方支持浏览器 CORS,强制走 proxy = 多 1 跳延迟 + 多 1 个部署成本,且无安全收益
**不选** 强制只用 Anthropic(关掉 OpenAI / Custom)
—— OpenAI 用户量大 + 国内代理 / 自部署模型需求普遍;provider 矩阵(D-43)更开放

> **关联条目**:`tasks.md UC-23-05`(User Case);`tasks.md IF-28-04`(Inner Feature);`docs/prd.md §8 R-6 OpenAI / Custom CORS 限制`。

#### DA-43: LLM provider 矩阵:Anthropic + OpenAI + Custom(UC-23-05 / IF-28-04,2026-08-15 flesh)

📋 **Context**:v0.x 模型下,`lib/llm-provider.ts` 抽象 Anthropic + OpenAI 双 vendor + Fallback(DA-8),env 配 key。v2 模型下,key 从 env 改为 localStorage,需要扩展为支持自定义 OpenAI-compatible endpoint(自部署模型 / 国内代理)。

💭 **Decision**:**Settings 三 provider tab(Anthropic / OpenAI / Custom)**:

- **Anthropic tab**:baseUrl 默认 `https://api.anthropic.com/v1/messages`,model 默认 `claude-haiku-4-5`,key 存 `localStorage['gh-curio.llm.anthropic.apiKey']`;浏览器 fetch 直连(DA-42)
- **OpenAI tab**:baseUrl 默认 `https://api.openai.com/v1/chat/completions`,model 默认 `gpt-4o-mini`,key 存 `localStorage['gh-curio.llm.openai.apiKey']`;CORS 失败自动 fallback 到 `/api/llm-proxy`(IF-28-08)
- **Custom tab**:baseUrl 用户填(Ollama / LiteLLM / OpenRouter / zhipu / moonshot / minimax 等),model 用户填,key 存 `localStorage['gh-curio.llm.custom.apiKey']`;OpenAI-compatible 协议;同 OpenAI CORS fallback 路径
- **统一 interface**:`interface LlmProvider { suggestTags(input): Promise<TagSuggestion> }`;三 provider 共用同一调用契约;切换 provider = Settings tab 切换,无需重启

**Consequences**:

- ✅ Anthropic 是 default(given CORS 直连)
- ✅ OpenAI 用户量大,加之 CORS 限制用 `/api/llm-proxy` 兜底
- ✅ Custom 兼容 OpenAI-compatible 国内代理(zhipu / moonshot / minimax 等),开放生态
- ✅ provider 切换 Settings UI 即时生效,无需重启
- ✅ 三 provider 共用 Zod schema 二次校验(DA-7)+ 友好错误(`lib/friendly-error.ts`)
- ⚠️ Custom 端点契约 = OpenAI chat completions API(用户必须确认其 endpoint 兼容)
- ⚠️ 用户需自管多套 key(按 provider 独立)
- ⚠️ Settings UI 复杂度 +1(tab 切换)

**不选** 单 provider(仅 Anthropic)
—— OpenAI 用户量大;国内代理 / 自部署模型需求普遍;provider 矩阵开放生态
**不选** 4+ providers(加 Mistral / Cohere / Gemini)
—— 首期覆盖最主流三家;Custom tab 已兼容 OpenAI-compatible;后续按需求加

> **关联条目**:`tasks.md UC-23-05`(User Case);`tasks.md IF-28-04`(Inner Feature);DA-8(原 Anthropic + OpenAI 双 vendor)升级指针。

#### DA-44: 刷新调度:浏览器 setInterval OR GitHub Action cron — Settings 二选一(IF-28-06,2026-08-15 flesh)

📋 **Context**:v0.x 模型下,`lib/refresh-scheduler.ts` 进程内 `setTimeout` 动态间隔 daemon(DA-22,2026-08-05 重写),`instrumentation.ts` 注册并 `NEXT_RUNTIME === 'nodejs'` 二次确认。v2 模型下,无 Node 进程 = daemon 物理不可行。需要替代机制,且需满足「即使浏览器没开也希望 24/7 自动刷」的用户诉求。

💭 **Decision**:**Settings 提供 `browser` / `github-action` 二选一**,默认 `browser`:

- **browser 模式(默认)**:浏览器 `setInterval` 每 N 分钟(默认 60)扫 Contents API `list /repos/.../contents/repos` → 对每个子目录读 `info.json.fetchedAt` → 过滤 stale → 走 IF-28-02 refresh。tab 关闭即停,简单零配置
- **github-action 模式**:用户提供现成 `.github/workflows/refresh.yml`(F-8 Backlog 模板化),按 cron 周期 commit 触发刷新;SPA 读最新 `.gh-curio/refresh-log.jsonl` 展示历史;适合「24/7 自动刷,即使浏览器没开」场景
- **DA-22 进程内 daemon 彻底废弃**;`lib/refresh-scheduler.ts` 删除;`CURIO_AUTO_REFRESH=off` env 在静态部署中无意义;Settings 显式 toggle 替代;`$USER_ROOT/refresh-log.jsonl` → `.gh-curio/refresh-log.jsonl`(同 DA-15)

**Consequences**:

- ✅ 浏览器模式简单(默认),dev 期零配置
- ✅ GitHub Action 模式适合「我想要 24/7 自动刷」的用户
- ✅ 两种模式互斥,默认 `browser`,可切换;不强制 commit `.github/workflows/refresh.yml` 到 gh-curio 仓库(它是用户仓库,模板化提供,F-8)
- ✅ 进程内 daemon(DA-22)彻底废弃,无残留
- ⚠️ 浏览器模式 tab 关闭即停(Settings 显示警告,提示用户「想要 24/7 自动请用 github-action 模式」)
- ⚠️ GitHub Action 模式需用户自己写 YAML(F-8 模板提供 + README 引导)
- ⚠️ 浏览器模式下首次访问页面 trigger setInterval,延迟最长 60 分钟;用户手动 trigger 走「Refresh All Stale Now」按钮兜底

**不选** 强制 GitHub Action cron(不用浏览器 setInterval)
—— Dev 体验差(必须先配 YAML);多数用户浏览器模式够用
**不选** Service Worker 强制后台调度
—— SW 在浏览器后台运行能力受限(Browser vendor 限制);F-10 SW 后台调度器是 Backlog 优化项

> **关联条目**:`tasks.md IF-28-06`(Inner Feature);`tasks.md UC-01-04 升级 + DA-22 v2 视角 deprecated 指针`;F-8 / F-10 Backlog。

### 7.4 未走的路（Roads Not Taken）⭐

| 没做的事                                           | 同类项目通常会做      | **WHY 没做**                                                             |
| -------------------------------------------------- | --------------------- | ------------------------------------------------------------------------ |
| **没用 LangChain / LangGraph**                     | 几乎所有 AI 应用都用  | "读 README → 返回 JSON"单次流程；框架抽象层 = bug 面 + 学习成本          |
| **没用向量数据库（Pinecone / Qdrant / pgvector）** | AI 项目标配           | 当前是"分类标签"（闭集枚举）不是"语义检索"；向量检索 5k repos 内用不上   |
| **没用 SQLite**                                    | 想"个人 + 文件"妥协派 | SQLite 是二进制 vs MD 是文本 = git diff 友好性差 + schema 升级需双源同步 |
| **没用 OAuth / SSO**                               | Web 应用标配          | 单用户场景；`CURIO_ADMIN_TOKEN` 30 行代码搞定                            |
| **没用 Docker / docker-compose 作为默认 deploy**   | 部署标配              | 单用户本地应用，容器化属增加摩擦；IF-08-05 写了 Dockerfile + compose 作为可选 self-host 路径（`docker compose up -d`） |
| **没用 LangSmith / Helicone 等 LLM observability** | AI 项目标配           | 已自写 pino + tracer + W3C trace_id；接 OTel Collector 已够              |
| **没用 tRPC / GraphQL**                            | 类型安全 API 标配     | Server Action 本身就是 typed RPC                                         |
| **没用 React Query / SWR**                         | 客户端状态管理标配    | RSC 直接拿数据；写操作 Server Action 后 `revalidatePath` 即重渲染        |

### 7.5 失败模式（Failure Modes）

| 触发条件                                     | 后果                                                  | 当前防御                                                 | **残余风险**                                |
| -------------------------------------------- | ----------------------------------------------------- | -------------------------------------------------------- | ------------------------------------------- |
| **数据量 10k+ repos**                        | `listRepos` 全文件扫描 + frontmatter parse = 几秒启动 | 无                                                       | 需引入索引（SQLite / sled）                 |
| **GitHub rename**                            | 本地 slug 与 GitHub 不一致                            | `refreshMeta` 检测 + `fs.rename` + 改 frontmatter        | rename 后 link 失效（relatedRepos 用 slug） |
| **用户同时在 2 个设备**                      | 同一文件双写 → 锁冲突                                 | `CURIO_USER_DIR` 同步需用户自管                          | 跨设备无原子性                              |
| **LLM provider 全挂**                        | 所有 suggestTags 失败                                 | Fallback vendor；fallback 也挂则 `reason: 'no-provider'` | 用户无法感知"今天 AI 全瘫"                  |
| **坏 frontmatter 文件**                      | 列表加载异常                                          | skip + warn                                              | 用户需手动 `cat` + 修                       |
| **`tmp` 与 target 跨 fs**（如 bind mount）   | `rename` 退化为 copy + delete                         | 无 fs 检查 ⚠️                                            | 极端边缘场景                                |
| **外挂 scraper 改 `info.json` 不通过 store** | 字段归属契约被绕过                                    | 无                                                       | 文档约定 + review                           |
| **用户手动 `rm -rf ~/.gh-curio`**            | 全数据丢失                                            | 无                                                       | README 警告 + git 备份（user 责任）         |

### 7.6 适用边界（When NOT to use this architecture）⭐

诚实地说，**这个架构不适用**的场景：

1. **多用户 / SaaS**——单密码 = 唯一凭证；无 audit log；SSE 单进程订阅；文件锁 single-host。整套架构为单用户本地优化。
2. **协作 / 实时多人**——没有 CRDT / OT / WebSocket 协作；写锁会让多人编辑体验崩坏。
3. **10k+ repos**——`listRepos` 全文件扫描 + parse 会显著变慢；需要迁移到带索引的存储。
4. **离线优先 + 跨设备**——git 同步是手动；冲突解决需用户介入；无自动 merge。
5. **手机 / 平板优先**——RSC + Server Actions 假设桌面浏览器 + Node.js runtime。
6. **企业 / 团队组织**——无 RBAC、无 audit log、无 SSO；个人项目边界明确。

---

## 8. Behavior View — LLM 行为视图（AI 项目专属）

### 8.1 LLM 决策触发链

| 触发器                       | 类型                              | 何时触发                                      | 由谁定义                                                        |
| ---------------------------- | --------------------------------- | --------------------------------------------- | --------------------------------------------------------------- |
| **addRepo**                  | LLM 自主（在 server action 边界） | 用户粘贴 URL 提交表单                         | `server/actions/repos.ts:addRepoAction`                         |
| **reSuggest**                | LLM 自主                          | 用户点"重新建议"按钮                          | `server/actions/repos.ts:reSuggestTagsAction`                   |
| **batchAutoTag**             | LLM 自主（在 server action 边界） | admin 列表页点「批量回填」按钮(仅扫 4 维全空 repo) | `server/actions/repos.ts:batchAutoTagAction`（IF-17-01）        |
| **tag-reconcile 重打标**     | LLM 自主（复用 batchAutoTag）     | admin 在 tag 体检面板选「重打标」动作(仅 orphan repo) | `server/actions:reconcileTagsAction` → `batchAutoTagAction`（IF-19-02 / IF-17-01） |
| **client 显示/隐藏 AI 按钮** | 确定性（无 LLM）                  | UI 渲染时                                     | `lib/llm-status.ts:isLlmEnabled()` 读 `NEXT_PUBLIC_LLM_ENABLED` |
| **错误 fallback**            | 确定性（policy）                  | LLM HTTP 5xx/429/transport                    | `lib/llm-provider.ts:FallbackLlmProvider`                       |

📋 回答 3 个核心问题：

1. **是 hook 还是 LLM 自主？** 全部是**显式触发**——没任何隐式 LLM 调用。"在 server action 边界"意味着 LLM 调用前/后都有强类型检查（Zod schema），LLM 不是黑盒代理。
2. **触发的及时性？** 强保证——每个 trigger 都是同步串行；AddRepo 等 LLM 返回才推进度（loading 态由 UI 渲染）。
3. **触发的完整性？** 双层校验：(a) JSON Schema enum 强制 taxonomy slug 合法；(b) Zod 二次校验数值范围（confidence ∈ [0,1]）+ 字段必填。任何不合规的 LLM 输出 → `dropped` 数组 + UI 显式标记"AI 建议待审"。

### 8.2 提示工程位置图 v2 ⭐(v0.3 实施后)

> v1 时代 prompt 是源码字面值;v0.3 实施 prompt 抽取 + A/B 流量分桶后,prompt 抽到独立目录 + 版本控制 + A/B 流量分桶。本节反映 v2 状态。

| 位置                                            | 内容                                                                                      | 谁会看到                             | 何时看到                  |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------ | ------------------------- |
| `lib/prompts/system.v{N}.md`                    | System prompt 版本化(角色定义 + Process + Rules + 各 dim 定义);改 prompt 不改源码         | LLM(每次 suggestTags 调用)           | 每次                      |
| `lib/prompts/user.ts`                           | `buildUserPrompt` 函数:repo 元数据 + README(前 4000 chars) + taxonomy + dependency rule   | LLM                                  | 每次                      |
| `lib/prompts/__tests__/golden/`                 | 评测用例集:`(repo_input, expected_tags)` 对,N 个;CI 跑 `pnpm eval-prompts` 输出 pass rate | 人(评测时)+ CI                       | PR / 手动                 |
| `lib/llm-provider.ts` 流量分桶                  | 按 `userId` / `cookie` 哈希分桶,50/50 流量分到 `system.v1.md` vs `system.v2.md`           | LLM + 用户可见 chip 显示 prompt 版本 | 每次                      |
| `lib/llm.ts:262` `README_MAX_CHARS = 4000`      | README 截断阈值                                                                           | 控 token                             | 每次                      |
| `lib/llm.ts:270` `MAX_TAGS_IN_PROMPT = 80`      | taxonomy 抽样上限                                                                         | 控 token                             | 每次(taxonomy 增长时触发) |
| `lib/ai-schemas.ts` (72 行)                     | Zod schema + JSON Schema:tag slug + dimension + confidence + rationale                    | LLM (tool/response_format)           | 每次                      |
| `data/taxonomy.yml` + `dependencies:` 段(DA-16) | 闭集 4 维词典 + 维度依赖规则                                                              | LLM(经 buildUserPrompt)              | 每次                      |
| `CLAUDE.md`                                     | 项目操作契约                                                                              | Claude(**不是** LLM tagger)          | session 启动              |
| `docs/PRD/ADD/Tasks`                            | 项目世界观 + 架构 + UC/IF catalog                                                         | 人 + 偶尔被 Claude 读                | 主动                      |
| `next.config.mjs:13`                            | 派生 `NEXT_PUBLIC_LLM_ENABLED`                                                            | 编译时 inline 到 client bundle       | build                     |

**新增 v2 命令**:

| 命令                | 用途                                                           |
| ------------------- | -------------------------------------------------------------- |
| `pnpm eval-prompts` | 跑 golden set 评测,输出 pass rate(per system.v{N}.md)          |
| `pnpm prompts:bump` | 把 system.v{N}.md 复制为 system.v{N+1}.md + 更新 traffic split |
| `pnpm prompts:diff` | 对比 system.v{N}.md vs system.v{N+1}.md,显示变更行             |

📋 **现状(2026-07-14)**:v2 基础设施已落地,`pnpm eval-prompts` 跑通,但 **golden set 仅 10 个用例**——不够覆盖典型 repo 类型(text/vision/multimodal 各 3-4 个)。详见 §10 毛病 3。

### 8.2.1 v1 时代的"纯字面值 prompt"哲学——为何被替换

📋 **灵魂 (v1)**:本项目早期 prompt 是**纯代码字面值**——`SYSTEM_PROMPT` 35 行硬编码在 `lib/llm.ts:519`。

**为什么被替换**(2026-06 实施):

- ❌ 改 prompt = 改源码 + git commit → PR review 主观判断 + 回滚成本高
- ❌ 无 A/B 基础设施 → 不知道新 prompt 是否真比旧 prompt 好
- ❌ 无版本控制 → 多人协作 prompt 改动易冲突

**v2 替换后的代价**:

- ✅ 改 prompt 不用动业务代码,PR review 聚焦"为什么这样改"
- ✅ golden set 评测提供客观指标(pass rate)
- ✅ A/B 流量分桶允许灰度发布
- ⚠️ 新增 `lib/prompts/` 目录 = 项目多一个"非代码资产",新人 onboarding 需知道这是"prompt 文件不是代码"
- ⚠️ golden set 用例扩充是持续工作,不是一次性完成

> 反模式(已修复):v1 时代曾尝试把 prompt 写在 frontmatter 里,导致 frontmatter 解析失败时 LLM 调用直接挂——v2 抽到独立 `.md` 文件避免了这种耦合。

### 8.3 Token 经济

| 设计                                              | 省 token 方式                                                         | 数量级                                |
| ------------------------------------------------- | --------------------------------------------------------------------- | ------------------------------------- |
| README smart-truncate (`README_MAX_CHARS = 4000`) | 首 4000 char + 标记截断；README 全量在 `readme.md` 文件里，需要时再读 | ~10×（vs 完整 README 平均 30-100KB）  |
| Taxonomy 抽样（`MAX_TAGS_IN_PROMPT = 80`）        | 按 dim 比例均匀抽样；超出时标注 `taxonomyTruncated: true` 进日志      | 1.5×（taxonomy > 80 tag 时）          |
| LLM 不缓存（**反**省 token）                      | 7d GitHub cache + 不 cache LLM                                        | model update 立即生效的 trade-off     |
| JSON Schema enum 约束输出                         | 强制 < 100 token 返回值                                               | vs free-form 可达 500+                |
| `topics.slice(0, 20)`                             | 截断 GitHub topics                                                    | 罕见 repo 有 20+ topics               |
| 同步 single call                                  | 无 multi-turn                                                         | 节省 1 round-trip（~1s + 100s token） |
| **`buildSuggestInputForSlug` 懒合成**             | readme 缺失时合 description+topics fallback                           | 防空调用                              |

💭 **WHY 故意不缓存 LLM**：decision 6.1 明确——"LLM 每次重跑"换"model update 立即生效"。`info.json` mtime 是 GitHub 真相源；LLM 输出不缓存。

### 8.4 LLM 自主性 vs 确定性（Autonomy vs Determinism）

| 维度                           | 自主（LLM 决定） | 确定性（代码锁死）                                     | **WHY**                |
| ------------------------------ | ---------------- | ------------------------------------------------------ | ---------------------- |
| **哪个 tag 适合**              | ✅ LLM 选 slug   |                                                        | 读 README 才能判断     |
| **confidence 数值**            | ✅ LLM 给 [0,1]  |                                                        | 需要语义判断           |
| **rationale 文案**             | ✅ LLM 写        |                                                        | 需要读 README 抽信号   |
| **tag 是否在 taxonomy**        |                  | ✅ 强制 enum                                           | 闭集不能"创造"（DA-7） |
| **dimension 分类**             |                  | ✅ enum (`shape` / `modality` / `task` / `domain-app`) | 4 维固定               |
| **是否触发 LLM 调用**          |                  | ✅ `isLlmEnabled()` + UI 显式按钮                      | 用户显式控制           |
| **错误重试**                   |                  | ✅ Fallback 仅 5xx/429/transport                       | 防"掩盖真 bug"         |
| **auth / context-length 错误** |                  | ✅ 立即抛                                              | 不重试错配 key         |
| **schema 不合规输出**          |                  | ✅ drop + warn + 标 `llmNeedsReview`                   | 防污染                 |

💭 **取舍理由**：LLM 自主的部分**严格限定在"语义判断"**（哪个 tag、confidence）；结构化字段（slug、dimension）用 enum 锁死。这种"自主最小化"是 AI 项目安全护栏的核心模式。

### 8.5 多 Agent 协作模式

📋 **本项目无多 Agent 协作**——单 LLM 调用、单线程、串行。

| 层            | 隔离 / 共享                     |
| ------------- | ------------------------------- |
| **会话**      | N/A（无 agent loop）            |
| **token**     | N/A（无 session 概念）          |
| **context**   | 每次调用都重建（无 carry-over） |
| **DB / 文件** | 共享 `$USER_ROOT`（写锁保护）   |
| **状态**      | 全部持久化到 MD；无内存状态     |

💭 **WHY**：v1 没有"agent 循环"需求——用户给输入（README）→ LLM 给输出（tag JSON）→ 落盘。本项目是个**"AI-as-a-function"**模式，不是 **"AI-as-an-agent"**模式。M3 任务标题就是"LLM 智能打标"（function 视角），不是"Agent"。

---

## 9. Synthesis — 核心抽象与骨架

### 9.1 一句话核心抽象（30 秒理解测试）

> **"gh-curio = 你的 GitHub 收藏 + Markdown 文件 + git 备份 + LLM 按闭集 taxonomy 自动整理成可多维检索的知识库。"**

✅ 通过 30 秒测试：未读代码者能复述出"GitHub 收藏 / 文件 / git 备份 / LLM 打标 / 多维检索"五个关键词。

### 9.2 三个骨架决策（其他都为这三个服务）

#### 🥇 骨架 1：**字段归属 partition**（DA-6 的物理化）

📋 用户字段 vs GitHub 字段 vs LLM 字段**严格分离**——文件级 + key 级双层防御。

💭 **WHY 是骨架**:这是整个架构的**灵魂约束**——决定了三文件拆分(DA-1 物理化)、mergeGitHubMeta 白名单(DA-6)、LLM schema enum(DA-7)、refreshMeta 检测重命名(IF-02-04)等几乎所有写入路径的实现方式。**改坏这条 = 用户的笔记被 LLM 重打标时无声覆盖 = 整个产品价值崩塌**。

#### 🥈 骨架 2：**写边界 = Server Action**（DA-未编号但是隐含约束）

📋 所有写操作必经 `server/actions/*`——RSC 不能直接调 `repo-store`/`tag-store` 的 mutator。

💭 **WHY 是骨架**：这条边界是 `withFileLock` + `atomicWrite` + `LlmUserError` 友好映射 + 鉴权 + `revalidatePath` 的强制汇合点。**绕过它 = 绕过所有这些不变量**。这跟 DAO 模式"业务逻辑在 service 层、controller 是薄壳"是同构的。

#### 🥉 骨架 3：**Markdown 文件即数据库**

📋 每个实体一个 `.md`（或 `.json`）文件；git 是备份层；frontmatter 是 schema。

💭 **WHY 是骨架**：决定了**没有 ORM、没有 migration 框架、没有事务**——一切数据访问都是"读文件 + parse + serialize + 写文件"。这条决策决定了目录结构、错误处理风格、扩展方式（"加字段先改 schema"）。**改坏这条 = 引入 SQLite 但保留 MD = 双源同步噩梦**。

### 9.3 作者最不希望被改坏的部分（项目灵魂）

从 DEVELOPMENT.md / CONTRIBUTING.md / CLAUDE.md / docs/ 的反复强调中提炼：

> **"字段归属契约" + "写边界 Server Action"**

任何 PR 如果**绕过 Server Action 直接调 store**、**在 `mergeGitHubMeta` 里加非白名单 key**、**让 LLM 输出 schema 之外的 tag**——都属于"破坏项目灵魂"，应该 reject 而不是"先合再说"。

### 9.4 与 §0.4 mental model 对照

✅ §0.4 预设："**你的 GitHub 收藏，以 Markdown 文件的形式被你自己的 git 仓库备份，让 LLM 帮你按闭集 taxonomy 整理成可多维检索的知识库。**"

Phase 1-3 修正：

- 强调"闭集 taxonomy"是关键约束——不只是"LLM 整理"，是"LLM 按**预定义**taxonomy 整理"（DA-7 + 8.4 自主性最小化）。
- 强调"git 备份"不是 nice-to-have——是产品愿景本身（DA-1 灵魂）。
- 没充分强调的："字段归属契约"是这一切的物理前提。

**修正后**：保留 §0.4 表述，但在 §10 二次开发陷阱里显式提醒新人"字段归属 = 改坏 = 整个产品价值崩塌"。

---

## 10. Critical Lens — 批判性视角

> 本节是作者**主动暴露**的 3 个最严重的毛病——不是 feature list 的"待优化",而是**承认这些是已知缺陷 + 给出修复路径 + 不做会怎样**。
>
> 评判标准:每个毛病必须有具体症状 + 根因 + 修复路径(成本估算)+ 不做会怎样的下游影响。

### 10.1 毛病 1:硬约束 (DA-7 enum) 与软约束 (DA-16 软提示) 边界没说清

**症状 (Symptom)**:

- DA-7 用 JSON Schema enum 强制 LLM 输出 tag slug 必须在 taxonomy 内——这是**硬约束**。
- DA-16 用软提示("当前 shape=lib 时 modality 应隐藏")作为 dependency rule——这是**软约束**。
- 现有 §7 Decision View 与 §8.4 自主性矩阵都把两者并列表述,新人读到 LLM 链路时困惑:"什么时候我会用 enum,什么时候用 prompt 文本?"

**根因 (Root Cause)**:

- DA-7 是 v0.5 时代决策(闭集 taxonomy 防幻觉污染);DA-16 是 v0.4 才加入(dependency rule + 向后兼容)。
- 两个 DA **目的不同**:DA-7 防**错误**(LLM 创造 taxonomy 之外的 tag);DA-16 防**冗余**(LLM 在不适用维度乱填)。
- 但文档没标出"两个 DA 哪个先于哪个、互斥还是互补"——只是平行罗列。

**修复路径 (Fix Path)**:

- 在 §7.1 ADR 摘要表 DA-7 与 DA-16 各加一列"互补决策"指针,显式标:DA-7 是输出层兜底;DA-16 是输入层引导。
- §8.4 自主性矩阵加一行"约束类型",enum 标 `HARD-enum`,prompt 文本标 `SOFT-prompt`。
- 单测:`buildSuggestInput` 输出含 dependency rule 文本 + mock 违例 tag 走 Zod 拒绝——把"软+硬"两条防线一起验证。
- **成本**:2-3h(文档 + 1 个新单测断言)

**不做会怎样 (What Breaks)**:

- 未来加新依赖规则(IF-11-*)时,会混淆"应该用 enum 锁死还是 prompt 提示",导致要么**过度硬约束**(破坏向后兼容);要么**过度软提示**(LLM 漏填关键维度)。
- §10.4 hype 风险加剧:把"schema + Zod 兜底"误读为"零幻觉",实际只防了一种幻觉。

---

### 10.2 毛病 2:§3.4 "刻意没引入的依赖" 与 §7.4 "Roads Not Taken" 内容重叠

**症状 (Symptom)**:

- §3.4 列了 8 条"刻意没引入" (LangChain / Drizzle / Zustand / react-icons / next-auth / Docker / tRPC / Vitest jsdom 全局默认)。
- §7.4 列了 8 条 "Roads Not Taken" (LangChain / 向量数据库 / SQLite / OAuth / Docker / LangSmith / tRPC / React Query)。
- **6 条名字重合**(LangChain / Docker / tRPC / SQLite / OAuth / LangSmith-class);但视角不同(§3.4 = "同类项目用什么我没用";§7.4 = "为什么不选 X")。
- 每次加新依赖评估,要在两处同步,容易遗漏。

**根因 (Root Cause)**:

- §3 是 Development View(技术栈视角);§7 是 Decision View(架构视角)。
- 视角差异导致**两条 Roads Not Taken 实际上说的是同一件事**——只是问的问题不同("同类项目用什么" vs "我为什么不选")。
- 但作者从没显式标出"§3.4 是 §7.4 的子集"或"两者有意分离"。

**修复路径 (Fix Path)**:

- 选 A:合并到 §7.4,§3.4 改为"详见 §7.4"(成本 1h,文档瘦)。
- 选 B:§3.4 限定为"开发期依赖"(npm install vs 架构选型);§7.4 限定为"架构组件"(部署/存储/API 模型)——明确分工,引用但不重复。
- **推荐 B**:保留两个视角,但 §3.4 标题改为"开发期依赖:刻意没引入",§7.4 标题保持"未走的路",并在 §3.4 末尾加 `> 详见 §7.4 架构视角的取舍`。
- **成本**:B 方案 1h(纯文档调整)

**不做会怎样 (What Breaks)**:

- 后续新增依赖评估时,作者倾向"两处都写一遍但写不同侧重",导致后续 v0.4/v0.5 时 §3.4 / §7.4 漂移——读者无法判断"为什么 LangChain 在两处都出现但解释不一致"。
- §10.5 二次开发陷阱加剧:新人想加新依赖时,不知道该改 §3.4 还是 §7.4,容易漏改或双改。

---

### 10.3 毛病 3:§8.2 Prompt 位置图未列 `lib/prompts/` 目录结构 + golden set 评测运行方式

**症状 (Symptom)**:

- commit `eb6c2a0` 已实施:"抽出 SYSTEM_PROMPT 到 `lib/prompts/` + 引入版本控制 + golden set eval 框架"。
- commit `1a41680` 已实施:"LLM prompt A/B 流量分桶基础设施"。
- 但 §8.2 提示工程位置图(ADD §8.2)仍只引用源码行号 (`lib/llm.ts:519` SYSTEM_PROMPT / `lib/llm.ts:584` buildUserPrompt)——**没列 `lib/prompts/` 目录结构、版本号、golden set 路径、eval 命令**。
- 现状:新人在 IDE 跳到 §8.2,看不到 `lib/prompts/{system,user}/v1.md`,也看不到 `pnpm eval-prompts` 怎么跑。

**根因 (Root Cause)**:

- §8.2 写于 v0.5 时代(prompt 抽取实施前);prompt 是源码字面值,引用行号合理。
- prompt 抽取实施后,prompt 不再是源码字面值——是独立文件——但 §8.2 **没人同步更新**。
- §8.2 缺失导致新人 onboarding 第一天:① 不知道 prompt 在哪;② 改了 prompt 不知道如何跑评测。

**修复路径 (Fix Path)**:

- §8.2 改为"提示工程位置图 v2":
  - `lib/prompts/system.v{N}.md` (system prompt 版本化)
  - `lib/prompts/user.ts` (动态 user prompt 构造器)
  - `lib/prompts/__tests__/golden/` (评测用例集)
  - 命令:`pnpm eval-prompts` 跑评测 → 输出 pass rate
  - A/B test:`lib/llm-provider.ts` 流量分桶逻辑 + 用户可见 chip 显示 prompt 版本号
- §8.3 Token 经济补一栏:"golden set 评测触发频率"(当前手动,A/B test 后可定时)
- **成本**:2h(纯文档调整 + 表格更新)

**不做会怎样 (What Breaks)**:

- 后续 v0.4/v0.5 改 prompt 时,改完没有 regression test —— golden set 评测存在但没人知道怎么跑。
- §10.5 二次开发陷阱:新人想"改进 prompt 质量"时,不知道改 system.v2.md 还是改源码,容易改错地方。
- 与 §10.4 hype 风险叠加:把"prompt 已版本化"当事实宣传,但 §8.2 没说怎么用 = 自吹自擂。

---

### 10.4 Hype 风险——别把"git 备份 + LLM 自动打标"卖成"零维护知识库"

**真实定位**:gh-curio 是"重度 GitHub 用户**愿意花时间维护**的个人知识库"——前提是用户每天 5-10 分钟主动整理(tag 复核 / 笔记补全 / 删除过时 repo)。
**易误读的卖点**:"自动打标 = 不用管" / "git 备份 = 零运维"——前者需要复核(AI tag UX 提供 hover rationale + needsReview flag),后者需要用户自己 git push。
**预防**:README / landing page 显式写"5-10 分钟 / 天的轻度维护"预期,而不是"set and forget"。

---

### 10.5 二次开发陷阱——新人最容易踩的 3 个坑

> 这些不是 PR 模板的"请遵守",而是基于实际踩坑经验——如果新人改了下面 3 处,**整个产品价值崩塌**。

#### 坑 1:绕过 Server Action 直接调 store

**现象**:为了"图方便",在 RSC 内 `import { upsertRepo } from '@/lib/repo-store'` 直接调 mutator。
**为什么崩**:`withFileLock` + `atomicWrite` + `LlmUserError` 友好映射 + uiVisibility 鉴权都不执行;数据丢失 + 用户绕过鉴权 + 错误信息混乱。
**正确做法**:所有写操作必走 `server/actions/<scope>.ts`。

#### 坑 2:在 `mergeGitHubMeta` 里加非白名单 key

**现象**:加新 GitHub 字段时,顺手在 `mergeGitHubMeta` 里 `Object.assign(target, githubMeta)` 全量覆盖。
**为什么崩**:用户编辑的 `tags` / `personalRating` / `notes` 被 `refreshMeta` 无声覆盖——数据丢失 + 信任崩塌。
**正确做法**:同步更新 `GitHubSourcedKeys` 白名单 + `mergeGitHubMeta` 只 spread 白名单 key。

#### 坑 3:让 LLM 输出 schema 之外的 tag

**现象**:为"提升打标召回率",放宽 JSON Schema enum 让 LLM 自创新 tag slug。
**为什么崩**:闭集 taxonomy 被污染;`data/taxonomy.yml` 与 `lib/taxonomy.ts` 加载器无法解析未知 tag;UI 显示乱码。
**正确做法**:enum 必须来自 `data/taxonomy.yml` 加载;新 tag 必须先在 taxonomy 里登记。
