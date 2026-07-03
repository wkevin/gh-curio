# gh-curio — Development Guide

> 架构总览 + 关键文件位置 + 设计决策链接。新人改代码前必读。

如果只是想**跑起来**或**贡献流程**，看 [README.md](./README.md) / [CONTRIBUTING.md](./CONTRIBUTING.md)。本文重点是"代码长什么样"。

---

## 1. 技术栈

| 层 | 选型 | 备注 |
|---|---|---|
| Runtime | Node.js 20+ | pnpm 9.x |
| Framework | **Next.js 15** App Router | RSC + Server Actions，**没用** Pages Router |
| Language | TypeScript 5.7 (`strict: true`) | 路径别名 `@/*` |
| UI | React 19 + Tailwind 3.4 | 组件用 `clsx` + `tailwind-merge` |
| Icons | lucide-react | 别再用 `react-icons` |
| Data store | **本地 Markdown + frontmatter** | `~/.gh-curio/repos/`、`tags/` |
| Schema 校验 | Zod | frontmatter / LLM 输出 |
| GitHub API | `@octokit/rest` | 7d on-disk cache（`lib/cache.ts`） |
| LLM | Anthropic SDK + OpenAI SDK | provider 抽象在 `lib/llm-provider.ts` |
| 锁 | `proper-lockfile` | 文件级 + 5s 超时 |
| 文件监听 | chokidar | dev 模式 SSE 推客户端 |
| 测试 | vitest 2.1 | jsdom（暂未启用） + node 环境 |

> **不引入** ORM / DB / state lib（Redux / Zustand）。所有状态都是"读 MD → 渲染"。改文件 → chokidar → SSE → `router.refresh()`。

---

## 2. 目录结构

```
gh-curio/
├── app/                      # Next.js App Router（路由 + RSC + Server Action 调用）
│   ├── layout.tsx            # 根 layout（html lang / 全局样式）
│   ├── page.tsx              # 首页 = 仓库列表
│   ├── error.tsx             # 路由级 error boundary
│   ├── global-error.tsx      # 根 error boundary（捕获 layout 错误）
│   ├── api/events/           # SSE 通道：文件变更广播
│   ├── repos/
│   │   ├── new/              # 添加仓库表单
│   │   └── [...slug]/        # 仓库详情页（slug = "owner/name"）
│   └── tags/[dim]/[slug]/    # 标签详情页（M6）
│
├── server/
│   └── actions/              # Server Actions（'use server'）
│       ├── repos.ts          # addRepo / refreshRepo / updateRepoTags / updateRepoNotes / deleteRepo
│       └── tags.ts           # updateTagNote / addTag / deleteTag
│
├── components/               # Client components（多用 'use client'）
│   ├── note-editor.tsx       # Markdown 编辑器（M5-T1）
│   ├── tag-editor.tsx        # Tag 编辑器（M5-T2）
│   ├── tag-chip.tsx          # Tag chip 渲染
│   └── stat-card.tsx
│
├── lib/                      # 纯业务逻辑（Server / Client 都能用）
│   ├── path.ts               # ROOT / USER_ROOT 路径工具
│   ├── frontmatter.ts        # Zod schema + gray-matter 序列化
│   ├── repo-store.ts         # repo MD 的 CRUD（listRepos / getRepo / upsertRepo / patchRepo / deleteRepo / refreshMeta）
│   ├── tag-store.ts          # tag note MD 的 CRUD（getTagNote / writeTagNote / listTagNotes / createTag / deleteTag）
│   ├── taxonomy.ts           # taxonomy.yml 加载（mtime 缓存）+ 增删改 + 树构建
│   ├── github.ts             # Octokit 包装 + RepoMeta 类型
│   ├── scraper.ts            # GitHub 元数据抓取 + 用户自定义 CLI scraper 入口
│   ├── cache.ts              # 7d TTL on-disk cache（`~/.gh-curio/.cache/`）
│   ├── lock.ts               # 文件级锁（withFileLock / LockBusyError）
│   ├── fs-watcher.ts         # chokidar 监听 repos/ + tags/，emit 事件
│   ├── llm.ts                # suggestTags()（vendor-agnostic 入口）
│   ├── llm-provider.ts       # LlmProvider 抽象 + AnthropicProvider + OpenAiProvider
│   ├── llm-config.ts         # 读 ~/.claude/settings.json + ~/.codex/config.toml
│   ├── llm-status.ts         # 客户端安全的 isLlmEnabled()
│   ├── ai-schemas.ts         # LLM structured output JSON Schema
│   ├── debounce.ts           # 共享 debounce（useDebouncedCallback + createDebouncedTrailing）
│   ├── repo-filter.ts        # 列表筛选 / 排序
│   ├── tag-types.ts          # Dimension enum + 类型守卫
│   ├── utils.ts              # cn() 之类的小工具
│   └── __tests__/            # vitest 单元测试（每个 lib 模块都有对应 *.test.ts）
│
├── data/                     # 跟代码一起入 git 的"只读"配置
│   ├── taxonomy.yml          # 闭集标签词典
│   └── config.json           # theme / 全局设置
│
├── content/                  # 跟代码一起入 git 的种子内容（tag 笔记模板等）
│
├── docs/                     # 文档
│   ├── prd.md                # 产品需求文档（架构图在这里）
│   ├── tasks.md              # 任务清单（M*-T* 编号 + 优先级）
│   ├── idea.md               # v0.1 中文 spec（历史快照）
│   └── research.md           # 调研笔记
│
├── .github/
│   ├── workflows/test.yml    # CI: typecheck + test + lint + audit
│   └── dependabot.yml        # 周更 patch + minor
│
├── package.json              # pnpm scripts
├── tsconfig.json             # paths: { "@/*": ["./*"] }
├── next.config.mjs
├── tailwind.config.ts
├── vitest.config.ts
├── .prettierrc / .eslintrc.json / .editorconfig
└── README.md / CONTRIBUTING.md / DEVELOPMENT.md
```

