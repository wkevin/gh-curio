# PRD — 产品需求文档

> 最后更新: 2026-07-14 · v1.0 · 状态: **v1 已发布** + v0.4 / M2 Backlog 待办
> 配套: [add.md](./add.md) · [tasks.md](./tasks.md) · [sprint.md](./sprint.md)

> **文档定位**
>
> - **PRD**(本文件) 是**产品契约**——讲清"做什么 / 不做什么 / 为什么 / 怎么算成功"。读者:产品决策者 / 新加入的协作者。
> - [add.md](./add.md) 是**架构契约**(下游,本文件不引用其内部章节)。
> - [tasks.md](./tasks.md) 是**执行 catalog**(下游,本文件不引用其内部 UC/IF 编号)。
> - [sprint.md](./sprint.md) 是**当前进度**(下游,本文件不引用其内部状态)。
>
> **依赖方向**:prd → add → tasks → sprint。**上游文档不引用下游文档内的内容**——这是本文件的硬约束。

## §1 愿景

> **为重度刷 GitHub 的开发者提供一个个人化、带结构、可检索的 repo 知识库——自动抓取 + LLM 打标 + Markdown 笔记 + 多维标签筛选,数据完全本地可控(一份 Git 仓库即可备份)。**

**30 秒复述检验**:未读过代码者能复述"GitHub 收藏 / Markdown 文件 / git 备份 / LLM 打标 / 多维检索" 5 个关键词 → ✅ 通过。

**为什么是"个人化 + 本地"**:
- github.com/stars 只有"按时间倒序"一维视图(外部知识库如 Notion/Obsidian 缺 GitHub 元数据;AI 代码搜索如 Phind/Cursor 解决"找代码"不是"管收藏")
- 个人数据放云端 SaaS = 隐私 + 迁移成本 + 离线不可用——本地 + Git 备份一站式解决

---

## §2 目标(SMART)

> 5 条验收标准,优先级 `[P0/P1]`。每条都可量化 / 可观察,不是 feature 列表。

| #   | 优先级 | 目标(可验收)                                                                                                  |
| --- | ------ | ------------------------------------------------------------------------------------------------------------- |
| G-1 | **P0** | **零摩擦入库** — 粘贴 URL 后 30 秒内 repo 自动入库(GitHub 元数据 + AI 建议 tag),无需手填 10 个字段         |
| G-2 | **P0** | **数据不丢** — 单用户单设备日常使用零数据丢失:软删除(30 天回收站)+ Git 备份 + 字段归属契约(防 refreshMeta 覆盖用户编辑) |
| G-3 | **P1** | **多维筛选** — 按 shape / modality / task / domain-app 四维交叉过滤 + 维度依赖规则(如 shape=lib 隐 modality),10 秒定位目标 repo |
| G-4 | **P1** | **键盘可达 + 离线可用** — 常见页面操作(添加 / 删除 / 主题 / 搜索 / 列表导航 / 编辑)有键盘快捷键 + 整个 app 离线跑(`pnpm dev` 起,不依赖云) |
| G-5 | **P1** | **AI 建议在编辑器内** — LLM 自动打标的 tag 在 tag-editor 内以"虚线 border + Sparkles"标记,hover 显示 rationale,点即应用;不切页面、不占独立 section |

