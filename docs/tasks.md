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
> **状态**(写在每条 UC/IF 标题行 + 子任务列表):
>
> - 父 bullet **状态在前**:`- [x] **UC-XX-YY** [P?]`(markdown checkbox 风格)— **4 形态**:`[ ]` 待办 / 未开始 / `[~]` in-progress / `[!]` 阻塞(有 reason)/ `[x]` 完成
> - 子任务在父 bullet 尾部 2 空格缩进的 `**子任务**:` 子节,使用 markdown native checkbox `- [ ]` / `- [x]`
>
> **状态语义**(整仓库 `[x]/[ ]/[~]/[!]` 共用):
>
> - `[ ]` 待办 / 未开始(checkbox 未勾选,markdown 标准)
> - `[~]` in-progress(中断 / 待续)
> - `[!]` 阻塞(需附 reason 注释)
> - `[x]` 完成
> - 父 bullet **状态在前**(markdown checkbox 风格):`- [ ]/- [~]/- [!]/- [x] **UC-XX-YY** [P?]`
> - 子任务在父 bullet 尾部 2 空格缩进的 `**子任务**:` 子节,使用 markdown native checkbox `- [ ]` / `- [x]`(子任务进度反映父级进度,不需 inline `[N/M]` 计数)
>
> **UC/IF 段文结构(2026-07-17 改造:flesh 不写实现细节)**:
>
> ```
> - **[状态] UC-XX-YY** [P?]
>   - **作为** ...
>   - **我希望** ...
>   - **以便** ...
>   - **方案参考**(必选): `prd.md §X` / `add.md §Y` 章节号指针 — flesh 不复述方案内容,只指路
>   - **实现建议**(可选): 简短(1-2 句),不为 dev agent 限定实现路径
>   - **DOD / 完成标准**(可选): "用户能看到 X / 系统能做 Y / 测试覆盖 Z" 等可验收标准
>   - **优化升级**:
>   - **关联 IF**: IF-XX-NN(可选)
> ```
>
> **flesh 不写 `**实现细节**:** 段 —— 实现细节交给 wk-task-dev agent 自行决定。理由:flesh 给的实现细节往往基于一时偏好(file 路径 / 函数名 / 算法选择),会限制 dev 发挥;且历史 commit 显示 flesh 的细节 50%+ 被 dev 推翻,反而带冲突。**flesh 应锚定"做什么 / 不做什么 / 怎么算成功",不锚定"怎么写"**。
>
> 跨 UC/IF 的关键依赖决策。Decision View 详见 `add.md` §7。
>
> **2026-07-17 迁移标记**:存量 123 条 UC/IF 中存在 `**实现细节**:` 段(由历史 flesh 沉淀),本次未做强制迁移。wk-idea-flesh 此后新写 / 升级段文时按新结构产出;dev 实现某 task 时若段文仍含 `**实现细节**:` 段,**以"实现建议"参考**,不强约束;后续"清理 task"批次可批量替换为 `**方案参考**` + 简短的 `**实现建议**`。

---

## 文档导航

| 章节                                      | 内容                                                           |
| ----------------------------------------- | -------------------------------------------------------------- |
| [User Case](#user-case--用户视角)         | UC-XX-YY 用户视角 catalog(带 inline `[P?][状态]` + 子任务列表) |
| [Inner Feature](#inner-feature--系统内在) | IF-MM-NN 系统能力 catalog(带 inline `[P?][状态]` + 子任务列表) |
| [Backlog](#0-backlog)                     | raw idea / 未塑形候选项 / flesh 入口                           |

---

## User Case

> 每条 UC 按敏捷 user story 格式:**作为** / **我希望** / **以便** + 方案参考(指向 prd/add 章节)+ 子任务列表。**新写段文不写实现细节**(参见文档范式)。

### UC-01: 仓库管理

- [x] **UC-01-01** [P1]
  - **作为** 一个刚发现有趣 GitHub 仓库的开发者
  - **我希望** 把 URL 粘贴到添加表单,自动保存元数据 + AI 建议的 tag
  - **以便** 在忘记前捕获这个发现,不用手动填 10 个字段
  - **方案参考**(必选):
    - [add.md §4.1 关键链路 AddRepo](./add.md) — 端到端流程主参考(RSC + server actions 顺序)
    - [add.md §1.2 Scraper + Octokit](./add.md) — GitHub 数据抓取(GraphQL/REST + 404 / rate-limit 处理)
    - [add.md §8.1 LLM 决策触发链](./add.md) — LLM 入口 + 降级路径
    - [prd.md §2 目标 K-3 性能 = AddRepo < 30s](./prd.md) — 时间预算
  - **实现建议**(可选): 三阶段可独立失败重试(URL 解析 → 数据抓取 → LLM 建议);数据落盘走三文件原子写(info.json / notes.md / readme.md);LLM 失败时仅 metadata 仍应落盘,建议列表可为空,详情页允许用户事后手动补 tag
  - **DOD**(可选): 粘贴 `https://github.com/<owner>/<name>` 或 `owner/name`,端到端 < 30s,K-3 验收 — 元数据三文件已写,详情页可访问;LLM 至少 1 条候选 tag(除非上游故障,记 stderr);用户能在详情页勾选 / hover 看 rationale
  - **子任务**:
  - **关联 IF**: IF-01-01 / IF-02-01 / IF-03-06 / IF-04-05

- [x] **UC-01-02** [P1]
  - **作为** 翻阅逐渐增长收藏的开发者
  - **我希望** 在卡片网格和可排序表格视图之间切换
  - **以便** 根据任务场景选择视觉浏览(卡片)或对比字段(表格)
  - **方案参考**(必选):
    - [add.md §6.1 列表 / 筛选 / 交互](./add.md) — 列表页 UI 主体
    - [prd.md §4 用户场景 / 浏览场景](./prd.md) — 主流程"用户随便翻翻"动机
  - **实现建议**(可选): 视图状态用 URL `?view=card|table` 持久化(可分享 / 刷新恢复);卡片与表格不必字段 1:1 对齐,卡片重展示 / 表格重对比;切换不引新 IF
  - **DOD**(可选): 点击切换后立即生效,刷新页面状态保持,拷贝 URL 到新窗口同样生效;`?view=invalid` fallback 到 `card`
  - **子任务**:
    - [ ] 移除首页 list 容器 `max-h-*` + `overflow-y-auto` 限制(避免双滚动条)
    - [ ] 列表容器改 `flex-1 min-h-0 overflow-y-auto`,主区 `100dvh` 撑满
    - [ ] 派系 A 整体页面 1 个滚动条(浏览器原生),无内嵌滚动容器
  - **优化升级**:
    - [ ] list 超过 1000 行时引入 react-virtuoso 虚拟滚动(性能,本次不做)
  - **关联 IF**: IF-10-01 / IF-01-02 / IF-01-07

- [x] **UC-01-03** [P1]
  - **作为** 几周后回头看某个仓库的开发者
  - **我希望** 一个详情页同时展示 README、tag、笔记和 GitHub 元数据
  - **以便** 10 秒内回忆起这个仓库是什么、为什么收藏
  - **方案参考**(必选):
    - [add.md §4.1 关键链路 AddRepo](./add.md) — 详情页 RSC 入口
    - [add.md §6.1 列表 / 筛选 / 交互](./add.md) — 详情页 UI 容器
  - **实现建议**(可选): server-side 拼 shell + metadata(stars / forks / pushed date / tags);README 与笔记走 client component 流式 hydrate,失败 local fallback;tag editor 单独 import(与 spec in view 解耦)
  - **DOD**(可选): 进入 `/repos/<slug>` 后 10s 内元数据 + tag + 笔记摘要可见,README 流式渲染;无 slug → 404;权限不可见时跳 `/`(关联 UC-09 uiVisibility)
  - **子任务**:
  - **关联 IF**: IF-01-02 / IF-04-05

- [x] **UC-01-04** [P1] _(2026-07-17 flesh 升级: 手动刷新 + 定时刷新)_
  - **作为** 收藏的仓库在上游被更新的开发者
  - **我希望** (1) 点击"Refresh"拉取最新的 stars/forks/pushed-date + **info.json + readme.md 完整内容**; (2) 系统**定时**(每日)自动刷新超过 14 天且 GitHub 有新 commit 的 repo; (3) **readme 截断自动修复**(原 2K readme stale 缺陷)
  - **以便** 视图保持新鲜 + 不再需要逐个手动点刷新 + 解决 readme 短导致 LLM 误判 ⚠️"需要复核"
  - **方案参考**(必选):
    - [add.md §DA-22 刷新调度](./add.md) — 调度算法 / 阈值 / per-run limit 决策的主 ADR
    - [add.md §1.2 Scraper + Octokit](./add.md) — GitHub API 调用 getRepo / getReadme / getLatestCommit
    - [add.md §4.1 关键链路 AddRepo](./add.md) — writeRepoReadme 落盘与原子写
    - [prd.md §2 目标 K-3 性能约束](./prd.md) — 手动刷新时间预算
  - **实现建议**(可选): 手动路径与定时路径**共享同一核心** `refreshOne(slug)` 函数(只是 trigger 不同);`shouldRefresh` 阈值函数纯函数化可单测;rename 检测沿用 `lib/repo-store.ts` 既有 fs.rename + frontmatter slug 同步路径;per-run limit 防 GH 配额耗尽
  - **DOD**(可选): 手动点击 refresh 拉完整 readme < 5s;定时 cron 一日最多 10 条;`fetchedAt > 14d AND gh pushed_at > repoMeta.pushed_at` 才触发(避免无意义 pull);readme 截断(`<!-- truncated -->` 结尾或 < 5KB)被自动检测并重拉;失败列表 stderr 日志可查
  - **优化升级**:
  - **关联 IF**: IF-16-01 / IF-02-01

- [x] **UC-01-05** [P0]
  - **作为** 意识到某个仓库不再有趣的开发者
  - **我希望** 删除但保留可恢复的能力
  - **以便** 一周后改主意时不丢笔记
  - **方案参考**(必选):
    - [add.md §2.1 核心实体(v1 = 三文件拆分后)](./add.md) — 路径布局与 `.trash` 命名规范
    - [add.md §6.5 回收站](UC-08 大段)](./add.md) — 软删除 / 恢复主流程(UC-01-05 是其入口)
    - [add.md §4.2 并发 / 文件锁](./add.md) — `withFileLock` 保证 mv 操作原子
  - **实现建议**(可选): 二次确认防误触(尤其 P0 + 唯一源标记);目录 rename 一次性带走三文件(走 `withFileLock`),保留 mtime 便于回收站列表排序
  - **DOD**(可选): 删除动作可逆(./trash 内仍持有三文件);30 天内 UI 列表可见;P0 阻塞 → 错误而非破坏 UI
  - **优化升级**:
  - **关联 IF**: IF-01-01 / IF-08-01(回收站列表)

- [ ] **UC-01-06** [P3]
  - **作为** 在 2-4 个相似 repo 间做"选哪个深入"决策的开发者
  - **我希望** 列表勾选后跳转并排对比页,一次看清 stars / forks / languages / topics / pushed date / personalRating / 笔记摘要 等核心字段
  - **以便** 不用来回切 4 个 tab 用脑补 diff,10 秒决定深入哪个
  - **方案参考**(必选):
    - [add.md §6.1 列表 / 筛选 / 交互](./add.md) — 列表视图延伸组件
    - [prd.md §4 用户场景 — 浏览决策辅助](./prd.md) — 决策动机的来源
  - **实现建议**(可选): 对比集合走 sessionStorage(不持久化 = 用户临时决策辅助,刷页即清,避免历史集合污染);复用列表视图的卡片 / 行组件做对比单元,字段横排对齐而非竖排;不写新 IF
  - **DOD**(可选): 列表选中 2-4 个后跳 `/compare?a=...&b=...`,字段横排对齐;空集合时按钮置灰 + tooltip 提示;浏览器关闭 sessionStorage 自动清
  - **优化升级**:
  - **关联 IF**: (无新 IF;复用 IF-01-02 / IF-04-04)

### UC-02: 标签与分类

- [x] **UC-02-01** [P1]
  - **作为** 收藏了几百个仓库的开发者
  - **我希望** 按 4 维 tag 筛选(shape / modality / task / domain-app),支持 include / only / exclude 语义
  - **以便** 快速定位"multimodal + generation + devtools"组合,不用滚 1000 行
  - **方案参考**(必选):
    - [add.md §6.1 列表 / 筛选 / 交互](./add.md) — 筛选 UI 主体
    - [add.md §6 Scenarios 6.1 浏览主流程](./add.md) — 筛选作为浏览入口的体验设计
    - [prd.md §2 目标 K-1 列表 < 100ms 响应](./prd.md) — 性能预算(筛选不能掉帧)
  - **实现建议**(可选): 筛选语义走 URL 序列化(`include=...&only=...&exclude=...`)以便分享 / 刷新;三态语义(include 默认带 children / only / exclude)的 UX 优先级是"默认 include + manual only + 偶发 exclude";维度切换保留为 URL params(避免 / 与多维组合冲突)
  - **DOD**(可选): 4 维度任意组合均能筛选;< 100ms 响应(K-1);URL 反映状态,可分享;筛选状态走 `lib/repo-filter.ts` 纯函数(可单测)
  - **优化升级**:
    - [ ] 侧边栏 TagFilterBar 容器移除 `max-h-*` 限制 + 改 `sticky top-0` (派系 A)
    - [ ] 展开/折叠 dim 区域(避免侧边栏 4 个 dim 全平铺造成双滚动)
    - [ ] 与 UC-01-02 共享同一 `100dvh` 整页滚动;tag 展开后超 100dvh 才 sticky 侧边栏内部自滚
  - **关联 IF**: IF-04-04 / IF-10-02 / IF-01-07

- [x] **UC-02-02** [P1]
  - **作为** 对某个 tag 感到好奇的开发者
  - **我希望** 点击 tag 看到使用它的所有 repo + tag 自身的笔记
  - **以便** 理解这个 tag 在我的私人 taxonomy 里是什么意思
  - **方案参考**(必选):
    - [add.md §7 / §DA-20~21 taxonomy 4 维锚定](./add.md) — path-style slug + name_i18n 的来源 ADR
    - [add.md §2.1 核心实体(per-repo 三文件拆分后)](./add.md) — `<slug>.md` 笔记文件布局
  - **实现建议**(可选): 反向链接走 repo-store 反扫(每 repo 的 tags 数组);path-style slug(`a/b/c`,最多 3 级)实现为文件系统子目录;笔记路径 `tags/<dim>/<slug-path>.md`,`/` 直接对应子目录
  - **DOD**(可选): 跳 `app/tags/<dim>/<slug>` 路径后展示:tag 自身笔记 + 使用此 tag 的 repo 列表(可点跳详情);slug = `a/b/c` 多级时 `tags/<dim>/a/b/c.md`;slug 不存在 → 404
  - **优化升级**:
  - **关联 IF**: IF-13-01

