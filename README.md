# gh-curio

个人 GitHub 仓库知识库 —— 多维度标签 + 私有 Markdown 笔记，配合 Claude 驱动的自动打标。

数据完全本地：每个仓库一个 `.md` 文件，git 备份即可。

> **v2 部署形态(2026-08-15 flesh)**: gh-curio 主代码可静态托管(GitHub Pages),数据直接进入用户自己的 GitHub 仓库,LLM API key 与 OAuth token 进入 localStorage。**唯一非静态组件** = 1 个 serverless OAuth 代理函数(详见 [Deploy](#deploy) 段)。零 Node 运行时,零运维成本。详见 [Architecture v2](#architecture-v2) 与 `docs/add.md` §7 DA-37..DA-44。

## 快速开始

```bash
pnpm install
cp .env.example .env       # 填入 ANTHROPIC_API_KEY（可选填入 GITHUB_TOKEN）
pnpm dev                   # → http://localhost:3636
```

需要 Node 22+（已在 Node 24 上测试；Next 15.5.x 的打包产物需要 `worker_threads.markAsUncloneable`，Node 20 上 build 会崩）。pnpm 9.x。

## LLM 配置 & `isLlmEnabled()` 流程

gh-curio 用 Claude / GPT 给新加的 repo 自动建议 tag。整套开关流程如下：

### LLM 相关环境变量

| 变量 | 必需？ | 作用 |
|---|---|---|
| `ANTHROPIC_API_KEY` | 主路径必填 | Anthropic 调用的 key。`~/.claude/settings.json` 的 `env.ANTHROPIC_*` 会被自动加载。 |
| `ANTHROPIC_BASE_URL` | 可选 | Anthropic SDK 的 base URL（用于代理 / 兼容 Anthropic 协议的网关）。 |
| `OPENAI_API_KEY` | OpenAI 路径必填 | OpenAI 调用的 key；`~/.codex/config.toml` 里的 provider 优先于这个 env。 |
| `OPENAI_BASE_URL` | 可选 | OpenAI 调用的 base URL（Azure / 代理 / OpenAI 兼容服务）。 |
| `HTTPS_PROXY` / `HTTP_PROXY` | 可选 | Anthropic SDK 走的代理（`HTTPS_PROXY` 优先）。 |
| `CURIO_LLM_MODEL` | 可选 | 主模型，默认 `anthropic:claude-haiku-4-5`。支持 `anthropic:<m>` / `openai:<m>` / `openai:<codex>:<m>`。 |
| `BUB_MODEL` | 可选 | `CURIO_LLM_MODEL` 的 legacy alias（保留给 chat-agent 分支）。 |
| `CURIO_FALLBACK_MODEL` | 可选 | 主 provider 瞬时失败时的 fallback 模型，默认 `openai:gpt-4o-mini`；设为 `disabled` 关掉。 |
| `CURIO_LLM_ENABLED` | 可选 | 显式关闭 LLM：设 `false` 即便 key 存在也不调用（offline / 批量导入场景）。 |
| `CURIO_LLM_LOG` | 可选 | `silent` 关闭 per-call JSON 日志（测试 / CI 用）。 |
| `NEXT_PUBLIC_LLM_ENABLED` | **不要手设** | 由 `next.config.mjs` 从 `ANTHROPIC_API_KEY` 派生并 inline 到 client bundle，client 端 `lib/llm-status.ts:isLlmEnabled()` 读它。 |

`~/.claude/settings.json` 和 `~/.codex/config.toml` 被自动读取，所以如果你的 Claude Code / Codex CLI 已经配好 key，**通常不需要在 `.env` 里重复写**。

### `isLlmEnabled()` 双实现

同一份语义在 server / client 各实现一次，原因是 client bundle 不能 import `node:fs`：

- **Server** (`lib/llm.ts:isLlmEnabled`)：实际检查 `ANTHROPIC_API_KEY` / `OPENAI_API_KEY`（按 `CURIO_LLM_MODEL` 的 vendor 前缀选 key），并允许 `CURIO_LLM_ENABLED=false` 强制关。
- **Client** (`lib/llm-status.ts:isLlmEnabled`)：不读 key（也不该读），只读 `NEXT_PUBLIC_LLM_ENABLED`。`true` → 显示「自动打标」按钮；`false` / 未设 → 隐藏按钮，server action 也会 graceful 返回 `skipped: true`。

为什么是双实现？`NEXT_PUBLIC_*` 变量会在 build 时被 inline 到 client bundle。如果 server 没设它（典型场景：`ANTHROPIC_API_KEY` 为空时 `next.config.mjs` 会把它设成 `'false'`），UI 就会按"LLM 不可用"渲染，避免给用户展示一个点了会 500 的按钮。

### Fallback model 触发条件

`CURIO_FALLBACK_MODEL` 走 `FallbackLlmProvider`（`lib/llm-provider.ts`），**只在以下瞬时错误时**重试一次到 fallback：

- HTTP `5xx`（provider 内部故障 / 区域 outage）
- HTTP `429`（限流 — fallback 的 vendor 配额是新的）
- 传输层失败：`ECONNRESET` / `ETIMEDOUT` / `fetch failed`

**不会**触发 fallback（直接抛错给上层，避免掩盖真 bug）：

- 鉴权错误（401/403）— key 不对 / 模型无权访问
- Context 过长（413 / `context_length_exceeded`）— 模型选错了
- 响应 parse 失败（schema mismatch）

启用前提：`OPENAI_API_KEY` 已设 + 主 provider 不是 openai（链 openai→openai 只会撞同一面墙两次）。`CURIO_FALLBACK_MODEL=disabled` 可显式关掉整条 fallback 路径。

## 文档

| 文档 | 用途 |
|---|---|
| [PRD](./docs/prd.md) | 产品愿景、目标、用户场景、功能需求（按 epic 分类） |
| [Tasks](./docs/tasks.md) | 当前任务（M*-T* 编号 + P0~P3 优先级，按 milestone 组织） |
| [Design](./docs/design.md) | 方案设计（4+1 view model：Logical / Development / Process / Physical / Scenarios + Decision History） |

新人推荐阅读顺序：`README` → [`docs/prd.md` § 1-4](./docs/prd.md) → [`docs/roadmap.md`](./docs/roadmap.md) P0 段 → [`docs/design.md`](./docs/design.md) 五视图 + 决策历史。

## Docker 自托管（可选）

`Dockerfile` + `docker-compose.yml` + `.dockerignore` 已就位（IF-08-05），用于把 gh-curio 单容器部署到 VPS / Fly.io / Railway / Render 等。

**不是必需**——日常开发 `pnpm dev` 更直接；Docker 面向"24/7 在线 + 数据持久 + 系统维护"的场景。

```bash
# 1. 跟 dev 共用同一个 .env（一份 .env 同时给 pnpm dev 和 docker compose 用）
cp .env.example .env
# 打开 .env 填入 ANTHROPIC_API_KEY（必填才用 LLM 打标）+ CURIO_ADMIN_TOKEN（必填）
# 可选: GITHUB_TOKEN / CURIO_LLM_MONTHLY_BUDGET_USD / HOST_PORT ...

# 2. 启动
docker compose up -d
# → http://<host>          （HOST_PORT 默认 80；容器内永远 listen 3636）

# 想换宿主机端口（不重建镜像）：
HOST_PORT=3636 docker compose up -d
# → http://<host>:3636

# 想让容器本身也跑 80（罕见场景 —— 比如裸 docker run）：
docker run -d --name gh-curio \
  -p 80:80 -e PORT=80 \
  -e CURIO_ADMIN_TOKEN=$(openssl rand -hex 32) \
  -v ./gh-curio-data:/home/node/.gh-curio \
  gh-curio:latest
# → http://<host>
# 镜像里已给 node 加了 cap_net_bind_service，所以非 root 也能 bind 80

# 数据持久在 ./gh-curio-data（bind-mount 到容器内 $USER_ROOT = /home/node/.gh-curio）
# 升级：git pull && docker compose up -d --build
# 卸载：docker compose down  （./gh-curio-data 保留，可手工备到 git）
```

完整 env 模板见 `.env.example`（dev 和 docker 共用同一份）。构建产物是 Next.js standalone bundle（`.next/standalone`），最终镜像 < 200MB（`next.config.mjs` 的 `outputFileTracingIncludes` 把 `data/` + `content/` + `lib/prompts/` 都打进去，所以 LLM 打标用的 prompt 文件不会在 standalone build 后 ENOENT）。

deploy 到 **GitHub Pages 不行**(v0.x 旧版说明)—— v0.x 单进程 Next.js + 本地 fs 的部署模型需要 Node.js runtime + 持久 volume,Pages 不满足;最小可工作 deploy 是单 VPS + Docker,或托管到 Fly.io / Railway。

## Architecture v2(2026-08-15 flesh 起)

**主部署目标 = GitHub Pages 静态 SPA** + 1 个 serverless OAuth 代理函数。v2 把 gh-curio 重构为纯前端 SPA,数据进入用户自己 GitHub 仓库,LLM API key / OAuth token 进入 localStorage:

```
┌─────────────────────────────────────────────────────────────┐
│  GitHub Pages (静态托管)                                     │
│  ┌─────────────────────────────────────────────────────┐    │
│  │ gh-curio SPA (Next.js export → HTML + JS + CSS)     │    │
│  │ localStorage: token + llm api key + config          │    │
│  └─────────────────────────────────────────────────────┘    │
└─────────────────────────────────────────────────────────────┘
            │                                       │
            │ Contents API (CORS OK)                │ HTTPS
            ▼                                       ▼
┌──────────────────────────┐         ┌────────────────────────────────┐
│  User GitHub repo        │         │  Cloudflare Worker (1 个)      │
│  repos/ + tags/          │         │  POST /api/oauth/exchange      │
│  .gh-curio/{audit,       │         │  持 GITHUB_CLIENT_SECRET       │
│  refresh-log,feed.xml}/  │         │  POST /api/llm-proxy (可选)    │
│  taxonomy.yml            │         │  仅 OpenAI / Custom LLM 兜底   │
└──────────────────────────┘         └────────────────────────────────┘
```

- **G-19** 可部署到 GitHub Pages — 主代码 `next export` 输出静态文件,直接 push 到 Pages 可访问,无需 Docker / VPS / Node 运行时。
- **G-20** GitHub App OAuth 5 分钟 onboarding — 首次访问 → 看到「Connect to GitHub」CTA → 点按钮跳授权 → callback 5s 内拿到 token → 选目标 repo → 进入主界面(详见 `docs/prd.md` §4 UC-V + tasks.md UC-23-01)。
- **G-21** 数据 100% 在用户自己的 git repo — 任意浏览器 / 任意设备访问 = 同一 GitHub repo Contents API 拉取;新增 / 编辑 / 删除 = git commit;备份 = `git clone`;迁移 = 换浏览器 + OAuth 登录。

> 旧部署模式(v0.x 单进程 Next.js + 本地 fs + Docker)在 git 历史保留,代码 archive 在 tag `v0.x-last`;v2 主分支走纯静态 SPA 路径。

## Deploy

### 方式 1(推荐,v2):GitHub Pages + Cloudflare Worker

1. **Fork gh-curio repo**
2. **创建 GitHub App** — 在 https://github.com/settings/apps/new 注册一个新 GitHub App:
   - Homepage URL = `https://<user>.github.io/gh-curio`
   - Callback URL = `https://<user>.github.io/gh-curio/oauth/callback`
   - Permissions: `Contents` = Read & write, `Metadata` = Read-only
   - 生成 Client ID + Client Secret(下一步要用)
3. **部署 Cloudflare Worker** — 在 https://workers.cloudflare.com/ 创建 1 个 Worker,粘贴 `functions/oauth/exchange.ts`(详见 `docs/add.md` §DA-37 + IF-28-08),设置 env:
   - `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET`(上一步)
   - `ALLOWED_ORIGIN` = `https://<user>.github.io`
4. **配置 GitHub Secrets** — fork 的 repo Settings → Secrets 加:
   - `NEXT_PUBLIC_OAUTH_PROXY_URL` = `<Worker URL>`
   - `NEXT_PUBLIC_GITHUB_CLIENT_ID` = `<Client ID>`
5. **build + push** — `pnpm install && pnpm build && pnpm export`,把 `out/` 目录 push 到 fork repo 的 `gh-pages` 分支
6. **访问** `https://<user>.github.io/gh-curio` → 点 Connect to GitHub → 完成

Cloudflare Worker 免费额度 100k req/天对个人使用足够。

### 方式 2(legacy,v0.x 归档):单 VPS + Docker

> 仅在 v2 不可用或团队内部部署场景下使用;不在 v2 主分支维护。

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

### 个人 taxonomy 覆盖 (v0.5 / UC-04-07)

觉得默认 taxonomy 不够贴合自己的技术栈？在 `$USER_ROOT/taxonomy.yml`
里加自己独有的 tag（同 `(dimension, slug)` 覆盖系统项）或在 `disabledDeps`
里禁掉某条 dependency 规则。文件路径:

```
$USER_ROOT/taxonomy.yml
```

完整骨架示例：

```yaml
# 个人扩展 — 同 (dimension, slug) 覆盖系统同名 tag；新 slug 自动追加
tags:
  - slug: workflow
    dimension: shape
    parent: null
    name_i18n:
      zh: 工作流
      en: Workflow
  - slug: radar
    dimension: modality
    parent: null
    name_i18n:
      zh: 雷达数据

# 禁用某条默认 dependency 规则（hash 来自 `pnpm hash-dep`）
disabledDeps:
  - 8f3a1c0d9e2b
```

合并语义：系统 + 用户，**同名 slug 用户覆盖系统**；user 文件缺失即
不使用覆盖，定义错误会抛出错误信息（不会静默退化到系统值）。修改完
**重启 dev** 或在 `/admin` 点「Reload taxonomy」按钮触发 reload。
提交到自己的 git 仓库后多设备 / 重装自动加载，不用 PR 改源码。

## 许可证

## 许可证

MIT —— 你的知识，你掌控。
