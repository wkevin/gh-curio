# gh-curio — Design

> 最后更新: 2026-07-09
> 文档范式: [4+1 View Model](https://en.wikipedia.org/wiki/4%2B1_architectural_view_model) (Kruchten 1995) —— 用 5 个视图描述软件架构。

## 视图导航

| 视图                | 回答的问题                       | 章节                               |
| ------------------- | -------------------------------- | ---------------------------------- |
| 1. **Logical**      | 系统由哪些对象组成？             | [§1](#1-logical-view-领域模型)     |
| 2. **Development**  | 代码如何组织？模块/包/依赖？     | [§2](#2-development-view-模块结构) |
| 3. **Process**      | 运行时怎么工作？线程/进程/通信？ | [§3](#3-process-view-运行时流程)   |
| 4. **Physical**     | 怎么部署？服务器/容器/网络？     | [§4](#4-physical-view-部署拓扑)    |
| 5. **+1 Scenarios** | 关键流程怎么走通？               | [§5](#5-scenarios--use-cases)      |

> **配套文档**：[`prd.md`](./prd.md)（产品向）· [`roadmap.md`](./roadmap.md)（开发计划）· [`decisions/`](./decisions/)（决策记录）

---

## 1. Logical View — 领域模型

### 1.1 核心实体

```
┌─────────────────────────────────────┐
│             Repo                     │
├─────────────────────────────────────┤
│ slug: string (owner/name)            │
│ title / description / language       │
│ stars / forks / openIssues            │
│ topics: string[]                     │
│ createdAt / pushedAt                  │
│ info.json mtime = 抓取时间           │
└─────────────────────────────────────┘
            │ 1
            │
            ▼ N
┌─────────────────────────────────────┐
│      TagBuckets (4 维度)             │
├─────────────────────────────────────┤
│ shape: string[]                      │
│ modality: string[]                   │
│ task: string[]                       │
│ domain-app: string[]                  │
└─────────────────────────────────────┘
            ▲ N
            │
            │ N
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

### 1.2 数据契约（per-repo）

- **`info.json`** — GitHub 抓取的**事实**（不可变快照）。`mtime` = 抓取时间。**不含** tag / 派生字段。
- **`readme.md`** — GitHub README 原文**事实**（无 frontmatter，body 即 README）。`MAX_README_BYTES=512KB`。
- **`notes.md`** — 用户 + LLM **派生数据**：
  - frontmatter: `tags` / `llmSuggestedTags` / `reviewStatus` / `priority` / `personalRating` / `relatedRepos` / `references` / `llmNeedsReview`
  - body: 自由 Markdown 笔记

> 详细 schema 见 `lib/info-schema.ts`（info.json）+ `lib/notes-schema.ts`（notes.md）+ `lib/taxonomy-schema.ts`（taxonomy）。

---

## 2. Development View — 模块结构

### 2.1 目录树

```
gh-curio/
├── app/                # Next.js 15 App Router（RSC + Server Actions）
│   ├── repos/         # 仓库列表 / 详情 / 添加 / 编辑
│   ├── tags/          # 标签列表 / 详情
│   ├── admin/         # 管理页面（token 鉴权）
│   ├── settings/      # 看板
│   ├── trash/         # 软删除回收站
│   └── api/           # REST 端点（export / admin login）
├── components/         # 共享 UI（client components）
│   ├── tag-chip.tsx    # tag chip 渲染
│   ├── tag-editor.tsx  # tag 编辑
│   ├── note-editor.tsx # 笔记编辑
│   ├── repo-*          # 仓库相关
│   └── admin-*         # 管理相关
├── server/             # Server Actions（隔离 fs / 业务逻辑）
│   └── actions/
│       ├── repos.ts    # addRepo / refresh / updateTags / delete
│       └── tags.ts     # addTag / deleteTag / updateNote
├── lib/                # 业务库（client-safe + server-only 混合）
│   ├── repo-store.ts   # CRUD 仓库
│   ├── tag-store.ts    # CRUD tag 笔记
│   ├── taxonomy*.ts    # taxonomy 加载 / 编辑
│   ├── llm*.ts         # LLM 抽象（Anthropic / OpenAI 双 vendor）
│   ├── github.ts       # Octokit 抓取
│   ├── cache.ts        # 7d TTL on-disk cache
│   ├── lock.ts         # proper-lockfile 文件锁
│   ├── config.ts       # data/config.json 加载 + Zod
│   ├── ui-visibility.ts # M13 矩阵
│   └── permissions.ts  # server action 防御
├── docs/               # 文档（prd / roadmap / design / decisions）
├── e2e/                # Playwright E2E 测试
├── scripts/             # CLI 工具（batch-retag 等）
├── .claude/            # Claude Code 集成（commands / skills / settings）
├── middleware.ts       # admin 鉴权（/admin* 路径拦截）
├── data/               # 仓库配置（git 入库：taxonomy.yml / config.json）
└── $USER_ROOT/         # 用户数据（运行时生成，不入 git）
    └── .gh-curio/
        ├── repos/      # per-repo info.json / notes.md / readme.md
        ├── tags/       # per-tag 笔记
        └── .trash/     # 软删除
```

### 2.2 模块依赖图（简化）

```
[UI components] ──► [server/actions] ──► [lib/store / github / llm / config]
                                              │
                                              ▼
                                       [文件系统 + GitHub API + LLM API]
```

> client components 不能直接 import server-only lib（避免 `node:fs` 拉入 client bundle）。
> 通过 `lib/client-safe-*.ts` 边界文件（type-only 或纯逻辑）。

---

## 3. Process View — 运行时流程

### 3.1 关键序列

#### AddRepo 流程

```
[User]  ─► [app/repos/new/page.tsx (RSC)]
              │
              │ form submit (RSC action)
              ▼
        [server/actions/repos.ts: addRepoAction]
              │
              ├─► [lib/scraper: runScraper]
              │       │
              │       ├─► [lib/github: fetchRepoMeta + fetchRepoReadMe] ─► GitHub API
              │       │
              │       └─► [lib/cache: 7d TTL]
              │
              ├─► [lib/llm: buildSuggestInputForSlug] ──► [read readme.md + info.json]
              │
              ├─► [lib/llm: suggestTags] ──► [lib/llm-provider]
              │                                              │
              │                                              ├─► Anthropic SDK
              │                                              │       (or proxy baseURL)
              │                                              │
              │                                              └─► OpenAI SDK
              │                                                      (or proxy baseURL)
              │
              ├─► [lib/repo-store: writeRepoInfo + writeRepoReadme]
              │
              └─► [lib/repo-store: writeRepoNotes (llmSuggestedTags)]
```

#### ReSuggest 流程（用户点"重新建议"按钮）

```
[User] ─► [components/re-suggest-button.tsx]
              │
              ▼
        [server/actions/repos.ts: reSuggestTagsAction]
              │
              ├─► [lib/llm: buildSuggestInputForSlug (slug, freshMeta?)]
              │
              ├─► [lib/llm: suggestTags]
              │
              └─► [lib/repo-store: patchRepo (覆盖 llmSuggestedTags)]
                       │
                       └─► [revalidatePath('/repos/<slug>')]
```

### 3.2 进程模型

- **Next.js dev (HMR)**: 单 Node.js 进程，`lib/llm-provider` 用 `globalThis` 缓存 SDK 客户端，`module.hot.dispose` 主动失效
- **Next.js prod**: 单 Node.js 进程（自包含），无外部 worker / queue
- **LLM 调用**: 同步 HTTP（无流式，可考虑 v2 加 streaming）
- **GitHub API 抓取**: 同步 HTTP（首抓 + 7d 内 cache 命中）
- **SSE 通道**: `app/api/events/route.ts` 推送文件变更（chokidar → `router.refresh()`）

---

## 4. Physical View — 部署拓扑

### 4.1 部署形态

```
┌────────────────────────────────────────────────────┐
│              User machine (单用户本地)              │
│                                                     │
│  ┌──────────────────────────────────────────────┐  │
│  │   Next.js 15 dev / prod (Node.js)            │  │
│  │                                                │  │
│  │  ┌────────────────┐  ┌─────────────────────┐  │  │
│  │  │ Next.js Server │  │ SDK Clients (cached)│  │  │
│  │  │   Port 3000    │  │ Anthropic + OpenAI  │  │  │
│  │  └────────────────┘  └─────────────────────┘  │  │
│  │           │                                    │  │
│  │           │  HTTPS / HTTPS_PROXY             │  │
│  └───────────┼────────────────────────────────────┘  │
│              │                                       │
└──────────────┼───────────────────────────────────────┘
               │
               ▼
        ┌─────────────────────┐
        │  GitHub REST API    │
        │  api.github.com     │
        │  (60/h unauth,      │
        │  5000/h with token) │
        └─────────────────────┘
               │
               ▼
        ┌─────────────────────┐
        │  LLM Provider       │
        │  (Anthropic /       │
        │   OpenAI compatible │
        │   proxy possible)   │
        └─────────────────────┘
```

### 4.2 数据存储

- **`data/`** — 仓库配置（`taxonomy.yml` + `config.json`），git 入库
- **`~/.gh-curio/`** — 用户运行时数据（repos/ + tags/ + .trash/ + .llm-stats.json），不入 git
- **缓存** — 7d TTL on-disk cache in `~/.gh-curio/`

### 4.3 环境变量

| 变量                                         | 必需   | 用途                                                      |
| -------------------------------------------- | ------ | --------------------------------------------------------- |
| `GITHUB_TOKEN`                               | 推荐   | 5000/h 限速（vs 60/h 未认证）                             |
| `ANTHROPIC_API_KEY` / `ANTHROPIC_AUTH_TOKEN` | 二选一 | LLM 调用（兼容新旧 SDK 变量名）                           |
| `ANTHROPIC_BASE_URL`                         | 否     | 代理（如 minimaxi: `https://api.minimaxi.com/anthropic`） |
| `OPENAI_API_KEY`                             | 否     | OpenAI vendor 或 fallback                                 |
| `OPENAI_BASE_URL`                            | 否     | OpenAI 代理                                               |
| `CURIO_LLM_MODEL`                            | 否     | 默认 `MiniMax-M3` 或 `claude-haiku-4-5`                   |
| `CURIO_FALLBACK_MODEL`                       | 否     | fallback（默认 `openai:gpt-4o-mini`）                     |
| `CURIO_LLM_LOG`                              | 否     | `silent` 禁声 LLM 日志                                    |
| `CURIO_LLM_ENABLED`                          | 否     | `false` 完全关掉 LLM                                      |
| `CURIO_ADMIN_TOKEN`                          | 推荐   | `/admin` 页 token 鉴权                                    |
| `CURIO_USER_DIR`                             | 否     | 用户数据根（默认 `~/.gh-curio/`）                         |
| `HTTPS_PROXY` / `HTTP_PROXY`                 | 否     | 走 undici ProxyAgent（Anthropic / OpenAI SDK 都支持）     |

---

## 5. Scenarios / Use Cases

### 5.1 日常浏览（主流程）

```
[User] → 首页（卡片/列表视图）
       → sidebar 选 tag 筛选（M4-T4 三态：include/only/exclude）
       → 点 repo card → 详情页
       → 看 README 渲染 + tag 列表 + 笔记
```

### 5.2 添加新 repo

```
[User] → /repos/new
       → 粘贴 URL（owner/name 或 https://github.com/...）
       → form submit
       → addRepoAction:
          1. fetchRepoMeta (GitHub API) + fetchRepoReadme
          2. writeRepoInfo + writeRepoReadme (新文件结构)
          3. suggestTags (LLM) → writeRepoNotes (llmSuggestedTags)
       → 跳详情页
       → 用户手动选 LLM 建议 → 调 updateRepoTagsAction
```

### 5.3 复习老 repo + 重新打标

```
[User] → 详情页
       → 改笔记 / 改 tag
       → 点"重新建议"按钮
       → reSuggestTagsAction:
          1. buildSuggestInputForSlug (读 readme.md + info.json)
          2. suggestTags → patchRepo (覆盖 llmSuggestedTags)
       → 页面 refresh，AI 建议 list 出现
```

### 5.4 集中管理（admin token）

```
[User] → 访问 /admin (URL 直接输入)
       → middleware 拦截 → 跳 /admin/login
       → 输入 CURIO_ADMIN_TOKEN → 写 httpOnly cookie
       → 跳 /admin → 看到 uiVisibility 矩阵 toggle
       → toggle 某个字段 → 调 updateUiVisibilityAction
       → 退出 admin 只需清 cookie（登出 / 关浏览器）
```

### 5.5 软删除 + 恢复

```
[User] → 详情页 → Delete → 二次确认
       → deleteRepoAction: mv repos/<slug> → .trash/<slug>.<ts>/
       → 跳 /trash → 看到所有已删除 repo
       → Restore → mv 回 repos/
       或
       → Permanently delete → rm -rf
```

---

## ADR 摘要

5 个核心架构决策详见 [§6 Decision History](#6-decision-history)：

---

## 6. Decision History

> 5 个核心架构决策。**Context / Decision / Consequences** 模式（"为什么"）——
> commit message 只记"改了什么"，ADR 记"为什么"。

### 6.1 LLM cache 7 天 TTL

**Status**: Accepted (2026-07-09)

**Context**: gh-curio 用 LLM 给每个新 repo 打标（`lib/llm.ts:suggestTags`）。GitHub REST API 未认证限 60 req/h，LLM 按 token 计费；用户重复访问同一 repo 时浪费配额和钱。

**Decision**: **`META_TTL_MS = 7 * 24 * 60 * 60 * 1000`**（`lib/cache.ts`）。`info.json` mtime 即抓取时间真相；缓存命中直接读 mtime，不重抓 GitHub。**LLM 每次重跑**（不受 7d 限制）—— model update 立即生效。

**Consequences**:

- ✅ GitHub API 流量减少到 1/7
- ✅ 二次 addRepo 秒级
- ⚠️ 7d 后 repo metadata 过期（用户手动 `Refresh` 强制）

### 6.2 dark mode FOUC-free inline script

**Status**: Accepted (2026-07-09)

**Context**: 主题切换若在 React `useEffect` 里设 class，hydrate 前后会闪 1-2 帧（FOUC）。

**Decision**: `<head>` 注入 inline script（`app/layout.tsx`），paint 前同步执行：

```js
var t = localStorage.getItem("gh-curio-theme");
var prefers = matchMedia("(prefers-color-scheme: dark)").matches;
var dark = t === "dark" || (t !== "light" && prefers);
document.documentElement.classList.toggle("dark", dark);
```

包 `try/catch` 容错（private-browsing localStorage 抛错 / 老浏览器无 matchMedia）。

**Consequences**:

- ✅ 零 FOUC
- ✅ 与 React state 解耦
- ⚠️ 严格 CSP 环境需 `'unsafe-inline'`
- ⚠️ 无法 React DevTools 调试

### 6.3 repo 三文件拆分（info.json / notes.md / readme.md）

**Status**: Accepted (2026-07-09)

**Context**: 早期单文件 `<owner>__<name>.md` 混合 GitHub 字段 + 用户编辑 + LLM 输出 + 笔记。重抓 GitHub 覆盖用户编辑、git diff 看不清谁改了什么、YAML 解析慢、YAML+Markdown 职责混淆。

**Decision**: **每 repo 一个目录** `<owner>__<name>/`，**三文件**：

- `info.json` — GitHub 抓的事实（JSON，Zod 校验，mtime = 抓取时间）
- `readme.md` — GitHub README 原文（无 frontmatter，body 即 README）
- `notes.md` — 用户 + LLM 派生数据（Zod frontmatter + Markdown body）

**关键设计**：

- `info.json` **不含** tag / reviewStatus / personalRating 等用户 / LLM 字段
- `notes.md` **不含** stars / forks 等 GitHub 字段
- 文件可选性：`info.json` 必有，`readme.md` / `notes.md` 可选

**Consequences**:

- ✅ **重抓不覆盖用户编辑**
- ✅ **git diff 清晰**（3 文件分别记 3 类变更）
- ✅ **list 性能**（JSON 解析快）
- ⚠️ 旧扁平文件需 lazy migration
- ⚠️ 跨文件 rebuild 不可能（info/notes 独立）

### 6.4 tag path-style slug + name_i18n 多语言

**Status**: Accepted (2026-07-09)

**Context**: tag 系统两层：4 dim + 每 dim 多 tag。flat slug 在 4 dim 下冲突（`shape/app` vs `task/app`），单语言 `name: '库'` 不友好，笔记路径扁平无法表达层级（lib/cli 是 lib 子集）。

**Decision**:

**(1) path-style slug**：`^[a-z0-9-]+(\/[a-z0-9-]+)*$`

- dim 内唯一，跨 dim 可重名
- 最多 3 级（`a/b/c`）
- 笔记路径：`tags/<dim>/<slug-path>.md`（`/` 映射为子目录）

**(2) name_i18n 多语言**：

```yaml
- slug: lib
  name_i18n: { zh: 库, en: Library }
```

至少含 `zh`（兜底），`displayName(tag, locale)` helper 渲染。

**(3) 筛选语义（M13-T4）**：

- `foo`（include children 默认）→ `foo` + `foo/bar` + `foo/bar/baz`
- `=foo`（only this）→ 只 `foo`
- `-foo`（exclude）→ 排除所有 children

**Consequences**:

- ✅ slug 永不变（URL 稳定 / Git 历史可读）
- ✅ 多语言显示
- ✅ 层级清晰
- ⚠️ slug 含 `/` → shell 需转义
- ⚠️ 拖拽改 parent 需循环引用检测

### 6.5 admin token 鉴权（.env + middleware + httpOnly cookie）

**Status**: Accepted (2026-07-09)

**Context**: 单用户本地应用，无"其他用户"。"鉴权"在单用户场景是：防误触 + 防旁观者。**不防恶意**（源码 + 配置文件可改）。

**Decision**: **单密码鉴权**（不构成完整认证系统）：

- `.env` `CURIO_ADMIN_TOKEN`（`openssl rand -hex 32`）
- Next.js middleware 拦截 `/admin*` + `/api/admin*`
- HMAC 签名 cookie（`httpOnly + Secure + SameSite=Lax + 24h 过期`）
- 暴力破解防护：同 IP 5 分钟内 5 次失败 → 15 分钟冷却（具体数字以 `lib/admin-token.ts:checkBruteForce` 为准）
- 失败 / 成功 attempt 走 pino

**Consequences**:

- ✅ 比 uiVisibility 强一档（client bypass 仍需 token）
- ✅ 单用户场景够用
- ✅ 实现简单（~200 行 middleware + ~100 行 cookie helper）
- ⚠️ 单密码 = 唯一凭证
- ⚠️ 不支持多用户 / 密码重置 / 2FA
- ⚠️ 不能立即吊销已发 cookie（24h 过期才失效）

**不做**：OAuth / RBAC / audit log 持久化 / device fingerprint（单用户用不到）。