- [x] **UC-02-03** [P1]
  - **作为** 搭建个人知识图谱的开发者
  - **我希望** 给每个 tag 挂 Markdown 笔记
  - **以便** 记录每个 tag 的含义和创建时机
  - **方案参考**(必选):
    - [add.md §2.1 核心实体三文件拆分](./add.md) — tag 笔记为 `tags/<dim>/<slug>.md` 形态
    - [add.md §4.2 并发 / 文件锁](./add.md) — `withFileLock` 保护笔记写操作原子性
  - **实现建议**(可选): 复用 UC-03 笔记组件(同 client);笔记内容独立于 repo 笔记,frontmatter 可存 description / 引用 / 自定义字段;path-style slug 多级时 `<slug>.md` 也按目录层级落盘
  - **DOD**(可选): tag 详情页能查看 + 编辑笔记;保存失败显示原因(锁被占等);与 repo 笔记共享 markdown 渲染
  - **优化升级**:
  - **关联 IF**: IF-13-01

- [x] **UC-02-04** [P2]
  - **作为** 工作流独特、闭集 taxonomy 不够用的开发者
  - **我希望** 在 admin 模式下添加自定义 tag
  - **以便** 捕获默认 4 维集合之外的 concept
  - **方案参考**(必选):
    - [add.md §7.4 admin 鉴权 + uiVisibility 矩阵](./add.md) — admin-mode gating
    - [add.md §7 / §DA-20~21 taxonomy 4 维锚定](./add.md) — 闭集之外的扩展方式
  - **实现建议**(可选): server action `addTag` / `deleteTag` 受 uiVisibility 矩阵守卫(非 admin 不暴露 button + server 端二次鉴权);delete 跨 repo 清理由 server action 保证(避免前段漏改)
  - **DOD**(可选): 非 admin 看不到"添加 tag"按钮 + 即使篡改请求 server 拒绝;`deleteTag` 后所有 repo 该 tag 引用一并移除;`addTag` 触发已有 taxonomy 自动刷新 + 提示
  - **优化升级**:
  - **关联 IF**: IF-07-04 / IF-13-01

- [x] **UC-02-05** [P2]
  - **作为** 不认同默认 taxonomy 层级结构的开发者
  - **我希望** 拖拽 tag 到父/子关系,并添加 i18n 显示名
  - **以便** 结构反映我的心智模型,而不是出厂默认
  - **方案参考**(必选):
    - [add.md §7 / §DA-20~21 taxonomy 4 维锚定](./add.md) — `name_i18n` schema + path-style slug 的来源
    - [prd.md §4 用户场景 — 多语言私人 taxonomy](./prd.md) — 用户动机
  - **实现建议**(可选): path-style slug(单源父子关系,DA-21);拖拽改 parent 走 server action + 循环引用检测(`a → b → a`);i18n `name_i18n: { zh, en }` 至少含 zh 兜底;拖拽 UX 走 `@dnd-kit/core` 异步持久化
  - **DOD**(可选): 拖拽后端到端 200ms 反馈;循环引用被服务端 reject + UI 红色提示;缺 zh 兜底语言时回落到 en;rename 触发子级 slug 同步更新(`a/b/c` → `a/new/c`)
  - **优化升级**:
  - **关联 IF**: IF-13-01 / IF-07-04

- [~] **UC-02-06** [P2]
  - **作为** 收藏 50+ repo 后看到子分类 tag(例如 scene-text 是 ocr 的子分类)的个人用户
  - **我希望** tag chip 在显示时自动带父路径(`生成/代码生成` 等 displayName 形式),子分类的归属一眼能看出来
  - **以便** 不需点进详情页或查 `data/taxonomy.yml`,在 list / detail / TagEditor 中就理解"scene-text 是 ocr 下的场景文字识别"
  - **方案参考**(必选):
    - [add.md §7 / §DA-20~21 taxonomy 4 维锚定 (path-style slug)](./add.md) — 子级 vs 父级 数据模型
    - [add.md §6.1 列表 / §6.4 TagEditor](./add.md) — chip 渲染位置
    - [prd.md §4 用户场景 — 子分类归属](./prd.md) — 动机
  - **实现建议**(可选): 仅 1 级子展示父路径(与现 taxonomy `parent` 字段匹配);前缀用 displayName(`生成/代码生成` 而非 `generation/code-generation`),与 chip body displayName-first 视觉一致;slug 仍保留在 `aria-label` 给 screen reader / E2E;**不加 config 开关**(简单 UX);父 tag(parent=null)不显示前缀
  - **DOD**(可选): 子级 chip 自动带父路径前缀,父级不显;详情页 / 列表页 / TagEditor 三处一致;`parent` slug 缺失时回退无报错
  - **子任务**(部分已合):
    - [x] `getParentPath` helper 实现(IF-13-01)
    - [x] chip body 加 `parent-display-name/` 前缀(优化升级组件)
  - **关联 IF**: IF-13-01

### UC-03: 笔记系统

- [x] **UC-03-01** [P1]
  - **作为** 从某个 repo 学习的开发者
  - **我希望** 在详情页内联写 Markdown 笔记,自动保存 + 预览
  - **以便** 思考时灵感自然留存,不用找保存按钮
  - **方案参考**(必选):
    - [add.md §2.1 核心实体(per-repo 三文件拆分)](./add.md) — `notes.md` 落盘形态
    - [add.md §6.4 笔记 + TagEditor](./add.md) — 笔记 UI 容器
    - [add.md §4.2 并发 / 文件锁](./add.md) — 写盘的 `withFileLock` 来源
  - **实现建议**(可选): client component + 防抖(`NOTES_DEBOUNCE_MS`)+ `useTransition` 接 server action;预览用 `react-markdown` 服务端渲染 或 client 流式 hydrate;只写 `notes.md` 的 body 不动 frontmatter(防破坏其他 metadata)
  - **DOD**(可选): 输入即保存(< 防抖时间);服务器失败显示错误不丢草稿;预览与最终保存渲染一致;权限不可见时编辑入口 disabled
  - **优化升级**:
  - **关联 IF**: IF-01-01 / IF-05-02

- [x] **UC-03-02** [P1]
  - **作为** 调整某个 repo 分类的开发者
  - **我希望** 在详情页增删 tag,防抖保存 + 可见的保存状态
  - **以便** 边想边改,实时知道编辑是否已保存
  - **方案参考**(必选):
    - [add.md §6.4 笔记 + TagEditor](./add.md) — TagEditor 在详情页布局
    - [add.md §6.1 列表 / 筛选 / 交互](./add.md) — chip 视觉一致性
  - **实现建议**(可选): chip 渲染独立组件(`components/tag-chip.tsx`),AI 建议项用 `Sparkles` + 虚线 border 与用户已有 chip 区分;防抖 + `useTransition` 同 UC-03-01;pending save state 在 chip 旁显示(已修原"Saving 卡死"bug)
  - **DOD**(可选): 增删 tag 后 500ms 内保存;保存失败显示错误且保留用户输入;AI 建议与已有 chip 视觉区分;权限不足时隐藏编辑入口
  - **优化升级**:
  - **关联 IF**: IF-13-01

- [x] **UC-03-03** [P2]
  - **作为** 使用多台设备(桌面 + 笔电)的开发者
  - **我希望** 笔记通过 git 同步(因为本来就是纯 Markdown 文件)
  - **以便** 任何地方都能工作,不用手动复制
  - **方案参考**(必选):
    - [add.md §2.1 核心实体(per-repo 三文件拆分)](./add.md) — git diff 友好的来源(每 repo 一个目录)
    - [prd.md §4 用户场景 — 多设备访问](./prd.md) — 用户动机
  - **实现建议**(可选): 系统不主动 push(用户掌控手动 `git add` + `commit` + `push`);三文件拆分天然 git 友好(info.json / notes.md / readme.md);此段不引入新 IF,功能由 IF-01-01 间接保证
  - **DOD**(可选): 一台机器 `git commit` 后,另一台 `git pull` 后可见新增笔记;无冲突时无需 merge;冲突时由用户手动解决(不引入自动 conflict 解决)
  - **优化升级**:
  - **关联 IF**: IF-01-01

- [x] **UC-03-04** [P2]
  - **作为** 一段时间后回头看笔记的开发者
  - **我希望** 在详情页笔记预览上方切换 "Markdown / 脑图" 视图,脑图自动按 markdown 标题层级展开节点
  - **以便** 一眼把握笔记大纲,不用通读全部正文;切换选择持久化,下次打开沿用
  - **方案参考**(必选):
    - [add.md §6.4 笔记 + TagEditor](./add.md) — 笔记 UI 容器,放置 tab 的位置
    - [prd.md §4 用户场景 — 笔记回顾](./prd.md) — 长笔记场景的痛点
    - [add.md §3.2 技术栈矩阵 markmap 引入](./add.md) — markmap-view + markmap-lib 的来源
  - **实现建议**(可选): tab UI 走 `@radix-ui/react-tabs`;切换模式写 `localStorage`(`note-preview-mode` key),初始默认 `markdown`;脑图只读(不可在脑图 tab 编辑);仅作用于 markdown body(不读 frontmatter 头部)
  - **DOD**(可选): tab 切换 < 100ms;脑图按 markdown 标题层级正确展开;localStorage 切换持久化(关闭浏览器再打开沿用上次选择);超长笔记脑图渲染不卡(< 2s)
  - **优化升级**:
  - **关联 IF**: IF-10-05

### UC-04: LLM 智能打标

- [x] **UC-04-01** [P1]
  - **作为** 每天添加很多 repo 的开发者
  - **我希望** LLM 按我的闭集 taxonomy 建议 tag,但绝不自动写入
  - **以便** 3 秒获得分类起步,同时保持编辑控制权
  - **方案参考**(必选):
    - [add.md §8.1 LLM 决策触发链](./add.md) — LLM 触发入口(写 `llmSuggestedTags` frontmatter)
    - [add.md §8.2 提示工程位置图](./add.md) — 实际 prompt 的位置
    - [add.md §1.2 Scraper + Octokit](./add.md) — `readme.md` 输入源
    - [prd.md §4 用户场景 — 收藏起步](./prd.md) — 用户加 repo 起步场景
  - **实现建议**(可选): LLM 仅写到 `notes.md` frontmatter 的 `llmSuggestedTags`,**绝不**直接写 `tags`(避免误覆盖);候选列表详情页展示,用户手动勾选走 `updateRepoTagsAction`;LLM 调用走双 vendor + fallback,失败可降级(metadata 仍写盘)
  - **DOD**(可选): LLM 返回至少 1 条候选(除非上游故障,记 stderr);候选仅展示 + 用户手动确认,不自动应用;失败时不影响 metadata 落盘
  - **优化升级**:
  - **关联 IF**: IF-03-06 / IF-04-12

- [x] **UC-04-02** [P2]
  - **作为** 收藏的 repo 在上游 README 被重写的开发者
  - **我希望** 点"重新建议"让 LLM 重新分类
  - **以便** 旧 tag 根据新内容刷新,不用我重读 50 页 README
  - **方案参考**(必选):
    - [add.md §8.1 LLM 决策触发链](./add.md) — re-suggest 触发位置
    - [add.md §1.2 Scraper + Octokit](./add.md) — 新版 README 输入
    - [prd.md §4 用户场景 — 内容更新后重打](./prd.md) — 动机
    - [add.md §8.2 提示工程位置图 — 升级触发](./prd.md) — 2026-07-17 flesh 升级
  - **实现建议**(可选): 触发按钮在 detail 页(`components/re-suggest-button.tsx`);server action `reSuggestTagsAction` 读 readme + info 构造 SuggestInput;用户手动覆盖、不与 auto-apply 冲突
  - **DOD**(可选): 点击"重新建议" < 3s 返新候选(走 addRepo 路径);失败 / 跳过不计入 `llm-stats`;不影响已有 `tags`(只更新 `llmSuggestedTags`)
  - **优化升级**:
  - **关联 IF**: IF-04-12 / IF-03-06

- [x] **UC-04-03** [P1]
  - **作为** 筛选大量 AI 建议 tag 的开发者
  - **我希望** 在 tag 编辑框内联看建议 tag,hover 显示 rationale + 一键应用
  - **以便** 不用离开编辑器或滚到独立 section 就能采取行动
  - **方案参考**(必选):
    - [add.md §6.4 笔记 + TagEditor](./add.md) — TagEditor 在详情页布局
    - [add.md §8.1 LLM 决策触发链](./add.md) — rationale 字段的来源(enriched SuggestInput)
    - [prd.md §4 用户场景 — 建议筛选决策](./prd.md) — 用户动机
  - **实现建议**(可选): 建议 chip 加 Sparkles 图标 + 虚线 border + `data-llm-suggested="true"` + `data-llm-rationale` 属性;hover 走 `@radix-ui/react-tooltip`(≤ 280 字 + confidence %);点击 chip 一键 apply 到 `tags` 并从建议组消失;"AI 建议"横栏默认折叠(空时仅留 toggle)
  - **DOD**(可选): 候选数显示准确(LLM 实际返回 N);hover 显示完整 rationale;点击 apply 后建议横栏减少 1;空时不显示横栏(只剩 toggle);"Claude"字样对用户不可见(只在 system prompt / JSDoc)
  - **优化升级**:
  - **关联 IF**: IF-04-12 / IF-04-06

- [x] **UC-04-04** [P3]
  - **作为** 关注 LLM 成本的开发者
  - **我希望** 在 settings 页看月度 token 用量 + cache 命中率
  - **以便** 知道用量是否可持续,或是否在接近意外账单
  - **方案参考**(必选):
    - [add.md §8.3 Token 经济](./add.md) — cache 命中率定义 + 累计指标位置
    - [add.md §3.2 技术栈 — API route + cache 层](./add.md) — stats API 形态
  - **实现建议**(可选): 累计文件 `$USER_ROOT/.llm-stats.json` 走 tmp + rename 原子写(与三文件写入同源);按 `YYYY-MM` 聚合;admin 入口可见(普通用户不暴露成本细节)
  - **DOD**(可选): settings 页可看当月 + 上月 + 30 天总量;`cacheHitRate = cacheRead / (cacheRead + input)`,分母为 0 时返回 0;服务端写入失败不影响调用方
  - **优化升级**:
  - **关联 IF**: IF-03-04 / IF-03-07

- [x] **UC-04-05** [P2]
  - **作为** 阅读英文 SDK stack trace 不熟练的开发者
  - **我希望** 所有错误——鉴权 / 404 / 网络 / 解析——都以友好中文消息呈现
  - **以便** 能在不解码 SDK 异常的情况下处理错误
  - **方案参考**(必选):
    - [add.md §7 Error Handling 区块](./add.md) — LlmUserError 推广路径
    - [add.md §4.1 关键链路 AddRepo 错误处理](./add.md) — scraper 错误位置
    - [prd.md §4 用户场景 — 错误恢复](./prd.md) — 动机
  - **实现建议**(可选): service 边界统一 throw `LlmUserError`;`lib/friendly-error.ts` 集中映射(中文 + 行动建议);stderr 日志走 `lib/log-sanitizer.ts` 脱敏(api key 等不写)
  - **DOD**(可选): 用户在 UI 看到中文友好提示 + 行动建议;dev stderr 日志中无明文敏感信息;不暴露 SDK 异常类型
  - **优化升级**:
  - **关联 IF**: IF-05-01 / IF-07-04

