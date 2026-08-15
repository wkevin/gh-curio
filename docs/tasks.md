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
> **状态**(写在每条 UC/IF 标题行):
>
> - 父 bullet **状态在前**:`- [x] **UC-XX-YY** [P?]`(markdown checkbox 风格)— **4 形态**:`[ ]` 待办 / 未开始 / `[~]` in-progress / `[!]` 阻塞(有 reason)/ `[x]` 完成
>
> **状态语义**(整仓库 `[x]/[ ]/[~]/[!]` 共用):
>
> - `[ ]` 待办 / 未开始(checkbox 未勾选,markdown 标准)
> - `[~]` in-progress(中断 / 待续)
> - `[!]` 阻塞(需附 reason 注释)
> - `[x]` 完成
> - 父 bullet **状态在前**(markdown checkbox 风格):`- [ ]/- [~]/- [!]/- [x] **UC-XX-YY** [P?]`
>
> **UC/IF 段文结构(2026-07-17 改造:flesh 锚定"做什么 / 怎么算成功",不锚定"怎么写")**:
>
> ```
> - **[状态] UC-XX-YY** [P?]
>   - **作为** ...
>   - **我希望** ...
>   - **以便** ...
>   - **方案参考**(必选): `prd.md §X` / `add.md §Y` 章节号指针 — flesh 不复述方案内容,只指路
>   - **实现建议**(可选): 简短(1-2 句),不为 dev agent 限定实现路径
>   - **DOD / 完成标准**(必选): "用户能看到 X / 系统能做 Y / 测试覆盖 Z" 等可验收标准
>   - **优化升级**(可选): 仅描述目标 / 要求 / DOD,不约束 dev 内部细节(dev 可选 react-virtuoso / 自写 / 分页 任一实现)
>   - **关联 IF**: IF-XX-NN(可选)
> ```
>
> **段文是 task-dev 的输入约束,不是 task-dev 开发内部细节的规约** —— 段文只描述"做什么 / 怎么算成功 / 跟哪些 UC-IF 关联",**不约束 dev 怎么实现**。**flesh 不写 `**实现细节**:** 段,也不写 `**子任务**` 子段**(history 在 git log 中)。
>
> 跨 UC/IF 的关键依赖决策。Decision View 详见 `add.md` §7。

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
  - **DOD**(必选): 粘贴 `https://github.com/<owner>/<name>` 或 `owner/name`,端到端 < 30s,K-3 验收 — 元数据三文件已写,详情页可访问;LLM 至少 1 条候选 tag(除非上游故障,记 stderr);用户能在详情页勾选 / hover 看 rationale
  - **关联 IF**: IF-01-01 / IF-02-01 / IF-03-06 / IF-04-05
  - **优化升级**:
    - [x] AddRepo result view「LLM 未启用」警告守卫:仅当 `result.enriched.length === 0 && !result.llmError` 时才显示,tag 已成功返回或 LLM 已报错时不弹误报(2026-08-14 flesh)
    - [x] `next.config.mjs` `NEXT_PUBLIC_LLM_ENABLED` 求值补 `~/.claude/settings.json` env block 解析(对齐 `lib/llm.ts:providerHasKey()` 检测面),保证 server 能跑 LLM 时 client bundle 也感知为 enabled(2026-08-14 flesh)

- [x] **UC-01-02** [P1]
  - **作为** 翻阅逐渐增长收藏的开发者
  - **我希望** 在卡片网格和可排序表格视图之间切换
  - **以便** 根据任务场景选择视觉浏览(卡片)或对比字段(表格)
  - **方案参考**(必选):
    - [add.md §6.1 列表 / 筛选 / 交互](./add.md) — 列表页 UI 主体
    - [prd.md §4 用户场景 / 浏览场景](./prd.md) — 主流程"用户随便翻翻"动机
  - **实现建议**(可选): 视图状态用 URL `?view=card|table` 持久化(可分享 / 刷新恢复);卡片与表格不必字段 1:1 对齐,卡片重展示 / 表格重对比;切换不引新 IF
  - **DOD**(必选): 点击切换后立即生效,刷新页面状态保持,拷贝 URL 到新窗口同样生效;`?view=invalid` fallback 到 `card`
  - **优化升级**:
    - [x] list 超过 1000 行时引入 react-virtuoso 虚拟滚动(性能) -- Backlog
  - **关联 IF**: IF-10-01 / IF-01-02 / IF-01-07

- [x] **UC-01-03** [P1]
  - **作为** 几周后回头看某个仓库的开发者
  - **我希望** 一个详情页同时展示 README、tag、笔记和 GitHub 元数据
  - **以便** 10 秒内回忆起这个仓库是什么、为什么收藏
  - **方案参考**(必选):
    - [add.md §4.1 关键链路 AddRepo](./add.md) — 详情页 RSC 入口
    - [add.md §6.1 列表 / 筛选 / 交互](./add.md) — 详情页 UI 容器
  - **实现建议**(可选): server-side 拼 shell + metadata(stars / forks / pushed date / tags);README 与笔记走 client component 流式 hydrate,失败 local fallback;tag editor 单独 import(与 spec in view 解耦)
  - **DOD**(必选): 进入 `/repos/<slug>` 后 10s 内元数据 + tag + 笔记摘要可见,README 流式渲染;无 slug → 404;权限不可见时跳 `/`(关联 UC-09 uiVisibility)
  - **关联 IF**: IF-01-02 / IF-04-05

- [x] **UC-01-04** [P1]
  - **作为** 收藏的仓库在上游被更新的开发者
  - **我希望** (1) 点击"Refresh"拉取最新的 stars/forks/pushed-date + **info.json + readme.md 完整内容**; (2) 系统**内置 daemon 自动**(默认 ON,`CURIO_AUTO_REFRESH=off` opt-out)按 `CURIO_REFRESH_THRESHOLD_DAYS` 阈值(**默认 7d**)刷新过期 repo,每 run 限 5 条; (3) **readme 截断自动修复**(原 2K readme stale 缺陷); (4) **抓取记录可查** — 每次 run 写 `$USER_ROOT/refresh-log.jsonl` + stderr 结构化日志,admin "数据刷新" 区块可分页查 + slug/时间/result filter + 手动 trigger("Refresh All Stale Now")
  - **以便** 视图保持新鲜 + 不再需要逐个手动点刷新 + 不需要配外部 cron-job.org / GitHub Actions + 解决 readme 短导致 LLM 误判 ⚠️"需要复核" + 「上次刷新 / 失败原因」可追溯审计
  - **方案参考**(必选):
    - [add.md §DA-22 刷新调度(2026-08-05 重写)](./add.md) — 主 ADR(内置 daemon + 7d + per-run 5 + JSONL + admin viewer)
    - [add.md §1.2 Scraper + scheduler 设计取舍](./add.md) — 进程内 daemon vs 外部 cron 决策
    - [add.md §4.3 进程模型 — refresh daemon 单进程](./add.md) — 进程模型 + HMR 安全
    - [add.md §4.1 关键链路 AddRepo](./add.md) — writeRepoReadme 落盘与原子写(手动/daemon 共用)
    - [prd.md §2 目标 G-16 数据新鲜度自动维护](./prd.md) — 可验收目标
    - [prd.md §4 UC-R 数据新鲜度自动维护场景](./prd.md) — 用户场景
  - **实现建议**(可选): 手动路径与 daemon 路径**共享同一核心** `refreshOne(slug)` 函数(只是 trigger 不同:`manual` / `daemon` / `admin` 三种 trigger 源);`shouldRefresh` 阈值函数纯函数化可单测(规则 1 = `fetchedAt > CURIO_REFRESH_THRESHOLD_DAYS`,规则 2 = readme 截断短路);rename 检测沿用 `lib/repo-store.ts` 既有 fs.rename + frontmatter slug 同步路径;daemon 在 `instrumentation.ts` 注册并经 `NEXT_RUNTIME === 'nodejs'` 二次确认防 edge 误启;`globalThis` 单例缓存 timer + `module.hot.dispose` 主动清理(HMR 安全)
  - **DOD**(必选): 手动点击 refresh 拉完整 readme < 5s;daemon 默认 ON,`CURIO_AUTO_REFRESH=off` opt-out;首次 run = 启动 ≤ 5s 内首批 ≤ 5 条 stale repo,异步 push `info.json` + `readme.md` 完整重写;`fetchedAt > 7d` 才触发(无需 GH 新 commit gate);readme 截断(`<!-- truncated -->` 结尾或 < 5KB)被自动检测并重拉(规则 2 短路);每 run ≤ 5 条;`$USER_ROOT/refresh-log.jsonl` 追加 + 90d rotate;admin viewer 展示 7/30/90d 统计 + 历史明细(分页 + slug filter + 时间 filter);手动 trigger 后立即观察到 cron 推 SSE 路径;HMR 多注册有 `module.hot.dispose` 防御;**已废弃**外部 cron route `/api/cron/refresh-stale-repos` + `CRON_SECRET` env(被本升级删除,不走 DA-22 2026-07-17 原文路径)
  - **优化升级**:
    - [x] **重构 UC-01-04 定时刷新为内置 daemon(2026-08-05 flesh, replace DA-22 外部 cron)**:(1) 删 `/api/cron/refresh-stale-repos/route.ts` + `CRON_SECRET` env 相关;(2) 新建 `lib/refresh-scheduler.ts`(进程内 `setTimeout` 动态间隔,默认 ON,`CURIO_AUTO_REFRESH=off` opt-out,在 `instrumentation.ts` 注册并 `NEXT_RUNTIME === 'nodejs'` 二次确认防 edge 误启,`globalThis` 缓存 timer + `module.hot.dispose` 主动清理);(3) 阈值默认 7d(原 DA-22 14d),`CURIO_REFRESH_THRESHOLD_DAYS` env 覆盖;(`data/config.json` / `$USER_ROOT/config.json` 加 `autoRefresh: boolean` + `refreshThresholdDays: number` 字段,env 优先,沿用 IF-18-01 合并读模式);(4) per-run limit 改 5 条(原 10 条);(5) 新建 `lib/refresh-log.ts` append-only JSONL 写 `$USER_ROOT/refresh-log.jsonl`(rotate 90d,> 1MB gzip 归档到 `refresh-log.archive/`);(6) 新建路由 `app/admin/refresh/page.tsx` admin "数据刷新" 区块:状态卡(7/30/90d 统计 + 失败率)+ 历史 viewer(分页 50 + slug filter + 时间 filter + result filter)+ "Refresh All Stale Now" 手动 trigger(调 `refreshStaleReposAction` 后弹 progress overlay 基于同 SSE 通道实时追加新日志行)+ daemon 状态指示(enabled / last-run / next-run);(7) 重写 `add.md §DA-22` ADR 主体(已完成,本 commit 已包含);(8) 新建 `server/actions/refresh-stale-repos.ts:refreshStaleReposAction()` admin middleware 鉴权 + 与 daemon 共享 `refreshOne`;DOD:应用 boot 时 ≤ 5s 内 `pickRefreshTargets` 跑出首批 ≤ 5 条 stale repo,异步 push `info.json` + `readme.md` 完整重写;过 7d 后 stderr 输出命中 1 条 + JSONL 追加 1 行;admin viewer 可见;close 入口在 vue 关闭按钮,无后台残留 timer 泄漏;`$USER_ROOT/refresh-log.jsonl` 在 1 个 run 后可读、追加;删旧的 `/api/cron/refresh-stale-repos` route + `CRON_SECRET` env 引用(`grep` 无残留)
  - **关联 IF**: IF-16-01 / IF-02-01 / IF-25-01 / IF-25-02 / IF-25-03

- [x] **UC-01-05** [P0]
  - **作为** 意识到某个仓库不再有趣的开发者
  - **我希望** 删除但保留可恢复的能力
  - **以便** 一周后改主意时不丢笔记
  - **方案参考**(必选):
    - [add.md §2.1 核心实体(v1 = 三文件拆分后)](./add.md) — 路径布局与 `.trash` 命名规范
    - [add.md §6.5 回收站](UC-08 大段)](./add.md) — 软删除 / 恢复主流程(UC-01-05 是其入口)
    - [add.md §4.2 并发 / 文件锁](./add.md) — `withFileLock` 保证 mv 操作原子
  - **实现建议**(可选): 二次确认防误触(尤其 P0 + 唯一源标记);目录 rename 一次性带走三文件(走 `withFileLock`),保留 mtime 便于回收站列表排序
  - **DOD**(必选): 删除动作可逆(./trash 内仍持有三文件);30 天内 UI 列表可见;P0 阻塞 → 错误而非破坏 UI
  - **优化升级**:
  - **关联 IF**: IF-01-01 / IF-08-01(回收站列表)

- [x] **UC-01-06** [P3]
  - **作为** 在 2-4 个相似 repo 间做"选哪个深入"决策的开发者
  - **我希望** 列表勾选后跳转并排对比页,一次看清 stars / forks / languages / topics / pushed date / personalRating / 笔记摘要 等核心字段
  - **以便** 不用来回切 4 个 tab 用脑补 diff,10 秒决定深入哪个
  - **方案参考**(必选):
    - [add.md §6.1 列表 / 筛选 / 交互](./add.md) — 列表视图延伸组件
    - [prd.md §4 用户场景 — 浏览决策辅助](./prd.md) — 决策动机的来源
  - **实现建议**(可选): 对比集合走 sessionStorage(不持久化 = 用户临时决策辅助,刷页即清,避免历史集合污染);复用列表视图的卡片 / 行组件做对比单元,字段横排对齐而非竖排;不写新 IF
  - **DOD**(必选): 列表选中 2-4 个后跳 `/compare?a=...&b=...`,字段横排对齐;空集合时按钮置灰 + tooltip 提示;浏览器关闭 sessionStorage 自动清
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
    - [add.md §6.1.2 筛选 URL 编码协议](./add.md) — `?tag=` 用 `:` 作分隔符,read 兼容旧 `/` 格式(2026-07-28 flesh)
    - [add.md §DA-33 筛选 URL 编码协议](./add.md) — 决策依据:为什么 `:` 而非 `_` / base64
    - [prd.md §2 目标 K-1 列表 < 100ms 响应 / G-14 URL 可读](./prd.md) — 性能预算 + URL 可读 polish
  - **实现建议**(可选): 筛选语义走 URL 序列化(`?tag=domain:d-ai/02-skill&tag=~task:11-llm` v2, 或 legacy `?tag=+shape:lib&tag=-task:gen` 仍可读)以便分享 / 刷新;wire format 用 `:` 作 dim / slug / path 分隔符(RFC 3986 sub-delim,浏览器不编码),v2 模式:include 缺省无前缀,exclude 用 `~`(RFC 3986 unreserved,`URLSearchParams.toString()` 不编码),parse 端同时识别 `:` 与 `/` 保证旧书签不爆,serialize 端只写新格式;legacy `+` / `=` / `-` mode prefix 在 parse 端仍识别以兼容 2026-07-28 之前的书签;三态语义(include 默认带 children / only / exclude)的 UX 优先级是"默认 include + manual only + 偶发 exclude";维度切换保留为 URL params
  - **DOD**(必选): 4 维度任意组合均能筛选;< 100ms 响应(K-1);URL 反映状态,可分享;筛选状态走 `lib/repo-filter.ts` 纯函数(可单测);侧边栏只承担「tag 状态」视角(共 X 个 tag · 已选 Y 个),repo 计数(`filtered/total`)只在主区域 SearchBar 显示,**两处不重复同一信息**;`?tag=domain:d-ai/02-skill&tag=~task:11-llm` 形式直接显示在浏览器地址栏**完全无任何 `%xx` 转义**;`?tag=+shape:lib&tag=-task:gen` 旧 URL 仍能正常打开(parse 端兼容)
  - **优化升级**:
    - [x] 侧边栏 TagFilterBar 容器移除 `max-h-*` 限制 + 改 `sticky top-0` (派系 A)
    - [x] 展开/折叠 dim 区域(避免侧边栏 4 个 dim 全平铺造成双滚动)
    - [x] 侧边栏 dim 全展开双滚动时(目标:仍保持 1 滚动条;DOD:展开/折叠可切换,折叠时侧边栏不出滚动条;不约束 dev 选 collapsible / accordion / drawer 任一)
    - [x] 侧边栏不再显示「共 X 个仓库」,改为「共 X 个 tag · 已选 Y 个」,repo 计数(`filtered/total`)只在主区域 SearchBar 显示(目标:sidebar 文案对题,反映「投入多少决策」而非「剩多少结果」,repo 计数 = 主区域关注点;不约束 dev 改 `tag-filter-bar.tsx` props 命名 / 文案措辞 / 信息密度)
    - [x] URL 编码协议升级 — `?tag=` 等含 `encodeURIComponent` 的 URL 参数用 `:` 替代 `/` 作分隔符,旧 wire format `+shape/s-ai/02-skill` → 新 `+shape:s-ai:02-skill`;`parseOneTag` 同时识别 `:` 与 `/` 保证旧书签不爆,`serializeFilterState` 仅写 `:`;taxonomy slug 全用 `-` 不含 `:`,语义安全;DOD:浏览器地址栏直接显示 `+shape:s-ai:02-skill` 而非 `%2Bshape%2Fs-ai%2F02-skill`;旧 URL 仍能正常打开;单元测试覆盖 read 双格式 + write 单格式 round-trip — `lib/repo-filter.ts:parseOneTag` 用 `Math.min(colonIdx, slashIdx)` 优先 `:` 回退 `/`;`serializeFilterState` / `serializeTagSelection` 全改 `:` 分隔符;repo-filter 89/89 测试通过(包含 7 项 `parseSelection` legacy `/` URL 兼容 case)
    - [x] **URL wire format v2 polish — `+` / `-` 改 `~` / 缺省(2026-08-05 flesh)**:解决 DA-33b 误判 "`+` 不被编码" 问题(`+` 在 query string 语义是空格,`URLSearchParams.toString()` 必编码 `%2B`);write 端:include 改无前缀、exclude 改 `~` 前缀;read 端:接受 3 种 mode 标记 —— 无 prefix(include,v2)/ `~` 前缀(exclude,v2)/ legacy `+`/`=`/`-` 前缀(2026-07-28 era 向后兼容);`lib/repo-filter.ts:serializeTagSelection` / `parseTagParam` / `parseOneTag` 三处同步;所有 URL 写入端(TagFilterBar.updateUrl、tag-favorites-bar.buildApplyUrl、tag-editor 等)改 v2 格式;DOD:浏览器地址栏直接显示 `?tag=domain:d-ai/02-skill&tag=~task:11-llm`,零 `%xx` 转义;旧 `?tag=+shape:lib&tag=-task:gen` 仍 parse 正确(legacy 兼容);parse 端新增 `~` prefix 分支;serialize 端零 `+`/`-`/`=` 输出;`lib/__tests__/repo-filter.test.ts` 覆盖 v2 round-trip + 3 种 mode prefix read 兼容;不影响数据模型 `TagEntry.mode` 字段(仍 include/exclude/only)
  - **关联 IF**: IF-04-04 / IF-10-02 / IF-01-07

- [x] **UC-02-02** [P1]
  - **作为** 对某个 tag 感到好奇的开发者
  - **我希望** 点击 tag 看到使用它的所有 repo + tag 自身的笔记
  - **以便** 理解这个 tag 在我的私人 taxonomy 里是什么意思
  - **方案参考**(必选):
    - [add.md §7 / §DA-20~21 taxonomy 4 维锚定](./add.md) — path-style slug + name_i18n 的来源 ADR
    - [add.md §2.1 核心实体(per-repo 三文件拆分后)](./add.md) — `<slug>.md` 笔记文件布局
  - **实现建议**(可选): 反向链接走 repo-store 反扫(每 repo 的 tags 数组);path-style slug(`a/b/c`,最多 3 级)实现为文件系统子目录;笔记路径 `tags/<dim>/<slug-path>.md`,`/` 直接对应子目录
  - **DOD**(必选): 跳 `app/tags/<dim>/<slug>` 路径后展示:tag 自身笔记 + 使用此 tag 的 repo 列表(可点跳详情);slug = `a/b/c` 多级时 `tags/<dim>/a/b/c.md`;slug 不存在 → 404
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
  - **DOD**(必选): tag 详情页能查看 + 编辑笔记;保存失败显示原因(锁被占等);与 repo 笔记共享 markdown 渲染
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
  - **DOD**(必选): 非 admin 看不到"添加 tag"按钮 + 即使篡改请求 server 拒绝;`deleteTag` 后所有 repo 该 tag 引用一并移除;`addTag` 触发已有 taxonomy 自动刷新 + 提示
  - **优化升级**:
    - [x] 新增/编辑/删除 tag 从深抽屉表单重构为 inline 顺手体验(2026-07-25 flesh, 2026-07-28 implement):现新增 tag 走「管理标签」抽屉内 `AddTagForm`,层级深、难发现难用;目标:在标签工作台内**就地** inline 新增(填 slug/维度/父级/i18n 名)与就地编辑改名/删除,消除「先开抽屉 → 找表单」的额外步数;DOD:admin 在标签页 1-2 步内完成新增 tag(非 admin 不暴露入口 + server 端二次鉴权,沿用本 UC 既有 DOD);改名触发子级 slug 同步、删除跨 repo 清理引用行为不变;不约束 dev 具体表单形态 / 组件选型 — 本次实现:`components/inline-add-tag-form.tsx` 新增挂到 `app/tags/page.tsx` 每个 dim section 末尾,admin 登录后直接看到「新增 X tag」折叠入口,展开填 slug/父级/中英文名/描述 → 提交,无需开抽屉(`addTagAction` 二次鉴权 + zod 校验沿用);改名/删除仍走原 TaxonomyManager 抽屉(UC-02-05 拖拽 surface 是下一个优化项)
  - **关联 IF**: IF-07-04 / IF-13-01

- [x] **UC-02-05** [P2]
  - **作为** 不认同默认 taxonomy 层级结构的开发者
  - **我希望** 拖拽 tag 到父/子关系,并添加 i18n 显示名
  - **以便** 结构反映我的心智模型,而不是出厂默认
  - **方案参考**(必选):
    - [add.md §7 / §DA-20~21 taxonomy 4 维锚定](./add.md) — `name_i18n` schema + path-style slug 的来源
    - [prd.md §4 用户场景 — 多语言私人 taxonomy](./prd.md) — 用户动机
  - **实现建议**(可选): path-style slug(单源父子关系,DA-21);拖拽改 parent 走 server action + 循环引用检测(`a → b → a`);i18n `name_i18n: { zh, en }` 至少含 zh 兜底;拖拽 UX 走 `@dnd-kit/core` 异步持久化
  - **DOD**(必选): 拖拽后端到端 200ms 反馈;循环引用被服务端 reject + UI 红色提示;缺 zh 兜底语言时回落到 en;rename 触发子级 slug 同步更新(`a/b/c` → `a/new/c`)
  - **优化升级**:
    - [ ] 标签页主区从只读 list 重构为交互式管理工作台(2026-07-25 flesh, **2026-07-28 deferral**):现 `/tags` 主区是纯只读缩进 list(`renderNode`),拖拽改父子能力埋在「管理标签」抽屉(`TaxonomyManager`,HTML5 原生拖拽),用户在主页面看不到也用不到拖拽;目标:把拖拽改父子 **surface 到主页面**直接可拖,同时整体布局 / 观感按当前主流形态(卡片 / 分栏 / 可折叠面板)重构,让「浏览 taxonomy」与「调整结构」在同一工作台完成,不必先开抽屉;DOD:主页面可直接拖拽 tag 改父子(端到端反馈快、循环引用被 server reject + 红色提示,沿用本 UC 既有 DOD);4 维结构清晰可折叠、移动端不塌;不约束 dev 选 @dnd-kit / 保留 HTML5 原生 / 具体布局组件任一实现路径 — **本次会话范围外**:把 `TaxonomyDrawer` 内 HTML5 dragstart/drop + 状态机 + 服务端 `moveTagAction` 整套接线搬到主页面是结构性大改(影响 `renderNode` 渲染 + 状态管理 + 移动端交互),先在抽屉内验证完再搬更稳;UC-02-04 inline 新增 form 已落地(2026-07-28 commit),主页面新增流程不再需要开抽屉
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
  - **DOD**(必选): 子级 chip 自动带父路径前缀,父级不显;详情页 / 列表页 / TagEditor 三处一致;`parent` slug 缺失时回退无报错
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
  - **DOD**(必选): 输入即保存(< 防抖时间);服务器失败显示错误不丢草稿;预览与最终保存渲染一致;权限不可见时编辑入口 disabled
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
  - **DOD**(必选): 增删 tag 后 500ms 内保存;保存失败显示错误且保留用户输入;AI 建议与已有 chip 视觉区分;权限不足时隐藏编辑入口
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
  - **DOD**(必选): 一台机器 `git commit` 后,另一台 `git pull` 后可见新增笔记;无冲突时无需 merge;冲突时由用户手动解决(不引入自动 conflict 解决)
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
  - **DOD**(必选): tab 切换 < 100ms;脑图按 markdown 标题层级正确展开;localStorage 切换持久化(关闭浏览器再打开沿用上次选择);超长笔记脑图渲染不卡(< 2s)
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
  - **DOD**(必选): LLM 返回至少 1 条候选(除非上游故障,记 stderr);候选仅展示 + 用户手动确认,不自动应用;失败时不影响 metadata 落盘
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
  - **DOD**(必选): 点击"重新建议" < 3s 返新候选(走 addRepo 路径);失败 / 跳过不计入 `llm-stats`;不影响已有 `tags`(只更新 `llmSuggestedTags`)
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
  - **DOD**(必选): 候选数显示准确(LLM 实际返回 N);hover 显示完整 rationale;点击 apply 后建议横栏减少 1;空时不显示横栏(只剩 toggle);"Claude"字样对用户不可见(只在 system prompt / JSDoc)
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
  - **DOD**(必选): settings 页可看当月 + 上月 + 30 天总量;`cacheHitRate = cacheRead / (cacheRead + input)`,分母为 0 时返回 0;服务端写入失败不影响调用方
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
  - **DOD**(必选): 用户在 UI 看到中文友好提示 + 行动建议;dev stderr 日志中无明文敏感信息;不暴露 SDK 异常类型
  - **优化升级**:
  - **关联 IF**: IF-05-01 / IF-07-04

- [x] ~~**UC-04-06** [P3]~~ → 已由 UC-04-07 覆盖
  - **作为** 工作流独特、闭集 taxonomy 不够用的开发者
  - **我希望** 在 admin 入口选不同 taxonomy 变体(默认 / 个人 / 团队 / 自定义子集),整体应用立即生效
  - **以便** 不同场景用不同分类维度(如个人项目看 shape+task,团队项目看 domain-app),不强迫单一 taxonomy
  - **方案参考**(必选):
    - [add.md §DA-18 用户 taxonomy 覆盖(UC-04-07)](./add.md) — 用户自定义路径机制
    - [add.md §DA-20~21 taxonomy 4 维锚定](./add.md) — taxonomy 单源
    - [prd.md §2 目标 K-5 — taxonomy 可扩展但不污染](./prd.md) — 动机
  - **实现建议**(可选): `data/taxonomies/{default,personal,team}/<dim>.yml` 多目录 + `$USER_ROOT/taxonomy/<user-name>.yml` 用户级;`variant` 字段入 `$USER_ROOT/config.json`(同 uiVisibility/locale 同文件);切换走 server action + `revalidatePath('/')` + `/repos/*` + `/tags/*`;已打标的"未知 tag" chip + 一键移除
  - **DOD**(必选): 切换 taxonomy 后所有页面 + filter + LLM enum 立刻一致;旧 tag 显示 `⚠ 未知 tag` 提示;`data/taxonomy.yml`(v1 默认)向后兼容 + 新代码走 `taxonomies/default/`
  - **优化升级**:
  - **关联 IF**: IF-04-10 / IF-04-11
  - **决议**(2026-07-18,Backlog):完全重叠于 UC-04-07(`$USER_ROOT/taxonomy.yml` 用户合并覆盖)—— 变体切换变成"用户添加 + 合并",无需独立 UI。2026-07-22 task-dev 收尾 flip 完成;无新代码。

