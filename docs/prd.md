# gh-curio — 产品需求文档 (PRD)

> 最后更新: 2026-07-06 · v1.0 · 状态: **v1 全部完成**（M11/M12/M13 落地、PRD §7 校准）
> 配套文档:[tasks.md](./tasks.md) · [idea.md](./idea.md) · [research.md](./research.md) (历史)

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
5. **键盘可达** — 常见页面操作（添加 / 删除 / 主题切换 / 搜索 / 列表导航 / 编辑等）有专门的键盘快捷键，不依赖鼠标
6. **操作可配置可见性** — 破坏性操作（删除 repo / 删除 tag / 清空回收站）默认在普通页隐藏，按 `config.uiVisibility` 矩阵按需开放；admin 页面（token 鉴权）始终可用所有操作
6. **操作可配置可见性** — 写操作（添加 / 删除 repo、添加 / 删除 tag、编辑 taxonomy 等）默认仅在管理页可见，普通页通过 `config.uiVisibility` 控制哪些操作暴露；管理页始终可用所有操作

## 3. 非目标

- 不做社交分享 / 协作编辑 / 多用户权限
- 不做 GitHub 替代品（不镜像代码、不做 PR/issue 管理）
- 不做云端 SaaS（v1 始终本地 + 自己的 Git）

## 4. 核心用户场景

1. **刷到新 repo** → 复制 URL → AddRepo 表单 → 自动抓取 + 打标 → 写笔记
2. **回想某类项目** → 切到 Tags 视图 → 按 task/generation 过滤 → 找 5 个候选
3. **复习老 repo** → 详情页 → 看之前笔记 → Re-suggest (README 改了的话)
4. **整理收藏** → 批量改 tag / 批量删 → 回收站兜底
5. **日常浏览 vs 集中管理** → 默认在仓库列表浏览（删除 / 编辑 tag 等"危险"操作 button 隐藏，避免误触） → 切到 `/admin` 临时启用管理 UI → 完成批量操作 → 退出 admin（仅个人项目，admin 仅是 UI 切换，不做真正鉴权）

## 5. 数据模型

### 5.1 Repo Info + Notes（分离存储）

**目录结构**:

```
$USER_ROOT/.gh-curio/repos/<owner>__<name>/
  ├── info.json    # GitHub API 抓取的原始字段（无 tags），mtime = 抓取时间
  ├── readme.md    # GitHub README 完整原文（自动抓取，可选；无 README 时不存在）
  └── notes.md     # 用户笔记 + tags + 派生元数据（frontmatter + body；无任何用户编辑时不存在）
```

> 选目录式：未来可在 `<owner>__<name>/` 下放 `attachments/` 等附属资源；git diff 上 info / readme / notes 三类变更天然分文件。
>
> **三类的语义切分**（这是关键设计原则）：
>
> - **info.json** — GitHub 抓取的**事实**（不可变快照，重抓会覆盖）。JSON 是结构化数据原生格式，避免 gray-matter / YAML 解析开销。
> - **readme.md** — GitHub README 原文**事实**（无 frontmatter，body 即 README Markdown）。
> - **notes.md** — 用户 + LLM **派生数据**（含 tags / reviewStatus / personalRating / relatedRepos / llmSuggestedTags 等所有可编辑字段 + 笔记 body）。

**info.json** 唯一职责是承载 GitHub RESTful API 抓取的原始字段，**不含** tags / reviewStatus / personalRating 等任何用户或 LLM 后期生成的字段。**info.json 的 mtime 就是抓取时间**，无需在文件内存 fetchedAt；M2-T2 的 7d TTL 缓存命中可直接用 `info.json` 的 mtime 判断。

**info.json schema** (Zod-validated, 见 `lib/info-schema.ts`):

| 字段                                          | 类型                | 来源   | 说明                   |
| --------------------------------------------- | ------------------- | ------ | ---------------------- |
| `slug`                                        | string              | 派生   | `owner/name`，URL 标识 |
| `url`                                         | string(url)         | GitHub | 完整 URL               |
| `title`                                       | string              | GitHub | 仓库标题               |
| `description`                                 | string              | GitHub | 描述                   |
| `stars` / `forks` / `watchers` / `openIssues` | number              | GitHub |                        |
| `language` / `languages`                      | string / Record     | GitHub |                        |
| `license`                                     | string \| null      | GitHub |                        |
| `createdAt` / `pushedAt`                      | ISO datetime        | GitHub |                        |
| `sizeKB`                                      | number              | GitHub |                        |
| `topics`                                      | string[]            | GitHub | GitHub repo topics     |