- [ ] **UC-04-06** [P3]
  - **作为** 工作流独特、闭集 taxonomy 不够用的开发者
  - **我希望** 在 admin 入口选不同 taxonomy 变体(默认 / 个人 / 团队 / 自定义子集),整体应用立即生效
  - **以便** 不同场景用不同分类维度(如个人项目看 shape+task,团队项目看 domain-app),不强迫单一 taxonomy
  - **方案参考**(必选):
    - [add.md §DA-18 用户 taxonomy 覆盖(UC-04-07)](./add.md) — 用户自定义路径机制
    - [add.md §DA-20~21 taxonomy 4 维锚定](./add.md) — taxonomy 单源
    - [prd.md §2 目标 K-5 — taxonomy 可扩展但不污染](./prd.md) — 动机
  - **实现建议**(可选): `data/taxonomies/{default,personal,team}/<dim>.yml` 多目录 + `$USER_ROOT/taxonomy/<user-name>.yml` 用户级;`variant` 字段入 `$USER_ROOT/config.json`(同 uiVisibility/locale 同文件);切换走 server action + `revalidatePath('/')` + `/repos/*` + `/tags/*`;已打标的"未知 tag" chip + 一键移除
  - **DOD**(可选): 切换 taxonomy 后所有页面 + filter + LLM enum 立刻一致;旧 tag 显示 `⚠ 未知 tag` 提示;`data/taxonomy.yml`(v1 默认)向后兼容 + 新代码走 `taxonomies/default/`
  - **优化升级**:
  - **关联 IF**: IF-04-10 / IF-04-11

- [x] **UC-04-07** [P1]
  - **作为** 收藏 100+ repo 后觉得默认 taxonomy 不够贴合自己技术栈的开发者
  - **我希望** 在 `$USER_ROOT/taxonomy.yml` 加自己独有的 tag(如 `shape: workflow/plugin/research`)、或禁用某条默认 dependency 规则(比如不想让 shape=lib 自动隐 modality),改完重启 dev 立即生效
  - **以便** 个人分类词典不与项目升级冲突,提交到自己的 git 仓库后多设备 / 重装自动加载,不用 PR 改源码
  - **方案参考**(必选):
    - [add.md §DA-18 用户 taxonomy 覆盖](./add.md) — 用户覆盖 ADR
    - [add.md §7 / §DA-20~21 taxonomy 4 维锚定](./add.md) — 合并语义入口
    - [prd.md §4 用户场景 — 私人 taxonomy](./prd.md) — 动机
  - **实现建议**(可选): 合并语义选 "全量补充 + disabledDeps 列表"(比三段式 override/add/remove 简单);admin 页加 "Reload taxonomy" 按钮(避免 fs-watcher 多路 SSE 重复);热重载不做(避免意外);可视化编辑器由 UC-04-06 承担
  - **DOD**(可选): `$USER_ROOT/taxonomy.yml` 文件格式与 `data/taxonomy.yml` 一致;Reload taxonomy 按钮调 server action + 推 SSE + 客户端 router.refresh;被禁用 dependency 在 LLM prompt 与依赖 UI 同步消失
  - **优化升级**:
  - **关联 IF**: IF-04-10 / IF-04-11

- [x] **UC-04-08** [P1]
  - **作为** 在 admin 模式下批量加 repo 的单用户
  - **我希望** AI 打标返回后,**每个 dim 的 top-1 置信度 tag 自动写入 `tags` 字段**,省去"应用 N 个 tag"的点击
  - **以便** submit 后直接跳详情页就能看到已选好 tag,少数在 detail 页调整即可
  - **方案参考**(必选):
    - [add.md §8.1 LLM 决策触发链](./add.md) — LLM 调用 + apply 触发位置
    - [add.md §DA-19 AI top-1 自动入库 ADR](./add.md) — 该功能 ADR
    - [add.md §7.4 admin 鉴权 + uiVisibility 矩阵](./add.md) — admin 守卫
    - [prd.md §2 目标 — 批量使用流畅度](./prd.md) — 动机
  - **实现建议**(可选): 仅 admin 模式生效(`uiVisibility` 双向守卫);开关 `$USER_ROOT/config.json:isAutoApplyTop1Tags` 默认 false;触发点 `addRepoAction` 内 LLM 完成后,仅**新 repo 首次** apply(避开老 repo 覆盖);**人优先**:已 `tags` 不 apply;无置信度阈值(top1 即用);`revalidatePath` 已含 tags
  - **DOD**(可选): admin 开关 = true 时,新 repo 跳详情页 `tags` 已就位;开关 = false 时走原手动 apply 流程;老 repo 不被覆盖;普通 UI 完全不暴露入口
  - **优化升级**:
  - **关联 IF**: IF-04-12

### UC-05: 搜索与筛选

- [x] **UC-05-01** [P2]
  - **作为** 隐约记得 repo 用途但不记得名字的开发者
  - **我希望** 跨 title、description 和笔记的全文搜索
  - **以便** 通过模糊关键词匹配找到,而不是精确 slug
  - **方案参考**(必选):
    - [add.md §6.1 列表 / 筛选 / 交互](./add.md) — 搜索 UI 在列表页入口
    - [add.md §3.2 技术栈 — 搜索选型](./add.md) — MiniSearch 引入来源
    - [prd.md §2 目标 K-1 搜索 < 100ms 响应](./prd.md) — 性能预算
  - **实现建议**(可选): 客户端 `MiniSearch` 索引(无 server roundtrip);索引三字段(title / description / notes.md body);增量更新 hook 配合 `lib/repo-store` 写盘后失效
  - **DOD**(可选): 输入即匹配;< 100ms 响应(K-1);点击匹配项跳详情页;重命名后索引被 invalidate
  - **优化升级**:
  - **关联 IF**: IF-10-02 / IF-04-05

- [x] **UC-05-02** [P1]
  - **作为** 对比 repo 的开发者
  - **我希望** 按 stars、pushed date、名字或其他列排序(asc / desc)
  - **以便** 优先看"热门"或"近期活跃"
  - **方案参考**(必选):
    - [add.md §6.1 列表 / 筛选 / 交互](./add.md) — 表头点击排序在列表页
    - [prd.md §4 用户场景 — 浏览效率](./prd.md) — 用户动机
  - **实现建议**(可选): 8 字段覆盖 stars / forks / pushed date / created date / name / language / topics / personalRating;**空值永远末位**(不论 asc/desc),避免空值干扰主排序;TanStack Table 内置 sort
  - **DOD**(可选): 表头点击循环 asc / desc / none;空值在后;与筛选组合正确(先筛选后排序);状态走 URL `?sort=stars:desc`
  - **优化升级**:
  - **关联 IF**: IF-10-01

- [x] **UC-05-03** [P1]
  - **作为** 有 1000+ repo 的开发者
  - **我希望** 虚拟滚动 + 键盘导航(j/k/o/n/c/e/f/?)
  - **以便** 大规模浏览仍流畅,免鼠标
  - **方案参考**(必选):
    - [add.md §6.1 列表 / 筛选 / 交互](./add.md) — 性能预算 K-1 (< 100ms)+ 1000+ repo 流畅
    - [prd.md §2 目标 K-4 — 1000+ repo 流畅 + K-5 — 全键盘可达](./prd.md) — 性能 + 键盘可达双目标
  - **实现建议**(可选): TanStack Table virtualizer 渲染仅可视区行;j/k 改 index、o/n 跳详情、c 清空筛选、? 打开 cheat sheet;Cmd(macOS) / Ctrl(Win/Linux) 修饰键兼容;input / textarea / contenteditable 内不抢键位
  - **DOD**(可选): K-4 1000+ repo 滚动 < 16ms/frame;j/k 选 next/prev + Enter 打开;`?` 唤出快捷键面板;input 内 j/k 仍可输入
  - **优化升级**:
  - **关联 IF**: IF-04-04 / IF-08-02

### UC-06: 导入导出与同步

- [x] **UC-06-01** [P2]
  - **作为** 想要可移植备份知识库的开发者
  - **我希望** 导出全部到 CSV 或 JSON
  - **以便** 外部版本化或在 spreadsheet 里分析
  - **方案参考**(必选):
    - [add.md §2.1 核心实体三文件拆分](./add.md) — 字段定义来源
    - [add.md §6.X 导入导出(无独立章节,在 §6.1 列表 / 筛选扩展)](./add.md) — API 形态
  - **实现建议**(可选): `lib/export.ts` 纯函数序列化全部 repos 为 JSON 数组(每 repo 含 info.json 全部字段);`app/api/export/route.ts` GET handler 流式返回(避免内存峰值);CSV 走同样 API 附 query `?format=csv`
  - **DOD**(可选): 一键下载得 JSON / CSV 包含全部 repo 元数据 + tags(不带 note body,太大);权限不可见时不出现在导出
  - **优化升级**:
  - **关联 IF**: IF-02-04 / IF-04-04

- [x] **UC-06-02** [P3]
  - **作为** 使用多设备的开发者
  - **我希望** 拉取自上次同步以来的变更(增量 diff)
  - **以便** 每次会话不用重新下载 50MB 未变更的 Markdown
  - **方案参考**(必选):
    - [add.md §2.1 核心实体三文件拆分](./add.md) — 每文件 mtime 来源
  - **实现建议**(可选): JSON 输出每文件含 `mtime`;客户端按 `mtime > since` 过滤增量;同 IF-01-02 引用的 `mtime` 真相源(`info.json` mtime = 抓取时间)
  - **DOD**(可选): 调用 `?since=<timestamp>` 返 mtime > since 的子集;与全量导出相比带宽节省显著
  - **优化升级**:
  - **关联 IF**: IF-02-04

- [x] **UC-06-03** [P3]
  - **作为** 拥有早于 LLM tagger 的旧 repo 的开发者
  - **我希望** 一个批量工具为它们统一补打 LLM tag
  - **以便** 整个收藏的分类统一,不只是 M3 之后
  - **方案参考**(必选):
    - [add.md §8.1 LLM 决策触发链](./add.md) — 批量调用走同一触发链
    - [prd.md §4 用户场景 — 旧 repo 升级](./prd.md) — 用户动机
  - **实现建议**(可选): scripts `scripts/batch-retag.ts` 一次性命令(NOT 长跑 daemon);Anthropic 单批上限 `MAX_BATCH_SIZE = 10_000`,超出报错(避免隐截断);失败 / 跳过走结构化日志
  - **DOD**(可选): 跑一次 `pnpm retag` 覆盖全部旧 repo 的 `tags` 字段;失败 repo 列表输出 stderr 不中断
  - **优化升级**:
  - **关联 IF**: IF-03-06 / IF-12-03

### UC-07: 主题与可访问性

- [x] **UC-07-01** [P1]
  - **作为** 夜深工作的开发者
  - **我希望** 切换 dark / light 主题,首屏不闪烁
  - **以便** 前 100ms 不被白底闪瞎眼
  - **方案参考**(必选):
    - [add.md §6 主题相关 — 在 §6.1 / UC-07 系列位](./add.md) — 主题切换的 UI 入口
    - [add.md §3.2 技术栈 — Tailwind dark mode class 策略](./add.md) — tailwind config 决定 dark 模式
    - [prd.md §4 用户场景 — 长时间浏览舒适度](./prd.md) — 用户动机
  - **实现建议**(可选): `<head>` inline script(paint 前同步执行);读 localStorage + `prefers-color-scheme`;切换 toggle `<html class="dark">`;try/catch 容错(private mode localStorage 抛错);严格 CSP 环境需 `'unsafe-inline'` 例外
  - **DOD**(可选): 首屏 100ms 内无白底闪;切换后所有页面立即响应;localStorage 持久化;初始值跟随系统
  - **优化升级**:
  - **关联 IF**: IF-09-03

- [x] **UC-07-02** [P1]
  - **作为** 手不离键盘的开发者
  - **我希望** 常用导航 + 操作的 j/k/o/n/c/e/f/? 快捷键
  - **以便** 常规工作完全不依赖鼠标
  - **方案参考**(必选):
    - [add.md §6.1 列表 / 筛选 / 交互](./add.md) — 列表快捷键的 UI 触发位置
    - [prd.md §2 目标 K-5 — 全键盘可达](./prd.md) — 可达性目标
  - **实现建议**(可选): 全局 `useEffect` 监听 keydown;input / textarea / contenteditable 内不触发;`?` 唤出 cheat sheet dialog;Cmd/Ctrl 修饰键按平台区分
  - **DOD**(可选): cheat sheet 列出全部触发;`?` 唤出;input 内不抢键;j/k 在列表聚焦时正常切换选中
  - **优化升级**:
  - **关联 IF**: IF-08-02

- [x] **UC-07-03** [P2]
  - **作为** 使用屏幕阅读器或辅助技术的开发者
  - **我希望** 每个交互元素都有正确的 lang / aria 属性
  - **以便** 辅助技术正确朗读 UI(而不是"button button button")
  - **方案参考**(必选):
    - [add.md §7.X Accessibility — 屏幕阅读器适配](./add.md) — aria-* 整套规则
    - [prd.md §2 目标 K-5 — a11y 达标](./prd.md) — 可达性目标
  - **实现建议**(可选): `app/layout.tsx` `<html lang>` 跟随 locale;tag chip / button / icon 全套 `aria-pressed` / `aria-label`;焦点顺序 + 对比度核对 WCAG AA
  - **DOD**(可选): chrome devtools Accessibility tab 无 warning;阅读器不朗读重复 button;键盘 Tab 顺序合理
  - **优化升级**:
  - **关联 IF**: (无新 IF;测试为 IF-09-03 范畴)

- [x] **UC-07-04** [P3]
  - **作为** 刚装上 gh-curio 的开发者
  - **我希望** 一次性 onboarding banner 讲解 add → tag → note 工作流
  - **以便** 5 分钟上手,不用先读 README
  - **方案参考**(必选):
    - [add.md §6.1 列表 / 筛选 / 交互](./add.md) — banner 挂在列表页顶部
    - [add.md §3.2 技术栈 — 首次访问标记机制](./add.md) — localStorage 用法参考
  - **实现建议**(可选): 列表页 / 详情页顶部横幅;localStorage 标记 `onboarding-seen=true`,二次访问不显示;可手动在 settings 重置
  - **DOD**(可选): 首次访问 5 分钟内看到 banner;点 skip 后不再出现;reset 路径可重看
  - **优化升级**:
  - **关联 IF**: (无新 IF)