---

## 3. 架构总览

完整图见 [docs/prd.md § 6](./docs/prd.md)。简化版：

```
┌──────────────────────────────────────────────────────────┐
│                  Next.js 15 App Router                    │
│                                                           │
│  RSC (app/page.tsx 等)  ◄──►  Server Actions             │
│       │                          │                         │
│       │ list/get                 │ add/update/delete       │
│       ▼                          ▼                         │
│  ┌──────────────┐         ┌────────────────────┐         │
│  │ repo-store / │         │  github / llm /     │         │
│  │ tag-store    │◄────────│  taxonomy / cache / │         │
│  └──────────────┘   读    │  lock / frontmatter │         │
│       │                   └────────────────────┘         │
│       ▼                                                   │
│  $USER_ROOT/repos/*.md, tags/*/*.md                       │
│  $ROOT/data/taxonomy.yml                                  │
└──────────────────────────────────────────────────────────┘
       │                                            │
       ▼                                            ▼
   GitHub API (Octokit,                     LLM Providers
   7d on-disk cache)                       (Anthropic / OpenAI,
                                            自动发现 ~/.claude/settings.json
                                            和 ~/.codex/config.toml)
```

**数据流**（典型 AddRepo 流程）:

```
1. RSC form (app/repos/new) 提交
2. Server Action addRepoAction (server/actions/repos.ts)
3. parseGitHubUrl()                ← lib/path.ts
4. scraper (lib/scraper.ts) → Octokit
5. suggestTags() (lib/llm.ts) → provider
6. upsertRepo() (lib/repo-store.ts)
   ├─ withFileLock 抢文件锁
   ├─ mergeForUpsert 保留用户字段
   └─ atomicWrite 写 MD
7. chokidar (lib/fs-watcher.ts) 监听到文件变化
8. SSE 推客户端 (app/api/events/route.ts)
9. router.refresh() 客户端
```

---

## 4. 关键文件与职责

### 4.1 数据契约层

| 文件 | 关键导出 | 干什么 |
|---|---|---|
| `lib/frontmatter.ts` | `RepoFrontmatterSchema`, `parseRepoMdOrThrow`, `serializeRepoMd`, `atomicWrite` | Zod schema + 序列化 + 原子写。改字段先改这里。 |
| `lib/tag-types.ts` | `Dimension`, `isDimension`, `ALL_DIMS` | 4 个维度的 enum + 类型守卫。 |
| `lib/path.ts` | `parseGitHubUrl`, `repoSlug`, `repoAbsolutePath`, `setRoot` | 路径约定 + URL 解析。所有 ID 转换走这里。 |

### 4.2 存储层（CRUD）