> **非目标(明确不做)**:多用户协作 / 云端 SaaS / 关系数据库 / Tauri 桌面打包 / LLM 自动定时重打标 / 真正的鉴权系统 / GitHub Issues 管理。详见 [§3 非目标](#3-非目标) + [§6 范围外](#6-范围外-v1-不做)。

---

## §3 非目标 ⚠️

> 明确"不做"的事 + **为什么不做的理由**(不是断言)。防止范围蔓延 + 让新人快速拒绝"加 X"诉求。

### N-1:不做社交分享 / 协作编辑 / 多用户权限

**WHY**:产品定位是**单用户本地知识库**;协作场景需要 CRDT/OT 同步 + RBAC + 审计日志,投入产出比远低于个人使用价值(详见架构文档的"单用户本地"决策)。

### N-2:不做 GitHub 替代品(不镜像代码 / 不做 PR/issue 管理)

**WHY**:gh-curio 是"收藏 + 笔记"工具,不是"代码托管平台"。代码、PR、issue 都在 github.com;本地只存元数据 + 笔记,够用。

### N-3:不做云端 SaaS(v1 始终本地 + 自己的 Git)

**WHY**:用户数据 100% 本地控制 = 隐私 + 可移植 + 离线可用。云端 SaaS 引入账号系统 + 服务器成本 + 迁移门槛,违反"一份 git 仓库即可备份"愿景。

### N-4:不做真正的鉴权系统(auth / password / token)

**WHY**:`/admin` 入口的 `CURIO_ADMIN_TOKEN` 是**单密码 UI 切换**,不做身份验证——个人项目本地应用,无远程攻击面。引入完整 auth(next-auth / OAuth)增加复杂度但对单用户收益有限(详见架构文档的"单用户本地"决策)。

---

## §4 用户场景

> 5 条核心场景,每条按 agile 三段式("作为 / 我希望 / 以便")。覆盖日常浏览 / 添加 / 整理 / 复习 / 管理五个高强度使用路径。

### UC-A:日常浏览

- **作为** 每天打开 gh-curio 看收藏列表的开发者
- **我希望** 用 j/k 键上下选 + Enter 进入详情,无需鼠标
- **以便** 浏览 1000+ repo 时仍流畅,不被低效操作打断

### UC-B:添加新 repo

- **作为** 刷 Twitter/HN 时发现有趣 GitHub 仓库的开发者
- **我希望** 复制 URL → 粘贴到 `/repos/new` 表单 → 30 秒内进入详情页(GitHub 元数据 + LLM 建议 tag 已填好)
- **以便** 在忘记前捕获这个发现,不用手填 10 个字段

### UC-C:复习老 repo + 重新打标

- **作为** 几周后回头看某个 repo 的开发者
- **我希望** 在详情页看 README + 之前的笔记 + AI 建议(如有),点 "Re-suggest" 让 LLM 根据最新 README 重打标
- **以便** 旧 tag 根据新内容刷新,不用重读 50 页 README

### UC-D:整理收藏 + 误删恢复

- **作为** 几个月累积了一批过时 repo 想清理的开发者
- **我希望** 在 `/admin` 批量改 tag / 批量删;误删能从 `/trash` 恢复(30 天保留)
- **以便** 收藏保持新鲜,误删不丢笔记

### UC-E:多 repo 对比

- **作为** 在 2-4 个相似 repo 间做"选哪个深入"决策的开发者
- **我希望** 列表勾选后跳 `/compare?a=&b=&c=&d=` 并排对比页,一眼看清 stars / languages / topics / pushed date / 笔记摘要
- **以便** 不用来回切 4 个 tab 用脑补 diff,10 秒决定深入哪个

> **更多场景**:详见 tasks.md(完整 UC catalog)。

---

## §5 数据模型速查

> PRD 视角的核心实体 + 字段归属契约。完整 schema 见 [add.md](./add.md) 数据契约章节 + [lib/frontmatter.ts](./../lib/frontmatter.ts)。

### 5.1 核心实体

| 实体     | 文件路径                              | 字段归属         | 写入者                |
| -------- | ------------------------------------- | ---------------- | --------------------- |
| **Repo** | `repos/<owner>__<name>/info.json`     | GitHub-sourced   | scraper / refresh     |
| Repo     | `repos/<owner>__<name>/readme.md`     | GitHub-sourced   | scraper               |
| Repo     | `repos/<owner>__<name>/notes.md`      | User + LLM       | 用户 / LLM            |
| **Tag**  | `tags/<dim>/<slug-path>.md`           | User-owned       | 用户                  |
| **Config** | `$USER_ROOT/config.json`            | User-owned       | 用户(server actions)  |

### 5.2 字段归属契约(灵魂约束)

| 归属               | 字段示例                                                                                          | 谁能覆盖              |
| ------------------ | ------------------------------------------------------------------------------------------------- | --------------------- |
| **GitHub-sourced** | `stars` / `forks` / `language` / `topics` / `createdAt` / `pushedAt` / `fetchedAt` / `readme`    | `mergeGitHubMeta` 白名单 |
| **User-owned**     | `tags` / `personalRating` / `reviewStatus` / `relatedRepos` / `references` / `body`              | 用户编辑(永不通过 refreshMeta 覆盖) |
| **LLM-suggested**  | `llmSuggestedTags` / `llmNeedsReview`                                                            | LLM(re-suggest 时整体覆盖) |

**WHY**:v0 单文件 MD 时代,`refreshMeta` 把整个 frontmatter 序列化写回 = 用户编辑被无声覆盖。v1 三文件拆分 + `mergeGitHubMeta` 白名单 = 物理 + 逻辑双层防御(详见架构文档的字段归属契约决策)。

**代价**:加新 GitHub 字段要改 4 处(`RepoMeta` / `RepoFrontmatterSchema` / `GitHubSourcedKeys` / `mergeGitHubMeta`);漏一处 = 字段归属契约破坏。

---

## §6 范围外(v1 不做)

> v1 不做但**v2 可能做**的项。不是"永远不做"(那在 §3),而是"v1 没资源做但有需求"。

| #   | 候选                                      | 触发条件                                                                 |
| --- | ----------------------------------------- | ------------------------------------------------------------------------ |
| F-1 | **多设备自动同步**                        | 数据量增长到 10k+ repo + 用户用 ≥ 2 设备                                 |
| F-2 | **Notion / Obsidian 导入**                | 用户调研有 ≥ 30% 反馈"想从 X 迁过来"                                     |
| F-3 | **GitHub OAuth 同步 star 列表**           | 用户不想手动 addRepo,希望 OAuth 拉全量                                    |
| F-4 | **SQLite 索引层**                         | v1 全文件扫描在 10k+ repo 时变慢;MiniSearch 客户端索引不够时迁移         |
| F-5 | **向量检索(pgvector / Qdrant)**           | 从"分类标签"(闭集)演化为"语义检索"(开放)时                              |
| F-6 | **LLM 流式输出**                          | AddRepo 30 秒预算被打穿时,streaming 提示进度                             |
| F-7 | **Tauri 桌面打包**                        | 用户要求"双击 .dmg 安装"而非 `pnpm install`                              |

> **永远不做**(在 §3 已声明):多用户协作 / 云端 SaaS / GitHub 替代品 / 真正的鉴权系统。

---

## §7 里程碑现状

> **详细 Sprint 计划 + Product Backlog + 当前状态 + Commit Reference** → 见 [`sprint.md`](./sprint.md)。
>
> 本节是 PRD 视角的"高层进度看板",只列 Sprint 代号 + 主题 + 状态。

| Sprint 代号 | 主题                                                                  | 状态                                       | 详细           |
| ----------- | --------------------------------------------------------------------- | ------------------------------------------ | -------------- |
| **M1 / Seedling** | 单用户本地知识库的核心闭环 — git 备份 + Markdown 笔记 + LLM 自动打标 + 多维标签筛选 | **v1.0 已发布**;v0.3 in-flight;v0.4 Backlog | [sprint.md](./sprint.md) |
| **M2**      | 跨设备同步 + 大库性能 + 扩展生态                                       | **Backlog**(未启动)                          | [sprint.md](./sprint.md) |

**当前焦点(v0.3 末期 → v0.4 起步)**:
- ✅ v1.0 已发布(commit `92cfcfe` 后主线稳定)
- ⏳ v0.3 收尾:locale(zh/en) + 笔记多模态(markdown/mindmap) + AI tag UX(inline) + 主题色
- ⏳ v0.4 启动:Tag 维度依赖规则(3 条预置规则)+ Scale 项(GraphQL / Webhook / SQLite 索引等 P3)

---

## §8 成功指标(定性 + 量化)

> 5 条覆盖**性能 / 数据完整性 / 体验**三个维度(checklist 8.2)。

| #   | 维度           | 指标                                                                                              | 当前实测       |
| --- | -------------- | ------------------------------------------------------------------------------------------------- | -------------- |
| K-1 | **数据完整性** | 单人单设备日常使用零数据丢失(软删除 30 天 + Git 备份 + 字段归属契约)                            | ✅ 无事故       |
| K-2 | **性能**       | 100 个 repo 库下首页加载 < 500ms                                                                  | ~300ms         |
| K-3 | **性能**       | AddRepo 流程从 URL 粘贴到写入 < 30s(含 GitHub HTTP × 2 + LLM × 1 + 文件 IO)                    | ~3-5s(LLM 占大头) |
| K-4 | **性能**       | 1000+ repos 下列表流畅(虚拟滚动 + 列钉选 + j/k 键盘导航)                                         | ✅              |
| K-5 | **体验**       | 全键盘可达(j/k/o/n/c/e/f/? 完成列表导航 / 添加 / 删除 / 主题 / 搜索)                            | ✅              |

> **Lighthouse / Playwright perf 基线**:详见 [sprint.md](./sprint.md) + CI `perf` job 数据。

---

## §9 风险与缓解

> 5 条具体风险(不是"可能有问题")+ 缓解方案 + 残余风险。区分"已识别但未修"与"已知残余风险"。

| #   | 风险                                       | 影响                            | 缓解方案                                                                       | 残余风险                          |
| --- | ------------------------------------------ | ------------------------------- | ------------------------------------------------------------------------------ | --------------------------------- |
| R-1 | GitHub repo rename 后本地不同步           | 数据"失踪"                      | `refreshMeta` 检测 + `fs.rename` 文件 + 改 frontmatter                          | rename 后 `relatedRepos` slug link 失效 |
| R-2 | next dev HMR 不监听 `.md` 文件变动        | 外部编辑不实时反映               | chokidar + SSE → `router.refresh()`                                            | 单 Next.js 进程订阅;多副本部署需 Redis pub/sub(backlog) |
| R-3 | gray-matter 历史 CVE                       | prototype pollution             | lib/frontmatter.ts Zod schema 剥离未声明字段                                   | 升级依赖时需回归测试              |
| R-4 | LLM 闭集被绕过                            | 标签污染                        | JSON Schema enum + 二次 Zod 校验(硬约束);软提示规则作为辅助(可能被 LLM 忽略) | 详见架构文档 §10 Critical Lens |
| R-5 | `$USER_ROOT` 误删(`rm -rf ~/.gh-curio`) | 数据全失                        | README 警告 + 软删除(`.trash/`)                                                | git 备份是用户责任                |

> **二次开发陷阱**:见 [add.md](./add.md) §10 二次开发陷阱 — 绕过 Server Action / `mergeGitHubMeta` 加非白名单 / LLM 输出 schema 之外 tag,任何一条改了 = 整个产品价值崩塌。

---

## 附录:跨文档索引

> **上游不引下游原则**:本文件(prd)是 add/tasks/sprint 的上游,不引用下游文档内的具体内容(UC/IF 编号、ADR 编号、sprint 章节锚点)。下面的索引只指文件级。

| 我想知道...                                              | 看哪个文件                                                                 |
| -------------------------------------------------------- | -------------------------------------------------------------------------- |
| 这个产品做什么 / 不做什么 / 怎么算成功                    | **本文件 prd.md**(§1-§9)                                                    |
| UC/IF 完整定义 + agile 三段式 + 实现细节                  | [tasks.md](./tasks.md)                                                      |
| 架构(模块 / 数据 / 技术栈 / 运行时 / 部署)+ ADR + Critical Lens | [add.md](./add.md)                                                  |
| 当前 Sprint / Product Backlog / 状态 / commit 历史        | [sprint.md](./sprint.md)                                                    |
| 旧 M*-T* 编号 → 新 UC/IF 的追溯映射                      | [tasks.md](./tasks.md)                                                      |
| 跨 UC/IF 的关键决策依赖(D-1 ~ D-N)                       | [tasks.md](./tasks.md)                                                      |
| 风险缓解的"具体修法" + 失败模式                           | [add.md](./add.md)                                                          |
| LLM prompt 在哪 / 怎么改 / 怎么评测                       | [add.md](./add.md)                                                          |