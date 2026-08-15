# PRD — 产品需求文档

## idea

**收录、标记tag、比较 github 上的 repo，并能为 repo 和 tag 分别添加自己的学习笔记。**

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

## §1 愿景

> **为重度刷 GitHub 的开发者提供一个个人化、带结构、可检索的 repo 知识库——自动抓取 + LLM 打标 + Markdown 笔记 + 多维标签筛选,数据完全本地可控(一份 Git 仓库即可备份)。**
>
> **v2 部署形态(2026-08-15 flesh)**: 在 v0.x 中,这份 Git 仓库 = 本地 `~/.gh-curio/` + 手动 `git push`;在 v2 中(UC-23 系列),gh-curio 部署为 GitHub Pages 静态 SPA,数据直接进入用户自己的 GitHub 仓库,LLM API key 与 OAuth token 进入 localStorage,无需任何 Node 运行时。OAuth 走 GitHub App + 1 个 serverless 代理函数(IF-28-08),其它全部静态托管。

**30 秒复述检验**:未读过代码者能复述"GitHub 收藏 / Markdown 文件 / git 备份 / LLM 打标 / 多维检索" 5 个关键词 → ✅ 通过。

**为什么是"个人化 + 本地"**:

- github.com/stars 只有"按时间倒序"一维视图(外部知识库如 Notion/Obsidian 缺 GitHub 元数据;AI 代码搜索如 Phind/Cursor 解决"找代码"不是"管收藏")
- 个人数据放云端 SaaS = 隐私 + 迁移成本 + 离线不可用——本地 + Git 备份一站式解决

---

## §2 目标(SMART)

> 核心验收标准,优先级 `[P0/P1]`。每条都可量化 / 可观察,不是 feature 列表。

