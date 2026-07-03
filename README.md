# gh-curio

个人 GitHub 仓库知识库 —— 多维度标签 + 私有 Markdown 笔记，配合 Claude 驱动的自动打标。

数据完全本地：每个仓库一个 `.md` 文件，git 备份即可。

## 快速开始

```bash
pnpm install
cp .env.example .env       # 填入 ANTHROPIC_API_KEY（可选填入 GITHUB_TOKEN）
pnpm dev                   # → http://localhost:3636
```

需要 Node 20+（已在 Node 24 上测试）。pnpm 9.x。

## 文档

| 文档 | 用途 |
|---|---|
| [PRD](./docs/prd.md) | 产品愿景、数据模型、架构、里程碑现状 |
| [Backlog](./docs/backlog.md) | 当前待办任务（按 P0/P1 + 里程碑组织） |
| [原始规范 idea.md](./docs/idea.md) | v0.1 中文 spec（历史快照） |

新人推荐阅读顺序：`README` → [`docs/prd.md` § 1-4](./docs/prd.md) → [`docs/prd.md` § 5-6](./docs/prd.md) → [`docs/backlog.md`](./docs/backlog.md) TL;DR。

## 开发

```bash
pnpm dev         # 起 dev server（端口 3636）
pnpm test        # vitest
pnpm typecheck   # tsc --noEmit
pnpm lint        # next lint
```

数据目录默认 `~/.gh-curio`，可由 `CURIO_USER_DIR` 环境变量覆盖。

## 标签约定速览

- 仓库 MD 文件: `$USER_ROOT/repos/<owner>__<name>.md`（双下划线分隔 owner/name）
- 标签笔记 MD 文件: `$USER_ROOT/tags/<dimension>/<slug>.md`
- 4 个 tag 维度: `shape` / `modality` / `task` / `domain-app`（闭集 taxonomy，见 `data/taxonomy.yml`）
- 详细字段定义、GitHub vs 用户字段划分规则：见 [`docs/prd.md` § 5](./docs/prd.md)

## 许可证

MIT —— 你的知识，你掌控。