| 文件 | 关键导出 | 干什么 |
|---|---|---|
| `lib/repo-store.ts` | `listRepos`, `getRepo`, `getRepoWithPath`, `upsertRepo`, `patchRepo`, `deleteRepo`, `refreshMeta` | repo MD 的全部 CRUD。**所有写都走 `withFileLock`。** |
| `lib/tag-store.ts` | `listTagNotes`, `getTagNote`, `writeTagNote`, `createTag`, `deleteTag`, `stripTagFromRepos` | tag note MD 的 CRUD + 跨 repo 清理。 |
| `lib/taxonomy.ts` | `loadTaxonomy`, `listTags`, `addTag`, `removeTag`, `buildTagTree` | taxonomy.yml 的 mtime 缓存加载 + 增删改 + 树构建。 |
| `lib/lock.ts` | `withFileLock`, `LockBusyError` | 跨进程的 per-file 互斥。5s 超时后抛 `LockBusyError`。 |
| `lib/cache.ts` | `getCache`, `setCache` | 7d TTL on-disk cache。**注意**：`frontmatterToRepoMeta` 路径暂时未打通（见 M2-T2）。 |

### 4.3 外部 IO 层

| 文件 | 关键导出 | 干什么 |
|---|---|---|
| `lib/github.ts` | `fetchRepoMeta`, `RepoMeta` | Octokit 包装；返回 `RepoMeta`。 |
| `lib/scraper.ts` | `runScraper`, `hasUserScraper` | 优先用户自定义 CLI scraper（`data/scraper.*`），否则走 Octokit。 |
| `lib/llm.ts` | `suggestTags`, `enrichSuggestions`, `LlmError`, `isLlmEnabled` | vendor-agnostic 入口。**业务逻辑唯一入口**。 |
| `lib/llm-provider.ts` | `getProvider`, `AnthropicProvider`, `OpenAiProvider` | LLM 抽象 + 实现。 |
| `lib/llm-config.ts` | `loadClaudeConfig`, `loadCodexConfig` | 读 `~/.claude/settings.json` 和 `~/.codex/config.toml`，自动发现 API key。 |
| `lib/fs-watcher.ts` | `startWatcher`, `stopWatcher` | chokidar 监听 repos/ + tags/。 |

### 4.4 UI 桥

| 文件 | 关键导出 | 干什么 |
|---|---|---|
| `lib/debounce.ts` | `useDebouncedCallback`, `createDebouncedTrailing`, `NOTES_DEBOUNCE_MS` | 防抖。`note-editor` / `tag-editor` 共用。 |
| `lib/repo-filter.ts` | `filterRepos`, `sortRepos` | 列表筛选 / 排序。 |

### 4.5 Server Actions（boundary）

| 文件 | 关键导出 | 干什么 |
|---|---|---|
| `server/actions/repos.ts` | `addRepoAction`, `refreshRepoAction`, `updateRepoTagsAction`, `updateRepoNotesAction`, `deleteRepoAction` | 写操作的入口。所有错误必须映射为 `LlmUserError` 友好消息（M3-T2）。 |
| `server/actions/tags.ts` | `updateTagNoteAction`, `addTagAction`, `deleteTagAction` | 标签页的写操作。 |

> **约定**: RSC 直接 `import` lib 即可读；写**必须**走 Server Action，**不要**在 RSC 里直接 `import` 写函数（绕过权限 / 错误处理层）。

---

## 5. 数据模型（速查）

完整字段表见 [docs/prd.md § 5](./docs/prd.md)。要点：

### 5.1 两套根目录

| 变量 | 默认 | 覆盖 | 作用 |
|---|---|---|---|
| `ROOT` | `process.cwd()` | `setRoot(dir)` | 项目根：含 `data/taxonomy.yml`、`.env.example`、源码。**入 git**。 |
| `USER_ROOT` | `~/.gh-curio` | `CURIO_USER_DIR` 或 `setUserRoot(dir)` | 用户数据：含 `repos/`、`tags/`、`.trash/`、`.cache/`、`.locks/`。**不入 git**。 |

### 5.2 文件名约定

- Repo: `repos/<owner>__<name>.md`（双下划线，避免跟 owner 内部的 `_` 冲突）
- Tag note: `tags/<dim>/<slug>.md`
- Lock: `.locks/<hash>.lock`（hash 是 target abs path 的转义）
- Trash: `.trash/<base>-<ts>.md`
- Cache: `.cache/<key>.json`

### 5.3 字段归属（**最重要**）

| 归属 | 字段 | 谁写 |
|---|---|---|
| **GitHub-sourced** | `stars` / `forks` / `watchers` / `openIssues` / `defaultBranch` / `language` / `languages` / `license` / `createdAt` / `pushedAt` / `fetchedAt` / `sizeKB` / `topics` / `readme` | scraper / refresh |
| **User-owned** | `slug` / `url` / `title` / `description`（title/desc 可编辑）/ `tags` / `reviewStatus` / `priority` / `confidence` / `personalRating` / `relatedRepos` / `references` / `body` | UI / 用户 |
| **LLM-suggested** | `llmSuggestedTags` / `llmNeedsReview` | LLM（重打标覆盖） |