| #   | 优先级 | 目标(可验收)                                                                                                                                       |
| --- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| G-1 | **P0** | **零摩擦入库** — 粘贴 URL 后 30 秒内 repo 自动入库(GitHub 元数据 + AI 建议 tag),无需手填 10 个字段                                                 |
| G-2 | **P0** | **数据不丢** — 单用户单设备日常使用零数据丢失:软删除(30 天回收站)+ Git 备份 + 字段归属契约(防 refreshMeta 覆盖用户编辑)                            |
| G-3 | **P1** | **多维筛选** — 按 shape / modality / task / domain 四维交叉过滤 + 维度依赖规则(如 shape=lib 隐 modality);每个维度可选 OR / AND(默认 OR),维度间固定 AND,10 秒定位目标 repo |
| G-4 | **P1** | **键盘可达 + 离线可用** — 常见页面操作(添加 / 删除 / 主题 / 搜索 / 列表导航 / 编辑)有键盘快捷键 + 整个 app 离线跑(`pnpm dev` 起,不依赖云)          |
| G-5 | **P1** | **AI 建议在编辑器内** — LLM 自动打标的 tag 在 tag-editor 内以"虚线 border + Sparkles"标记,hover 显示 rationale,点即应用;不切页面、不占独立 section |
| G-6 | **P0** | **批量添加不被 AI 阻塞** — 在 `/repos/new` 一次性粘贴多 URL(`,\` `;` `\` 空格 换行 多分隔符),submit 后 ≤ 2s 返回,LLM 推荐在后台跑完通过 SSE 推到详情页(详见 UC-12) |
| G-7 | **P1** | **个人 taxonomy 持久化与可迁移** — 用户在 `$USER_ROOT/taxonomy.yml` 添加自己独有的 tag(如 shape=workflow/plugin/research)或禁用某些默认 dependency 规则,gh-curio 升级 / 多设备 clone 后自动加载;提交到自己的 git 仓库即可随身携带 |
| G-8 | **P2** | **AI top-1 自动入库(admin 模式)** — admin 模式下,`addRepo` 后 LLM 返回的每个 dim 最高置信度 tag 自动写入 `tags`,跳过"应用 tag"点击;90% 选对,少数在详情页调整;老 repo 不被覆盖 |
| G-9 | **P2** | **整页单滚动 + 派系 A layout** — 首页 list / 详情页 / 侧边栏统一按派系 A:整页 1 个浏览器原生滚动条,无内嵌 max-h + overflow-y-auto 双滚繁琐;侧边栏 sticky 不动,主区自然滚;1000+ repo 仓库 0 性能问题;不引虚拟滚动(优化升级项预留) |
| G-10 | **P1** | **视图双源 + 筛标签区下拉** — 视图频繁切换(预期 5-10 次/天),在筛标签区直接挂「筛选标签」下拉(取代顶部展开式面板 + 编辑按钮 + 导出三行);admin 视图与 user 视图**双源**(admin server-stored 共享 + user localStorage 私有),**颜色区分**(admin 紫色 brand 高亮 / user default neutral 边框)避免误用(详见 UC-05-04) |
| G-11 | **P1** | **管理态清晰 + 分区可达** — 未登录 / 已登录的盾牌状态一眼可辨;登录后「审计日志 / Settings」与仓库 / 标签 / 看板同级且 1 次点击可达;tag 专属维护入口留在标签页;点击激活盾牌 1 次即可退出并隐藏全部管理入口 |
| G-12 | **P1** | **列表快照可导出** — 用户在当前筛选 / 排序结果上实时选择列,以 md / csv / txt 导出或复制快照;txt 数字列右对齐、文本列左对齐,所有格式末行含导出时间 |
| G-13 | **P1** | **知识库全量备份 / 恢复** — admin 手动下载 .tar.gz(含 `notes.md` body / `readme.md` 全文 / `taxonomy.yml` / `config.json` / `.trash/` 全套用户自有数据,而非只剩 metadata 骨架);换机后上传同一 tar.gz + 二次确认可 1:1 接管整库,无需手工 cp -r(详见 UC-06-03 / UC-06-04) |
| G-14 | **P2** | **筛选 URL 完全可读** — `?tag=...` 等 URL 参数不被浏览器二次编码成 `%xx` 不可读字符;采用 `:` 作为 dim / slug / 路径统一分隔符(RFC 3986 sub-delim,浏览器不编码)+ include 缺省无前缀 / exclude 用 `~` 前缀(RFC 3986 unreserved,浏览器不编码),典型 URL 形如 `?tag=domain:d-ai/02-skill&tag=~task:11-llm` 而非 `?tag=%2Bdomain%3Ad-ai%2F02-skill&tag=%7E...`,分享 / 书签 / 命令行复制一目了然;read 兼容旧 `+` / `-` / `=` prefix 模式(2026-08-05 flesh v2 polish),write 仅新格式(详见 UC-02-01 优化升级 + IF-23-01 优化升级) |
| G-15 | **P1** | **5 维 taxonomy:加 industry** — 从 4 维扩到 5 维,新增 `industry` 维度表达"repo 服务 / 隶属的业务行业"(fintech / healthtech / edtech 等),与 `domain`(软件应用领域)语义独立不重叠;初始 taxonomy 空 list + description 占位,沿用 UC-04-07 用户 taxonomy 覆盖机制扩充;现有 repo 全部 `industry=[]` 不回填,用户手动后填或 LLM 批量补(详见 UC-14-06) |
| G-16 | **P1** | **数据新鲜度自动维护(内置 daemon)** — 应用启动后,内置 daemon 按 `CURIO_REFRESH_THRESHOLD_DAYS` 阈值(默认 7d)扫描 `$USER_ROOT/repos/`,把 `fetchedAt > 阈值` 的 repo 列入目标池,按 per-run limit 5 条渐进刷新(info.json + readme.md 完整重写),剩余跨 run 留待下次;每次 run 结果写入 `$USER_ROOT/refresh-log.jsonl`(rotate 90d)+ stderr 结构化日志同步输出,admin "数据刷新" 区块可分页查 + slug filter + 手动 trigger;默认 ON,`CURIO_AUTO_REFRESH=off` opt-out(详见 UC-01-04 升级 + DA-22 重写 + IF-25-01/02/03) |
| G-17 | **P3** | **活动流 RSS 可订阅输出** — 通过 `GET /feed.xml` 公开 RSS 2.0 feed,字段最小(title + pubDate + link + guid),actions 通过 `data/config.json` 的 `rss.actions` 配置(默认 `['addRepo']`,可叠加 `updateRepoTags` / `deleteRepo` / `addTag` 等),`$USER_ROOT/config.json` 可覆盖;header 全局右上角恒定 RSS icon link;不暴露 notes / readme / description 等用户私有字段;`rss.enabled: false` 时 feed 404 + icon 隐藏;磁盘缓存 + fs-watcher 失效(详见 UC-21-01 + DA-35 + IF-26-01) |
| G-18 | **P1** | **浏览器品牌 favicon** — `app/icon.tsx`(32x32 favicon)+ `app/apple-icon.tsx`(180x180 apple-touch-icon)动态生成,品牌色背景(`--accent` = `#3b82f6` default preset)+ 居中白色 "g" 字;浏览器 tab / 收藏夹 / 移动端 "添加到主屏幕" 可见品牌标识,而非 Next.js 默认空 favicon;0 静态资源文件提交,沿用 `next/og` ImageResponse;brand 色与 theme-preset palette 一致(详见 UC-22-01 + DA-36 + IF-27-01) |
| G-19 | **P0** | **可部署到 GitHub Pages** — gh-curio 主代码可 `next build` → `next export` → push 到 GitHub Pages 即可访问,无需 Docker / VPS / Node 运行时;OAuth 代理函数独立部署(Cloudflare Worker / Vercel Function),主应用 0 服务端依赖(详见 UC-23-01 / UC-23-02 + DA-37) |
| G-20 | **P0** | **GitHub App OAuth 5 分钟 onboarding** — 首次访问根路径 → 看到「Connect to GitHub」CTA → 点按钮跳 GitHub 授权 → 回调 5s 内拿到 token → 选目标 repo → 直接进入应用主界面;期间用户不需复制粘贴任何 token / 配置文件 / 环境变量(详见 UC-23-01 / UC-23-02 + DA-38 + IF-28-01 + IF-28-08) |
| G-21 | **P0** | **数据 100% 在用户自己的 git repo** — 任意浏览器 + 任意设备 + 任意时间访问,数据来源是同一 GitHub repo(Contents API 拉取);新增 / 编辑 / 删除 = git commit(DA-37);备份 = `git clone`;迁移 = 换浏览器 + OAuth 登录,数据自动就位(详见 UC-23-04 + DA-39 + DA-40 + IF-28-02 / IF-28-03) |

> **非目标(明确不做)**:多用户协作 / 云端 SaaS / 关系数据库 / Tauri 桌面打包 / LLM 自动定时重打标 / 真正的鉴权系统 / GitHub Issues 管理 / 跨进程 daemon 协调(单进程内 setTimeout,无 Redis / cluster)。详见 [§3 非目标](#3-非目标) + [§6 范围外](#6-范围外-v1-不做)。

---

## §3 非目标 ⚠️

> 明确"不做"的事 + **为什么不做的理由**(不是断言)。防止范围蔓延 + 让新人快速拒绝"加 X"诉求。

### N-1:不做社交分享 / 协作编辑 / 多用户权限

**WHY**:产品定位是**单用户本地知识库**;协作场景需要 CRDT/OT 同步 + RBAC + 审计日志,投入产出比远低于个人使用价值(详见架构文档的"单用户本地"决策)。**v2 注**:在 v2 中,"单用户"依然成立;但"数据所在地"从 `$USER_ROOT` 本地文件系统升级为用户 GitHub repo(详见 UC-23 / DA-37)。

### N-2:不做 GitHub 替代品(不镜像代码 / 不做 PR/issue 管理)

**WHY**:gh-curio 是"收藏 + 笔记"工具,不是"代码托管平台"。代码、PR、issue 都在 github.com;本地只存元数据 + 笔记,够用。

### N-3:不做云端 SaaS(v1 始终本地 + 自己的 Git)

**WHY**:用户数据 100% 本地控制 = 隐私 + 可移植 + 离线可用。云端 SaaS 引入账号系统 + 服务器成本 + 迁移门槛,违反"一份 git 仓库即可备份"愿景。**v2 注**:v1 的 `$USER_ROOT` = 本地 fs;v2 的 `$USER_ROOT` = `{owner, repo, branch}` 在 `localStorage`(`gh-curio.target` key)。数据 100% 仍在用户自己的 git 仓库内,gh-curio 自己不持有任何用户数据。

### N-4:不做真正的鉴权系统(auth / password / token)

**WHY**:`/admin` 入口的 `CURIO_ADMIN_TOKEN` 是**单密码 UI 切换**,不做身份验证——个人项目本地应用,无远程攻击面。引入完整 auth(next-auth / OAuth)增加复杂度但对单用户收益有限(详见架构文档的"单用户本地"决策)。**v2 注**:鉴权升级为 GitHub App OAuth(UC-23-01 / DA-38 / IF-28-01 + IF-28-08);仍不做"gh-curio 自己跑的多用户 auth 服务"(任一形式),因为单用户定位不变。

### N-5:不做数据库 / 不做服务端运行时(v2 only)

**WHY**:**v2 全部状态在 localStorage + 用户 git repo**;**唯一**非静态组件是 OAuth 代理函数(IF-28-08,Cloudflare Worker),用于持 `GITHUB_CLIENT_SECRET` 完成 OAuth code → token 兑换。不做服务端数据库(任何形式——SQLite / Postgres / KV);不做服务端运行时(Node.js 进程);不做服务端计算。例外:GitHub Contents API 视为「用户持有」的服务,不违反本约束(数据仍 100% 在用户 repo)。

---

## §4 用户场景

> 核心场景按 agile 三段式("作为 / 我希望 / 以便")描述,覆盖日常浏览 / 添加 / 整理 / 复习 / 管理等高强度使用路径。

### UC-A:日常浏览

- **作为** 每天打开 gh-curio 看收藏列表的开发者
- **我希望** 用 j/k 键上下选 + Enter 进入详情,无需鼠标
- **以便** 浏览 1000+ repo 时仍流畅,不被低效操作打断

**UC-A 扩展(派系 A 整页单滚动)** — 首页 list / 详情页 / 侧边栏 tag 筛选区域统一按派系 A layout:整页 1 个浏览器原生滚动条,无内嵌 `max-h-*` + `overflow-y-auto` 各自滚繁琐;侧边栏 dim 全部 sticky 不动,主列表区自然滚;缩窗到 mobile 时 aside 自动隐藏(G-9 + DA-23 + IF-01-07)。

**UC-A 扩展(维度内 OR / AND 组合筛选,UC-20-01)** — 日常浏览者与 admin 管理者可在侧边栏每个维度标题旁选择 OR / AND(默认 OR),维度之间固定 AND;运算符随 URL 和标签集合保存 / 恢复,使精确组合可分享、可复用。首期以「维度即组」控制复杂度,不提供同维度多组或任意括号表达式。

### UC-B:添加新 repo

- **作为** 刷 Twitter/HN 时发现有趣 GitHub 仓库的开发者
- **我希望** 复制 URL → 粘贴到 `/repos/new` 表单 → 30 秒内进入详情页(GitHub 元数据 + LLM 建议 tag 已填好)
- **以便** 在忘记前捕获这个发现,不用手填 10 个字段

**UC-B 扩展(批量添加 + AI 不阻塞 + 进度日志)** — 在 `/repos/new` 除了单个 URL,还支持一次性粘贴多个
GitHub URL(`a/b \ c/d` / `a/b, c/d` / `a/b; c/d` / 空格 / 换行等多种分隔符)一次添加多个;
LLM 打标在后台异步执行(不阻塞 submit 返回),通过 SSE / fs-watcher 通道把结果推到详情页。批量提交期间,表单底部固定展示当前 repo / 处理阶段、逐项成功失败与耗时的安全摘要日志,让用户能判断流程仍在推进并定位失败项;日志仅保留当前提交,不暴露 token、堆栈或原始服务端响应。
完整 UC/IF 见 [tasks.md](./tasks.md) UC-12 / IF-12。

### UC-C:复习老 repo + 重新打标

- **作为** 几周后回头看某个 repo 的开发者
- **我希望** 在详情页看 README + 之前的笔记 + AI 建议(如有),点 "Re-suggest" 让 LLM 根据最新 README 重打标
- **以便** 旧 tag 根据新内容刷新,不用重读 50 页 README

### UC-D:整理收藏 + 误删恢复

- **作为** 几个月累积了一批过时 repo 想清理的开发者
- **我希望** 在 `/admin` 批量改 tag / 批量删;误删能从 `/trash` 恢复(30 天保留)
- **以便** 收藏保持新鲜,误删不丢笔记

### UC-F:个人化 taxonomy 覆盖(UC-04-07)

- **作为** 收藏 100+ repo 后觉得默认 taxonomy 不够贴合自己技术栈的开发者
- **我希望** 在 `$USER_ROOT/taxonomy.yml` 加几个独有的 shape(如 `workflow` / `plugin` / `research`)、或禁用某条默认 dependency 规则(比如不让 shape=lib 自动隐 modality),改完重启 dev 立即生效
- **以便** 个人分类词典不与项目升级冲突,提交到自己的 git 仓库后多设备 / 重装自动加载,不用 PR 改源码

### UC-G:AI top-1 自动入库(UC-04-08)

- **作为** 在 admin 模式下批量加 repo 的单用户
- **我希望** LLM 打标返回后,每个 dim 的 top-1 置信度 tag 自动写入 `tags`,省去"应用 N 个 tag"点击
- **以便** submit 后直接跳详情页就能看到已选好 tag,少数在详情页 TagEditor 调整即可;90% AI 选对即可接受

**UC-G 扩展(admin 一键回填历史空 tag,2026-07-18 flesh)** — DA-19 仅覆盖「新 repo 首次入库」,早期未打标的老 repo 无法借此回填。在 admin 模式下列表页加一个「一键回填无 tag」按钮,点击后串行调用 re-suggest 路径为所有 **4 dim 全空** 的 repo 自动打 tag,每个 repo 走 IF-04-12 applyLlmTop1(人优先 / hidden 跳过)且进度可观察(进度条 / toast);非 admin 看不到按钮 + server 端二次守门;审计日志天然记录每次 re-suggest

### UC-H:视图管理(双源 + 筛标签区下拉,UC-05-04,2026-07-25 flesh)

- **作为** 频繁切换 tag / sort / view 组合的单用户(预期每天 5-10 次视图切换)
- **我希望** 在筛标签区直接挂一个「**筛选标签**」下拉——下拉内聚合「保存当前为新集合 / 已保存集合列表 / 编辑遮罩 / 导出当前集合」四件事,取代原顶部「集合平铺 + 编辑按钮 + 导出」三行;admin 集合与个人集合仍**颜色区分明显**(admin 紫色 brand 高亮 / user default neutral 边框)
- **以便** 顶部三行消失,首次进入与高频切换都直接看清筛选 + 集合;集合创建沿用「现在选了啥 → 存起来」,不用单独 `+` 号按钮

**UC-H 扩展(双源存储)** — `lib/view-store.ts` 与 `lib/local-views.ts` 双源机制不变(继承 2026-07-18 flesh):
- **admin 视图**:保留 server-stored(`lib/view-store.ts`),admin 账号共享;紫色高亮;server action 增删改
- **user 视图**:localStorage(`lib/local-views.ts`),单浏览器私有;default 边框;纯 client CRUD,不上服务器
- 两源合并去重(按 `SavedView.id` 唯一),共用同一 `<TagCollectionsDropdown>` 组件(由 `<ViewsPanel>` / `<TagsPanel>` 收敛而来);旧顶部 `TagsPanel` 平铺组件移除;CRUD 双源各自独立;UC-17-01 仓库集合同期从界面隐退(`?collection=<id>` 与 `lib/collection-store.ts` / `lib/local-collections.ts` 可保留在代码库存,默认不渲染入口)

### UC-E:多 repo 对比

- **作为** 在 2-4 个相似 repo 间做"选哪个深入"决策的开发者
- **我希望** 列表勾选后跳 `/compare?a=&b=&c=&d=` 并排对比页,一眼看清 stars / languages / topics / pushed date / 笔记摘要
- **以便** 不用来回切 4 个 tab 用脑补 diff,10 秒决定深入哪个

### UC-K:导出当前 repo list 快照(UC-19-01)

- **作为** 完成筛选和排序后的普通用户
- **我希望** 在 repo list 导出当前结果,实时选择要导出的列与 md / csv / txt 格式,并复制到剪切板或下载文件
- **以便** 保存一个保留当前显示顺序、带导出时间的 repo 快照,无需手工整理

**UC-K 导出规则** — 导出严格复用当前筛选 / 排序结果,不重新查询、不导出全量;txt 使用 column 风格固定宽度,数字列右对齐、非数字列左对齐;md 表格表达相同对齐语义;csv 保留所选列顺序与原始字段值;所有格式最后追加 `导出时间: xxxx`。

### UC-I:用户级配置覆盖 — 升级不打翻(UC-15-01,2026-07-20 flesh)

- **作为** 部署 gh-curio 后在 UI 改过 uiVisibility / defaultSort / columnsVisible 的用户
- **我希望** 我的改动写在 `~/.gh-curio/config.json`(USER_ROOT,gitignored),源码仓库 `data/config.json` 仅作 shipped default;`git pull` 升级 gh-curio 时不打翻我的改动
- **以便** 升级 App 与保留个性化设置两件事互不干扰,不需要「升级前手动备份 `data/config.json`」

**WHY 现有痛点** — 当前 `lib/admin-config.ts` 写路径打到 `configAbsolutePath()` = `$ROOT/data/config.json`(git 入库):用户改一次 admin 设置就污染工作树;升级时源码版本可能改默认值,`git pull` 把用户改动打翻。对比 IF-04-07(taxonomy 覆盖)已走 USER_ROOT 覆盖本路径,本段把同类机制平移到 AppConfig。

### UC-J:Tag Doctor — taxonomy 演进后对账 + 错放修正(UC-16-01,2026-07-21 flesh,2026-08-05 升级为 tag doctor 统一入口)

- **作为** 长期演进 taxonomy(增删/改名 tag)的单用户
- **我希望** 一键盘点出所有因 taxonomy 变更而失效或错放的 repo tag,并按"健康问题分类"统一处理(misbucketed 一键应用 / orphan 逐个决策 / 未来类别走同一扩展点)
- **以便** taxonomy 频繁重构后 repo 分类始终与当前 taxonomy 一致,不留无意义的 orphan chip、不因错放 bucket 断筛选、新增的完整性问题类别也复用同一入口,不需要再开独立 panel

**WHY 现有痛点** — repo tag 存为纯字符串数组、不校验 taxonomy,slug 一旦被移除/改名就**静默失效并残留**;同时 slug 仍在 taxonomy 中存在但被错放在非 canonical bucket 也无法被检测(例 `s-sdk/workflow` 出现在 `task` 桶而非 `shape` 桶),两类问题在历史上分散在两个独立 panel(`/admin/tags/reconcile` 原始 ReconcilePanel + 后加 FixBucketsPanel)且 CLI 端只覆盖 misbucketed 一类。当前无统一 scan/preview/apply 闭环。详见 add.md §DA-27 对账清理机制(2026-08-05 已扩 scope)。

### UC-L:批量标注 / 批量纠错 / 批量复核 — admin 逐个审核(UC-04-08 + UC-16-01,2026-07-27 flesh)

- **作为** 长期积累 repo 的单用户 admin
- **我希望** admin 一键进入后,**共用一个逐个审核队列**:批量标注为 4 dim 全空的 repo 生成新建议;批量纠错为含 orphan / 错误 tag 的 repo 给出删除 / 映射 / 重新标注 / 跳过动作;批量复核扫描 `reviewStatus` 待复核、`llmNeedsReview` 或标签异常的 repo,按 repo 去重并聚合展示命中原因,逐个确认通过、进入纠错或跳过
- **以便** 不再“一键跑完整批 + 静默写入”,也不用逐页寻找需要人工把关的 repo;既能显著减少无意义的 GitHub 抓取与 LLM 请求(降低封 IP / 配额压力),又能在每一次写入前由我亲自把关,既省费用也提高准确性

**UC-L 行为约束** — 三种来源共用同一个 repo 级审核队列外壳,同一 repo 同时命中多个原因时只出现一次;重新标注默认读取本地 `info.json` / `readme.md`,**不主动刷 GitHub**;只有当管理员显式点“刷新 GitHub 内容”才发起 GitHub 请求;队列不持久化,关闭审核窗口即结束本次 session,未处理项下次重新扫描。批量纠错继承 UC-16-01 / IF-19-02 既有删除 / 映射能力;批量复核“确认通过”将 `reviewStatus` 设为已复核并清除 `llmNeedsReview`,但存在标签异常时必须先进入纠错,不能靠确认通过掩盖异常。

**WHY 现有痛点** — 现有批量回填一旦开启即一次性跑完,既会扫到大批陈旧 / 已稳定的 repo 浪费 LLM 配额,也存在管理员意外写错 tag 的风险;orphan tag 对账动作齐全但同样缺交互层;`reviewStatus` / `llmNeedsReview` / 标签异常又分散成多个复核信号,管理员缺少统一入口。GitHub / LLM 请求频率、复核覆盖率与准确性都需要管理员的人工节流。

### UC-K:管理工作区分区导航

- **作为** 管理能力持续增加后的单用户项目所有者
- **我希望** 登录管理态后,盾牌用明显激活色反馈当前状态,并在全局导航直接看到与仓库 / 标签 / 看板同级的「审计日志 / Settings」入口;tag 体检等标签专属维护操作仍集中在标签页
- **以便** 不把所有管理功能挤在一个页面里,也不用猜自己是否已登录或到处寻找管理入口

**UC-K 扩展(盾牌即管理态开关)** — 未登录时盾牌保持默认色,点击进入登录;已登录时盾牌明显变色,点击即退出并回仓库页,同时隐藏管理态 tab;不再设置独立登出按钮。桌面端与移动端均沿用同一套导航语义。

### UC-M:知识库全量备份 / 恢复(UC-06-03 + UC-06-04,2026-07-28 flesh)

- **作为** 在 gh-curio 里累积了数百个 repo + 大量笔记全文 + 个人 taxonomy + 自定义 UI 配置 + 回收站条目的单用户 admin
- **我希望** 在 admin 面板一键下载一个 .tar.gz,里面是 `$USER_ROOT` 目录树的原生形态;换机器后(或升级前存档)再上传同一 tar.gz,经**显式二次确认**(键入"RESTORE")后 1:1 接管整库
- **以便** 单点故障(硬盘坏 / 误删 / 换机)不再让我丢数据,且**不是只把骨架搬走**(笔记全文 / readme / 个人 taxonomy / 回收站全部跟着走);解压回 `$USER_ROOT` 直接顶替,无需 import 脚本

**WHY 现有痛点** — 当前 `/api/export`(`UC-06-01` + `IF-02-04`)只导 `info.json` 元数据 + tag frontmatter,**不包含 `notes.md` body / `readme.md` 全文 / `taxonomy.yml` / `config.json` / `.trash/`**(DOD 明文写"不带 note body,太大")。DOD 456 行也明确这是已知妥协。结果:用户以为"我备份了",实际只备份了 30% 字段。备份/恢复链路断了。本 UC 走**原生目录 tarball** 路径,绕开 metadata-only 假设。详见 add.md §DA-32 全量备份边界(与 `/api/export` 关系)。

### UC-N:筛选 URL 可读性 polish(UC-02-01 升级,2026-07-28 flesh)

- **作为** 经常把筛选 URL 复制到剪贴板分享给同事 / 同步到手机 / 加书签的开发者
- **我希望** `?tag=+shape:s-ai:02-skill` 这种"一眼能读"的 URL,而非当前浏览器二次编码后的 `?tag=%2Bshape%2Fs-ai%2F02-skill`(其中 `%2B` 是被编码的 `+`,`%2F` 是被编码的 `/`)
- **以便** 分享 / 书签 / 复制 URL 的体验质变;书签栏一眼看出"哦这是我筛 multimodal 的";不必为"URL 长什么样"做认知切换

**WHY 现有痛点** — 当前 `lib/repo-filter.ts:serializeFilterState` 第 360 行硬编码 `+${dim}/${slug}` 作为 wire format,`/` 在 query string 里被 RFC 3986 当 sub-delim 二次编码为 `%2F`;`+` 在某些编码路径下也变 `%2B`。结果:筛选 URL 长得像密文,不可读、不好复制、不好记。`:` 在 query string 里是 RFC 3986 unreserved(不被编码),且 taxonomy slug 全用 `-` 不含 `:`,所以 `:` 是天然分隔符。详见 add.md §DA-33 URL 编码协议。

### UC-O:5 维 taxonomy — 新增 industry 维度(UC-14-06,2026-07-28 flesh)

- **作为** 收藏跨多个行业 repo 的单用户(金融工具 / 医疗 AI / 教育平台 / 电商后端 / 游戏引擎)
- **我希望** 4 维扩成 5 维,新增 `industry` 维度专门表达"repo 服务 / 隶属的业务行业"(fintech / healthtech / edtech / govtech / gamedev / ecommerce ...);`industry` 与 `domain` 边界清晰(`domain` 表达"软件应用领域"如 devtools / cloud / ML,`industry` 表达"为哪个行业服务");`industry` 初始 taxonomy 为空 list + description 占位,我按需手动加或 LLM 批量补
- **以便** 不再把"金融量化交易框架"这种 repo 塞到 `domain=finance` 的双层结构里(语义被强行混入"应用领域"语义);行业归属一目了然,可单独筛 `industry=fintech` 不混到 `domain`

**WHY 现有痛点** — 当前 4 维 taxonomy 没有"行业"概念。`domain` 维度虽然有个 `finance` tag,但语义混杂(同时承担"应用领域 / 软件形态 / 业务行业"三种含义),用户和 LLM 都无法稳定预测"该打 `domain=finance` 还是 `domain=fintech`"。一个量化交易框架既是 `domain=fintech`(软件应用场景)又是 `industry=finance`(服务行业),硬要把两层语义压到一个维度,导致 tag 选择困难 + LLM 误判。详见 add.md §DA-34 industry 维度锚定 + 与 domain 边界。

### UC-R:数据新鲜度自动维护(UC-01-04 升级,2026-08-05 flesh)

- **作为** 收藏 50+ repo 懒得逐个手动刷新的单用户
- **我希望** 应用启动后内置 daemon 自动按 7 天阈值扫描过期 repo,每批 5 条异步刷新(info.json + readme.md),抓取记录写 JSONL + admin UI 可见
- **以便** 「数据新鲜度」这事后台自动维护 + 「上次刷新时间 / 失败原因」可追溯,不再需要配外部 cron-job.org / 写 GitHub Actions 配置;手动触发也只 1 次点击

**WHY 现有痛点** — DA-22(2026-07-17 flesh)的方案是「外部 cron + Next.js API route + `CRON_SECRET`」,要求用户在 cron-job.org / GitHub Actions 配一次 URL,本地应用却依赖外网 cron service,与"单用户本地应用无运维"的愿景冲突;且抓取记录仅 stderr,不可结构化查询;UC-01-04 v0.7 🟡 待实施正好是闭环窗口。本 flesh 改写 DA-22:内置 daemon + 7d 默认 + JSONL + admin viewer,行为「后台自动」「日志可查」user 原文一次命中。

### UC-S:RSS 订阅输出(UC-21-01,2026-08-15 flesh)

- **作为** 自部署 gh-curio 在 VPS / NAS / 内网的单用户
- **我希望** 把 `/feed.xml` 粘到 NetNewsWire / Feedly / Inoreader 等 RSS reader,自动收到 addRepo(默认)与可配置其他动作的事件流;header 右上角恒定 RSS icon 让我一眼能找到 feed URL
- **以便** 跨设备 / 共享场景下「谁加了什么 repo / 改了哪些 tag」可被外部观察,不依赖登录 web UI 也不需要每次开浏览器;部署在内网/VPN 后(符合 N-3 单用户本地)无鉴权也安全

**WHY 现有痛点** — 当前知识库变更只在 web UI 可见,跨设备 / 共享场景下想知道「最近加了什么」只能打开浏览器登 UI;虽然 audit log 已有(IF-09-05)但只在 `/admin/audit` 内查看,无法被外部 RSS reader 订阅;UC-21-01 是低门槛暴露活动流的入口,默认只暴露 addRepo(用户核心动作),其他动作(opt-in)由配置决定,不主动泄漏 notes / readme。首期不做 per-repo 订阅 / Atom / JSON Feed(UC-21-01 优化升级项预留)。

### UC-T:浏览器 favicon(UC-22-01,2026-08-15 flesh)

- **作为** 任何在浏览器访问 gh-curio 的开发者(尤其是同时开多个 tab 的收藏控)
- **我希望** 在浏览器 tab / 收藏夹 / 移动端 "添加到主屏幕" 看到 gh-curio 的品牌 favicon(品牌色背景 + 居中 "g" 字)
- **以便** 多 tab 时一眼区分 gh-curio 与其他工具、从收藏夹快速找回、移动端 home screen 体验而非空白方块

**WHY 现有痛点** — 当前 `app/` 下无 `icon.tsx` / `apple-icon.tsx`,Next.js 启动时 `<head>` 不含 `<link rel="icon">`,浏览器 tab 显示默认空白文档图标或 Next.js logo,与 gh-curio 品牌识别脱节;收藏夹列表也是默认图标,无法快速找回。修复成本极低(2 个 RSC 文件 + `next/og` ImageResponse,0 新依赖),但 P1 因为浏览器 tab 标识是「离开后能找回来」的关键 affordance。

### UC-V:首次访问与 OAuth onboarding(UC-23-01 / UC-23-02,v2)

- **作为** 首次访问 gh-curio 部署页(任何 URL,GitHub Pages 静态托管)的开发者
- **我希望** 看到「Connect to GitHub」CTA,点一下跳转 GitHub App 授权,5 秒内浏览器内拿到 access token 自动写 localStorage,接着选一个目标 GitHub repo(URL 或 owner/name 粘贴),gh-curio 自动 init `taxonomy.yml` + `.gh-curio/` 目录 + 跳到主界面
- **以便** 5 分钟内浏览器直接登录使用,**不复制任何 PAT、不填 .env、不起 Node dev server**,首次访问用户与老用户 UX 一致

**WHY v2 才出现** — v0.x 单进程 Next.js 模型下,首次访问用户跑 `pnpm dev` + 填 `.env` 已有 token + `localhost:3636` 看到 UI;v2 部署到 GitHub Pages 后,用户访问 `https://<user>.github.io/gh-curio`(无 token / 无 cookie),必须在 UI 内完成 OAuth 才能用。GitHub App OAuth 是 v2 的"first-run 必走门"。

### UC-W:纯前端部署形态下的写流程(UC-23-04 / UC-23-05,v2)

- **作为** 日常使用 gh-curio 添加新 repo 的开发者
- **我希望** addRepo / editTag / refresh / delete 全部走浏览器 → GitHub Contents API 直连,LLM 打标从浏览器原生 `fetch` 直接打 Anthropic / OpenAI / 自定义 endpoint,UI 实时显示 commit hash,跨 tab 通过 BroadcastChannel ≤ 1s 自动 reflect
- **以便** 延迟最低(零 server hop)+ 数据天然多设备同步(同一 git repo 自动 commit)+ LLM 调用随浏览器跑不消耗 gh-curio 部署端任何算力 + key 完全留本机

**WHY v2 才出现** — v0.x 模型下,所有写入走 Server Action,LLM 走 server-side SDK(`@anthropic-ai/sdk` / `openai` Node SDK),结果写本地 fs;v2 模型下,所有写入是 GitHub Contents API call(SHA-compare + 409-retry,IF-28-02),LLM 是浏览器 fetch(IF-28-04)。这两条决策保证"v2 = 纯前端 SPA 可部署到 GitHub Pages"成立。

### UC-X:跨 tab / 跨设备同步(UC-23-06 / UC-23-08,v2)

- **作为** 同时打开多 tab 或多设备的单用户
- **我希望** 一个 tab addRepo / editTag 后,其他同源 tab ≤ 1s 自动 reflect 改动(无需手动 F5);不同设备访问看到的数据 = 同一 GitHub repo 的最新 commit(自动 commit 触发下次访问拉新);RSS feed 可在 Settings 选「commit 到 repo」或「浏览器下载」,订阅外部 RSS reader 也能跟踪知识库活动
- **以便** 「主工作 tab + 详情辅助 tab」并行场景下数据一致;跨设备天然同步无需手动 git push/pull;RSS 共享给同事 / 监控工具无需登录 web UI

**WHY v2 才出现** — v0.x 模型下,跨 tab 同步走 chokidar + SSE(IF-11 + DA-11),跨设备无解靠用户手动 git push/pull(UC-03-03);v2 模型下,跨 tab 走 BroadcastChannel(IF-28-05 + DA-41),跨设备天然 = 同一 git repo + Contents API 自动 commit。

> **更多场景**:详见 tasks.md(完整 UC catalog)。

---

## §5 数据模型速查

> PRD 视角的核心实体 + 字段归属契约。完整 schema 见 [add.md](./add.md) 数据契约章节 + [lib/frontmatter.ts](./../lib/frontmatter.ts)。

### 5.1 核心实体

| 实体       | 文件路径(v0.x 本地 fs)            | 文件路径(v2 用户 git repo) | 字段归属       | 写入者(v0.x → v2)                 |
| ---------- | --------------------------------- | --------------------------- | -------------- | ---------------------------------- |
| **Repo**   | `repos/<owner>__<name>/info.json` | `<owner>/<repo>:repos/<owner>__<name>/info.json` | GitHub-sourced | scraper / refresh → IF-28-02 Contents API |
| Repo       | `repos/<owner>__<name>/readme.md` | `<owner>/<repo>:repos/<owner>__<name>/readme.md` | GitHub-sourced | scraper → IF-28-02 Contents API    |
| Repo       | `repos/<owner>__<name>/notes.md`  | `<owner>/<repo>:repos/<owner>__<name>/notes.md`  | User + LLM     | 用户 / LLM → IF-28-02 / IF-28-04   |
| **Tag**    | `tags/<dim>/<slug-path>.md`       | `<owner>/<repo>:tags/<dim>/<slug-path>.md`       | User-owned     | 用户 → IF-28-03 Contents API       |
| **Config** | `$USER_ROOT/config.json`          | `<owner>/<repo>:config.json`                     | User-owned     | 用户 → IF-28-02 Contents API       |
| **Audit**  | `$USER_ROOT/.audit-log.jsonl`     | `<owner>/<repo>:.gh-curio/audit.jsonl`           | User-owned     | 用户 → IF-28-02 Contents API       |
| **Refresh-log** | `$USER_ROOT/refresh-log.jsonl` | `<owner>/<repo>:.gh-curio/refresh-log.jsonl`     | User-owned     | 用户 → IF-28-02 Contents API       |
| **RSS**    | `$USER_ROOT/.cache/feed.xml`      | `<owner>/<repo>:.gh-curio/feed.xml`              | User-owned     | IF-28-07 → IF-28-02 Contents API   |
| **Taxonomy** | `$USER_ROOT/taxonomy.yml`       | `<owner>/<repo>:taxonomy.yml`                    | User-owned     | 用户 → IF-28-03 Contents API       |

### 5.2 字段归属契约(灵魂约束)

| 归属               | 字段示例                                                                                      | 谁能覆盖                            |
| ------------------ | --------------------------------------------------------------------------------------------- | ----------------------------------- |
| **GitHub-sourced** | `stars` / `forks` / `language` / `topics` / `createdAt` / `pushedAt` / `fetchedAt` / `readme` | `mergeGitHubMeta` 白名单            |
| **User-owned**     | `tags` / `personalRating` / `reviewStatus` / `relatedRepos` / `references` / `body`           | 用户编辑(永不通过 refreshMeta 覆盖) |
| **LLM-suggested**  | `llmSuggestedTags` / `llmNeedsReview`                                                         | LLM(re-suggest 时整体覆盖)          |

**WHY**:v0 单文件 MD 时代,`refreshMeta` 把整个 frontmatter 序列化写回 = 用户编辑被无声覆盖。v1 三文件拆分 + `mergeGitHubMeta` 白名单 = 物理 + 逻辑双层防御(详见架构文档的字段归属契约决策)。

**代价**:加新 GitHub 字段要改 4 处(`RepoMeta` / `RepoFrontmatterSchema` / `GitHubSourcedKeys` / `mergeGitHubMeta`);漏一处 = 字段归属契约破坏。

### 5.3 v2 写入路径 — commit-as-write(SHA-compare + 409-retry)

> **v2 only(UC-23-04 / IF-28-02 / DA-40)**。本节描述 v0.x → v2 升级后,字段归属契约的物理落地方式变化;v0.x 用户阅读可跳过。

**v0.x 模型**:`withFileLock` 串行 + `atomicWrite` tmp+rename 落盘到本地 fs;文件锁 + 原子写 = 物理防御层。

**v2 模型**:**每个实体文件 = Contents API 1 次独立 commit**,各自独立 commit hash,git log 可见;rollback 单文件不影响其他文件。乐观并发控制:

1. 浏览器提交 update 前,**必读最新 blob SHA**(走 `GET /repos/{owner}/{repo}/contents/{path}` 拿 `sha` 字段)
2. PUT 时把 SHA 作为 `expected_sha` 参数传给 Contents API
3. 如果 SHA 已过期(server 端有更新),GitHub 返 `409 Conflict` + 当前最新 SHA
4. 客户端读最新 SHA → 与本地 patch 重新合并 → 重试 PUT,**最多 3 次**(指数退避 100ms / 300ms / 900ms,DA-40)
5. 超过 3 次冲突 → UI 显式提示「请稍后手动重试」,**不留半成品**

**v2 字段归属落地映射表**:

| 字段归属     | v0.x 落地                            | v2 落地                                                                 |
| ------------ | ------------------------------------ | ----------------------------------------------------------------------- |
| GitHub-sourced | `mergeGitHubMeta` 白名单 + frontmatter | `getContent` 拿最新 SHA → 仅白名单字段 PUT → SHA-compare 重试             |
| User-owned   | 用户编辑走 server action             | `getContent` 拿最新 SHA → 用户编辑 patch → SHA-compare PUT               |
| LLM-suggested | `patchLlmSuggestedTags` 整字段覆盖   | LLM 结果 → 用户 patch 合并 → SHA-compare PUT(同 user-owned 路径)         |

**WHY**:浏览器端无 fs = `proper-lockfile` 物理不可用(DA-40);Contents API `expected_sha` 缺失 → server 返 409 + current SHA = 天然 compare-and-swap;多 tab / 多浏览器并发在 git-as-DB 模型下天然需要 optimistic locking,而不是 pessimistic lock;retry 策略简单清晰(3 次指数退避),无死锁风险。

**代价**:极端冲突下(> 3 次)UI 需显示「请稍后手动重试」;GitHub Contents API `expected_sha` 仅在 update 路径(create path 不需要)强制 → 老路径冲突检测能力弱(可以容忍,create path 失败返 422 即可)。

---

## §6 roadmap

> **当前进度 + 子任务追踪 + Version 索引**(自包含)→ 见 [`tasks.md`](./tasks.md) `## Version` + `## §0 Backlog` 段。
>
> 历史 sprint.md(v0.1–v0.6 narrative + 老编号 M-N-T-N 映射)已归档到 [`CHANGELOG-history.md`](./CHANGELOG-history.md),只读。

### M1

单用户本地知识库的核心闭环 — git 备份 + Markdown 笔记 + LLM 自动打标 + 多维标签筛选

### M2

跨设备同步 + 大库性能 + 扩展生态

### Backlog

| #   | 候选                            | 触发条件                                                         |
| --- | ------------------------------- | ---------------------------------------------------------------- |
| F-1 | **多设备自动同步**              | 数据量增长到 10k+ repo + 用户用 ≥ 2 设备                         |
| F-2 | **Notion / Obsidian 导入**      | 用户调研有 ≥ 30% 反馈"想从 X 迁过来"                             |
| F-3 | **GitHub OAuth 同步 star 列表** | 用户不想手动 addRepo,希望 OAuth 拉全量                           |
| F-4 | **SQLite 索引层**               | v1 全文件扫描在 10k+ repo 时变慢;MiniSearch 客户端索引不够时迁移 |
| F-5 | **向量检索(pgvector / Qdrant)** | 从"分类标签"(闭集)演化为"语义检索"(开放)时                       |
| F-6 | **LLM 流式输出**                | AddRepo 30 秒预算被打穿时,streaming 提示进度                     |
| F-7 | **Tauri 桌面打包**              | 用户要求"双击 .dmg 安装"而非 `pnpm install`                      |

---

## §7 成功指标(定性 + 量化)

> 5 条覆盖**性能 / 数据完整性 / 体验**三个维度(checklist 8.2)。

| #   | 维度           | 指标                                                                        | 当前实测          |
| --- | -------------- | --------------------------------------------------------------------------- | ----------------- |
| K-1 | **数据完整性** | 单人单设备日常使用零数据丢失(软删除 30 天 + Git 备份 + 字段归属契约)        | ✅ 无事故         |
| K-2 | **性能**       | 100 个 repo 库下首页加载 < 500ms                                            | ~300ms            |
| K-3 | **性能**       | AddRepo 流程从 URL 粘贴到写入 < 30s(含 GitHub HTTP × 2 + LLM × 1 + 文件 IO) | ~3-5s(LLM 占大头) |
| K-4 | **性能**       | 1000+ repos 下列表流畅(虚拟滚动 + 列钉选 + j/k 键盘导航)                    | ✅                |
| K-5 | **体验**       | 全键盘可达(j/k/o/n/c/e/f/? 完成列表导航 / 添加 / 删除 / 主题 / 搜索)        | ✅                |
| K-6 | **v2 体验**    | GitHub App onboarding → 首次成功 addRepo ≤ 5 分钟(G-20 可量化);跨设备首次访问 + OAuth 登录后 ≤ 10s 看到完整 repo 列表(无空状态) | v2 上线后实测      |

> **Lighthouse / Playwright perf 基线**:详见 [tasks.md](./tasks.md) UC / IF 段文与 CI `perf` job 数据。

---

## §8 风险与缓解

> 5 条具体风险(不是"可能有问题")+ 缓解方案 + 残余风险。区分"已识别但未修"与"已知残余风险"。

| #   | 风险                                    | 影响                | 缓解方案                                                                     | 残余风险                                                |
| --- | --------------------------------------- | ------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------- |
| R-1 | GitHub repo rename 后本地不同步         | 数据"失踪"          | `refreshMeta` 检测 + `fs.rename` 文件 + 改 frontmatter                       | rename 后 `relatedRepos` slug link 失效                 |
| R-2 | next dev HMR 不监听 `.md` 文件变动      | 外部编辑不实时反映  | chokidar + SSE → `router.refresh()`                                          | 单 Next.js 进程订阅;多副本部署需 Redis pub/sub(backlog) |
| R-3 | gray-matter 历史 CVE                    | prototype pollution | lib/frontmatter.ts Zod schema 剥离未声明字段                                 | 升级依赖时需回归测试                                    |
| R-4 | LLM 闭集被绕过                          | 标签污染            | JSON Schema enum + 二次 Zod 校验(硬约束);软提示规则作为辅助(可能被 LLM 忽略) | 详见架构文档 §10 Critical Lens                          |
| R-5 | `$USER_ROOT` 误删(`rm -rf ~/.gh-curio`) | 数据全失            | README 警告 + 软删除(`.trash/`)                                              | git 备份是用户责任                                      |
| R-6 | **OpenAI / Custom LLM provider CORS 限制(v2 only)** | 无法浏览器直连 → LLM 打标不可用(Anthropic 不受影响) | `/api/llm-proxy` serverless 函数(IF-28-08)兜底;用户必须部署此函数才能用 OpenAI / Custom | 多 1 个 serverless 部署成本;若 Cloudflare outage 则 OpenAI / Custom 不可用(Anthropic 仍可用,DA-42) |
| R-7 | **GitHub API rate limits 在多浏览器并发下易触顶(v2 only)** | addRepo / refresh 频次受限 | token 认证 = 5000/h(对单用户足够);403 + `X-RateLimit-Remaining: 0` 时 UI 显式提示 + 自动等 `X-RateLimit-Reset` 重试;`refresh-log.jsonl` 记录历史 | 极端刷库场景(> 100 repo/h)仍受限,用户需手动节流 |
| R-8 | **OAuth code exchange 代理函数可用性(v2 only)** | 代理函数宕机 → 无法登录 → SPA 完全不可用 | ① 文档明确 Cloudflare Worker 99.9% SLA;② Settings 提供「use PAT fallback」优化项(本期不做,留 hook,见 F-9 Backlog);③ 代理函数 deploy 到多 region(优化项,见 F-12 Backlog) | 单 region 部署时仍受 Cloudflare 区域故障影响 |

> **二次开发陷阱**:见 [add.md](./add.md) §10 二次开发陷阱 — 绕过 Server Action / `mergeGitHubMeta` 加非白名单 / LLM 输出 schema 之外 tag,任何一条改了 = 整个产品价值崩塌。

---

## 附录:跨文档索引

> **上游不引下游原则**:本文件(prd)是 add/tasks/sprint 的上游,不引用下游文档内的具体内容(UC/IF 编号、ADR 编号、sprint 章节锚点)。下面的索引只指文件级。

| 我想知道...                                                     | 看哪个文件               |
| --------------------------------------------------------------- | ------------------------ |
| 这个产品做什么 / 不做什么 / 怎么算成功                          | **本文件 prd.md**(§1-§9) |
| UC/IF 完整定义 + agile 三段式 + 实现细节                        | [tasks.md](./tasks.md)   |
| 架构(模块 / 数据 / 技术栈 / 运行时 / 部署)+ ADR + Critical Lens | [add.md](./add.md)       |
| 当前进度 / 子任务状态 / commit 历史                           | [tasks.md](./tasks.md)   |
| 旧 M*-T* 编号 → 新 UC/IF 的追溯映射                             | [tasks.md](./tasks.md)   |
| 跨 UC/IF 的关键决策依赖(D-1 ~ D-N)                              | [tasks.md](./tasks.md)   |
| 风险缓解的"具体修法" + 失败模式                                 | [add.md](./add.md)       |
| LLM prompt 在哪 / 怎么改 / 怎么评测                             | [add.md](./add.md)       |