- [x] **UC-07-05** [P2]
  - **作为** 想用英文界面工作的开发者
  - **我希望** 在偏好入口(顶 nav 或 `/settings`)看到一个语言下拉 / 开关,可选 zh / en
  - **以便** 不需要手动改源码 / 配置文件来切语言
  - **方案参考**(必选):
    - [add.md §6.1 列表 / 筛选 / 交互 — locale toggle 位置](./add.md) — UI 入口
    - [add.md §7.4 admin 鉴权 + config.json admin 模型](./add.md) — locale 走 config.json 同一文件
    - [prd.md §4 用户场景 — 多语言支持](./prd.md) — 用户动机
  - **实现建议**(可选): 偏好入口在顶 nav dropdown 下(不与 /admin 冲突);`<Select value={locale} onChange={setLocale}>` 列出 `'zh' | 'en'`;选中即生效无需"应用"按钮;走 `setLocaleAction` server action 写 `$USER_ROOT/config.json`
  - **DOD**(可选): 首屏(server-side read locale)即按当前选择渲染;切语言 < 200ms;不需刷新
  - **优化升级**:
  - **关联 IF**: IF-10-06 / IF-10-07

- [ ] **UC-07-06** [P2]
  - **作为** 切换了语言的开发者
  - **我希望** 当前页所有 UI 文案 / 错误消息 / TagChip 显示名立即重渲染成新语言
  - **以便** 不需要刷新页面或重新登录
  - **方案参考**(必选):
    - [add.md §6.1 列表 / 筛选 / 交互 — TagChip locale prop](./add.md) — TagChip 显示名来源
    - [add.md §7.4 admin 鉴权 + config.json 写入](./add.md) — locale 写回路径
    - [prd.md §4 用户场景 — 语言切换响应速度](./prd.md) — 动机
  - **实现建议**(可选): 切换 = 写 config.json + 更新 `LocaleProvider` Context state;所有 `t('key')` 调 `useLocale()` 触发 re-render;**纯 client 行为**(首屏 SSR 才是 server round-trip);TagChip `locale` prop 走 useLocale()
  - **DOD**(可选): 切 en 后所有 UI 文案 / TagChip 显示名 / 错误消息立即变英文,无刷新;切回 zh 同样快
  - **优化升级**:
  - **关联 IF**: IF-10-06 / IF-10-07

### UC-08: 回收站

- [x] **UC-08-01** [P0]
  - **作为** 误删 repo 的开发者
  - **我希望** 从回收站恢复
  - **以便** 笔记、tag、review 状态完整保留
  - **方案参考**(必选):
    - [add.md §6.5 回收站主流程](./add.md) — restore 全链路
    - [add.md §2.1 核心实体三文件拆分](./add.md) — `mv` 目录恢复原子性
  - **实现建议**(可选): `app/trash/page.tsx` 列 `.trash/<slug>.<ts>/`(按 mtime desc);restore 走 `mv` + rename slug 回原名(若原名已被占用,提示冲突);失败回滚(目录 mv 失败时只删垃圾不丢原数据)
  - **DOD**(可选): 回收站列表按删除时间排序;restore 单击 < 1s 完成并跳详情页;冲突时手工改名不阻断恢复
  - **优化升级**:
  - **关联 IF**: IF-08-01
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
  - **方案参考**(必选):
    - [add.md §7.4 admin 鉴权 + HMAC cookie 机制](./add.md) — 鉴权主参考
    - [prd.md §2 目标 — 鉴权安全](./prd.md) — 动机
  - **实现建议**(可选): `.env` 单一 `CURIO_ADMIN_TOKEN`(生成 `openssl rand -hex 32`);Next.js middleware 拦截 `/admin*` + `/api/admin/*`;HMAC 签名 cookie(`httpOnly + Secure + SameSite=Lax + 24h`);server action 二次校验
  - **DOD**(可选): 无 cookie → 跳 `/admin/login`;cookie 24h 过期;登出立即失效;暴力破解有 UC-09-03 限速
  - **优化升级**:
  - **关联 IF**: IF-07-04

- [x] **UC-09-02** [P1]
  - **作为** 大多数时间处于"仅浏览"模式的开发者
  - **我希望** 破坏性按钮(delete、manage tags、empty trash)通过 uiVisibility 矩阵隐藏
  - **以便** 随便点击时不会误删 repo
  - **方案参考**(必选):
    - [add.md §DA-15 uiVisibility 矩阵](./add.md) — 该矩阵 ADR
    - [add.md §7.4 admin 鉴权](./add.md) — admin-mode 与 uiVisibility 关系
  - **实现建议**(可选): 9 个 boolean(`canAddRepo` / `canDeleteRepo` / `canEditRepoTags` / `canEditRepoNotes` / `canAddTag` / `canDeleteTag` / `canManageTaxonomy` / `canViewTrash` / `canEmptyTrash`);Zod schema 校验;`getUiVisibility()` mtime 缓存;损坏 JSON 静默回退到默认值
  - **DOD**(可选): 配置某 boolean = false,对应按钮不渲染(不只是 disabled,直接消失);nav/列表/详情 Delete/tag-editor/回收站 五处入口统一遵守
  - **优化升级**:
  - **关联 IF**: IF-07-04

- [x] **UC-09-03** [P1]
  - **作为** 拥有单一共享 admin 密码的项目所有者
  - **我希望** `/admin` 登录限速(5 分钟 5 次失败 → 该 IP 冷却 15 分钟)
  - **以便** 即使密码较弱,也能缓解暴力破解
  - **方案参考**(必选):
    - [add.md §7.4 admin 鉴权 + 安全策略](./add.md) — 限速规则与 cooling 窗口
  - **实现建议**(可选): 同 IP sliding window 计数(内存 Map + 定时清理);阈值 5 次 / 5 分钟 → 冷却 15 分钟;失败 / 成功 attempt 走 pino 记录
  - **DOD**(可选): 5 次失败后该 IP 登录被拒 15 分钟;冷却期过后正常;attempt 日志可查
  - **优化升级**:
  - **关联 IF**: IF-07-04

- [ ] **UC-09-05** [P3]
  - **作为** 误改 / 误删后想定位"刚才发生了什么"的项目所有者
  - **我希望** 在 /admin 看 audit log 时间线(谁、何时、改了什么字段)
  - **以便** 5 秒定位误操作并 restore,而不是翻 git log + frontmatter diff
  - **方案参考**(必选):
    - [add.md §7.4 admin 鉴权 — 写入 audit hook](./add.md) — server action 写路径接入
    - [prd.md §4 用户场景 — 误操作回溯](./prd.md) — 用户动机
  - **实现建议**(可选): append-only JSONL 文件 `$USER_ROOT/.audit-log.jsonl`;server actions 在 9 个写路径 hook(audit record):addRepo / deleteRepo / updateRepoTags 等;字段(ts / action / slug? / fields? / ip? / result);体积 > 10MB 自动 gzip 归档;~150 行自写(无第三方依赖)
  - **DOD**(可选): admin-only 页面 `app/admin/audit/page.tsx` 倒序时间线;slug / action 过滤;并发写不丢行(append-only + 原子追加)
  - **优化升级**:
  - **关联 IF**: IF-07-04

### UC-10: Tag 维度依赖

> 让 shape / modality / task / domain-app 四个维度之间的语义依赖可声明（例:`shape=lib/framework` 不再要求 `modality`），UI / LLM / 筛选三处共用同一份规则。软提示策略保留向后兼容。详见 add.md §DA-16。

- [x] **UC-10-01** [P0]
  - **作为** 想自定义 tag 维度依赖规则的知识库管理员
  - **我希望** 在 `taxonomy.yml` 内独立 `dependencies` 段声明规则,并由统一加载器暴露给 UI / LLM / 筛选
  - **以便** 改动一处就能让三处都遵守,不用为每处重复维护
  - **方案参考**(必选):
    - [add.md §DA-16 taxonomy 依赖规则](./add.md) — schema + 加载器 ADR
    - [add.md §7 / §DA-20~21 taxonomy 4 维锚定](./add.md) — 4 维基础
  - **实现建议**(可选): 规则形式 `when: { dim: shape, op: in, values: [...] }` + `hide: [dim]` 或 `require: [dim]`;`lib/tag-dependencies.ts` 纯函数集中(`loadDependencies` / `getVisibleDims` / `getRequiredDims` / `isLegalCombination`);client + server 共用同份规则
  - **DOD**(可选): taxonomy.yml 加 dependencies 段 → UI / LLM / 筛选 三处立刻同步;预置规则与原 v0.4 行为一致;Zod schema 缺字段不报错(v1 兼容)
  - **优化升级**:
  - **关联 IF**: IF-11-01

- [x] **UC-10-02** [P0]
  - **作为** 在 TagEditor / 列表筛选时面对不适用维度的开发者
  - **我希望** UI 按依赖规则自动灰显占位不适用维度(而非强迫配置)
  - **以便** 注意力只集中在当前 shape 实际相关的字段,不被无关维度噪声干扰
  - **方案参考**(必选):
    - [add.md §DA-16 taxonomy 依赖规则](./add.md) — `hide` + `require` 语义
    - [add.md §6.1 列表 / 筛选 / 交互 + §6.4 TagEditor](./add.md) — UI 入口
  - **实现建议**(可选): `useTagDependencies(currentShape)` hook(三处共用);TagEditor 灰显占位 + tooltip(可展开历史但不允许新增);列表侧栏灰显;**tag chip 在已存 repo 上仍正常显示**(兼容历史违例);无规则 = 全显示(v1 兼容)
  - **DOD**(可选): 当前 shape = lib 时 modality 编辑区灰显 + tooltip;列表筛选侧栏该维度隐藏;已有违例 tag 不被擦除
  - **优化升级**:
  - **关联 IF**: IF-11-01 / IF-11-02

- [x] **UC-10-03** [P0]
  - **作为** 知识库管理员
  - **我希望** LLM `suggestTags` 提示词自动注入依赖规则
  - **以便** 模型不推荐不合法组合,且 required dim 必填
  - **方案参考**(必选):
    - [add.md §8.2 提示工程位置图 — taxonomy 依赖](./add.md) — 注入位置
    - [add.md §DA-16 taxonomy 依赖规则](./add.md) — `require` / `hide` 语义
  - **实现建议**(可选): 系统提示词渲染时拼入依赖规则(走 `lib/tag-dependencies.ts:getRequiredDims` 输出禁用 dim 列表);返回 enum 校验时再走 `isLegalCombination` 拦截超集
  - **DOD**(可选): `shape=lib` 时 LLM 不会推荐 modality dim(被 hide);`shape=model` 时 LLM 必填 modality + task(被 require)
  - **优化升级**:
  - **关联 IF**: IF-11-01 / IF-03-06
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
  - **方案参考**(必选):
    - [add.md §DA-17 批量添加 + AI 后台](./add.md) — addRepoAction 改造 + 后台 fire-and-forget
    - [add.md §4.1 关键链路 AddRepo](./add.md) — LLM 触发位置,挪出到后台路径
    - [add.md §4.2 并发 / 文件锁](./add.md) — 串行而非并发的核心理由
  - **实现建议**(可选): `addRepoBatchAction` 串行复用 `addRepoAction`(避免 GH API 限流 + 锁竞争);`addRepoAction` 加 `{ skipLlm: true }`,内部 LLM 步骤挪到 `void Promise.resolve().then(...)`;单条失败累计到 errors[] 不中断;前端进度条逐行显示;详情页 LLM 未就绪时显示"生成中"
  - **DOD**(可选): 提交 N=10 个,2s 内 toast"已添加 10 个";每条进度 ✅ / ⏳ / ❌;LLM 后台完成详情页自动出现;失败 retry 单条
  - **优化升级**:
  - **关联 IF**: IF-12-01 / IF-12-02 / IF-12-03

### UC-13: AI 智能打标 + sidebar 抛光 (2026-07-16 flesh)

> Sprint 5 (v0.5) 后的反馈整理:re-suggest 行为升级 + sidebar chip 文本从 slug 切到 displayName。

- [x] **UC-13-01** [P2]
  - **作为** 频繁用 AI 自动打标的单用户
  - **我希望** 点「重新建议」按钮后,LLM 输出直接写入当前 repo 的 `tags` 字段,顶部 chip bar 立刻刷新
  - **以便** 不需要再从「添加 tag」候选 list 里一个个 apply
  - **方案参考**(必选):
    - [add.md §8.1 LLM 决策触发链](./add.md) — re-suggest 触发位置
    - [prd.md §4 用户场景 — AI 自动打标效率](./prd.md) — 动机
  - **实现建议**(可选): `reSuggestRepoAction` 跑完 `suggestTags()` 后调 `applyLlmTop1(suggestions, currentTags)` 写 `patchRepo({ tags })`;同时**仍写 `llmSuggestedTags`**(sparkle tracking 在候选 list 可见);overwrite 老 tags(清晰激进,失败比悄悄保留好)
  - **DOD**(可选): re-suggest 后顶部 chip bar 立刻刷新为新 tags;老 tags 被覆盖且无回滚路径;detail 页 LLM sparkle 候选列表仍可见
  - **优化升级**:
  - **关联 IF**: IF-04-12

- [x] **UC-13-02** [P2]
  - **作为** 浏览首页 `/` 过滤 sidebar 的个人用户
  - **我希望** ① chip 显示 displayName 而非 slug;② Active chips 段固定显示在 sidebar 顶部(搜框 / 计数之下、4 dim 段之上),一眼看到「我筛了什么」;③ 4 个 dim 各有折叠控件,默认全部折叠,open 状态 localStorage 记忆;④ dim 标题随语言切换
  - **以便** sidebar 不被 4 dim 全部铺平的长度淹没;切语言后 dim 名跟着翻
  - **方案参考**(必选):
    - [add.md §6.1 列表 / 筛选 / 交互](./add.md) — sidebar 主布局
    - [add.md §IF-10-06/07 i18n locale](./add.md) — locale 切换上下文
    - [prd.md §4 用户场景 — 浏览时 sidebar 交互](./prd.md) — 动机
  - **实现建议**(可选): chip 文本切到 `displayName(t, locale)`(slug 留在 aria-label);Active chips cut 到搜框下 / 4 dim 段之上;4 dim 加 ChevronDown/Right 切换,open 状态走 `localStorage.curio.sidebar.dim-open` 字典(避免水合不一致);dim label 走 `useLocale()` + `t(\`dim.${dim}\`)` 渲染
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
  - **优化升级**:
  - **关联 IF**: 无(纯展示改动)

- [ ] **UC-13-03** [P2]
  - **作为** 浏览首页 `/` 用 sidebar 筛选 tag 的个人用户
  - **我希望** 点击 tag 的状态从 4 态降到 3 态:`off → include → exclude → off`,不再有「only」中间态
  - **以便** 不再需要记忆 4 步 cycle;点击状态机清晰,鼠标负担降低
  - **实现细节**:
    - `lib/repo-filter.ts:34` `TagMode = 'include' | 'exclude'`(删除 `'only'`)
    - `lib/repo-filter.ts:97-117` `modeToPrefix` / `prefixToMode`: 删 `only` ↔ `'='` 映射
    - `lib/view-store.ts:31` + `server/actions/views.ts:30` `TAG_MODES` 常量同步去掉 `'only'`
    - `components/saved-views-bar.tsx:72-75` 解析: 未知 prefix fall-through 到 `'include'`(不再产出 `'only'`)
    - `components/tag-chip.tsx:127` mode → icon 映射删 `CircleDot` 分支
    - `components/tag-filter-bar.tsx:392-397` `advanceMode` 改 3 态;`<ModeIcon>` 移除 `only` 分支
    - **迁移策略**: 旧 saved view URL 或 stored selection 含 `mode: 'only'` 或 prefix `=…` 时,渲染时主动迁移为 `include`(等价 include,行为更宽,但不丢用户 filter 上下文 —— 同一 slug 仍被筛进来);迁移在 `serializeTagSelection` 输出阶段做(向后写安全)
    - 数据契约: `lib/repo-filter.ts` 顶部头注释从「4 状态」改为「3 状态」,其余 doc 引用同步
  - **优化升级**:
  - **关联 IF**: 无(直接改 lib + 组件,无新抽象)