`refreshMeta()` 用 `mergeGitHubMeta` **只**替换 GitHub-sourced 字段；用户字段**绝不**覆盖。**改数据模型前先确认归属**。

### 5.4 Tag 维度

固定 4 个维度（见 `data/taxonomy.yml`）：

- `shape` —— 库 / app / agent / infra / framework ...
- `modality` —— text / vision / audio / video / multimodal ...
- `task` —— generation / retrieval / embedding / summarization ...
- `domain-app` —— devtools / finance / design / productivity ...

加新维度 = 改 `data/taxonomy.yml` + 改 `lib/tag-types.ts` 的 `Dimension` enum + 改 `lib/frontmatter.ts` 的 `TagBucketsSchema`。**三处必须同步**。

---

## 6. 关键设计决策（DA - Decision Anchor）

> 一段话讲"为什么这么写"，新人别在 PR 里"修"它们。

| ID | 决策 | 文件 | 备注 |
|---|---|---|---|
| DA-1 | 数据存 **Markdown + frontmatter**，不上 DB | 全部 | 单设备单用户 + git 备份 + 可手编。 |
| DA-2 | `$USER_ROOT` 和 `$ROOT` 严格分离 | `lib/path.ts` | `$USER_ROOT` 永远**不入 git**（`.gitignore`）。 |
| DA-3 | 写操作走 `proper-lockfile` 文件级锁 + 5s 超时 | `lib/lock.ts` | 跨进程防并发；超时不重试，让用户感知。 |
| DA-4 | 写盘走 `atomicWrite`（tmp + rename） | `lib/frontmatter.ts` | 防止半写损坏 frontmatter。 |
| DA-5 | frontmatter 解析失败**skip + warn**，不抛 | `lib/repo-store.ts:listRepos` | 单个坏文件不能拖死列表。 |
| DA-6 | `refreshMeta` **只**替换 GitHub-sourced 字段 | `lib/repo-store.ts:mergeGitHubMeta` | 用户字段绝不覆盖。 |
| DA-7 | LLM 输出强制走 **JSON Schema enum** + Zod 二次校验 | `lib/llm.ts`, `lib/ai-schemas.ts` | 防止 LLM 投毒标签。 |
| DA-8 | LLM provider 抽象（Anthropic / OpenAI） | `lib/llm-provider.ts` | 切换 vendor 不改业务代码。 |
| DA-9 | 标签笔记 / 仓库笔记 **不分两张表**，直接复用 MD | `lib/tag-store.ts`, `components/note-editor.tsx` | 笔记 = body 字段，git diff 友好。 |
| DA-10 | 客户端搜索用 **MiniSearch** 而非服务端 | `lib/repo-filter.ts` 计划 | v1 数据量 < 5k；客户端够用。 |
| DA-11 | 文件监听用 **chokidar + SSE**，不走 WebSocket | `lib/fs-watcher.ts`, `app/api/events/` | 简单；单向广播够用。 |
| DA-12 | **不做**多用户 / 不做云端 / 不做实时协作 | 全部 | v1 范围外。 |

更细的"为什么 X 不做"在 [docs/prd.md § 9](./docs/prd.md)。

---

## 7. 关键 lib 函数用法（IDE 悬停示例）

下面 10 个函数**已经加了 JSDoc `@example`**，IDE（VS Code / Cursor / IntelliJ）悬停即可看到完整调用 + 返回值：

| 函数 | 文件 | 一句话 |
|---|---|---|
| `parseGitHubUrl(input)` | `lib/path.ts` | `owner/name` / URL → `{owner, name}` |
| `repoSlug(id)` | `lib/path.ts` | `RepoId` → `"owner/name"` |
| `repoAbsolutePath(id)` | `lib/path.ts` | `RepoId` → `$USER_ROOT/repos/<owner>__<name>.md` |
| `listRepos()` | `lib/repo-store.ts` | 全量 repo 列表（denormalized） |
| `getRepo(slug)` | `lib/repo-store.ts` | 单个 repo + body |
| `withFileLock(target, fn)` | `lib/lock.ts` | 跑 `fn` 时持有 `target` 文件锁 |
| `loadTaxonomy()` | `lib/taxonomy.ts` | 读 `data/taxonomy.yml`（mtime 缓存） |
| `suggestTags(input)` | `lib/llm.ts` | LLM 建议 tags |
| `getTagNote(dim, slug)` | `lib/tag-store.ts` | 读 tag 笔记 |
| `writeTagNote(dim, slug, body)` | `lib/tag-store.ts` | 写 tag 笔记（带锁） |

