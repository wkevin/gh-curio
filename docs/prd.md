# gh-curio — 产品需求文档 (PRD)

> 最后更新: 2026-07-03 · v1.0 · 状态: 活跃维护
> 配套文档:[backlog.md](./backlog.md) · [idea.md](./idea.md) · [research.md](./research.md) (历史)

```md
**idea：收录、标记tag、比较 github 上的 repo，并能为 repo 和 tag 分别添加自己的学习笔记。**

- 输入 repo 的 url（或 foo/bar）自动启动 tag 的自动标记（基于 LLM），和 info 的抓取。
  - info 从 github 的 RESTFul API 抓取
    - 抓取需要缓存：因为每次抓取 github 上的 repo info
      是有成本的,过于频繁会被 github 识别并屏蔽,所以必须缓存,7天内不再抓取
  - tag 的标记从 Model 的 API 中获取
- 每个 repo 独立一个 md 文件（`foo__bar.md`）用来存储学习笔记，tag 存储在 md formatter header 中。
- 每个 tag 独立一个 md 文件用来存储学习笔记，tag 是分级的，第一级即文件名，第二级是md文件中的一级标题，以此类推。
- 前端用 table 列出 repo
  - 可以根据 tag 刷选
  - `npm run dev` 可以根据文件的修改实时渲染前端页面
  - 前端可以修改 repo 的 tag 值
  - 前端可以为 repo 和 tag 分别添加学习笔记，保存到各自对应的 md 文件中

**tag**

- 形态
  - lib（库）
  - app（应用）
  - agent（智能体）
  - infra（基础设施）
- 能力域（domain）
  - vision
  - text
  - audio
  - video
  - multimodal
- 任务类型（task）
  - ocr
  - generation
  - detection
  - retrieval
  - summarization
  - embedding
- 业务领域（domain-app）
  - design
  - finance
  - devtools
  - networking
  - productivity
```

## 1. 愿景

为重度刷 GitHub 的开发者提供一个**个人化、带结构、可检索**的 repo 知识库——
自动抓取 + LLM 打标 + Markdown 笔记 + 多维标签筛选，数据完全本地可控（一份 Git 仓库即可备份）。

## 2. 目标

1. **零摩擦入库** — 输入 URL 后 30 秒内自动入库（含 GitHub 元数据 + LLM 建议标签）
2. **多维筛选** — 按 shape/modality/task/domain-app 四个维度交叉过滤
3. **可挂笔记** — 每个 repo / 每个 tag 都能挂自己的 Markdown 笔记
4. **可移植** — 每个实体一个 `.md` 文件 + YAML frontmatter，git 友好

## 3. 非目标

- 不做社交分享 / 协作编辑 / 多用户权限
- 不做 GitHub 替代品（不镜像代码、不做 PR/issue 管理）
- 不做云端 SaaS（v1 始终本地 + 自己的 Git）

## 4. 核心用户场景

1. **刷到新 repo** → 复制 URL → AddRepo 表单 → 自动抓取 + 打标 → 写笔记
2. **回想某类项目** → 切到 Tags 视图 → 按 task/generation 过滤 → 找 5 个候选
3. **复习老 repo** → 详情页 → 看之前笔记 → Re-suggest (README 改了的话)
4. **整理收藏** → 批量改 tag / 批量删 → 回收站兜底

## 5. 数据模型

### 5.1 Repo Markdown

**位置**: `$USER_ROOT/repos/<owner>__<name>.md`

**Frontmatter schema** (Zod-validated, 见 `lib/frontmatter.ts`):

| 字段                                          | 类型                              | 来源                | 说明                   |
| --------------------------------------------- | --------------------------------- | ------------------- | ---------------------- |
| `slug`                                        | string                            | 派生                | `owner/name`，URL 标识 |
| `url`                                         | string(url)                       | GitHub              | 完整 URL               |
| `title`                                       | string                            | GitHub / 用户可编辑 | 仓库标题               |
| `description`                                 | string                            | GitHub / 用户可编辑 | 描述                   |
| `stars` / `forks` / `watchers` / `openIssues` | number                            | GitHub              |                        |
| `language` / `languages`                      | string / Record                   | GitHub              |                        |
| `license`                                     | string \| null                    | GitHub              |                        |
| `createdAt` / `pushedAt` / `fetchedAt`        | ISO datetime                      | GitHub              |                        |
| `sizeKB`                                      | number                            | GitHub              |                        |
| `topics`                                      | string[]                          | GitHub              |                        |
| `readme`                                      | string (≤2KB)                     | GitHub              | LLM tagger 输入        |
| `tags`                                        | `TagBuckets`                      | LLM + 用户          | 见下                   |
| `reviewStatus`                                | 'new' \| 'reviewed' \| 'archived' | 用户                |                        |
| `priority`                                    | 'P0' \| 'P1' \| 'P2' \| 'P3'      | 用户                |                        |
| `confidence`                                  | 'high' \| 'medium' \| 'low'       | LLM                 | 打标置信度             |
| `personalRating`                              | number (0-10) \| null             | 用户                |                        |
| `relatedRepos`                                | string[] (slugs)                  | 用户                |                        |
| `references`                                  | `{label, url}[]`                  | 用户                |                        |
| `llmSuggestedTags`                            | LlmSuggestedTags \| undefined     | LLM                 | 可选，重打标后保留     |
| `llmNeedsReview`                              | boolean                           | LLM / 用户          |                        |