### UC-14: Taxonomy 可扩展性 + 可理解性 + 真实有效性 (2026-07-16 flesh)

> 当前 4 维 taxonomy 在实际使用中暴露三类系统性问题:**① 可扩展性不足** —— 新形态(如 CLI)无合适 tag 可挂,被勉强归类到 `app` / `lib`;**② 可理解性不一致** —— task 维度父子粒度不齐(`generation` 详细、其余粗糙),用户和 LLM 都无法预测"细化到哪一层";**③ 真实有效性偏差** —— 部分 tag 表达的不是该维度真正该表达的概念(`tabular` / `graph` 是数据建模概念而非 LLM 模态;`domain-app` 承担"业务领域 + 应用场景"两种语义,扁平列表无法分层)。本次以三类原则为价值锚点重塑四维结构,详见 add.md DA-20。
>
> **本节不枚举具体 tag list** —— 具体 tag 是 IF-15-01 实现细节的产物,因 LLM 时代 / GitHub Topics 头部会持续演化;UC 关注**原则**,IF 关注**当前快照**。

- [x] **UC-14-01** [P1]
  - **作为** 在 gh-curio 收藏 GitHub repo 的单用户
  - **我希望** shape 维度的"软件发布/运行形态"语义可扩展 —— 新出现的形态(CLI / TUI / VS Code extension / Jupyter notebook 等)能在该维度下找到独立 tag,不被勉强归类到 `app` / `lib`
  - **以便** LLM 打标时不再"勉强匹配",每种形态都有清晰的边界和可观察证据,降低手动纠正成本
  - **方案参考**(必选):
    - [add.md §7 / §DA-20~21 taxonomy 4 维锚定](./add.md) — shape 维度语义锚
    - [add.md §DA-19 用户 taxonomy 覆盖](./add.md) — 用户级扩展通道
    - [prd.md §2 目标 — taxonomy 锚定清晰](./prd.md) — 动机
  - **实现建议**(可选): shape 维度语义锚为"软件发布或运行的形态"(不是应用场景,不是业务领域);加 `cli`(独立于 `app`,shell invocation / man page / 单二进制);清理 dependencies 死引用(`prompt` 规则从未实施 + `infra` slug 实际不存在);dependency 规则补 `shape ∈ {app, agent, cli, tutorial}` → `require: [domain]`
  - **DOD**(可选): 所有新形态(CLI / TUI 等)在 shape 下有独立 tag + description;LLM 不再把 CLI repo 归类到 `app` / `lib`;旧 `infra` 规则被清理
  - **优化升级**:
  - **关联 IF**: IF-15-01

- [x] **UC-14-02** [P1]
  - **作为** 主要收藏 LLM / 模型 / 数据集的单用户
  - **我希望** modality 维度只表达 **LLM / Model / Dataset 真实处理的数据形态**,不混入数据建模概念或其他维度语义
  - **以便** LLM 看 Codex / CLIP / Whisper 这种 repo 时,modality 能精确描述"处理什么数据",而不是被迫在"能力域"和"数据形态"两种语义间猜测
  - **方案参考**(必选):
    - [add.md §7 / §DA-20~21 taxonomy 4 维锚定](./add.md) — modality 维度语义锚
    - [prd.md §4 用户场景 — LLM 收藏库管理](./prd.md) — 动机
  - **实现建议**(可选): 删除 `tabular` / `graph` / `code`(数据建模概念);加 `image`(纯图像,区别 video);加 `text/code` + `text/chat`(斜杠独立 enum,`parent: null`,不是 path-style 父子);`multimodal` description 明确"≥ 2 种其他模态"
  - **DOD**(可选): LLM Codex/CLIP/Whisper 等 repo 都能选到正确的 modality;`text/code` 与 `text/chat` 边界清晰;`multimodal` 与单模态区分明确
  - **优化升级**:
  - **关联 IF**: IF-15-01

- [x] **UC-14-03** [P1]
  - **作为** 收藏各种 AI 能力(repo / lib / app / cli / dataset)的单用户
  - **我希望** task 维度的父子粒度可预测 —— 每个顶层 task 都有清晰的"是否下挂子级"语义,用户和 LLM 都能预测"细化到哪一层"
  - **以便** 不再有"generation 详细、detection / reasoning 粗糙"的不一致;LLM 打标不再因粒度不齐而漏选或错选;用户描述能力时不再思考"该打顶层还是子级"
  - **方案参考**(必选):
    - [add.md §7 / §DA-20~21 taxonomy 4 维锚定](./add.md) — task 维度语义锚
    - [prd.md §4 用户场景 — AI 能力分类](./prd.md) — 动机
  - **实现建议**(可选): task 维度语义锚 = "AI / ML 能力类型"(顶层 = 通用类别,模态无关);10 个新顶层(understanding / ocr / generation / transformation / retrieval / reasoning / embedding / finetuning / inference / eval);子级挂对应顶层(description 说明"打子级就不打父级");dependency 规则 `task ∈ {understanding, ocr}` → `require: [modality]`
  - **DOD**(可选): 10 个顶层语义清晰;父子关系无歧义(description 文档化);LLM 不会再因粒度不齐漏选;dependency 规则更新后 LLM 必填 modality
  - **优化升级**:
  - **关联 IF**: IF-15-01

- [x] **UC-14-04** [P1]
  - **作为** 收藏跨多个业务领域 / 应用场景 repo 的单用户
  - **我希望** "应用领域"维度的语义自洽(只表达"在哪用 / 为谁用")且支持 2 级层次(大类 + 小类)
  - **以便** 业务领域(finance / healthcare)和应用场景(devtools / cloud)在同一维度内统一表达;大类 → 小类的层次贴近 GitHub Topics 真实生态
  - **方案参考**(必选):
    - [add.md §7 / §DA-20~21 taxonomy 4 维锚定](./add.md) — domain 维度语义锚(从 domain-app 重命名)
    - [prd.md §4 用户场景 — 业务/场景分类](./prd.md) — 动机
    - [add.md §DA-18 用户 taxonomy 覆盖(冷门领域入口)](./add.md) — 用户级扩展
  - **实现建议**(可选): 重命名 `domain-app` → `domain`(语义聚焦"应用领域"而非 shape);15 个大类 + 2-3 个小类 / 大类,path-style slug 机制(`<domain>/<sub>`);description 每个 tag 写;dependency 规则: `shape ∈ {app, agent, cli, tutorial}` → `require: [domain]`;**断骨重生** 迁移(不写脚本,旧 Zod 默认值 `[]` 覆盖)
  - **DOD**(可选): domain 维度仅单一语义(应用领域);所有 shape 都能挂在 domain 下;旧 `domain-app` 数据被覆盖清空,用户按 README 升级段手动重打
  - **优化升级**:
  - **关联 IF**: IF-15-01

## Inner Feature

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

- [ ] **IF-01-07** [P2] / 派系 A 页面根级 flex layout(整页一个滚动条)
  - **特性描述**: 首页 list / 详情页 / 侧边栏统一按派系 A 整页 1 个滚动条(sticky aside + main 100dvh flex-1 min-h-0),避免双滚动条繁琐
  - **方案参考**(必选):
    - [add.md §7.1 / DA-23 派系 A 整页单滚动 layout 决策](./add.md) — 派系选择 + 关键 CSS 模式
    - [prd.md §4 用户场景 — 浏览列表](./prd.md) — "不用滚来滚去"动机
  - **实现建议**(可选): `app/page.tsx` 等根级 layout 用 `display: flex; min-height: 100dvh`;主区 `flex: 1; min-height: 0; overflow-y: auto`;侧边栏 `position: sticky; top: 0; height: 100dvh; overflow-y: auto`(只在 4 dim 全展开时启用,默认折叠不滚);**避免 `max-h-*` + `overflow-y-auto` 在 flex 容器里**(flex item 默认 min-height: auto 会撑破)
  - **DOD**(可选): 1000+ repo 时无内嵌滚动条;整页 1 个浏览器原生滚动条;侧边栏 sticky 不影响主区滚动
  - **子任务**:
    - [ ] `app/page.tsx` 根 layout 改 flex + 100dvh + min-h-0
    - [ ] `components/repo-list-table.tsx` / `components/repo-card.tsx` 容器去掉 `max-h-*` 限制
    - [ ] `components/tag-filter-bar.tsx` 侧边栏改 sticky + dim 折叠优化
  - **关联 UC**: UC-01-02 / UC-02-01 / UC-14-02

### IF-02: GitHub 集成

- [x] **IF-02-01** [P0]
  - **特性描述**: 用官方 Octokit SDK 抓取 GitHub 仓库元数据和 README 原文,作为 `scraper` 的默认实现
  - **方案参考**(必选):
    - [add.md §1.2 Scraper + Octokit 抽象](./add.md) — Scraper 抽象 + Octokit 默认实现
    - [add.md §1.2 Scraper — User-Agent gh-curio](./add.md) — M2-T5 修复
    - [prd.md §2 目标 — AddRepo 流程 < 30s](./prd.md) — 性能预算
  - **实现建议**(可选): `lib/github.ts` 集中 `fetchRepoMeta` / `fetchRepoReadme`;User-Agent 字符串 `gh-curio`(避免被识别为老 repo-mind);`RepoMeta` 类型源自 Zod schema
  - **DOD**(可选): 抓取 stars/forks/issues/pushedAt 等全部字段;README 完整文本(含 markdown);User-Agent 正确
  - **优化升级**:
  - **关联 UC**: UC-01-01 / UC-01-04

- [x] **IF-02-02** [P1]
  - **特性描述**: 把 GitHub API 返回的元数据本地缓存 7 天,避免频繁重复抓取触发 60/h 限速
  - **方案参考**(必选):
    - [add.md §1.2 Scraper + cache TTL](./add.md) — 7d TTL 策略
    - [prd.md §2 目标 K-3 数据正确性 + 节流](./prd.md) — 动机
  - **实现建议**(可选): `lib/cache.ts` 集中 TTL 缓存(`META_TTL_MS = 7d`);`info.json` mtime = 抓取时间真相;`getCachedRepoMeta()` 兜底(frontmatter readme 空时回退 on-disk JSON cache);过期主动 unlink
  - **DOD**(可选): 7 天内重复读命中 cache;过期自动 unlink;rate-limit 不触发
  - **优化升级**:
  - **关联 UC**: UC-01-04

- [x] **IF-02-03** [P2]
  - **特性描述**: 抽象 scraper 接口,优先调用用户的自定义 CLI scraper(`data/scraper.*`),缺省时回落到 Octokit;内存缓存用 LRU 控制容量
  - **方案参考**(必选):
    - [add.md §1.2 Scraper 抽象 + 用户自定义 CLI](./add.md) — 抽象 + 扩展接口
  - **实现建议**(可选): `lib/scraper.ts:runScraper` / `hasUserScraper` 优先 CLI(`data/scraper.*`);LRU Map-based 2000 条上限;过期与淘汰都要触发
  - **DOD**(可选): 用户自定义 CLI scraper 存在时被优先调用;否则回落到 Octokit;LRU 容量上限生效
  - **优化升级**:
  - **关联 UC**: UC-01-01

- [x] **IF-02-04** [P0]
  - **特性描述**: 检测到 GitHub 上仓库被改名(owner / name 变化)后,本地自动 mv 文件到新路径并同步更新 frontmatter 的 `slug` / `url` / `readme`
  - **方案参考**(必选):
    - [add.md §1.2 Scraper + rename detection](./add.md) — GitHub owner/name 变化检测
  - **实现建议**(可选): `lib/repo-store.ts:refreshMeta` 比对 GitHub 实际 owner/name vs 本地 slug;不一致则 `fs.rename` 到新位置 + 改 frontmatter;冲突(目标已存在)fallback 加 `<ts>` 后缀
  - **DOD**(可选): GitHub rename 后本地跟改名;frontmatter 同步;`fs.rename` 失败时回退
  - **优化升级**:
  - **关联 UC**: UC-01-04

- [x] **IF-02-05** [P3]
  - **特性描述**: HTTP 请求带上 `gh-curio` User-Agent,让 GitHub 后端识别为本工具(避免被识别为老的 repo-mind 工具)
  - **方案参考**(必选):
    - [add.md §1.2 Scraper — User-Agent](./add.md) — User-Agent 规范
  - **实现建议**(可选): `lib/github.ts` userAgent 字符串从 `repo-mind` 改为 `gh-curio`;M2-T5 修复历史默认值
  - **DOD**(可选): 所有外发 HTTP 请求 User-Agent = `gh-curio`;GitHub 后端按新工具计数
  - **优化升级**:
  - **关联 UC**: (无,配置细节)

- [x] **IF-02-06** [P2]
  - **特性描述**: 把 GitHub API 的 404 / 403 / 429 等错误响应转换为带类型的领域错误(`GitHubNotFoundError` / `GitHubRateLimitError`),供上层友好提示
  - **方案参考**(必选):
    - [add.md §7.X Error Handling — GitHub 错误分类](./add.md) — 错误领域化
    - [add.md §7.4 admin 鉴权 与 §7 Log sanitization](./add.md) — 错误脱敏出处
  - **实现建议**(可选): `fetchRepoMetaById` 404 → `GitHubNotFoundError`(含 `x-ratelimit-remaining` reset 兜底);403/429 → `GitHubRateLimitError`(无 reset header 兜底);错误消息走 `summarizeGitHubError(err)` 脱敏
  - **DOD**(可选): 上层 catch 能区分 NotFound / RateLimit;敏感信息(api key 等)不进入错误消息
  - **优化升级**:
  - **关联 UC**: UC-01-01 (404 兜底) / UC-01-04 (RateLimit 处理)

### IF-03: LLM 集成

- [x] **IF-03-01** [P1]
  - **特性描述**: 抽象 Anthropic + OpenAI 两个 vendor,主 vendor 瞬时失败时自动 fallback 到备 vendor;鉴权 / 解析错误不 fallback,避免掩盖真 bug
  - **方案参考**(必选):
    - [add.md §8.1 LLM 触发链 — vendor 抽象与 fallback](./add.md) — 抽象 + 触发条件
    - [prd.md §4 用户场景 — 高可用 LLM 调用](./prd.md) — 动机
  - **实现建议**(可选): `lib/llm-provider.ts:LlmProvider` 抽象;`AnthropicProvider` + `OpenAiProvider` + `FallbackLlmProvider` 组合;SDK `maxRetries: 5` 指数退避(429/5xx);fallback 触发条件 = **仅** HTTP 5xx / 429 / `ECONNRESET` / `ETIMEDOUT` / `fetch failed`(鉴权 401/403、context 413、parse 失败直接抛);`CURIO_FALLBACK_MODEL=disabled` 显式关
  - **DOD**(可选): 主 vendor 瞬时失败自动 fallback 到备;鉴权 / parse 失败不掩盖(直接抛);enabled 前提 = `OPENAI_API_KEY` 已设 + 主 vendor 不是 openai
  - **优化升级**:
  - **关联 UC**: UC-04-01 / UC-04-02