> `tags` / `reviewStatus` / `priority` / `confidence` / `personalRating` / `relatedRepos` / `references` / `llmSuggestedTags` / `llmNeedsReview` 等用户或 LLM 后期生成的字段**故意不在 info.json 中**，统一放到 `notes.md` 的 frontmatter。理由：避免重抓 GitHub 时把这些用户编辑过的字段覆盖掉；同时让 `info.json` 真正反映"GitHub 当下告诉我们的"。

**notes.md** 承载所有**派生 / 可编辑数据**，由 frontmatter（结构化字段）+ body（自由 Markdown 笔记）组成：

**Frontmatter schema** (Zod-validated, 见 `lib/notes-schema.ts`):

| 字段               | 类型                              | 来源         | 说明                                |
| ------------------ | --------------------------------- | ------------ | ----------------------------------- |
| `tags`             | `TagBuckets`                      | LLM + 用户   | 见下                                |
| `llmSuggestedTags` | `LlmSuggestedTags \| undefined`   | LLM          | 可选，重打标后保留                  |
| `llmNeedsReview`   | boolean                           | LLM / 用户   |                                     |
| `reviewStatus`     | 'new' \| 'reviewed' \| 'archived' | 用户         |                                     |
| `priority`         | 'P0' \| 'P1' \| 'P2' \| 'P3'      | 用户         |                                     |
| `confidence`       | 'high' \| 'medium' \| 'low'       | LLM          | 打标置信度                          |
| `personalRating`   | number (0-10) \| null             | 用户         |                                     |
| `relatedRepos`     | string[] (slugs)                  | 用户         |                                     |
| `references`       | `{label, url}[]`                  | 用户         |                                     |

**TagBuckets** (4 个维度，闭集枚举):

```typescript
{
  shape: string[],        // 库/app/CLI/框架/agent/infra/...
  modality: string[],     // text/image/audio/video/multimodal/code/...
  task: string[],         // generation/understanding/retrieval/translation/...
  'domain-app': string[], // web/mobile/devtools/data/nlp/cv/...
}
```

**body**：自由 Markdown 笔记（M5 编辑器目标）。

**文件存在性约束**：

- **info.json**：每次 `addRepo` / `refreshMeta` 都必须写。无 info.json 的目录视为非法，list 时跳过 + warn。
- **readme.md**：可选。无 README（GitHub 返回 404 或 readme 长度为 0）时**不创建**文件。`readme.md` 的 mtime 与 `info.json` 同步刷新。
- **notes.md**：可选。**首次添加 repo（无 tag、无笔记、无任何派生字段）时不创建**；用户首次编辑 tag / 写笔记时才创建。删除所有 tag + 清空笔记后文件应被 `rm`（而不是写空 frontmatter + 空 body）。

> LLM tagger 的输入路径：M11-T3 改造后，**直接读 `readme.md` 完整内容**作为 tag 判断依据（之前是从 frontmatter 的截断 ≤2KB 版本，准确度受限）。`readme.md` 不存在时回退到 `info.json` 的 `description` + `topics` 字段作为 LLM 输入（避免 fail-fast）。LLM 输出的 tag 写入 `notes.md` frontmatter 的 `llmSuggestedTags`（默认）+ 用户确认后写入 `tags`。

### 5.2 Tag note Markdown（path-style 文件结构）

**位置**: `$USER_ROOT/.gh-curio/tags/<dim>/<slug-path>.md`

slug 路径式（`/` 表示 dim 内层级）：

```
$USER_ROOT/.gh-curio/tags/
  shape/
    foo.md            # shape / foo
    foo/
      bar.md          # shape / foo/bar
  task/
    detection.md      # task / detection
```

**frontmatter**：

| 字段          | 类型                          | 说明                                  |
| ------------- | ----------------------------- | ------------------------------------- |
| `dimension`   | `Dimension`                   | 冗余存一份（路径已经隐含，方便 grep） |
| `slug`        | string                        | path-style（`foo/bar`）              |
| `name_i18n`   | `Record<Locale, string>`      | 与 taxonomy.yml 同步                  |
| `parent`      | string \| null                | 与 taxonomy.yml 同步                  |
| `description` | string \| null                | 与 taxonomy.yml 同步                  |
| `aliases`     | string[] \| undefined         | 同义 tag slug 列表（聚合反向链接用）  |
| `color`       | `string` \| undefined         | 自定义颜色 hex（覆盖 taxonomy 默认）  |

**body**：自由 Markdown（tag 笔记 / 学习材料 / 教程）。

**双写策略**：tag 编辑（重命名 / 改 parent / 改多语言 name / 改 description）同时写 `$ROOT/data/taxonomy.yml`（权威定义）和 `$USER_ROOT/.gh-curio/tags/<dim>/<slug-path>.md`（frontmatter + 笔记）。两处必须保持一致，store 层做原子写 + 失败回滚。