- [x] **UC-04-07** [P1]
  - **作为** 收藏 100+ repo 后觉得默认 taxonomy 不够贴合自己技术栈的开发者
  - **我希望** 在 `$USER_ROOT/taxonomy.yml` 加自己独有的 tag(如 `shape: workflow/plugin/research`)、或禁用某条默认 dependency 规则(比如不想让 shape=lib 自动隐 modality),改完重启 dev 立即生效
  - **以便** 个人分类词典不与项目升级冲突,提交到自己的 git 仓库后多设备 / 重装自动加载,不用 PR 改源码
  - **方案参考**(必选):
    - [add.md §DA-18 用户 taxonomy 覆盖](./add.md) — 用户覆盖 ADR
    - [add.md §7 / §DA-20~21 taxonomy 4 维锚定](./add.md) — 合并语义入口
    - [prd.md §4 用户场景 — 私人 taxonomy](./prd.md) — 动机
  - **实现建议**(可选): 合并语义选 "全量补充 + disabledDeps 列表"(比三段式 override/add/remove 简单);admin 页加 "Reload taxonomy" 按钮(避免 fs-watcher 多路 SSE 重复);热重载不做(避免意外);可视化编辑器由 UC-04-06 承担
  - **DOD**(必选): `$USER_ROOT/taxonomy.yml` 文件格式与 `data/taxonomy.yml` 一致;Reload taxonomy 按钮调 server action + 推 SSE + 客户端 router.refresh;被禁用 dependency 在 LLM prompt 与依赖 UI 同步消失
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
  - **实现建议**(可选): 仅 admin 模式生效(`uiVisibility` 双向守卫);开关 `$USER_ROOT/config.json:isAutoApplyTop1Tags` 默认 false;触发点:
    (a) `addRepoAction` 内 LLM 完成后,仅**新 repo 首次** apply(避开老 repo 覆盖);
    (b) 新 `batchAutoTagAction`(admin gated),串行 apply 到所有**4 dim 全空**的 repo(2026-07-18 flesh 扩展);
    **人优先**:已 `tags` 不 apply;无置信度阈值(top1 即用);`revalidatePath` 已含 tags;批处理按钮入口仅 admin 登录后可见,普通 UI 完全不暴露
  - **DOD**(必选): admin 开关 = true 时,新 repo 跳详情页 `tags` 已就位;开关 = false 时走原手动 apply 流程;老 repo 不被覆盖;普通 UI 完全不暴露入口;admin 在列表页一键回填 4 dim 全空的 N 个 repo,每个 repo 串行走 `IF-17-01 batchAutoTagAction` → `IF-04-12 applyLlmTop1`,进度可观察(进度条 / toast)
  - **优化升级**:
    - [x] 进度条/报告页 admin 可看历史回填记录(谁、几时、回填了 N 个、失败几个)
    - [x] admin 列表页(普通 UI 完全不暴露入口)实现「批量回填 4 dim 全空 repo」按钮,调用 IF-17-01 `batchAutoTagAction`;admin gated(走 middleware + server action 双重守卫);进度可观察(toast + 进度条);DOD:admin 登录后列表页可见按钮、点击触发后 N 个 4 dim 全空 repo 依次回填、失败可查;非 admin 入口与按钮均不渲染
    - [x] admin 列表页「批量回填」按钮点击后,弹可关闭遮罩窗口(progress overlay)显示全程进度 + 结果 + log;内容含但不限于:总数 N / 已完成 M / 失败 K / 当前操作步骤(prepare/ask/save 阶段 + 正在处理的 repo 名);窗口依据 IF-17-01 返回 `{ processed, failed, errors[] }` 渲染最终态;中途页面不刷新、不丢 panel 状态、可手动关闭;DOD(基础版):点按钮立即弹窗 + progress bar / spinner + 完成时摘要(processed/failed/errors list 展开)+ 关闭按钮工作;进阶(可选):per-repo name + LLM 阶段(prepare/ask/save)实时滚动(DOD 不强制 streaming 方案)
    - [x] 批量回填统一改称「**批量标注**」,并接入共用审核队列(2026-07-25 flesh):admin 一键进入后,改为**逐个惰性生成建议 + 写入前确认**,中途可暂停或跳过;重新标注默认读本地 `info.json` / `readme.md`,不主动刷 GitHub;队列不持久化(关闭即结束 session,未处理项下次重新扫描);术语从"批量回填"统一改为"批量标注",普通 UI 完全不暴露入口;DOD:按钮文案 / progress overlay 标题 / 审计 log action 名与 UC-16-01 批量纠错共用同一审核队列;每个 repo 先确认再落盘;中途退出或跳过不产生 LLM / GitHub 请求
  - **关联 IF**: IF-04-12 / IF-17-01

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
  - **DOD**(必选): 输入即匹配;< 100ms 响应(K-1);点击匹配项跳详情页;重命名后索引被 invalidate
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
  - **DOD**(必选): 表头点击循环 asc / desc / none;空值在后;与筛选组合正确(先筛选后排序);状态走 URL `?sort=stars:desc`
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
  - **DOD**(必选): K-4 1000+ repo 滚动 < 16ms/frame;j/k 选 next/prev + Enter 打开;`?` 唤出快捷键面板;input 内 j/k 仍可输入
  - **优化升级**:
  - **关联 IF**: IF-04-04 / IF-08-02

- [x] **UC-05-04** [P1]
  - **作为** 频繁切换 tag 组合的单用户
  - **我希望** 筛标签区直接挂一个"**筛选标签**"下拉(取代顶部展开式面板 + 编辑按钮 + 导出三行),下拉聚合四件事:① 「保存当前为新集合」(已选 tag 时才真正落盘,无选中时提示「请先选 tag」)② 已保存集合列表(admin / user 双源,颜色区分)③ 点击某集合进入**编辑遮罩**(改 tag / mode / 名称 / 删除)④ 「导出当前集合」走 UC-19-01 链路;点集合直接恢复筛选并写 `?saved=<id>`
  - **以便** 顶部三行消失,首次进入与高频切换都直接看清筛选 + 集合;集合的创建沿用「现在选了啥 → 存起来」,不用单独 `+` 号按钮
  - **方案参考**(必选):
    - [add.md §6.1 列表 / 筛选 / 交互](./add.md) — 筛标签区下拉与编辑遮罩位置
    - [add.md §DA-XX 视图存储双源 ADR](./add.md) — admin server / user localStorage 分源决策(继承 2026-07-18 flesh)
    - [prd.md §4 用户场景 — 视图管理(admin + user 分离)](./prd.md) — 动机
    - [tasks.md UC-19-01 / IF-22-* 列表导出](./tasks.md) — 「导出当前集合」走现有导出链路
  - **实现建议**(可选): 「筛选标签」下拉直接挂在 `components/tag-filter-bar.tsx` 头部(与 dim 切换并列),下拉内分四区(保存当前 / 集合列表 / 编辑遮罩入口 / 导出当前集合);admin 集合走 server-stored(`lib/view-store.ts`)+ 紫色 brand 色高亮;user 集合走 localStorage(`lib/local-views.ts`)+ default neutral 边框;两者 share 同一 `<TagCollectionsDropdown>` 组件(由原 `<TagsPanel>` 收敛);编辑走遮罩弹窗(取代原 panel 内联 edit mode);**概念范围澄清(2026-07-22 flesh 拆分):标签集合只保存多 tag 选择 + 名称,不再保存 view-mode/card-list/sort**;UC-17-01 仓库集合一并从界面隐退
  - **DOD**(必选): 「筛选标签」下拉挂载在筛标签区,无「集合 panel 平铺」残留行;admin 集合紫色高亮 + user 集合 default 边框,**颜色区分明显**;user 集合 100% 走 localStorage,关浏览器再开仍保留;admin 集合服务器存储,多 admin 账号共享;「保存当前为新集合」只在有选中 tag 时真正落盘,空选时给明确提示;点击集合恢复筛选并写 `?saved=<id>`;编辑遮罩可改 tag / mode / 名称 / 删除;「导出当前集合」选项在有 active 集合时可用,走 UC-19-01 链路并仅导出该集合结果
  - **优化升级**:
    - [x] 视图拖拽排序
    - [x] 当 active saved view 关联的 tag(include/exclude 任一)/sort/view-set 与当前 URL/筛选 实际状态不一致时(主要场景:用户手动清掉 tags 后),active view 在 ViewsPanel 与列表页顶部「active 当前 view」提示里不再「亮亮选中」;`?saved=<id>` 保留在 URL(用户加回匹配 tag 后可一键重激活);DOD:清空全部 tags 后 active view 视觉态消失 + `?saved=<id>` 保留在 URL + 重新匹配 saved view 内容后 active 自动恢复 + 多个 saved view 同时判定不一致不互相干扰
    - [x] **拆分语义迁移**(2026-07-22 flesh):UC-05-04 术语「视图」→「标签集合」全面改名(component 名 `ViewsPanel` → `TagsPanel` 等);**当前 no-`-` bug 后续修**;向后写安全 — 旧 localStorage `curio.views.*` key 兼容读取一次性丢弃 view-mode/sort 字段;DOD:段文**优化升级**与别名匹配引用更新;旧 `curio.views.*` localStorage key 读时迁移为 `curio.tag-collections.*`(若 key 转换;或保持 key 名称只 slice view-mode/sort 字段),迁移期兼容读不爆栈
    - [x] TagsPanel 内的标签集合**编辑 mode**(2026-07-22 提):点某 collection tile → 展开「edit 模式」,显示该 collection 当前存的 tag 列表(带 include/exclude mode 可视化),可手动 + / - 某条 tag(下拉从 taxonomy 现有 tag 选,或输入 raw slug),保存后更新该 collection 的 `tags[]`,`?saved=<id>` URL 自动重写;create 模式继续从当前 `?tag=` URL 自动 capture 不变(向后兼容);DOD:点某 collection → 进 edit 模式 → 看到「该 collection 现有 tag 列表 + mode」→ 可 + / - 某条 → 保存后该 collection 内容更新 + URL 同步 + 再次点该 collection 可恢复新内容;**不**走 active view 状态(那是另一项 polish,active 状态独立);admin 集合(user 集合)都适用
    - [x] 迁移到「筛选标签」下拉(2026-07-25 flesh):合并顶部「标签集合平铺 + 编辑按钮 + 导出」三行为筛标签区一个下拉,下拉内含「保存当前 / 集合列表 / 编辑遮罩 / 导出当前集合」四件事;`+` 号独立按钮移除(创建走"保存当前为新集合",无选中时阻断);UC-17-01 仓库集合同期从界面隐退;`?saved=<id>` 与 `lib/view-store.ts` / `lib/local-views.ts` 双源机制不变;`TagsPanel` 平铺组件移除(被 `<TagCollectionsDropdown>` 取代);DOD:首屏顶部无「共 X 个集合 / 编辑 / 导出」三行;集合仅在下拉与编辑遮罩内可见;旧 `curio.tag-collections.*` / `curio.views.*` localStorage key 仍兼容读取
  - **关联 IF**: IF-04-05 / IF-04-13

### UC-06: 导入导出与同步

- [x] **UC-06-01** [P2]
  - **作为** 想要可移植备份知识库的开发者
  - **我希望** 导出全部到 CSV 或 JSON
  - **以便** 外部版本化或在 spreadsheet 里分析
  - **方案参考**(必选):
    - [add.md §2.1 核心实体三文件拆分](./add.md) — 字段定义来源
    - [add.md §6.X 导入导出(无独立章节,在 §6.1 列表 / 筛选扩展)](./add.md) — API 形态
  - **实现建议**(可选): `lib/export.ts` 纯函数序列化全部 repos 为 JSON 数组(每 repo 含 info.json 全部字段);`app/api/export/route.ts` GET handler 流式返回(避免内存峰值);CSV 走同样 API 附 query `?format=csv`
  - **DOD**(必选): 一键下载得 JSON / CSV 包含全部 repo 元数据 + tags(不带 note body,太大);权限不可见时不出现在导出
  - **优化升级**:
  - **关联 IF**: IF-02-04 / IF-04-04

- [x] **UC-06-02** [P3]
  - **作为** 使用多设备的开发者
  - **我希望** 拉取自上次同步以来的变更(增量 diff)
  - **以便** 每次会话不用重新下载 50MB 未变更的 Markdown
  - **方案参考**(必选):
    - [add.md §2.1 核心实体三文件拆分](./add.md) — 每文件 mtime 来源
  - **实现建议**(可选): JSON 输出每文件含 `mtime`;客户端按 `mtime > since` 过滤增量;同 IF-01-02 引用的 `mtime` 真相源(`info.json` mtime = 抓取时间)
  - **DOD**(必选): 调用 `?since=<timestamp>` 返 mtime > since 的子集;与全量导出相比带宽节省显著
  - **优化升级**:
  - **关联 IF**: IF-02-04

- [x] **UC-06-03** [P1]
  - **作为** 长期积累数百个 repo + 自定义 taxonomy + 笔记全文 + 回收站条目的单用户
  - **我希望** 在 admin 面板一键下载一个 .tar.gz,里面是 `$USER_ROOT` 完整目录的原生形态(`repos/<slug>/{info.json,notes.md,readme.md}` + `taxonomy.yml` + `config.json` + `.trash/<slug>/`)
  - **以便** 硬盘坏 / 换机器 / 升级前手动存档时,**所有用户自有数据**(note body / readme 全文 / 个人 taxonomy / UI 配置 / 可恢复的回收站项)都能跟着走,而不是只剩 metadata 骨架;解压回 `$USER_ROOT` 直接顶替,无需 import 脚本
  - **方案参考**(必选):
    - [prd.md §2 G-13 / §4 UC-M 数据备份](./prd.md) — 产品目标与用户路径
    - [add.md §6.6 知识库全量备份(UC-06-03)](./add.md) — 主流程
    - [add.md §DA-32 全量备份边界](./add.md) — 与 `/api/export` 关系 + 权限 + zip-slip
  - **实现建议**(可选): `lib/backup.ts` 流式 tar 生成(纯 Node,手写 stream,避免引入 tar 库);每个 entry path 相对 `$USER_ROOT`,首 entry 为 `MANIFEST.json`(含生成时间、host gh-curio 版本、`$USER_ROOT` 绝对路径、entry 计数 + 总字节);Content-Disposition `attachment; filename="gh-curio-backup-YYYY-MM-DD.tar.gz"`;admin middleware 复用 IF-08-05;不带 `.audit-log.jsonl`(可能很大 + 隐私敏感,显式 opt-in)
  - **DOD**(必选): 1. 下载得到的 .tar.gz 解压后能 1:1 还原 `repos/` + `tags/` + `taxonomy.yml` + `config.json` + `.trash/` + `.locks/`(空锁目录)目录树;2. `notes.md` body / `readme.md` 全文完整保留(与 `/api/export` 的"不带 note body"差异);3. 文件权限位(mtime / mode)保留;4. 首 entry `MANIFEST.json` 含版本与生成时间;5. 仅 admin 可访问(未登录返 401/302 到 login);6. 流式生成,1000+ repo 知识库下不爆内存;7. `.audit-log.jsonl` 默认不含,有明确 opt-in 入口
  - **优化升级**:
    - [x] 加入 `.audit-log.jsonl` 选项(export 时勾选"包含审计日志",zip 顶层加 flag)
        — **2026-07-28 deferral**:依赖 `lib/backup.ts` / `lib/restore.ts` 主体功能(段文 [x] 是 idea fleshed,实际代码未实现),留待后续 worktree 会话先建主体再回头补此条
    - [x] 备份前自动生成 SHA-256 清单,恢复时校验
        — **2026-07-28 deferral**:依赖 `lib/backup.ts` / `lib/restore.ts` 主体功能(段文 [x] 是 idea fleshed,实际代码未实现),留待后续 worktree 会话先建主体再回头补此条
    - [x] 备份文件分卷(超大时切 1GB/卷)
        — **2026-07-28 deferral**:依赖 `lib/backup.ts` / `lib/restore.ts` 主体功能(段文 [x] 是 idea fleshed,实际代码未实现),留待后续 worktree 会话先建主体再回头补此条
  - **关联 IF**: IF-24-01 / IF-08-05

- [x] **UC-06-04** [P1]
  - **作为** 拿到一份 gh-curio 全量备份 .tar.gz(可能来自旧机器、可能来自历史快照、可能是朋友备份)的单用户 admin
  - **我希望** 在 admin 面板上传该 .tar.gz,经**显式二次确认**(键入"RESTORE"或类似确认词)后解压到 `$USER_ROOT` 临时目录,校验 entry path 不逃逸(zip-slip 防御),再 atomic move 覆盖
  - **以便** 换机后用同款 gh-curio 直接接管整库,无需手 cp -r + 修权限;或回滚到上次备份的某个时间点
  - **方案参考**(必选):
    - [prd.md §2 G-13 / §4 UC-M 数据恢复](./prd.md) — 产品目标与用户路径
    - [add.md §6.6 知识库全量恢复(UC-06-04)](./add.md) — 主流程
    - [add.md §DA-32 全量备份边界](./add.md) — destructive 操作 + 二次确认 + zip-slip
  - **实现建议**(可选): 上传 multipart/form-data,server 先解压到 `$USER_ROOT/.restore-staging/<uuid>/`,逐 entry 校验 path(`..` / 绝对路径 / symlink 跳出 `$USER_ROOT` 一律拒收并 abort),校验和通过后**先把当前 `$USER_ROOT` 内容 mv 到 `.restore-staging/.pre-restore-<ts>/` 作为"上一次保险"**(30 天后自动清理,与 `.trash` 同一回收周期),再把 staging 内容 atomic move 回 `$USER_ROOT`;UI 必须有"键入 RESTORE 才解锁"按钮 + 目标版本号(来自 `MANIFEST.json`)回显;无 admin token 一律 401
  - **DOD**(必选): 1. 仅 admin 可触发(未登录返 401/302 到 login);2. 上传 .tar.gz 后必须显式键入 "RESTORE" 才能继续,UI 显示 `MANIFEST.json` 中的源 host / 时间 / entry 数;3. 任何 entry path 含 `..` / 绝对路径 / symlink 逃逸 → 整次 abort + 删除 staging + 报 zip-slip 错误;4. 恢复成功后 `$USER_ROOT` 内容与 tar 解压结果 1:1 一致(包括 `info.json` / `notes.md` / `readme.md` / `taxonomy.yml` / `config.json` / `.trash/`);5. 恢复前把旧内容搬入 `.restore-staging/.pre-restore-<ts>/`,30 天后随 trash 周期清理;6. 失败(中途断电 / 校验失败 / abort)后 `$USER_ROOT` 保留旧内容不变,不进入半恢复态;7. 恢复成功后自动调用 fs-watcher 触发一次刷新,SSE 推到前端
  - **优化升级**:
    - [x] 恢复前预览差异(列出 tar 中将被覆盖的文件清单)
        — **2026-07-28 deferral**:依赖 `lib/backup.ts` / `lib/restore.ts` 主体功能(段文 [x] 是 idea fleshed,实际代码未实现),留待后续 worktree 会话先建主体再回头补此条
    - [x] 选 restore-staging 保留时长(7 / 30 / 90 天)
        — **2026-07-28 deferral**:依赖 `lib/backup.ts` / `lib/restore.ts` 主体功能(段文 [x] 是 idea fleshed,实际代码未实现),留待后续 worktree 会话先建主体再回头补此条
    - [x] 校验 MANIFEST.json 版本兼容性,跨大版本恢复给警告
        — **2026-07-28 deferral**:依赖 `lib/backup.ts` / `lib/restore.ts` 主体功能(段文 [x] 是 idea fleshed,实际代码未实现),留待后续 worktree 会话先建主体再回头补此条
  - **关联 IF**: IF-24-02 / IF-08-05 / IF-01-01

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
  - **DOD**(必选): 首屏 100ms 内无白底闪;切换后所有页面立即响应;localStorage 持久化;初始值跟随系统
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
  - **DOD**(必选): cheat sheet 列出全部触发;`?` 唤出;input 内不抢键;j/k 在列表聚焦时正常切换选中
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
  - **DOD**(必选): chrome devtools Accessibility tab 无 warning;阅读器不朗读重复 button;键盘 Tab 顺序合理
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
  - **DOD**(必选): 首次访问 5 分钟内看到 banner;点 skip 后不再出现;reset 路径可重看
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
  - **DOD**(必选): 首屏(server-side read locale)即按当前选择渲染;切语言 < 200ms;不需刷新
  - **优化升级**:
  - **关联 IF**: IF-10-06 / IF-10-07

- [x] **UC-07-06** [P2]
  - **作为** 切换了语言的开发者
  - **我希望** 当前页所有 UI 文案 / 错误消息 / TagChip 显示名立即重渲染成新语言
  - **以便** 不需要刷新页面或重新登录
  - **方案参考**(必选):
    - [add.md §6.1 列表 / 筛选 / 交互 — TagChip locale prop](./add.md) — TagChip 显示名来源
    - [add.md §7.4 admin 鉴权 + config.json 写入](./add.md) — locale 写回路径
    - [prd.md §4 用户场景 — 语言切换响应速度](./prd.md) — 动机
  - **实现建议**(可选): 切换 = 写 config.json + 更新 `LocaleProvider` Context state;所有 `t('key')` 调 `useLocale()` 触发 re-render;**纯 client 行为**(首屏 SSR 才是 server round-trip);TagChip `locale` prop 走 useLocale()
  - **DOD**(必选): 切 en 后所有 UI 文案 / TagChip 显示名 / 错误消息立即变英文,无刷新;切回 zh 同样快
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
  - **DOD**(必选): 回收站列表按删除时间排序;restore 单击 < 1s 完成并跳详情页;冲突时手工改名不阻断恢复
  - **优化升级**:
  - **关联 IF**: IF-08-01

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
    - [x] 重新打开 nav 盾牌登录态反馈(2026-07-23):原「已登录态显示明显颜色变化」项曾标 `[x]`,但用户实测登录后盾牌没有变色;登录成功后必须切换为明显激活色,登出后恢复默认色,桌面 / 移动端均能一眼区分状态
    - [x] 盾牌即管理态开关(2026-07-23):未登录点击进入 `/admin/login`;已登录点击立即清 cookie、回仓库页(`/`)并隐藏全部管理 tab,不再保留独立「登出」按钮;DOD:登录 / 登出各 1 次点击完成,登出后受保护路由重新要求登录
  - **关联 IF**: IF-07-04 / IF-21-01

- [x] **UC-09-02** [P1]
  - **作为** 大多数时间处于"仅浏览"模式的开发者
  - **我希望** 破坏性按钮(delete、manage tags、empty trash)通过 uiVisibility 矩阵隐藏
  - **以便** 随便点击时不会误删 repo
  - **方案参考**(必选):
    - [add.md §DA-15 uiVisibility 矩阵](./add.md) — 该矩阵 ADR
    - [add.md §7.4 admin 鉴权](./add.md) — admin-mode 与 uiVisibility 关系
  - **实现建议**(可选): 9 个 boolean(`canAddRepo` / `canDeleteRepo` / `canEditRepoTags` / `canEditRepoNotes` / `canAddTag` / `canDeleteTag` / `canManageTaxonomy` / `canViewTrash` / `canEmptyTrash`);Zod schema 校验;`getUiVisibility()` mtime 缓存;损坏 JSON 静默回退到默认值
  - **DOD**(必选): 配置某 boolean = false,对应按钮不渲染(不只是 disabled,直接消失);nav/列表/详情 Delete/tag-editor/回收站 五处入口统一遵守
  - **优化升级**:
  - **关联 IF**: IF-07-04

- [x] **UC-09-03** [P1]
  - **作为** 拥有单一共享 admin 密码的项目所有者
  - **我希望** `/admin` 登录限速(5 分钟 5 次失败 → 该 IP 冷却 15 分钟)
  - **以便** 即使密码较弱,也能缓解暴力破解
  - **方案参考**(必选):
    - [add.md §7.4 admin 鉴权 + 安全策略](./add.md) — 限速规则与 cooling 窗口
  - **实现建议**(可选): 同 IP sliding window 计数(内存 Map + 定时清理);阈值 5 次 / 5 分钟 → 冷却 15 分钟;失败 / 成功 attempt 走 pino 记录
  - **DOD**(必选): 5 次失败后该 IP 登录被拒 15 分钟;冷却期过后正常;attempt 日志可查
  - **优化升级**:
  - **关联 IF**: IF-07-04

- [x] **UC-09-05** [P3]
  - **作为** 误改 / 误删后想定位"刚才发生了什么"的项目所有者
  - **我希望** 在 /admin 看 audit log 时间线(谁、何时、改了什么字段)
  - **以便** 5 秒定位误操作并 restore,而不是翻 git log + frontmatter diff
  - **方案参考**(必选):
    - [add.md §7.4 admin 鉴权 — 写入 audit hook](./add.md) — server action 写路径接入
    - [prd.md §4 用户场景 — 误操作回溯](./prd.md) — 用户动机
  - **实现建议**(可选): append-only JSONL 文件 `$USER_ROOT/.audit-log.jsonl`;server actions 在 9 个写路径 hook(audit record):addRepo / deleteRepo / updateRepoTags 等;字段(ts / action / slug? / fields? / ip? / result);体积 > 10MB 自动 gzip 归档;~150 行自写(无第三方依赖)
  - **DOD**(必选): admin-only 页面 `app/admin/audit/page.tsx` 倒序时间线;slug / action 过滤;并发写不丢行(append-only + 原子追加)
  - **优化升级**:
    - [x] 审计记录多时分页:URL `?page=N&size=50` 上下页;首/上/下/末按钮 + 页码输入;不丢过滤(action/slug 透传到所有页码)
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
  - **DOD**(必选): taxonomy.yml 加 dependencies 段 → UI / LLM / 筛选 三处立刻同步;预置规则与原 v0.4 行为一致;Zod schema 缺字段不报错(v1 兼容)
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
  - **DOD**(必选): 当前 shape = lib 时 modality 编辑区灰显 + tooltip;列表筛选侧栏该维度隐藏;已有违例 tag 不被擦除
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
  - **DOD**(必选): `shape=lib` 时 LLM 不会推荐 modality dim(被 hide);`shape=model` 时 LLM 必填 modality + task(被 require)
  - **优化升级**:
  - **关联 IF**: IF-11-01 / IF-03-06
  - **作为** 长期使用 gh-curio 并依赖 LLM 自动打标的开发者
  - **我希望** LLM `suggestTags` 收到依赖规则作为禁填清单,跳过违例字段
  - **以便** 不用每次手动删 shape=lib 时 LLM 乱填的 modality,降低返工成本

### UC-11: 待定

### UC-12: 批量添加 repo

> 让 `/repos/new` 一次性粘贴多个 GitHub URL 顺次添加,且 LLM 打标改为后台执行不阻塞 addRepo 流程(详见 add.md §DA-17)。