- [x] **IF-03-02** [P0]
  - **特性描述**: LLM 输出强制走 JSON Schema enum + Zod 二次校验，标签 slug 必须在闭集 taxonomy 内，防止"幻觉标签"污染 taxonomy。
  - **实现细节**:
    - `lib/ai-schemas.ts` Zod schema：tag slug + dimension + confidence [0,1] + rationale < 280 char
    - LLM 输出强制 enum：tag slug 必须在 taxonomy 内；dimension ∈ {shape, modality, task, domain-app}
    - confidence < 0.6 → 标 `needsReview=true`

- [x] **IF-03-03** [P2]
  - **特性描述**: 当 taxonomy 大于 80 tag 或 README 超长时按比例抽样 / 截断,控制单次 LLM 调用 prompt 的 token 数
  - **方案参考**(必选):
    - [add.md §8.3 Token 经济 — 抽样 + 截断策略](./add.md) — Token 控制策略
  - **实现建议**(可选): `lib/llm.ts:taxonomyForPrompt` 按 dim 比例均匀抽样,超出 80 tag 标 `taxonomyTruncated: true` 进日志;README smart-truncate `README_MAX_CHARS = 4000`,超长末尾加 `README_TRUNCATED_MARKER`
  - **DOD**(可选): taxonomy > 80 tag 自动抽样;README > 4000 char 截断;抽样 / 截断日志可查
  - **优化升级**:
  - **关联 UC**: UC-01-01 (输入调控)

- [x] **IF-03-04** [P3]
  - **特性描述**: 累计每月 LLM token 用量与 cache 命中率,原子写入 JSON 文件,settings 页可查
  - **方案参考**(必选):
    - [add.md §8.3 Token 经济 — 累计与监控](./add.md) — 累计策略
    - [prd.md §2 目标 — 成本可观察](./prd.md) — 动机
  - **实现建议**(可选): `lib/llm-stats.ts` 累计 input/output/cacheRead/cacheWrite 到 `$USER_ROOT/.llm-stats.json`;`recordUsage(model, usage)` 仅成功路径调用;`cacheHitRate = cacheRead / (cacheRead + input)`,分母为 0 时返回 0;tmp + rename 原子写
  - **DOD**(可选): token 用量按 month 聚合;cache 命中率可查;settings 页可见
  - **优化升级**:
  - **关联 UC**: UC-04-04

- [x] **IF-03-05** [P1]
  - **特性描述**: 把硬编码在源码里的 prompt 抽到独立目录,支持版本控制 + golden set 评测,让 prompt 迭代不再依赖 PR review 主观判断
  - **方案参考**(必选):
    - [add.md §8.2 提示工程位置图 v2 — v1 vs v2 对比](./add.md) — 版本化 ADR
    - [add.md §10 毛病 2 — prompt 源码字面值无版本 / A/B 基础设施](./add.md) — WHY
  - **实现建议**(可选): `SYSTEM_PROMPT` 从 `lib/llm.ts:519` 抽到 `lib/prompts/system.v1.md` / `v2.md`;`buildUserPrompt` 抽到 `lib/prompts/user.ts`;golden set `(input, expected_tags)` for N 对装 `lib/prompts/__tests__/golden/`;`pnpm eval-prompts` 跑评测 + 输出 pass rate
  - **DOD**(可选): prompt 不再硬编码在源码;golden set pass rate 可查;`v1` → `v2` 是显式版本切换
  - **优化升级**:
  - **关联 UC**: UC-04-01 (prompt 迭代基础)

- [x] **IF-03-06** [P2]
  - **特性描述**: 从 `~/.claude/settings.json` / `~/.codex/config.toml` 自动发现 API key + base URL,简化多 vendor 切换的环境配置
  - **方案参考**(必选):
    - [add.md §8.0 上下文 — 多 vendor 配置发现](./add.md) — 配置来源
  - **实现建议**(可选): `lib/llm-config.ts:loadClaudeConfig` / `loadCodexConfig` 读 ~/.claude/settings.json + ~/.codex/config.toml;`CURIO_LLM_MODEL` 走前缀 `anthropic:<m>` / `openai:<m>` / `openai:<codex>:<m>`;`ANTHROPIC_AUTH_TOKEN` 作 alias of `ANTHROPIC_API_KEY`
  - **DOD**(可选): vendor API key 自动发现(无 env 时 fallback ~/.claude/settings.json);model prefix 切换生效;alias 解析
  - **优化升级**:
  - **关联 UC**: UC-01-01
    - `BUB_MODEL` legacy alias（保留 chat-agent 分支）

- [ ] **IF-03-08** [P3] / LLM 月度花费预算超限告警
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
  - **特性描述**: 用 `globalThis` 缓存 SDK 客户端实例,配合 `module.hot.dispose` 主动失效,避免 HMR 重复创建 SDK 客户端(导致连接泄漏 / 配置漂移)
  - **方案参考**(必选):
    - [add.md §3.3 / §4.2 — HMR-stable SDK 缓存](./add.md) — 缓存策略
  - **实现建议**(可选): `lib/llm-provider.ts:getProvider()` 用 `globalThis` 缓存(`globalThis.__llmProvider`);`module.hot.dispose` 主动失效(释放旧引用);HMR 不会泄漏旧客户端
  - **DOD**(可选): HMR 多次触发不创建新 SDK 实例;dispose 回调清理引用
  - **优化升级**:
  - **关联 UC**: UC-04-01 (LLM 频繁调用基础)

- [x] **IF-04-02** [P2]
  - **特性描述**: 手写 LRU 控制 scraper 内存缓存和 listRepos 缓存大小,防止大库场景下内存无限增长
  - **方案参考**(必选):
    - [add.md §4.2 并发 / cache — LRU 策略](./add.md) — LRU 设计
    - [prd.md §2 目标 K-4 1000+ repos 流畅](./prd.md) — 动机
  - **实现建议**(可选): `lib/lru.ts` 手写 Map-based LRU(`get` + `set` + 删除最旧);`scraper.memCache` + `listRepos` 缓存都走 LRU(2000 条上限);过期 + 淘汰都触发
  - **DOD**(可选): 大库场景下 memCache 不无限增长;LRU 命中率 > 80% 在典型工作流;淘汰语义正确
  - **优化升级**:
  - **关联 UC**: UC-01-01

- [x] **IF-04-03** [P2]
  - **特性描述**: `listRepos()` 加 5s TTL + 全局 LRU 缓存,写操作时主动失效,平衡列表读取性能与数据一致性
  - **方案参考**(必选):
    - [add.md §4.2 cache + 写后失效](./add.md) — 缓存 + 失效模式
    - [prd.md §2 目标 K-1 列表 < 100ms](./prd.md) — 性能预算
  - **实现建议**(可选): `listRepos()` 5s TTL + 全局 LRU;upsert / patch / delete / refresh 写路径显式失效缓存;读路径 cold start < 100ms
  - **DOD**(可选): TTL 5s 内命中缓存;写操作后下一次读拿新数据;冷启动 < 100ms(K-1)
  - **优化升级**:
  - **关联 UC**: UC-01-01 (主列表接口)

- [x] **IF-04-04** [P1]
  - **特性描述**: 列表页用 TanStack Table virtualizer,1000+ repos 也能流畅滚动
  - **方案参考**(必选):
    - [add.md §3.2 技术栈 — TanStack Table virtualizer](./add.md) — 引入出处
    - [prd.md §2 目标 K-4 1000+ repos 流畅](./add.md) — 性能预算
  - **实现建议**(可选): TanStack Table virtualizer 仅渲可视区行;`components/repo-list-table.tsx` 启用;不改变列表数据模型
  - **DOD**(可选): 1000+ repos 滚动 < 16ms/frame;DOM 仅渲 ~30 行可视区
  - **优化升级**:
  - **关联 UC**: UC-01-02 (列表视图) / UC-05-03

- [x] **IF-04-05** [P2]
  - **特性描述**: 详情页用 RSC streaming + Suspense,骨架先到再流式填 README / 笔记,首屏体感更快
  - **方案参考**(必选):
    - [add.md §4.1 关键链路 — 详情页骨架优先](./add.md) — RSC streaming 入口
    - [add.md §6.X 详情页布局 — Suspense](./add.md) — Suspense 包裹
  - **实现建议**(可选): `app/repos/[...slug]/page.tsx` 先返回 layout,再流式填 README / 笔记;RSC streaming + `<Suspense>` 包裹
  - **DOD**(可选): 详情页 layout 首到(无白屏);README 后流式补;笔记独立 Suspense
  - **优化升级**:
  - **关联 UC**: UC-01-03

- [x] **IF-04-06** [P1]
  - **特性描述**: tag chip 鼠标悬停显示 rationale tooltip(≤ 280 字符 + confidence %),用于"AI 建议"标记的 tag 让用户点之前先看为什么建议
  - **方案参考**(必选):
    - [add.md §6.4 TagEditor — hover 显示 rationale](./add.md) — UI 入口
    - [prd.md §4 用户场景 — AI 建议决策](./prd.md) — 动机
  - **实现建议**(可选): 选 `@radix-ui/react-tooltip`(a11y 完整) 或手写 HoverCard(更小);hover 300ms 触发延迟防误触;适配 `tag-chip.tsx` 的 `suggested` prop;content 来自 `data-llm-rationale` + `data-llm-confidence`
  - **DOD**(可选): hover 显示 ≤ 280 字符 rationale + confidence %;ESC 关闭;键盘可达;非 AI 建议 chip 不显示
  - **优化升级**:
  - **关联 UC**: UC-04-03

- [x] **IF-04-10** [P1]
  - **特性描述**: `$USER_ROOT/taxonomy.yml` 加载器,与系统默认 `data/taxonomy.yml` 合并;两者任一 mtime 变化都让内存缓存失效(UC-04-07 后端支撑)
  - **方案参考**(必选):
    - [add.md §DA-18 用户 taxonomy 覆盖](./add.md) — ADR
    - [add.md §7 / §DA-20~21 taxonomy 4 维锚定](./add.md) — 合并语义
  - **实现建议**(可选): `lib/taxonomy.ts:userTaxonomyAbsolutePath()` 解析路径(`getUserRoot()` 复用);`loadTaxonomy()` 先 system → 再 user(无则空) → `mergeTaxonomy()` → Zod 校验 → mtime 双源缓存 key;user 文件不存在静默跳过;解析失败抛错带路径
  - **DOD**(可选): 改任一文件缓存都失效;user 不存在不报错;解析失败报错带 path
  - **优化升级**:
  - **关联 UC**: UC-04-07

- [x] **IF-04-11** [P1]
  - **特性描述**: taxonomy 合并策略 —— 同名 slug 覆盖 + `disabledDeps` 列表过滤 + dependencies 全量补充(IF-04-10 内部使用)
  - **方案参考**(必选):
    - [add.md §DA-18 用户 taxonomy 覆盖 — 合并策略](./add.md) — 合并语义
  - **实现建议**(可选): `lib/taxonomy.ts:mergeTaxonomy(system, user)` 纯函数;tag 合并 = `dimension+slug` 同名 user 覆盖 system + 不同追加;dimension union;dependency 用 `hash(rule.when)` 去重 + user `disabledDeps` hash 集剔除 system;暴露 `hashDependencyWhen(when)` 工具 + `pnpm hash-dep` CLI
  - **DOD**(可选): 同名 slug user 覆盖 system;不同名追加;disabledDeps 生效;空 user 不破坏 system
  - **优化升级**:
  - **关联 UC**: UC-04-07

- [x] **IF-04-12** [P1]
  - **特性描述**: `applyLlmTop1()` 纯函数 —— 接受 `SuggestResult` + `TagBuckets` 现状(可能为空),返回每个 dim 合并后的 `TagBuckets`(人优先,只在空 dim 上 apply LLM top1)。UC-04-08 后端支撑
  - **方案参考**(必选):
    - [add.md §8.1 LLM 触发链 — 写回策略人优先](./add.md) — 人优先原则
    - [add.md §DA-19 AI top-1 自动入库 ADR](./add.md) — ADR
  - **实现建议**(可选): `lib/llm-apply.ts:applyLlmTop1(suggestions, currentBuckets): TagBuckets` 纯函数;遍历 4 dim,`currentBuckets[dim]` 已有 → 跳过(人优先);否则取该 dim 最高 confidence slug;`hiddenDims` 跳过;空 / 全已选正常返回
  - **DOD**(可选): 人已选 dim 不被覆盖;hidden dim 不 apply;纯函数可单测 4 dim × 各场景矩阵
  - **优化升级**:
  - **关联 UC**: UC-04-08

### IF-05: 错误处理

- [x] **IF-05-01** [P2]
  - **特性描述**: 路由级 + 根级双层 error boundary,防止未捕获错误导致白屏;错误同时落到 stderr JSON 便于排查
  - **方案参考**(必选):
    - [add.md §6 / Error Handling](./add.md) — 错误处理双层 ADR
  - **实现建议**(可选): `app/error.tsx` 路由级;`app/global-error.tsx` 根级(捕获 layout 错误);stderr JSON 日志
  - **DOD**(可选): UI 不白屏(显示"出错了 + 操作建议");stderr 日志含 trace_id;开发模式显示 stack
  - **优化升级**:
  - **关联 UC**: (无,基础设施)

- [x] **IF-05-02** [P1]
  - **特性描述**: 把 SDK 原始错误统一映射为 `LlmUserError`,UI 显示友好中文消息而非英文 stack trace
  - **方案参考**(必选):
    - [add.md §7 / §8 Error Handling — LlmUserError 架构](./add.md) — 友好映射出处
    - [prd.md §4 用户场景 — 中文错误](./prd.md) — 动机
  - **实现建议**(可选): `lib/friendly-error.ts` 集中映射;server action throw `LlmUserError`;覆盖 鉴权 / 404 / 网络 / context 过长 / parse 失败
  - **DOD**(可选): UI 看到中文消息 + 行动建议(重试 / 检查 API key 等);dev 日志含 SDK 原 stack
  - **优化升级**:
  - **关联 UC**: UC-04-05

- [x] **IF-05-03** [P2]
  - **特性描述**: GitHub / LLM 错误按类型分类(`GitHubNotFoundError` / `GitHubRateLimitError` / `AuthError` 等),server action 按类型返回不同用户提示
  - **方案参考**(必选):
    - [add.md §7 / §8 错误类型 — 领域错误分类](./add.md) — 类型化错误
  - **实现建议**(可选): 错误类型枚举清晰(server action catch 按类型分发友好提示);单测:类型 → 文案映射
  - **DOD**(可选): 不同错误类型不同用户提示;SDK 原 stack 走 stderr 不进 UI
  - **优化升级**:
  - **关联 UC**: UC-04-05