---

## 8. 扩展点

### 8.1 加新维度（不推荐，但 M4+ 可能需要）

1. 改 `data/taxonomy.yml` 的 `dimensions` 数组
2. 改 `lib/tag-types.ts` 的 `Dimension` enum（**保持 4 元**，或扩展为 union）
3. 改 `lib/frontmatter.ts` 的 `TagBucketsSchema` 加新 key
4. 改 `lib/taxonomy.ts` 的 `MAX_TAGS_IN_PROMPT` 计算（按维度分组）
5. 改 `lib/llm.ts` 的 system prompt
6. 改 UI：`TagEditor` / `TagChip` / 列筛选器

### 8.2 加新 LLM provider

1. 在 `lib/llm-provider.ts` 加 `class XxxProvider implements LlmProvider`
2. 在 `getProvider()` 的 switch 加分支
3. 暴露 `CURIO_LLM_MODEL` 的 `xxx:` 前缀
4. 加 `providerHasKey()` 的 key 读取分支（`lib/llm.ts`）

### 8.3 加新 GitHub 抓取字段

1. 改 `lib/github.ts` 的 `RepoMeta` 接口
2. 改 `lib/frontmatter.ts` 的 `RepoFrontmatterSchema`（加新字段到 GitHub-sourced 段）
3. 改 `lib/repo-store.ts` 的 `GitHubSourcedKeys` 数组
4. 改 `lib/repo-store.ts` 的 `mergeGitHubMeta` 复制新字段

### 8.4 加新 Server Action

1. 在 `server/actions/<scope>.ts` 加 `'use server'` 函数
2. 调 `lib/*-store.ts` 的函数
3. **必须** throw `LlmUserError` / 包装为友好中文消息（不要把 SDK 原始错误往 UI 抛）
4. 在 client component 用 `useTransition` + `useState` 接

### 8.5 加新单测

```bash
# 创建
touch lib/__tests__/<name>.test.ts

# 跑
pnpm test lib/__tests__/<name>.test.ts
```

`vitest` 默认 **node** 环境。需要 DOM 加 `// @vitest-environment jsdom`。

---

## 9. 调试技巧

### 9.1 看 LLM 调用的 raw 请求 / 结构化日志

每条 LLM / scraper / cache / repo-store 事件都是一行 JSON（pino），写到 stderr。
关键字段：`level` / `time` / `app` / `module` / `msg` / `trace_id` / `span_id` +
每个事件自己的字段（`model` / `status` / `durationMs` / `error` 等）。

控制方式：

- `CURIO_LLM_LOG=silent` — 关掉 LLM 调用那一条流（其他事件照常写）。
- `CURIO_LOG_LEVEL=debug|info|warn|error` — 全局日志级别。
- `OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318` — 让 OTel Collector /
  Datadog Agent 通过 stdout 日志里的 `trace_id` / `span_id` 把日志和 traces
  join 起来。本应用不直接发 OTLP，agent 自己做。

要快速 grep 一次 LLM 调用：

```bash
pnpm dev 2>&1 | grep '"module":"llm"' | jq
```

### 9.2 看文件锁

```bash
ls -la ~/.gh-curio/.locks/
```

锁住时会有空文件 + 进程持有 fd。`lsof <lock>` 找凶手。

### 9.3 重置用户数据

```bash
rm -rf ~/.gh-curio       # 警告：删所有 repo / tag 笔记 / 缓存
# 或临时改路径
CURIO_USER_DIR=/tmp/foo pnpm dev
```

### 9.4 强制 re-fetch 仓库元数据

在 RSC 里调 `refreshMeta('owner/name')`；或 dev server 控制台：

```ts
// 在 server action 里
import { refreshMeta } from '@/lib/repo-store';
await refreshMeta('facebook/react');
```

### 9.5 IDE 看不到 JSDoc / 类型提示

- 检查 `tsconfig.json` 的 `include` 是否覆盖
- VS Code: `Cmd+Shift+P` → "TypeScript: Restart TS Server"
- 确保 import 走 `@/lib/...` 而不是相对路径

---

## 10. 链接

- [README.md](./README.md) —— 产品 + 快速开始
- [CONTRIBUTING.md](./CONTRIBUTING.md) —— 贡献流程
- [docs/prd.md](./docs/prd.md) —— 产品需求（架构图 / 字段表 / 风险）
- [docs/tasks.md](./docs/tasks.md) —— 任务清单（M*-T* 编号）
- [.github/workflows/test.yml](./.github/workflows/test.yml) —— CI 跑什么
