# gh-curio

个人 GitHub 仓库知识库 —— 多维度标签 + 私有 Markdown 笔记，配合 Claude 驱动的自动打标。

数据完全本地：每个仓库一个 `.md` 文件，git 备份即可。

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

HTTPS 终止不在本项目里——v1 起 caddy 抽到了宿主机上独立的 `/home/ubuntu/kscripts/server/caddy/`，一个 caddy 同时服务 gh-curio / bctimes / 未来还要加的 kb-curio / au-curio。

### 启动流程

1. 准备外部 caddy（一次性的）：

   ```bash
   cd /home/ubuntu/kscripts/server/caddy
   docker compose up -d
   ```

   caddy 用 `network_mode: host` 直接绑宿主机 80/443：`:80` 出静态站，`:443`
   反代到 `127.0.0.1:3636`。证书是手工签发的固定自签证书（SAN 覆盖公网 IP +
   域名）——国内未备案域名走 dnspod 解析时 80/443 流量会被 webblock，
   Let's Encrypt 的 HTTP-01 挑战拿不到响应，签不下来，所以固定证书更省事。

2. 启动 gh-curio（loopback 3636 → caddy → 公网 443）：

   ```bash
   cd /home/ubuntu/gh-curio
   cp .env.example .env
   # 打开 .env 填入 ANTHROPIC_API_KEY（必填才用 LLM 打标）+ CURIO_ADMIN_TOKEN（必填）
   # 可选: GITHUB_TOKEN / CURIO_LLM_MONTHLY_BUDGET_USD / HOST_PORT=...
   docker compose up -d
   # → https://<你的域名或公网 IP>      （caddy 反代到 127.0.0.1:3636）
   ```

   想换宿主机上的 loopback 端口（默认 3636；只有当本机 3636 被占时才需要）：

   ```bash
   HOST_PORT=3939 docker compose up -d
   ```

   记得同步改 caddy 栈的 `Caddyfile` 里 `reverse_proxy 127.0.0.1:3939`，然后 `docker compose restart caddy`。

   没有反代、想让应用直接对外暴露（**会失去 loopback 隔离**）：

   ```bash
   BIND_ADDR=0.0.0.0 docker compose up -d
   ```

3. 本地调试（绕过 caddy，直连 gh-curio）：

   ```bash
   curl http://127.0.0.1:3636/    # 注意：走 Host: 127.0.0.1，
                                  # 某些路由可能因 Host 头不对而 500
   ```

### 跳过 caddy（裸 `docker run`，无 TLS）

```bash
docker run -d --name gh-curio \
  -p 80:80 -e PORT=80 \
  -e CURIO_ADMIN_TOKEN=$(openssl rand -hex 32) \
  -v ./gh-curio-data:/home/node/.gh-curio \
  gh-curio:latest
# → http://<host>
# 镜像里已给 node 加了 cap_net_bind_service，所以非 root 也能 bind 80
```

### 维护

- 数据持久在 `./gh-curio-data`（bind-mount 到容器内 `$USER_ROOT = /home/node/.gh-curio`）
- 分类词典 `./data`（`taxonomy.yml` + `config.json`）也 bind-mount 到 `/app/data` —— UI 里改的标签直接落进仓库，**重建不丢**
- 升级 gh-curio：`git pull && docker compose up -d --build`
  - ⚠️ 因为 `data/taxonomy.yml` 入库且容器可写，**UI 改完先 commit 再 pull**，否则 `git pull` 会拒绝合并本地改动
- 升级 / 改 caddy 配置：`cd /home/ubuntu/kscripts/server/caddy && docker compose restart caddy`
- 卸载 gh-curio：`docker compose down`（`./gh-curio-data` 保留，可手工备到 git）
- 卸载 caddy：`cd /home/ubuntu/kscripts/server/caddy && docker compose down [-v]`（`-v` 同时清掉证书）

完整 env 模板见 `.env.example`（dev 和 docker 共用同一份）。构建产物是 Next.js standalone bundle（`.next/standalone`），最终镜像 < 200MB（`next.config.mjs` 的 `outputFileTracingIncludes` 把 `data/` + `content/` + `lib/prompts/` 都打进去，所以 LLM 打标用的 prompt 文件不会在 standalone build 后 ENOENT）。

deploy 到 **GitHub Pages 不行**——Pages 只服务静态 HTML。本应用的 `$USER_ROOT` fs 写、Server Actions、长跑 daemon（IF-25-01 refresh scheduler）都要求 Node.js runtime + 持久 volume。最小可工作 deploy 是单 VPS + Docker + 外部 caddy，或托管到 Fly.io / Railway。详见 `docs/add.md` §5.1 部署拓扑 + §5.2 外部 Caddy 反向代理。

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