### IF-06: 日志与可观测性

- [x] **IF-06-01** [P2]
  - **特性描述**: 用 pino 统一结构化 JSON 日志输出,自动注入 trace_id / span_id,便于 ELK / Datadog 等聚合工具消费
  - **方案参考**(必选):
    - [add.md §6 日志与可观测性 — pino 结构化日志](./add.md) — pino 选型
    - [prd.md §4 用户场景 — 可观测性](./prd.md) — 动机
  - **实现建议**(可选): `lib/logger.ts` 统一 pino;JSON 输出 + 注入 `trace_id` / `span_id` + `sanitizeForLog` 过敏感;`CURIO_LOG_LEVEL` 控级别(默认 info);路由走 `process.stderr.write` 兼容单测
  - **DOD**(可选): 日志 JSON 含 trace_id;敏感字段(api key / token)脱敏;级别可控
  - **优化升级**:
  - **关联 UC**: (无,基础设施)

- [x] **IF-06-02** [P2]
  - **特性描述**: 最小 W3C trace-context tracer,让日志和后续 OTLP exporter 共享同一根 trace
  - **方案参考**(必选):
    - [add.md §6.2 W3C trace-context tracer](./add.md) — tracer 选型
  - **实现建议**(可选): `lib/tracer.ts` 自实现 W3C;`startActiveSpan` + `traceparent` header 传播;不依赖 OTLP SDK(避免直接耦合)
  - **DOD**(可选): 同一请求产生同一 trace_id;log 与未来 OTLP 都挂得上
  - **优化升级**:
  - **关联 UC**: (无,基础设施)

- [x] **IF-06-03** [P3]
  - **特性描述**: 应用本身不发 OTLP,由 OTel Collector / Datadog Agent 通过 stdout 日志里的 trace 字段 join trace,避免直接耦合 OTLP SDK
  - **方案参考**(必选):
    - [add.md §6.3 OTLP / Datadog Agent — 应用不发 OTLP,侧链 join](./add.md) — 集成边界
  - **实现建议**(可选): 应用发 JSON 日志(trace_id / span_id 字段);OTel Collector / Datadog Agent 侧 join;不直接耦合 OTLP SDK(包大小 / 升级风险);client side error boundary + 服务侧 pino 双写
  - **DOD**(可选): 应用体积不增;trace 关联只依赖日志;Agent 集成简单
  - **优化升级**:
  - **关联 UC**: (无,基础设施)

- [x] **IF-06-04** [P2]
  - **特性描述**: 每次 LLM 调用写一条结构化日志(含 model / status / durationMs / cache_hit),并替换各模块裸 `console.warn` 走 pino,统一日志输出
  - **方案参考**(必选):
    - [add.md §6 / §IF-03-07 LLM 调用日志](./add.md) — 结构化 LLM 调用日志
  - **实现建议**(可选): `lib/llm.ts:logLlmCall` + `lib/llm-provider.ts:logFallbackTriggered` 走 pino;JSON line 字段 ts / model / status / durationMs / cache_hit 不变(兼容单测);`CURIO_LLM_LOG=silent` 关 per-call JSON;替换 5 个模块的裸 `console.warn` 走 pino child logger
  - **DOD**(可选): LLM 每次调用日志含 model / status / durationMs / cache_hit;5 个模块 console.warn 全替换;CURIO_LLM_LOG=silent 生效
  - **优化升级**:
  - **关联 UC**: (无,基础设施)

- [ ] **IF-06-05** [P3] / Sentry 错误聚合上报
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
  - **特性描述**: 自动抹掉日志中的 GitHub PAT / OpenAI & Anthropic `sk-…` / Authorization / Bearer / api_key 等敏感字段,防止凭证意外落盘
  - **方案参考**(必选):
    - [add.md §7.1 / §7 / §IF-06 日志脱敏 — sanitize patterns](./add.md) — 脱敏 pattern 表
    - [prd.md §2 目标 — 凭证安全](./prd.md) — 动机
  - **实现建议**(可选): `lib/log-sanitizer.ts:sanitize(s)` 抹掉 GitHub PAT 前缀(ghp_/gho_/ghs_/ghu_/ghr_/github_pat_)/ OpenAI & Anthropic sk-… / Authorization: … / Bearer … / api_key= / token= / "apiKey":"…" 等键值对;嵌套 record 递归 + 不破坏正常文本
  - **DOD**(可选): log 写入无凭证泄漏(单测覆盖所有 pattern + 嵌套 + 正常文本)
  - **优化升级**:
  - **关联 UC**: (无,基础设施)

- [x] **IF-07-02** [P2]
  - **特性描述**: `/admin` 登录失败次数过多时按 IP 冷却,防止字典攻击单密码 admin
  - **方案参考**(必选):
    - [add.md §7.4 admin 鉴权 — brute force 防护](./add.md) — 限速规则
  - **实现建议**(可选): `lib/admin-token.ts:checkBruteForce` 同 IP sliding window 5 次 / 5min → 15min 冷却;失败 / 成功 attempt 走 pino
  - **DOD**(可选): 5 次失败后该 IP 登录被拒 15 分钟;attempt 日志可查
  - **优化升级**:
  - **关联 UC**: UC-09-03

- [x] **IF-07-03** [P1]
  - **特性描述**: 用 HMAC 签名 admin cookie(httpOnly + Secure + SameSite=Lax + 24h 过期),避免 client-side bypass 与伪造;Edge + Node 共享同一鉴权逻辑避免 `node:crypto` 进 Edge bundle
  - **方案参考**(必选):
    - [add.md §7.4 admin 鉴权 — HMAC 签名 cookie](./add.md) — cookie 机制
  - **实现建议**(可选): `lib/admin-auth.ts:decideAdminAuth` Edge + Node 双实现共享逻辑(避免 `node:crypto` 进 Edge bundle);`COOKIE_MAX_AGE_MS = 24h`;`middleware.ts` matcher `/admin/:path*` + `/api/admin/:path*`;失败 / 过期清 cookie + 跳 `/admin/login`
  - **DOD**(可选): cookie 24h 过期;Edge 端可验签(无 node:crypto);失败 / 过期清 cookie
  - **优化升级**:
  - **关联 UC**: UC-09-01

- [x] **IF-07-04** [P1]
  - **特性描述**: 每个写操作 server action 在入口校验 uiVisibility 矩阵,越权抛 `PermissionDeniedError`;即使 client 直接 fetch 也无法 bypass UI 控制
  - **方案参考**(必选):
    - [add.md §7.4 admin 鉴权 — server action 守卫](./add.md) — server action 守卫模式
    - [prd.md §2 目标 — 越权不可行](./prd.md) — 动机
  - **实现建议**(可选): 6 个写操作 server action 入口校验对应 uiVisibility boolean;越权时抛 `PermissionDeniedError`(业务码 `PERMISSION_DENIED`);client 直接 fetch 也无法 bypass
  - **DOD**(可选): 6 个写 action 各自有 true / false 双 case 单测;越权不调底层 store
  - **优化升级**:
  - **关联 UC**: UC-09-02

- [ ] **IF-07-05** [P3] / 通用令牌桶 Rate limit 中间件
  - **特性描述**: 通用令牌桶 Rate limit 中间件,保护 `/admin*` 与 `/api/*` 写端点不被高频请求刷爆(区别于 IF-07-02 仅 admin 登录限速)
  - **方案参考**(必选):
    - [add.md §7.4 / §DA-12 通用 Rate limit 入口](./add.md) — 令牌桶 + 内存版决策
  - **实现建议**(可选): `lib/rate-limit.ts` 手写令牌桶(LRU Map,key=IP+endpoint,value={tokens, lastRefill});无第三方依赖;内存版(单进程 Next.js,不引入 Redis);`middleware.ts` 拦截 `/admin/:path*` + `/api/admin/:path*` + `/api/repos/:path*` 写端点;默认 3 档限速(login 5/5min,admin 30/min,repos 10/min);超限返 429 + Retry-After + 中文提示
  - **DOD**(可选): 端点超限返 429 + 中文消息;`/admin/login` 仍走 IF-07-02 自身限速;attempt 日志可查
  - **优化升级**:
  - **关联 UC**: UC-09-03

### IF-08: 工程化与质量门禁

- [x] **IF-08-01** [P1]
  - **特性描述**: 统一 ESLint + Prettier + EditorConfig 配置,编辑器即时提示 + 自动格式化代码风格
  - **方案参考**(必选):
    - [add.md §3.2 / §IF-08 — 工程化与质量门禁](./add.md) — ESLint + Prettier + EditorConfig 配套
  - **实现建议**(可选): `.eslintrc.json` 启用 `next/core-web-vitals` + `next/typescript`;`.prettierrc` 与 ESLint 无冲突;`.editorconfig` 统一缩进 2 空格 / LF / UTF-8;`next.config.mjs` 禁 build 时 lint(M1 旧债未清,独立 CI 步骤)
  - **DOD**(可选): 编辑器保存即格式化;`pnpm lint` 通过;风格一致
  - **优化升级**:
  - **关联 UC**: (无,工程基础)

- [x] **IF-08-02** [P1]
  - **特性描述**: CI 在 PR 合并前自动跑 typecheck + test + lint + dependency audit,作为质量门禁
  - **方案参考**(必选):
    - [add.md §3.2 / §IF-08 — CI 质量门禁](./add.md) — CI 步骤
  - **实现建议**(可选): `.github/workflows/test.yml` 跑 `pnpm typecheck` + `pnpm test` + `pnpm lint` + `pnpm audit --prod --audit-level=moderate`;Node 20 + pnpm 9.x;缓存 `~/.local/share/pnpm/store`
  - **DOD**(可选): PR 触发 CI;audit fail-on-moderate;缓存命中加速
  - **优化升级**:
  - **关联 UC**: (无,工程基础)

- [x] **IF-08-03** [P2]
  - **特性描述**: Dependabot 自动周更 patch / minor 依赖,major 升级留单独 PR
  - **方案参考**(必选):
    - [add.md §3.2 / §IF-08 — Dependabot 配置](./add.md) — dependabot.yml
  - **实现建议**(可选): `.github/dependabot.yml` 周一(Asia/Shanghai 09:00)开 PR;major 升级留单独 PR(避免混 PR);patch / minor 自动 group
  - **DOD**(可选): 周一自动开 PR;major 单独 PR 不与 patch 混
  - **优化升级**:
  - **关联 UC**: (无,工程基础)

- [x] **IF-08-04** [P2]
  - **特性描述**: 用 pnpm 9.x 锁文件管理依赖,CI 用 `--frozen-lockfile` 确保 lockfile 与本地一致
  - **方案参考**(必选):
    - [add.md §3.2 — pnpm 9.x 锁文件策略](./add.md) — 选型
  - **实现建议**(可选): `package.json` `packageManager: "pnpm@9.15.0"`;CI `pnpm install --frozen-lockfile`
  - **DOD**(可选): lockfile 在 CI 锁住;本地与 CI 一致
  - **优化升级**:
  - **关联 UC**: (无,工程基础)

- [ ] **IF-08-05** [P3] / 官方 Dockerfile + docker-compose 一键部署
  - **特性描述**: 提供官方 Dockerfile + docker-compose.yml,实现一条命令启动 gh-curio,降低部署门槛(免去 Node ≥ 20 / pnpm 9.x / 端口 / $USER_ROOT 挂载等手动配置)
  - **方案参考**(必选):
    - [add.md §5.1 部署拓扑 — Docker 单机自托管](./add.md) — 部署形态
  - **实现建议**(可选): 多阶段构建 `deps` → `builder` → `runner`(复制 `.next/standalone` + `public/`, < 200MB);基础镜像 `node:20-bookworm-slim`;端口 3636;`$USER_ROOT` 走 volume 挂载 `./gh-curio-data:/home/node/.gh-curio`;env `CURIO_ADMIN_TOKEN` / `CURIO_USER_DIR` / `ANTHROPIC_API_KEY` 注入;HEALTHCHECK + CI smoke test
  - **DOD**(可选): `docker compose up` 一键启动;< 200MB 镜像;数据持久化跨容器重启;CI smoke test 不腐
  - **优化升级**:
  - **关联 UC**: (无,部署基础)

### IF-09: 测试

- [x] **IF-09-01** [P1]
  - **特性描述**: 每个 lib 模块对应一个 `.test.ts`,覆盖核心逻辑;测试用 tmpdir 隔离,不污染真实 `~/.gh-curio`
  - **方案参考**(必选):
    - [add.md §3.2 — vitest 选型 + tmpdir 隔离](./add.md) — 测试基础
  - **实现建议**(可选): `vitest.config.ts` 默认 node;`// @vitest-environment jsdom` 标注 client 测;`pool: 'forks'` 隔离;`setRoot(tmpdir)` 切根;LLM 测 `vi.mock`;时间测 `vi.useFakeTimers`
  - **DOD**(可选): 单测覆盖核心 lib;tmpdir 不污染真实 `~/.gh-curio`;CI 通过
  - **优化升级**:
  - **关联 UC**: (无,工程基础)

- [x] **IF-09-02** [P2]
  - **特性描述**: 用 Playwright 覆盖核心 add → edit → delete → restore 流程的真浏览器 E2E 测试
  - **方案参考**(必选):
    - [add.md §3.2 — Playwright E2E 选型](./add.md) — 选型
  - **实现建议**(可选): `playwright.config.ts` port 3636 / timeout 90s / workers 1;`globalSetup` 装 scraper stub + tmp `CURIO_USER_DIR`;`webServer.command: 'pnpm dev'`
  - **DOD**(可选): E2E 跑通 add / edit / delete / restore 全链路;CI 集成
  - **优化升级**:
  - **关联 UC**: UC-01-01 / UC-01-04 / UC-01-05 / UC-08-01

- [x] **IF-09-03** [P2]
  - **特性描述**: 用 @testing-library/react 覆盖关键 client component(note-editor / tag-editor / re-suggest-button),断言 DOM + 行为
  - **方案参考**(必选):
    - [add.md §3.2 — @testing-library/react + jsdom 选型](./add.md) — 选型
  - **实现建议**(可选): `components/__tests__/*.test.tsx` + jsdom env;tag-editor 断言 `data-llm-suggested` / `data-llm-rationale`;re-suggest-button 端到端
  - **DOD**(可选): 关键 client component DOM + 行为测试覆盖;CI 通过
  - **优化升级**:
  - **关联 UC**: UC-04-01 / UC-04-02

- [x] **IF-09-04** [P1]
  - **特性描述**: 每个 server action 配 uiVisibility=true/false 两种 case 测试,覆盖权限拒绝路径
  - **方案参考**(必选):
    - [add.md §7.4 — server action 守卫 + 测试双 case](./add.md) — 测试覆盖要求
  - **实现建议**(可选): `server/actions/__tests__/*.test.ts` 每个 server action 配 true / false 双 case;越权时抛 `PermissionDeniedError` + 不调底层 store
  - **DOD**(可选): 6 个写 action 各自 true / false 双 case 通过
  - **优化升级**:
  - **关联 UC**: UC-09-02