**TagBuckets** (4 个维度，闭集枚举):

```typescript
{
  shape: string[],        // 库/app/CLI/框架/agent/infra/...
  modality: string[],     // text/image/audio/video/multimodal/code/...
  task: string[],         // generation/understanding/retrieval/translation/...
  'domain-app': string[], // web/mobile/devtools/data/nlp/cv/...
}
```

**body**: 自由 Markdown 笔记（M5 编辑器目标）

### 5.2 Tag note Markdown

**位置**: `$USER_ROOT/tags/<dim>/<slug>.md`

body 为自由 Markdown（M6 编辑器目标）。

### 5.3 Taxonomy (闭集)

**位置**: `$ROOT/data/taxonomy.yml`（git 入库）

加载时 mtime 缓存；孤儿 tag 自动 attach 到根。

### 5.4 Config

**位置**: `$ROOT/data/config.json`（git 入库）

目前只有 `theme: "system"` 占位，**加载逻辑缺失**（backlog cross-cutting 项）。

## 6. 架构概览

```
┌─────────────────────────────────────────────────────────────┐
│                    Next.js 15 App Router                     │
│                                                              │
│  RSC pages (app/) ◄──► Server Actions (server/actions/)      │
│       │                          │                            │
│       │ list/get                 │ add/update/delete          │
│       ▼                          ▼                            │
│  ┌─────────────┐         ┌──────────────────┐                │
│  │ lib/repo-   │         │ lib/*  (CRUD,    │                │
│  │ store,      │◄────────│  github, llm,    │                │
│  │ tag-store   │  读     │  taxonomy, cache)│                │
│  └─────────────┘         └──────────────────┘                │
│       │                          │                            │
│       ▼                          ▼                            │
│  $USER_ROOT/repos/*.md, tags/*/*.md                          │
│  ($ROOT/data/taxonomy.yml)                                    │
└─────────────────────────────────────────────────────────────┘
       │                                            │
       ▼                                            ▼
   GitHub API (Octokit,                   LLM Providers
   7d on-disk cache)                     (Anthropic 优先 / OpenAI 兜底,
                                          自动发现 ~/.claude/settings.json
                                          和 ~/.codex/config.toml)
```

**关键约束**:

- `$USER_ROOT` 默认 `~/.gh-curio`，可由 `CURIO_USER_DIR` 覆盖
- 写盘走 `proper-lockfile` 文件级锁 + 5s 超时 + 原子写
- `gray-matter` 解析 + Zod 校验；损坏文件 skip + warn 不破坏列表
- LLM 输出强制走闭集 enum（JSON Schema）+ Zod 二次校验降级

## 7. 里程碑现状

| ID  | 里程碑             | 完成度  | 状态 | 主要缺口                              |
| --- | ------------------ | ------- | ---- | ------------------------------------- |
| M1  | 项目骨架           | 95%     | ✓    | 缺 CI / lint 配置                     |
| M2  | 数据层             | 90%     | ✓    | on-disk cache 未打通 frontmatter 路径 |
| M3  | LLM 智能打标       | 95%     | ✓    | `.env.example` 文档缺失               |
| M4  | 仓库列表           | **40%** | ◐    | **没接 TanStack Table**，缺全文搜索   |
| M5  | Markdown 编辑器    | **15%** | ◐    | **编辑器本体缺失**（只有 Re-suggest） |
| M6  | 标签详情页         | **20%** | ◐    | 后端全，前端只读树                    |
| M7  | 添加仓库表单       | 95%     | ✓    | 建议 tag 不可勾选                     |
| M8  | 暗黑/快捷键/回收站 | **15%** | ✗    | dark toggle / 回收站 UI / 快捷键 全缺 |
| M9+ | 增强               | 0%      | ✗    | 搜索/导出/增量同步 全未开始           |

详细任务见 [`backlog.md`](./backlog.md)。

## 8. 成功指标 (定性)

- 100 个 repo 库下首页加载 < 500ms
- AddRepo 流程从 URL 粘贴到写入 < 30s
- 单人单设备日常使用零数据丢失（软删除 + Git 备份）
- 全键盘可达（Tab/Enter/Esc 可完成所有核心操作）
- 1000+ repos 下列表流畅（虚拟滚动 + 列钉选）

## 9. 范围外 (v1 不做)

- 多设备同步（Obsidian LiveSync / iCloud / Dropbox 等方案 v1 不集成）
- 协作 / 多用户
- Tauri 桌面打包
- LLM 自动重打标的定时任务（仅手动 Re-suggest）
- GitHub Issues / PRs 管理
- 全文搜索服务端化（v1 客户端 MiniSearch）

## 10. 已知风险

| 风险                             | 影响                | 缓解                             |
| -------------------------------- | ------------------- | -------------------------------- |
| GitHub repo rename 后本地不同步  | 数据"失踪"          | B-04 rename 同步（backlog P0）   |
| next dev HMR 不监听 .md 文件变动 | 外部编辑不实时反映  | B-07 chokidar + SSE              |
| gray-matter 历史 CVE             | prototype pollution | Zod schema 剥离未声明字段        |
| LLM 闭集被绕过                   | 标签污染            | JSON Schema enum + 二次 Zod 校验 |
| `$USER_ROOT` 误删                | 数据全失            | Git 备份 + 软删除 + `.trash/`    |