### 5.3 Taxonomy (闭集，path-style slug + 多语言)

**位置**: `$ROOT/data/taxonomy.yml`（git 入库）

加载时 mtime 缓存；孤儿 tag 自动 attach 到根。

**Tag 命名空间**：保留 4 dimension 顶层 namespace（`shape` / `modality` / `task` / `domain-app`），dim 内采用 **path-style slug**（`/` 分级，最多 3 级）。例：

```yaml
tags:
  # shape.dim 内的 lib 分支下
  - slug: lib                   # → tags/shape/lib.md
    dimension: shape
    parent: null
    name_i18n:
      zh: 库
      en: Library
    description: 可被集成/调用的代码库
  - slug: lib/cli               # → tags/shape/lib/cli.md
    dimension: shape
    parent: lib
    name_i18n:
      zh: 命令行工具
      en: CLI
  - slug: lib/cli/parser        # → tags/shape/lib/cli/parser.md
    dimension: shape
    parent: lib/cli
```

**字段 schema**（Zod, 见 `lib/taxonomy-schema.ts`）：

| 字段         | 类型                                    | 说明                                                |
| ------------ | --------------------------------------- | --------------------------------------------------- |
| `slug`       | string (`^[a-z0-9-]+(\/[a-z0-9-]+)*$`)  | path-style，**dim 内唯一**（跨 dim 可重名）          |
| `dimension`  | `Dimension` enum                        | 4 个闭集维度之一                                    |
| `parent`     | string \| null                          | 同 dim 内父 tag 的 slug（path-style）；最多 3 级     |
| `name_i18n`  | `Record<Locale, string>`                | 多语言显示名；至少含 `zh` 兜底                      |
| `description`| string \| null                          | 描述（当前只展示，不参与 LLM）                      |

**`parent` 校验**：parent 的 dimension 必须等于当前 tag 的 dimension；parent slug 必须存在；最多 3 级（`a`、`a/b`、`a/b/c`，禁止 `a/b/c/d`）。

**筛选语义**（M13-T4）：选 `foo` + include children → 自动展开 `foo`、`foo/bar`、`foo/bar/baz` 的 repo（已通过 `lib/repo-filter.ts:matchesSelection` 实现，但当前 UI 三态是显式；M13 默认改为 include children）。

### 5.4 Config

**位置**: `$ROOT/data/config.json`（git 入库）

目前只有 `theme: "system"` 占位，**加载逻辑缺失**（tasks M2-T4 项）。M12 起扩展如下 schema：

```typescript
{
  theme: 'light' | 'dark' | 'system',
  // M12 操作可见性矩阵：哪些写操作在普通（非管理）页面渲染
  // 默认 canAddRepo=true（核心入库场景），其余=false（破坏性操作默认隐藏）
  // 管理页（/admin）忽略此矩阵，始终渲染所有操作
  uiVisibility: {
    canAddRepo: boolean,       // 仓库列表/导航的 "+ 添加 repo" 按钮
    canDeleteRepo: boolean,    // 详情页 "删除" 按钮
    canEditRepoTags: boolean,  // 详情页 tag 编辑器
    canEditRepoNotes: boolean, // 详情页 note 编辑器
    canAddTag: boolean,        // tag 管理抽屉 / 添加 tag 表单
    canDeleteTag: boolean,     // tag 管理抽屉 / 删除 tag 按钮
    canManageTaxonomy: boolean,// taxonomy 整体管理入口
    canViewTrash: boolean,     // 回收站入口（nav + 链接）
    canEmptyTrash: boolean,    // 回收站页面"清空"按钮
  },
}
```

**默认值**（缺失 / 损坏时回退）：

```typescript
const DEFAULT_UI_VISIBILITY = {
  canAddRepo: true,        // 入库是核心场景
  canDeleteRepo: false,    // 删除是破坏性操作
  canEditRepoTags: true,   // 编辑 tag 是日常动作
  canEditRepoNotes: true,  // 编辑笔记是日常动作
  canAddTag: false,        // tag 新增低频且需谨慎
  canDeleteTag: false,     // tag 删除是高风险操作
  canManageTaxonomy: false,
  canViewTrash: true,      // 回收站兜底，日常可看
  canEmptyTrash: false,    // 清空是高风险操作
};
```

**关键约束**：

