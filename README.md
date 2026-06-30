# repo-gallay

个人 GitHub 仓库知识库 —— 多维度标签 + 私有 Markdown 笔记，配合 Claude 驱动的自动打标。

原始规范请参阅 [`idea.md`](./idea.md)，M2 数据层的技术决策请参阅 [`RESEARCH.md`](./RESEARCH.md)。

## 快速开始

```bash
pnpm install
cp .env.example .env       # 填入 ANTHROPIC_API_KEY（可选填入 GITHUB_TOKEN）
pnpm dev                   # → http://localhost:3000
```

需要 Node 20+（已在 Node 24 上测试）。pnpm 9.x。

## 已完成内容（M2 里程碑）

- **数据层**（`lib/`）— frontmatter Zod schema、原子写入、文件级锁、分类树、GitHub Octokit 抓取器、LLM 自动打标器、仓库/标签 CRUD。
- **Server Actions**（`server/actions/`）— `addRepoAction`、`refreshRepoAction`、`updateRepoTagsAction`、`updateRepoNotesAction`、`deleteRepoAction`，以及对应的标签操作。
- **页面**（`app/`）— 显示仓库数量的首页、`/repos/new` 表单（M7）、`/repos/[slug]` 详情页、`/tags` 标签树（M6 只读）。
- **测试**（`lib/__tests__/`）— 6 个测试文件，约 50 个用例。运行命令：`pnpm test`。

## 尚未完成

- **M4** — 基于 TanStack Table 的仓库列表，支持多标签过滤。
- **M5** — Markdown 编辑器，带防抖自动保存 + `AI Suggest Tags` 重新运行按钮。
- **M6** — 标签详情页，带笔记编辑器 + 反向链接（哪些仓库使用了此标签）。
- **M8** — 暗黑模式优化、键盘快捷键、回收站恢复 UI、初始化种子数据。

## 项目结构

```
app/                Next.js App Router
  layout.tsx        顶部导航（Repos / Tags / Add Repo）
  page.tsx          首页 — 展示来自数据层的仓库数量
  repos/
    new/            添加仓库表单（调用 addRepoAction）
    [slug]/         详情页
  tags/             标签树
lib/                M2 数据层
  path.ts           slug ↔ 文件名、GitHub URL 解析
  frontmatter.ts    gray-matter + Zod schema + 原子写入
  lock.ts           proper-lockfile 带超时
  taxonomy.ts       Zod schema + 树构建器 + 添加/删除
  repo-store.ts     仓库 CRUD，刷新时保留用户字段
  tag-store.ts      标签 CRUD + 级联清理
  github.ts         Octokit 封装（默认抓取器）
  scraper.ts        轻量封装 — 若 scripts/scraper/index.js 存在则使用 CLI 抓取器
  llm.ts            Anthropic SDK + 结构化输出 + 缓存 + 封闭词表校验
  ai-schemas.ts     标签建议的 JSON schema
  __tests__/        vitest，fork-pool 隔离
server/
  actions/
    repos.ts        仓库 Server Actions
    tags.ts         标签 Server Actions
content/            ★ 数据存放在此（每个仓库/标签一个 .md 文件）
  repos/
  tags/{shape,modality,task,domain-app}/
data/
  taxonomy.yml      标签词表（4 个维度 × 带父子层级的标签）
  config.json       UI 偏好配置
.env.example        ANTHROPIC_API_KEY / GITHUB_TOKEN / GALLAY_LLM_MODEL / GALLAY_FALLBACK_MODEL
```

## 标签约定

- **每个仓库一个 MD 文件**：`content/repos/<owner>__<name>.md`（使用双下划线，因为 owner/name 可以包含 `.` 和 `-`）。
- **每个标签一个 MD 文件**：`content/tags/<dimension>/<slug>.md`（frontmatter 中标识该标签）。
- **GitHub 来源字段**在刷新时被覆盖：`stars, forks, watchers, openIssues, defaultBranch, language, languages, license, createdAt, pushedAt, fetchedAt`。
- **用户字段**在刷新时保留：`title, description, tags, reviewStatus, priority, confidence, personalRating, relatedRepos, references, body`。

## LLM 自动打标（"smart tagger"）

`addRepoAction` 会自动调用 Claude（默认使用 Haiku 4.5），传入封闭词表的 taxonomy。
服务端会校验建议：丢弃不在 `taxonomy.yml` 中的 slug，低置信度的会标记
`needsReview: true`。在用户跳转至详情页之前，UI 会显示这些建议（带 tag 中文名 +
description，方便快速确认）。

### 输入信号

为了让打标更准，prompt 现在喂给模型这些信号：

| 字段 | 来源 | 作用 |
| --- | --- | --- |
| `readme` | GitHub | 主体内容（取前 4000 字符，优先在 `## ` 节处切断） |
| `topics` | GitHub | 主题列表（最多 20 个） |
| `language` / `license` | GitHub | 语言 + 许可证 |
| `description` | GitHub | 简介 |
| `repoTitle` | `owner/name` | 命名模式（如 `transformers`、`next.js` 自带领域信号） |
| `stars` / `forks` | GitHub | 流行度（"10k stars 表明是主流库"） |
| `pushedAt` | GitHub | 活跃度（影响置信度校准） |

### 提示词设计

系统提示词让模型先在脑中用 1-2 句话"理解仓库"（**不输出**这一步），再映射到 tag。
rationale **必须**引用一个具体信号（README 某行 / topic / 仓库名 + 流行度），禁止
"looks like a library" 这类泛泛而谈。taxonomy 中每个 tag 的 `description` 字段
（来自 `data/taxonomy.yml`）也一并塞进 prompt，让模型能区分 `embedding`（产生
向量表示）和 `retrieval`（查找+排序）这种相近 tag。

### 模型选择

- 主模型通过 `GALLAY_LLM_MODEL` 配置，默认 `anthropic:claude-haiku-4-5`。
  可加 `vendor:` 前缀切换 provider（`anthropic:` / `openai:`）。
  `BUB_MODEL` 作为历史 alias 也支持（chat agent 分支沿用了这个名字）。
- 主调用因 5xx / 429 / 网络错误失败时，触发器会自动用
  `GALLAY_FALLBACK_MODEL`（默认 `openai:gpt-4o-mini`）重试一次 —
  默认走不同 vendor，避免同一家供应商的全局故障连累 fallback。鉴权、
  上下文超长、结构化输出错误这些**不**是 transient 的问题不会触发 fallback，
  会直接把真实原因冒泡给用户。

### Re-suggest（不改 README、只重打标）

详情页的 `Claude suggested` 卡片右上角新增 **Re-suggest** 按钮：
- 不打 GitHub（用 MD 文件里已缓存的 `readme` / `topics` / `language` / `description`）
- 重新跑一遍 LLM
- 把新建议写回 `llmSuggestedTags` + `llmNeedsReview` frontmatter
- 触发 `router.refresh()` 重新拉服务端组件

跟现有 `Refresh` 按钮的区别：Refresh 会重新打 GitHub + 重新打标；Re-suggest 只
重打标，便宜很多，适合"我手动改了 README / 改了 taxonomy"之后快速重打。

### 关闭

在 `.env` 中设置 `GALLAY_LLM_ENABLED=false` 可禁用此功能。

## 许可证

MIT —— 你的知识，你掌控。