- [ ] **IF-09-05** [P3] / Playwright 视觉回归测试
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

- [ ] **IF-09-06** [P3] / lighthouse-ci 性能基准测试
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
  - **特性描述**: 列表表格视图用 TanStack Table 渲染,支持排序 / 虚拟滚动 / 列钉选
  - **方案参考**(必选):
    - [add.md §3.2 — TanStack Table 选型](./add.md) — 选型
  - **实现建议**(可选): `@tanstack/react-table ^8.20`;`components/repo-list-table.tsx` 表格视图;虚拟滚动接 IF-04-04
  - **DOD**(可选): 列表表格支持排序 + 列钉选 + 1000+ repos 流畅
  - **优化升级**:
  - **关联 UC**: UC-01-02 / UC-05-03

- [x] **IF-10-02** [P2]
  - **特性描述**: 客户端用 MiniSearch 索引 title / description / body,支持模糊全文搜索(v1 < 5k repos 够用,免服务端索引)
  - **方案参考**(必选):
    - [add.md §3.2 — MiniSearch 客户端搜索](./add.md) — 选型
  - **实现建议**(可选): `minisearch ^7.2` 客户端索引;`title + description + body` 三字段;增量更新 hook
  - **DOD**(可选): 模糊关键词匹配 < 100ms;无服务端 roundtrip
  - **优化升级**:
  - **关联 UC**: UC-05-01

- [x] **IF-10-03** [P3]
  - **特性描述**: 统一用 lucide-react 替代 react-icons,tree-shakable 减小包体积
  - **方案参考**(必选):
    - [add.md §3.2 — lucide-react 选型](./add.md) — 选型
  - **实现建议**(可选): `lucide-react ^0.469`;tree-shakable
  - **DOD**(可选): 包体积减小;icon 一致
  - **优化升级**:
  - **关联 UC**: (无,工程基础)

- [ ] **IF-10-04** [P3] / Tiptap 富文本笔记编辑器
  - **特性描述**: 用 Tiptap(或 Lexical)替换 react-markdown 作为笔记编辑器,提供富文本(WYSIWYG)体验,同时保持存储仍是 Markdown 文本
  - **方案参考**(必选):
    - [add.md §3.2 — Tiptap / Lexical 选型对比](./add.md) — 选型
  - **实现建议**(可选): `@tiptap/react ^2`(ProseMirror 内核,扩展多);`components/note-editor-rich.tsx` Markdown ↔ ProseMirror JSON 双向序列化;**存储仍 `repos/<slug>/notes.md` body**(git diff 友好不变);与 react-markdown 编辑器并存(`editor: 'plain' | 'rich'` config 切换)
  - **DOD**(可选): rich 编辑器可与 plain 切换;round-trip Markdown 不变;特殊字符不损坏;`repos/<slug>/notes.md` 仍是 Markdown 字符串
  - **优化升级**:
  - **关联 UC**: (无)

- [x] **IF-10-05** [P2]
  - **特性描述**: 笔记预览的脑图视图组件,基于 markmap 将 markdown 标题层级自动展开为可缩放节点树
  - **方案参考**(必选):
    - [add.md §3.2 — markmap-view + markmap-lib 选型](./add.md) — 选型
  - **实现建议**(可选): `markmap-view ^0.16` + `markmap-lib ^0.16`;`components/note-mindmap.tsx` client component;`Transformer` 转 `INode` 树后 `Markmap.create` 挂载;body ≥ 5KB debounce 200ms
  - **DOD**(可选): 脑图按 markdown 标题层级正确展开;debounce 防频繁重渲染;jsdom 测覆盖空 / 仅标题 / 代码块 / 表格 / 大文档
  - **优化升级**:
  - **关联 UC**: UC-03-04

- [x] **IF-10-06** [P2]
  - **特性描述**: 客户端 `LocaleProvider`(React Context)+ `useLocale()` hook,订阅当前 locale,所有调用 `t('key')` 的组件通过 hook 触发 re-render
  - **方案参考**(必选):
    - [add.md §3.2 — 自写 locale provider 不引 next-intl](./add.md) — 自写决策
  - **实现建议**(可选): `components/locale-provider.tsx` 挂 root layout;`useLocale()` 返回 `{locale, t, setLocale}`;`t(key)` 查 `messages[locale][key]`,缺失 warn + fallback zh;server 端独立 `lib/locale.ts:readLocale()`
  - **DOD**(可选): 切 locale 触发 re-render;缺失 key 显式 warn;不引 next-intl / react-intl
  - **优化升级**:
  - **关联 UC**: UC-07-05 / UC-07-06

- [x] **IF-10-07** [P2]
  - **特性描述**: locale 持久化到 `$USER_ROOT/config.json`,server 首屏直接读到目标 locale 渲染(无 hydrate 闪烁)
  - **方案参考**(必选):
    - [add.md §DA-14 locale 持久化决策](./add.md) — 决策 ADR
  - **实现建议**(可选): `data/config.json` 加 `locale?: 'zh' | 'en'` 字段;`lib/locale.ts:readLocale()` server-only(走 config.json 读);`setLocaleAction` server action 走 `atomicWrite` + `withFileLock`;不读 `Accept-Language`(默认 zh);`server-only` import
  - **DOD**(可选): server 首屏即按目标 locale 渲染(无 hydrate 闪烁);config.json 跨设备同步;写失败回滚
  - **优化升级**:
  - **关联 UC**: UC-07-05 / UC-07-06

### IF-11: Tag 维度依赖

> 支撑 UC-10-01 / UC-10-02 / UC-10-03 的底层能力:依赖规则 yaml schema + 加载器 + LLM 注入。

- [x] **IF-11-01** [P0]
  - **特性描述**: TagEditor / 列表筛选按依赖规则动态显示/隐藏维度编辑区(灰显占位 + tooltip),列表列同步
  - **方案参考**(必选):
    - [add.md §DA-16 taxonomy 依赖规则 + 灰显 UI](./add.md) — UI 入口
    - [prd.md §4 用户场景 — 依赖感知 UI](./prd.md) — 动机
  - **实现建议**(可选): `lib/tag-dependencies.ts` 加载 + 纯函数;`components/hooks/use-tag-dependencies.ts` hook;`tag-editor.tsx` 灰显 + tooltip;`repo-list-table.tsx` columnVisibility 隐藏;`repo-filter.tsx` 同步;占位允许看历史不允许新增
  - **DOD**(可选): 当前 shape = lib 时 modality 编辑区灰显 + tooltip;列表列同步;UI 渲染正确
  - **优化升级**:
  - **关联 UC**: UC-10-01 / UC-10-02 / UC-10-03

- [x] **IF-11-02** [P0]
  - **特性描述**: LLM `suggestTags` 提示词注入依赖规则(必填 + 禁填清单),Zod 二次校验(DA-7)兜底拒绝违例 tag
  - **方案参考**(必选):
    - [add.md §8.1 / §DA-7 + §DA-16 LLM 注入依赖规则](./add.md) — 注入格式
    - [prd.md §2 目标 — 阻止幻觉 tag](./prd.md) — 动机
  - **实现建议**(可选): `lib/llm.ts:buildSuggestInput` 调 `getRequiredDims(shape)` + `getHiddenDims(shape)` 注入 system prompt 末尾;格式 `Constraints: dim=X is HIDDEN when ...`;Zod 二次校验硬拒
  - **DOD**(可选): LLM 不返回违例 tag(或违例被 Zod 拒 + warn);依赖规则进 prompt;单测覆盖
  - **优化升级**:
  - **关联 UC**: UC-10-03

### IF-12: 批量添加解析与异步

> 支撑 UC-12-01 / UC-12-02 的底层能力:多 URL 文本解析器 + LLM 打标 fire-and-forget + server action 批添加。

- [x] **IF-12-01** [P0]
  - **特性描述**: 多 URL 文本解析器(纯函数),前后端复用,支持多种分隔符混用
  - **方案参考**(必选):
    - [add.md §DA-17 批量添加 — 输入解析](./add.md) — 解析器决策
  - **实现建议**(可选): `lib/repo-input-parser.ts` 纯函数 `parseRepoUrls(text): ParseResult`;分隔符 `,` `;` `\` 空格 `\n` `\t` 混用;完整 URL 解析 + `owner/name` 拆分;`duplicates[]` 暴露;去 BOM / trim;跳过空 + 非法行
  - **DOD**(可选): 各类分隔符混用解析正确;非法行跳到 `errors[]`;dedupe;前后端共用
  - **优化升级**:
  - **关联 UC**: UC-12-01
- [x] **IF-12-02** [P0]
  - **特性描述**: LLM 打标后台 fire-and-forget,server action 立即返回,LLM 结果走 fs-watcher / SSE 自动推到详情页(不阻塞调用方)
  - **方案参考**(必选):
    - [add.md §DA-17 批量添加 — LLM 后台 fire-and-forget](./add.md) — 异步调度
  - **实现建议**(可选): `lib/llm.ts:suggestTags({detach: true})` `void Promise.resolve().then(...)`;`addRepoAction({llmDetach: true})` 写完立即 return;`patchLlmSuggestedTags` 走 withFileLock;fs-watcher + SSE 已存在,无需新通道
  - **DOD**(可选): 批量添加 ≤ 2s 返回;LLM 完成详情页自动出现;失败 `lastError` 详情页可见
  - **优化升级**:
  - **关联 UC**: UC-12-02

- [x] **IF-12-03** [P0]
  - **特性描述**: server action `addRepoBatchAction` 顺序串行批添加(单条失败不中断整批),复用 IF-12-01 解析器 + IF-12-02 后台 LLM
  - **方案参考**(必选):
    - [add.md §DA-17 批量添加 — server action 批处理](./add.md) — server action 入口
  - **实现建议**(可选): `addRepoBatchAction(text)` server action:① `parseRepoUrls` 解析 ② 串行 `addRepoAction({llmDetach: true})` ③ 累加 `added/failed/skipped` ④ `revalidatePath`;串行(避免 GH API 限流 + 锁争用 + 进度可观察)
  - **DOD**(可选): N 条批量 ≤ 2s 返回;部分失败不中断;failed[] 累加可观察
  - **优化升级**:
  - **关联 UC**: UC-12-02

### IF-13: 标签显示

- [x] **IF-13-01** [P2]
  - **特性描述**: `getParentPath()` 纯函数 helper —— 给定子分类 tag slug,从 taxonomy 中查到 1 级 parent slug,返回 `parent/child` 拼接字符串(parent 不存在时返回原 slug)。UC-02-06 后端支撑
  - **方案参考**(必选):
    - [add.md §7 / §DA-21 path-style slug — parent 解析](./add.md) — parent slug 来源
  - **实现建议**(可选): `lib/tag-types.ts:getParentPath(slug, tags)` 纯函数(无 Node imports,client-safe);O(n) 扫 tags;parent=null / 找不到 → 返回原 slug;不改 schema(沿用 `Tag.parent` 字段)
  - **DOD**(可选): 有 parent → `parent/slug`;无 parent → 原 slug;`a/b/c` 不递归(返回 `a/b/c`);`tag-chip.tsx` 三处场景自动生效
  - **优化升级**:
  - **关联 UC**: UC-02-06

### IF-15: Taxonomy 4-dim 重构后端支撑 (2026-07-16 flesh)

> 支撑 UC-14-01~04 跨文件落地:dimension enum 重命名 + taxonomy 数据结构升级 + UI/CSS 同步 + 测试 fixtures 同步。

- [x] **IF-15-01** [P1]
  - **特性描述**: 跨 `lib/` / `server/actions/` / `components/` / `scripts/` / `app/` 联动 dimension rename(`domain-app` → `domain`)+ taxonomy 四维结构调整 + path-style slug 单源父子关系 + 测试 fixtures 全栈同步
  - **方案参考**(必选):
    - [add.md §7 / §DA-20~21 taxonomy 4 维锚定 + path-style slug](./add.md) — 4 维 + 父子关系 ADR
    - [add.md §DA-21 path-style slug (单源父子关系)](./add.md) — path-style 选型
    - [prd.md §4 用户场景 — taxonomy 一致性](./prd.md) — 动机
  - **实现建议**(可选): 跨文件 dimension rename(domain-app → domain);`data/taxonomy.yml` 4 维结构重写;Zod schema 同步;`path-style slug` 单源父子(`<parent>/<child>`);tagged polish 3 步(去 `dimensions[].color` / `dim.name` → `dim.name_i18n` / 删 `tags[].name` shim);步 4 / 5 defer
  - **DOD**(可选): `grep -rn "domain-app" lib/ components/ server/ scripts/ app/ tailwind.config.ts data/` 输出为空;path-style slug 单源;父级改名子级 slug 同步;`IF-15-01` 主干后 polish 步 3 完成
  - **子任务**(polish 步序追踪):
    - [x] **步 1** — 删 `dimensions[].color`(commit e1ccea8,3 文件 + 1 test)
    - [x] **步 2** — `dim.name` → `dim.name_i18n: {zh, en}` + `displayDimensionName`(commit 5c优化升级f4)
  - **关联 UC**: UC-14-01, UC-14-02, UC-14-03, UC-14-04

### IF-16: Repo info + readme 刷新调度 (2026-07-17 flesh)

> 支撑 UC-01-04 升级(手动 + 定时刷新 + readme 截断自动修复)。
> 详见 add.md DA-22 决策记录。

- [x] **IF-16-01** [P1] / refresh-scheduler 调度与 API(已实现在 commit 78f7e88)
  - **特性描述**: `lib/refresh-scheduler.ts` 纯函数 + Next.js API route handler — 扫描所有 repo,按阈值过滤,批量刷新 info + readme,per-run 限流
  - **方案参考**(必选):
    - [add.md §DA-22 刷新调度决策记录](./add.md) — ADR
    - [add.md §4.1 关键链路 AddRepo 手动刷新入口](./add.md) — 触发位置
    - [prd.md §4 用户场景 — 内容新鲜度](./prd.md) — 动机
  - **实现建议**(可选): `lib/refresh-scheduler.ts` 纯函数三件套(`shouldRefresh` / `pickRefreshTargets` / `runBatchRefresh` per-run limit 10);`app/api/cron/refresh-stale-repos/route.ts` GET + CRON_SECRET 鉴权;`lib/repo-store.ts:refreshMeta()` 扩为同步写 readme + update fetchedAt;详情页加"上次刷新"横幅
  - **DOD**(可选): 14d 阈值 + readme 截断检测触发;per-run 10 防配额;详情页横幅条件显示;失败 stderr 可查
  - **优化升级**:
  - **关联 UC**: UC-01-04

## Backlog

> Backlog 的来源：
>
> 1. 可以手写，即： idea
> 2. idea-flesh 中提取出暂时不想做设计的部分，列于此处。
>
> Backlog 后续的命运：`idea-flesh <one backlog>` 继续塑形到需求、方案、任务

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