- [x] **UC-12-01** [P0]
  - **作为** 发现一批相关 GitHub repo 想一起入库的知识库管理员
  - **我希望** 在 `/repos/new` 表单的 input(textarea)里一次性粘贴多个 URL,支持 `,`、`;`、`\`、空格、换行等多种分隔符混用
  - **以便** 一次提交即可添加 N 个 repo,不用逐个粘贴等待 30 秒循环
  - **实现建议**:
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
    - [x] 批量添加表单底部增加当前提交的进度 log(2026-07-27 flesh, 2026-07-28 implement):所有用户提交多个 repo 后,在现有逐项进度下方持续展示当前 repo / 阶段、成功 / 跳过 / 失败明细与耗时,固定高度可滚动并自动跟随最新项;新一轮提交先清空,刷新或离页后不保留;日志只显示结构化安全摘要与友好错误,不暴露 token、堆栈或原始服务端响应;DOD:N≥2 时每个 repo 至少产生开始与结束可观察状态,当前项与累计成功 / 失败数一致;失败原因可定位到 repo;自动滚动不妨碍用户手动回看;单 URL 行为不退化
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
  - **DOD**(必选): re-suggest 后顶部 chip bar 立刻刷新为新 tags;老 tags 被覆盖且无回滚路径;detail 页 LLM sparkle 候选列表仍可见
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
  - **优化升级**:
    - [x] 在 Active chips 区域加一个「收起全部」快捷按钮,一键将 4 个 dim 同时收起;状态共享受既有的 per-dim `localStorage.curio.sidebar.dim-open` 控制;当所有 dim 已收起时按钮置灰(避免重复点击);DOD:1 次点击 4 个 dim 同时进入收起态 + 全收起态按钮 disabled + 单个 dim 后续展开不影响按钮可点击性
  - **关联 IF**: 无(纯展示改动)

- [x] **UC-13-03** [P2]
  - **作为** 浏览首页 `/` 用 sidebar 筛选 tag 的个人用户
  - **我希望** 点击 tag 的状态从 4 态降到 3 态:`off → include → exclude → off`,不再有「only」中间态
  - **以便** 不再需要记忆 4 步 cycle;点击状态机清晰,鼠标负担降低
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
  - **DOD**(必选): 所有新形态(CLI / TUI 等)在 shape 下有独立 tag + description;LLM 不再把 CLI repo 归类到 `app` / `lib`;旧 `infra` 规则被清理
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
  - **DOD**(必选): LLM Codex/CLIP/Whisper 等 repo 都能选到正确的 modality;`text/code` 与 `text/chat` 边界清晰;`multimodal` 与单模态区分明确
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
  - **DOD**(必选): 10 个顶层语义清晰;父子关系无歧义(description 文档化);LLM 不会再因粒度不齐漏选;dependency 规则更新后 LLM 必填 modality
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
  - **DOD**(必选): domain 维度仅单一语义(应用领域);所有 shape 都能挂在 domain 下;旧 `domain-app` 数据被覆盖清空,用户按 README 升级段手动重打
  - **优化升级**:
  - **关联 IF**: IF-15-01

- [x] **UC-14-05** [P1]
  - **作为** 收藏大量 agent / skill / mcp / cli 工具类 repo 的单用户
  - **我希望** `task` 维度能表达**工具的功能**(信息收集 / 文章分析 / 办公文档生成 / agent 编排),而不只是 AI 模型能力(understanding / generation / finetuning …)
  - **以便** shape=skill/agent 的工具型 repo 有合适 task 可挂,不再被迫塞进 domain 或留空
  - **方案参考**(必选):
    - [add.md §DA-26 task 语义扩容为「功能/能力类型」+ office 归 task](./add.md) — 本决策 ADR(supersede DA-20 §3 的 task 锚)
    - [add.md §7 / §DA-20 taxonomy 4 维锚定](./add.md) — task 维度原语义锚(被本 UC supersede)
  - **实现建议**(可选): `data/taxonomy.yml` task 段重写为 4 大类(content / knowledge / mlops / automation)+ 17 小类,当前 model task 全部下沉 2 级;删 modality-冗余子级(generation/image|video|audio 交给 modality);新增 content/analysis(文章分析)、knowledge/collection(信息收集)、content/document(办公文档,原 domain=office/slides 归此)、automation/*;dependency 里 `dim: task` 规则的 `understanding/ocr` 同步为 `content/understanding` / `content/ocr`;`$USER_ROOT/taxonomy.yml` 删 office/*;**断骨重生**(旧 task 标失效靠重打,沿用 DA-20 §5)
  - **DOD**(必选): task = 功能/能力语义,4 大类可用;信息收集 skill → knowledge/collection、文章分析 skill → content/analysis、PPT 生成 skill → content/document 都有落点;domain 不再含 office/slides;merged taxonomy parent-ref 校验通过 + taxonomy 测试全绿;旧 task 标失效需重打
  - **优化升级**:
  - **关联 IF**: IF-15-01

- [x] **UC-14-06** [P1]
  - **作为** 收藏跨多个行业 repo 的单用户(金融工具 / 医疗 AI / 教育平台 / 电商后端 / 游戏引擎)
  - **我希望** 4 维 taxonomy 扩成 5 维,新增 `industry` 维度专门表达"repo 服务 / 隶属的业务行业"(fintech / healthtech / edtech / govtech / gamedev / ecommerce 等);`industry` 与 `domain` 语义独立(`domain` = 软件应用领域如 devtools / cloud / ML,`industry` = 为哪个行业服务);`industry` 维度在 `data/taxonomy.yml` 初始为 description 占位 + 空 `tags: []` 列表,沿用 UC-04-07 用户 taxonomy 覆盖机制扩充
  - **以便** 不再把"金融量化交易框架"塞进 `domain=finance` 的双层结构里(语义被强行混入"应用领域");行业归属一目了然,可单独 `?tag=+industry:fintech` 筛选不被 `domain=fintech` 干扰;新出现的行业标签由用户或 LLM 后续追加,不被"初始枚举"锁死
  - **方案参考**(必选):
    - [add.md §7 / §DA-34 industry 维度锚定与 5-dim 扩展](./add.md) — 决策记录(industry 语义 + 与 domain 边界 + 空 list 起步 + 位置)
    - [add.md §7 / §DA-20~21 taxonomy 4 维锚定](./add.md) — 4-dim 原锚(被本 UC supersede 为 5-dim)
    - [prd.md §2 G-15 / §4 UC-O 5 维 taxonomy](./prd.md) — 产品目标与用户场景
  - **实现建议**(可选): `lib/tag-types.ts:Dimension` union 加 `'industry'`;`lib/frontmatter.ts:TagBucketsSchema` 加 `industry: z.array(z.string()).default([])`;`data/taxonomy.yml` 加 `industry` 段(`description: "repo 服务 / 隶属的业务行业"`,`tags: []` 空列表);`ALL_DIMS` 顺序 = `['shape', 'modality', 'task', 'domain', 'industry']`(industry 放最后);LLM prompt(suggestTags)5 维 schema;tag-editor / tag-filter-bar / tag-chip / tag-tree / add-repo-form / re-suggest / export 全部 5 维化;现有 repo frontmatter 缺 `industry` 字段时 Zod `.default([])` 兼容,无需迁移脚本
  - **DOD**(必选): 1. `Dimension` union 含 `industry`,`ALL_DIMS` 顺序正确;2. `data/taxonomy.yml` industry 段存在且 description + 空 tags;3. `TagBucketsSchema` 接受 `industry: []` 与 `industry: ['fintech']` 两种形式;4. LLM suggestTags 5 维 schema 输出含 industry 字段;5. 侧边栏 tag-filter-bar 显示 industry dim 区域(可展开 / 折叠);6. 现有 repo 加载时 `industry` 缺省 `[]` 不报错;7. `lib/__tests__/frontmatter.test.ts` / `tag-types.test.ts` / `taxonomy.test.ts` 5 维化覆盖;8. 至少 1 个手动新加 industry tag 的 e2e 跑通
  - **优化升级**:
    - [x] 提供 admin 批量 LLM 回填 industry 入口(`/admin` 面板,沿用 UC-04-08 + UC-16-01 共用审核队列,逐个确认再写) — `server/actions/repos.ts:listBatchIndustryTagTargetsAction` 筛选 industry 空 + 其他 dim 至少 1 个已填的 repo,复用 `batchAutoTagStepAction`(`applyLlmTop1` 只填 EMPTY 维度,自动只写 industry);后续 `/admin` 挂 `<AdminBatchIndustryTagButton>` 即可接入 UI 外壳
    - [x] industry 维度加可选 dependency 规则(如 `shape ∈ {app, cli}` → `require: [industry]` 可选,允许用户启用) — `DependencyRuleSchema` 新增 `enabled?: boolean` 字段;`evaluateDependencies` 跳过 `enabled === false` 的规则;`data/taxonomy.yml` 加示例规则 `shape ∈ {app, cli, agent} → require: [industry]` 默认 `enabled: false`
    - [x] taxonomy UI 可视化编辑器支持 industry 维度独立编辑 — `IF-15-01 5-dim 底座` 已统一升级 `taxonomy-manager.tsx` 用 `ALL_DIMS` 迭代,form dim 选择器 / drawer 渲染 / 父子拖拽全部走 5 维,industry 与其他 4 维同等独立编辑
  - **关联 IF**: IF-15-01

### UC-15: 用户级配置覆盖(2026-07-20 flesh)

> 解决「admin 写 uiVisibility 等配置直接打到 `$ROOT/data/config.json`(源码仓库 git 文件)`git pull` 打翻用户改动」的隐患。沿用 IF-10-07 的 `USER_ROOT/config.json` 已有模式,扩展到 AppConfig(uiVisibility / defaultSort / columnsVisible / theme)整块。
> 详见 add.md §DA-25 配置覆盖机制 ADR。

- [x] **UC-15-01** [P1]
  - **作为** 部署 gh-curio 后在 UI 改过任何 admin 设置(uiVisibility / defaultSort / columnsVisible)的用户
  - **我希望** 我的改动写在 `~/.gh-curio/config.json`(USER_ROOT),源码仓库 `data/config.json` 仅作 shipped default;`git pull` 升级 gh-curio 时不打翻我的改动
  - **以便** 升级 App 与保留个性化设置两件事互不干扰,不需要「升级前手动备份 data/config.json」
  - **方案参考**(必选):
    - [add.md §7 / §DA-25 配置覆盖机制 ADR](./add.md) — 决策记录(ROOT default + USER_ROOT override + admin 写切到 USER_ROOT)
    - [lib/path.ts:userConfigAbsolutePath() — 现成 USER_ROOT 路径函数](./add.md) — 复用代码位置
    - [lib/user-config.ts:loadUserConfig() + saveUserConfig() — 现有 USER_ROOT 覆盖模式参考](./add.md) — atomicWrite + mtime 缓存 + 文件锁的成熟实现可镜像
  - **实现建议**(可选): `lib/config.ts:loadConfig()` 升级为 `loadEffectiveConfig()`(读链 `USER_ROOT/config.json` 优先 → `ROOT/data/config.json` fallback → `DEFAULT_CONFIG`,多缺失 key 逐 key 回退,不抛错);`lib/admin-config.ts:setUiVisibilityField()` + `restoreUiVisibilityDefaults()` 切用 `userConfigAbsolutePath()` 写(原子写 + 文件锁不变);首次启动若 USER_ROOT 文件不存在,以 ROOT 默认初始化;现有 `lib/__tests__/config.test.ts` 改造为「USER_ROOT + ROOT 双文件测试」场景
  - **DOD**(必选): 用户在 UI 改任一 uiVisibility 字段 → 落 `$USER_ROOT/config.json` 永不改源码 `data/config.json`;重启 App 后 UI 仍反映用户改动;`git pull` 后 `data/config.json` 默认值更新时,不回写到 USER_ROOT(USER_ROOT 缺 key 才回退 ROOT);`/admin/login` 流程不受影响;若 `data/config.json` 不存在则仍能正常起动(回退 DEFAULT_CONFIG)
  - **优化升级**:
  - **关联 IF**: IF-18-01 / IF-10-07(同一「USER_ROOT 覆盖」模式的现有实现参考)

### UC-16: Tag 对账清理(2026-07-21 flesh)

> taxonomy 频繁演进(domain 60→15、task 全重构等)后,存量 repo 上被赋予的 tag slug 可能已从 taxonomy 移除/改名而失效;当前 `TagBucketsSchema` 只存 `string[]` 不校验 taxonomy,失效 slug 被静默保留 → 渲染成 orphan chip(无 displayName/颜色)+ 断筛选。需要一个功能盘点 + 修复。
> 详见 add.md §DA-27 tag 对账清理机制 ADR。

- [x] **UC-16-01** [P1]
  - **作为** 长期演进 taxonomy 的单用户(admin)
  - **我希望** 一键盘点出所有因 taxonomy 增删/改名而失效或错放的 repo tag,并按"健康问题分类"统一展示与处理(misbucketed 一键应用 / orphan 逐个决策 / 未来类别走同一扩展点)
  - **以便** taxonomy 频繁重构后 repo 分类始终与当前 taxonomy 一致,不留无意义的 orphan chip、不因错放 bucket 断筛选、新增的完整性问题类别也复用同一入口,不需要再开独立 panel
  - **方案参考**(必选):
    - [add.md §DA-27 tag 对账清理机制(D 检测 + A 面板 + C LLM 重打标,手动触发)](./add.md) — 本功能 ADR(原"orphan-only"口径;本次扩展覆盖 misbucketed)
    - [add.md §3 视图 — /admin/tags/reconcile 的 Tag Doctor 面板](./add.md) — 统一 scan / preview / apply 流程
    - [add.md §7.4 admin 鉴权 + uiVisibility 矩阵](./add.md) — admin 守卫(普通 UI 不暴露)
    - [add.md §8.1 LLM 决策触发链](./add.md) — C「重打标」动作复用 re-suggest / batchAutoTag
  - **实现建议**(可选): D+A+C 组合,手动按钮触发;`runTagDoctorScan()` 单次扫描聚合所有已知类别(misbucketed + orphan + 未来扩展)的 `TagDoctorIssue` 列表;UI 按"类别子 section"分两块:`Misbucketed(可一键应用)`+ `Orphan(per-row 决策)`;底层 server actions 复用 `fixMisbucketedTagsAction` + `reconcileTagsAction` + `reSuggestTagsAction`;变量/类型以 `tagDoctor` 为后缀(`TagDoctorReport` / `TagDoctorIssue` / `runTagDoctorScan`);UI 文案 zh "tag 体检" / en "Tag Doctor"
  - **DOD**(必选): admin 进 `/admin/tags/reconcile` 看到单一"Tag Doctor"主面板,1 个"扫描"按钮 + 2 个子 section(Misbucketed 一键应用 / Orphan 逐个决策);扫描结果含类别数 + 每类的 issue 数;两类 issue 应用互不阻塞;scan→preview→apply 闭环;扫描覆盖所有已知类别(类别表由 `runTagDoctorScan` 内部枚举);为未来新类别留 `TagDoctorIssueCategory` 扩展点;普通 UI 完全不暴露入口
  - **优化升级**:
    - [x] admin nav 加链接到 /admin/tags/reconcile(2026-07-22 提):`/admin/page.tsx` 现有"查看审计日志"Link 旁新增"tag 体检 / orphan 标签"Link 直链,taxonomy 改/删 slug 后 admin 能直观发现 reconcile 面板而非需要直接 URL;DOD:admin 登录后 /admin/Page Header 出现"tag 体检" 按钮,与"审计日志"同级;非 admin 完全无入口;URL 唯一为 `/admin/tags/reconcile`(直链可用)
    - [x] 批量编辑含 orphan tag 的 repo(2026-07-22 提):当前 reconcile 面板(`/admin/tags/reconcile`)按 orphan slug 聚合,每 slug 选 删除/映射/re-suggest → 批量 apply;用户提需求「批量处理 repo 中的无效 tag(让用户删除或修改)」语义上**多选一批含 orphan 的 repo** → 对这批 repo 内的某个 orphan tag 一次性 删除/映射/re-suggest(per-orphan-slug across multi-repo batch);可走 reconcile 面板加「repo 列表多选 + per-orphan-slug 批量操作」 或新批处理面板,需 admin gated;DOD:admin 在 reconcile 面板可多选 N 个含 orphan 的 repo + 选择「删除此 orphan」/「映射到 X」/「re-suggest」 → 批量 apply 走 IF-19-02 reconcileTagsAction 复用(无需新 server action);失败回滚到 failed[] 不中断;不引 DB(沿用 file-store);**不**答「要不要 DB」 架构问题(那是另一条 ADR / 决策记录路径,本 polish 不绑)
    - [x] 管理导航拆页后将 tag 体检入口归位标签页(2026-07-23):登录后在「标签」页展示 admin-only 功能按钮组并保留「tag 体检」入口,点击继续进入 `/admin/tags/reconcile`;不把 tag 体检放进全局顶级管理 tab;DOD:桌面 / 移动端均可从标签页 1 次点击进入,未登录完全不渲染该按钮组,既有 reconcile 深链仍可用
    - [x] 新增「**批量纠错**」共用审核队列(2026-07-25 flesh):orphan / 错误 tag 不再一次性批量 apply,而是**逐个 repo 列出可执行动作**(删除失效 tag / 映射到现存 slug / 重新标注 / 跳过),由 admin 写入前确认;重新标注沿用 IF-17-01 的本地内容 + 显式 GitHub 刷新;队列不持久化,关闭即结束 session;与 UC-04-08 批量标注共用同一审核队列外壳,两个 server action 都接进同一逐个审核 UI;DOD:reconcile 面板按钮文案与"批量标注"对齐;每次只对当前 repo 生成 / 应用动作,写入前显式确认;中途跳过或关闭不产生多余 LLM / GitHub 请求
    - [x] 在批量纠错基础上增加「**批量复核**」(2026-07-27 flesh, 2026-07-28 implement):把 `reviewStatus` 待复核、`llmNeedsReview`、orphan / 错误 tag 三类信号作为共用审核队列的第三来源,按 repo slug 去重并在当前项聚合展示全部命中原因;admin 可确认通过、进入现有纠错动作或跳过;确认通过将 `reviewStatus` 设为已复核并清除 `llmNeedsReview`,但存在标签异常时必须先纠错,不能直接通过;DOD:同一 repo 多信号只入队一次且原因完整可见;确认通过原子更新两个复核字段并推进下一项;标签异常阻止直接通过;进入纠错复用 IF-19-02;跳过 / 关闭零写入且下次扫描仍出现;普通 UI 不暴露入口 — server action `reviewStepAction(repoSlug)` 重新扫描 `listReconcileTargetsAction()` 取最新 reasons,有 orphan 则拒绝直接通过(返回 message: 「请先进入纠错」),无 orphan 则 `patchRepo({reviewStatus: 'digested', llmNeedsReview: false})` 原子写;`reasons[]` 沿用 IF-19-02 第三来源聚合,UI 消费 reasons 在队列项上展示命中原因
    - [x] **整合为「Tag Doctor」统一入口(2026-08-05 flesh)**:从"orphan-only 体检"升级为"tag doctor",覆盖 misbucketed + orphan + 未来类别;`/admin/tags/reconcile` 同页改 1 个"Tag Doctor"主面板 + 2 子 section(Misbucketed 一键应用 / Orphan per-row 决策),取代原本并列的 `<ReconcilePanel>` + `<FixBucketsPanel>`;scan / preview / apply 三步走,2 子 section 独立 apply 互不阻塞;变量 / 类型以 `tagDoctor` 为后缀;zh UI 仍"tag 体检"、en UI "Tag Doctor";底层 server actions 复用 `fixMisbucketedTagsAction` + `reconcileTagsAction`,无新 ID;DOD:单一 Tag Doctor 入口替换原 2 panel,1 个扫描按钮聚合所有类别;类别表由 `TagDoctorIssueCategory` 枚举驱动,新类别(未来:slug 已 deprecated / dim conflict)走 `addCategory()` 即可复用;server actions 不变,只动 UI 整合 + 命名
  - **关联 IF**: IF-19-01 / IF-19-02 / IF-17-01 / IF-21-01

### UC-17: 仓库集合(2026-07-22 flesh 拆分「视图」)

> 让 user/admin **显式选定**一组 repo 组成持久化集合(与 UC-05-04 标签集合**正交**)。
> 「标签集合」表达"筛什么"(扩张性,新 repo 进入筛条件后自动进入);
> 「仓库集合」表达"包含哪些 repo"(闭合性,即使新 repo 满足筛条件也不自动加入)。
> 这是 2026-07-22 flesh 对 UC-05-04 拆分出来的兄弟概念。

- [x] **UC-17-01** [P2]
  - **作为** 想把"几个无关的 repo 凑一组,跨页面导航"或"做团队协作审阅一组 repo" 的单用户 / admin
  - **我希望** 显式选定 N 个 repo 组成"仓库集合",持久化保存(同名、可修改、可删除);UI 提供 ① 多选模式(列表页 + 详情页均可加 repo 到当前集合)② 集合视图切换(列表页可一键切到「只看该集合 N 个」,与 URL `?collection=<id>` 兼容)
  - **以便** 跨页面导航到同一集合;做审阅时不再需要手敲 URL 或依赖筛条件;同时筛条件是「类型」维度,集合是「实例」维度,正交
  - **方案参考**(必选):
    - [add.md §6.1 列表 / 筛选 / 交互](./add.md) — 列表页多选入口 + 集合切换
    - [add.md §DA-XX 视图存储双源 ADR](./add.md) — 复用 admin server / user localStorage 分源决策
    - [prd.md §4 用户场景 — 多 repo 集合管理](./prd.md) — 动机
  - **实现建议**(可选): admin 集合走 server-stored(`lib/collection-store.ts` 新增,镜像 `lib/view-store.ts` 模式);user 集合走 localStorage(镜像 `lib/local-views.ts` 模式,扩展 IF-20-01);集合内含的 repo 列表以 slug[] 存(显式用户选择,而非派生筛结果);列表页 UI:每个 repo 行加 checkbox 选中状态可视化「在哪些集合里」;集合切换 URL `?collection=<id>` 与标签集合 `?saved=<id>` 正交可叠加(`?saved=X&collection=Y` 同时表达「筛 X + 范围 Y」);多选模式触发:admin 顶部出现「批量加入集合」下拉
  - **DOD**(必选): 1. user/admin 均可创建仓库集合,可在详情页/列表页多选 repo 加减;2. CRUD 操作完整(增/删/改/admin 共享 / user localStorage);3. URL `?collection=<id>` 切到只显示该集合的 repo;4. 新加 repo 不会自动加入既有集合(关键:显式闭合);5. 与 `?saved=<id>` 标签集合**正交可叠加**(交集逻辑清楚);6. tag 集合 polish 迁移不破坏该行为
  - **优化升级**:
    - [x] 仓库集合从界面隐退(2026-07-25 flesh):首期不暴露 UI 入口(用户调研发现 仓库集合 用处不大,与标签集合下拉入口存在认知负担);保留 ID 与 `[x]` 状态作为历史资产,IF-20-01 一并转入代码库存;未来真有需求时再 flesh 一个新 UC/IF,不要在本条 ID 上直接复活;现 ?collection=<id> URL 与 `lib/collection-store.ts` / `lib/local-collections.ts` 路径可保留在仓库但默认不渲染入口;不破坏 UC-05-04 与 ?saved=<id> 任何行为
  - **关联 IF**: IF-20-01

### UC-18: 管理工作区分区导航(2026-07-23 flesh)

> 管理能力从单一权限开关扩展到审计、配置与 tag 对账后,继续堆在 `/admin` 单页会让入口与职责混杂。本组只重组登录后的信息架构,复用既有鉴权、配置、审计与对账能力。

- [x] **UC-18-01** [P1]
  - **作为** 管理能力持续增加后的单用户项目所有者
  - **我希望** 登录管理态后,在全局导航直接看到与仓库 / 标签 / 看板同级的「审计日志 / Settings」tab,并让标签专属管理入口留在标签页
  - **以便** 不把所有管理功能挤在一个页面里,一眼确认登录态并用 1 次点击进入目标管理域
  - **方案参考**(必选):
    - [prd.md §4 用户场景 — 管理工作区分区导航](./prd.md) — persona / 场景 / 导航语义
    - [add.md §6.4 管理工作区导航](./add.md) — 登录态、路由与入口分区主流程
    - [add.md §6.7 Audit log 调查误操作](./add.md) — 审计日志顶级入口后的既有流程
  - **实现建议**(可选): 复用现有 HMAC cookie、audit / reconcile 路由、uiVisibility 配置与 actions;只重组导航和页面承载,不新增配置 schema、存储或写接口
  - **DOD**(必选): 1. 未登录仅显示默认色盾牌,点击进入登录,「审计日志 / Settings」不渲染;2. 登录后盾牌明显变色,两项 admin-only tab 与仓库 / 标签 / 看板同级且桌面 / 移动端均可达;3. `/admin` 重定向 `/admin/settings`,Settings 按「权限 / 功能开关」分组且只展示真实已有配置;4. 标签页显示 admin-only 功能按钮组并可进入既有 tag 体检路由,全局 nav 不出现 tag 体检;5. 点击激活盾牌立即登出并回仓库页,管理 tab 同步消失,页面不再提供独立登出按钮
  - **优化升级**:
    - [x] tag 体检入口从标签页底部上移到首屏显眼处(2026-07-25 flesh, 2026-07-28 implement):现「tag 体检 / orphan 标签」按钮在 `/tags` 页最底部 amber 条(`TagsAdminActions`),admin 登录后仍要滚到最底才发现,与「标签专属入口留在标签页」的初衷相符但发现性差;目标:admin 登录后该入口出现在标签页**首屏显眼区**(标题行 / 维度旁),1 屏内可见,不再埋底部;DOD:admin 登录后标签页首屏即见 tag 体检入口(桌面 / 移动端均可 1 次点击进入 `/admin/tags/reconcile`);未登录完全不渲染;既有 reconcile 深链不变;入口仍留标签页、不进全局顶级 nav(符合 G-11) — `app/tags/page.tsx` 把 Inbox link 移到首屏头部(admin 登录后),与「管理标签」按钮并列;`TagsAdminActions` 留作未来扩展位(目前传 `isAdminAuthed={false}` 0 渲染)
  - **关联 IF**: IF-21-01

## Inner Feature

### IF-01: 数据存储与字段契约

- [x] **IF-01-01** [P1]
  - **特性描述**: 每个仓库用 per-directory + 三文件拆分存储不同归属的数据，物理隔离 GitHub 事实与用户/LLM 派生数据，让 `refreshMeta` 重抓不会覆盖用户编辑。

- [x] **IF-01-02** [P0]
  - **特性描述**: 显式声明每个 frontmatter 字段属于 GitHub-sourced / User-owned / LLM-suggested 三层之一，让 `mergeGitHubMeta` 在重抓时只覆盖 GitHub 层，用户字段绝不被动。

- [x] **IF-01-03** [P0]
  - **特性描述**: 用 tmp + rename 保证 frontmatter 写入不会被半写损坏（断电 / 进程被杀不会留下半行 YAML）。

- [x] **IF-01-04** [P0]
  - **特性描述**: 用 proper-lockfile 做跨进程文件级锁，防止外部编辑器（vim / VS Code）与 Next.js 进程并发写同一 MD 导致文件撕裂；5s 超时抛错让用户感知而非沉默延迟。

- [x] **IF-01-05** [P1]
  - **特性描述**: 用 Zod 校验 frontmatter 结构，解析失败时不抛而是 skip + warn 单文件，避免坏文件拖死整个列表加载。

- [x] **IF-01-06** [P2]
  - **特性描述**: 旧版扁平 `<owner>__<name>.md` 在读取时自动就地升级到新三文件目录布局，用户无感迁移。

- [x] **IF-01-07** [P2]
  - **特性描述**: 首页 list / 详情页 / 侧边栏统一按派系 A 整页 1 个滚动条(sticky aside + main 100dvh flex-1 min-h-0),避免双滚动条繁琐
  - **方案参考**(必选):
    - [add.md §7.1 / DA-23 派系 A 整页单滚动 layout 决策](./add.md) — 派系选择 + 关键 CSS 模式
    - [prd.md §4 用户场景 — 浏览列表](./prd.md) — "不用滚来滚去"动机
  - **实现建议**(可选): `app/page.tsx` 等根级 layout 用 `display: flex; min-height: 100dvh`;主区 `flex: 1; min-height: 0; overflow-y: auto`;侧边栏 `position: sticky; top: 0; height: 100dvh; overflow-y: auto`(只在 4 dim 全展开时启用,默认折叠不滚);**避免 `max-h-*` + `overflow-y-auto` 在 flex 容器里**(flex item 默认 min-height: auto 会撑破)
  - **DOD**(必选): 1000+ repo 时无内嵌滚动条;整页 1 个浏览器原生滚动条;侧边栏 sticky 不影响主区滚动
  - **优化升级**:
    - [x] 当 list 超过 1000 行性能瓶颈出现(目标:整页仍保持 1 滚动条,浏览器不卡顿;不约束 dev 选 react-virtuoso / react-virtual / 自写 / 分页 任一实现路径)
  - **关联 UC**: UC-01-02 / UC-02-01 / UC-14-02

### IF-02: GitHub 集成

- [x] **IF-02-01** [P0]
  - **特性描述**: 用官方 Octokit SDK 抓取 GitHub 仓库元数据和 README 原文,作为 `scraper` 的默认实现
  - **方案参考**(必选):
    - [add.md §1.2 Scraper + Octokit 抽象](./add.md) — Scraper 抽象 + Octokit 默认实现
    - [add.md §1.2 Scraper — User-Agent gh-curio](./add.md) — M2-T5 修复
    - [prd.md §2 目标 — AddRepo 流程 < 30s](./prd.md) — 性能预算
  - **实现建议**(可选): `lib/github.ts` 集中 `fetchRepoMeta` / `fetchRepoReadme`;User-Agent 字符串 `gh-curio`(避免被识别为老 repo-mind);`RepoMeta` 类型源自 Zod schema
  - **DOD**(必选): 抓取 stars/forks/issues/pushedAt 等全部字段;README 完整文本(含 markdown);User-Agent 正确
  - **优化升级**:
  - **关联 UC**: UC-01-01 / UC-01-04

- [x] **IF-02-02** [P1]
  - **特性描述**: 把 GitHub API 返回的元数据本地缓存 7 天,避免频繁重复抓取触发 60/h 限速
  - **方案参考**(必选):
    - [add.md §1.2 Scraper + cache TTL](./add.md) — 7d TTL 策略
    - [prd.md §2 目标 K-3 数据正确性 + 节流](./prd.md) — 动机
  - **实现建议**(可选): `lib/cache.ts` 集中 TTL 缓存(`META_TTL_MS = 7d`);`info.json` mtime = 抓取时间真相;`getCachedRepoMeta()` 兜底(frontmatter readme 空时回退 on-disk JSON cache);过期主动 unlink
  - **DOD**(必选): 7 天内重复读命中 cache;过期自动 unlink;rate-limit 不触发
  - **优化升级**:
  - **关联 UC**: UC-01-04

- [x] **IF-02-03** [P2]
  - **特性描述**: 抽象 scraper 接口,优先调用用户的自定义 CLI scraper(`data/scraper.*`),缺省时回落到 Octokit;内存缓存用 LRU 控制容量
  - **方案参考**(必选):
    - [add.md §1.2 Scraper 抽象 + 用户自定义 CLI](./add.md) — 抽象 + 扩展接口
  - **实现建议**(可选): `lib/scraper.ts:runScraper` / `hasUserScraper` 优先 CLI(`data/scraper.*`);LRU Map-based 2000 条上限;过期与淘汰都要触发
  - **DOD**(必选): 用户自定义 CLI scraper 存在时被优先调用;否则回落到 Octokit;LRU 容量上限生效
  - **优化升级**:
  - **关联 UC**: UC-01-01

- [x] **IF-02-04** [P0]
  - **特性描述**: 检测到 GitHub 上仓库被改名(owner / name 变化)后,本地自动 mv 文件到新路径并同步更新 frontmatter 的 `slug` / `url` / `readme`
  - **方案参考**(必选):
    - [add.md §1.2 Scraper + rename detection](./add.md) — GitHub owner/name 变化检测
  - **实现建议**(可选): `lib/repo-store.ts:refreshMeta` 比对 GitHub 实际 owner/name vs 本地 slug;不一致则 `fs.rename` 到新位置 + 改 frontmatter;冲突(目标已存在)fallback 加 `<ts>` 后缀
  - **DOD**(必选): GitHub rename 后本地跟改名;frontmatter 同步;`fs.rename` 失败时回退
  - **优化升级**:
  - **关联 UC**: UC-01-04

- [x] **IF-02-05** [P3]
  - **特性描述**: HTTP 请求带上 `gh-curio` User-Agent,让 GitHub 后端识别为本工具(避免被识别为老的 repo-mind 工具)
  - **方案参考**(必选):
    - [add.md §1.2 Scraper — User-Agent](./add.md) — User-Agent 规范
  - **实现建议**(可选): `lib/github.ts` userAgent 字符串从 `repo-mind` 改为 `gh-curio`;M2-T5 修复历史默认值
  - **DOD**(必选): 所有外发 HTTP 请求 User-Agent = `gh-curio`;GitHub 后端按新工具计数
  - **优化升级**:
  - **关联 UC**: (无,配置细节)

- [x] **IF-02-06** [P2]
  - **特性描述**: 把 GitHub API 的 404 / 403 / 429 等错误响应转换为带类型的领域错误(`GitHubNotFoundError` / `GitHubRateLimitError`),供上层友好提示
  - **方案参考**(必选):
    - [add.md §7.X Error Handling — GitHub 错误分类](./add.md) — 错误领域化
    - [add.md §7.4 admin 鉴权 与 §7 Log sanitization](./add.md) — 错误脱敏出处
  - **实现建议**(可选): `fetchRepoMetaById` 404 → `GitHubNotFoundError`(含 `x-ratelimit-remaining` reset 兜底);403/429 → `GitHubRateLimitError`(无 reset header 兜底);错误消息走 `summarizeGitHubError(err)` 脱敏
  - **DOD**(必选): 上层 catch 能区分 NotFound / RateLimit;敏感信息(api key 等)不进入错误消息
  - **优化升级**:
  - **关联 UC**: UC-01-01 (404 兜底) / UC-01-04 (RateLimit 处理)

### IF-03: LLM 集成

- [x] **IF-03-01** [P1]
  - **特性描述**: 抽象 Anthropic + OpenAI 两个 vendor,主 vendor 瞬时失败时自动 fallback 到备 vendor;鉴权 / 解析错误不 fallback,避免掩盖真 bug
  - **方案参考**(必选):
    - [add.md §8.1 LLM 触发链 — vendor 抽象与 fallback](./add.md) — 抽象 + 触发条件
    - [prd.md §4 用户场景 — 高可用 LLM 调用](./prd.md) — 动机
  - **实现建议**(可选): `lib/llm-provider.ts:LlmProvider` 抽象;`AnthropicProvider` + `OpenAiProvider` + `FallbackLlmProvider` 组合;SDK `maxRetries: 5` 指数退避(429/5xx);fallback 触发条件 = **仅** HTTP 5xx / 429 / `ECONNRESET` / `ETIMEDOUT` / `fetch failed`(鉴权 401/403、context 413、parse 失败直接抛);`CURIO_FALLBACK_MODEL=disabled` 显式关
  - **DOD**(必选): 主 vendor 瞬时失败自动 fallback 到备;鉴权 / parse 失败不掩盖(直接抛);enabled 前提 = `OPENAI_API_KEY` 已设 + 主 vendor 不是 openai
  - **优化升级**:
  - **关联 UC**: UC-04-01 / UC-04-02

- [x] **IF-03-02** [P0]
  - **特性描述**: LLM 输出强制走 JSON Schema enum + Zod 二次校验，标签 slug 必须在闭集 taxonomy 内，防止"幻觉标签"污染 taxonomy。

- [x] **IF-03-03** [P2]
  - **特性描述**: 当 taxonomy 大于 80 tag 或 README 超长时按比例抽样 / 截断,控制单次 LLM 调用 prompt 的 token 数
  - **方案参考**(必选):
    - [add.md §8.3 Token 经济 — 抽样 + 截断策略](./add.md) — Token 控制策略
  - **实现建议**(可选): `lib/llm.ts:taxonomyForPrompt` 按 dim 比例均匀抽样,超出 80 tag 标 `taxonomyTruncated: true` 进日志;README smart-truncate `README_MAX_CHARS = 4000`,超长末尾加 `README_TRUNCATED_MARKER`
  - **DOD**(必选): taxonomy > 80 tag 自动抽样;README > 4000 char 截断;抽样 / 截断日志可查
  - **优化升级**:
  - **关联 UC**: UC-01-01 (输入调控)

- [x] **IF-03-04** [P3]
  - **特性描述**: 累计每月 LLM token 用量与 cache 命中率,原子写入 JSON 文件,settings 页可查
  - **方案参考**(必选):
    - [add.md §8.3 Token 经济 — 累计与监控](./add.md) — 累计策略
    - [prd.md §2 目标 — 成本可观察](./prd.md) — 动机
  - **实现建议**(可选): `lib/llm-stats.ts` 累计 input/output/cacheRead/cacheWrite 到 `$USER_ROOT/.llm-stats.json`;`recordUsage(model, usage)` 仅成功路径调用;`cacheHitRate = cacheRead / (cacheRead + input)`,分母为 0 时返回 0;tmp + rename 原子写
  - **DOD**(必选): token 用量按 month 聚合;cache 命中率可查;settings 页可见
  - **优化升级**:
  - **关联 UC**: UC-04-04

- [x] **IF-03-05** [P1]
  - **特性描述**: 把硬编码在源码里的 prompt 抽到独立目录,支持版本控制 + golden set 评测,让 prompt 迭代不再依赖 PR review 主观判断
  - **方案参考**(必选):
    - [add.md §8.2 提示工程位置图 v2 — v1 vs v2 对比](./add.md) — 版本化 ADR
    - [add.md §10 毛病 2 — prompt 源码字面值无版本 / A/B 基础设施](./add.md) — WHY
  - **实现建议**(可选): `SYSTEM_PROMPT` 从 `lib/llm.ts:519` 抽到 `lib/prompts/system.v1.md` / `v2.md`;`buildUserPrompt` 抽到 `lib/prompts/user.ts`;golden set `(input, expected_tags)` for N 对装 `lib/prompts/__tests__/golden/`;`pnpm eval-prompts` 跑评测 + 输出 pass rate
  - **DOD**(必选): prompt 不再硬编码在源码;golden set pass rate 可查;`v1` → `v2` 是显式版本切换
  - **优化升级**:
  - **关联 UC**: UC-04-01 (prompt 迭代基础)

- [x] **IF-03-06** [P2]
  - **特性描述**: 从 `~/.claude/settings.json` / `~/.codex/config.toml` 自动发现 API key + base URL,简化多 vendor 切换的环境配置
  - **方案参考**(必选):
    - [add.md §8.0 上下文 — 多 vendor 配置发现](./add.md) — 配置来源
  - **实现建议**(可选): `lib/llm-config.ts:loadClaudeConfig` / `loadCodexConfig` 读 ~/.claude/settings.json + ~/.codex/config.toml;`CURIO_LLM_MODEL` 走前缀 `anthropic:<m>` / `openai:<m>` / `openai:<codex>:<m>`;`ANTHROPIC_AUTH_TOKEN` 作 alias of `ANTHROPIC_API_KEY`
  - **DOD**(必选): vendor API key 自动发现(无 env 时 fallback ~/.claude/settings.json);model prefix 切换生效;alias 解析
  - **优化升级**:
  - **关联 UC**: UC-01-01
    - `BUB_MODEL` legacy alias（保留 chat-agent 分支）

- [x] **IF-03-08** [P3]
  - **特性描述**: 当月 LLM 累计花费(input + output + cache read/write token × 单价)超过预算阈值时,触发告警通知,防止意外大额账单。

### IF-04: 性能与缓存

- [x] **IF-04-01** [P2]
  - **特性描述**: 用 `globalThis` 缓存 SDK 客户端实例,配合 `module.hot.dispose` 主动失效,避免 HMR 重复创建 SDK 客户端(导致连接泄漏 / 配置漂移)
  - **方案参考**(必选):
    - [add.md §3.3 / §4.2 — HMR-stable SDK 缓存](./add.md) — 缓存策略
  - **实现建议**(可选): `lib/llm-provider.ts:getProvider()` 用 `globalThis` 缓存(`globalThis.__llmProvider`);`module.hot.dispose` 主动失效(释放旧引用);HMR 不会泄漏旧客户端
  - **DOD**(必选): HMR 多次触发不创建新 SDK 实例;dispose 回调清理引用
  - **优化升级**:
  - **关联 UC**: UC-04-01 (LLM 频繁调用基础)

- [x] **IF-04-02** [P2]
  - **特性描述**: 手写 LRU 控制 scraper 内存缓存和 listRepos 缓存大小,防止大库场景下内存无限增长
  - **方案参考**(必选):
    - [add.md §4.2 并发 / cache — LRU 策略](./add.md) — LRU 设计
    - [prd.md §2 目标 K-4 1000+ repos 流畅](./prd.md) — 动机
  - **实现建议**(可选): `lib/lru.ts` 手写 Map-based LRU(`get` + `set` + 删除最旧);`scraper.memCache` + `listRepos` 缓存都走 LRU(2000 条上限);过期 + 淘汰都触发
  - **DOD**(必选): 大库场景下 memCache 不无限增长;LRU 命中率 > 80% 在典型工作流;淘汰语义正确
  - **优化升级**:
  - **关联 UC**: UC-01-01

- [x] **IF-04-03** [P2]
  - **特性描述**: `listRepos()` 加 5s TTL + 全局 LRU 缓存,写操作时主动失效,平衡列表读取性能与数据一致性
  - **方案参考**(必选):
    - [add.md §4.2 cache + 写后失效](./add.md) — 缓存 + 失效模式
    - [prd.md §2 目标 K-1 列表 < 100ms](./prd.md) — 性能预算
  - **实现建议**(可选): `listRepos()` 5s TTL + 全局 LRU;upsert / patch / delete / refresh 写路径显式失效缓存;读路径 cold start < 100ms
  - **DOD**(必选): TTL 5s 内命中缓存;写操作后下一次读拿新数据;冷启动 < 100ms(K-1)
  - **优化升级**:
  - **关联 UC**: UC-01-01 (主列表接口)

- [x] **IF-04-04** [P1]
  - **特性描述**: 列表页用 TanStack Table virtualizer,1000+ repos 也能流畅滚动
  - **方案参考**(必选):
    - [add.md §3.2 技术栈 — TanStack Table virtualizer](./add.md) — 引入出处
    - [prd.md §2 目标 K-4 1000+ repos 流畅](./add.md) — 性能预算
  - **实现建议**(可选): TanStack Table virtualizer 仅渲可视区行;`components/repo-list-table.tsx` 启用;不改变列表数据模型
  - **DOD**(必选): 1000+ repos 滚动 < 16ms/frame;DOM 仅渲 ~30 行可视区
  - **优化升级**:
  - **关联 UC**: UC-01-02 (列表视图) / UC-05-03

- [x] **IF-04-05** [P2]
  - **特性描述**: 详情页用 RSC streaming + Suspense,骨架先到再流式填 README / 笔记,首屏体感更快
  - **方案参考**(必选):
    - [add.md §4.1 关键链路 — 详情页骨架优先](./add.md) — RSC streaming 入口
    - [add.md §6.X 详情页布局 — Suspense](./add.md) — Suspense 包裹
  - **实现建议**(可选): `app/repos/[...slug]/page.tsx` 先返回 layout,再流式填 README / 笔记;RSC streaming + `<Suspense>` 包裹
  - **DOD**(必选): 详情页 layout 首到(无白屏);README 后流式补;笔记独立 Suspense
  - **优化升级**:
  - **关联 UC**: UC-01-03

- [x] **IF-04-06** [P1]
  - **特性描述**: tag chip 鼠标悬停显示 rationale tooltip(≤ 280 字符 + confidence %),用于"AI 建议"标记的 tag 让用户点之前先看为什么建议
  - **方案参考**(必选):
    - [add.md §6.4 TagEditor — hover 显示 rationale](./add.md) — UI 入口
    - [prd.md §4 用户场景 — AI 建议决策](./prd.md) — 动机
  - **实现建议**(可选): 选 `@radix-ui/react-tooltip`(a11y 完整) 或手写 HoverCard(更小);hover 300ms 触发延迟防误触;适配 `tag-chip.tsx` 的 `suggested` prop;content 来自 `data-llm-rationale` + `data-llm-confidence`
  - **DOD**(必选): hover 显示 ≤ 280 字符 rationale + confidence %;ESC 关闭;键盘可达;非 AI 建议 chip 不显示
  - **优化升级**:
  - **关联 UC**: UC-04-03

- [x] **IF-04-10** [P1]
  - **特性描述**: `$USER_ROOT/taxonomy.yml` 加载器,与系统默认 `data/taxonomy.yml` 合并;两者任一 mtime 变化都让内存缓存失效(UC-04-07 后端支撑)
  - **方案参考**(必选):
    - [add.md §DA-18 用户 taxonomy 覆盖](./add.md) — ADR
    - [add.md §7 / §DA-20~21 taxonomy 4 维锚定](./add.md) — 合并语义
  - **实现建议**(可选): `lib/taxonomy.ts:userTaxonomyAbsolutePath()` 解析路径(`getUserRoot()` 复用);`loadTaxonomy()` 先 system → 再 user(无则空) → `mergeTaxonomy()` → Zod 校验 → mtime 双源缓存 key;user 文件不存在静默跳过;解析失败抛错带路径
  - **DOD**(必选): 改任一文件缓存都失效;user 不存在不报错;解析失败报错带 path
  - **优化升级**:
  - **关联 UC**: UC-04-07

- [x] **IF-04-11** [P1]
  - **特性描述**: taxonomy 合并策略 —— 同名 slug 覆盖 + `disabledDeps` 列表过滤 + dependencies 全量补充(IF-04-10 内部使用)
  - **方案参考**(必选):
    - [add.md §DA-18 用户 taxonomy 覆盖 — 合并策略](./add.md) — 合并语义
  - **实现建议**(可选): `lib/taxonomy.ts:mergeTaxonomy(system, user)` 纯函数;tag 合并 = `dimension+slug` 同名 user 覆盖 system + 不同追加;dimension union;dependency 用 `hash(rule.when)` 去重 + user `disabledDeps` hash 集剔除 system;暴露 `hashDependencyWhen(when)` 工具 + `pnpm hash-dep` CLI
  - **DOD**(必选): 同名 slug user 覆盖 system;不同名追加;disabledDeps 生效;空 user 不破坏 system
  - **优化升级**:
  - **关联 UC**: UC-04-07

- [x] **IF-04-12** [P1]
  - **特性描述**: `applyLlmTop1()` 纯函数 —— 接受 `SuggestResult` + `TagBuckets` 现状(可能为空),返回每个 dim 合并后的 `TagBuckets`(人优先,只在空 dim 上 apply LLM top1)。UC-04-08 后端支撑
  - **方案参考**(必选):
    - [add.md §8.1 LLM 触发链 — 写回策略人优先](./add.md) — 人优先原则
    - [add.md §DA-19 AI top-1 自动入库 ADR](./add.md) — ADR
  - **实现建议**(可选): `lib/llm-apply.ts:applyLlmTop1(suggestions, currentBuckets): TagBuckets` 纯函数;遍历 4 dim,`currentBuckets[dim]` 已有 → 跳过(人优先);否则取该 dim 最高 confidence slug;`hiddenDims` 跳过;空 / 全已选正常返回
  - **DOD**(必选): 人已选 dim 不被覆盖;hidden dim 不 apply;纯函数可单测 4 dim × 各场景矩阵
  - **优化升级**:
  - **关联 UC**: UC-04-08

- [x] **IF-04-13** [P1]
  - **特性描述**: `lib/local-views.ts` — 浏览器本地的视图存储(纯 client-side),与 `IF-04-05 view-store`(server-stored)并列;CRUD 增删改查 + hydration 安全 + 与 server 视图合并去重
  - **方案参考**(必选):
    - [add.md §DA-XX 视图存储双源 ADR](./add.md) — admin server / user localStorage 分源(2026-07-18 flesh)
    - [add.md §6.1 列表 / 筛选 / 交互](./add.md) — 视图面板入口
  - **实现建议**(可选): 纯函数 `readLocalViews()` / `writeLocalViews(views)` 操作 localStorage key(`curio.views.local`);`useLocalViews()` hook 提供 React 友好 API;SSR 安全(`typeof window === 'undefined'` 早 return);与 `IF-04-05 view-store` 同 schema(`SavedView` Zod),可序列化往返;**不**写 server,无 server action
  - **DOD**(必选): 增删改查 + 跨页面导航持久化 + 关浏览器再开仍保留;hydration 不爆错;SSR 渲染时返回空集(client effect 后填充);单测覆盖 localStorage 损坏 / 不可用(try/catch)
  - **优化升级**:
    - [x] 导出/导入(用户导出 JSON,跨设备迁移)
  - **关联 UC**: UC-05-04

### IF-05: 错误处理

- [x] **IF-05-01** [P2]
  - **特性描述**: 路由级 + 根级双层 error boundary,防止未捕获错误导致白屏;错误同时落到 stderr JSON 便于排查
  - **方案参考**(必选):
    - [add.md §6 / Error Handling](./add.md) — 错误处理双层 ADR
  - **实现建议**(可选): `app/error.tsx` 路由级;`app/global-error.tsx` 根级(捕获 layout 错误);stderr JSON 日志
  - **DOD**(必选): UI 不白屏(显示"出错了 + 操作建议");stderr 日志含 trace_id;开发模式显示 stack
  - **优化升级**:
  - **关联 UC**: (无,基础设施)

- [x] **IF-05-02** [P1]
  - **特性描述**: 把 SDK 原始错误统一映射为 `LlmUserError`,UI 显示友好中文消息而非英文 stack trace
  - **方案参考**(必选):
    - [add.md §7 / §8 Error Handling — LlmUserError 架构](./add.md) — 友好映射出处
    - [prd.md §4 用户场景 — 中文错误](./prd.md) — 动机
  - **实现建议**(可选): `lib/friendly-error.ts` 集中映射;server action throw `LlmUserError`;覆盖 鉴权 / 404 / 网络 / context 过长 / parse 失败
  - **DOD**(必选): UI 看到中文消息 + 行动建议(重试 / 检查 API key 等);dev 日志含 SDK 原 stack
  - **优化升级**:
  - **关联 UC**: UC-04-05

- [x] **IF-05-03** [P2]
  - **特性描述**: GitHub / LLM 错误按类型分类(`GitHubNotFoundError` / `GitHubRateLimitError` / `AuthError` 等),server action 按类型返回不同用户提示
  - **方案参考**(必选):
    - [add.md §7 / §8 错误类型 — 领域错误分类](./add.md) — 类型化错误
  - **实现建议**(可选): 错误类型枚举清晰(server action catch 按类型分发友好提示);单测:类型 → 文案映射
  - **DOD**(必选): 不同错误类型不同用户提示;SDK 原 stack 走 stderr 不进 UI
  - **优化升级**:
  - **关联 UC**: UC-04-05

### IF-06: 日志与可观测性

- [x] **IF-06-01** [P2]
  - **特性描述**: 用 pino 统一结构化 JSON 日志输出,自动注入 trace_id / span_id,便于 ELK / Datadog 等聚合工具消费
  - **方案参考**(必选):
    - [add.md §6 日志与可观测性 — pino 结构化日志](./add.md) — pino 选型
    - [prd.md §4 用户场景 — 可观测性](./prd.md) — 动机
  - **实现建议**(可选): `lib/logger.ts` 统一 pino;JSON 输出 + 注入 `trace_id` / `span_id` + `sanitizeForLog` 过敏感;`CURIO_LOG_LEVEL` 控级别(默认 info);路由走 `process.stderr.write` 兼容单测
  - **DOD**(必选): 日志 JSON 含 trace_id;敏感字段(api key / token)脱敏;级别可控
  - **优化升级**:
  - **关联 UC**: (无,基础设施)

- [x] **IF-06-02** [P2]
  - **特性描述**: 最小 W3C trace-context tracer,让日志和后续 OTLP exporter 共享同一根 trace
  - **方案参考**(必选):
    - [add.md §6.2 W3C trace-context tracer](./add.md) — tracer 选型
  - **实现建议**(可选): `lib/tracer.ts` 自实现 W3C;`startActiveSpan` + `traceparent` header 传播;不依赖 OTLP SDK(避免直接耦合)
  - **DOD**(必选): 同一请求产生同一 trace_id;log 与未来 OTLP 都挂得上
  - **优化升级**:
  - **关联 UC**: (无,基础设施)

- [x] **IF-06-03** [P3]
  - **特性描述**: 应用本身不发 OTLP,由 OTel Collector / Datadog Agent 通过 stdout 日志里的 trace 字段 join trace,避免直接耦合 OTLP SDK
  - **方案参考**(必选):
    - [add.md §6.3 OTLP / Datadog Agent — 应用不发 OTLP,侧链 join](./add.md) — 集成边界
  - **实现建议**(可选): 应用发 JSON 日志(trace_id / span_id 字段);OTel Collector / Datadog Agent 侧 join;不直接耦合 OTLP SDK(包大小 / 升级风险);client side error boundary + 服务侧 pino 双写
  - **DOD**(必选): 应用体积不增;trace 关联只依赖日志;Agent 集成简单
  - **优化升级**:
  - **关联 UC**: (无,基础设施)

- [x] **IF-06-04** [P2]
  - **特性描述**: 每次 LLM 调用写一条结构化日志(含 model / status / durationMs / cache_hit),并替换各模块裸 `console.warn` 走 pino,统一日志输出
  - **方案参考**(必选):
    - [add.md §6 / §IF-03-07 LLM 调用日志](./add.md) — 结构化 LLM 调用日志
  - **实现建议**(可选): `lib/llm.ts:logLlmCall` + `lib/llm-provider.ts:logFallbackTriggered` 走 pino;JSON line 字段 ts / model / status / durationMs / cache_hit 不变(兼容单测);`CURIO_LLM_LOG=silent` 关 per-call JSON;替换 5 个模块的裸 `console.warn` 走 pino child logger
  - **DOD**(必选): LLM 每次调用日志含 model / status / durationMs / cache_hit;5 个模块 console.warn 全替换;CURIO_LLM_LOG=silent 生效
  - **优化升级**:
  - **关联 UC**: (无,基础设施)

### IF-07: 安全与脱敏

- [x] **IF-07-01** [P2]
  - **特性描述**: 自动抹掉日志中的 GitHub PAT / OpenAI & Anthropic `sk-…` / Authorization / Bearer / api_key 等敏感字段,防止凭证意外落盘
  - **方案参考**(必选):
    - [add.md §7.1 / §7 / §IF-06 日志脱敏 — sanitize patterns](./add.md) — 脱敏 pattern 表
    - [prd.md §2 目标 — 凭证安全](./prd.md) — 动机
  - **实现建议**(可选): `lib/log-sanitizer.ts:sanitize(s)` 抹掉 GitHub PAT 前缀(ghp_/gho_/ghs_/ghu_/ghr_/github_pat_)/ OpenAI & Anthropic sk-… / Authorization: … / Bearer … / api_key= / token= / "apiKey":"…" 等键值对;嵌套 record 递归 + 不破坏正常文本
  - **DOD**(必选): log 写入无凭证泄漏(单测覆盖所有 pattern + 嵌套 + 正常文本)
  - **优化升级**:
  - **关联 UC**: (无,基础设施)

- [x] **IF-07-02** [P2]
  - **特性描述**: `/admin` 登录失败次数过多时按 IP 冷却,防止字典攻击单密码 admin
  - **方案参考**(必选):
    - [add.md §7.4 admin 鉴权 — brute force 防护](./add.md) — 限速规则
  - **实现建议**(可选): `lib/admin-token.ts:checkBruteForce` 同 IP sliding window 5 次 / 5min → 15min 冷却;失败 / 成功 attempt 走 pino
  - **DOD**(必选): 5 次失败后该 IP 登录被拒 15 分钟;attempt 日志可查
  - **优化升级**:
  - **关联 UC**: UC-09-03

- [x] **IF-07-03** [P1]
  - **特性描述**: 用 HMAC 签名 admin cookie(httpOnly + Secure + SameSite=Lax + 24h 过期),避免 client-side bypass 与伪造;Edge + Node 共享同一鉴权逻辑避免 `node:crypto` 进 Edge bundle
  - **方案参考**(必选):
    - [add.md §7.4 admin 鉴权 — HMAC 签名 cookie](./add.md) — cookie 机制
  - **实现建议**(可选): `lib/admin-auth.ts:decideAdminAuth` Edge + Node 双实现共享逻辑(避免 `node:crypto` 进 Edge bundle);`COOKIE_MAX_AGE_MS = 24h`;`middleware.ts` matcher `/admin/:path*` + `/api/admin/:path*`;失败 / 过期清 cookie + 跳 `/admin/login`
  - **DOD**(必选): cookie 24h 过期;Edge 端可验签(无 node:crypto);失败 / 过期清 cookie
  - **优化升级**:
  - **关联 UC**: UC-09-01

- [x] **IF-07-04** [P1]
  - **特性描述**: 每个写操作 server action 在入口校验 uiVisibility 矩阵,越权抛 `PermissionDeniedError`;即使 client 直接 fetch 也无法 bypass UI 控制
  - **方案参考**(必选):
    - [add.md §7.4 admin 鉴权 — server action 守卫](./add.md) — server action 守卫模式
    - [prd.md §2 目标 — 越权不可行](./prd.md) — 动机
  - **实现建议**(可选): 6 个写操作 server action 入口校验对应 uiVisibility boolean;越权时抛 `PermissionDeniedError`(业务码 `PERMISSION_DENIED`);client 直接 fetch 也无法 bypass
  - **DOD**(必选): 6 个写 action 各自有 true / false 双 case 单测;越权不调底层 store
  - **优化升级**:
  - **关联 UC**: UC-09-02

- [x] **IF-07-05** [P3]
  - **特性描述**: 通用令牌桶 Rate limit 中间件,保护 `/admin*` 与 `/api/*` 写端点不被高频请求刷爆(区别于 IF-07-02 仅 admin 登录限速)
  - **方案参考**(必选):
    - [add.md §7.4 / §DA-12 通用 Rate limit 入口](./add.md) — 令牌桶 + 内存版决策
  - **实现建议**(可选): `lib/rate-limit.ts` 手写令牌桶(LRU Map,key=IP+endpoint,value={tokens, lastRefill});无第三方依赖;内存版(单进程 Next.js,不引入 Redis);`middleware.ts` 拦截 `/admin/:path*` + `/api/admin/:path*` + `/api/repos/:path*` 写端点;默认 3 档限速(login 5/5min,admin 30/min,repos 10/min);超限返 429 + Retry-After + 中文提示
  - **DOD**(必选): 端点超限返 429 + 中文消息;`/admin/login` 仍走 IF-07-02 自身限速;attempt 日志可查
  - **优化升级**:
  - **关联 UC**: UC-09-03

### IF-08: 工程化与质量门禁

- [x] **IF-08-01** [P1]
  - **特性描述**: 统一 ESLint + Prettier + EditorConfig 配置,编辑器即时提示 + 自动格式化代码风格
  - **方案参考**(必选):
    - [add.md §3.2 / §IF-08 — 工程化与质量门禁](./add.md) — ESLint + Prettier + EditorConfig 配套
  - **实现建议**(可选): `.eslintrc.json` 启用 `next/core-web-vitals` + `next/typescript`;`.prettierrc` 与 ESLint 无冲突;`.editorconfig` 统一缩进 2 空格 / LF / UTF-8;`next.config.mjs` 禁 build 时 lint(M1 旧债未清,独立 CI 步骤)
  - **DOD**(必选): 编辑器保存即格式化;`pnpm lint` 通过;风格一致
  - **优化升级**:
  - **关联 UC**: (无,工程基础)

- [x] **IF-08-02** [P1]
  - **特性描述**: CI 在 PR 合并前自动跑 typecheck + test + lint + dependency audit,作为质量门禁
  - **方案参考**(必选):
    - [add.md §3.2 / §IF-08 — CI 质量门禁](./add.md) — CI 步骤
  - **实现建议**(可选): `.github/workflows/test.yml` 跑 `pnpm typecheck` + `pnpm test` + `pnpm lint` + `pnpm audit --prod --audit-level=moderate`;Node 20 + pnpm 9.x;缓存 `~/.local/share/pnpm/store`
  - **DOD**(必选): PR 触发 CI;audit fail-on-moderate;缓存命中加速
  - **优化升级**:
  - **关联 UC**: (无,工程基础)

- [x] **IF-08-03** [P2]
  - **特性描述**: Dependabot 自动周更 patch / minor 依赖,major 升级留单独 PR
  - **方案参考**(必选):
    - [add.md §3.2 / §IF-08 — Dependabot 配置](./add.md) — dependabot.yml
  - **实现建议**(可选): `.github/dependabot.yml` 周一(Asia/Shanghai 09:00)开 PR;major 升级留单独 PR(避免混 PR);patch / minor 自动 group
  - **DOD**(必选): 周一自动开 PR;major 单独 PR 不与 patch 混
  - **优化升级**:
  - **关联 UC**: (无,工程基础)

- [x] **IF-08-04** [P2]
  - **特性描述**: 用 pnpm 9.x 锁文件管理依赖,CI 用 `--frozen-lockfile` 确保 lockfile 与本地一致
  - **方案参考**(必选):
    - [add.md §3.2 — pnpm 9.x 锁文件策略](./add.md) — 选型
  - **实现建议**(可选): `package.json` `packageManager: "pnpm@9.15.0"`;CI `pnpm install --frozen-lockfile`
  - **DOD**(必选): lockfile 在 CI 锁住;本地与 CI 一致
  - **优化升级**:
  - **关联 UC**: (无,工程基础)

- [x] **IF-08-05** [P3]
  - **特性描述**: 提供官方 Dockerfile + docker-compose.yml,实现一条命令启动 gh-curio,降低部署门槛(免去 Node ≥ 20 / pnpm 9.x / 端口 / $USER_ROOT 挂载等手动配置)
  - **方案参考**(必选):
    - [add.md §5.1 部署拓扑 — Docker 单机自托管](./add.md) — 部署形态
  - **实现建议**(可选): 多阶段构建 `deps` → `builder` → `runner`(复制 `.next/standalone` + `public/`, < 200MB);基础镜像 `node:20-bookworm-slim`;端口 3636;`$USER_ROOT` 走 volume 挂载 `./gh-curio-data:/home/node/.gh-curio`;env `CURIO_ADMIN_TOKEN` / `CURIO_USER_DIR` / `ANTHROPIC_API_KEY` 注入;HEALTHCHECK + CI smoke test
  - **DOD**(必选): `docker compose up` 一键启动;< 200MB 镜像;数据持久化跨容器重启;CI smoke test 不腐
  - **优化升级**:
  - **关联 UC**: (无,部署基础)

### IF-09: 测试

- [x] **IF-09-01** [P1]
  - **特性描述**: 每个 lib 模块对应一个 `.test.ts`,覆盖核心逻辑;测试用 tmpdir 隔离,不污染真实 `~/.gh-curio`
  - **方案参考**(必选):
    - [add.md §3.2 — vitest 选型 + tmpdir 隔离](./add.md) — 测试基础
  - **实现建议**(可选): `vitest.config.ts` 默认 node;`// @vitest-environment jsdom` 标注 client 测;`pool: 'forks'` 隔离;`setRoot(tmpdir)` 切根;LLM 测 `vi.mock`;时间测 `vi.useFakeTimers`
  - **DOD**(必选): 单测覆盖核心 lib;tmpdir 不污染真实 `~/.gh-curio`;CI 通过
  - **优化升级**:
  - **关联 UC**: (无,工程基础)

- [x] **IF-09-02** [P2]
  - **特性描述**: 用 Playwright 覆盖核心 add → edit → delete → restore 流程的真浏览器 E2E 测试
  - **方案参考**(必选):
    - [add.md §3.2 — Playwright E2E 选型](./add.md) — 选型
  - **实现建议**(可选): `playwright.config.ts` port 3636 / timeout 90s / workers 1;`globalSetup` 装 scraper stub + tmp `CURIO_USER_DIR`;`webServer.command: 'pnpm dev'`
  - **DOD**(必选): E2E 跑通 add / edit / delete / restore 全链路;CI 集成
  - **优化升级**:
  - **关联 UC**: UC-01-01 / UC-01-04 / UC-01-05 / UC-08-01

- [x] **IF-09-03** [P2]
  - **特性描述**: 用 @testing-library/react 覆盖关键 client component(note-editor / tag-editor / re-suggest-button),断言 DOM + 行为
  - **方案参考**(必选):
    - [add.md §3.2 — @testing-library/react + jsdom 选型](./add.md) — 选型
  - **实现建议**(可选): `components/__tests__/*.test.tsx` + jsdom env;tag-editor 断言 `data-llm-suggested` / `data-llm-rationale`;re-suggest-button 端到端
  - **DOD**(必选): 关键 client component DOM + 行为测试覆盖;CI 通过
  - **优化升级**:
  - **关联 UC**: UC-04-01 / UC-04-02

- [x] **IF-09-04** [P1]
  - **特性描述**: 每个 server action 配 uiVisibility=true/false 两种 case 测试,覆盖权限拒绝路径
  - **方案参考**(必选):
    - [add.md §7.4 — server action 守卫 + 测试双 case](./add.md) — 测试覆盖要求
  - **实现建议**(可选): `server/actions/__tests__/*.test.ts` 每个 server action 配 true / false 双 case;越权时抛 `PermissionDeniedError` + 不调底层 store
  - **DOD**(必选): 6 个写 action 各自 true / false 双 case 通过
  - **优化升级**:
  - **关联 UC**: UC-09-02

- [x] **IF-09-05** [P3]
  - **特性描述**: 用 Playwright screenshot diff 做视觉回归测试，关键页面(列表卡片 / 列表表格 / 详情页 / admin / settings / compare)UI 改动时自动发现像素级回归。

- [x] **IF-09-06** [P3]
  - **特性描述**: 用 Playwright + lighthouse-ci 自动跑性能基准测试，跟踪 PRD §成功指标(列表页 < 500ms / AddRepo < 30s 等)，回归时自动告警。

### IF-10: UI 组件库

- [x] **IF-10-01** [P1]
  - **特性描述**: 列表表格视图用 TanStack Table 渲染,支持排序 / 虚拟滚动 / 列钉选
  - **方案参考**(必选):
    - [add.md §3.2 — TanStack Table 选型](./add.md) — 选型
  - **实现建议**(可选): `@tanstack/react-table ^8.20`;`components/repo-list-table.tsx` 表格视图;虚拟滚动接 IF-04-04
  - **DOD**(必选): 列表表格支持排序 + 列钉选 + 1000+ repos 流畅
  - **优化升级**:
  - **关联 UC**: UC-01-02 / UC-05-03

- [x] **IF-10-02** [P2]
  - **特性描述**: 客户端用 MiniSearch 索引 title / description / body,支持模糊全文搜索(v1 < 5k repos 够用,免服务端索引)
  - **方案参考**(必选):
    - [add.md §3.2 — MiniSearch 客户端搜索](./add.md) — 选型
  - **实现建议**(可选): `minisearch ^7.2` 客户端索引;`title + description + body` 三字段;增量更新 hook
  - **DOD**(必选): 模糊关键词匹配 < 100ms;无服务端 roundtrip
  - **优化升级**:
  - **关联 UC**: UC-05-01

- [x] **IF-10-03** [P3]
  - **特性描述**: 统一用 lucide-react 替代 react-icons,tree-shakable 减小包体积
  - **方案参考**(必选):
    - [add.md §3.2 — lucide-react 选型](./add.md) — 选型
  - **实现建议**(可选): `lucide-react ^0.469`;tree-shakable
  - **DOD**(必选): 包体积减小;icon 一致
  - **优化升级**:
  - **关联 UC**: (无,工程基础)

- [x] **IF-10-04** [P3]
  - **特性描述**: 用 Tiptap(或 Lexical)替换 react-markdown 作为笔记编辑器,提供富文本(WYSIWYG)体验,同时保持存储仍是 Markdown 文本
  - **方案参考**(必选):
    - [add.md §3.2 — Tiptap / Lexical 选型对比](./add.md) — 选型
  - **实现建议**(可选): `@tiptap/react ^2`(ProseMirror 内核,扩展多);`components/note-editor-rich.tsx` Markdown ↔ ProseMirror JSON 双向序列化;**存储仍 `repos/<slug>/notes.md` body**(git diff 友好不变);与 react-markdown 编辑器并存(`editor: 'plain' | 'rich'` config 切换)
  - **DOD**(必选): rich 编辑器可与 plain 切换;round-trip Markdown 不变;特殊字符不损坏;`repos/<slug>/notes.md` 仍是 Markdown 字符串
  - **优化升级**:
  - **关联 UC**: (无)

- [x] **IF-10-05** [P2]
  - **特性描述**: 笔记预览的脑图视图组件,基于 markmap 将 markdown 标题层级自动展开为可缩放节点树
  - **方案参考**(必选):
    - [add.md §3.2 — markmap-view + markmap-lib 选型](./add.md) — 选型
  - **实现建议**(可选): `markmap-view ^0.16` + `markmap-lib ^0.16`;`components/note-mindmap.tsx` client component;`Transformer` 转 `INode` 树后 `Markmap.create` 挂载;body ≥ 5KB debounce 200ms
  - **DOD**(必选): 脑图按 markdown 标题层级正确展开;debounce 防频繁重渲染;jsdom 测覆盖空 / 仅标题 / 代码块 / 表格 / 大文档
  - **优化升级**:
  - **关联 UC**: UC-03-04

- [x] **IF-10-06** [P2]
  - **特性描述**: 客户端 `LocaleProvider`(React Context)+ `useLocale()` hook,订阅当前 locale,所有调用 `t('key')` 的组件通过 hook 触发 re-render
  - **方案参考**(必选):
    - [add.md §3.2 — 自写 locale provider 不引 next-intl](./add.md) — 自写决策
  - **实现建议**(可选): `components/locale-provider.tsx` 挂 root layout;`useLocale()` 返回 `{locale, t, setLocale}`;`t(key)` 查 `messages[locale][key]`,缺失 warn + fallback zh;server 端独立 `lib/locale.ts:readLocale()`
  - **DOD**(必选): 切 locale 触发 re-render;缺失 key 显式 warn;不引 next-intl / react-intl
  - **优化升级**:
  - **关联 UC**: UC-07-05 / UC-07-06

- [x] **IF-10-07** [P2]
  - **特性描述**: locale 持久化到 `$USER_ROOT/config.json`,server 首屏直接读到目标 locale 渲染(无 hydrate 闪烁)
  - **方案参考**(必选):
    - [add.md §DA-14 locale 持久化决策](./add.md) — 决策 ADR
  - **实现建议**(可选): `data/config.json` 加 `locale?: 'zh' | 'en'` 字段;`lib/locale.ts:readLocale()` server-only(走 config.json 读);`setLocaleAction` server action 走 `atomicWrite` + `withFileLock`;不读 `Accept-Language`(默认 zh);`server-only` import
  - **DOD**(必选): server 首屏即按目标 locale 渲染(无 hydrate 闪烁);config.json 跨设备同步;写失败回滚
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
  - **DOD**(必选): 当前 shape = lib 时 modality 编辑区灰显 + tooltip;列表列同步;UI 渲染正确
  - **优化升级**:
  - **关联 UC**: UC-10-01 / UC-10-02 / UC-10-03

- [x] **IF-11-02** [P0]
  - **特性描述**: LLM `suggestTags` 提示词注入依赖规则(必填 + 禁填清单),Zod 二次校验(DA-7)兜底拒绝违例 tag
  - **方案参考**(必选):
    - [add.md §8.1 / §DA-7 + §DA-16 LLM 注入依赖规则](./add.md) — 注入格式
    - [prd.md §2 目标 — 阻止幻觉 tag](./prd.md) — 动机
  - **实现建议**(可选): `lib/llm.ts:buildSuggestInput` 调 `getRequiredDims(shape)` + `getHiddenDims(shape)` 注入 system prompt 末尾;格式 `Constraints: dim=X is HIDDEN when ...`;Zod 二次校验硬拒
  - **DOD**(必选): LLM 不返回违例 tag(或违例被 Zod 拒 + warn);依赖规则进 prompt;单测覆盖
  - **优化升级**:
  - **关联 UC**: UC-10-03

### IF-12: 批量添加解析与异步

> 支撑 UC-12-01 / UC-12-02 的底层能力:多 URL 文本解析器 + LLM 打标 fire-and-forget + server action 批添加。

- [x] **IF-12-01** [P0]
  - **特性描述**: 多 URL 文本解析器(纯函数),前后端复用,支持多种分隔符混用
  - **方案参考**(必选):
    - [add.md §DA-17 批量添加 — 输入解析](./add.md) — 解析器决策
  - **实现建议**(可选): `lib/repo-input-parser.ts` 纯函数 `parseRepoUrls(text): ParseResult`;分隔符 `,` `;` `\` 空格 `\n` `\t` 混用;完整 URL 解析 + `owner/name` 拆分;`duplicates[]` 暴露;去 BOM / trim;跳过空 + 非法行
  - **DOD**(必选): 各类分隔符混用解析正确;非法行跳到 `errors[]`;dedupe;前后端共用
  - **优化升级**:
  - **关联 UC**: UC-12-01
- [x] **IF-12-02** [P0]
  - **特性描述**: LLM 打标后台 fire-and-forget,server action 立即返回,LLM 结果走 fs-watcher / SSE 自动推到详情页(不阻塞调用方)
  - **方案参考**(必选):
    - [add.md §DA-17 批量添加 — LLM 后台 fire-and-forget](./add.md) — 异步调度
  - **实现建议**(可选): `lib/llm.ts:suggestTags({detach: true})` `void Promise.resolve().then(...)`;`addRepoAction({llmDetach: true})` 写完立即 return;`patchLlmSuggestedTags` 走 withFileLock;fs-watcher + SSE 已存在,无需新通道
  - **DOD**(必选): 批量添加 ≤ 2s 返回;LLM 完成详情页自动出现;失败 `lastError` 详情页可见
  - **优化升级**:
  - **关联 UC**: UC-12-02

- [x] **IF-12-03** [P0]
  - **特性描述**: server action `addRepoBatchAction` 顺序串行批添加(单条失败不中断整批),复用 IF-12-01 解析器 + IF-12-02 后台 LLM
  - **方案参考**(必选):
    - [add.md §DA-17 批量添加 — server action 批处理](./add.md) — server action 入口
  - **实现建议**(可选): `addRepoBatchAction(text)` server action:① `parseRepoUrls` 解析 ② 串行 `addRepoAction({llmDetach: true})` ③ 累加 `added/failed/skipped` ④ `revalidatePath`;串行(避免 GH API 限流 + 锁争用 + 进度可观察)
  - **DOD**(必选): N 条批量 ≤ 2s 返回;部分失败不中断;failed[] 累加可观察
  - **优化升级**:
    - [x] 为批量添加进度 log 提供逐 repo 结构化结果(2026-07-27 flesh, 2026-07-28 implement):复用 `addRepoBatchAction` 现有顺序处理与 `addRepoAction({llmDetach:true})` 逐条 try/catch;`AddRepoBatchResult` 新增 `steps: AddRepoBatchStep[]`,每条带 `owner/name/status/reason?/retryable?/processedAt`(ISO 8601);status ∈ {added, failed, skipped, duplicate};parser 错误也作为 skipped step 入栈;UI(UC-12-02 优化升级)消费 `steps` 实时展示当前 repo / 阶段ded/failed/skipped` 汇总,让客户端可按项追加时间、repo、阶段、状态、耗时与友好 message;日志状态仅存在当前表单提交周期,不新增服务端原始日志流、SSE 通道或持久化存储;DOD:成功 / 跳过 / 失败均可映射为稳定事件;错误经过既有 friendly-error / sanitizer 边界;部分失败继续后续 repo;事件顺序与串行处理顺序一致;单测覆盖混合结果与敏感错误不透传
  - **关联 UC**: UC-12-02

### IF-13: 标签显示

- [x] **IF-13-01** [P2]
  - **特性描述**: `getParentPath()` 纯函数 helper —— 给定子分类 tag slug,从 taxonomy 中查到 1 级 parent slug,返回 `parent/child` 拼接字符串(parent 不存在时返回原 slug)。UC-02-06 后端支撑
  - **方案参考**(必选):
    - [add.md §7 / §DA-21 path-style slug — parent 解析](./add.md) — parent slug 来源
  - **实现建议**(可选): `lib/tag-types.ts:getParentPath(slug, tags)` 纯函数(无 Node imports,client-safe);O(n) 扫 tags;parent=null / 找不到 → 返回原 slug;不改 schema(沿用 `Tag.parent` 字段)
  - **DOD**(必选): 有 parent → `parent/slug`;无 parent → 原 slug;`a/b/c` 不递归(返回 `a/b/c`);`tag-chip.tsx` 三处场景自动生效
  - **优化升级**:
  - **关联 UC**: UC-02-06

### IF-14: 待定

### IF-15: Taxonomy 4-dim 重构后端支撑 (2026-07-16 flesh)

> 支撑 UC-14-01~04 跨文件落地:dimension enum 重命名 + taxonomy 数据结构升级 + UI/CSS 同步 + 测试 fixtures 同步。

- [x] **IF-15-01** [P1]
  - **特性描述**: 跨 `lib/` / `server/actions/` / `components/` / `scripts/` / `app/` 联动 dimension rename(`domain-app` → `domain`)+ taxonomy 四维结构调整 + path-style slug 单源父子关系 + 测试 fixtures 全栈同步
  - **方案参考**(必选):
    - [add.md §7 / §DA-20~21 taxonomy 4 维锚定 + path-style slug](./add.md) — 4 维 + 父子关系 ADR
    - [add.md §DA-21 path-style slug (单源父子关系)](./add.md) — path-style 选型
    - [prd.md §4 用户场景 — taxonomy 一致性](./prd.md) — 动机
  - **实现建议**(可选): 跨文件 dimension rename(domain-app → domain);`data/taxonomy.yml` 4 维结构重写;Zod schema 同步;`path-style slug` 单源父子(`<parent>/<child>`);tagged polish 3 步(去 `dimensions[].color` / `dim.name` → `dim.name_i18n` / 删 `tags[].name` shim);步 4 / 5 defer
  - **DOD**(必选): `grep -rn "domain-app" lib/ components/ server/ scripts/ app/ tailwind.config.ts data/` 输出为空;path-style slug 单源;父级改名子级 slug 同步;`IF-15-01` 主干后 polish 步 3 完成
  - **优化升级**:
    - [x] 5-dim 扩展 — `lib/tag-types.ts:Dimension` union 加 `'industry'` + `ALL_DIMS` 顺序 `['shape','modality','task','domain','industry']`;`lib/frontmatter.ts:TagBucketsSchema` 加 `industry: z.array(z.string()).default([])`;`data/taxonomy.yml` industry 段 description + 空 `tags: []`;LLM suggestTags 5 维 schema 输出含 industry;tag-editor / tag-filter-bar / tag-chip / tag-tree / add-repo-form / re-suggest / export 全部 5 维化;现有 repo 缺 `industry` 字段 Zod `.default([])` 兼容;测试 fixtures 同步;DOD:5 维化后所有 UI 组件 0 4-dim 硬编码;`grep -rn "'shape' | 'modality' | 'task' | 'domain'" lib/ components/ server/` 不应只剩 type union 定义那一处
  - **关联 UC**: UC-14-01, UC-14-02, UC-14-03, UC-14-04, UC-14-06

### IF-16: Repo info + readme 刷新调度 (2026-07-17 flesh)

> 支撑 UC-01-04 升级(手动 + 定时刷新 + readme 截断自动修复)。
> 详见 add.md DA-22 决策记录。

- [x] **IF-16-01** [P1]
  - **特性描述**: `lib/refresh-scheduler.ts` 纯函数 + Next.js API route handler — 扫描所有 repo,按阈值过滤,批量刷新 info + readme,per-run 限流
  - **方案参考**(必选):
    - [add.md §DA-22 刷新调度决策记录](./add.md) — ADR
    - [add.md §4.1 关键链路 AddRepo 手动刷新入口](./add.md) — 触发位置
    - [prd.md §4 用户场景 — 内容新鲜度](./prd.md) — 动机
  - **实现建议**(可选): `lib/refresh-scheduler.ts` 纯函数三件套(`shouldRefresh` / `pickRefreshTargets` / `runBatchRefresh` per-run limit 10);`app/api/cron/refresh-stale-repos/route.ts` GET + CRON_SECRET 鉴权;`lib/repo-store.ts:refreshMeta()` 扩为同步写 readme + update fetchedAt;详情页加"上次刷新"横幅
  - **DOD**(必选): 14d 阈值 + readme 截断检测触发;per-run 10 防配额;详情页横幅条件显示;失败 stderr 可查
  - **优化升级**:
  - **关联 UC**: UC-01-04

### IF-17: 批量回填 admin (2026-07-18 flesh)

> 支撑 UC-04-08 升级路径(新增的批处理路径,与现有「新 repo 首次 apply」并列)。
> 复用 `IF-04-12 applyLlmTop1` 纯函数,admin gated,串行处理 N 个无 tag repo。

- [x] **IF-17-01** [P2]
  - **特性描述**: `batchAutoTagAction()` server action — admin 登录后从列表页一键调用,扫描所有 4 dim 全空的 repo,逐个走「re-suggest LLM → apply top-1」循环,返回 `{ processed, failed, errors[] }` 让前端做进度反馈
  - **方案参考**(必选):
    - [add.md §DA-19 AI top-1 自动入库 ADR — 批处理路径](./add.md) — ADR 扩展段(同源决策)
    - [add.md §8.1 LLM 决策触发链](./add.md) — 复用 `reSuggestTagsAction` 路径
    - [add.md §7.4 admin 鉴权 + uiVisibility 矩阵](./add.md) — admin 守卫
  - **实现建议**(可选): `server/actions/repos.ts:batchAutoTagAction()` 入口 `await isAdminRequest()` 守门(非 admin 直接抛 `PermissionDeniedError`);内部串行 `for (const repo of empty) await reSuggestTagsAction(repo.slug)` 复用 LLM 调用链(避 LLM 限流 + 文件锁竞争);`{ processed, failed, errors[] }` 详细返回让前端可分页 toast;**不**复用 `isAutoApplyTop1Tags` 开关(批量是显式触发,与 addRepo 隐式 apply 解耦);触发后 `revalidatePath('/')`
  - **DOD**(必选): N=0 (空集直接返 ok) / 部分已打 (跳过 / 不覆盖) / 全空 (N 个串行 apply) / 权限拒绝 (非 admin 抛错不返空集) 4 case 单测覆盖;单次调用 < 60s(N ≤ 20);失败 repo 列表返回到 UI 不中断其他 repo
  - **优化升级**:
    - [x] `batchAutoTagAction` 的客户端 UI 入口(挂在列表页 admin 可见区);admin gated(走 middleware + server action 双重守卫);与现有 service 接线 + 进度条 / toast 反馈;普通用户不可见;DOD:admin 列表页可见按钮,点击后 server action 触发,返回 `{ processed, failed, errors[] }` 在 UI 显示
    - [x] `batchAutoTagAction` 触发后,客户端弹 progress overlay(可关闭遮罩窗口)显示总进度 + 实时 log(总数 N / 已完成 M / 失败 K / 当前操作步骤 + 正在处理的 repo 名);中间无 page reload;OK:点按钮即弹窗 + progress bar + 完成时摘要 (processed/failed/errors[] 展开) + 可关闭;进阶(可选):per-repo name + LLM 阶段滚动 streaming 接入
    - [x] `reSuggestTagsAction` 修复 — 限 top-1(2026-07-22 提):目前实现把 LLM 返回的**所有** confidence > 0 的 tag 直接 push 进 `tags` 字段(导致 top2/top3 自动写入,与 IF-17-01 / UC-04-08 / UC-13-01 spec 明确写的"每个 dim 的 top-1"不符);覆盖 user 老 tags 仍按现有"overwrite 老 tags"语义保留;DOD:任 1 dim 收到 ≥2 个 confident tags 时,`patchRepo({ tags })` 后该 dim 仅保留 confidence 最高的 1 个 slug(等于复用 `applyLlmTop1(emptyBuckets)` 行为);单元测试覆盖 LLM 返 ≥2 confident 时只入 1 个;UC-13-01 详情页「重新建议」+ IF-17-01 批量回填两条路径走同一 server action 故一并修复
    - [x] 共用审核队列 + 惰性逐 repo 处理(2026-07-25 flesh):把现有"一键跑完整批"改为**共用审核队列**与 UC-16-01 批量纠错共享外壳;每次只为当前 repo 调一次 `reSuggestTagsAction` → `applyLlmTop1`,管理员确认或跳过才推进下一个;重新标注默认读本地 `info.json` / `readme.md`,仅当管理员显式点"刷新 GitHub 内容"才发起 GitHub 请求;队列不持久化,关闭即结束 session,未处理项下次重新扫描;DOD:`batchAutoTagAction` 由"一次跑完 N 个"改为"返回下一个待审项",队列状态由 client 维护;每个 repo 写盘前需 explicit confirm;不主动刷新 GitHub 内容;与 IF-19-02 的"重新标注"动作走同一 server action + 同一队列
  - **关联 UC**: UC-04-08

### IF-18: 配置覆盖合并读取(2026-07-20 flesh)

> 支撑 UC-15-01 实现路径。沿用 IF-10-07(`USER_ROOT/config.json` 承载 `UserConfig` = locale / theme)的成熟模式,把它从仅承载 `UserConfig` 扩展到同时承载 `AppConfig`(uiVisibility / defaultSort / columnsVisible)。复用 `lib/path.ts:userConfigAbsolutePath()` + `lib/user-config.ts:saveUserConfig()` 的 atomicWrite + mtime 缓存 + 文件锁完整链路,**不重写一套新机制**。

- [x] **IF-18-01** [P1]
  - **特性描述**: 抽通用「USER_ROOT 优先 → ROOT fallback → DEFAULT」读合并纯函数;`lib/admin-config.ts` 写路径切到 `userConfigAbsolutePath()`;atomicWrite + 文件锁 + mtime 缓存一并复用现有模式
  - **方案参考**(必选):
    - [add.md §7 / §DA-25 配置覆盖机制 ADR](./add.md) — 决策记录(读链 + 写路径 + 锁不变 + 不重写新机制)
    - [lib/path.ts:userConfigAbsolutePath() — 现成 USER_ROOT 路径函数](./add.md) — 复用代码位置
    - [lib/user-config.ts:saveUserConfig() — 现有 USER_ROOT 写路径参考](./add.md) — atomicWrite + 锁 + 缓存的成熟实现可镜像
  - **实现建议**(可选): 新增 `lib/load-effective-config.ts`(或类似)纯函数 `loadEffectiveConfig()`,Zod schema 逐 key 安全 merge(用户 USER_ROOT 部分严格校验,缺失 key 走 ROOT/DEFAULT fallback,不抛错);`lib/admin-config.ts:setUiVisibilityField()` + `restoreUiVisibilityDefaults()` 改用 `userConfigAbsolutePath()` 写(原子写 + `withFileLock` 不变);`lib/config.ts:loadConfig()` 内部调合并读函数保持向后兼容(`app/layout.tsx` / `lib/ui-visibility.ts` / 各 Server Action 不动)
  - **DOD**(必选): admin UI 改任一 uiVisibility 字段 → `$USER_ROOT/config.json` 落盘 + `$ROOT/data/config.json` 不被改(grep `git diff data/config.json` 输出为空);重启 App 后 UI 仍反映用户改动;`data/config.json` 默认值变更(模拟升级)不会回写到 USER_ROOT(USER_ROOT 缺 key 才回退 ROOT);`/admin/login` 流程不受影响;若 USER_ROOT 与 ROOT 都无 `data/config.json` 则回退 `DEFAULT_CONFIG`;现有 `lib/__tests__/config.test.ts` + `lib/__tests__/admin-config.test.ts` 改造为「USER_ROOT + ROOT 双文件」测试场景
  - **优化升级**:
  - **关联 UC**: UC-15-01

### IF-19: Tag 对账清理后端(2026-07-21 flesh)

> 支撑 UC-16-01。检测(D)= 纯函数找 orphan slug;修复(A+C)= admin 面板 + reconcile server action(删除 / 映射 / 复用 IF-17-01 重打标)。手动触发,admin gated。

- [x] **IF-19-01** [P1]
  - **特性描述**: `findOrphanTags()` 纯函数 —— 遍历 repo 的 `TagBuckets` 4 维,返回不在当前 merged taxonomy 已知 slug 集里的失效 slug(client-safe,无 Node import);repo 加载期据此派生 `hasOrphanTags`(读时计算,不落盘)供 UI 警示 chip + 「仅看含失效 tag」筛选。UC-16-01 的检测底座(D)
  - **方案参考**(必选):
    - [add.md §DA-27 tag 对账清理机制](./add.md) — 检测策略(读时计算,不改 TagBucketsSchema)
    - [add.md §2.1 核心实体三文件拆分](./add.md) — `info.json` tags 字段来源
  - **实现建议**(可选): `lib/tag-reconcile.ts:findOrphanTags(tags: TagBuckets, known: Set<string>)` 纯函数 + 单测(覆盖全合法 / 部分失效 / 复合 slug);已知 slug 集从 `loadTaxonomy()` merged 结果派生;UI 派生标记不写 frontmatter(避免污染 field ownership 契约)
  - **DOD**(必选): 含失效 slug 的 tags → 精确返回 orphan 列表;全合法 → 空数组;client/server 均可调(无 Node import);列表页含 orphan 的 repo 有可视标记 + 可筛
  - **优化升级**:
    - [x] TagChip / list / sidebar / TagEditor 三处在 slug 已从 taxonomy 移除(`tagMap` 缺失)时显示 ⚠ orphan 标记(2026-07-22 提):现状 fallback 显示 slug 字符串,看上去"devtools 还活着"但实际已被 taxonomy 移除(用户 2026-07-22 重命名 `devtools` → `sw-dev` 才发现);admin 点击 ⚠ 跳到 `/admin/tags/reconcile`,非 admin 仅看文本(无 ⚠ 标识);DOD:orphan slug 在 chip 上有可识别 ⚠ 标识 + tooltip 「该 tag 已被 taxonomy 移除」+ admin 可一键跳;list 页可筛 orphan-only;非 admin 不显示 ⚠(避免噪声)
  - **关联 UC**: UC-16-01

- [x] **IF-19-02** [P1]
  - **特性描述**: `reconcileTagsAction()` server action(admin gated)—— 扫全库聚合 orphan slug,支持每个 orphan slug 三种动作:① 从所有 repo 删除该 slug ② 映射到指定现存 slug ③ 触发 re-suggest 重打标(复用 IF-17-01);返回 `{ scanned, orphanSlugs[], affected, failed[] }` 供面板进度反馈;配套 admin 维护页 UI(A 面板 + C 接线)。**2026-08-05 升级**:从"orphan-only reconcile"扩为"tag doctor server actions 框架",复用 `fixMisbucketedTagsAction` 处理 misbucketed 类别,本 action 仍只处理 orphan(per-row 决策),两者由 `runTagDoctorScan()` 在 UI 层聚合
  - **方案参考**(必选):
    - [add.md §DA-27 tag 对账清理机制](./add.md) — 面板 + reconcile action + 三动作
    - [add.md §3 视图 — /admin/tags/reconcile 的 Tag Doctor 面板](./add.md) — 统一入口
    - [add.md §7.4 admin 鉴权 + uiVisibility 矩阵](./add.md) — admin 守卫
    - [add.md §8.1 LLM 决策触发链](./add.md) — ③ 重打标复用 re-suggest / batchAutoTag
  - **实现建议**(可选): server action `await isAdminRequest()` 守门(非 admin 抛 `PermissionDeniedError`);聚合走 IF-19-01 `findOrphanTags`;删除/映射走 `patchRepo({ tags })` + `withFileLock` 串行(部分失败不中断);③ 重打标复用 `batchAutoTagAction` / `reSuggestTagsAction`(IF-17-01);跑完 `revalidatePath('/')`;面板入口仅 admin 登录后可见;`runTagDoctorScan` 聚合 IF-19-02(orphan) + `fixMisbucketedTagsAction`(misbucketed) 的输出到 `TagDoctorReport`
  - **DOD**(必选): admin 面板列出 orphan slug + 各自 repo 数;三动作可批量 apply;部分失败累加 `failed[]` 不中断;跑完 orphan 清零;普通 UI 不暴露入口;被 `runTagDoctorScan` 复用作为 orphan 类别数据源
  - **优化升级**:
    - [x] 接入批量纠错共用审核队列(2026-07-25 flesh):`reconcileTagsAction` 改为**逐个 repo 列出可执行动作**(删除 / 映射 / 重新标注 / 跳过),由 admin 写入前确认;重新标注复用 IF-17-01 `reSuggestTagsAction` 同一 server action,默认读本地内容,显式刷新才走 GitHub;与 UC-04-08 批量标注共用同一审核队列外壳,两路 server action 在 UI 上是同一逐个审核面板的不同来源;DOD:`reconcileTagsAction` 改为"返回下一个待审项",写入前需 confirm;不主动刷新 GitHub 内容;关闭 / 跳过后队列丢弃,未处理项下次重新扫描
    - [x] 支撑批量复核第三来源(2026-07-27 flesh, 2026-07-28 implement):新增 repo 级候选聚合,合并 `reviewStatus` 待复核、`llmNeedsReview` 与 IF-19-01 标签异常结果,按 slug 去重并返回 `reasons[]`;审核队列复用既有逐项 UI 与 IF-19-02 纠错动作;确认通过通过既有写路径原子设置已复核状态并清除 `llmNeedsReview`,检测到标签异常时拒绝直接通过;DOD:候选聚合覆盖单信号 / 多信号 / 无信号并保证稳定去重;确认、纠错、跳过三路径有 server action 权限守卫与单测;部分失败不污染下一项;不新增 DB 或持久化队列 — `ReconcileQueueItem` 新增 `reasons: ReconcileQueueReason[]`,kind ∈ {reviewStatus('reading'|'to-try'), llmNeedsReview, orphan(dim, slug)};`listReconcileTargetsAction` 聚合三类信号;UC-16-01 优化升级在 UI 层消费此 reasons
    - [x] **支撑 Tag Doctor 框架(2026-08-05 flesh)**:被 `runTagDoctorScan` 作为 orphan 类别数据源调用,`TagDoctorReport` 中 orphan section 仍走本 action 的 per-row 决策(删除/映射/重打标/跳过),misbucketed 类别走 `fixMisbucketedTagsAction` 一键应用;`TagDoctorIssueCategory` 枚举 + `addCategory()` 扩展点暴露后,新增类别(如 dim conflict)只需写一份 detection 纯函数 + 一个 action,UI 自动出现新子 section;DOD:`runTagDoctorScan` 聚合两个 action 输出到 `TagDoctorReport`;`TagDoctorReport` 含 `categories: { misbucketed: Issue[], orphan: Issue[] }` 结构;`runTagDoctorScan` 内部错误隔离(一个 action 失败不影响另一个)
  - **关联 UC**: UC-16-01

### IF-20: 仓库集合 client local storage(2026-07-22 flesh 拆分)

> 支撑 UC-17-01 实现路径。沿用 IF-04-13(`$USER_ROOT` 之外的 localStorage 视图集合 client storage)的成熟模式,但承载「仓库集合」独立概念。slug[] 显式列表(非派生筛选结果)。

- [x] **IF-20-01** [P2]
  - **特性描述**: 仓库集合 client local storage(`lib/local-collections.ts`,镜像 `lib/local-views.ts` 模式),纯浏览器持久化;集合项结构 `{ id, name, repoSlugs: string[], createdAt }`,slug 列表显式存(不派生筛结果);hydration-safe + 与 server admin-store 类型一致但 localStorage 隔离;export/import JSON 用于跨设备迁移
  - **方案参考**(必选):
    - [add.md §6.1 列表 / 筛选 / 交互](./add.md) — 仓库集合入口
    - [add.md §7 / IF-04-13 视图 local storage 模式](./add.md) — dual-source 模式参考
  - **实现建议**(可选): 纯函数 `readLocalCollections()` / `writeLocalCollections(collections)` 操作 localStorage key `curio.collections.local`;`useLocalCollections()` hook 提供 React-friendly API;SSR 安全(早期 `typeof window === 'undefined'` 早 return);跨页面持久化 + 跨设备 export/import;mirror IF-04-13 的 `useLocalViews` 接口以便复用组件
  - **DOD**(必选): 增删改查 + 跨页面导航持久化 + 浏览器关闭再开仍保留;hydration 不爆错;SSR 渲染时空集合返回空集(client effect 后填充);单测覆盖 localStorage 损坏 / 不可用(try/catch);与 IF-04-13 同样的 hydration 与 localStorage 健壮性
  - **优化升级**:
    - [x] 与 UC-17-01 一并转入代码库存(2026-07-25 flesh):首期不在 UI 暴露入口,`lib/local-collections.ts` 与 `useLocalCollections` hook 可保留(便于未来 flesh 复用),但默认不渲染 UI、不导出 `?collection=<id>` 默认入口;后续真有需求时新建 UC/IF,不在本条 ID 上直接复活
  - **关联 UC**: UC-17-01

### IF-21: 管理工作区导航与路由重组(2026-07-23 flesh)

> 支撑管理能力从 `/admin` 单页拆成登录态动态全局入口。复用 IF-07-03 HMAC cookie、IF-07-04 权限守卫和既有配置 / 审计 / tag 对账链路,不新增数据源。

- [x] **IF-21-01** [P1]
  - **特性描述**: 提供 session-aware 管理导航与路由重组能力 —— 全局 nav 按有效 admin cookie 切换盾牌状态和 admin-only 顶级 tab;`/admin` 收敛为 `/admin/settings` 兼容入口;领域专属管理动作回到所属页面的 admin-only 按钮组
  - **方案参考**(必选):
    - [add.md §3.1 目录结构](./add.md) — admin 子路由职责边界
    - [add.md §6.4 管理工作区导航](./add.md) — 登录态导航、Settings 与标签管理入口主流程
    - [prd.md §4 用户场景 — 管理工作区分区导航](./prd.md) — 用户可观察行为
  - **实现建议**(可选): 让现有导航外壳消费统一的 admin 登录态;迁移 `/admin` 中已有 uiVisibility UI 到 `/admin/settings` 时保留原 actions 与 USER_ROOT 写路径;导航状态变化后刷新受保护页面,不要建立第二套 client-only 登录真相
  - **DOD**(必选): 无 / 过期 cookie 时默认色盾牌 + 无 admin tab,盾牌点击进入登录;有效 cookie 时激活色盾牌 +「审计日志 / Settings」tab,桌面 / 移动端行为一致;`/admin` 只重定向 `/admin/settings`,原权限 / 开关读写行为不变;标签页 admin-only 按钮可进入 `/admin/tags/reconcile`;激活盾牌点击后 cookie 立即失效、回 `/` 且导航同步降级;相关导航 / 重定向 / 登出 / 可见性测试通过
  - **优化升级**:
  - **关联 UC**: UC-09-01 / UC-16-01 / UC-18-01

### UC-19: 导出当前 repo list 快照(2026-07-23 flesh)

> 支撑 G-12：普通用户在完成筛选 / 排序后,实时选择列与导出格式,保存当前 repo list 快照。

- [x] **UC-19-01** [P1]
  - **作为** 完成筛选和排序后的普通用户
  - **我希望** 在 repo list 实时选择导出列与 md / csv / txt 格式,并复制到剪切板或下载文件
  - **以便** 保存一个保留当前显示顺序、带导出时间的 repo 快照,无需手工整理
  - **方案参考**(必选):
    - [prd.md §2 G-12 / §4 用户场景 — 列表快照导出](./prd.md) — 需求目标与用户路径
    - [add.md §6.1 列表 / 筛选 / 交互](./add.md) — 导出入口与当前结果快照
    - [add.md §DA-30 列表导出格式与边界](./add.md) — 格式化与客户端导出决策
  - **实现建议**(可选): 导出严格消费当前筛选 / 排序后的 repo 数组;列选择只存在于导出弹窗本次交互,不写 admin 配置;所有格式末行追加 `导出时间: xxxx`
  - **DOD**(必选): 1. 当前筛选结果与排序顺序完整保留;2. md / csv / txt 三种格式可选;3. 列可实时多选且空选有明确提示;4. txt 数字列右对齐、非数字列左对齐;5. md 对齐语义正确、csv 字段可被常见表格工具读取;6. 剪切板复制与文件下载均成功;7. 最后一行包含 ISO 导出时间;8. 空结果、缺失字段、逗号 / 换行字段不破坏输出
  - **优化升级**:
  - **关联 IF**: IF-22-01 / IF-22-02 / IF-22-03

### UC-20: 维度内 OR / AND 组合筛选(2026-07-25 flesh)

> 让日常浏览者与 admin 管理者在不引入任意 boolean 表达式的前提下,按 taxonomy 维度复用更精确的 tag 组合筛选。

- [x] **UC-20-01** [P1]
  - **作为** 需要重复使用精确 tag 组合的日常浏览者 / admin 管理者
  - **我希望** 在侧边栏每个维度标题旁选择 OR / AND,并让筛选 URL 与标签集合完整保留该选择
  - **以便** 不再受维度内固定 OR 限制,一次保存后即可快速恢复并分享同一组精确筛选条件
  - **方案参考**(必选):
    - [prd.md §2 G-3 / §4 用户场景 — 维度内 OR / AND 组合筛选](./prd.md) — 产品目标、用户路径与首期边界
    - [add.md §6.1 日常浏览主流程](./add.md) — 侧边栏筛选入口与标签集合恢复链路
    - [add.md §DA-31 维度内 OR / AND 组合筛选](./add.md) — operator map、兼容性与复杂度取舍
    - [tasks.md UC-02-01 / UC-05-04](./tasks.md) — 既有多维筛选与标签集合能力
  - **实现建议**(可选): 每个 taxonomy 维度作为一个条件组,维度标题旁放 OR / AND 开关;默认 OR,维度间固定 AND;开关只控制 include tag,exclude 继续按任一命中即排除;operator 随 URL 与 admin / user 两类标签集合 save / restore;同维度选 0 / 1 个 include tag 时 OR / AND 结果等价;不引入同维度多组、任意括号或 boolean DSL
  - **DOD**(必选): 1. 侧边栏每个维度均可选择 OR / AND,未显式设置时默认 OR;2. OR 要求命中该维度任一 include tag,AND 要求命中该维度全部 include tag;3. 不同维度之间仍固定 AND;4. exclude 语义不变且不受维度 operator 影响;5. 刷新或分享 URL 后 operator 与筛选结果一致;6. UC-05-04 标签集合创建、编辑与恢复时完整保留 operator;7. 旧 URL / 旧标签集合缺少 operator 时按 OR 读取;8. 同维度多组与任意括号明确不支持;9. 1000+ repo 下筛选响应预算不退化
  - **优化升级**:
  - **关联 IF**: IF-23-01

### UC-21: RSS 订阅输出(2026-08-15 flesh)

> 让知识库 owner 把 gh-curio 的关键变更(默认 addRepo,可配置)暴露为标准 RSS 2.0 feed,被外部 RSS reader 订阅,跨设备 / 共享场景下无需登录 web UI 即可观察知识库活动。

- [x] **UC-21-01** [P3]
  - **作为** 自部署 gh-curio 在 VPS / NAS / 内网的单用户
  - **我希望** 把 `/feed.xml` URL 粘到 NetNewsWire / Feedly / Inoreader 等 RSS reader 即可订阅,自动收到 addRepo(默认)与可配置其他动作的事件流
  - **以便** 跨设备 / 共享场景下「谁加了什么 repo / 改了哪些 tag」可被外部观察,不依赖登录 web UI 也不需要每次打开浏览器
  - **方案参考**(必选):
    - [prd.md §2 G-17 RSS feed 可订阅输出](./prd.md) — 可验收目标
    - [prd.md §4 UC-S RSS 订阅输出场景](./prd.md) — 用户路径与首期边界
    - [add.md §DA-35 RSS feed 来源与公开边界(2026-08-15 flesh)](./add.md) — 数据源 + 缓存 + 0 鉴权 ADR
    - [add.md §6.9 RSS 订阅输出场景](./add.md) — 数据流 / 配置流
    - [tasks.md UC-09-05 / IF-26-01](./tasks.md) — audit log 数据源 + 后端实现
  - **实现建议**(可选): 数据源复用 `lib/audit-log.ts:readAudit()`(append-only JSONL)按 `rss.actions` 字段过滤最近 N 条;`/feed.xml` 公开 Route Handler 无鉴权(假设部署在内网 / VPN 后,符合 N-3 单用户本地);item 字段最小化(标题 + ISO 时间 + repo 详情页链接 + guid),不写 description 避免泄漏 notes / readme;actions 配置存 `data/config.json` + `$USER_ROOT/config.json` 覆盖(沿用 IF-18-01);header 组件(全局 `app/layout.tsx`)右上角加 RSS icon 链接到 `/feed.xml`(`<link rel="alternate" type="application/rss+xml">` 同时写进 `<head>` 给 reader 自动发现);磁盘缓存 + fs-watcher 失效(写 audit log 时 chokidar 监听到 `.audit-log.jsonl` 变更即清缓存)
  - **DOD**(必选): 1. `GET /feed.xml` 返回标准 RSS 2.0 XML(`<?xml ...><rss version="2.0">` + `<channel>` + 至少 1 个 `<item>` 合法);2. `data/config.json` 缺省 `rss.actions: ['addRepo']`,通过 `$USER_ROOT/config.json` 覆盖可加入 `updateRepoTags` / `deleteRepo` / `addTag` 等其他动作;3. 仅配置内的动作出现在 feed,未配置的动作即使 audit log 有也不出现;4. feed item 字段最小:title(形如 `[addRepo] owner/name`)+ pubDate(ISO 8601)+ link(`/repos/owner__name`)+ guid(同 link);不暴露 notes / readme / description 等用户私有字段;5. 配置 `rss.enabled: false` 后 `/feed.xml` 返回 404 + header icon 隐藏;6. RSS reader(NetNewsWire / Feedly)可正常订阅并解析;7. 全局 header 右上角恒定可见 RSS icon(`<svg>` 16x16 + 链接 `/feed.xml`),所有页面(首页 / 详情 / 比较 / 管理)一致出现;8. 触发 addRepo 后 ≤ 1s RSS feed 反映新条目(磁盘缓存 + fs-watcher 失效);9. non-`addRepo` 动作不污染 feed(默认配置下 `updateRepoTags` 等不出现);10. audit log 缺失或损坏不 500,返回空 `<channel>`(空 feed 仍是合法 RSS);11. unit test 覆盖 XML 转义 / actions 过滤 / 空 log / guid 稳定
  - **优化升级**:
    - [ ] 支持按 slug 包含 / 排除(per-repo subscribe),例如只订阅特定维度 tag 的 repo
    - [ ] Atom 1.0 / JSON Feed 双格式输出(`/feed.atom` / `/feed.json`)
    - [ ] 单 repo 详情页加 `<link rel="alternate" type="application/rss+xml">` 让 RSS reader 在详情页也能发现 feed
  - **关联 IF**: IF-26-01

### UC-22: 浏览器品牌 favicon(2026-08-15 flesh)

> 让 gh-curio 在浏览器 tab / 收藏夹 / PWA 添加到桌面时有可见的品牌标识,而不是 Next.js 默认空 favicon;延续 header `Library` 图标的视觉语言。

- [ ] **UC-22-01** [P1]
  - **作为** 任何在浏览器访问 gh-curio 的开发者(尤其是同时打开多个 tab 收藏控)
  - **我希望** 在浏览器 tab / 收藏夹 / 移动端 home screen 看到 gh-curio 的品牌 favicon(品牌色背景 + 居中 "g" 字)
  - **以便** 一眼区分与其他收藏工具的 tab、从收藏夹快速找回、移动端 "添加到桌面" 后有品牌而非空白方块
  - **方案参考**(必选):
    - [prd.md §2 G-18 浏览器品牌 favicon](./prd.md) — 可验收目标
    - [prd.md §4 UC-T 浏览器 favicon 场景](./prd.md) — 用户路径与首期边界
    - [add.md §DA-36 favicon 动态生成(2026-08-15 flesh)](./add.md) — Next.js 动态 icon.tsx 决策
    - [add.md §6.10 favicon 场景](./add.md) — 实现路径
    - [tasks.md IF-27-01](./tasks.md) — 后端实现
  - **实现建议**(可选): Next.js 15 原生 `app/icon.tsx`(32x32 favicon)+ `app/apple-icon.tsx`(180x180 apple-touch-icon),两个文件 export default 各自尺寸的 `ImageResponse`;背景色用 `--accent` brand 主色(`presets[default].accent`,沿用 theme-preset palette);文字 "g" 用 `next/font/google` `Geist Mono` weight 700 + 大字号居中;**不**存静态 .ico / .png 文件;不引入第三方图标库;Next.js 自动产出 `<link rel="icon">` + `<link rel="apple-touch-icon">` 注入 `<head>`;沿用 UC-07-05 theme preset 调色板使 favicon 颜色随主题切换(虽然浏览器 tab icon 一般不响应 prefers-color-scheme,但保持设计一致性)
  - **DOD**(必选): 1. `app/icon.tsx` 导出 `ImageResponse` 32x32 动态生成;2. `app/apple-icon.tsx` 导出 `ImageResponse` 180x180 动态生成;3. 浏览器访问任一页面,`<head>` 含 `<link rel="icon" href="/icon">` + `<link rel="apple-touch-icon" href="/apple-icon">`(Next.js 自动注入);4. `<link rel="icon">` Content-Type 正确(image/png 或 image/x-icon);5. 浏览器 tab 显示品牌色背景 + "g" 字 favicon;6. 移动端 "添加到主屏幕" 使用 180x180 apple-touch-icon,非空白;7. 收藏夹列表显示 favicon 而非默认空白文档图标;8. 0 静态资源文件提交到 `public/`(全部由 icon.tsx / apple-icon.tsx 动态生成);9. `pnpm typecheck && pnpm test && pnpm lint` 通过;10. brand 色与 `theme-preset` palette 一致(default preset = 蓝调)
  - **优化升级**:
    - [ ] 加 dark mode 变体(`<link rel="icon" media="(prefers-color-scheme: dark)">`),夜间深色背景 + 浅色 "g"
    - [ ] 加 SVG `icon.svg` 作为矢量源,现代浏览器优选
    - [ ] 加 maskable icon(纯背景无字)用于 Android adaptive icon
    - [ ] 节日彩蛋版(如春节红 + 鞭炮 emoji)
  - **关联 IF**: IF-27-01

### UC-23: 部署架构升级 — 纯前端 SPA + GitHub App OAuth(2026-08-15 flesh)

> 把 gh-curio 从"单进程 Next.js + 本地 fs"重构为"静态 SPA 部署到 GitHub Pages + 1 个 serverless OAuth 代理函数",所有数据进入用户自己的 GitHub 仓库,LLM API key 与 token 进入 localStorage。多设备天然同步 = git;跨 tab 通知 = BroadcastChannel。零 Node 运行时。

- [ ] **UC-23-01** [P0]
  - **作为** 首次访问 gh-curio 的开发者
  - **我希望** 看到 GitHub App「Install / Authorize」按钮 + gh-curio 部署 URL,点击后跳到 `github.com/login/oauth/authorize` 完成授权,回调页面读 `code` → 调用 OAuth 代理函数换 access token → 写入 localStorage → 跳到应用首页
  - **以便** 无需手动创建 PAT、配环境变量、起 Next.js dev server,5 分钟内浏览器直接登录使用
  - **方案参考**(必选):
    - [add.md §7 DA-37 纯前端 SPA 部署模型(2026-08-15 flesh)](./add.md)
    - [add.md §7 DA-38 GitHub App OAuth over PAT](./add.md)
    - [add.md §7 IF-28-08 OAuth 代理函数](./add.md)
    - [prd.md §4 UC-V 首次访问与 OAuth onboarding 场景](./prd.md)
    - [prd.md §2 目标 G-20 5 分钟 onboarding](./prd.md)
    - [tasks.md IF-28-01 / IF-28-08](./tasks.md)
  - **实现建议**(可选): OAuth state 参数含 PKCE code_verifier 防 CSRF;代理函数部署在 Cloudflare Worker(`/api/oauth/exchange` route),接收 `code` → 用 `GITHUB_CLIENT_SECRET` 换 `installation_token` → 临时重定向到 SPA `/#token=...`(fragment 不进 server log)→ SPA 从 hash 读 token 后立即写 localStorage 并清 hash
  - **DOD**(必选): 1. 首次访问根路径看到「Connect to GitHub」CTA;2. 点击 CTA 跳 `github.com/login/oauth/authorize?client_id=...&scope=repo,read:user`;3. 授权后跳回 `https://<gh-pages-host>/oauth/callback?code=...&state=...`;4. callback 页调用 `POST /api/oauth/exchange`(代理函数)返回 `{ token, expiresAt }`;5. token 写入 `localStorage['gh-curio.token']` 并清除 URL hash/query;6. SPA 检测到 token 后跳 `/repos`;7. 缺 `client_secret` / state 校验失败 / token exchange 失败均有清晰错误 UI;8. 不存任何 cookie,纯 localStorage
  - **优化升级**:
  - **关联 IF**: IF-28-01, IF-28-08

- [ ] **UC-23-02** [P0]
  - **作为** 已登录但还没选 repo 的 gh-curio 用户
  - **我希望** 在 Settings 页粘贴一个 GitHub repo URL(或 owner/name)作为"目标数据仓库",校验访问权限后写入 localStorage;首次写时若 repo 为空,自动初始化 `taxonomy.yml` + `.gh-curio/` 目录结构
  - **以便** gh-curio 后续所有 addRepo / editTag / refresh 都自动 commit 到该 repo,跨设备用同一 repo = 跨设备同步
  - **方案参考**(必选):
    - [add.md §7 DA-2 `$USER_ROOT` v2 视角升级](./add.md)
    - [add.md §7 IF-28-02 Git store layer](./add.md)
    - [prd.md §4 UC-V 首次访问与 OAuth onboarding 场景](./prd.md)
    - [prd.md §5.1 核心实体(v2 列)](./prd.md)
    - [tasks.md IF-28-02 / IF-28-09](./tasks.md)
  - **实现建议**(可选): URL 解析为 `{owner, repo, branch?}`;默认 branch = `main`;权限校验走 Contents API `GET /repos/{owner}/{repo}` 返回 200/403;空 repo 检测走 `GET /repos/{owner}/{repo}/contents/` 返回空数组 → 自动 commit 一个 init commit:`taxonomy.yml`(shipped default 内嵌)+ `.gh-curio/README.md` + `.gh-curio/audit.jsonl`(空)
  - **DOD**(必选): 1. Settings 页提供 `<input>` 接受 `https://github.com/owner/repo` 或 `owner/repo`;2. 解析后展示确认卡片(repo 名 + 权限 + 分支);3. `403` 显示「无权限,请先 Install GitHub App」;4. `404` 显示「repo 不存在」;5. 确认后写入 `localStorage['gh-curio.target']`;6. 首次访问该 repo 时自动 commit init 三件套(`taxonomy.yml` / `.gh-curio/README.md` / `.gh-curio/audit.jsonl`);7. 已存在的 `taxonomy.yml` 覆盖默认(尊重用户改动);8. 切换 repo 有显式「Move data」二次确认弹窗(防误操作覆盖)
  - **优化升级**:
  - **关联 IF**: IF-28-02, IF-28-09

- [ ] **UC-23-04** [P0]
  - **作为** 日常使用 gh-curio 添加新 repo 的开发者
  - **我希望** 粘贴 URL 后,gh-curio 通过 Contents API **分 3 个原子 commit** 把 `info.json` + `readme.md` + `notes.md` 写入目标 git repo(每个 commit 单独 SHA),UI 实时显示 commit hash
  - **以便** git log 清晰看到「什么文件、什么时间、被什么事件写入」,rollback 单文件不牵动其他文件,且符合 DA-6 字段归属契约(物理分文件 = 字段归属)
  - **方案参考**(必选):
    - [add.md §7 DA-40 乐观并发:Contents API 409-retry](./add.md)
    - [add.md §7 IF-28-02 Git store SHA-compare + 409-retry](./add.md)
    - [prd.md §5.3 v2 写入路径 — commit-as-write](./prd.md)
    - [tasks.md IF-28-02](./tasks.md)
  - **实现建议**(可选): 顺序 commit(`PUT /repos/{owner}/{repo}/contents/{path}` 依次),每次 commit 拿返回的 `commit.sha` 串到下一次 commit 的 `parentSha`(可选,git 不强制);每次 commit 单独 `path` URL,失败可单独 retry 不影响其他文件;若并发写同一文件触发 `409 Conflict`,读最新 SHA → 重试最多 3 次(DA-40,指数退避 100ms / 300ms / 900ms)
  - **DOD**(必选): 1. addRepo 单 URL ≤ 30s 完成(SLA 同 G-1);2. `info.json` / `readme.md` / `notes.md` **分别独立 commit**(git log 显示 3 条记录);3. commit message 含 `[gh-curio] add owner/name` 前缀;4. `info.json` 含 `fetchedAt` 时间戳;5. 并发写同文件触发 `409` 时自动 SHA-compare 重试(最多 3 次);6. UI 实时显示当前 commit sha(`正在提交 notes.md → abc1234`);7. 失败 commit 不留半成品(`info.json` 成功 + `readme.md` 失败时,info.json commit 保留,readme 不出现);8. UI 给出 retry / skip 选项
  - **优化升级**:
  - **关联 IF**: IF-28-02

- [ ] **UC-23-05** [P0]
  - **作为** 使用 LLM 打标功能的开发者
  - **我希望** 在 Settings 里配置 Anthropic / OpenAI / Custom(任意 OpenAI-compatible base URL)三选一 + API key,key 存 localStorage;addRepo 时 LLM 调用从浏览器原生 `fetch` 直接打 provider endpoint,不再经过任何 Next.js Server Action
  - **以便** LLM 调用随浏览器跑,不消耗 gh-curio 部署端任何算力,key 完全留在本机,多浏览器切换 provider 自由
  - **方案参考**(必选):
    - [add.md §7 DA-42 Anthropic 浏览器 CORS header](./add.md)
    - [add.md §7 DA-43 LLM provider 矩阵](./add.md)
    - [add.md §7 IF-28-04 浏览器 LLM provider 抽象](./add.md)
    - [prd.md §4 UC-W 纯前端部署形态下的写流程](./prd.md)
    - [prd.md §8 R-6 OpenAI / Custom CORS 限制](./prd.md)
    - [tasks.md IF-28-04 / IF-28-08](./tasks.md)
  - **实现建议**(可选): Settings 页三个 provider tab,每个含 `baseUrl` / `apiKey` / `model` 三字段(Anthropic 默认 `https://api.anthropic.com/v1/messages` + `claude-haiku-4-5`;OpenAI 默认 `https://api.openai.com/v1/chat/completions` + `gpt-4o-mini`;Custom 默认空 + 用户填);Anthropic 调用自动加 `anthropic-dangerous-direct-browser-access: true` header(DA-42 必要);OpenAI / Custom 因 CORS 限制走代理(IF-28-08 OAuth 代理**不可复用**,需单独的 `/api/llm-proxy`,只在 OpenAI / Custom 时启用)
  - **DOD**(必选): 1. Settings 三 provider tab 可切换,API key 写入 `localStorage['gh-curio.llm.<provider>.apiKey']`;2. addRepo 时按当前 provider 调对应 endpoint(URL 完整不变);3. Anthropic 调用自动带 `anthropic-dangerous-direct-browser-access: true` header;4. OpenAI / Custom 因 CORS 失败时自动 fallback 到 `/api/llm-proxy`(如部署了);5. API key 永不出现在网络面板以外的日志 / 截图;6. key 缺失时 LLM step skip,UI 提示「请在 Settings 配置 API key」;7. provider 切换后下次 addRepo 即生效,无需重启
  - **优化升级**:
  - **关联 IF**: IF-28-04, IF-28-08

- [ ] **UC-23-06** [P1]
  - **作为** 同时打开 2 个 gh-curio tab 的开发者
  - **我希望** 一个 tab addRepo / editTag 后,另一个 tab 在 ≤ 1s 内自动 reflect 改动(列表更新、详情刷新),无需手动 F5
  - **以便** 「主工作 tab + 详情辅助 tab」并行场景下数据一致,且 dev 期不依赖 Server-Sent Events
  - **方案参考**(必选):
    - [add.md §7 DA-41 BroadcastChannel 取代 SSE](./add.md)
    - [add.md §7 IF-28-05 跨 tab 同步](./add.md)
    - [prd.md §4 UC-X 跨 tab / 跨设备同步](./prd.md)
    - [tasks.md IF-28-05](./tasks.md)
  - **实现建议**(可选): 单一 `BroadcastChannel('gh-curio')`;发端在 commit 成功后 `bc.postMessage({ type: 'repo-upserted', slug, sha })`;收端在 hook 里触发 SWR `mutate(slug)` / 列表 store 更新;同时订阅 `localStorage` 的 `storage` 事件作为 fallback(老浏览器 / iframe 嵌套)
  - **DOD**(必选): 1. tab A 提交 addRepo 后 tab B 在 ≤ 1s 看到新条目;2. tab A 编辑 tag 后 tab B 详情页 tag 列表刷新;3. tab A 删除 repo 后 tab B 列表移除;4. 关闭 / 打开新 tab 时不抛错;5. 跨 tab 消息 payload ≤ 1KB(只传 slug + sha,不传全文);6. 单一 tab 时不消耗额外资源(无 BroadcastChannel 实例不创建)
  - **优化升级**:
  - **关联 IF**: IF-28-05

- [ ] **UC-23-08** [P2]
  - **作为** 想要 RSS 订阅的旧用户(从本地 Next.js 时代迁来)
  - **我希望** 在 Settings 选「将 feed.xml commit 到 git repo」或「浏览器 blob 下载」二选一,前者 feed 提交到目标 repo 的 `.gh-curio/feed.xml` 并走 GitHub Pages 子路径公开;后者每次手动点按钮生成 Blob 下载
  - **以便** RSS 复用在纯前端部署下仍可用,且不依赖任何 server-side route handler(`/feed.xml` 静态托管模式 → repo 内文件 → Pages 直接 serve)
  - **方案参考**(必选):
    - [add.md §7 IF-28-07 浏览器端 RSS 生成](./add.md)
    - [add.md §7 DA-35 RSS feed 来源与公开边界 v2 升级](./add.md)
    - [prd.md §4 UC-X 跨 tab / 跨设备同步](./prd.md)
    - [tasks.md IF-28-07](./tasks.md)
  - **实现建议**(可选): 「commit to repo」路径:`generateFeedXml()`(复用 IF-26-01 纯函数)→ Contents API `PUT .gh-curio/feed.xml` 周期 commit(默认每 10 分钟一次,基于最近 audit log 变化触发);「blob 下载」路径:`new Blob([xml], { type: 'application/rss+xml' })` + `<a download>` 触发;Settings toggle 控制模式(`repo` / `download` / `off`)
  - **DOD**(必选): 1. Settings 提供 RSS 模式 toggle(`repo` / `download` / `off`);2. `repo` 模式下 `feed.xml` commit 到 `.gh-curio/feed.xml`,GitHub Pages 公开 `https://<user>.github.io/<repo>/.gh-curio/feed.xml` 可 RSS reader 订阅;3. `download` 模式点按钮触发浏览器下载 `gh-curio-feed-YYYY-MM-DD.xml`;4. `off` 模式 UI 隐藏 RSS 入口;5. feed 内容与原 IF-26-01 等价(actions 过滤 + 字段最小化);6. 复用 IF-28-04 同样的 actions 配置机制
  - **优化升级**:
  - **关联 IF**: IF-28-07

### IF-22: Repo list 导出

- [x] **IF-22-01** [P1]
  - **特性描述**: 当前 repo list 结果快照与实时列选择模型 —— 复用列表已筛选 / 排序后的结果与既有列定义,导出时即时勾选列和格式,不持久化、不重新查询
  - **方案参考**(必选):
    - [add.md §6.1 列表 / 筛选 / 交互](./add.md) — 列表导出入口
    - [prd.md §4 用户场景 — 列表快照导出](./prd.md) — 用户路径
  - **实现建议**(可选): 纯 client-safe 类型描述 `ExportColumn` / `ExportFormat` / `ExportSnapshot`;复用当前 table columns 与 filtered / sorted rows,导出弹窗关闭即丢弃选择
  - **DOD**(必选): 选择列不会改变列表筛选 / 排序;导出只含当前结果;默认列与可选列清晰;空选 / 空结果有可理解反馈;不产生配置文件或 server action
  - **优化升级**:
  - **关联 UC**: UC-19-01

- [x] **IF-22-02** [P1]
  - **特性描述**: md / csv / txt 三种格式化与对齐 —— txt 使用固定宽度 column 输出,数字列右对齐、非数字列左对齐;md 使用 Markdown 分隔线表达对齐;csv 保留列顺序并正确转义逗号、引号与换行
  - **方案参考**(必选):
    - [add.md §DA-30 列表导出格式与边界](./add.md) — 格式与对齐规则
    - [prd.md §2 G-12](./prd.md) — 可验收目标
  - **实现建议**(可选): 抽出无 React / 无 Node IO 的纯格式化函数,以列类型决定 alignment;统一处理 null / undefined / 多行文本 / 超长值截断策略
  - **DOD**(必选): 三种格式输出稳定;数字列右对齐、文本列左对齐;CSV RFC 4180 风格字段转义;md 表格结构可渲染;单元测试覆盖空值、长值、逗号、引号、换行与混合数字 / 文本列
  - **优化升级**:
  - **关联 UC**: UC-19-01

- [x] **IF-22-03** [P1]
  - **特性描述**: 客户端剪切板复制、文件下载与导出时间尾行 —— 同一份格式化文本可复制到 navigator.clipboard 或通过 Blob 下载,所有格式末行附带 ISO 8601 导出时间
  - **方案参考**(必选):
    - [add.md §6.1 列表 / 筛选 / 交互](./add.md) — 复制 / 下载入口
    - [add.md §DA-30 列表导出格式与边界](./add.md) — 不新增后端接口
  - **实现建议**(可选): 浏览器能力不可用时给出 toast / fallback 提示;文件名包含 `gh-curio-repos-YYYY-MM-DD`;时间生成集中在导出动作而非格式化纯函数
  - **DOD**(必选): 复制成功有反馈;下载文件扩展名与格式一致;权限拒绝 / clipboard 不可用不白屏;末行准确包含导出时间;浏览器 API 相关路径有 jsdom / E2E 覆盖
  - **优化升级**:
  - **关联 UC**: UC-19-01

### IF-23: 维度内 OR / AND 筛选契约

> 支撑 UC-20-01 的 client-safe 筛选状态、URL round-trip、匹配语义与标签集合持久化。

- [x] **IF-23-01** [P1]
  - **特性描述**: 扩展 `lib/repo-filter.ts` 的 `FilterState`,增加 per-dimension include operator map;`parseSelection`、现有序列化入口与 `matchesSelection` 共同维护默认 OR / 可选 AND 契约,并让 `components/tag-filter-bar.tsx`、`app/page.tsx` 与 UC-05-04 标签集合共享同一状态来源。**2026-08-05 升级**:wire format v2 polish——mode prefix 改 `~`(exclude)/ 缺省(include)以彻底消除 `%2B` / `%3A` 等转义(DA-33b 误判 "`+` 不被编码" 修正);read 端接受 3 种 mode prefix(无 prefix v2 / `~` v2 / `+`/`-`/`=` legacy),write 端仅 v2
  - **方案参考**(必选):
    - [add.md §DA-31 维度内 OR / AND 组合筛选](./add.md) — 数据契约、兼容规则与范围边界
    - [add.md §DA-33b URL wire format v2 polish](./add.md) — 2026-08-05 mode prefix 方案
    - [add.md §6.1 日常浏览主流程](./add.md) — UI、URL 与标签集合调用链
    - [tasks.md UC-20-01](./tasks.md) — 用户行为与验收标准
  - **实现建议**(可选): operator map 缺省维度统一解释为 OR,URL 仅序列化非默认状态;维度内 AND 用全部 include slug 命中判断,OR 复用既有任一命中判断;exclude 保持独立 reject;复用 `lib/__tests__/repo-filter.test.ts` 增加匹配矩阵与 URL round-trip,并覆盖 admin / user 标签集合读写兼容;`serializeTagSelection` 输出 include = `dim:slug` / exclude = `~dim:slug`(零 `+` 前缀);`parseTagParam` 第一个字符为 `~` → mode='exclude',无 prefix → mode='include',legacy `+`/`-`/`=` 仍识别;URL 写入端(TagFilterBar.updateUrl、tag-favorites-bar.buildApplyUrl、tag-editor 等)跟随 v2 格式
  - **DOD**(必选): 1. `FilterState` 可表达每维度 OR / AND 且缺省为 OR;2. parse / serialize 对 operator round-trip 一致,旧 URL 缺少 operator 时行为不变;3. `matchesSelection` 覆盖同维度 OR / AND、跨维度 AND 与 exclude 独立排除;4. operator 随 UC-05-04 标签集合 save / edit / restore,旧集合按 OR 迁移读取;5. 单 tag 下 OR / AND 结果一致;6. `lib/__tests__/repo-filter.test.ts` 与标签集合相关测试覆盖上述矩阵;7. v2 wire format:`?tag=domain:d-ai/02-skill&tag=~task:11-llm` 浏览器地址栏零 `%xx` 转义;8. legacy `?tag=+shape:lib&tag=-task:gen` 仍 parse 正确(read 兼容)
  - **优化升级**:
    - [x] **URL wire format v2 polish — `+` / `-` 改 `~` / 缺省(2026-08-05 flesh)**:与 UC-02-01 优化升级同条 polish,实现侧:`serializeTagSelection` / `parseTagParam` / `parseOneTag` 三处同步;URL 写入端(TagFilterBar.updateUrl、tag-favorites-bar.buildApplyUrl、tag-editor 等)改 v2 格式;测试覆盖 v2 round-trip + 3 种 mode prefix read 兼容;DOD:浏览器地址栏直接显示 `?tag=domain:d-ai/02-skill&tag=~task:11-llm` 零转义;legacy 仍 parse;不影响 `TagEntry.mode` 数据字段;`URLSearchParams.toString()` 输出零 `+`/`-`/`=` mode prefix
  - **关联 UC**: UC-20-01

### IF-24: 知识库全量备份与恢复(2026-07-28 flesh)

> 支撑 UC-06-03 / UC-06-04 的服务端流式 tar 打包、zip-slip 安全解压、atomic move、pre-restore 兜底快照;admin middleware + file lock + atomicWrite 全部复用,不重造。

- [x] **IF-24-01** [P1]
  - **特性描述**: `$USER_ROOT` 全量目录的流式 tar.gz 生成器(`lib/backup.ts`),无第三方 tar 库依赖;遍历 `repos/` + `tags/` + 根级 `taxonomy.yml` / `config.json` + `.trash/` + 空 `.locks/` 目录,首 entry 写 `MANIFEST.json`,路径相对 `$USER_ROOT`,mode + mtime 保留;默认排除 `.audit-log.jsonl`(.audit-log/)除非 opt-in
  - **方案参考**(必选):
    - [add.md §DA-32 全量备份边界](./add.md) — 与 `/api/export` 的边界 + 排除清单
    - [add.md §6.6 知识库全量备份(UC-06-03)](./add.md) — 调用入口与响应头
    - [tasks.md UC-06-03](./tasks.md) — 用户行为与验收标准
  - **实现建议**(可选): 纯 Node `zlib.createGzip()` + 手写 tar header(512 字节固定头 + 路径 padding + mode/mtime/size 字段);每写完一个 entry 立即 flush,避免 `repos/<slug>/readme.md` 大文件堆积在内存;`MANIFEST.json` 含 `version`(取 `package.json`)、`generatedAt`(ISO)、`userRoot`(绝对路径)、`entryCount`、`totalBytes`、`includesAuditLog`(bool);`app/api/backup/route.ts` GET 直接 `new Response(readable, { headers: { 'Content-Type': 'application/gzip', 'Content-Disposition': 'attachment; filename="gh-curio-backup-YYYY-MM-DD.tar.gz"', 'Cache-Control': 'no-store' } })`;admin middleware(IF-08-05)复用
  - **DOD**(必选): 1. 输出合法 tar.gz(`tar tzf` / `tar xzf` 均通过);2. 解压后目录树与 `$USER_ROOT` 一致(`diff -r` 为空,`.audit-log.jsonl` 除外);3. `notes.md` body + `readme.md` 全文完整保留;4. mtime / mode 字节级一致;5. `MANIFEST.json` 含 5 个核心字段;6. 1000+ repo 知识库下不爆 Node 堆(实测 < 200MB);7. 单元测试覆盖空 `$USER_ROOT` / 单 repo / 含 readme / 含 trash / 含自定义 taxonomy
  - **优化升级**:
    - [x] 并行 zip 多个 readme 大文件(`zlib.createGzip()` 的 `level` 调到 4 平衡速度/压缩率)
        — **2026-07-28 deferral**:依赖 `lib/backup.ts` / `lib/restore.ts` 主体功能(段文 [x] 是 idea fleshed,实际代码未实现),留待后续 worktree 会话先建主体再回头补此条
    - [x] 备份进度条(长任务 SSE 推送)
        — **2026-07-28 deferral**:依赖 `lib/backup.ts` / `lib/restore.ts` 主体功能(段文 [x] 是 idea fleshed,实际代码未实现),留待后续 worktree 会话先建主体再回头补此条
    - [x] 自动跳过 `.locks/` 临时文件目录(写时拿锁,备份时不应阻塞)
        — **2026-07-28 deferral**:依赖 `lib/backup.ts` / `lib/restore.ts` 主体功能(段文 [x] 是 idea fleshed,实际代码未实现),留待后续 worktree 会话先建主体再回头补此条
  - **关联 UC**: UC-06-03

- [x] **IF-24-02** [P1]
  - **特性描述**: tar.gz 流式解压到 `$USER_ROOT/.restore-staging/<uuid>/`,逐 entry zip-slip 校验,校验和通过后 pre-restore 兜底快照 + atomic move;失败保留旧 `$USER_ROOT` 不动
  - **方案参考**(必选):
    - [add.md §DA-32 全量备份边界](./add.md) — zip-slip + 二次确认 + destructive 兜底
    - [add.md §6.6 知识库全量恢复(UC-06-04)](./add.md) — 调用入口与回显
    - [tasks.md UC-06-04](./tasks.md) — 用户行为与验收标准
  - **实现建议**(可选): `app/api/backup/route.ts` POST 接收 multipart/form-data,`lib/backup.ts:extractTarGz(stream, destDir)` 边读边解压,每 entry 校验 `path.normalize(entry.path)` 必须以 `${userRootRelative}/` 开头,否则 abort + 删 staging + 抛 `ZipSlipError`;`.audit-log.jsonl` 解压时直接拒绝(若 tar 含 audit-log,提示用户 opt-in 后再传一次);解压完毕读 `MANIFEST.json` 校验必填字段;server action `restoreFromStaging(stagingId, confirmPhrase)` 接 admin 二次确认 + atomic mv(`rename` staging → `$USER_ROOT` 同时 `rename` `$USER_ROOT` → `.restore-staging/.pre-restore-<ts>/`),失败时反向回滚;reboot fs-watcher 触发 SSE
  - **DOD**(必选): 1. 上传后返回 stagingId + MANIFEST 内容(不含 sensitive 字段),UI 显示供二次确认;2. zip-slip 测试用例(恶意 entry `../../etc/passwd` / 绝对路径 `/tmp/x` / symlink 跳出)全部 abort;3. pre-restore 兜底快照存在 `.restore-staging/.pre-restore-<ts>/` 且 `.trash/` 周期(30 天)自动清理;4. atomic move 用 `fs.rename` 单调用,失败时回滚 mv 回去;5. 单元测试覆盖正常恢复 / zip-slip 拒绝 / 中途失败 / 空 tar / 无 MANIFEST;6. 恢复成功后 `lib/repo-store.ts:listRepoDirs()` 看到新数据 + fs-watcher 推送 SSE
  - **优化升级**:
    - [x] pre-restore 兜底快照与 `.trash` 共用清理逻辑(避免双份 cron)
        — **2026-07-28 deferral**:依赖 `lib/backup.ts` / `lib/restore.ts` 主体功能(段文 [x] 是 idea fleshed,实际代码未实现),留待后续 worktree 会话先建主体再回头补此条
    - [x] 恢复前 diff 预览(列出将被覆盖的文件清单 + size)
        — **2026-07-28 deferral**:依赖 `lib/backup.ts` / `lib/restore.ts` 主体功能(段文 [x] 是 idea fleshed,实际代码未实现),留待后续 worktree 会话先建主体再回头补此条
    - [x] 大库下 staging 不放 `$USER_ROOT` 内(放 `$USER_ROOT/../.restore-staging/`,避免半恢复态看不到 staging)
        — **2026-07-28 deferral**:依赖 `lib/backup.ts` / `lib/restore.ts` 主体功能(段文 [x] 是 idea fleshed,实际代码未实现),留待后续 worktree 会话先建主体再回头补此条
  - **关联 UC**: UC-06-04 / IF-01-01

### IF-25: 数据刷新调度 — 进程内 daemon(2026-08-05 flesh)

> 支撑 UC-01-04 升级(2026-08-05 flesh 重写 DA-22)。从 2026-07-17 flesh 规划的"外部 cron route + 7d 阈值 + per-run 10 + stderr 日志"切换为 "Next.js 进程内 daemon + dynamic interval + 7d 阈值 + per-run 5 + JSONL + admin UI viewer"。复用 IF-16-01 既有纯函数(`shouldRefresh` / `pickRefreshTargets` / `runBatchRefresh`)的语义但**丢掉**外部 cron route 与 `CRON_SECRET` env,**新增** daemon 装钉 + HMR 安全 + JSONL writer + admin viewer + 手动 trigger server action。

- [x] **IF-25-01** [P1]
  - **特性描述**: `lib/refresh-scheduler.ts` — Next.js 进程内 refresh scheduler daemon,`setTimeout` 动态间隔调度;启动时扫首批过期 repo,每次 run 完后按"最早过期时间 - now"重排下次 delay(早于 now 则立即跑);默认 ON,`CURIO_AUTO_REFRESH=off` opt-out;阈值 `CURIO_REFRESH_THRESHOLD_DAYS` 默认 7d;per-run limit 5;`globalThis` 单例缓存 timer + `module.hot.dispose` 主动 `clearTimeout`(HMR 安全);`instrumentation.ts` 注册并 `NEXT_RUNTIME === 'nodejs'` 二次确认防 edge 误启;不引入外部 cron / Redis / cluster 协调。管理员手动触发走 server action `refreshStaleReposAction()`(IF-25-03)与 daemon 共享同一 `refreshOne` 核心函数(trigger 不同)
  - **方案参考**(必选):
    - [add.md §DA-22 刷新调度 — 2026-08-05 重写主体](./add.md) — 主 ADR(规则 1/2 简化 + per-run limit + new env)
    - [add.md §1.2 关键设计取舍 — scheduler 是 daemon 不是 cron](./add.md) — 设计决策
    - [add.md §4.3 进程模型 — daemon 单进程 + HMR 安全](./add.md) — HMR 处理
    - [prd.md §2 目标 G-16 数据新鲜度自动维护](./prd.md) — 可验收目标
    - [prd.md §4 UC-R 数据新鲜度自动维护场景](./prd.md) — 用户动机
  - **实现建议**(可选): 单文件 `lib/refresh-scheduler.ts`:`shouldRefresh(repoMeta, readmeMeta, thresholdDays)` 纯函数(规则 1 = `fetchedAt > thresholdDays`,规则 2 短路 = readme 截断 OR size < 5KB);`pickRefreshTargets(allRepos, limit, thresholdDays)` 纯函数返回 `Repo[]`;`runBatchRefresh(slugs)` 串行调 `repo-store.refreshMeta()`(沿用 IF-16-01,内部 `writeRepoReadme` 也调);daemon 主体 `setTimeout(runOnce, computeNextDelayMs())` 单例 (`globalThis.__curioRefreshScheduler`);`computeNextDelayMs()` = `Math.max(0, earliestFetchedAtExpiry - Date.now())`;`runOnce()` 后立即 `scheduleNext()` 重排;`getStatus()` 暴露 `{ enabled, lastRunAt, lastRunResult, nextRunAt }` 给 admin viewer;HMR `if (module.hot) module.hot.dispose(() => clearTimeout(timerHandle))`(`if (module.hot)` 保 prod 安全);`CURIO_AUTO_REFRESH=off` 时 daemon 不注册 + `setEnabled(false)` 主动 `clearTimeout`;`CURIO_REFRESH_THRESHOLD_DAYS` 由 `lib/llm-config.ts` 同款加载模式(`loadEnvInt()` 工具,缺省 7);阈值与 `data/config.json` / `$USER_ROOT/config.json` (via IF-18-01) 字段对齐:`refreshThresholdDays: number`(env 优先)
  - **DOD**(必选): 应用 boot 后 ≤ 5s 内首批 ≤ 5 条过期 repo 跑出;阈值默认 7d 通过 `CURIO_REFRESH_THRESHOLD_DAYS` env 覆盖生效;`CURIO_AUTO_REFRESH=off` daemon 不注册(timer handle 为 null);HMR 多次触发 timer 句柄不重复(`module.hot.dispose` 主动清理);`getStatus()` 返回实时状态;`refreshOne(slug)` 与 IF-16-01 既有手动路径共用同一函数;edge runtime 不误启 daemon;`pickRefreshTargets` 单测覆盖 0 / 1 / 5 / 6+ stale repo + threshold 边界值;多副本场景每个进程独立 daemon 跑,文件锁串行化(无数据冲突但 GH 配额 × N — 残留问题在 add.md §5.4);`pnpm test` 通过;启动可见 stderr 输出 `scheduler started` + 首批 run 结果
  - **优化升级**:
  - **关联 UC**: UC-01-04

- [x] **IF-25-02** [P1]
  - **特性描述**: `lib/refresh-log.ts` — append-only JSONL writer,写 `$USER_ROOT/refresh-log.jsonl`,每行结构化字段 `{ ts, trigger: 'daemon'|'manual'|'admin', slug, reason, result, error?, durationMs }`;rotate 90d(> 1MB 触发 gzip 归档到 `$USER_ROOT/.refresh-log.archive/<ts>.jsonl.gz`);同时 stderr 结构化日志(沿用 `lib/logger.ts` pino,加 `lib/log-sanitizer.ts` 脱敏);**不**暴露 GitHub token / LLM key / 原始栈 / 原始 HTTP 响应;`getRecentEntries({ slug?, sinceMs?, untilMs?, result?: 'ok'|'failed', limit, cursor })` 纯函数读过滤器供 admin viewer
  - **方案参考**(必选):
    - [add.md §DA-22 决策记录 — JSONL + admin viewer](./add.md) — ADR 锚定
    - [add.md §6.x Audit log 调查误操作 §§ reference](./add.md) — 沿用 audit-log.jsonl 风格(`lib/audit-log.ts` 同款 append + rotate)
  - **实现建议**(可选): `lib/refresh-log.ts` 单文件提供 4 个 API:`appendEntry(entry)`(atomic 文件锁 + 单行 append)、`getRecentEntries(filters)`(流式 readline + 倒序 + limit + cursor)、`rotate(now)`(检查文件 size + 触发 gzip rename + 创建新 .jsonl)、`prune(olderThan)`(清理 archive 超过 90d 文件);与 `lib/audit-log.ts`(已有)share 同款 `withFileLock + appendFile` 模式;reason 枚举 = `'fetchedAt>Nd' | 'readme-truncated' | 'size<5kb' | 'manual-click' | 'admin-batch'`;`ts` ISO8601 UTC;`durationMs` 整 refresh 耗时(包括 GH fetch + writeRepoReadme + 信息落盘);error 字段 = 友好错误(经 `lib/friendly-error.ts` 转换过的中文文案,非原始 SDK 错误),可选 stack summary 但不含 token / key;`CURIO_LOG_LEVEL=debug` 时 stderr 输出额外细节,默认 `info` 同样输出
  - **DOD**(必选): append 单行后 `$USER_ROOT/refresh-log.jsonl` 长度 + 1 + 行尾 `\n`;rotate 触发条件为 size > 1MB(测试用 0.5MB 阈值验证);rotate 后 archive 文件名 `<ts>.jsonl.gz` 可读;`getRecentEntries` 四种 filter 至少 3 case 单测;脱敏校验:模拟 entry 含 `ghp_xxx` / `sk-xxx` 字符串,getRecentEntries 输出不含;`lib/audit-log.ts` 风格 append 复用,无新增依赖;IO 失败(磁盘满 / 权限不足)走 `lib/friendly-error.ts` 友好错误映射,不影响 daemon 下一 run
  - **优化升级**:
  - **关联 UC**: UC-01-04

- [x] **IF-25-03** [P1]
  - **特性描述**: admin "数据刷新" 区块(`/admin/refresh`)— 状态卡(7/30/90d 跑过刷新总数 + 失败率,从 IF-25-02 `getRecentEntries` 派生,无新 IO)+ 历史 viewer(分页 50 + slug filter + 时间范围 filter + result filter;grep 风格搜索;展示完整字段 + 错误摘要 + duration)+ "Refresh All Stale Now" 手动 trigger 按钮(调 `server/actions/refresh-stale-repos.ts:refreshStaleReposAction()`)+ daemon 状态指示(`enabled / disabled / last-run / next-run`,从 IF-25-01 `getStatus()` 派生);admin-only 入口(走 IF-08-05 admin middleware + IF-25-03 server action server 守卫);进度 overlay 复用 IF-17-01 `batchAutoTagAction` progress overlay 通用组件
  - **方案参考**(必选):
    - [add.md §DA-22 决策记录 — admin viewer 段(2026-08-05 flesh 新增)](./add.md) — ADR 锚定
    - [add.md §6.4 管理工作区导航 — `/admin/refresh` 子节点](./add.md) — 路由 + 盾牌流程图分支
    - [add.md §7.4 admin 鉴权 + uiVisibility 矩阵](./add.md) — admin 守卫 + UI 不暴露
    - [IF-17-01 批量回填 progress overlay](./tasks.md) — 复用组件参考
  - **实现建议**(可选): 新增路由 `app/admin/refresh/page.tsx`(RSC 首屏调 `getRecentEntries` 拿首页 + `getStatus()` 拿 daemon 状态);client component `RefreshAdminPanel` 含 4 section(状态卡 + viewer + manual trigger + daemon 状态);viewer 用 `RefreshLogTable`(`RefreshLogEntry` Zod schema),分页 cursor-based `nextCursor` 模式;`refreshStaleReposAction()` 串行 `for slug of pickRefreshTargets(...) await refreshOne(slug)`,返回 `{ processed, failed, errors[] }` 并 append 到 IF-25-02;progress overlay trigger 后立即拿新 entries SSE push(沿用 fs-watcher → SSE 通道,refresh scheduler 写完 info.json/readme.md 触发 chokidar 已有路径,无需新增 SSE channel);UI 不暴露给 non-admin(`if (!isAdmin()) return null`);status card 数据基于 `getRecentEntries({ sinceMs: now - 7d|30d|90d })` 派生不调新 IO
  - **DOD**(必选): admin 登录后 `/admin/refresh` 可见 4 section;状态卡数字 = `getRecentEntries` 真实派生(filter `:7d` `:30d` `:90d`);viewer 分页 50/cursor 工作;slug / 时间 / result filter 三者任一组合生效;manual trigger 后 progress overlay 弹窗、实时追加新 log 行(基于已有 SSE fs-event-listener);non-admin URL 直接访问 302 → `/admin/login`(沿用 IF-08-05 middleware);状态指示器正确反映 `CURIO_AUTO_REFRESH=off` → `disabled`;刷新完成后下一次进 `/admin/refresh` viewer 立即可见新 entries(无 stale)
  - **优化升级**:
  - **关联 UC**: UC-01-04

### IF-26: RSS 订阅输出 — feed.xml 路由 + 生成器(2026-08-15 flesh)

> 支撑 UC-21-01。从 `lib/audit-log.ts:readAudit()` 拉取过滤后的最新条目,渲染标准 RSS 2.0 XML,通过 Next.js Route Handler 公开;actions 配置存 `data/config.json` + `$USER_ROOT/config.json` 覆盖;header 加 RSS icon link;磁盘缓存 + fs-watcher 失效。

- [x] **IF-26-01** [P3]
  - **特性描述**: `app/feed.xml/route.ts` Route Handler + `lib/rss.ts` 生成器 + `lib/config.ts` 加 `rss.actions: string[]` + `lib/user-config.ts` / `$USER_ROOT/config.json` 覆盖路径(沿用 IF-18-01)+ header 组件加 RSS icon link + 磁盘缓存 `$USER_ROOT/.cache/feed.xml` + chokidar 监听 `.audit-log.jsonl` 变化即 `fs.rm(cacheFile)` 失效。`route.ts` GET 处理:读 `data/config.json` + `$USER_ROOT/config.json` 合并后拿 `rss.actions`(缺省 `['addRepo']`);若 `rss.enabled === false` 返回 404 Response;否则调 `lib/rss.ts:generateFeedXml(actions)` 拿 XML 字符串(优先从 cacheFile 读,cache miss 时调 `lib/audit-log.ts:readAudit({ limit: 100 })` 过滤 action → 转 `<item>` 列表 → 写 cacheFile);返回 `Response` with `Content-Type: application/rss+xml; charset=utf-8` + `Cache-Control: public, max-age=60`。`lib/rss.ts` 提供:1) `generateFeedXml(actions: string[])` —— 输出 RSS 2.0 `<channel>`(title=`gh-curio activity` + link=baseUrl + description=`Activity feed for gh-curio` + lastBuildDate + 最多 100 个 `<item>`);2) `auditRecordToItem(rec: AuditRecord)` —— 单条转 `<item>`(title=`[${rec.action}] ${rec.slug ?? ''}` + pubDate ISO + link=`/repos/<slug>` + guid 同 link + 空 description,不暴露 notes/readme);3) `escapeXml(s: string)` —— XML 转义工具(处理 `<` / `>` / `&` / `"` / `'`)。header icon:在 `app/layout.tsx` 顶部 `<header>` 右上角加 `<a href="/feed.xml" target="_blank" rel="alternate" type="application/rss+xml" aria-label="RSS feed"><RSSIcon /></a>` + 同时在 `<head>` 加 `<link rel="alternate" type="application/rss+xml" href="/feed.xml" title="gh-curio activity">` 给 reader 自动发现;`rss.enabled === false` 时整个 `<a>` 不渲染。baseUrl 从 `process.env.NEXT_PUBLIC_BASE_URL` 或 request URL derive,缺省 `http://localhost:3636`
  - **方案参考**(必选):
    - [add.md §DA-35 RSS feed 来源与公开边界(2026-08-15 flesh)](./add.md) — 主 ADR(数据源 + 0 鉴权 + 缓存策略)
    - [add.md §6.9 RSS 订阅输出场景](./add.md) — 数据流 / 配置流 / 缓存失效
    - [prd.md §2 G-17 RSS feed 可订阅输出](./prd.md) — 可验收目标
    - [prd.md §4 UC-S RSS 订阅输出场景](./prd.md) — 用户动机
    - [IF-18-01 配置覆盖合并读取](./tasks.md) — `$USER_ROOT/config.json` 覆盖模式
    - [IF-25-02 refresh-log.ts](./tasks.md) — 同款 JSONL append + 磁盘缓存风格参考
  - **实现建议**(可选): `app/feed.xml/route.ts` RSC route handler,`runtime = 'nodejs'`(因读 filesystem);`GET()` 返回新 `Response(xml, { headers: { 'Content-Type': 'application/rss+xml; charset=utf-8', 'Cache-Control': 'public, max-age=60' } })`;actions 配置读取走 `lib/load-effective-config.ts` 复用 IF-18-01 已有的 USER_ROOT → ROOT → DEFAULT 合并链,`rss` 字段缺省 `{ enabled: true, actions: ['addRepo'] }`;`lib/rss.ts` 单文件 export 三个纯函数,无 Node IO 无 React,纯字符串拼接 + 转义 + 对象数组 → XML 字符串;`escapeXml` 单测覆盖 `<` / `>` / `&` / 引号 / emoji / 控制字符(后者 strip);`generateFeedXml` 单测覆盖 0 条 / 1 条 / 多条 / actions 全空 / slug 缺失 / audit log 缺失分支;header icon 用纯 SVG inline(无新依赖,16x16 viewBox,标准 RSS wave path);chokidar watcher 在 `lib/fs-watcher.ts` 已有 watch 列表中加 `.audit-log.jsonl`,debounce 100ms 后 `fs.rm(cacheFile, { force: true })`(cacheFile 不存在不报错);`rss.actions` 字段 Zod 校验:`z.array(z.enum(AuditAction))` 缺省 `['addRepo']`,非法值启动 warn + 落到默认;首次访问 cache miss 时同步生成 + 写入 cacheFile(异步写不阻塞响应);`AuditAction` 类型从 `lib/audit-log.ts` re-import,保证 RSS 输出的 action 与审计日志 action 字面一致
  - **DOD**(必选): 1. `GET /feed.xml` 返回 RSS 2.0 合法 XML,`Content-Type: application/rss+xml` 正确;2. `data/config.json` 缺省 `rss: { enabled: true, actions: ['addRepo'] }` 时 feed 仅含 addRepo 事件;3. `$USER_ROOT/config.json` 加 `rss.actions: ['addRepo', 'updateRepoTags']` 后 feed 立即含两类事件(无需重启 dev);4. `data/config.json` 设 `rss.enabled: false` 后 `/feed.xml` 返 404 + header icon 隐藏;5. `<item>` 字段最小:title + pubDate + link + guid,不含 notes/readme;6. XML 转义对 slug 含 `<` / `&` 不爆;7. `$USER_ROOT/.audit-log.jsonl` 缺失或全空时返回空 `<channel>`(RSS 2.0 合法);8. `$USER_ROOT/.cache/feed.xml` 命中 cache 时不读 audit log(性能开销验证);9. 写入 audit log 后 ≤ 1s feed 反映新条目(chokidar 监听 + 缓存失效);10. header 全局可见 RSS icon,链接 `/feed.xml`,`target="_blank"` + `aria-label`;11. `<head>` 含 `<link rel="alternate" type="application/rss+xml">`;12. `escapeXml` / `generateFeedXml` / `auditRecordToItem` 三个纯函数单测 100% 覆盖(0 / 1 / N 条 / 缺 slug / actions 空 / XML 注入);13. `pnpm typecheck && pnpm test && pnpm lint` 通过;14. e2e / Playwright 验证 NetNewsWire-style reader 可解析(`application/rss+xml` Content-Type 验证 + 用 feed reader 库解析不报错)
  - **优化升级**:
    - [ ] 加 `rss.limit`(默认 100)与 `rss.maxAge`(默认 30d)配置,过滤太旧事件
    - [ ] 加 Atom 1.0 双格式输出 `/feed.atom`
    - [ ] 加 JSON Feed 输出 `/feed.json`
    - [ ] ETag / Last-Modified HTTP 头支持条件 GET
  - **关联 UC**: UC-21-01

### IF-27: 浏览器 favicon 动态生成(2026-08-15 flesh)

> 支撑 UC-22-01。用 Next.js 15 原生 `app/icon.tsx` + `app/apple-icon.tsx` 动态生成 32x32 favicon + 180x180 apple-touch-icon,品牌色背景 + 居中 "g" 字,延续 header `Library` 图标的视觉语言;沿用 UC-07-05 theme-preset 调色板保持品牌一致;0 静态资源文件提交。

- [ ] **IF-27-01** [P1]
  - **特性描述**: `app/icon.tsx` + `app/apple-icon.tsx` 两个文件,各自 export default async `ImageResponse`(`next/og` 模块,Next.js 自带),尺寸 32x32 + 180x180,Content-Type 自动 `image/png`(Next.js 处理);背景填充 `--accent` brand 色(`lib/theme-presets.ts` 的 `PRESET_PALETTES[preset].accent` 取 hex 值,缺省 `#3b82f6` blue-500);居中文字 "g" 用系统字体 weight 700 + 大字号(32x32 用 24px / 180x180 用 130px),白色 `#ffffff`,baseline 略偏下让 "g" 视觉居中;`runtime = 'edge'` 因为 ImageResponse 在 edge runtime 更高效且无 filesystem 依赖;**不**存静态 .ico / .png 文件(全动态生成 + Next.js 自动缓存);Next.js 自动给 `<head>` 注入 `<link rel="icon" type="image/png" sizes="32x32" href="/icon?...">` + `<link rel="apple-touch-icon" sizes="180x180" href="/apple-icon?...">`,无需 layout 改写
  - **方案参考**(必选):
    - [add.md §DA-36 favicon 动态生成(2026-08-15 flesh)](./add.md) — 主 ADR(动态 icon.tsx 决策 + 0 静态资源)
    - [add.md §6.10 favicon 场景](./add.md) — 实现路径 + brand 色
    - [prd.md §2 G-18 浏览器品牌 favicon](./prd.md) — 可验收目标
    - [prd.md §4 UC-T favicon 场景](./prd.md) — 用户动机
    - [IF-18-01 theme-preset palette 解析](./tasks.md) — brand 色从 theme-preset 取
  - **实现建议**(可选): `app/icon.tsx` 文件:`import { ImageResponse } from 'next/og'; export const runtime = 'edge'; export const size = { width: 32, height: 32 }; export const contentType = 'image/png'; export default async function Icon() { return new ImageResponse( (<div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#3b82f6', color: '#ffffff', fontSize: 24, fontWeight: 700, fontFamily: 'system-ui, sans-serif', borderRadius: 6 }}>g</div>), { ...size }); }`;`app/apple-icon.tsx` 同款但 `size = { width: 180, height: 180 }` + `fontSize: 130` + 圆角更大(apple touch icon 风格 22px)+ 居中略偏(apple icon 留白规范);Next.js 自动识别文件名 `icon.tsx` / `apple-icon.tsx` 作为 metadata icon,无需在 layout 里手动 `<link>`;**brand 色硬编码** `#3b82f6`(default preset accent),后续如需 theme-preset 联动可读 `cookies()` 取 preset;**0 新依赖**(`next/og` 是 Next.js 自带)
  - **DOD**(必选): 1. `app/icon.tsx` 与 `app/apple-icon.tsx` 两文件存在且 export default;2. `pnpm typecheck` 通过;3. `curl -I http://localhost:3636/icon` 返回 200 + `Content-Type: image/png`;4. `curl -I http://localhost:3636/apple-icon` 返回 200 + `Content-Type: image/png`;5. 浏览器 view-source 含 `<link rel="icon" type="image/png" sizes="32x32" href="/icon?xxx">` 与 `<link rel="apple-touch-icon" sizes="180x180" href="/apple-icon?xxx">`(Next.js 自动注入);6. 浏览器 tab 显示品牌色蓝底 + 白色 "g" 字 favicon;7. 移动端 "添加到主屏幕" 使用 apple-touch-icon(180x180);8. 0 静态文件提交到 `public/` 或 `app/favicon.ico`;9. `pnpm test` 通过;10. e2e Playwright 验证 tab favicon 渲染
  - **优化升级**:
    - [ ] 加 dark mode 变体(夜间深色背景 + 浅色 "g")—— `media="(prefers-color-scheme: dark)"` 二级 `<link>`
    - [ ] 加 `app/icon.svg` 矢量源(现代浏览器优选 SVG,清晰度更高)
    - [ ] 加 maskable icon(Android adaptive icon,纯背景无字)
    - [ ] theme-preset 联动(从 cookie 取 preset,不同主题不同 accent 色)
  - **关联 UC**: UC-22-01

### IF-28: 浏览器静态化部署子系统(2026-08-15 flesh)

> 支撑 UC-23-01..08 全部 v2 User Case。把 v0.x 单进程 Next.js 模型("Server Action 写边界 + 本地 fs 存储 + chokidar/SSE 跨 tab")重构为"浏览器 Contents API 直连 + localStorage 状态 + BroadcastChannel 跨 tab + GitHub App OAuth + 1 个 serverless OAuth 代理函数"。

- [ ] **IF-28-01** [P0]
  - **特性描述**: 浏览器端 GitHub App OAuth 流程 + PKCE(`code_verifier` + `code_challenge`)+ token 写入 localStorage + 自动 refresh 机制;**不含 `client_secret`**(由 IF-28-08 代理函数持有)
  - **方案参考**: [add.md §7 DA-38 GitHub App OAuth over PAT](./add.md);[prd.md §4 UC-V 首次访问与 OAuth onboarding 场景](./prd.md);[tasks.md UC-23-01](./tasks.md)
  - **实现建议**: `lib/oauth/pkce.ts`(生成 random verifier + SHA256 challenge);`lib/oauth/flow.ts`(redirect URL 构造 + state 校验);`lib/oauth/token-store.ts`(localStorage 读写 + 过期判断);`lib/oauth/refresh.ts`(token 过期前 5 分钟自动 refresh)
  - **DOD**: 1. code_verifier 用 `crypto.getRandomValues` 生成 ≥ 43 字符;2. code_challenge = base64url(SHA256(verifier));3. state 参数本地存储后回调校验(防 CSRF);4. token 存 `localStorage['gh-curio.token']` 形如 `{ value, expiresAt, refreshToken? }`;5. 每次 API 调用前检查 `expiresAt < now + 60s`,是则 refresh;6. localStorage 不可用(隐私模式)给清晰降级 UI
  - **关联 UC**: UC-23-01

- [ ] **IF-28-02** [P0]
  - **特性描述**: 浏览器 git store 层 — `@octokit/rest` browser bundle 封装 Contents API;支持 read(`GET`)/ create-or-update(`PUT`)/ delete(`DELETE`);**SHA-compare + 409-retry 实现乐观并发**,取代 `lib/repo-store.ts` 的 fs 操作;v2 字段归属契约物理落地(见 prd.md §5.3)
  - **方案参考**: [add.md §7 DA-39 浏览器 Octokit](./add.md);[add.md §7 DA-40 乐观并发](./add.md);[prd.md §5.3 v2 写入路径](./prd.md);[tasks.md UC-23-02 / UC-23-04](./tasks.md)
  - **实现建议**: `lib/git-store/contents.ts`(`getContent` / `putContent` / `deleteContent`);`lib/git-store/sha-compare.ts`(读最新 blob SHA → 与本地期望 SHA 比,不一致抛 `ConflictError`);`lib/git-store/retry.ts`(最多 3 次指数退避 100ms/300ms/900ms,DA-40);`lib/git-store/commits.ts`(commit message 构造器,统一 `[gh-curio] <action> <slug>` 前缀)
  - **DOD**: 1. `getContent(path)` 返回 `{ content, sha, lastCommit }` 或 `null`(404);2. `putContent(path, body, expectedSha?)` 用 `expectedSha` 触发 409 时自动 retry;3. `deleteContent(path, sha)` 必须传 sha,缺 sha 抛错;4. commit message 支持自定义 prefix(默认 `[gh-curio]`);5. token 过期(401)自动触发 refresh → retry 一次;6. rate limit 触发(403 + `X-RateLimit-Remaining: 0`)给清晰 UI 提示 + 等到 `X-RateLimit-Reset` 后自动重试
  - **关联 UC**: UC-23-02, UC-23-04

- [ ] **IF-28-03** [P0]
  - **特性描述**: 浏览器 tag store 层 — `lib/tag-store.ts` 完整重写,从 fs 切换到 IF-28-02 的 Contents API 包装;Zod schema 校验用同一份(`lib/notes-schema.ts`),保持 IF-01 字段归属契约(DA-6 + §9 骨架 1);Tag tree / displayName / parent-prefix 等纯函数复用 `lib/tag-tree.ts`
  - **方案参考**: [add.md §7 DA-2 v2 视角升级](./add.md);[add.md §7 DA-6 + DA-7 字段归属 + LLM schema 双层防御](./add.md);[tasks.md UC-23-02 / UC-23-04](./tasks.md)
  - **实现建议**: `lib/git-store/tag-store.ts`(`listTagNotes` / `getTagNote` / `upsertTagNote` / `deleteTagNote`);复用 IF-28-02 的乐观并发;Zod schema 与原 `lib/tag-store.ts` 等价
  - **DOD**: 1. `listTagNotes()` 等价 `listTagNotes()` 老接口(返回 `TagNote[]`);2. 写路径 `upsertTagNote` 走 SHA-compare;3. 字段归属契约(DA-6 + §9 骨架 1)继续生效,只是落地点从 fs 切到 git;4. 单元测试覆盖原 `lib/tag-store.ts` 全部用例,不改测试代码只改 fixture 路径(fs → git mock)
  - **关联 UC**: UC-23-02, UC-23-04

- [ ] **IF-28-04** [P0]
  - **特性描述**: 浏览器 LLM provider 抽象 — `lib/llm-browser/` 下三个 provider(Anthropic / OpenAI / Custom OpenAI-compatible)+ 统一 `BrowserLlmProvider` interface;**Anthropic 用 `anthropic-dangerous-direct-browser-access: true` header 直连**;OpenAI / Custom 因 CORS 默认走 `/api/llm-proxy`(IF-28-08,可选部署);复用 `lib/llm-text.ts`(truncateReadme 等纯函数)+ `lib/ai-schemas.ts`(Zod schema,DA-7)+ `lib/friendly-error.ts`(错误分类)
  - **方案参考**: [add.md §7 DA-42 Anthropic 浏览器 CORS](./add.md);[add.md §7 DA-43 LLM provider 矩阵](./add.md);[prd.md §4 UC-W 写流程](./prd.md);[prd.md §8 R-6 CORS 限制](./prd.md);[tasks.md UC-23-05](./tasks.md)
  - **实现建议**: `lib/llm-browser/anthropic.ts`(POST `/v1/messages` 带 `anthropic-dangerous-direct-browser-access` + `x-api-key` + `anthropic-version`);`lib/llm-browser/openai.ts`(POST `/v1/chat/completions` Bearer);`lib/llm-browser/custom.ts`(同 OpenAI,baseUrl 用户填);`lib/llm-browser/provider.ts`(interface + factory);`lib/llm-browser/schema-validate.ts`(沿用 DA-7 Zod 二次校验)
  - **DOD**: 1. 三 provider 共用同一 `interface LlmProvider { suggestTags(input): Promise<TagSuggestion> }`;2. Anthropic 调用自动加 `anthropic-dangerous-direct-browser-access: true` header;3. OpenAI / Custom 在浏览器 CORS 失败时自动改走 `/api/llm-proxy`(POST body 透传 + Authorization 头透传);4. API key 仅在 `Authorization` / `x-api-key` header,绝不进 URL;5. 失败错误映射友好(401 → 「key 无效」;429 → 「限速,30s 后重试」;5xx → 「provider 临时不可用」);6. unit test 用 `fetch` mock 覆盖三 provider 成功 + 失败路径
  - **关联 UC**: UC-23-05

- [ ] **IF-28-05** [P1]
  - **特性描述**: 跨 tab 同步 — 单一 `BroadcastChannel('gh-curio')` + `localStorage` `storage` 事件双通道;发送端在 IF-28-02 commit 成功后 `postMessage`;接收端触发 SWR `mutate` 或列表 store 更新;iframe 嵌套主 frame 收不到子 frame(已知限制,文档说明)
  - **方案参考**: [add.md §7 DA-41 BroadcastChannel 取代 SSE](./add.md);[prd.md §4 UC-X 跨 tab 同步](./prd.md);[tasks.md UC-23-06](./tasks.md)
  - **实现建议**: `lib/cross-tab/broadcast.ts`(统一 message schema `{ type, payload, ts }`);`lib/cross-tab/hooks.ts`(React hooks `useCrossTabSync(eventType, handler)`);type enum:`repo-upserted` / `repo-deleted` / `tag-upserted` / `config-changed`
  - **DOD**: 1. 单 BroadcastChannel 实例,关闭 tab 自动清理;2. payload ≤ 1KB(只传 slug + sha,正文由接收端重新 `getContent` 拉);3. 接收端去重(同 ts + slug 重复消息只处理一次);4. `BroadcastChannel` 不可用(老 Safari)降级到 `storage` 事件;5. iframe 嵌套场景主 frame 收不到子 frame 消息(已知限制,文档说明)
  - **关联 UC**: UC-23-06

- [ ] **IF-28-06** [P2]
  - **特性描述**: 浏览器刷新调度器 — 替代 `lib/refresh-scheduler.ts` 进程内 daemon,纯客户端 `setInterval` 每 N 分钟扫一次 commit 时间戳;阈值同原 DA-22(`fetchedAt > 7d`);Settings 提供 `browser` / `github-action` 二选一(DA-44)
  - **方案参考**: [add.md §7 DA-22 v2 升级 deprecated](./add.md);[add.md §7 DA-44 调度器位置二选一](./add.md);[prd.md §2 目标 G-16 数据新鲜度自动维护](./prd.md);[tasks.md IF-25-01](./tasks.md)
  - **实现建议**: `lib/refresh-scheduler-browser/scheduler.ts`(`setInterval` 默认 60 分钟一次);`lib/refresh-scheduler-browser/stale-scan.ts`(Contents API `list /repos/.../contents/repos` → 对每个子目录读 `info.json.fetchedAt` → 过滤 stale);写 `.gh-curio/refresh-log.jsonl` 同原格式(IF-25-02 同款 append 风格);可被 Service Worker 唤醒(优化项,见 F-10 Backlog)
  - **DOD**: 1. 默认 ON,Settings 提供「关闭」toggle;2. 间隔默认 60 分钟(可配置 15/30/60/180);3. 单 run 限 5 个 repo(同 DA-22);4. token 过期时跳过 + 提示「请重新授权」;5. tab 关闭后调度器停止(浏览器特性,无后台触发);6. **替代方案**:Settings 提供「用 GitHub Action cron」开关,把调度逻辑放到 `.github/workflows/refresh.yml` 周期 push repo,浏览器读最新 `.gh-curio/refresh-log.jsonl`(DA-44 二选一)
  - **关联 UC**: (无直接 UC,基础设施级)

- [ ] **IF-28-07** [P2]
  - **特性描述**: 浏览器端 RSS feed.xml 生成 — 复用 IF-26-01 的 `lib/rss.ts` 三个纯函数,新增两路输出:① commit 到 git repo 的 `.gh-curio/feed.xml`(走 IF-28-02),② Blob 下载(浏览器原生);`rss.enabled` 默认 `off`(防意外公开,Settings 显式 toggle)
  - **方案参考**: [add.md §7 DA-35 RSS feed 来源与公开边界 v2 升级](./add.md);[add.md §7 IF-26-01 升级指针](./add.md);[prd.md §2 目标 G-17 RSS 订阅输出](./prd.md);[tasks.md IF-26-01 / UC-23-08](./tasks.md)
  - **实现建议**: `lib/rss-browser/commit.ts`(`commitFeedXml(repo, items)` 走 IF-28-02);`lib/rss-browser/download.ts`(`downloadFeedXml(items) → Blob`);`lib/rss-browser/schedule.ts`(默认每 10 分钟触发一次,基于 audit log 变化)
  - **DOD**: 1. 复用 IF-26-01 全部纯函数,0 新增字段;2. commit 路径写 `.gh-curio/feed.xml`,可被 GitHub Pages 静态 serve;3. blob 路径文件名 `gh-curio-feed-YYYY-MM-DD.xml`;4. Settings toggle 控制模式(`repo` / `download` / `off`);5. 原 `/feed.xml` route handler 删除(IF-26-01 升级)
  - **关联 UC**: UC-23-08

- [ ] **IF-28-08** [P0]
  - **特性描述**: **Serverless OAuth 代理函数 + 可选 LLM proxy** — **唯一**非静态组件;接受 `code` → 用 `GITHUB_CLIENT_SECRET` 换 access token → 返回 JSON;同时提供 `/api/llm-proxy` 给 OpenAI / Custom LLM 因 CORS 兜底(Anthropic 不需要,DA-42);Cloudflare Worker / Vercel Function 二选一
  - **方案参考**: [add.md §7 DA-37 部署模型](./add.md);[add.md §7 DA-38 GitHub App OAuth over PAT](./add.md);[prd.md §8 R-6 OpenAI/Custom CORS / R-8 OAuth code exchange 可用性](./prd.md);[tasks.md UC-23-01 / UC-23-05](./tasks.md)
  - **实现建议**: `functions/oauth/exchange.ts`(POST handler,body `{ code, code_verifier, redirect_uri }` → fetch `https://github.com/login/oauth/access_token` → return `{ access_token, expires_in, refresh_token?, scope }`);`functions/llm-proxy.ts`(POST handler,body `{ provider, payload }` → 转 OpenAI 兼容 endpoint,Authorization 头透传 — 仅 OpenAI / Custom 启用);`wrangler.toml`(Cloudflare 部署)或 `vercel.json`(Vercel 部署);环境变量 `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` / `ALLOWED_ORIGIN`(CORS 白名单)
  - **DOD**: 1. POST `/api/oauth/exchange` 接受 `{ code, code_verifier }`,返回 `{ access_token, expires_in }` 或 4xx 错误;2. client_secret 仅在 server 端,永不进 bundle;3. CORS `Access-Control-Allow-Origin` 限定 gh-curio 部署域名;4. rate limit(Cloudflare 免费 100k/天足够);5. POST `/api/llm-proxy` 同模式,仅 OpenAI / Custom 启用;6. 部署文档:Cloudflare Worker 5 分钟 deploy 命令
  - **关联 UC**: UC-23-01, UC-23-05

- [ ] **IF-28-09** [P1]
  - **特性描述**: GitHub App 权限模型 — `contents:write` 必需,`metadata:read` 用于 `GET /repos/{owner}/{repo}`,`read:user` 用于获取当前 GitHub 用户身份判定「installation owner」(admin 模式);client-side gating 替代 v0.x middleware.ts HMAC cookie 鉴权
  - **方案参考**: [add.md §7 DA-37 部署模型(权限段)](./add.md);[add.md §7 DA-38 GitHub App OAuth over PAT](./add.md);[prd.md §3 N-4 v2 视角升级(不做 auth 服务)](./prd.md);[tasks.md UC-23-01 / UC-23-02](./tasks.md)
  - **实现建议**: `lib/oauth/permissions.ts`(scope 字符串常量 + 应用启动时校验 localStorage token scope 完整);`lib/oauth/admin.ts`(`isInstallationOwner()` 调 `GET /user/installations/<installation_id>/repositories` 判定 — 也支持 localStorage 显式 `gh-curio.admin=true` flag 简化)
  - **DOD**: 1. 应用启动读 `localStorage['gh-curio.token.scope']`,缺 `repo` scope 提示「请重新授权并勾选 repo」;2. admin 模式判定 = GitHub App installation owner 或 `localStorage['gh-curio.admin'] === 'true'` 显式 flag(二选一,简化 UX);3. 权限模型文档(`docs/github-app-permissions.md` 新增,优化项)— 列出每个 scope 的用途
  - **关联 UC**: UC-23-01, UC-23-02

## Backlog

> Backlog 的来源：
>
> 1. 可以手写，即： idea
> 2. idea-flesh 中提取出暂时不想做设计的部分，列于此处。
>
> Backlog 后续的命运：`idea-flesh <one backlog>` 继续塑形到需求、方案、任务

- ~~跨设备同步~~ — 2026-08-15 flesh:已被 UC-23-06 (跨 tab) + git repo Contents API 自动 commit 天然解决,UC-03-03 (手动 push/pull) 升级为自动
- ~~UC-04-06 taxonomy 变体切换~~ — 2026-07-18 决议:完全重叠于 UC-04-07(user 合并覆盖),合并到 UC-04-07 优化升级,不再独立实现
- 向量检索 — pgvector / Qdrant / MiniSearch 候选对比 → flesh 时拆 IF
- 多用户协作 — 需先重构文件锁为 OT/CRDT → flesh 时拆 UC + 配套 IF(v2 不做,留待未来)
- 插件 / 扩展 API — 需先定契约 → flesh 时拆 IF
- 从 Notion / Obsidian 导入现有笔记(原挂"UC-06-04",已被 2026-07-28 flesh 占用为知识库恢复;该 idea 暂搁置,后续 flesh 时另开新 ID,如 UC-06-05)
- ~~OAuth 登录 GitHub 同步 star 列表~~ — 2026-08-15 flesh:已被 UC-23-01 + IF-28-01 + DA-38 覆盖;OAuth 已作为核心 onboarding,不再是「star 列表拉取」单点功能
- LLM 流式输出(实时显示建议生成过程) → flesh 时拆 UC
- 数据 schema 加 `updatedAt` + 软删除字段(IF-01-07)
- 跨文件事务(IF-01-08)
- SQLite 索引层(IF-04-08)
- Web Worker 跑搜索 / 排序(IF-04-09)
- 向量检索(IF-XX-01 占位,待 flesh 时开 ID)
- GitHub GraphQL API(IF-02-07)
- GitHub webhook 监听(IF-02-08)
- 接入 Sentry 做错误聚合(服务端 runtime + 浏览器 Error Boundary),所有未捕获错误自动上报到 Sentry dashboard,不再依赖人工翻日志。

## v2 flesh 闭环后新增 Backlog(2026-08-15)

> 由 UC-23 / IF-28 / DA-37..44 flesh 产生,等待后续 flesh 入口继续塑形。

- **F-8** GitHub Action cron 模板 — 提供现成 `.github/workflows/refresh.yml` 模板给用户复制,内容:每 6 小时触发一次,跑 `gh api` 调 Contents API 重抓 stale repo commit 到用户 git repo;SPA 读最新 `.gh-curio/refresh-log.jsonl` 展示历史(IF-28-06 + DA-44 `github-action` 模式 配套)
- **F-9** PAT fallback for OAuth — Settings 提供「用 PAT 替代 GitHub App」toggle,在企业禁用第三方 GitHub App 时使用;复用 IF-28-02 (Contents API),token 存 `localStorage['gh-curio.pat']`(UC-23-01 优化项,R-8 缓解)
- **F-10** Service Worker 后台调度器 — 用 SW 在 tab 关闭后仍能周期 refresh,补 IF-28-06 在浏览器模式下的「tab 关闭即停」短板
- **F-11** Atom / JSON Feed 双格式 — `feed.atom` / `feed.json` 同源输出(UC-23-08 + IF-28-07 优化项)
- **F-12** OAuth 代理多 region deploy — Worker deploy 到 Cloudflare 多 region 抗 zone outage(R-8 缓解 + 提升可用性)
- **F-13** Settings 数据迁移向导(v0.x → v2)— v0.x 用户的本地 `$USER_ROOT` → git repo 一次性迁移工具(v0.x 数据序列化为 git commits);v2 上线时 v0.x 用户迁移需求触发的入口
- **F-14** `localStorage` → `IndexedDB` 升级 — 当前 token / llm key / config 在 localStorage;数据量大时迁移 IndexedDB(配额更大,且可存 binary 数据)
