# Tasks - 功能特性 Catalog

> **文档范式**
>
> - **UC (User Case)** — 用户视角的功能特性。编号 `UC-xx-yy`,`xx` = 分组,`yy` = 流水号。
> - **IF (Inner Feature)** — 系统内部能力。编号 `IF-mm-nn`,`mm` = 分组,`nn` = 流水号。
>
> **优先级**(写在每条 UC/IF 标题行):
>
> - `P0` — 痛点 / 阻塞日常 / 数据正确性 bug
> - `P1` — 接下来要做的高价值项
> - `P2` — 稍后再做
> - `P3` — 远期 / nice-to-have
>
> **状态**(写在每条 UC/IF 标题行 + 子任务列表,与 `## Version` 段共用):
>
> - 父 bullet **状态在前**:`- [x] **UC-XX-YY** [P?]`(markdown checkbox 风格)— 5 形态:`[—]` 未开始 / `[N/M]` 进行中(子任务计数) / `[x]` 完成 / `[~]` in-progress / `[!]` 阻塞
> - 子任务在父 bullet 尾部 2 空格缩进的 `**子任务**:` 子节,使用 markdown native checkbox `- [ ]` / `- [x]`(状态在每条子任务前)
>
> **不再有 sprint.md**:状态机内聚于本文档自身 —— `## §0 Backlog` + 父 bullet inline 注解 + 子任务列表。wk-task-dev 直接读本文档。历史归档见 [CHANGELOG-history.md](./CHANGELOG-history.md)。

---

## 文档导航

