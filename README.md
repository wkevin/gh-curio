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
.env.example        ANTHROPIC_API_KEY / GITHUB_TOKEN / GALLAY_LLM_MODEL
```

## 标签约定

- **每个仓库一个 MD 文件**：`content/repos/<owner>__<name>.md`（使用双下划线，因为 owner/name 可以包含 `.` 和 `-`）。
- **每个标签一个 MD 文件**：`content/tags/<dimension>/<slug>.md`（frontmatter 中标识该标签）。
- **GitHub 来源字段**在刷新时被覆盖：`stars, forks, watchers, openIssues, defaultBranch, language, languages, license, createdAt, pushedAt, fetchedAt`。
- **用户字段**在刷新时保留：`title, description, tags, reviewStatus, priority, confidence, personalRating, relatedRepos, references, body`。

## LLM 自动打标

`addRepoAction` 会自动调用 Claude（默认使用 Haiku 4.5），传入封闭词表的 taxonomy。服务端会校验建议：丢弃不在 `taxonomy.yml` 中的 slug，低置信度的会标记 `needsReview: true`。在用户跳转至详情页之前，UI 会显示这些建议。

在 `.env` 中设置 `GALLAY_LLM_ENABLED=false` 可禁用此功能。

## 许可证

MIT —— 你的知识，你掌控。