- **个人项目不做真正鉴权**（无 auth / 无密码 / 无 token）—— "admin" 仅是 UI 切换，不阻止用户手动改 config.json
- **server action 也要读 uiVisibility** 做防御：UI 隐藏 button 但 client 仍可能 bypass 直接 fetch server action，越权时抛 `PermissionDeniedError`
- 管理页提供 toggle 矩阵 UI，写回 config.json（mtime 失效 → 下次读 config 拿到新值）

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

> **最近更新**: 2026-07-06 — 重新校准所有 milestone 完成度（同步到 git HEAD `1abe68e`）。
> 历史版本里 M4/M5/M6/M8 标 ◐ / ✗ 是过时的——这些 milestone 已全 ✓，见下表。

| ID  | 里程碑             | 完成度  | 状态 | 主要缺口 / 备注                        |
| --- | ------------------ | ------- | ---- | --------------------------------------- |
| M1  | 项目骨架           | 95%     | ✓    | **缺 CI workflow**（`.github/workflows/test.yml` 跑 typecheck/test/lint）|
| M2  | 数据层             | 100%    | ✓    | on-disk cache 路径已打通（M11-T1 重构） |
| M3  | LLM 智能打标       | 100%    | ✓    | `.env.example` 已完整（M13-T2 加 CURIO_ADMIN_TOKEN）|
| M4  | 仓库列表           | 100%    | ✓    | TanStack Table + MiniSearch 全文搜索 + 虚拟滚动 + 键盘导航 + a11y 都齐 |
| M5  | Markdown 编辑器    | 100%    | ✓    | note-editor + tag-editor + 防抖 + 组件测试 |
| M6  | 标签详情页         | 100%    | ✓    | 反向链接 + 笔记 + 写操作 + 组件测试 |
| M7  | 添加仓库表单       | 100%    | ✓    | 建议 tag 可勾选 + 跳过打标入口 |
| M8  | 暗黑/快捷键/回收站 | 100%    | ✓    | dark toggle + 回收站 + 3 快捷键 + skip link + onboarding |
| M9+ | 增强               | 100%    | ✓    | M9-T1~T5 全 ✓（导出 / 增量同步 / 批量打标 / 中文文案 / 日期格式）|
| M10 | 测试 / 质量门禁    | 80%     | ◐    | 单测 + E2E + lint 大部分齐；CI 未跑（见 M1 缺口）|
| M11 | 数据存储模型重构   | 100%    | ✓    | T1~T6 全 ✓：info.json / notes.md / readme.md 三文件 / taxonomy schema 升级 path-style + name_i18n / tag 笔记路径 / 筛选默认 include / 拖拽改层级 |
| M12 | 键盘快捷键         | 100%    | ✓    | T1 ✓：j/k/o/n/c/e/f/? + 跨平台 Cmd/Ctrl + cheat sheet dialog |
| M13 | 管理页面 + 鉴权     | 100%    | ✓    | T1 uiVisibility 矩阵 + server action 防御；T2 admin 页面 + token 鉴权（.env + middleware + httpOnly cookie + 暴力破解防护）|

详细任务见 [`tasks.md`](./tasks.md)。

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
- **真正的鉴权系统（auth / password / token）**：M12 的"管理页面"是个人项目本地的 UI 切换，**不做任何认证**。用户可绕过 UI 直接改 `config.json` 启用全部操作；server action 仅做基于 config 的防御，不做身份验证。引入 auth 会显著增加复杂度但对这个体量的个人项目收益有限（PRD §3 已声明"不做多用户权限"）。
- **关系数据库（SQLite）替代文件存储**：v2 远期候选。v1 数据量（个人知识库 100-1000 repos）用 md frontmatter + 文件系统足够，且与 §1 "一份 Git 仓库即可备份" 愿景契合（sqlite 是 binary diff，纯文本更 git 友好）。引入 sqlite 会带来 schema 升级、双源同步（md + db）一致性维护成本。仅当数据量上 10k+、需要复杂关系查询（多对多关联 + 全文索引）时才考虑迁移。
- GitHub Issues / PRs 管理
- 全文搜索服务端化（v1 客户端 MiniSearch）

## 10. 已知风险

| 风险                             | 影响                | 缓解                             |
| -------------------------------- | ------------------- | -------------------------------- |
| GitHub repo rename 后本地不同步  | 数据"失踪"          | M2-T1 rename 同步（tasks P0）    |
| next dev HMR 不监听 .md 文件变动 | 外部编辑不实时反映  | M1-T3 chokidar + SSE             |
| gray-matter 历史 CVE             | prototype pollution | Zod schema 剥离未声明字段        |
| LLM 闭集被绕过                   | 标签污染            | JSON Schema enum + 二次 Zod 校验 |
| `$USER_ROOT` 误删                | 数据全失            | Git 备份 + 软删除 + `.trash/`    |
