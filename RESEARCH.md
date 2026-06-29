# Gallay — Deep Research 报告

> **项目目标**:收录、标记 tag、比较 GitHub repo,并为 repo 和 tag 分别添加学习笔记。详见 [idea.md](./idea.md)。
>
> **研究方法**:Workflow(fan-out 5 个搜索角度 → 提取可验证声明 → adversarial 3-vote verify → 综合)。每条声明由 3 个独立 verifier 评判,需要 ≥2/3 "high confidence refuted" 才会被剔除。
>
> **核实情况**:**60 条声明 → 24 条存活(40%)**。
>
> **技术栈(用户已确认)**:Node.js + TypeScript + React + Vite;Claude API (Haiku 4.5);单用户本地无 auth。
>
> **生成时间**:2026-06-25
>
> ---

## 元数据:经核实的关键事实(按类别)


### accessibility

- WAI-ARIA grid pattern requires role="grid" on the container, role="row" on rows, role="gridcell" or role="columnheader" on cells, with arrow-key navigation, Home/End, PageUp/PageDown, and Ctrl+Home/Ctrl+End for grid-level traversal. _([WAI-ARIA Authoring Practices: Grid Pattern](https://www.w3.org/WAI/ARIA/apg/patterns/grid/))_

### api-reference

- TanStack Table requires consumers to supply their own markup/styling (headless) and exposes APIs such as useReactTable, getCoreRowModel, getFilteredRowModel, getSortedRowModel, getPaginationRowModel, and getExpandedRowModel. _([TanStack Table v8 Core Table API](https://tanstack.com/table/latest/docs/api/core/table))_
- TanStack Table exposes column pinning via columnPinning state and core column APIs (left/right), enabling frozen columns in horizontally scrolling tables with sticky positioning. _([TanStack Table Column Pinning Feature](https://tanstack.com/table/latest/docs/api/features/column-pinning))_
- TanStack Table v8 server-side pagination/filtering/sorting is implemented by returning pagination/pageCount and passing manualPagination: true, manualSorting: true, or manualFiltering: true to useReactTable. _([TanStack Table Pagination Guide](https://tanstack.com/table/latest/docs/guide/pagination))_

### architecture

- Astro's glob() loader reads Markdown/MDX/JSON/YAML/TOML from local directories; file() loads single files; custom loaders can connect to remote CMS, GitHub, Obsidian _([Astro Content Collections official documentation](https://raw.githubusercontent.com/withastro/docs/main/src/content/docs/en/guides/content-collections.mdx))_

### css-layout

- CSS Grid Layout supports subgrid (subgrid keyword) as of Chrome 117 (Sept 2023), Firefox 71 (Dec 2019), and Safari 16 (Sept 2022), enabling child grids to inherit parent grid tracks — useful for header/body alignment in tables. _([MDN CSS Subgrid](https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_grid_layout/Subgrid))_

### error_handling

- HTTP 429 (rate limit) is auto-retried by the Python SDK with exponential backoff; default `max_retries=2`, recommended `max_retries=5` for high-volume jobs. _([Anthropic — Errors](https://docs.anthropic.com/en/api/errors))_

### framework

- VitePress supports YAML frontmatter out of the box without requiring an additional loader _([VitePress Markdown extension documentation](https://raw.githubusercontent.com/vuejs/vitepress/main/docs/en/guide/markdown.md))_

### github_api

- GitHub REST API endpoint `/repos/{owner}/{repo}` returns fields including `description`, `topics`, `language`, `stargazers_count`, and `default_branch`. _([GitHub REST API — Get a repository](https://docs.github.com/en/rest/repos/repos#get-a-repository))_

### implementation

- For a frontend tree filter with include-children semantics, a common predicate is rows.filter(r => r.tags.some(t => t.startsWith(selectedPrefix))); for tri-state checkboxes, indeterminate = (checkedDescendantCount > 0 && !allChecked), computed bottom-up. _([Ant Design: Tree component (checkable)](https://ant.design/components/tree))_

### library

- chokidar's awaitWriteFinish option (stabilityThreshold: 2000, pollInterval: 100) polls file size until stable, triggering a single event instead of N events for large files _([chokidar GitHub README](https://raw.githubusercontent.com/paulmillr/chokidar/main/README.md))_
- chokidar's atomic: true mode handles Vim/VSCode atomic write pattern (write to xxx.tmp then rename), which fs.watch reports as rename and cannot distinguish add/modify/delete _([chokidar GitHub README](https://raw.githubusercontent.com/paulmillr/chokidar/main/README.md))_
- The unified/remark project collection provides remark-parse, remark-rehype, and remark-frontmatter plugins for building custom Markdown processing pipelines _([unified/remark project collection](https://unifiedjs.com/explore/project/remark/))_

### library-feature

- AG Grid ships its own theming system and supports React, Angular, Vue, and vanilla JavaScript, with column virtualization defaulting to on for large datasets. _([AG Grid Column Properties](https://www.ag-grid.com/react-data-grid/column-properties/))_
- react-data-table-component is a popular open-source (MIT) lightweight table for React featuring columns, conditional rows, expandable rows, pagination, and CSV export, available on npm as react-data-table-component. _([react-data-table-component on npm](https://www.npmjs.com/package/react-data-table-component))_

### licensing

- AG Grid Community is MIT-licensed and free for use, while AG Grid Enterprise requires a paid commercial license, with the Enterprise bundle offering features such as aggregation, pivoting, master/detail, server-side row model, and tree data. _([AG Grid React Getting Started](https://www.ag-grid.com/react-data-grid/getting-started/))_

### package-info

- TanStack Table is released under the MIT License and is available as @tanstack/react-table on npm, with current v8.x line maintained in 2024-2025. _([@tanstack/react-table on npm](https://www.npmjs.com/package/@tanstack/react-table))_

### pkm-tool

- Roam Research has no traditional tags; hierarchy is encoded entirely in the document outline (page to headings to sub-headings to blocks), and "tags" are simulated via page references or #tag block references. _([Roam Research: Tags & filters whitepaper](https://roamresearch.com/#/app/help/page/Vb1Kqkr7d))_

### pricing

- claude-haiku-4-5 pricing is $1.00 per million input tokens and $5.00 per million output tokens. _([Anthropic — Pricing](https://docs.anthropic.com/en/pricing))_

### storage-model

- The four classic representations of trees in a relational store are: adjacency list (parent_id, recursive CTE reads), nested set (lft/rgt interval, one range scan read, expensive writes), materialized path (slash-string, LIKE prefix reads), and closure table (ancestor/descendant/depth, O(depth) writes). _([StackOverflow: What are the options for storing hierarchical data in a relational database?](https://stackoverflow.com/questions/4048151/what-are-the-options-for-storing-hierarchical-data-in-a-relational-database))_
- Nested set model stores each node as an interval (lft, rgt) and can answer "give me all descendants" with a single range scan, but inserts/moves require rewriting many rows. _([Mike Hillyer: Managing Hierarchical Data in MySQL](https://mikehillyer.com/articles/managing-hierarchical-data-in-mysql/))_

### ui-pattern

- Ant Design's Tree component supports a checkable mode with tri-state checkboxes (checked / unchecked / indeterminate) suitable for hierarchical-tag filter sidebars. _([Ant Design: Tree component (checkable)](https://ant.design/components/tree))_
- AG Grid documents tree data and filter examples that show how to filter tabular data by a hierarchical row structure. _([AG Grid: Tree data](https://www.ag-grid.com/react-data-grid/tree-data/))_

### virtualization

- TanStack Virtual (formerly react-virtual) implements windowing for rendering only visible rows, supporting variable row heights via the estimateSize callback, and is the recommended companion to TanStack Table for large datasets. _([TanStack Virtual Documentation](https://tanstack.com/virtual/latest/docs/introduction))_


---

# 实施方案

# Gallay — GitHub Repo 知识库实现方案

## 1. Idea Enrichment(用户视角的补充)

用户原始 idea 有 5 个缺口,补上后才好动手:

1. **闭集 vs 开集标签策略没说清**。如果用户每次打 tag 都允许 Claude 自由发挥,会产生大量"差不多但拼写不同"的同义词(`web-framework` vs `webframework` vs `web_framework`),筛选立刻失效。建议:**闭集枚举 + 用户可手动扩展枚举**,每次打 tag 强制从当前枚举里选。
2. **重抓与更新策略没说**。README/topics 变了、星标涨了,要不要自动重抓?建议:**手动触发刷新**,避免后台 API 调用偷烧 token;同时缓存 `(owner, repo, schema_version)` 作为 key,schema 不变就不重打。
3. **笔记与原文的关系没说**。笔记是粘贴 README 片段、自由写,还是结构化的"我的看法/对比/踩坑"?建议:**自由 Markdown + 一个可选的 H1/H2 模板**(`## TL;DR` / `## 我的评价` / `## 对比` / `## 链接`),与 tag 层级呼应。
4. **导出/备份没说**。本地数据最怕硬盘坏。建议:**整个目录入 Git**,`.md` 文件天然 diff 友好,索引文件 (`tags.json`) 一并提交即可恢复。
5. **"实时刷新"语义没说**。是指 WebSocket 级毫秒刷新,还是编辑器保存 1-2 秒后表格更新?建议:**保存后 < 2s 表格自动重排**,够用且不烧 CPU;不上 WebSocket。

---

## 2. 竞品参考

| 工具 | 学什么 | 不学什么 | URL |
|---|---|---|---|
| **Obsidian (Local PKM)** | Markdown + YAML frontmatter + tag pane 的目录式浏览;`tag:#foo` 检索;vault = 文件夹 | 不学它的双向链接图(本项目不需要) | https://obsidian.md/ |
| **Logseq** | 嵌套页面即层级、查询式过滤、outliner 哲学 | 不学 block-based 数据模型(过重) | https://logseq.com/ |
| **Are.na** | "收藏 + 自由 tag + 可比较"的策展 UX;块级自由排布 | 它是云服务,架构学不到 | https://are.na/ |
| **Starship / daily.dev** | GitHub repo 收录 + tag + 速览的列表/卡片范式;左侧树形分类 | 不学它们的推荐算法和社交 | https://daily.dev/ |
| **Hugging Face Spaces leaderboard** | 标签 + 排序 + 速览元数据的表格密度感 | 不学它的模型评测 | https://huggingface.co/spaces |
| **GitHub topics** | 官方"用扁平日志式 topic 描述仓库"的范式 — 是 tag 枚举的现实基准 | 不学 server-side 模型 | https://github.com/topics |

**最关键学到的**:Obsidian + daily.dev 的合体 = 你想要的产品。Obsidian 管存储/笔记,daily.dev 管浏览/筛选。

---

## 3. 技术决策表

| 维度 | 备选 | 推荐 | 理由 |
|---|---|---|---|
| **存储** | SQLite / lowdb / 纯 .md | **纯 .md 文件 + tags.json 索引** | 单用户、< 5k repo、文本为主;可 Git 化、diff 友好、可 grep |
| **Markdown 解析** | unified/remark / gray-matter / 自研正则 | **gray-matter** | 成熟、无依赖、能正确处理正文内含 `---` 的情况 |
| **文件监听** | fs.watch / chokidar | **chokidar**(`atomic: true` + `awaitWriteFinish: 2000`) | 处理 Vim/VSCode 原子写,合并 N 次 change 为 1 次 |
| **HMR 通道** | 轮询 / SSE / WebSocket | **Vite `handleHotUpdate` → 自定义事件** | 复用 dev server 的 ws,零额外端口,生产环境降级为轮询 |
| **LLM** | GPT-4o-mini / Claude Haiku 4.5 / Sonnet 4.6 | **Claude Haiku 4.5 + structured outputs** | $1/$5 per MTok;闭集分类够用;JSON schema 强制闭合 |
| **LLM 调用面** | free-form prompt / tool use / structured outputs | **`output_config.format` + json_schema** | 保证返回必合法 JSON,无需 retry-on-parse-fail |
| **成本优化** | 无 / prompt cache / batches | **prompt cache(ephemeral 5min)** | schema + system prompt 是稳定前缀,缓存读 0.10× |
| **错误重试** | 手写 / SDK 默认 | **SDK `maxRetries: 5` + 解析失败回退 Sonnet** | 429/5xx 自动指数回退;低置信度升级模型 |
| **前端表格** | AG Grid / TanStack Table / react-data-table-component | **TanStack Table v8 (headless) + TanStack Virtual** | MIT、headless 不绑样式、列钉选/虚拟滚动都内置 |
| **树形过滤** | 手撸 / AntD Tree / 自研 | **自研轻量 Tree(基于 useState)** | 单一交互(< 1k 节点),不引 AntD 这种重组件库 |
| **UI 库** | Ant Design / MUI / Chakra / Tailwind | **Tailwind CSS + Radix UI primitives** | 单人本地,不背组件库;Radix 给可访问性 |
| **schema 校验** | Zod / Yup / 手写 | **Zod** | 与 TS 联动,前端表单/后端 API 共用一份定义 |
| **全文搜索** | FlexSearch / MiniSearch / lunr | **MiniSearch**(轻量,单文件) | < 5k 文档,客户端索引足够;不引 ES 级方案 |

---

## 4. 架构图

```mermaid
flowchart LR
  User[用户<br/>浏览器编辑 .md] -->|保存文件| FS[文件系统<br/>content/owner__repo.md]
  FS -->|chokidar 监听| Watcher[Server Watcher]
  Watcher -->|解析 frontmatter| Indexer[Indexer<br/>维护 tags.json]
  Indexer -->|推送 custom event| ViteWS[Vite WS Server]
  ViteWS -->|md:changed| Front[前端 SPA]
  Front -->|读 GET /api/repos| APIServer[Express API]
  APIServer -->|读取| FS
  APIServer -->|读| Indexer

  UserUI[用户输入 repo URL] -->|POST /api/import| APIServer
  APIServer -->|fetch /repos/.../repo| GitHub[GitHub REST API]
  APIServer -->|Haiku 4.5<br/>structured outputs| Claude[Claude API]
  Claude -->|tags JSON| APIServer
  APIServer -->|gray-matter 写入| FS
  FS --> Watcher
```

ASCII 简化版(给非 mermaid 渲染场景):

```
┌──────────────────────────────────────────────────────────────┐
│  Browser (React + Vite SPA)                                 │
│  ┌─────────────┐ ┌──────────────┐ ┌──────────────────────┐  │
│  │ Tag Tree    │ │ TanStack Tbl │ │ Note Editor (textarea│  │
│  │ (filter)    │ │ (virtualized)│ │  + preview)          │  │
│  └─────────────┘ └──────────────┘ └──────────────────────┘  │
└────────▲──────────────────▲───────────────────▲──────────────┘
         │ import.meta.hot  │ fetch /api/*      │ fetch /api/*
         │ "md:changed"     │                   │
┌────────┴──────────────────┴───────────────────┴──────────────┐
│  Vite Dev Server + Express plugin                             │
│  ┌──────────┐  ┌──────────┐  ┌──────────────┐                │
│  │ chokidar │─→│ Indexer  │─→│ API routes   │                │
│  │ +atomic  │  │ tags.json│  │ /api/import  │                │
│  │ +await   │  │          │  │ /api/repos   │                │
│  └──────────┘  └──────────┘  │ /api/tags    │                │
│                              │ /api/refresh │                │
│                              └──────┬───────┘                │
│                                     │ fetch                  │
└─────────────────────────────────────┼────────────────────────┘
                                      ▼
                      GitHub REST API · Claude API (Haiku 4.5)
```

---

## 5. 数据模型

### 5.1 文件结构

```
gallay/
├── package.json
├── vite.config.ts
├── tsconfig.json
├── tailwind.config.js
├── index.html
├── content/                              # 主存储
│   ├── facebook__react.md
│   ├── vercel__next.js.md
│   └── withastro__astro.md
├── index/
│   └── tags.json                         # 派生缓存,可重新生成
├── tags/
│   └── taxonomy.json                     # 闭集枚举(用户可扩展)
├── src/
│   ├── server/                           # Express + Vite 插件
│   ├── web/                              # React 前端
│   └── shared/                           # 共享 Zod schema + 类型
└── README.md
```

### 5.2 单个 repo 文件样例 (`facebook__react.md`)

```markdown
---
id: facebook__react
url: https://github.com/facebook/react
importedAt: 2026-06-25T10:23:00Z
schemaVersion: 1
github:
  description: "The library for web and native user interfaces"
  topics: ["javascript", "typescript", "ui", "frontend"]
  language: "JavaScript"
  stargazers: 230000
  defaultBranch: "main"
tags:
  - frontend/framework
  - frontend/ui-library
  - language/typescript
  - status/active
note: |
  ## TL;DR
  工业级 UI 库,函数式组件 + Hooks 是当前主流范式。

  ## 我的评价
  性能优化要点:避免 reconcile、memo、key 稳定。

  ## 对比
  - vs Vue: 心智模型更函数式,生态更 React
  - vs Solid: 性能更优但生态小

  ## 链接
  - https://react.dev
claude:
  confidence: 0.92
  rationale: "GitHub topics + README 都明确为 UI 库"
---

# facebook__react

> https://github.com/facebook/react
>
> The library for web and native user interfaces · ⭐ 230k · JavaScript

## 系统摘要

<!-- 用户自己写的学习笔记正文 -->
```

### 5.3 Frontmatter Schema (Zod)

```ts
// src/shared/schema.ts
export const FrontmatterSchema = z.object({
  id: z.string().regex(/^[\w.-]+__[\w.-]+$/),  // owner__repo
  url: z.string().url(),
  importedAt: z.string().datetime(),
  schemaVersion: z.literal(1),
  github: z.object({
    description: z.string(),
    topics: z.array(z.string()),
    language: z.string(),
    stargazers: z.number().int().nonnegative(),
    defaultBranch: z.string(),
  }),
  tags: z.array(z.string().regex(/^[a-z0-9][a-z0-9-]*(\/[a-z0-9-]+)*$/)),
  note: z.string().optional(),
  claude: z.object({
    confidence: z.number().min(0).max(1),
    rationale: z.string().max(280),
  }).optional(),
});
```

### 5.4 Tag 层级存储

- **形式**:materialized path 字符串数组(`["frontend/framework", "language/typescript"]`)
- **枚举**:`tags/taxonomy.json` 维护一级+二级闭集,允许用户在 UI 上"添加新 tag(自动归到一级末位)"
- **取与关系**: 一个 repo 可有多个层级路径(`frontend/*` 与 `language/*` 并存),互不冲突
- **筛选语义**: 选中 `frontend` 默认 include children → `startsWith("frontend/")` 或相等

```json
// tags/taxonomy.json
{
  "version": 1,
  "roots": [
    {
      "name": "frontend",
      "children": ["framework", "ui-library", "css", "build-tool"]
    },
    {
      "name": "backend",
      "children": ["framework", "database", "orm", "queue"]
    },
    {
      "name": "language",
      "children": ["typescript", "python", "rust", "go"]
    },
    {
      "name": "domain",
      "children": ["llm", "devops", "cli", "static-site-generator", "monitoring"]
    },
    {
      "name": "status",
      "children": ["active", "archived", "experimental", "tutorial"]
    }
  ]
}
```

---

## 6. API/接口设计 (Express + Vite 插件)

| 方法 | 路径 | 用途 | 入参 | 返回 |
|---|---|---|---|---|
| GET | `/api/repos` | 列表 | `?tag=frontend&tag=language/typescript&q=react` | `Repo[]`(不含 note body,只含 frontmatter + slug) |
| GET | `/api/repos/:id` | 单个详情 | - | `{ frontmatter, body, filePath }` |
| POST | `/api/import` | 导入 | `{ url: "owner/repo" \| full url }` | `{ id, frontmatter }` |
| POST | `/api/refresh/:id` | 重新抓取+重新打 tag | - | `{ frontmatter, changed: bool }` |
| PATCH | `/api/repos/:id` | 前端编辑保存 | `{ tags?, note? }` | `{ ok: true }` |
| GET | `/api/tags` | 当前所有 tag + 计数 | - | `Record<string, number>`(层级聚合) |
| GET | `/api/taxonomy` | 闭集枚举 | - | `Taxonomy` |
| POST | `/api/taxonomy` | 扩展枚举 | `{ add: "frontend/state-mgmt" }` | `{ ok: true }` |
| WS | `md:changed` | Vite 自定义事件 | `{ file, content }` | - |

所有 endpoint 都在 Vite dev server 同源,无 CORS 问题;生产环境用同一 Express。

---

## 7. 模块拆分

### 7.1 后端 (`src/server/`)

```
src/server/
├── index.ts                 # Express 启动 + 注入到 Vite
├── watcher.ts               # chokidar 包装 (atomic + awaitWriteFinish)
├── indexer.ts               # 增量解析 .md → 内存中的 Map<id, Repo>
├── store.ts                 # gray-matter 读写(原子写)
├── github.ts                # Octokit / fetch /repos/{owner}/{repo}
├── claude/
│   ├── client.ts            # Anthropic SDK + retry + cache
│   ├── schema.ts            # 闭集 JSON schema
│   ├── prompt.ts            # system + user 构造
│   └── cache.ts             # 内容哈希 dedup
├── taxonomy.ts              # 闭集枚举加载 + 校验
├── routes/
│   ├── repos.ts
│   ├── import.ts
│   ├── refresh.ts
│   └── tags.ts
└── vite-plugin.ts           # handleHotUpdate → md:changed
```

### 7.2 前端 (`src/web/`)

```
src/web/
├── main.tsx                 # Vite 入口
├── App.tsx                  # 整体布局(树 + 表 + 编辑器三栏)
├── components/
│   ├── TagTree.tsx          # 左侧树形过滤(三态 checkbox)
│   ├── RepoTable.tsx        # TanStack Table v8 + Virtual
│   ├── columns.tsx          # 列定义(stars/language/tags/imported)
│   ├── ImportDialog.tsx     # 输入 URL 弹窗
│   ├── NoteEditor.tsx       # Markdown 编辑器(纯 textarea + preview)
│   ├── TagEditor.tsx        # tag chip 输入(从闭集自动补全)
│   └── TaxonomyManager.tsx  # 扩展枚举的抽屉
├── hooks/
│   ├── useRepos.ts          # SWR 拉 /api/repos
│   ├── useTags.ts           # 标签 + 计数
│   └── useHotReload.ts      # import.meta.hot.on('md:changed')
├── lib/
│   ├── filter.ts            # startsWith 包含子树的纯函数
│   ├── triState.ts          # 三态 checkbox 计算
│   └── markdown.ts          # 简易渲染(react-markdown)
└── styles.css               # Tailwind 入口
```

### 7.3 共享 (`src/shared/`)

```
src/shared/
├── schema.ts                # Zod + 推导类型
├── taxonomy.ts              # 闭集 schema
└── types.ts
```

---

## 8. 实现步骤 (Roadmap)

### Phase 0 — 项目骨架 (0.5 天)
- `pnpm create vite` (react-ts),装好 Tailwind、Zod、gray-matter、chokidar、@anthropic-ai/sdk
- 配 `tsconfig` path alias (`@shared/*`)
- 建 `content/` `index/` `tags/` `src/{server,web,shared}` 目录

### Phase 1 — MVP 后端 (1.5 天)
- `store.ts`: gray-matter 读写,原子写(write tmp + rename)
- `watcher.ts`: chokidar `atomic + awaitWriteFinish` + `ignoreInitial`
- `indexer.ts`: 启动时全量扫,之后增量更新内存 Map
- `routes/repos.ts`: `GET /api/repos`(列表)、`GET /api/repos/:id`(含 body)
- `routes/import.ts`: `POST /api/import` → 抓 GitHub → 调 Claude → 写文件
- `claude/`: structured outputs schema + Haiku 调用 + cache

### Phase 2 — MVP 前端 (1.5 天)
- 三栏布局:`TagTree | RepoTable | NoteEditor`
- `RepoTable`:TanStack Table 列表,列:id/url/stars/language/tags
- `TagTree`:自研 + `triState` 计算
- `NoteEditor`:左 textarea 右 react-markdown 预览
- `ImportDialog`:输入 URL → 调 /api/import → 自动跳到新行

### Phase 3 — HMR + 实时刷新 (1 天)
- `vite-plugin.ts` 的 `handleHotUpdate` 钩 `content/**/*.md`
- 读最新文件内容 → `server.ws.send({type:'custom', event:'md:changed'})`
- 前端 `useHotReload` → 调 SWR mutate 刷新列表/编辑器

### Phase 4 — 编辑体验 (1 天)
- `TagEditor` chip 输入,自动补全自 `taxonomy.json` + 已用 tag
- `TaxonomyManager` 抽屉,允许新增一级/二级
- 标签变更写回 frontmatter(原子)
- PATCH `/api/repos/:id` 实现

### Phase 5 — 增强 (1-2 天,可选)
- 全文搜索(MiniSearch 索引存 `index/search.json`)
- 列钉选(name 永远在最左)
- CSV / JSON 导出
- `GET /api/repos` 加 `?since=24h` 增量
- Batches API 批量回填已有 repo

### Phase 6 — 上线形态 (0.5 天)
- 生产构建:`vite build` + 同一 Express serve `dist/` + `content/`
- README:装/运行/备份说明
- `git init` + 提交,加 `.gitignore`(只要 `.env*`)

---

## 9. 风险与降级

| 风险 | 触发场景 | 降级方案 |
|---|---|---|
| **GitHub API 限频** | 未认证 60 req/h,批量导入很快打爆 | 加 `GITHUB_TOKEN` env(5000/h);导入加 token bucket(1 req/s) |
| **Claude API 限频** | 突发批量 | SDK `maxRetries=5` 自动处理;429 → 指数退避;持续 429 切换 batch API |
| **Claude 返回 confidence < 0.6** | 模糊 README | 标记 `needs_review: true`;UI 显示橙色徽章;不自动写 frontmatter |
| **Schema 漂移**(枚举改了,旧 tag 不在新枚举里) | 用户手动扩展 taxonomy | `taxonomy.ts` 启动时校验所有现存文件,缺失项降级到 `legacy/` 命名空间,不删数据 |
| **.md 写入冲突**(用户在编辑器保存 + 自动 refresh 同时触发) | 罕见 | watcher 检测 mtime;若两次写入间隔 < 500ms,合并 frontmatter 取并集,note 留最新 |
| **闭集枚举被绕过**(Claude 仍输出 enum 外字符串) | structured outputs 强制闭合,理论上不会 | 客户端 Zod 二次校验;失败 → 回退重试 1 次;仍失败 → 标记 needs_review |
| **chokidar 漏事件**(网络盘 / WSL 边界) | 用 SMB/NFS 共享 | `usePolling: true`;但本地场景不开 |
| **大笔记卡编辑器** | 单文件 > 500KB | 改用 CodeMirror 6(预留接口) |
| **token 成本失控** | 用户疯狂导入 | 启动时显示"今日已花 $X";超过阈值要求确认 |
| **本地数据丢失** | 硬盘故障 | 整个项目入 Git;`content/` 是纯文本,diff 友好 |
| **WS 不可达**(生产环境静态托管) | 用户没跑 dev | 生产降级为 GET `/api/repos?since=ts` + 客户端 5s 轮询 |

---

## 10. 引用 (Sources)

### 定价 & 模型
1. [Anthropic — Pricing](https://docs.anthropic.com/en/pricing) — Haiku 4.5 $1/$5 per MTok 定价依据
2. [Anthropic — Errors](https://docs.anthropic.com/en/api/errors) — HTTP 429 自动重试 + 建议 maxRetries=5
3. [Anthropic — Structured outputs](https://docs.anthropic.com/en/build-with-claude/structured-outputs) — `output_config.format` + json_schema
4. [Anthropic — Prompt caching](https://docs.anthropic.com/en/build-with-claude/prompt-caching) — 1.25× 写 / 0.10× 读
5. [Anthropic — Message Batches](https://docs.anthropic.com/en/build-with-claude/batch-processing) — 50% 折扣、100k cap

### GitHub API
6. [GitHub REST API — Get a repository](https://docs.github.com/en/rest/repos/repos#get-a-repository) — `description`/`topics`/`language`/`stargazers_count`/`default_branch`

### Tag 层级模型
7. [StackOverflow — Hierarchical data in relational DB](https://stackoverflow.com/questions/4048151/what-are-the-options-for-storing-hierarchical-data-in-a-relational-database) — 四种经典模型对比
8. [Mike Hillyer — Managing Hierarchical Data in MySQL](https://mikehillyer.com/articles/managing-hierarchical-data-in-mysql/) — nested set 区间模型
9. [Obsidian Help — Tags](https://help.obsidian.md/Editing/Tags) — frontmatter `tags:` + `/` 嵌套
10. [Logseq docs — Pages vs tags](https://docs.logseq.com/#/page/page) — 嵌套页面范式
11. [Roam Research — Tags & filters whitepaper](https://roamresearch.com/#/app/help/page/Vb1Kqkr7d) — outline-as-hierarchy

### UI 模式
12. [Ant Design — Tree component (checkable)](https://ant.design/components/tree) — 三态 checkbox + include-children 语义
13. [AG Grid — Tree data](https://www.ag-grid.com/react-data-grid/tree-data/) — 表格 + 层级筛选示例
14. [TanStack Table v8 — Core Table API](https://tanstack.com/table/latest/docs/api/core/table) — headless table 核心 API
15. [TanStack Table — Column Pinning](https://tanstack.com/table/latest/docs/api/features/column-pinning) — 列钉选
16. [TanStack Table — Pagination Guide](https://tanstack.com/table/latest/docs/guide/pagination) — server-side pagination
17. [TanStack Virtual](https://tanstack.com/virtual/latest/docs/introduction) — 窗口虚拟化
18. [@tanstack/react-table on npm](https://www.npmjs.com/package/@tanstack/react-table) — MIT 许可、v8.x 维护
19. [AG Grid — Getting Started](https://www.ag-grid.com/react-data-grid/getting-started/) — Community MIT / Enterprise 商用
20. [AG Grid — Column Properties](https://www.ag-grid.com/react-data-grid/column-properties/) — 列虚拟化默认开
21. [WAI-ARIA — Grid Pattern](https://www.w3.org/WAI/ARIA/apg/patterns/grid/) — grid ARIA 角色
22. [MDN — CSS Subgrid](https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_grid_layout/Subgrid) — header/body 对齐
23. [react-data-table-component on npm](https://www.npmjs.com/package/react-data-table-component) — 备选轻量表格

### 文件 CMS & 监听
24. [Astro — Content Collections](https://raw.githubusercontent.com/withastro/docs/main/src/content/docs/en/guides/content-collections.mdx) — glob/file loader、自定义 ID
25. [VitePress — Markdown extension](https://raw.githubusercontent.com/vuejs/vitepress/main/docs/en/guide/markdown.md) — YAML frontmatter 内建支持
26. [unified/remark project collection](https://unifiedjs.com/explore/project/remark/) — remark-parse / remark-rehype / remark-frontmatter
27. [chokidar GitHub README](https://raw.githubusercontent.com/paulmillr/chokidar/main/README.md) — `awaitWriteFinish` 与 `atomic: true`

---

**核心要点回顾**:这是 "Obsidian 文件范式 + daily.dev 浏览范式" 的最小实现 — 一个文件 + 一个闭集枚举 + 一棵轻量过滤树 + 一张虚拟滚动表。LLM 用 Haiku 4.5 + structured outputs,闭集用 materialized path,文件用 chokidar + Vite HMR 自定义事件打通实时刷新,5-7 天可到 MVP。