| 章节                                          | 内容                                                              |
| --------------------------------------------- | ----------------------------------------------------------------- |
| [§0 Backlog](#0-backlog)                       | raw idea / 未塑形候选项 / flesh 入口                              |
| [§1.1 User Case](#user-case--用户视角)        | UC-XX-YY 用户视角 catalog(带 inline `[P?][状态]` + 子任务列表)     |
| [§1.2 Inner Feature](#inner-feature--系统内在) | IF-MM-NN 系统能力 catalog(带 inline `[P?][状态]` + 子任务列表)     |
| [Version](#version)                            | 当前 + 近 N 版(v0.1–v0.6)的覆盖范围                             |
| [§3 决策依赖](#3-决策依赖)                    | D-1 ~ D-N,跨 UC/IF 的关键依赖决策                                |

---

## Version

> 当前 + 近 N 版覆盖范围。**仅 v0.6 详细,余 commit message 查 git log**(命名约定 `feat(UC-XX-YY)` / `fix(UC-XX-YY)` / `refactor(...)`)。

| Version | 状态     | 覆盖范围                                                          |
| ------- | -------- | --------------------------------------------------------------- |
| **v0.7** | active     | sidebar polish(UC-14-02 子任务 + UC-14-03 砍 only 模式);IF-15-01 polish 步 3 + IF-16-01;DA-21/22 |
| v0.6     | shipped | IF-15-01 + UC-15-01~04 taxonomy 锚定 + UC-14-01/02 + DA-20 |
| v0.5     | shipped | SmartTag:UC-04-07/08、IF-04-10/11/12、UC-13-01 [~](未合,重开)   |
| v0.4     | shipped | LLM 异步化 + Fire-and-forget(UC-12-01/02) + taxonomy 依赖规则(UC-10-01~03) |
| v0.3     | shipped | AI 标签深度集成 + i18n scaffold(IF-10-06/07) + prompt 工程(IF-03-05) + note mindmap(IF-10-05) |
| v0.2     | shipped | 优化与 bug fix(path-style slug 升级 M11-T3~T6)                  |
| v0.1     | shipped | 初次实现(UC-01-01~UC-09-03 + IF-01-01~IF-10-03)              |

> **状态语义**(整仓库 `[x]/[ ]/[~]/[!]` 共用):
> - `[x]` 完成 · `[~]` in-progress · `[ ]` 待办 · `[!]` 阻塞 · `[—]` 未开始 · `[N/M]` 进行中计数
> - 父 bullet **状态在前**(markdown checkbox 风格):`[—]` / `[N/M]` / `[x]` / `[~]` / `[!]`,如 `- [x] **UC-XX-YY** [P?]`
> - 子任务在父 bullet 尾部 2 空格缩进的 `**子任务**:` 子节,使用 markdown native checkbox `- [ ]` / `- [x]`
>
> 完成的 `[x]` 历史保留在每条 UC/IF 标题行(不另存)。本节只表达"v0.X 聚合"而非"per-task 状态汇总"。
>
> 历史 sprint.md(v0.1–v0.6 narrative + 老编号 M-N-T-N 映射)已归档到 `docs/CHANGELOG-history.md`,**只读、不再接受新增**。

---

## §0 Backlog

> raw idea / 未塑形候选项 / flesh 入口。flesh 时从这里抠出 → 在 §1.1 / §1.2 写出完整 UC/IF 三段式定义 → 从本节删除对应 raw 行(闭环)。
>
> 本节条目**不强求 UC 范式**:可一句话、可带占位 ID(仅用于"已塑形 polish 待做"子类)、可纯文字。

### §0.1 raw(占位,待塑形)

- 跨设备同步 — 用户调研显示 ≥ 30% 反馈"想要" → flesh 时拆 UC
- 向量检索 — pgvector / Qdrant / MiniSearch 候选对比 → flesh 时拆 IF
- 多用户协作 — 需先重构文件锁为 OT/CRDT → flesh 时拆 UC + 配套 IF
- 插件 / 扩展 API — 需先定契约 → flesh 时拆 IF
- 从 Notion / Obsidian 导入现有笔记(§1.2 UC-06-04 已定义)
- OAuth 登录 GitHub 同步 star 列表(§1.2 UC-09-04 已定义)
- LLM 流式输出(实时显示建议生成过程) → flesh 时拆 UC
- 数据 schema 加 `updatedAt` + 软删除字段(IF-01-07)
- 跨文件事务(IF-01-08)
- SQLite 索引层(IF-04-08)
- Web Worker 跑搜索 / 排序(IF-04-09)
- 向量检索(IF-XX-01 占位,待 flesh 时开 ID)
- GitHub GraphQL API(IF-02-07)
- GitHub webhook 监听(IF-02-08)

### §0.2 已分配 ID 但未塑形

> 占位 ID 留给未来 flesh 时分配。raw 行不写 ID;真要 flesh 时统一在 §1.x 升。

### §0.3 已塑形 polish / 升级(详见 §1.x 段文,flesh 完成后已并入)

- [ ] **UC-14-02 polish** — sidebar 三连 polish(详见 §1.1 UC-14-02 段扩)
  - 子任务① Active chips 挪顶部(搜框下、dim 段上)
  - 子任务② 4 dim 加折叠手风琴(localStorage 记忆,首次全折叠)
  - 子任务③ dim label i18n(zh/en 字典 4 键 → `t('dim.${dim}')`)
- [ ] **UC-14-03** — TagFilterBar 点击 cycle 从 4 态降到 3 态 + saved view URL `=` → `+` 迁移
- [ ] **IF-15-01 polish** — schema polish 步 3 删 `tags[].name` shim(详见 §1.2 IF-15-01)
- [ ] **IF-16-01** — Repo info + readme 刷新调度(详见 §1.2 IF-16-01)

### §0.4 已存在 §1.x 段文的"polish / 升级"占位

> 这些是 §1.x 段文已定义的 polish/bug fix 选项,未单独开新条目(写在 §1.x 段文里)。flesh 时不需要重写,直接由 wk-task-dev 拆解。

---

## User Case — 用户视角

## User Case — 用户视角

> 每条 UC 按敏捷 user story 格式：**作为** / **我希望** / **以便** + 实现细节。

### UC-01: 仓库管理

- [x] **UC-01-01** [P1]
  - **作为** 一个刚发现有趣 GitHub 仓库的开发者
  - **我希望** 把 URL 粘贴到添加表单，自动保存元数据 + AI 建议的 tag
  - **以便** 在忘记前捕获这个发现，不用手动填 10 个字段
  - **实现细节**:
    - 用户在 `/repos/new` 表单粘贴 URL 或 `owner/name`
    - `parseGitHubUrl` 解析为 `{owner, name}`
    - 服务端动作 `addRepoAction`（`server/actions/repos.ts`）：scraper 抓取 + LLM 建议 + 三文件落盘
    - 跳转详情页，用户手动挑 LLM 建议 → `updateRepoTagsAction`

- [x] **UC-01-02** [P1]
  - **作为** 翻阅逐渐增长收藏的开发者
  - **我希望** 在卡片网格和可排序表格视图之间切换
  - **以便** 根据任务场景选择视觉浏览（卡片）或对比字段（表格）
  - **实现细节**:
    - 首页 + `?view=card|table` 切换
    - 卡片视图 `components/repo-card.tsx`；表格视图 `components/repo-list-table.tsx`
    - TanStack Table 渲染（IF-10-01）

- [x] **UC-01-03** [P1]
  - **作为** 几周后回头看某个仓库的开发者
  - **我希望** 一个详情页同时展示 README、tag、笔记和 GitHub 元数据
  - **以便** 10 秒内回忆起这个仓库是什么、为什么收藏
  - **实现细节**:
    - `app/repos/[...slug]/page.tsx` RSC 读 `getRepo(slug)`
    - README 走 `react-markdown` + `remark-gfm` 渲染
    - 详情页骨架优先渲染（IF-04-05）—— container 先到，README/笔记流式填

- [x] **UC-01-04** [P1] *(2026-07-17 flesh 升级: 手动刷新 + 定时刷新)*
  - **作为** 收藏的仓库在上游被更新的开发者
  - **我希望** (1) 点击"Refresh"拉取最新的 stars/forks/pushed-date + **info.json + readme.md 完整内容**; (2) 系统**定时**(每日)自动刷新超过 14 天且 GitHub 有新 commit 的 repo; (3) **readme 截断自动修复**(M11-T2 升级前的 stale 2K readme)
  - **以便** 视图保持新鲜 + 不再需要逐个手动点刷新 + 解决 stale 2K readme 误判 ⚠️"需要复核"问题
  - **实现细节**:
    - `components/refresh-button.tsx` 触发 `refreshRepoAction`(手动入口,行为不变,新增 readme 写入)
    - `lib/repo-store.ts:refreshMeta()` 现在同时**完整重写** `<slug>/readme.md` (不只是 info.json) — 复用 IF-02-01 (Octokit `getReadme`)
    - **定时调度**(详见 add.md DA-22):
      - 新 API route `/api/cron/refresh-stale-repos`(外部 cron 触发, cron-job.org 或 GitHub Actions)
      - 判定阈值 `shouldRefresh(repoMeta)`: (a) `fetchedAt` 超过 14 天 **AND** GH `/repos/{id}/commits` 比 `pushed_at` 有新 commit; (b) **readme 截断检测** — `<!-- truncated -->` 结尾 或 size < 5KB; 任一满足就刷
      - per-run limit:每日 cron 最多刷 N=10 条(防 GH 配额)
      - 日志写 stderr(`pino` child logger),失败 repo 列出供用户后续手动重试
    - **UI 提示**: 详情页头部加 "上次刷新: <相对时间>" + "⚠️ readme 不完整,刷新?" 横幅(基于 `shouldRefresh` 判定)
    - rename 检测: GitHub owner/name 变化 → `fs.rename` 文件 + 改 frontmatter `slug` / `url`(沿用)
    - 升级触发条件: 从 [P2] → [P1](价值明确 — 解决 stale 2K readme bug)

- [x] **UC-01-05** [P0]
  - **作为** 意识到某个仓库不再有趣的开发者
  - **我希望** 删除但保留可恢复的能力
  - **以便** 一周后改主意时不丢笔记
  - **实现细节**:
    - `components/delete-repo-button.tsx` 二次确认后调 `deleteRepoAction`
    - `mv repos/<slug> → .trash/<slug>.<ts>/`
    - 跳转 `/trash`（UC-08）

- [—] **UC-01-06** [P3]
  - **作为** 在 2-4 个相似 repo 间做"选哪个深入"决策的开发者
  - **我希望** 列表勾选后跳转并排对比页,一次看清 stars / forks / languages / topics / pushed date / personalRating / 笔记摘要 等核心字段
  - **以便** 不用来回切 4 个 tab 用脑补 diff,10 秒决定深入哪个
  - **实现细节**:
    - 新增 `app/compare/page.tsx`（RSC）,query: `?a=owner/name&b=owner/name[&c=...&d=...]`,支持 2-4 个 slug
    - 复用 `getRepo(slug)` 拉数据;表格化横排(列 = 字段,行 = 字段值),与列表视图视觉一致
    - 列表页 `components/repo-card.tsx` 与 `components/repo-list-table.tsx` 加"加入对比"按钮,选中集合走 `sessionStorage`(key=`compare-set`,JSON array)
    - 跳 `/compare` 时把集合转 query;空集合时按钮置灰 + tooltip"先选 ≥2 个"
    - 字段对齐:`title` / `stars` / `forks` / `language` / `topics`(重叠高亮) / `createdAt` / `pushedAt` / `personalRating` / `notes` body 前 200 字符
    - 不写新 IF;不持久化对比集合(刷页即清,避免历史集合干扰)

### UC-02: 标签与分类

- [x] **UC-02-01** [P1]
  - **作为** 收藏了几百个仓库的开发者
  - **我希望** 按 4 维 tag 筛选（shape / modality / task / domain-app），支持 include / only / exclude 语义
  - **以便** 快速定位"multimodal + generation + devtools"组合，不用滚 1000 行
  - **实现细节**:
    - `components/tag-filter-bar.tsx`
    - 4 维度（shape / modality / task / domain-app），见 `lib/tag-types.ts:Dimension`
    - M13-T4 筛选语义：`foo`（include children 默认） / `=foo`（only this） / `-foo`（exclude）

- [x] **UC-02-02** [P1]
  - **作为** 对某个 tag 感到好奇的开发者
  - **我希望** 点击 tag 看到使用它的所有 repo + tag 自身的笔记
  - **以便** 理解这个 tag 在我的私人 taxonomy 里是什么意思
  - **实现细节**:
    - `app/tags/[dim]/[slug]/page.tsx`
    - 反向链接：从 `repo-store` 反查使用此 tag 的所有 repo
    - path-style slug（`a/b/c`），最多 3 级；笔记路径 `tags/<dim>/<slug-path>.md`（`/` 映射为子目录）

- [x] **UC-02-03** [P1]
  - **作为** 搭建个人知识图谱的开发者
  - **我希望** 给每个 tag 挂 Markdown 笔记
  - **以便** 记录每个 tag 的含义和创建时机
  - **实现细节**:
    - `components/note-editor.tsx` 复用（同 repo 笔记）
    - `server/actions/tags.ts:updateTagNoteAction` + `lib/tag-store.ts:writeTagNote`（带 `withFileLock`）

- [x] **UC-02-04** [P2]
  - **作为** 工作流独特、闭集 taxonomy 不够用的开发者
  - **我希望** 在 admin 模式下添加自定义 tag
  - **以便** 捕获默认 4 维集合之外的 concept
  - **实现细节**:
    - `server/actions/tags.ts:addTagAction` / `deleteTagAction`
    - 受 `uiVisibility.canAddTag` / `canDeleteTag` 守卫（IF-07-04）
    - `deleteTag` 跨 repo 清理（`lib/tag-store.ts:stripTagFromRepos`）

- [x] **UC-02-05** [P2]
  - **作为** 不认同默认 taxonomy 层级结构的开发者
  - **我希望** 拖拽 tag 到父/子关系，并添加 i18n 显示名
  - **以便** 结构反映我的心智模型，而不是出厂默认
  - **实现细节**:
    - `components/taxonomy-manager.tsx`
    - 多语言：`name_i18n: { zh, en, ... }`，至少含 `zh` 兜底
    - 拖拽改 parent 需循环引用检测

### UC-03: 笔记系统

- [x] **UC-03-01** [P1]
  - **作为** 从某个 repo 学习的开发者
  - **我希望** 在详情页内联写 Markdown 笔记，自动保存 + 预览
  - **以便** 思考时灵感自然留存，不用找保存按钮
  - **实现细节**:
    - `components/note-editor.tsx`（client component）
    - `NOTES_DEBOUNCE_MS` 防抖（`lib/debounce.ts`）+ `useTransition` 接 server action
    - 写 `repos/<slug>/notes.md` 的 body 部分

- [x] **UC-03-02** [P1]
  - **作为** 调整某个 repo 分类的开发者
  - **我希望** 在详情页增删 tag，防抖保存 + 可见的保存状态
  - **以便** 边想边改，实时知道编辑是否已保存
  - **实现细节**:
    - `components/tag-editor.tsx`
    - tag chip 渲染走 `components/tag-chip.tsx`（lucide icon + 虚线 border 表"AI 建议"）
    - 修复了 "Saving…" 状态卡死不消失的 bug（M5-T3）

- [x] **UC-03-03** [P2]
  - **作为** 使用多台设备（桌面 + 笔电）的开发者
  - **我希望** 笔记通过 git 同步（因为本来就是纯 Markdown 文件）
  - **以便** 任何地方都能工作，不用手动复制
  - **实现细节**:
    - 因 IF-01-01 三文件拆分（info.json + notes.md + readme.md），git diff 友好
    - 用户自行 `git add` + `commit` + `push`；无自动 sync

- [x] **UC-03-04** [P2]
  - **作为** 一段时间后回头看笔记的开发者
  - **我希望** 在详情页笔记预览上方切换 "Markdown / 脑图" 视图，脑图自动按 markdown 标题层级展开节点
  - **以便** 一眼把握笔记大纲，不用通读全部正文；切换选择持久化，下次打开沿用
  - **实现细节**:
    - `components/note-editor.tsx`（client component）右侧预览区上方加 tab：`Markdown` / `脑图`
    - 脑图渲染走 `components/note-mindmap.tsx`，基于 markmap-view + markmap-lib（见 IF-10-05）
    - 切换模式写 `localStorage`（key=`note-preview-mode`，值=`markdown|mindmap`）；初始默认值 `markdown`
    - 脑图只读，不可编辑；编辑只能在 Markdown tab 下进行
    - 仅对 `repos/<slug>/notes.md` 与 `tags/<dim>/<slug>.md` 的 body 生效（不读 frontmatter 头部）

### UC-04: LLM 智能打标

- [x] **UC-04-01** [P1]
  - **作为** 每天添加很多 repo 的开发者
  - **我希望** LLM 按我的闭集 taxonomy 建议 tag，但绝不自动写入
  - **以便** 3 秒获得分类起步，同时保持编辑控制权
  - **实现细节**:
    - `addRepoAction` 调 `lib/llm.ts:suggestTags` → 写 `llmSuggestedTags` 到 `notes.md` frontmatter
    - 详情页展示候选列表，**用户手动勾选**写入 `tags`
    - LLM 调用走 `lib/llm-provider.ts` 双 vendor + fallback

- [x] **UC-04-02** [P2]
  - **作为** 收藏的 repo 在上游 README 被重写的开发者
  - **我希望** 点"重新建议"让 LLM 重新分类
  - **以便** 旧 tag 根据新内容刷新，不用我重读 50 页 README
  - **实现细节**:
    - `components/re-suggest-button.tsx` → `reSuggestTagsAction`
    - `buildSuggestInputForSlug` 读 `readme.md` + `info.json` 构造 `SuggestInput`
    - 失败 / skipped 不计入 llm-stats

- [x] **UC-04-03** [P1]
  - **作为** 筛选大量 AI 建议 tag 的开发者
  - **我希望** 在 tag 编辑框内联看建议 tag，hover 显示 rationale + 一键应用
  - **以便** 不用离开编辑器或滚到独立 section 就能采取行动
  - **实现细节**:
    - 术语统一：用户可见文案"Claude 建议" → "AI 建议"（Claude 品牌名仅保留在 system prompt / JSDoc）
    - 删除独立"AI 建议的 tag" section，入口移到 `tag-editor` 顶部
    - "AI 建议（5）"横栏默认折叠 / 空；点 "✦ AI 建议" 展开
    - 被建议的 tag chip 加 `Sparkles` 图标 + 虚线 border + `data-llm-suggested="true"` + `data-llm-rationale="..."`
    - 用户点 chip → 一键加到 `tags` + 该 chip `suggested` 标记消失
    - rationale 通过 hover tooltip 显示（@radix-ui/react-tooltip 或手写 `HoverCard`，≤ 280 字符 + confidence %）
    - 复用 `reSuggestTagsAction`（已支持返回 enriched suggestions + llmError）

- [x] **UC-04-04** [P3]
  - **作为** 关注 LLM 成本的开发者
  - **我希望** 在 settings 页看月度 token 用量 + cache 命中率
  - **以便** 知道用量是否可持续，或是否在接近意外账单
  - **实现细节**:
    - `app/api/llm-stats/route.ts` 返回当月 + 上月 + 30 天总量 + cache 命中率（`?month=YYYY-MM`）
    - `components/llm-stats-panel.tsx` 渲染
    - cacheHitRate = cacheRead / (cacheRead + input)，分母为 0 时返回 0
    - 累计文件 `$USER_ROOT/.llm-stats.json`（tmp + rename 原子写，按 `YYYY-MM` 聚合）

- [x] **UC-04-05** [P2]
  - **作为** 阅读英文 SDK stack trace 不熟练的开发者
  - **我希望** 所有错误——鉴权 / 404 / 网络 / 解析——都以友好中文消息呈现
  - **以便** 能在不解码 SDK 异常的情况下处理错误
  - **实现细节**:
    - `LlmUserError` 推广到鉴权错误 / scraper 404 / scraper 网络错误
    - `lib/friendly-error.ts` 服务端 action throw → UI 友好映射
    - 错误信息走 `lib/log-sanitizer.ts` 脱敏后写 stderr JSON

- [—] **UC-04-06** [P3]
  - **作为** 工作流独特、闭集 taxonomy 不够用的开发者
  - **我希望** 在 admin 入口选不同 taxonomy 变体(默认 / 个人 / 团队 / 自定义子集),整体应用立即生效
  - **以便** 不同场景用不同分类维度(如个人项目看 shape+task,团队项目看 domain-app),不强迫单一 taxonomy
  - **实现细节**:
    - `data/taxonomies/{default,personal,team}/<dim>.yml` 多文件 + `$USER_ROOT/taxonomy/<user-name>.yml` 用户自定义
    - `lib/taxonomy.ts:loadTaxonomy(variant)` 按当前 `taxonomyVariant` 字段读;`variant` 字段写 `$USER_ROOT/config.json`(同 uiVisibility/locale 同一文件)
    - 切换走 `setTaxonomyVariantAction` server action,触发 `revalidatePath('/')` + `/repos/*` + `/tags/*`
    - `components/taxonomy-switcher.tsx` 在 /admin 页面内列出可选项 + 当前选中态高亮
    - 切换时若用户已有 repo,LLM `suggestTags` 的 enum 跟着变 → 已打标的 tag 不在当前 taxonomy 时显示 `⚠ 未知 tag` chip + 一键移除入口
    - 数据契约:`data/taxonomy.yml`(v1 默认版)保留向后兼容,新代码优先读 `data/taxonomies/default/` 目录形式

- [x] **UC-04-07** [P1]
  - **作为** 收藏 100+ repo 后觉得默认 taxonomy 不够贴合自己技术栈的开发者
  - **我希望** 在 `$USER_ROOT/taxonomy.yml` 加自己独有的 tag(如 `shape: workflow/plugin/research`)、或禁用某条默认 dependency 规则(比如不想让 shape=lib 自动隐 modality),改完重启 dev 立即生效
  - **以便** 个人分类词典不与项目升级冲突,提交到自己的 git 仓库后多设备 / 重装自动加载,不用 PR 改源码
  - **实现细节**:
    - `$USER_ROOT/taxonomy.yml` 文件格式:与 `data/taxonomy.yml` 相同(共享 `TaxonomySchema` 校验),只放用户想补充 / 覆盖的部分
    - 合并语义:**全量补充** + `disabledDeps` 列表(详见 add.md §DA-18 + IF-04-10/11)
    - 路径解析复用 `lib/taxonomy.ts:taxonomyAbsolutePath()` 模式,加一个 `userTaxonomyAbsolutePath()` 解析 `$USER_ROOT/taxonomy.yml`
    - admin 页加 "Reload taxonomy" 按钮(`components/admin-taxonomy-reload.tsx`):点一下 → 调 `reloadTaxonomyAction` server action → 推 SSE → 客户端 router.refresh
    - 升级 README 章节:"Personal taxonomy" 一节,示例放 `~/.gh-curio/taxonomy.yml` 完整骨架
    - **不**做:可视化编辑器(避免与 UC-04-06 重叠)
    - **不**做:热重载(避免 fs-watcher 多路 + SSE 重复推送),重启 dev 生效
    - **不**做:三段式 `override/add/remove`(合并语义用"全量补充 + disabledDeps"更简单,见 add.md §DA-18)

- [x] **UC-04-08** [P1]
  - **作为** 在 admin 模式下批量加 repo 的单用户
  - **我希望** AI 打标返回后,**每个 dim 的 top-1 置信度 tag 自动写入 `tags` 字段**,省去"应用 N 个 tag"的点击
  - **以便** submit 后直接跳详情页就能看到已选好 tag,少数在 detail 页调整即可
  - **实现细节**:
    - 仅 admin 模式生效:`uiVisibility.canAddRepo && uiVisibility.canEditRepoTags` 双向条件,普通 UI 隐藏(防误触)
    - 开关:`$USER_ROOT/config.json:isAutoApplyTop1Tags` (bool,默认 `false`);关 = 走原流程
    - 触发点:`addRepoAction` 内,LLM 调用完之后;**仅**当 `info.json` 首次写入(新 repo,不是 refresh / 重打)才 apply
    - **人优先**:对老 repo (已有 `tags`)不 apply,避免覆盖用户的手动编辑
    - **无置信度阈值**:直接取每个 dim 的 `confidence` 最高 tag(`> 0` 即可),90% AI 选对 + 少数详情页可调
    - **写回**:`patchRepo(slug, { tags: bucketsFromTop1 })` —— 复用 `IF-04-12 applyLlmTop1()` 纯函数
    - admin 页加 toggle:在 `data/config.json` schema 增 `isAutoApplyTop1Tags` 字段 + admin 渲染 UI(M13-T1 uiVisibility 风格)
    - `revalidatePath` 不变(详情页 revalidate 时已含 tags)
    - **不**做:置信度阈值(per-dim 阈值复杂、代价 > 价值)
    - **不**做:re-suggest 后自动 apply(只针对首次 add,re-suggest 仍走 detail 页人工)
    - **不**做:per-dim 阈值或 N > 1 同时 apply(只 top1,简单)
  - **关联 IF**:IF-04-12

### UC-05: 搜索与筛选

- [x] **UC-05-01** [P2]
  - **作为** 隐约记得 repo 用途但不记得名字的开发者
  - **我希望** 跨 title、description 和笔记的全文搜索
  - **以便** 通过模糊关键词匹配找到，而不是精确 slug
  - **实现细节**:
    - `lib/search.ts` 客户端 `MiniSearch` 索引
    - 索引字段：`title` + `description` + `body`（notes.md 的 body 部分）

- [x] **UC-05-02** [P1]
  - **作为** 对比 repo 的开发者
  - **我希望** 按 stars、pushed date、名字或其他列排序（asc / desc）
  - **以便** 优先看"热门"或"近期活跃"
  - **实现细节**:
    - `lib/repo-filter.ts:sortRepos` 支持 numeric / text / 日期，全 8 字段 + asc/desc + 空值永远末位

- [x] **UC-05-03** [P1]
  - **作为** 有 1000+ repo 的开发者
  - **我希望** 虚拟滚动 + 键盘导航（j/k/o/n/c/e/f/?）
  - **以便** 大规模浏览仍流畅，免鼠标
  - **实现细节**:
    - 虚拟滚动（TanStack Table virtualizer 或自写）
    - M12 键盘快捷键：j/k 改变选中 index、o/n 跳转详情、c 清空筛选、? 打开 cheat sheet
    - 跨平台 Cmd (macOS) / Ctrl (Win/Linux) 修饰键兼容
    - 不抢 input / textarea / contenteditable 中的键位

### UC-06: 导入导出与同步

- [x] **UC-06-01** [P2]
  - **作为** 想要可移植备份知识库的开发者
  - **我希望** 导出全部到 CSV 或 JSON
  - **以便** 外部版本化或在 spreadsheet 里分析
  - **实现细节**:
    - `lib/export.ts` 序列化全部 repos
    - `app/api/export/route.ts` 提供下载端点

- [x] **UC-06-02** [P3]
  - **作为** 使用多设备的开发者
  - **我希望** 拉取自上次同步以来的变更（增量 diff）
  - **以便** 每次会话不用重新下载 50MB 未变更的 Markdown
  - **实现细节**:
    - JSON 输出含每文件的 `mtime`（info.json mtime = 抓取时间真相）
    - 客户端对比 `mtime > since` 拉差异

- [x] **UC-06-03** [P3]
  - **作为** 拥有早于 LLM tagger 的旧 repo 的开发者
  - **我希望** 一个批量工具为它们统一补打 LLM tag
  - **以便** 整个收藏的分类统一，不只是 M3 之后
  - **实现细节**:
    - `scripts/batch-retag.ts` + `lib/llm-batch.ts`
    - Anthropic 单批上限 `MAX_BATCH_SIZE = 10_000`，超出报错
    - 失败 / 跳过有结构化日志

### UC-07: 主题与可访问性

- [x] **UC-07-01** [P1]
  - **作为** 夜深工作的开发者
  - **我希望** 切换 dark / light 主题，首屏不闪烁
  - **以便** 前 100ms 不被白底闪瞎眼
  - **实现细节**:
    - `<head>` 注入 inline script（`app/layout.tsx`），paint 前同步执行
    - 读 localStorage + `prefers-color-scheme`，toggle `<html class="dark">`
    - `try/catch` 容错（private-browsing localStorage 抛错 / 老浏览器无 matchMedia）
    - 严格 CSP 环境需 `'unsafe-inline'` ⚠️

- [x] **UC-07-02** [P1]
  - **作为** 手不离键盘的开发者
  - **我希望** 常用导航 + 操作的 j/k/o/n/c/e/f/? 快捷键
  - **以便** 常规工作完全不依赖鼠标
  - **实现细节**:
    - `components/keyboard-shortcuts.tsx` 全局注册
    - cheat sheet dialog（`?`）扩展列出全部新增快捷键 + 触发场景 + 平台差异
    - 单测：按键 → 操作映射（j/k 改变选中 index、o/n 触发 router.push、c 清空筛选、? 打开 dialog 等）；input 中按键被忽略

- [x] **UC-07-03** [P2]
  - **作为** 使用屏幕阅读器或辅助技术的开发者
  - **我希望** 每个交互元素都有正确的 lang / aria 属性
  - **以便** 辅助技术正确朗读 UI（而不是"button button button"）
  - **实现细节**:
    - `app/layout.tsx` `<html lang>`
    - tag chip / button / icon 全套 aria-pressed / aria-label
    - a11y：Toggle / 焦点 / 对比度达标

- [x] **UC-07-04** [P3]
  - **作为** 刚装上 gh-curio 的开发者
  - **我希望** 一次性 onboarding banner 讲解 add → tag → note 工作流
  - **以便** 5 分钟上手，不用先读 README
  - **实现细节**:
    - `components/onboarding-banner.tsx`
    - localStorage 标记首次访问

- [x] **UC-07-05** [P2]
  - **作为** 想用英文界面工作的开发者
  - **我希望** 在偏好入口（顶 nav 或 `/settings`）看到一个语言下拉 / 开关，可选 zh / en
  - **以便** 不需要手动改源码 / 配置文件来切语言
  - **实现细节**:
    - 新增 `app/settings/page.tsx`（或挂在现有 nav dropdown 下；与 `/admin` 区分——这是 user preferences 不是 admin 开关）
    - 选项：`<Select value={locale} onChange={setLocale}>` 列出 `'zh' | 'en'`
    - 当前选中态高亮；保存即生效，不需"应用"按钮
    - 走 `setLocaleAction` server action → 写 `$USER_ROOT/config.json`

- [—] **UC-07-06** [P2]
  - **作为** 切换了语言的开发者
  - **我希望** 当前页所有 UI 文案 / 错误消息 / TagChip 显示名立即重渲染成新语言
  - **以便** 不需要刷新页面或重新登录
  - **实现细节**:
    - 切换 = 写 config.json + 更新 `LocaleProvider` 的 Context state
    - 所有 `t('key')` 调用通过 `useLocale()` 订阅 locale 变化 → 触发组件 re-render
    - **不重新走 server round-trip**（首屏 SSR 才是 server 端读 config.json 的时机；切换属于纯 client 行为）
    - TagChip 的 `locale` prop 从硬编码 `'zh'` 改为 `useLocale()` 返回值
    - e2e：切 en 后 TagChip 显示英文名；切 zh 后立即回到中文

### UC-08: 回收站

- [x] **UC-08-01** [P0]
  - **作为** 误删 repo 的开发者
  - **我希望** 从回收站恢复
  - **以便** 笔记、tag、review 状态完整保留
  - **实现细节**:
    - `app/trash/page.tsx` 列出 `.trash/<slug>.<ts>/`
    - Restore → `mv` 回 `repos/`
    - 跳详情页

- [x] **UC-08-02** [P1]
  - **作为** 确定不再需要某个回收站项的开发者
  - **我希望** 仅永久删除那一个
  - **以便** 回收站保持干净，不用全清
  - **实现细节**:
    - 单个 Permanent delete → `rm -rf`

- [x] **UC-08-03** [P2]
  - **作为** 几个月累积了 50 个回收站项的开发者
  - **我希望** 一键清空整个回收站
  - **以便** 不用逐个 permanent delete
  - **实现细节**:
    - 受 `uiVisibility.canEmptyTrash` 守卫（IF-07-04）

- [—] **UC-08-04** [P3]
  - **作为** 长期使用(> 半年)后回收站累积了一堆几月前的旧删除项的开发者
  - **我希望** 超过 N 天的回收站项自动清理
  - **以便** 不必手动定期清空,也不必担心磁盘空间被永久占用
  - **实现细节**:
    - 新增 `lib/trash-cleanup.ts:purgeExpiredTrash({olderThanDays})` server action
    - 触发点:① 每次 `pnpm dev` / Next.js 启动时(单次);② admin 入口的"立即清理"按钮(可选)
    - 默认阈值 30 天(`TRASH_AUTO_PURGE_DAYS`),通过 env `CURIO_TRASH_AUTO_PURGE_DAYS` 覆盖,设 0 关闭
    - 走 `uiVisibility.canEmptyTrash` 守卫(与手动 empty 复用同一权限)
    - 清理前写一条 info 日志(pino):被删文件数 + 总大小 + 阈值;不删 N 天内的
    - 单测:阈值边界(N-1 / N / N+1 天三类文件保留/删除正确)+ 权限拒绝

### UC-09: 管理与鉴权

- [x] **UC-09-01** [P1]
  - **作为** 想防止偶然访客进入危险设置的项目所有者
  - **我希望** 用单一共享密码登录 `/admin`
  - **以便** 破坏性 toggle 不会因任何拿到 URL 的人手滑触发
  - **实现细节**:
    - `.env` `CURIO_ADMIN_TOKEN=<random-secret>`（生成 `openssl rand -hex 32`）
    - Next.js middleware (`middleware.ts`) 拦截 `/admin*` + `/api/admin/*`
    - `/admin/login` 页面 client component → `verifyAdminTokenAction` server action
    - 服务端 HMAC 签名 cookie（httpOnly + Secure + SameSite=Lax + 24h 过期，`COOKIE_MAX_AGE_MS`）
    - matcher: `['/admin/:path*', '/api/admin/:path*']`

- [x] **UC-09-02** [P1]
  - **作为** 大多数时间处于"仅浏览"模式的开发者
  - **我希望** 破坏性按钮（delete、manage tags、empty trash）通过 uiVisibility 矩阵隐藏
  - **以便** 随便点击时不会误删 repo
  - **实现细节**:
    - `data/config.json` schema 加 `uiVisibility` 字段（Zod），9 个 boolean：
      - `canAddRepo` / `canDeleteRepo` / `canEditRepoTags` / `canEditRepoNotes`
      - `canAddTag` / `canDeleteTag` / `canManageTaxonomy`
      - `canViewTrash` / `canEmptyTrash`
    - 默认值：`canAddRepo=true` / `canDeleteRepo=false` / `canEditRepoTags=true` / `canEditRepoNotes=true` / `canAddTag=false` / `canDeleteTag=false` / `canManageTaxonomy=false` / `canViewTrash=true` / `canEmptyTrash=false`
    - `lib/ui-visibility.ts:getUiVisibility()`（mtime 缓存 + schema 校验失败回退默认）
    - nav 栏 / 列表 CTA / 详情页 Delete / tag-editor 只读 / tag 详情 Delete / 回收站 清空按钮 都按矩阵渲染
    - 单测：默认值、缺失字段回退、损坏 JSON 回退、mtime 缓存命中

- [x] **UC-09-03** [P1]
  - **作为** 拥有单一共享 admin 密码的项目所有者
  - **我希望** `/admin` 登录限速（5 分钟 5 次失败 → 该 IP 冷却 15 分钟）
  - **以便** 即使密码较弱，也能缓解暴力破解
  - **实现细节**:
    - 同 IP 5 分钟内 5 次失败 → 15 分钟冷却
    - `lib/admin-token.ts:checkBruteForce`
    - 失败 / 成功 attempt 走 pino

- [—] **UC-09-05** [P3]
  - **作为** 误改 / 误删后想定位"刚才发生了什么"的项目所有者
  - **我希望** 在 /admin 看 audit log 时间线(谁、何时、改了什么字段)
  - **以便** 5 秒定位误操作并 restore,而不是翻 git log + frontmatter diff
  - **实现细节**:
    - 新增 append-only 文件 `$USER_ROOT/.audit-log.jsonl`(JSON Lines,每行一条 audit 记录)
    - server actions 在写路径 hook:addRepo / deleteRepo / updateRepoTags / updateRepoNotes / addTag / deleteTag / setUiVisibility / setLocale / setTaxonomyVariant
    - 字段:`ts` (ISO 8601) / `action` / `slug?` / `fields?`(变动的 key 列表,不存值避免敏感) / `ip?` / `result`(success/denied/error)
    - `app/admin/audit/page.tsx`(admin-only)渲染倒序时间线 + slug / action 过滤
    - 单测:append-only(并发写不丢行)+ 过滤 + 体积上限(> 10MB 自动归档 `.audit-log.<ts>.jsonl.gz`)
    - 不引入第三方 audit 库,~150 行自写 + file lock(`withFileLock` + 原子追加)

### UC-10: Tag 维度依赖

> 让 shape / modality / task / domain-app 四个维度之间的语义依赖可声明（例:`shape=lib/framework` 不再要求 `modality`），UI / LLM / 筛选三处共用同一份规则。软提示策略保留向后兼容。详见 add.md §DA-16。

- [x] **UC-10-01** [P0]
  - **作为** 想自定义 tag 维度依赖规则的知识库管理员
  - **我希望** 在 `taxonomy.yml` 内独立 `dependencies` 段声明规则,并由统一加载器暴露给 UI / LLM / 筛选
  - **以便** 改动一处就能让三处都遵守,不用为每处重复维护
  - **实现细节**:
    - `data/taxonomy.yml` 加 `dependencies` 段,Zod schema 扩 `lib/frontmatter.ts` 的 `TaxonomySchema`
    - 规则形式:`- when: { dim: shape, op: in, values: [lib, framework] }` + `hide: [modality]` / `require: [modality, task]`
    - 新增 `lib/tag-dependencies.ts`:`loadDependencies()` + `getVisibleDims(currentShape)` + `getRequiredDims(currentShape)` + `isLegalCombination(dims)`(纯函数,client + server 都可 import)
    - v0.4 预置 3 条规则:`shape ∈ {lib, framework}` → `hide: [modality]`;`shape ∈ {model, dataset}` → `require: [modality, task]`;`shape = prompt` → `require: [modality, task]`
    - 不破坏旧数据:Zod `TaxonomySchema` 加 `dependencies` 为 optional,缺失时按"无规则"处理
    - 单测:yaml 解析 + 规则求值 + 缺失字段回退

- [x] **UC-10-02** [P0]
  - **作为** 在 TagEditor / 列表筛选时面对不适用维度的开发者
  - **我希望** UI 按依赖规则自动灰显占位不适用维度(而非强迫配置)
  - **以便** 注意力只集中在当前 shape 实际相关的字段,不被无关维度噪声干扰
  - **实现细节**:
    - `components/tag-editor.tsx`:订阅 `useTagDependencies(currentShape)`,`hide` 列表里的维度编辑区渲染为灰显占位 + tooltip(内容:"当前 shape 不要求 {dim}";点击占位可展开查看历史 tag,但不允许新增)
    - `components/repo-list-table.tsx`(依赖 UC-01-02):被 `hide` 的维度列整列隐藏(列设置同步),但 `tag chip` 在 repo 卡片里的渲染**不受影响**(已有数据的违例 tag 仍可见)
    - 列表筛选侧栏 `components/repo-filter.tsx`:被 `hide` 的维度筛选项同样灰显占位 + tooltip(防止筛出空组合)
    - 依赖 `lib/tag-dependencies.ts:getVisibleDims()`,无规则时所有维度正常显示(v1 现状兼容)

- [x] **UC-10-03** [P0]
  - **作为** 长期使用 gh-curio 并依赖 LLM 自动打标的开发者
  - **我希望** LLM `suggestTags` 收到依赖规则作为禁填清单,跳过违例字段
  - **以便** 不用每次手动删 shape=lib 时 LLM 乱填的 modality,降低返工成本
  - **实现细节**:
    - 依赖 IF-03-*:`lib/llm.ts:buildSuggestInput` 在构造 prompt 时调用 `lib/tag-dependencies.ts:getRequiredDims(currentShape)`,把"必填 + 禁填"两个清单都注入 system prompt
    - JSON Schema enum(DA-7)保持不变,依赖规则作为 prompt 层的"软约束"提示,真正拒绝违例 tag 仍走 Zod 二次校验
    - 若用户后续手动改 shape(从 lib → model),TagEditor 不会自动补出 modality(那是 UC-10-02 的 UX 责任);LLM 仅在下次 `re-suggest` 时应用新规则
    - 单测:`buildSuggestInput` 输出含依赖规则;mock LLM 返回违例 tag 时 Zod 校验拒绝并记录 warn

### UC-12: 批量添加 repo

> 让 `/repos/new` 一次性粘贴多个 GitHub URL 顺次添加,且 LLM 打标改为后台执行不阻塞 addRepo 流程(详见 add.md §DA-17)。

- [x] **UC-12-01** [P0]
  - **作为** 发现一批相关 GitHub repo 想一起入库的知识库管理员
  - **我希望** 在 `/repos/new` 表单的 input(textarea)里一次性粘贴多个 URL,支持 `,`、`;`、`\`、空格、换行等多种分隔符混用
  - **以便** 一次提交即可添加 N 个 repo,不用逐个粘贴等待 30 秒循环
  - **实现细节**:
    - `components/add-repo-form.tsx`:把单 URL `<input>` 替换为多行 `<textarea>`,placeholder 文案:`每行一个,或用 , ; \ 空格 等分隔,如: a/b, c/d; e/f\`g/h`
    - `lib/repo-input-parser.ts`(新,前后端复用):导出 `parseRepoUrls(text: string): Array<{owner: string, name: string, raw: string}>` 纯函数,支持分隔符 `,` / `;` / `\` / 空格 / `\n` / `\t` 任一混用,trim、跳过空行、跳过明显非法输入(如不以 `a/b` 或 URL 开头),返回同时含合法的与 `errors[]`
    - 前端在 submit 前调用 `parseRepoUrls` 给出"将添加 N 个,跳过 M 个"的预览(如有 errors[],前端红框展示跳过行的 row + 原因)
    - `lib/repo-input-parser.ts` 必须纯函数 + 无副作用,单测覆盖各类分隔符混用 / 非法输入(空 / 纯空格 / 重复 / 完整 URL vs `owner/name`)
    - 不破坏 UC-B 单 URL 输入向后兼容(若输入含 0 个分隔符,即按单 URL 处理)

- [x] **UC-12-02** [P0]
  - **作为** 在 `/repos/new` 一次性添加多个 repo 的知识库管理员
  - **我希望** 多个 repo 按顺序顺次添加,AI 打标在后台异步执行,不阻塞 submit 返回
  - **以便** submit 后 ≤ 2 秒看到"已添加 N 个"的 toast,而非等待 N × 5-15s 才返回;AI 标签后续通过详情页横栏自动出现
  - **实现细节**:
    - 依赖 UC-12-01:`parseRepoUrls` 解析后的数组作为入参
    - 新增 `server/actions/repos.ts:addRepoBatchAction(parsedUrls)`:`for (const {owner, name} of parsedUrls)` 串行执行复用现有 `addRepoAction`,捕获每条的 `result.ok | result.error` 进数组
    - 串行而非并发:① 避免 GitHub API 限流(DA 之外的成本考量)② 避免 `withFileLock` 争用(`<slug>.lock` 互斥但 N 把锁同时打会 timeout)
    - 关键依赖:**`addRepoAction` 改造**:增加参数 `{ skipLlm: true }`,内部把 `suggestTags` 步骤挪出到 `void Promise.resolve().then(...)` 异步执行,不阻塞 server action 返回(详见 IF-12-02)
    - 错误处理:单条失败累计到 errors[],**不中断**后续(用户能容忍部分失败,不希望整批回滚)
    - 前端:`components/add-repo-form.tsx` 展示 `进度列表`(逐行显示 `✅ foo/bar` / `⏳ foo/baz` 等待中 / `❌ qux/quux: <reason>`),支持单条 retry
    - 详情页 UI:`components/repo-detail.tsx` 接受 `llmStatus: pending | ready | failed`,LLM 未就绪时显示"AI 建议生成中..."(配合 fs-watcher / SSE 实时刷新)
    - 依赖 IF-12-01 / IF-12-02 / IF-12-03;不依赖 IF-06-01 CSV 导入(这是不同 path,但可共享 `parseRepoUrls`)

- [~] **UC-13-01** [P2]
  - **作为** 收藏 50+ repo 后看到子分类 tag(例如 scene-text 是 ocr 的子分类)的个人用户
  - **我希望** tag chip 在显示时自动带父路径(`生成/代码生成` 等 displayName 形式),子分类的归属一眼能看出来
  - **以便** 不需点进详情页或查 `data/taxonomy.yml`,在 list / detail / TagEditor 中就理解"scene-text 是 ocr 下的场景文字识别"
  - **实现细节**:
    - 仅 1 级子展示父路径(与现 taxonomy `parent` 字段匹配,`scene-text` parent=`ocr` → `生成/场景文字识别`);多级时按需后续扩展
    - **不**加 config 开关:默认全开(简单 UX);若用户需要可在 doc 后续追加 `$USER_ROOT/config.json:showParentPath: bool`
    - 详情页 / 列表页 / TagEditor 三处 chip 都生效(共享 `<TagChip>` 组件,一次性改动)
    - **不**改变 chip 颜色或 hover 行为 — 只在 chip 文本前加 `parent-display-name/` 前缀
    - 父 tag 自身(parent=null)显示不带前缀,仍是 `OCR` 单独;仅子级带
    - `parent` slug 缺失(理论上 taxonomy 应保证,但 schema 没硬约束)时回退到 slug 单独显示,不报错
    - **upgrade 2026-07-16**:前缀从 spec 里写的 slug 形式(`ocr/scene-text` / `generation/code-generation`)改成 displayName(`生成/代码生成` / `OCR/场景文字识别`)。原因:用户实测觉得英文 slug 阅读不友好。建议 B 的理由是 list / detail / TagEditor 三处的 chip body 已经是 displayName-first,前缀切到 slug 会让 chip 在 zh locale 下视觉异常。slug 仍保留在 `aria-label` 里给 screen reader / E2E。
  - **子任务**(部分已合,部分重开):
    - [x] `getParentPath` helper 实现(IF-13-01 已 shipped)
    - [x] chip body 加 `parent-display-name/` 前缀(3 处组件 list / detail / TagEditor)
    - [ ] parent slug 缺失回退(当前样例有 1 例 local data 触发,未 commit)
    - [ ] 详情页 / 列表页 chip prefix 视觉验证 + E2E snapshot
  - **关联 IF**:IF-13-01(`getParentPath` 纯函数 helper)

## Inner Feature — 系统内在

### IF-01: 数据存储与字段契约

- [x] **IF-01-01** [P1]
  - **特性描述**: 每个仓库用 per-directory + 三文件拆分存储不同归属的数据，物理隔离 GitHub 事实与用户/LLM 派生数据，让 `refreshMeta` 重抓不会覆盖用户编辑。
  - **实现细节**:
    - `repos/<owner>__<name>/info.json` — GitHub 抓取的事实（JSON，Zod 校验，mtime = 抓取时间）
    - `repos/<owner>__<name>/readme.md` — GitHub README 原文（无 frontmatter，body 即 README）
    - `repos/<owner>__<name>/notes.md` — 用户 + LLM 派生数据（Zod frontmatter + Markdown body）
    - 关键设计：`info.json` **不含** tag / reviewStatus / personalRating；`notes.md` **不含** stars / forks
    - 文件可选性：`info.json` 必有，`readme.md` / `notes.md` 可选

- [x] **IF-01-02** [P0]
  - **特性描述**: 显式声明每个 frontmatter 字段属于 GitHub-sourced / User-owned / LLM-suggested 三层之一，让 `mergeGitHubMeta` 在重抓时只覆盖 GitHub 层，用户字段绝不被动。
  - **实现细节**:
    - **GitHub-sourced**：`stars` / `forks` / `watchers` / `openIssues` / `defaultBranch` / `language` / `languages` / `license` / `createdAt` / `pushedAt` / `fetchedAt` / `sizeKB` / `topics` / `readme`
    - **User-owned**：`slug` / `url` / `title` / `description` / `tags` / `reviewStatus` / `priority` / `confidence` / `personalRating` / `relatedRepos` / `references` / `body`
    - **LLM-suggested**：`llmSuggestedTags` / `llmNeedsReview`
    - `mergeGitHubMeta` 仅替换 GitHub-sourced 字段；用户字段**绝不**覆盖
    - 改数据模型前先确认归属

- [x] **IF-01-03** [P0]
  - **特性描述**: 用 tmp + rename 保证 frontmatter 写入不会被半写损坏（断电 / 进程被杀不会留下半行 YAML）。
  - **实现细节**:
    - `lib/frontmatter.ts:atomicWrite`
    - 防半写损坏 frontmatter（断电 / 进程被杀）
    - ⚠️ tmp 与 target 跨 fs 时 `rename` 退化为 copy + delete（mount 检测缺失）

- [x] **IF-01-04** [P0]
  - **特性描述**: 用 proper-lockfile 做跨进程文件级锁，防止外部编辑器（vim / VS Code）与 Next.js 进程并发写同一 MD 导致文件撕裂；5s 超时抛错让用户感知而非沉默延迟。
  - **实现细节**:
    - `lib/lock.ts:withFileLock` / `LockBusyError`
    - 锁文件 `.locks/<hash>.lock`（hash 是 target abs path 的转义）
    - 超时不重试——让用户感知冲突而非沉默延迟

- [x] **IF-01-05** [P1]
  - **特性描述**: 用 Zod 校验 frontmatter 结构，解析失败时不抛而是 skip + warn 单文件，避免坏文件拖死整个列表加载。
  - **实现细节**:
    - `lib/frontmatter.ts:RepoFrontmatterSchema` / `TagBucketsSchema`
    - `parseRepoMdOrThrow` / `serializeRepoMd`
    - `listRepos` 解析失败**skip + warn 单文件**，不抛（DA-5）

- [x] **IF-01-06** [P2]
  - **特性描述**: 旧版扁平 `<owner>__<name>.md` 在读取时自动就地升级到新三文件目录布局，用户无感迁移。
  - **实现细节**:
    - `getRepo()` 检测到旧布局时**就地升级**到新布局
    - `data/taxonomy.yml` 同时升级到 path-style slug + `name_i18n`
    - 笔记路径 `tags/<dim>/<slug-path>.md`（`/` 映射为子目录）

### IF-02: GitHub 集成

- [x] **IF-02-01** [P0]
  - **特性描述**: 用官方 Octokit SDK 抓取 GitHub 仓库元数据和 README 原文，作为 `scraper` 的默认实现。
  - **实现细节**:
    - `lib/github.ts:fetchRepoMeta` / `fetchRepoReadme`
    - `RepoMeta` 类型（`lib/github.ts`）
    - User-Agent 字符串 `gh-curio`（M2-T5 修复）

- [x] **IF-02-02** [P1]
  - **特性描述**: 把 GitHub API 返回的元数据本地缓存 7 天，避免频繁重复抓取触发 60/h 限速。
  - **实现细节**:
    - `lib/cache.ts`：`META_TTL_MS = 7 * 24 * 60 * 60 * 1000`
    - `info.json` mtime = 抓取时间真相；命中读 mtime
    - `getCachedRepoMeta()` 兜底：MD frontmatter 的 `readme` 为空时回退读 on-disk JSON cache
    - 过期清理：`readCache` 主动 unlink

- [x] **IF-02-03** [P2]
  - **特性描述**: 抽象 scraper 接口，优先调用用户的自定义 CLI scraper（`data/scraper.*`），缺省时回落到 Octokit；内存缓存用 LRU 控制容量。
  - **实现细节**:
    - `lib/scraper.ts:runScraper` / `hasUserScraper`
    - 优先用户自定义 CLI scraper（`data/scraper.*`），否则走 Octokit
    - `scraper.memCache` 改为 LRU（手写 Map-based，2000 条上限），过期与淘汰都要触发

- [x] **IF-02-04** [P0]
  - **特性描述**: 检测到 GitHub 上仓库被改名（owner / name 变化）后，本地自动 mv 文件到新路径并同步更新 frontmatter 的 `slug` / `url` / `readme`。
  - **实现细节**:
    - `lib/repo-store.ts:refreshMeta` 检测 GitHub 实际 owner/name 跟本地 slug 不一致
    - 不一致则 `fs.rename` 文件到新位置 + 改 frontmatter `slug` / `url` / `readme`
    - 单测：mock GitHub 返回不同 owner/name，验证文件被 mv 且 frontmatter 更新

- [x] **IF-02-05** [P3]
  - **特性描述**: HTTP 请求带上 `gh-curio` User-Agent，让 GitHub 后端识别为本工具（避免被识别为老的 repo-mind 工具）。
  - **实现细节**:
    - `lib/github.ts:75` userAgent 字符串从 `repo-mind` 改为 `gh-curio`
    - 防止 GitHub 把请求识别为老的 repo-mind 工具

- [x] **IF-02-06** [P2]
  - **特性描述**: 把 GitHub API 的 404 / 403 / 429 等错误响应转换为带类型的领域错误（`GitHubNotFoundError` / `GitHubRateLimitError`），供上层友好提示。
  - **实现细节**:
    - `fetchRepoMetaById` 404 → `GitHubNotFoundError`（含 `x-ratelimit-remaining` reset 兜底分支）
    - 403/429 → `GitHubRateLimitError`（含"无 reset header"兜底分支）
    - 错误信息走 `summarizeGitHubError(err)` 脱敏

### IF-03: LLM 集成

- [x] **IF-03-01** [P1]
  - **特性描述**: 抽象 Anthropic + OpenAI 两个 vendor，主 vendor 瞬时失败时自动 fallback 到备 vendor；鉴权 / 解析错误不 fallback，避免掩盖真 bug。
  - **实现细节**:
    - `lib/llm-provider.ts:LlmProvider` + `AnthropicProvider` + `OpenAiProvider` + `FallbackLlmProvider`
    - SDK `maxRetries: 5` 指数退避（429/5xx）
    - fallback 触发条件：**只** HTTP 5xx / 429 / `ECONNRESET` / `ETIMEDOUT` / `fetch failed`
    - 不会 fallback（直接抛错）：鉴权 401/403、context 过长 413、parse 失败
    - 启用前提：`OPENAI_API_KEY` 已设 + 主 provider 不是 openai
    - `CURIO_FALLBACK_MODEL=disabled` 显式关 fallback

- [x] **IF-03-02** [P0]
  - **特性描述**: LLM 输出强制走 JSON Schema enum + Zod 二次校验，标签 slug 必须在闭集 taxonomy 内，防止"幻觉标签"污染 taxonomy。
  - **实现细节**:
    - `lib/ai-schemas.ts` Zod schema：tag slug + dimension + confidence [0,1] + rationale < 280 char
    - LLM 输出强制 enum：tag slug 必须在 taxonomy 内；dimension ∈ {shape, modality, task, domain-app}
    - confidence < 0.6 → 标 `needsReview=true`

- [x] **IF-03-03** [P2]
  - **特性描述**: 当 taxonomy 大于 80 tag 或 README 超长时按比例抽样 / 截断，控制单次 LLM 调用 prompt 的 token 数。
  - **实现细节**:
    - `lib/llm.ts:taxonomyForPrompt` + `MAX_TAGS_IN_PROMPT = 80`
    - 按 dim 比例均匀抽样；超出时标注 `taxonomyTruncated: true` 进日志
    - README smart-truncate：`README_MAX_CHARS = 4000`，超长在末尾加 `README_TRUNCATED_MARKER`
    - 单测：采样比例正确 + 截断行为

- [x] **IF-03-04** [P3]
  - **特性描述**: 累计每月 LLM token 用量与 cache 命中率，原子写入 JSON 文件，settings 页可查。
  - **实现细节**:
    - `lib/llm-stats.ts` 累计 input/output/cacheRead/cacheWrite tokens 到 `$USER_ROOT/.llm-stats.json`
    - `recordUsage(model, usage)` 仅成功路径调用
    - `cacheHitRate = cacheRead / (cacheRead + input)`，分母为 0 时返回 0
    - tmp + rename 原子写

- [x] **IF-03-05** [P1]
  - **特性描述**: 把硬编码在源码里的 prompt 抽到独立目录，支持版本控制 + golden set 评测，让 prompt 迭代不再依赖 PR review 主观判断。
  - **实现细节**:
    - 当前：`SYSTEM_PROMPT` 35 行硬编码在 `lib/llm.ts:519`；改 prompt = 改源码 + git commit
    - 计划：
      - 新建 `lib/prompts/system.v1.md` / `system.v2.md` 版本化
      - `buildUserPrompt`（`lib/llm.ts:584`）抽到 `lib/prompts/user.ts`
      - golden set: `lib/prompts/__tests__/golden/` 装 N 个 `(input, expected_tags)` 对
      - `pnpm eval-prompts` 跑评测 + 输出 pass rate
    - WHY：add.md §10 毛病 2——prompt 是源码字面值，无版本控制 / A/B 基础设施

- [x] **IF-03-06** [P2]
  - **特性描述**: 从 `~/.claude/settings.json` / `~/.codex/config.toml` 自动发现 API key + base URL，简化多 vendor 切换的环境配置。
  - **实现细节**:
    - `lib/llm-config.ts:loadClaudeConfig` / `loadCodexConfig`
    - 读 `~/.claude/settings.json` + `~/.codex/config.toml`，自动发现 API key
    - `CURIO_LLM_MODEL` 支持 `anthropic:<m>` / `openai:<m>` / `openai:<codex>:<m>` 前缀
    - `ANTHROPIC_AUTH_TOKEN` 作为 `ANTHROPIC_API_KEY` alias
    - `BUB_MODEL` legacy alias（保留 chat-agent 分支）

- [—] **IF-03-08** [P3]
  - **特性描述**: 当月 LLM 累计花费(input + output + cache read/write token × 单价)超过预算阈值时,触发告警通知,防止意外大额账单。
  - **实现细节**:
    - 数据源:复用 `lib/llm-stats.ts:loadMonthlyStats()`(IF-03-04 写入的 `$USER_ROOT/.llm-stats.json`)
    - 阈值:`$USER_ROOT/config.json:llmMonthlyBudgetUSD`(默认 $5,0 = 关闭)
    - 单价表:`lib/llm-pricing.ts`,常量 map per model(`Anthropic claude-3-5-sonnet` / `OpenAI gpt-4o` 等),写缓存 1/10 input 单价
    - 检查时机:`recordUsage` 累计后立即算本月总额,> 80% 阈值时 warn 日志,> 100% 时 error 日志 + 通知(可选 SMTP)
    - 通知:`$USER_ROOT/config.json:llmAlertChannel` ∈ `none` / `console` / `smtp`;`smtp` 走 nodemailer(增量依赖,~150KB)
    - `app/api/llm-stats/route.ts` 暴露 `/api/llm-stats` JSON 给 settings 页消费 + 显示"本月预估 $X.XX / $Y.YY"
    - 单测:阈值边界 + 单价 map 覆盖两个 vendor + 关闭(0)时不计算

### IF-04: 性能与缓存

- [x] **IF-04-01** [P2]
  - **特性描述**: 用 `globalThis` 缓存 SDK 客户端实例，配合 `module.hot.dispose` 主动失效，避免 HMR 重复创建 SDK 客户端（导致连接泄漏 / 配置漂移）。
  - **实现细节**:
    - `lib/llm-provider.ts:getProvider()` 用 `globalThis` 缓存（HMR 不漏 SDK 客户端）
    - `module.hot.dispose` 主动失效
    - 单测：HMR 失效

- [x] **IF-04-02** [P2]
  - **特性描述**: 手写 LRU 控制 scraper 内存缓存和 listRepos 缓存大小，防止大库场景下内存无限增长。
  - **实现细节**:
    - `lib/lru.ts` 手写 Map-based LRU
    - `scraper.memCache` 改为 LRU；过期与淘汰都要触发
    - 单测：LRU 淘汰

- [x] **IF-04-03** [P2]
  - **特性描述**: `listRepos()` 加 5s TTL + 全局 LRU 缓存，写操作时主动失效，平衡列表读取性能与数据一致性。
  - **实现细节**:
    - `listRepos()` 加 5s TTL + 全局 LRU
    - upsert / patch / delete / refresh 时显式失效
    - 单测：TTL 命中 / 写后失效

- [x] **IF-04-04** [P1]
  - **特性描述**: 列表页用 TanStack Table virtualizer，1000+ repos 也能流畅滚动。
  - **实现细节**:
    - TanStack Table virtualizer
    - 列表页 `components/repo-list-table.tsx` 启用

- [x] **IF-04-05** [P2]
  - **特性描述**: 详情页用 RSC streaming + Suspense，骨架先到再流式填 README / 笔记，首屏体感更快。
  - **实现细节**:
    - `app/repos/[...slug]/page.tsx` 先返回 layout，再流式填 README / 笔记
    - RSC streaming + Suspense 包裹

- [x] **IF-04-06** [P1]
  - **特性描述**: tag chip 鼠标悬停显示 rationale tooltip（≤ 280 字符 + confidence %），用于"AI 建议"标记的 tag 让用户点之前先看为什么建议。
  - **实现细节**:
    - 依赖：UC-04-03 + IF-03-02（rationale 字段由 LLM 输出 + Zod 校验）
    - 选项 A：`@radix-ui/react-tooltip`（~10KB gzip，a11y 完整）
    - 选项 B：手写 `HoverCard` client component（更小但需自己处理焦点 / ESC / aria）
    - 触发延迟：hover 300ms 后显示气泡（防误触）
    - 适配 `tag-chip.tsx` 的 `suggested` prop，content 来自 `data-llm-rationale` + `data-llm-confidence`
    - 单测：hover 触发 / 内容渲染 / ESC 关闭 / 键盘可达

- [x] **IF-04-10** [P1]
  - **特性描述**: `$USER_ROOT/taxonomy.yml` 加载器,与系统默认 `data/taxonomy.yml` 合并;两者任一 mtime 变化都让内存缓存失效(UC-04-07 后端支撑)。
  - **实现细节**:
    - 新增 `lib/taxonomy.ts:userTaxonomyAbsolutePath()` 解析 `$USER_ROOT/taxonomy.yml`(`getUserRoot()` 复用)
    - `loadTaxonomy()` 扩展为:先读 system → 再读 user(文件不存在 = `[]`) → `mergeTaxonomy(system, user)` → Zod validate → mtime 双源缓存
    - mtime 缓存 key 改成 `\`${systemMtime}|${userMtime}\``;任一变化即失效
    - user 文件不存在(用户还没定制)→ 静默跳过,不报错
    - user 文件存在但 YAML 解析失败 / Zod 校验失败 → 抛 `Invalid taxonomy.yml` 同 system 错误,带具体路径便于排查
    - 单测:user 不存在 / user 存在且合法 / user 存在但 Zod 失败 / 改任意一个文件后缓存失效

- [x] **IF-04-11** [P1]
  - **特性描述**: taxonomy 合并策略 —— 同名 slug 覆盖 + `disabledDeps` 列表过滤 + dependencies 全量补充(IF-04-10 内部使用)。
  - **实现细节**:
    - `lib/taxonomy.ts:mergeTaxonomy(system, user)` 纯函数:输入两个 `Taxonomy`,输出合并后的 `Taxonomy`
    - **tag 合并**:`dimension+slug` 相同 → user 整条覆盖 system;不同 → user 追加在 system `tags[]` 之后(同一 dim 下作为平级或子节点,parent 关系需在 user 端自行写对)
    - **dimension 合并**:union,user 的 name/color 覆盖同名 system
    - **dependency 合并**:用 `hash(rule.when)` 作为去重 key;user 列出 `disabledDeps: string[]` 的 hash 集合 → 从 system deps 中剔除;user 自己的 deps 追加在 system 之后
    - hash 算法:对 `when` 对象做 `JSON.stringify` 排序后 SHA-1 取前 12 字符(确定性、用户可在 YAML 里手写)
    - 暴露 `lib/taxonomy.ts:hashDependencyWhen(when)` 工具函数 + `pnpm` CLI `pnpm hash-dep` 帮用户算(可选,放 `scripts/hash-dep.ts`)
    - 单测:同名 slug 覆盖 / 不同名追加 / disabledDeps 生效 / dep hash 冲突去重 / 空 user 文件不破坏 system

- [x] **IF-04-12** [P1]
  - **特性描述**: `applyLlmTop1()` 纯函数 —— 接受 `SuggestResult` + `TagBuckets` 现状(可能为空),返回每个 dim 合并后的 `TagBuckets`(人优先,只在空 dim 上 apply LLM top1)。UC-04-08 后端支撑。
  - **实现细节**:
    - 文件:`lib/llm-apply.ts`(新),`export function applyLlmTop1(suggestions, currentBuckets): TagBuckets`
    - **人优先逻辑**:遍历 4 个 dim(`shape / modality / task / domain-app`),如果 `currentBuckets[dim]` 已有任何 slug → 跳过(人已选,不动);否则取 `suggestions.tags.filter(t => t.dimension === dim).sort by confidence desc[0]?.slug` 加入
    - **dropped 处理**:被 `tag-dependencies` 隐藏的 dim(`hiddenDims`)直接跳过,不 apply(避免 dim 隐后还硬塞)
    - **空 buckets / 全已选**:正常返回(不报错),`patchRepo` 端按需判断是否写
    - 返回值是**新 TagBuckets**,`patchRepo` 调用方决定写不写
    - 纯函数 + 无副作用 → 易于单测:4 个 dim 各场景(空 / 已选 / LLM 建议在 hidden dim / 多 LLM 建议)
    - 与 `IF-11-01` 协同:TagEditor 上 apply 完的 tag 立即按 dim 依赖规则显示/灰显

### IF-05: 错误处理

- [x] **IF-05-01** [P2]
  - **特性描述**: 路由级 + 根级双层 error boundary，防止未捕获错误导致白屏；错误同时落到 stderr JSON 便于排查。
  - **实现细节**:
    - `app/error.tsx` 路由级 error boundary
    - `app/global-error.tsx` 根 error boundary（捕获 layout 错误）
    - 错误同时落到 stderr JSON 便于排查

- [x] **IF-05-02** [P1]
  - **特性描述**: 把 SDK 原始错误统一映射为 `LlmUserError`，UI 显示友好中文消息而非英文 stack trace。
  - **实现细节**:
    - `lib/friendly-error.ts` 集中映射
    - Server Action throw → UI 友好映射
    - 覆盖鉴权 / 404 / 网络错误 / context 过长 / 解析失败

- [x] **IF-05-03** [P2]
  - **特性描述**: GitHub / LLM 错误按类型分类（`GitHubNotFoundError` / `GitHubRateLimitError` / `AuthError` 等），server action 按类型返回不同用户提示。
  - **实现细节**:
    - 区分不同错误类型，server action 按类型返回不同提示
    - 单测：错误类型 → 用户文案

### IF-06: 日志与可观测性

- [x] **IF-06-01** [P2]
  - **特性描述**: 用 pino 统一结构化 JSON 日志输出，自动注入 trace_id / span_id，便于 ELK / Datadog 等聚合工具消费。
  - **实现细节**:
    - `lib/logger.ts` 统一 pino logger
    - JSON 输出 + 注入 `trace_id` / `span_id` + `sanitizeForLog` 自动过敏感字段
    - `CURIO_LOG_LEVEL` 控级别（默认 `info`）
    - 路由走 `process.stderr.write` 让现有 `stderr.write` 单测可继续拦截

- [x] **IF-06-02** [P2]
  - **特性描述**: 最小 W3C trace-context tracer，让日志和后续 OTLP exporter 共享同一根 trace。
  - **实现细节**:
    - `lib/tracer.ts` 最小 W3C trace-context tracer
    - `startActiveSpan` + `traceparent` header
    - 日志和后续 OTLP exporter 都能挂上同一根 trace

- [x] **IF-06-03** [P3]
  - **特性描述**: 应用本身不发 OTLP，由 OTel Collector / Datadog Agent 通过 stdout 日志里的 trace 字段 join trace，避免直接耦合 OTLP SDK。
  - **实现细节**:
    - 应用**不发** OTLP；OTel Collector / Datadog Agent 通过 stdout 日志里的 `trace_id` / `span_id` 把日志和 traces join 起来
    - `app/error.tsx` + `app/global-error.tsx` 浏览器侧 `console.error` + 服务侧 pino 双写（保留 `digest` 作为 trace id）

- [x] **IF-06-04** [P2]
  - **特性描述**: 每次 LLM 调用写一条结构化日志（含 model / status / durationMs / cache_hit），并替换各模块裸 `console.warn` 走 pino，统一日志输出。
  - **实现细节**:
    - `lib/llm.ts:logLlmCall` + `lib/llm-provider.ts:logFallbackTriggered` 走 pino
    - 保持 JSON line 字段 `ts` / `model` / `status` 等不变（兼容现有单测）
    - `CURIO_LLM_LOG=silent` 关掉 per-call JSON 日志
    - 替换 `lib/cache.ts` / `lib/repo-store.ts` / `lib/tag-store.ts` / `lib/scraper.ts` / `lib/taxonomy.ts` 的裸 `console.warn` 走 pino（child logger 带 module 名）

- [—] **IF-06-05** [P3]
  - **特性描述**: 接入 Sentry 做错误聚合(服务端 runtime + 浏览器 Error Boundary),所有未捕获错误自动上报到 Sentry dashboard,不再依赖人工翻日志。
  - **实现细节**:
    - 依赖:`@sentry/nextjs ^8`(官方 SDK,自动处理 client/server/edge 三端)
    - 仅在 `SENTRY_DSN` 环境变量存在时启用(默认关闭,本地开发零侵入)
    - 服务端:`sentry.server.config.ts` 初始化,`tracer.ts`(IF-06-02) 自动注入 trace context
    - 客户端:`sentry.client.config.ts` 初始化,`app/error.tsx` + `app/global-error.tsx`(IF-05-01)捕获后 `Sentry.captureException`
    - 敏感字段脱敏:`Sentry.init({ beforeSend(event) { sanitize(event); return event } })`;`sanitize` 复用 `lib/log-sanitizer.ts:sanitize(s)` 抹 `sk-…` / `ghp_*` / Authorization 等
    - 采样率:`tracesSampleRate=0.1` 默认,生产环境可调
    - 触发:`app/error.tsx` 已捕获的错误双写(pino + Sentry);其他 server action `throw new Error()` 由 SDK 自动 catch
    - 单测:`beforeSend` 脱敏 + `SENTRY_DSN` 缺失时不初始化

### IF-07: 安全与脱敏

- [x] **IF-07-01** [P2]
  - **特性描述**: 自动抹掉日志中的 GitHub PAT / OpenAI & Anthropic `sk-…` / Authorization / Bearer / api_key 等敏感字段，防止凭证意外落盘。
  - **实现细节**:
    - `lib/log-sanitizer.ts:sanitize(s)`
    - 抹掉 GitHub PAT 前缀（`ghp_/gho_/ghs_/ghu_/ghr_/github_pat_`）、OpenAI/Anthropic `sk-…` 前缀、`Authorization: …` & `Bearer …`、`api_key=…` / `token=…` / `"apiKey":"…"` 等键值对
    - 嵌套 record 递归 + 不破坏正常文本
    - `lib/llm.ts:logLlmCall` 走 `sanitize`（error message + 整个 record 递归抹）
    - 单测：覆盖所有 pattern + 嵌套 + 不破坏正常文本

- [x] **IF-07-02** [P2]
  - **特性描述**: `/admin` 登录失败次数过多时按 IP 冷却，防止字典攻击单密码 admin。
  - **实现细节**:
    - `lib/admin-token.ts:checkBruteForce`
    - 同 IP 5 分钟内 5 次失败 → 15 分钟冷却
    - 失败 / 成功 attempt 走 pino

- [x] **IF-07-03** [P1]
  - **特性描述**: 用 HMAC 签名 admin cookie（httpOnly + Secure + SameSite=Lax + 24h 过期），避免 client-side bypass 与伪造；Edge + Node 共享同一鉴权逻辑避免 `node:crypto` 进 Edge bundle。
  - **实现细节**:
    - `lib/admin-auth.ts:decideAdminAuth`（Edge + Node 双实现，共享同一逻辑避免 `node:crypto` 进 Edge bundle）
    - `lib/admin-shared.ts:COOKIE_MAX_AGE_MS = 24 * 60 * 60 * 1000`
    - `middleware.ts` matcher `['/admin/:path*', '/api/admin/:path*']`
    - 失败 / 过期清 cookie + 跳 `/admin/login`

- [x] **IF-07-04** [P1]
  - **特性描述**: 每个写操作 server action 在入口校验 uiVisibility 矩阵，越权抛 `PermissionDeniedError`；即使 client 直接 fetch 也无法 bypass UI 控制。
  - **实现细节**:
    - `server/actions/__tests__/permissions.test.ts`
    - 越权时抛 `PermissionDeniedError`（业务码 `PERMISSION_DENIED`）
    - 即使 client 直接 fetch 也无法 bypass
    - `addRepoAction` → `canAddRepo` / `deleteRepoAction` → `canDeleteRepo` / `updateRepoTagsAction` → `canEditRepoTags` / `updateRepoNotesAction` → `canEditRepoNotes` / `addTagAction` → `canAddTag` / `deleteTagAction` → `canDeleteTag`

- [—] **IF-07-05** [P3]
  - **特性描述**: 通用令牌桶 Rate limit 中间件,保护 `/admin*` 与 `/api/*` 写端点不被高频请求刷爆(区别于 IF-07-02 仅 admin 登录限速)。
  - **实现细节**:
    - `lib/rate-limit.ts` 手写令牌桶(LRU Map,key = IP + endpoint,value = { tokens, lastRefill });无第三方依赖
    - 内存版即可(单进程 Next.js);不引入 Redis —— v1 单用户单进程,分布式限速是过度设计
    - `middleware.ts` 拦截:`/admin/:path*` + `/api/admin/:path*` + `/api/repos/:path*` 写端点
    - 默认配置:`/admin/login` 5 req / 5min / IP(沿用 IF-07-02);`/api/admin/*` 30 req / min / IP;`/api/repos` POST 10 req / min / IP
    - 超限返回 `429 Too Many Requests` + `Retry-After` header + 友好中文消息(复用 `lib/friendly-error.ts`)
    - 命中 / 拒绝走 pino 结构化日志(field: `rl.endpoint` / `rl.ip` / `rl.action` / `rl.remaining`)
    - 单测:令牌消耗 / 桶补充 / LRU 淘汰冷 key / IP 隔离
    - WHY 内存版:DA-12「单用户本地」;Redis 引入运维负担且 v1 无多实例部署

### IF-08: 工程化与质量门禁

- [x] **IF-08-01** [P1]
  - **特性描述**: 统一 ESLint + Prettier + EditorConfig 配置，编辑器即时提示 + 自动格式化代码风格。
  - **实现细节**:
    - `.eslintrc.json` 启用 `next/core-web-vitals` + `next/typescript`
    - `.prettierrc` 跟 ESLint 集成（无冲突）
    - `.editorconfig` 统一缩进 / 换行（2 空格 / LF / UTF-8）
    - `next.config.mjs` 故意禁掉 build 时 lint（独立 CI 步骤；M1 旧债未清前 re-enable 会炸 PR）

- [x] **IF-08-02** [P1]
  - **特性描述**: CI 在 PR 合并前自动跑 typecheck + test + lint + dependency audit，作为质量门禁。
  - **实现细节**:
    - `.github/workflows/test.yml`
    - 跑 `pnpm typecheck` + `pnpm test` + `pnpm lint`
    - `pnpm audit --prod --audit-level=moderate`（fail on advisory；`--prod` 跳过 devDependencies）
    - Node 20，pnpm 9.x；缓存 `~/.local/share/pnpm/store`

- [x] **IF-08-03** [P2]
  - **特性描述**: Dependabot 自动周更 patch / minor 依赖，major 升级留单独 PR。
  - **实现细节**:
    - `.github/dependabot.yml`
    - 周一（Asia/Shanghai 09:00）开 PR；major 升级留单独 PR
    - 自动 group 的 patch / minor 升级 review 锁文件 diff 即可合

- [x] **IF-08-04** [P2]
  - **特性描述**: 用 pnpm 9.x 锁文件管理依赖，CI 用 `--frozen-lockfile` 确保 lockfile 与本地一致。
  - **实现细节**:
    - `package.json` `packageManager: "pnpm@9.15.0"`
    - CI `pnpm install --frozen-lockfile`

- [—] **IF-08-05** [P3]
  - **特性描述**: 提供官方 Dockerfile + docker-compose.yml,实现一条命令启动 gh-curio,降低部署门槛(免去 Node ≥ 20 / pnpm 9.x / 端口 / $USER_ROOT 挂载等手动配置)。
  - **实现细节**:
    - 多阶段构建:`deps` 阶段(pnpm install --frozen-lockfile)→ `builder` 阶段(pnpm build)→ `runner` 阶段(只复制 `.next/standalone` + `public/` + `static/`),最终镜像 < 200MB
    - 基础镜像:`node:20-bookworm-slim`(兼容 Next.js 15 + sharp)
    - 端口:3636(对齐 `pnpm dev` 默认);`EXPOSE 3636`
    - 数据持久化:`$USER_ROOT` 走 `docker-compose.yml` volume 挂载(`./gh-curio-data:/home/node/.gh-curio`),容器外备份 = tar 目录
    - 环境变量:`CURIO_ADMIN_TOKEN` / `CURIO_USER_DIR` / `ANTHROPIC_API_KEY` 走 docker-compose `environment` 注入,不入镜像层
    - 健康检查:`HEALTHCHECK CMD wget -qO- http://localhost:3636/api/health || exit 1`
    - README 加"Docker 部署"小节;CI 加 `docker build` smoke test(确保 Dockerfile 不腐)
    - 不引入 docker-compose.prod(让用户自己接 nginx/caddy);`compose.yml` 只覆盖本地 + 单机自托管场景

### IF-09: 测试

- [x] **IF-09-01** [P1]
  - **特性描述**: 每个 lib 模块对应一个 `.test.ts`，覆盖核心逻辑；测试用 tmpdir 隔离，不污染真实 `~/.gh-curio`。
  - **实现细节**:
    - `vitest.config.ts` 默认 node 环境；按文件 `// @vitest-environment jsdom` 标注
    - `pool: 'forks'` 隔离 module state
    - 不碰真实 `~/.gh-curio` —— 用 `setRoot(tmpdir)` 切到 tmp；`fs.mkdtemp` + `afterEach` 清理
    - 涉及 LLM 的测试用 `vi.mock('./llm-provider')` 替掉真实 HTTP
    - 涉及时间的用 `vi.useFakeTimers()` + `useRealTimers()` 收尾
    - 单个文件：`pnpm test lib/__tests__/<name>.test.ts`

- [x] **IF-09-02** [P2]
  - **特性描述**: 用 Playwright 覆盖核心 add → edit → delete → restore 流程的真浏览器 E2E 测试。
  - **实现细节**:
    - `playwright.config.ts`：port 3636 / timeout 90s / workers 1（单 user root 不能并行）
    - `globalSetup` 装 scraper stub + tmp `CURIO_USER_DIR`
    - `webServer.command: 'pnpm dev'` + `url: http://localhost:3636`
    - 测试覆盖：添加 → 编辑 → 删除 → 恢复路径
    - 跑：`pnpm exec playwright test`

- [x] **IF-09-03** [P2]
  - **特性描述**: 用 @testing-library/react 覆盖关键 client component（note-editor / tag-editor / re-suggest-button），断言 DOM + 行为。
  - **实现细节**:
    - `components/__tests__/*.test.tsx`
    - `@testing-library/react` + jsdom environment
    - tag-editor 加 `data-llm-suggested` / `data-llm-rationale` 断言
    - re-suggest-button（新增）：点 → 调 server action → 等待 → 看到 suggested tag 列表

- [x] **IF-09-04** [P1]
  - **特性描述**: 每个 server action 配 uiVisibility=true/false 两种 case 测试，覆盖权限拒绝路径。
  - **实现细节**:
    - `server/actions/__tests__/*.test.ts`
    - 每个 server action 配 uiVisibility=true/false 两种 case
    - 越权时抛 `PermissionDeniedError` 且不调用底层 store

- [—] **IF-09-05** [P3]
  - **特性描述**: 用 Playwright screenshot diff 做视觉回归测试,关键页面(列表卡片 / 列表表格 / 详情页 / admin / settings / compare)UI 改动时自动发现像素级回归。
  - **实现细节**:
    - `playwright.config.ts` 启用 `expect.toHaveScreenshot()` 自动截图 + 像素 diff
    - baseline 提交到 `tests/__screenshots__/<platform>/<page>.png`(按 macOS / Linux / Windows 平台分开)
    - 覆盖范围:`/` (列表卡片 + 表格双视图) / `/repos/<slug>` (详情页) / `/admin` / `/settings` / `/compare` / `/trash` / `/tags/<dim>/<slug>`
    - 阈值:`maxDiffPixelsRatio: 0.01`(允许 1% 像素差,容忍字体渲染抖动)
    - CI:`pnpm test:visual` 单独 job(慢,~5min),仅 PR 触发,不阻塞常规 typecheck/test/lint
    - 本地:`pnpm test:visual --update-snapshots` 更新 baseline(故意改 UI 后用)
    - 字体锁定:CSS `font-family` + 浏览器 `--font-stack` 走 Noto Sans CJK + system-ui,避免 CI/本地字体不一致导致假阳性
    - 不引入 Percy / Chromatic 等 SaaS(都是收费 + 上传截图;Playwright 自带够用)

- [—] **IF-09-06** [P3]
  - **特性描述**: 用 Playwright + lighthouse-ci 自动跑性能基准测试,跟踪 PRD §成功指标(列表页 < 500ms / AddRepo < 30s 等),回归时自动告警。
  - **实现细节**:
    - `tests/perf/` 目录,Playwright 测脚本:`page.goto('/')` → `page.evaluate(() => performance.timing.loadEventEnd - performance.timing.navigationStart)`
    - 关键指标:`/ ` 首屏 LCP / `FMP` / `TTI`;`/repos/<slug>` RSC streaming 完成时间;`addRepoAction` 端到端耗时(从 click 到详情页可交互)
    - `lighthouse-ci` 配置(`lighthouserc.json`):`/`, `/repos/<slug>`, `/admin/login`, `/compare` 四页;assertion `largest-contentful-paint: < 500` / `cumulative-layout-shift: < 0.1`
    - baseline:`tests/perf/baseline.json`(上一次 main 分支的数据);PR 跑完对比,超出 ±15% 阈值时 fail
    - CI:独立 job `perf`(晚上跑 daily,白天不阻塞);本地 `pnpm test:perf` 看当前数据
    - 不引入 k6 / autocannon 等外部压测工具 —— v1 单用户场景下 browser-level metric 已足够

### IF-10: UI 组件库

- [x] **IF-10-01** [P1]
  - **特性描述**: 列表表格视图用 TanStack Table 渲染，支持排序 / 虚拟滚动 / 列钉选。
  - **实现细节**:
    - `@tanstack/react-table ^8.20`
    - `components/repo-list-table.tsx` 表格视图
    - 虚拟滚动集成（IF-04-04）

- [x] **IF-10-02** [P2]
  - **特性描述**: 客户端用 MiniSearch 索引 title / description / body，支持模糊全文搜索（v1 < 5k repos 够用，免服务端索引）。
  - **实现细节**:
    - `minisearch ^7.2`
    - 索引：`title` + `description` + `body`
    - 客户端搜索（非服务端索引）

- [x] **IF-10-03** [P3]
  - **特性描述**: 统一用 lucide-react 替代 react-icons，tree-shakable 减小包体积。
  - **实现细节**:
    - `lucide-react ^0.469`
    - tree-shakable；包体积小

- [—] **IF-10-04** [P3]
  - **特性描述**: 用 Tiptap(或 Lexical)替换 react-markdown 作为笔记编辑器,提供富文本(WYSIWYG)体验,同时保持存储仍是 Markdown 文本。
  - **实现细节**:
    - 候选:`@tiptap/react ^2`(生态最完整,ProseMirror 内核)/ Lexical(meta 出品,bundle 更小)。倾向 Tiptap(扩展多、社区活跃)
    - `components/note-editor-rich.tsx`(client component,`'use client'`);Markdown ↔ ProseMirror JSON 双向序列化
    - 关键:存储仍是 `repos/<slug>/notes.md` body(Markdown 字符串),不是 HTML 或 JSON —— git diff 友好不变
    - Markdown→JSON:`marked` 或 `tiptap-markdown`(Tiptap 官方插件)
    - JSON→Markdown:同上反向
    - 现有 react-markdown 编辑器与 Tiptap 编辑器并存(fallback 模式由 `editor: 'plain' | 'rich'` config 切换),不一次性替换(降低风险)
    - 单测:round-trip(Markdown → 编辑 → Markdown 内容不变)+ 特殊字符(code block / table / emoji 不损坏)
    - 路线:① v0.4 rich 编辑器 opt-in;② 收集 1-2 个月反馈;③ v0.5 默认切到 rich,react-markdown 编辑器只读兜底

- [x] **IF-10-05** [P2]
  - **特性描述**: 笔记预览的脑图视图组件，基于 markmap 将 markdown 标题层级自动展开为可缩放节点树。
  - **实现细节**:
    - `markmap-view ^0.16` + `markmap-lib ^0.16`（add.md §3.2 技术栈矩阵已登记）
    - `components/note-mindmap.tsx`（client component，`'use client'`）
    - 输入 = `string`（markdown body），用 `Transformer` 转 `INode` 树后 `Markmap.create` 挂载
    - 节点树生成完全在客户端，不消耗 server action；笔记 body ≥ 5KB 时 debounce 200ms 防频繁重渲染
    - 单测：`components/__tests__/note-mindmap.test.tsx` —— 输入空 markdown / 仅标题 / 含代码块 / 含表格 / 大文档（10k 字符）的渲染快照
    - 与 IF-10-01（TanStack Table）一致走 jsdom 测试环境（`// @vitest-environment jsdom`）

- [x] **IF-10-06** [P2]
  - **特性描述**: 客户端 `LocaleProvider`（React Context） + `useLocale()` hook，订阅当前 locale，所有调用 `t('key')` 的组件通过 hook 触发 re-render。
  - **实现细节**:
    - `components/locale-provider.tsx`（client component，挂载在 root layout 下方）
    - `useLocale()` 返回 `{ locale: 'zh' | 'en', t: (key: string) => string, setLocale: (l) => void }`
    - `t(key)` 内部查 `messages[locale][key]`，缺失 key 走 console.warn + fallback 到 zh（避免静默渲染英文）
    - server 端读 locale 走独立 `lib/locale.ts:readLocale()`（RSC 不通过 Context）
    - 不引入 `next-intl` / `react-intl` —— 4 维度文本量小，自写 ~150 行比拉依赖轻

- [x] **IF-10-07** [P2]
  - **特性描述**: locale 持久化到 `$USER_ROOT/config.json`，server 首屏直接读到目标 locale 渲染（无 hydrate 闪烁）。
  - **实现细节**:
    - 扩展 `data/config.json` schema：加 `locale?: 'zh' | 'en'` 字段（optional，默认 undefined → 兜底 zh）
    - 新增 `lib/locale.ts`：server-only 的 `readLocale()` 读 `config.json.locale`，fallback `'zh'`
    - 新增 `setLocaleAction({ locale })` server action：Zod 校验 → 写 config.json（复用 `atomicWrite` + `withFileLock`，与 `uiVisibility` 同一文件）
    - **不读** 浏览器 `Accept-Language`：默认 zh 与 v1 现状对齐（add.md §DA-14 决策）
    - `lib/locale.ts` 列入 `server-only` import（参考 `lib/ui-visibility.ts:isAdminRequest` 模式）

### IF-11: Tag 维度依赖

> 支撑 UC-10-01 / UC-10-02 / UC-10-03 的底层能力:依赖规则 yaml schema + 加载器 + LLM 注入。

- [x] **IF-11-01** [P0]
  - **特性描述**: TagEditor / 列表筛选按依赖规则动态显示/隐藏维度编辑区（灰显占位 + tooltip），列表列同步。
  - **实现细节**:
    - 新增 `lib/tag-dependencies.ts`：`loadDependencies()`（读 `taxonomy.yml` 的 `dependencies` 段，Zod 校验失败回退空规则）+ `getVisibleDims(shape)` / `getRequiredDims(shape)` / `getIllegalCombinations()`
    - 新增 `components/hooks/use-tag-dependencies.ts`：`useTagDependencies(currentShape)` hook（client-side，纯函数包 useMemo）
    - `components/tag-editor.tsx`：根据 `useTagDependencies` 返回的 `hiddenDims` 列表，渲染灰显占位 + `@radix-ui/react-tooltip`（已在 IF-04-09 / IF-10-04 链路使用，无新依赖）
    - `components/repo-list-table.tsx`（依赖 UC-01-02 + IF-10-01 TanStack Table）：`hiddenDims` 里的列通过 `columnVisibility` state 隐藏
    - `components/repo-filter.tsx` 筛选侧栏：同样的 `hiddenDims` 应用到筛选项
    - 占位 UI 不允许新增 tag，但允许展开看历史（向后兼容已有违例 tag）
    - 单测：`loadDependencies` yaml 解析失败回退 + `getVisibleDims` 各 shape 场景 + UI 灰显占位渲染（可选 jsdom）

- [x] **IF-11-02** [P0]
  - **特性描述**: LLM `suggestTags` 提示词注入依赖规则（必填 + 禁填清单），Zod 二次校验（DA-7）兜底拒绝违例 tag。
  - **实现细节**:
    - 依赖 IF-03-* `lib/llm.ts:buildSuggestInput`：构造 prompt 时调用 `lib/tag-dependencies.ts:getRequiredDims(currentShape)` + `getHiddenDims(currentShape)`，把"必填维度"和"禁填维度"两个清单注入 system prompt 末尾
    - 注入格式：`Constraints: dim=modality is HIDDEN when shape ∈ {lib, framework}; dim=task is REQUIRED when shape ∈ {model, dataset, prompt}`
    - JSON Schema enum（DA-7）不变 —— 依赖规则是 prompt 层软约束；真正拒绝写入仍走 Zod 校验
    - mock LLM 返回违例 tag 时：`lib/frontmatter.ts` 的 Zod 校验拒绝（已在 DA-7 双层防御内），记 warn 日志（`lib/logger.ts`）
    - 单测：`buildSuggestInput` 输出包含依赖规则文本；mock 违例 tag → Zod 拒绝 + warn 日志出现

### IF-12: 批量添加解析与异步

> 支撑 UC-12-01 / UC-12-02 的底层能力:多 URL 文本解析器 + LLM 打标 fire-and-forget + server action 批添加。

- [x] **IF-12-01** [P0]
  - **特性描述**: 多 URL 文本解析器(纯函数),前后端复用,支持多种分隔符混用。
  - **实现细节**:
    - 新增 `lib/repo-input-parser.ts`,导出 `parseRepoUrls(text: string): ParseResult`
      - `ParseResult` 类型:`{ repos: Array<{owner, name, raw}>, errors: Array<{raw, reason}>, duplicates: string[] }`
      - 分隔符:`/` 用于 `owner/name` 拆分(单点);`,\` `;` `\` 空格 `\n` `\t` 用于多 URL 拆分
      - 输入归一:trim / 去 BOM / 反引号包裹整体 / 多换行连分隔符都视作单分隔符
      - 解析顺序:先按多 URL 分隔符 split,再按 `owner/name` 拆分,最后按完整 GitHub URL 解析(支持 `https://github.com/owner/name[.git][/tree/branch...]`)
      - 跳过空 / 跳过明显非法(纯数字 / 长度 < 3 / 不是 `a-zA-Z0-9_-` 字符)
      - **dedupe**:`repos[]` 里 `owner/name` 重复保留第一次出现,`duplicates[]` 暴露
      - 纯函数 + 无副作用,单测覆盖:各类分隔符组合 / 完整 URL 解析 / 非法行跳过 / dedupe / 边界(空 / 纯空白 / 单行)
      - 复用现有 `lib/github.ts:parseOwnerRepoUrl(rawUrl)` 处理完整 URL(单一职责),`parseRepoUrls` 内部调用它

- [x] **IF-12-02** [P0]
  - **特性描述**: LLM 打标后台 fire-and-forget,server action 立即返回,LLM 结果走 fs-watcher / SSE 自动推到详情页(不阻塞调用方)。
  - **实现细节**:
    - 改造 `lib/llm.ts:suggestTags`(加 `{ detach?: true }` 参数):默认同步(单 repo 路径,保持 DA-7 错误反馈);`detach: true` 时 `void Promise.resolve().then(() => doSuggest())`,不返回结果,异常被吞进 `lib/llm-status.ts` 的 `lastError`(不是 silent —— 用户在详情页看得到)
    - 改造 `server/actions/repos.ts:addRepoAction({ llmDetach?: boolean })`:若 `llmDetach: true`,写完 `info.json + notes.md(initial llmSuggestedTags=[])` 后立即 `revalidatePath('/repos/<slug>')` 返回,LLM 在 `void Promise.resolve().then(...)` 中跑
    - 新增 `lib/repo-store.ts:patchLlmSuggestedTags(slug, llmResult)`:细粒度 patchRepo(只改 `llmSuggestedTags` / `llmNeedsReview`),走 `withFileLock`,完成后 fs-watcher 会触发(无需新通道,DA-11 复用)
    - `lib/llm-background.ts`(新):极简 `enqueueBackgroundSuggest(slug, ownerName)` 调度函数(目前等同于 `void Promise.resolve().then(...)`,预留接口便于未来换成 worker)
    - `app/api/events` SSE 流无需改造(fs-watcher 已监听 `notes.md`)
    - 单测:`suggestTags({ detach: true })` 同步返回;`patchLlmSuggestedTags` 走 withFileLock 原子写;mock 抛出时 `lastError` 被记录

- [x] **IF-12-03** [P0]
  - **特性描述**: server action `addRepoBatchAction` 顺序串行批添加(单条失败不中断整批),复用 IF-12-01 解析器 + IF-12-02 后台 LLM。
  - **实现细节**:
    - 新增 `server/actions/repos.ts:addRepoBatchAction(text: string)`,流程:
      1. `parseRepoUrls(text)` — 复用 IF-12-01,得到 `{repos, errors, duplicates}`
      2. `for (const {owner, name} of repos)` 串行调用 `addRepoAction({ llmDetach: true })`(改造自 IF-12-02)
      3. 捕获单条 `result.ok | result.error`,累加到 response 的 `{added: [], failed: [{owner, name, error}], skipped: errors + duplicates}`
      4. 全部完成后 `revalidatePath('/repos/new')`,返回汇总对象
    - 串行而非并发的取舍:① GitHub API 限流(单 token 60req/h 限制)② `withFileLock` 争用避免③ 可观察的进度反馈(前端可流式显示进度)
    - admin auth 复用 IF-09-01(`addRepoAction` 自己的 middleware)
    - `lib/friendly-error.ts` 复用现有中文错误映射
    - 单测:mock `parseRepoUrls` 返回 N 条合法 + M 条非法;mock `addRepoAction` 部分成功部分失败;验证 `failed[]` 不重试中断 / 串行顺序 / 最终 revalidate 触发

### IF-13: 标签显示

- [x] **IF-13-01** [P2]
  - **特性描述**: `getParentPath()` 纯函数 helper —— 给定子分类 tag slug,从 taxonomy 中查到 1 级 parent slug,返回 `parent/child` 拼接字符串(parent 不存在时返回原 slug)。UC-13-01 后端支撑。
  - **实现细节**:
    - 文件:`lib/tag-types.ts`(新函数,纯 client-safe,无 Node imports)
    - 签名:`getParentPath(slug: string, tags: readonly Tag[]): string`
    - 逻辑:在 `tags[]` 中查找 `slug === parent` 的 tag → 找到则返回 `${parent}/${slug}`;找不到 / `parent === null` → 返回原 `slug`
    - 一次 O(n) 扫描;taxonomy < 100 tags 单次 O(n) 无需缓存(后续 10k+ 再说)
    - 不在 schema 上加新字段 —— 复用现有 `Tag.parent` 字段(M11-T3 path-style)
    - 单测:有 parent / parent=null / 找不到 slug / slug 形如 `a/b/c`(3 级)回退到 `a/b/c` 不递归
  - **配套调用点**:
    - `components/tag-chip.tsx`: 显示文本用 `getParentPath(slug, taxonomy).join('/')` 替换直接 `slug` (一处改动,3 处场景自动生效)
    - 详情页 / 列表 / TagEditor 都共享 `<TagChip>` — 一处改动三处见效

### IF-15: Taxonomy 4-dim 重构后端支撑 (2026-07-16 flesh)

> 支撑 UC-15-01~04 跨文件落地:dimension enum 重命名 + taxonomy 数据结构升级 + UI/CSS 同步 + 测试 fixtures 同步。

- [x] **IF-15-01** [P1]
  - **特性描述**: 跨 `lib/` / `server/actions/` / `components/` / `scripts/` / `app/` 联动 dimension rename(`domain-app` → `domain`)+ taxonomy 四维结构调整 + path-style slug 单源父子关系 + 测试 fixtures 全栈同步。
  - **实现细节**:
    - `data/taxonomy.yml`: 完整重写四维结构(per UC-15-01~04 决定)
    - `lib/tag-types.ts`: `Dimension = 'shape' | 'modality' | 'task' | 'domain'`;`ALL_DIMS` 同步
    - `lib/frontmatter.ts`: `TagBucketsSchema` key `domain-app` → `domain`;`TagFrontmatterSchema` dimension enum 同步;`llmSuggestedTags` dimension enum 同步
    - `lib/taxonomy-schema.ts`: `DimensionSchema.id` / `DIMENSION_IDS` / `TagSchema.dimension` / `DependencyWhenSchema.dim` 同步
    - `lib/notes-schema.ts`: `TagBucketsSchema` + `dimension` enum 同步
    - `lib/tag-dependencies-core.ts`: `DIMENSION_IDS` + `bucketsToSelected()` 同步
    - `lib/theme-presets.ts`: `PresetPalette.domainApp` → `domain`,所有 5 个 palette literal 同步
    - `app/globals.css`: `--tag-domain-app` / `--tag-domain-app-fg` → `--tag-domain` / `--tag-domain-fg`(light + dark 两块)
    - `app/layout.tsx`: `paletteCss` 内 `--tag-domain-app` → `--tag-domain`
    - `tailwind.config.ts`: `'domain-app':` → `'domain':`
    - `lib/config.ts`: `KNOWN_COLUMNS` 同步
    - `data/config.json`: `columnsVisible` 同步
    - `components/tag-editor.tsx` / `tag-filter-bar.tsx` / `taxonomy-manager.tsx` / `saved-views-bar.tsx` / `theme-preset-picker.tsx` / `app/repos/new/add-repo-form.tsx` / `app/tags/page.tsx`: 字面值替换
    - `server/actions/tags.ts` / `views.ts` / `repos.ts` + `scripts/batch-retag.ts`: enum + TagBuckets 同步
    - `lib/prompts/user.ts` / `lib/prompts/system.v1.md`: dimension 字符串列表
    - 所有 `__tests__/*` fixture: `'domain-app'` → `'domain'`(`tag-editor.test.tsx` / `taxonomy-manager.test.tsx` / `batch-retag.test.ts` / `tag-detail-body.test.tsx` / `permissions.test.ts` / `repos.test.ts` / `tag-dependencies.test.ts`)
    - 验收:`grep -rn "'domain-app'\|domain-app:" lib/ components/ server/ scripts/ app/ tailwind.config.ts data/ --include="*.ts" --include="*.tsx" --include="*.css" --include="*.json"` 输出为空(变量名 `domainApp` 替换为 `domain` 同验证)
    - 迁移策略:**断骨重生** — 不写迁移脚本,旧 `domain-app` 数据被 Zod 默认值覆盖为 `[]`,用户手动重打
    - **path-style slug 单源父子关系**(详见 add.md DA-21):
      - YAML 写法:`parent: <slug>` + `slug: <leaf>` → `slug: <parent-slug>/<leaf>`(eg `parent: ocr, slug: scene-text` → `slug: ocr/scene-text`;`parent: generation, slug: code-generation` → `slug: generation/code` 缩短命名重复)
      - `lib/taxonomy-schema.ts:TagSchema`: `parent` 字段改 `optional`(nullable 仍兼容旧 yaml,但 schema 不再读它),新增 `.transform()` 或 load-time helper 从 slug 第一段 derive parent
      - `lib/taxonomy.ts` 加载器:加载时若 `parent` 字段存在,验证 = `slug.split('/')[0]`(以 slug 为准,parent 字段冗余但兼容旧格式);输出 `parent` 字段统一从 slug 推导
      - `lib/taxonomy.ts:findChildren` / `findBySlug` 等:基于 slug 前缀(`startsWith(parent + '/')`)替代 `tag.parent === slug` 的 O(n×n) 扫表
      - `lib/taxonomy.ts:getParentPath`:简化为 `slug.split('/').slice(0, -1).join('/')`(O(1),不再扫表)
      - `lib/tag-store.ts:166/192/260/266/293/299/301/329/578`:rename 父 tag 时,**所有子 tag 的 slug 同步更新**(基于 `startsWith(oldSlug + '/')` 扫一遍)— 现有 rename 检测机制已支持,但 parent 字段同步逻辑改为 slug 前缀扫描
      - 存储 layout:`tags/<dim>/<full-path>.md`(路径含 `/`,文件系统支持多级目录,loader 读时按 slug 路径定位)
      - `components/taxonomy-manager.tsx`:添加/编辑表单的 `parent` 字段 UI **保留**(向后兼容 UX),但后端写入只认 slug 推导;父级改名 UI 提示"子级 slug 也会自动更新"
      - **IF-04-10 用户 taxonomy 覆盖完全兼容**:`$USER_ROOT/taxonomy.yml` 写 parent 字段仍可工作,但推荐 path-style slug(以 slug 为单源)
    - 验收扩展:`grep -rn "\.parent\s*===\|tag\.parent\b\|t\.parent\b" lib/ components/ server/ scripts/ app/ --include="*.ts" --include="*.tsx"` 应只剩 `lib/taxonomy-schema.ts:TagSchema`(schema 字段定义)+ 加载器 derive 逻辑 + IF-04-10 兼容回退;业务逻辑代码不再直接读 `parent` 字段
    - **taxonomy schema polish — 3 步落地** (2026-07-17 flesh,基于用户 5 个 cleanup 提案 + plan 研究):
      - **步 1 — 删 `dimensions[].color`**:纯 dead code,色值走 theme 系统 + CSS variable。`DimensionSchema` 去掉 `color` 字段;merge 简化;3 文件 + 1 test。零 UI 影响。
      - **步 2 — `dim.name` → `dim.name_i18n: {zh, en}`**:**只**做 name_i18n 部分(**跳过** `description` —— YAGNI,零 consumer);加 `displayDimensionName(dim, locale)` helper (mirror `displayTagName`);`app/tags/page.tsx:23-26, 84` 切换。
      - **步 3 — 删 `tags[].name` shim (soft migration)**:`tag.name` 已是 `name_i18n.zh` 的 shim;删后单源;`TagFrontmatterSchema.name` 改 optional(软迁移,老 MD 文件兼容);5 个 UI consumer 改 `displayTagName(tag, locale)`;`lib/tag-store.ts` 4 个 frontmatter writer 去掉 name 字段。
      - **Defer 2 步**:
        - **步 4 — 删 `tags[].parent`**:DA-21 (add.md:956-992) 已明确不删(cross-version compat);50+ 消费者 + 2 个 text/* 路径异常 + drag-reparent UX 改动需要多 Sprint 重构,**不是 polish**。
        - **步 5 — top-level 重构** (`shape: {name, description, tags: []}`):YAGNI;`ALL_DIMS` 硬编码 4 处,dynamic discovery 重构 ROI 低;只在加第 5 维时再做。
  - **子任务**(polish 步序追踪):
    - [x] **步 1** — 删 `dimensions[].color`(commit e1ccea8,3 文件 + 1 test)
    - [x] **步 2** — `dim.name` → `dim.name_i18n: {zh, en}` + `displayDimensionName`(commit 5cb16f4)
    - [ ] **步 3** — 删 `tags[].name` shim(软迁移,5 个 UI consumer + 4 test)
    - [ ] **步 4** — 删 `tags[].parent`(已 defer,DA-21 决定保留;非本 polish 范围)
  - **关联 UC**: UC-15-01, UC-15-02, UC-15-03, UC-15-04

### IF-16: Repo info + readme 刷新调度 (2026-07-17 flesh)

> 支撑 UC-01-04 升级(手动 + 定时刷新 + readme 截断自动修复)。
> 详见 add.md DA-22 决策记录。

- [—] **IF-16-01** [P1]
  - **特性描述**: `lib/refresh-scheduler.ts` 纯函数 + Next.js API route handler — 扫描所有 repo,按阈值过滤,批量刷新 info + readme,per-run 限流。
  - **实现细节**:
    - `lib/refresh-scheduler.ts`(纯函数,client/server 都可 import):
      - `shouldRefresh(repoMeta: RepoMeta, readmeMeta: { truncated: boolean; sizeBytes: number }, ghLatestCommitDate: string | null): boolean`
        - 规则 1: `fetchedAt` 超过 14 天 **AND** `ghLatestCommitDate > repoMeta.pushedAt`(GH 有新 commit)
        - 规则 2: **readme 截断** — `truncated === true` (即 `<!-- truncated -->` marker 结尾) **OR** `sizeBytes < 5 * 1024`(M11-T2 升级前 stale 2K readme 检测)
      - `pickRefreshTargets(repos: RepoMeta[], readmeMetas: Map<slug, ReadmeMeta>, ghClient: Octokit): Promise<RefreshTarget[]>` — 调 `/repos/{id}/commits` 比对,返回应刷的 repo 列表
      - `runBatchRefresh(targets: RefreshTarget[], perRunLimit = 10): Promise<RefreshResult[]>` — 串行执行(防 GH 配额),返回每条的 success/error
    - 新 API route `app/api/cron/refresh-stale-repos/route.ts`:
      - `GET` handler 调 `pickRefreshTargets` + `runBatchRefresh`,用环境变量 `CRON_SECRET` 做轻量认证(防止外部误触发)
      - 返回 `{ refreshed: number, failed: number, results: [{slug, ok, reason}] }` JSON
      - 用户配 cron-job.org 每日凌晨 3 点触发 `https://<host>/api/cron/refresh-stale-repos?secret=<CRON_SECRET>`
    - `lib/repo-store.ts:refreshMeta()` 扩展:
      - 现在同时调用 `writeRepoReadme(id, fullReadme)` 完整重写 readme.md (不只是 info.json)
      - 写完更新 `fetchedAt = new Date().toISOString()`
    - `components/refresh-button.tsx` UI 更新:
      - 成功后 toast: "已刷新 N 个 repo(含完整 readme)"
      - 失败: 显示具体失败的 slug list
    - 详情页 `app/repos/[slug]/page.tsx` 加:
      - "上次刷新: <相对时间>" (从 `info.json.fetchedAt` 推导)
      - 横幅: "⚠️ readme 不完整,刷新?" — `shouldRefresh` 返回 true 时显示
    - 日志: pino child logger `module: refresh-scheduler`,失败 repo 写 stderr 供用户观察
    - 不引入 cron daemon 进程 — 单用户本地应用,外部 cron trigger 是更简单的选择
    - 单测: `shouldRefresh` 各规则 / `pickRefreshTargets` 阈值过滤 / per-run limit 边界 / 截断检测 / stale readme 修复路径
  - **子任务**:
    - [ ] `lib/refresh-scheduler.ts` 纯函数(`shouldRefresh` / `pickRefreshTargets` / `runBatchRefresh`)+ 单测
    - [ ] `app/api/cron/refresh-stale-repos/route.ts` API route(GET handler + CRON_SECRET 鉴权)+ JSON 响应
    - [ ] `lib/repo-store.ts:refreshMeta()` 扩展(`writeRepoReadme` 完整重写 + `fetchedAt` 更新)
    - [ ] `components/refresh-button.tsx` UI 更新(success/failure toast + 失败 slug list)
    - [ ] 详情页 `app/repos/[slug]/page.tsx` "上次刷新" 横幅(`<!-- truncated -->` 检测 + `shouldRefresh` 触发)
    - [ ] pino child logger `module: refresh-scheduler` + 失败 stderr 输出
  - **关联 UC**: UC-01-04

### UC-14: AI 智能打标 + sidebar 抛光 (2026-07-16 flesh)

> Sprint 5 (v0.5) 后的反馈整理:re-suggest 行为升级 + sidebar chip 文本从 slug 切到 displayName。

- [x] **UC-14-01** [P2]
  - **作为** 频繁用 AI 自动打标的单用户
  - **我希望** 点「重新建议」按钮后,Claude 的输出直接写入当前 repo 的 `tags` 字段,顶部 chip bar 立刻刷新
  - **以便** 不需要再从「添加 tag」候选 list 里一个个 apply
  - **实现细节**:
    - 改 `server/actions/repos.ts:reSuggestRepoAction`: 跑完 `suggestTags()` 后,调 `applyLlmTop1(suggestions, currentTags)` 写 `patchRepo({ tags })`;同时仍写 `llmSuggestedTags`(保持 sparkle tracking 在候选 list 的可见性)
    - 复用 IF-04-12 (`lib/llm.ts:applyLlmTop1`) 纯函数
    - 行为策略:**overwrite 老 tags**(清晰激进,失败比悄悄保留好) — 同 UC-04-08 auto-apply 的 `next = applyLlmTop1(...)` 路径,不区分 dim
    - `revalidatePath('/'), '/repos', '/repos/${slug}'` 不变
    - **关联 UC**: UC-04-02 行为升级(但 §1.1 中的 UC-04-02 段不改 — 仅 §2 Backlog 加引用行指向新行为)
  - **关联 IF**: IF-04-12

- [x] **UC-14-02** [P2]
  - **作为** 浏览首页 `/` 过滤 sidebar 的个人用户
  - **我希望** ① 左侧每个 dim 段下的 chip 显示中文 displayName(例如 `库`、`生成`),不是英文 slug(`lib`、`generation`);② 已筛选的 tag chip 段固定显示在 sidebar 顶部(搜框 / 计数之下、4 dim 段之上),一眼看到「我筛了什么」;③ 4 个 dim 各有折叠 / 展开控件,**默认全部折叠**,open 状态用 localStorage 记忆(刷新后保留);④ dim 标题随语言切换(zh: 形态 / 模态 / 任务 / 应用域;en: Shape / Modality / Task / Domain)
  - **以便** sidebar 不被 4 dim 全部铺平的长度淹没;切语言后 dim 名跟着翻;打开页面就立刻看到已选项和能用的 dim
  - **实现细节**:
    - 改 `components/tag-filter-bar.tsx`:
      - chip 文本从 `t.slug` 改为 `displayName(t, locale)`(`lib/taxonomy-schema.ts:displayName` 已有,zh 默认)
      - slug 仍保留在 `aria-label` 给屏幕阅读器 / E2E selector
      - Active chips 段(原 line 282-300)从 dim 段底部 cut,挪到搜框 + 计数之下、4 dim 段之上;计数 (3 / 当前命中) 不变
      - 每个 dim 段加 `<ChevronDown>` / `<ChevronRight>` 切换按钮,open 状态读 / 写 `localStorage.curio.sidebar.dim-open`(结构: `{ shape: bool, modality: bool, task: bool, domain: bool }`);首次访问 4 dim 全折叠(false);SSR 时不读 localStorage,client 端 `useEffect` 读后 setState(避免水合不一致)
      - dim 标题 `<div>{dim}</div>` 改为 `useLocale()` + `t(\`dim.${dim}\`)`
    - 改 `lib/i18n/dictionaries.ts`: ZH / EN 各加 4 键 `dim.shape` / `dim.modality` / `dim.task` / `dim.domain`(形态 / 模态 / 任务 / 应用域;Shape / Modality / Task / Domain)
    - 同步: `components/taxonomy-manager.tsx` + `components/tag-editor.tsx` 中类似的 dim 硬编码文本(若有)一并迁到 `useLocale()` + `t()`,避免侧栏 i18n 后两处不一致
    - **本次仅扩写段文,实际实现拆 3 commit**(按项目 polish-commit 惯例: 步 1 active 挪顶部 / 步 2 dim 折叠手风琴 / 步 3 dim label i18n)
  - **子任务**:
    - [ ] Active chips 段从 dim 段底部 cut 挪到顶部(`components/tag-filter-bar.tsx` line 282-300 → 搜框下 + dim 段上)
    - [ ] 4 dim 加折叠手风琴(ChevronDown/Right 切换,localStorage `curio.sidebar.dim-open` 记忆,首次全折叠)
    - [ ] dim label i18n(`lib/i18n/dictionaries.ts` ZH/EN 加 4 键 + `tag-filter-bar.tsx` / `taxonomy-manager.tsx` / `tag-editor.tsx` 迁到 `useLocale()` + `t(\`dim.${dim}\`)`)
  - **关联 IF**: 无(纯展示改动)

- [—] **UC-14-03** [P2]
  - **作为** 浏览首页 `/` 用 sidebar 筛选 tag 的个人用户
  - **我希望** 点击 tag 的状态从 4 态降到 3 态:`off → include → exclude → off`,不再有「only」中间态
  - **以便** 不再需要记忆 4 步 cycle(尤其「only」与「include + 子级」在视觉上难区分);点击状态机清晰,鼠标负担降低
  - **实现细节**:
    - `lib/repo-filter.ts:34` `TagMode = 'include' | 'exclude'`(删除 `'only'`)
    - `lib/repo-filter.ts:97-117` `modeToPrefix` / `prefixToMode`: 删 `only` ↔ `'='` 映射
    - `lib/view-store.ts:31` + `server/actions/views.ts:30` `TAG_MODES` 常量同步去掉 `'only'`
    - `components/saved-views-bar.tsx:72-75` 解析: 未知 prefix fall-through 到 `'include'`(不再产出 `'only'`)
    - `components/tag-chip.tsx:127` mode → icon 映射删 `CircleDot` 分支
    - `components/tag-filter-bar.tsx:392-397` `advanceMode` 改 3 态;`<ModeIcon>` 移除 `only` 分支
    - **迁移策略**: 旧 saved view URL 或 stored selection 含 `mode: 'only'` 或 prefix `=…` 时,渲染时主动迁移为 `include`(等价 include,行为更宽,但不丢用户 filter 上下文 —— 同一 slug 仍被筛进来);迁移在 `serializeTagSelection` 输出阶段做(向后写安全)
    - 数据契约: `lib/repo-filter.ts` 顶部头注释从「4 状态」改为「3 状态」,其余 doc 引用同步
  - **子任务**:
    - [ ] `lib/repo-filter.ts` TagMode type 删 `'only'` + `modeToPrefix`/`prefixToMode` 删 `=` 映射
    - [ ] `lib/view-store.ts` + `server/actions/views.ts` `TAG_MODES` 常量同步去 `'only'`
    - [ ] 3 个组件迁移:`saved-views-bar.tsx` 解析 fall-through + `tag-chip.tsx` mode→icon 删 CircleDot + `tag-filter-bar.tsx:advanceMode` 改 3 态
    - [ ] 旧 saved view `=` 前缀迁移到 `+`(`serializeTagSelection` 输出阶段做)
    - [ ] 更新 doc 引用(add.md §6.1 line 413 等)+ README/CHANGELOG-history + 验证 E2E(saved view 跳转)
  - **关联 IF**: 无(直接改 lib + 组件,无新抽象)

### UC-15: Taxonomy 可扩展性 + 可理解性 + 真实有效性 (2026-07-16 flesh)

> 当前 4 维 taxonomy 在实际使用中暴露三类系统性问题:**① 可扩展性不足** —— 新形态(如 CLI)无合适 tag 可挂,被勉强归类到 `app` / `lib`;**② 可理解性不一致** —— task 维度父子粒度不齐(`generation` 详细、其余粗糙),用户和 LLM 都无法预测"细化到哪一层";**③ 真实有效性偏差** —— 部分 tag 表达的不是该维度真正该表达的概念(`tabular` / `graph` 是数据建模概念而非 LLM 模态;`domain-app` 承担"业务领域 + 应用场景"两种语义,扁平列表无法分层)。本次以三类原则为价值锚点重塑四维结构,详见 add.md DA-20。
>
> **本节不枚举具体 tag list** —— 具体 tag 是 IF-15-01 实现细节的产物,因 LLM 时代 / GitHub Topics 头部会持续演化;UC 关注**原则**,IF 关注**当前快照**。

- [x] **UC-15-01** [P1]
  - **作为** 在 gh-curio 收藏 GitHub repo 的单用户
  - **我希望** shape 维度的"软件发布/运行形态"语义可扩展 —— 新出现的形态(CLI / TUI / VS Code extension / Jupyter notebook 等)能在该维度下找到独立 tag,不被勉强归类到 `app` / `lib`
  - **以便** LLM 打标时不再"勉强匹配",每种形态都有清晰的边界和可观察证据,降低手动纠正成本
  - **实现细节**:
    - 维度语义锚:**shape = "软件发布或运行的形态"**(不是应用场景,不是业务领域);description 写清
    - 现状评估:缺 `cli` 这类高频形态;有 `infra` 这种名实不符(实际是 k8s 应用场景,不应在 shape 下)
    - 加 `cli`(独立于 `app`):description 写清"shell invocation / man page / 单二进制 vs `app` GUI/服务 vs `lib` 被 import"
    - 清理 `dependencies` 段死引用:`prompt` 规则从未实施 + `infra` 规则中的 `infra` slug 实际不存在
    - `model` / `dataset` 补 description(沿 shape 已有"可观察证据 + 区别于 X"范式)
    - dependency 规则补:`shape ∈ {app, agent, cli, tutorial}` → `require: [domain]`(这些是典型业务域内的产物)
    - 不动:`lib` / `app` / `framework` / `agent` / `tutorial` / `skill` / `mcp` 的 description(已合格)
  - **关联 IF**: IF-15-01

- [x] **UC-15-02** [P1]
  - **作为** 主要收藏 LLM / 模型 / 数据集的单用户
  - **我希望** modality 维度只表达 **LLM / Model / Dataset 真实处理的数据形态**,不混入数据建模概念或其他维度语义
  - **以便** LLM 看 Codex / CLIP / Whisper 这种 repo 时,modality 能精确描述"处理什么数据",而不是被迫在"能力域"和"数据形态"两种语义间猜测
  - **实现细节**:
    - 维度语义锚:**modality = "LLM / Model / Dataset 处理什么数据"**(不是泛泛的"能力域")
    - 现状评估:`tabular` / `graph` 是数据建模概念,不是 LLM 模态(GNN 仓库极少,不构成主要模态);`code` 应作为 `text/code` 复合而非独立模态(code 本质是文本的子集但有独立 LLM 类型)
    - `tabular` / `graph` / `code`:删除
    - `image`:加(标识纯图像数据,区别于 `video`)
    - `text/code`:加(标识 code LLM,如 Codex / Copilot / CodeLlama)
    - `text/chat`:加(标识 chat LLM,如 ChatGPT / Claude)
    - `text/code` / `text/chat` 用斜杠作为独立 enum slug(`parent: null`)—— 不是 path-style 父子,是"X 类型的 Y"复合语义;path-style slug regex 本就支持
    - 每个 modality 写 description,沿 shape 范式:`multimodal` 明确"≥ 2 种其他模态";`text/code` / `text/chat` 与 `text` 边界
    - 不动:`vision` / `text` / `audio` / `video` / `multimodal` 主体
  - **关联 IF**: IF-15-01

- [x] **UC-15-03** [P1]
  - **作为** 收藏各种 AI 能力(repo / lib / app / cli / dataset)的单用户
  - **我希望** task 维度的父子粒度可预测 —— 每个顶层 task 都有清晰的"是否下挂子级"语义,用户和 LLM 都能预测"细化到哪一层"
  - **以便** 不再有"generation 详细、detection / reasoning 粗糙"的不一致;LLM 打标不再因粒度不齐而漏选或错选;用户描述能力时不再思考"该打顶层还是子级"
  - **实现细节**:
    - 维度语义锚:**task = "AI / ML 能力类型"**,顶层 = 通用类别(与模态无关),子级 = 该类别下的具体形态或常用别名
    - 现状评估:`generation` 已细分 4 子级,但 `detection` / `classification` / `translation` / `captioning` / `summarization` 等独立顶层无子级;`understanding`(合并感知)缺顶层抽象
    - 新顶层 10 个(原则:模态无关 + 通用类别):
      - `understanding`(感知/理解,合并原 classification/detection/segmentation)
      - `ocr`(独立顶层,因为 OCR 仓库量大且语义明确)
      - `generation`(生成)
      - `transformation`(转换,合并原 translation/transcription/tts/captioning/summarization)
      - `retrieval`、`reasoning`、`embedding`、`finetuning`、`inference`、`eval`
    - 子级挂在对应顶层下,父子关系明确(description 里说明"打子级就不打父级",避免冗余)
    - dependency 规则更新:`task ∈ {understanding, ocr}` → `require: [modality]`(合并原散落的 detection/segmentation/ocr/scene-text/captioning 列表)
    - 不动:整体维度中文 name(保持"任务")
  - **关联 IF**: IF-15-01

- [x] **UC-15-04** [P1]
  - **作为** 收藏跨多个业务领域 / 应用场景 repo 的单用户
  - **我希望** "应用领域"维度的语义自洽(只表达"在哪用 / 为谁用")且支持 2 级层次(大类 + 小类)
  - **以便** 业务领域(finance / healthcare)和应用场景(devtools / cloud)在同一维度内统一表达;大类 → 小类的层次贴近 GitHub Topics 真实生态,而不是扁平列表里 10 个互不相干的 tag
  - **实现细节**:
    - 维度语义锚:**domain = "应用领域(在哪用 / 为谁用)"**,单一语义,涵盖业务 + 场景;非"业务领域"专属
    - 现状评估:`domain-app` 名实不符(`app` 后缀暗示仅 app 用,实际所有 shape 都需)+ 扁平 10 项无层次(GitHub Topics 真实生态有清晰大类/小类)
    - 维度 id 重命名:`domain-app` → `domain`(语义聚焦"应用领域")
    - 结构:大类(15 个,`parent: null`)+ 小类(每大类 2-3 个,`parent: <大类 slug>`),沿用现有 path-style slug 机制
    - 大类覆盖面:基于 Gartner / IDC / GitHub Topics 头部,优先常见领域(finance / healthcare / education / legal / retail / devtools / security / data / cloud / media / gaming / design / robotics / scientific / blockchain);冷门领域不预设,留给用户 `$USER_ROOT/taxonomy.yml` 自加(IF-04-10)
    - 每个 tag 写 description(沿 shape 范式)
    - dependency 规则:沿 UC-15-01 同步:`shape ∈ {app, agent, cli, tutorial}` → `require: [domain]`
    - 迁移策略:**断骨重生**(语义已变,自动映射会误导);不写迁移脚本,旧 `domain-app: [...]` 数据被 Zod 默认值 `[]` 覆盖,用户在 README §"升级"段被告知需手动重打
  - **关联 IF**: IF-15-01

## §3 决策依赖

> 跨 UC/IF 的关键依赖决策。Decision View 详见 `add.md` §7。
