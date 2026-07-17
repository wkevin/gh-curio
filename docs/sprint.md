# Sprint - 当前进度与发布计划

> **文档范式**
>
> 本文档是**当前进度与发布计划**的 single source of truth,与 `tasks.md` 严格分工:
>
> - `tasks.md` §1 = UC / IF catalog(状态无关、范式化定义)
> - **`sprint.md` §1-§2 = Sprint 计划 + Product Backlog**
> - **`sprint.md` §3 = 当前状态**(`[x]` / `[ ]` / `[~]` / `[!]`)
> - `sprint.md` §4 = Commit Reference Appendix(可追溯性)
>
> 状态 `P0` / `P1` / `P2` / `P3` 优先级属于 `tasks.md`(UC/IF 标题);当前 `[x]/[ ]/etc` 状态属于本文档 §3。
>
> **状态符号**: `[x]` 完成 · `[~]` 进行中 · `[ ]` 待办 · `[!]` 阻塞

## 文档导航

| 章节                                                | 内容                                         |
| --------------------------------------------------- | -------------------------------------------- |
| [§1 Sprint 计划](#1-sprint-计划)                    | M1 / M2 等里程碑 + Versions + 主题           |
| [§2 Product Backlog](#2-product-backlog)            | 所有 `[ ]` 待办 UC/IF,按 milestone 归类      |
| [§3 当前状态](#3-当前状态)                          | 已完成 UC/IF 的 `[x]` 标记,按 milestone 分组 |
| [§4 Commit Reference](#4-commit-reference-appendix) | 关键 commit 摘录,做里程碑 → 代码的双向追溯   |

---

## MileStone 01

> **主题**: 单用户本地知识库的核心闭环——git 备份 + Markdown 笔记 + LLM 自动打标 + 多维标签筛选。

### sprint01(v0.1) — 初次实现

- UC:
  - [x] UC-01-01 — 粘贴 URL 添加 repo
  - [x] UC-01-02 — 列表视图切换
  - [x] UC-01-03 — 详情页(README + tag + 笔记 + 元数据)
  - [x] UC-01-04 — 手动刷新元数据
  - [x] UC-01-05 — 删除 repo(软删除)
  - [x] UC-02-01 — 4 维标签筛选
  - [x] UC-02-02 — tag 详情页(反向链接)
  - [x] UC-02-03 — tag 笔记编辑
  - [x] UC-02-04 — 添加/删除自定义 tag
  - [x] UC-02-05 — 拖拽改层级 + 多语言
  - [x] UC-03-01 — repo 笔记(防抖 + 预览)
  - [x] UC-03-02 — repo tag 编辑(防抖 + aria-pressed)
  - [x] UC-03-03 — git 跨设备同步(隐式支持)
  - [x] UC-04-01 — LLM 推荐 tag 列表
  - [x] UC-04-02 — 重新建议按钮
  - [x] UC-04-04 — LLM 月度 token 用量
  - [x] UC-04-05 — 友好中文错误消息
  - [x] UC-05-01 — 全文搜索
  - [x] UC-05-02 — 表头排序
  - [x] UC-05-03 — 虚拟滚动 + 键盘导航
  - [x] UC-06-01 — 导出 CSV / JSON
  - [x] UC-06-02 — 增量同步(since 时间戳)
  - [x] UC-06-03 — 批量补打 tag
  - [x] UC-07-01 — dark / light 切换(无 FOUC)
  - [x] UC-07-02 — 键盘快捷键(j/k/o/n/c/e/f/?)
  - [x] UC-07-03 — 屏幕阅读器支持
  - [x] UC-07-04 — onboarding 引导
  - [x] UC-08-01 — 恢复误删 repo
  - [x] UC-08-02 — 永久删除
  - [x] UC-08-03 — 清空回收站
  - [x] UC-09-01 — admin 单密码登录
  - [x] UC-09-02 — uiVisibility 矩阵
  - [x] UC-09-03 — admin 暴力破解防护
- IF:
  - [x] IF-01-01 — 三文件拆分
  - [x] IF-01-02 — 字段归属契约
  - [x] IF-01-03 — 原子写盘
  - [x] IF-01-04 — 跨进程文件锁
  - [x] IF-01-05 — Zod frontmatter 校验
  - [x] IF-01-06 — Lazy migration
  - [x] IF-02-01 — Octokit 抓取
  - [x] IF-02-02 — 7d TTL cache
  - [x] IF-02-03 — Scraper 抽象
  - [x] IF-02-04 — Rename 检测
  - [x] IF-02-05 — User-Agent 标识
  - [x] IF-02-06 — Rate-limit / 404 / 403 错误路径
  - [x] IF-03-01 — 双 vendor + fallback
  - [x] IF-03-02 — JSON Schema enum + Zod 二次校验
  - [x] IF-03-03 — 大词表采样 + README 截断
  - [x] IF-03-04 — 月度 token 用量统计
  - [x] IF-03-06 — LLM provider 抽象
  - [x] IF-04-01 — HMR-stable SDK 缓存
  - [x] IF-04-02 — LRU 内存缓存
  - [x] IF-04-03 — 列表 5s TTL
  - [x] IF-04-04 — 虚拟滚动
  - [x] IF-04-05 — 详情页骨架优先
  - [x] IF-05-01 — error boundary
  - [x] IF-05-02 — LlmUserError 友好映射
  - [x] IF-05-03 — 错误类型化
  - [x] IF-06-01 — pino 日志
  - [x] IF-06-02 — W3C tracer
  - [x] IF-06-03 — OTel 兼容
  - [x] IF-06-04 — LLM 调用日志
  - [x] IF-07-01 — 日志脱敏
  - [x] IF-07-02 — admin 暴力破解防护
  - [x] IF-07-03 — admin cookie HMAC
  - [x] IF-07-04 — server action 防御
  - [x] IF-08-01 — ESLint + Prettier + EditorConfig
  - [x] IF-08-02 — CI 工作流
  - [x] IF-08-03 — Dependabot
  - [x] IF-08-04 — pnpm 锁文件
  - [x] IF-09-01 — vitest 单测
  - [x] IF-09-02 — Playwright E2E
  - [x] IF-09-03 — 组件测试
  - [x] IF-09-04 — server action 单测
  - [x] IF-10-01 — TanStack Table
  - [x] IF-10-02 — MiniSearch
  - [x] IF-10-03 — Lucide-react

### sprint02(v0.2) — 优化与 bug fix

- UC
  - [x] UC-03-02 — fix: "Saving…" 状态卡死不消失的 bug
  - [x] UC-02-01 — upgrade: tag 筛选默认 include children + path-style slug 显示(M11-T5)
  - [x] UC-02-04 — fix: 重命名后 link 失效 (relatedRepos 用 slug 需同步)
  - [x] UC-02-05 — upgrade: taxonomy schema 升级为 path-style slug + 多语言 `name_i18n`(M11-T3 / M11-T6)
  - [x] UC-03-01 — upgrade: 笔记路径 `tags/<dim>/<slug-path>.md` 改造(M11-T4)
  - [x] UC-04-02 — upgrade: readme 输入从 `<2KB seed` 改为 `readme.md` 完整内容(M11-T2 提升 LLM tagger 信号)
  - [x] UC-04-05 — upgrade: LlmUserError 推广到鉴权 / scraper 404 / 网络错误
  - [x] UC-04-05 — upgrade: 错误信息脱敏后写 stderr JSON(IF-07-01)
  - [x] UC-05-02 — upgrade: 排序支持 8 字段 + asc/desc + 空值永远末位
  - [x] UC-05-03 — upgrade: 键盘快捷键从基础 3 个扩到 j/k/o/n/c/e/f/? + cheat sheet
  - [x] UC-06-03 — upgrade: Anthropic 单批上限 `MAX_BATCH_SIZE = 10_000` 报错
  - [x] UC-07-01 — upgrade: `<head>` inline script FOUC-free
  - [x] UC-09-02 — upgrade: nav 栏 / 列表 CTA / 详情页 Delete / tag-editor 只读 / 回收站 都按矩阵渲染
  - [x] UC-09-03 — upgrade: admin 失败 / 成功 attempt 走 pino
- IF
  - [x] IF-02-02 — upgrade: `getCachedRepoMeta()` 兜底读 on-disk JSON cache
  - [x] IF-02-03 — upgrade: `scraper.memCache` 改 LRU(2000 条上限)
  - [x] IF-02-04 — upgrade: rename 检测 + 文件 mv + frontmatter 更新
  - [x] IF-03-02 — upgrade: `lib/llm.ts:logLlmCall` 走 sanitize + pino
  - [x] IF-03-06 — upgrade: `ANTHROPIC_AUTH_TOKEN` alias + `BUB_MODEL` legacy alias
  - [x] IF-04-01 — upgrade: `module.hot.dispose` 主动失效
  - [x] IF-06-04 — upgrade: 替换裸 `console.warn` 走 pino(child logger 带 module 名)
  - [x] IF-09-02 — upgrade: E2E 增加 `admin canEditRepoTags=false` → tag-editor 只读 / `canAddRepo=false` → nav 与 CTA 隐藏 / client bypass 验证
  - [x] IF-09-03 — upgrade: tag-editor + re-suggest-button 组件测试

### sprint03(v0.3) — AI 标签深度集成 + Prompt 工程基础设施 + UX 增强 + Notes 升级 + i18n

- BugFix:
  - [x] UC-01-02 — fix: `?view=card|table` query param 跨页面导航丢失,回到首页默认 view
  - [x] UC-03-01 — fix: admin readOnly 锁定时 note editor 仍能切换 markdown/mindmap tab
  - [x] IF-04-04 — fix: 虚拟滚动在筛选变化时 scroll position 跳回顶部而非保留
  - [x] IF-01-03 — fix: `atomicWrite` tmp 与 target 跨 fs 时 `rename` 退化为 copy + delete,但缺 mount 检测(add.md §DA-4 ⚠️ 提到,已修复 commit `b752713`)
- UC:
  - [x] UC-04-03 — tag 编辑框内一键应用 AI 建议(hover rationale + confidence)
  - [x] UC-03-04 [P2] — 笔记预览多模态(Markdown / 脑图 tab 切换 + localStorage 持久化)
  - [x] UC-05-04 [P3] — 用户能保存筛选条件为"视图"(如"我的 AI 收藏")
  - [x] UC-07-05 [P3] — 用户能自定义主题色(不仅 dark/light)
  - [x] UC-07-07 [P2] — 语言下拉入口(zh / en)—— 从 v0.3 移入并重新编号(避开与主题色 ID 冲突)
  - [x] UC-07-08 [P2] — 切换后整页立即重渲染(无 reload)—— 从 v0.3 移入并重新编号
  - [x] UC-07-07 — upgrade: locale 下拉支持键盘导航(j/k 或 ↑↓)
- IF:
  - [x] IF-03-05 — Prompt 工程基础(system/user 模板集中管理 + 版本控制 + golden set 评测)
  - [x] IF-04-06 — tag chip hover tooltip 组件(@radix-ui/react-tooltip 或手写 HoverCard)
  - [x] IF-03-07 — LLM prompt A/B test 基础设施(流量分桶)—— 从 M1 Backlog 并入 v0.3
  - [x] IF-10-05 [P2] — note-mindmap 组件(markmap-view + markmap-lib,按 markdown 标题层级展开)
  - [x] IF-10-06 [P2] — LocaleProvider + useLocale hook —— 从 v0.3 移入
  - [x] IF-10-07 [P2] — locale 持久化到 `$USER_ROOT/config.json`(server 首屏直接读)—— 从 v0.3 移入
  - [x] IF-10-06 — upgrade: 缺 key 时开发模式 `console.error`,生产模式 console.warn
  - [x] IF-10-07 — upgrade: locale 写入失败时回滚 + 友好提示(参考 uiVisibility 写入的错误处理)

### sprint04(v0.4) — 易用性、用户交互友好性

- BugFix
  - [x] IF-01-04 — fix: lock 5s 超时偶发 false-positive(并发读场景)
  - [x] IF-02-01 — fix: GitHub 5xx 在 fallback 链最末端被截断,无 retry-after 兜底
  - [x] IF-02-02 — fix: 7d TTL 缓存过期后 unlink 但未删除空目录,长期运行累积空 `.cache/github/` 子目录
- UC
  - [x] UC-10-01 [P0] — `taxonomy.yml` 加 `dependencies` 段 + 统一加载器(详见 tasks §1.1)
  - [x] UC-10-02 [P0] — TagEditor / 列表筛选按依赖规则灰显占位不适用维度(详见 tasks §1.1)
  - [x] UC-10-03 [P0] — LLM `suggestTags` 提示词注入依赖规则(详见 tasks §1.1)
  - [x] UC-12-01 — 多 repo 文本分隔符输入(`,\` `;` `\` 空格 换行 多种分隔符混用)
  - [x] UC-12-02 — 多 repo 添加时 AI 异步不打断流程(LLM 后台 fire-and-forget)
- IF
  - [x] IF-11-01 [P0] — `lib/tag-dependencies.ts` + `useTagDependencies` hook + UI 灰显占位(详见 tasks §1.2)
  - [x] IF-11-02 [P0] — LLM 提示词注入依赖规则(必填 + 禁填清单)(详见 tasks §1.2)
  - [x] IF-12-01 — 多 repo 文本分隔符解析器(`lib/repo-input-parser.ts` 纯函数)
  - [x] IF-12-02 — LLM 打标后台 fire-and-forget(`suggestTags({detach: true})` + fs-watcher 推送)
  - [x] IF-12-03 — `addRepoBatchAction` server action 顺序批添加(单条失败不中断)

### Sprint 5(v0.5) — SmartTag

- [x] UC-04-07 [P1] — 用户覆盖默认 taxonomy(`$USER_ROOT/taxonomy.yml` 全量补充 + `disabledDeps` 列表;重启 dev 生效;加 admin "Reload taxonomy" 按钮)
- [x] IF-04-10 [P1] — `$USER_ROOT/taxonomy.yml` 加载器(双源 mtime 缓存 + Zod 校验,IF-04-11 配套使用)
- [x] IF-04-11 [P1] — taxonomy 合并策略(同名 slug 覆盖 + `disabledDeps` 列表 + `hashDependencyWhen()` 工具)
- [x] UC-04-08 [P1] — admin 模式下 AI 打标后 top-1 自动 apply(纯函数 `applyLlmTop1()`;`$USER_ROOT/config.json:isAutoApplyTop1Tags` 开关;仅新 repo;无置信度阈值)
- [x] IF-04-12 [P1] — `applyLlmTop1()` 纯函数(人优先 + 跳过 hiddenDim,UC-04-08 后端支撑)
- [~] UC-13-01 [P2] — tag chip 显示子分类带父路径(`生成/代码生成` 等 displayName 形式;默认全开,仅 1 级子,parent=null 自身不带前缀)
- [x] IF-13-01 [P2] — `getParentPath()` 纯函数 helper(O(n) 扫 taxonomy,parent 不在则回退 slug)

### Sprint 6(v0.6) - taxonomy 重构

- [x] IF-15-01 [P1] — taxonomy 重构后端支撑(跨 ~15 文件 dimension rename(`lib/` / `server/actions/` / `components/` / `scripts/` / `app/` / `tailwind` / `data/`)+ Zod schema + CSS 变量 + 测试 fixtures 同步;含 path-style slug 单源父子关系(DA-21);具体 tag snapshot 在实现细节)
- [x] UC-15-01 [P1] — shape 维度"软件发布/运行形态"语义锚定 + 可扩展性(详见 tasks.md UC-15-01,IF-15-01 落具体 tag)
- [x] UC-15-02 [P1] — modality 维度"LLM/Model/Dataset 数据形态"语义锚定 + 真实有效性(详见 tasks.md UC-15-02)
- [x] UC-15-03 [P1] — task 维度"AI/ML 能力类型"父子粒度可预测性 + 可理解性(详见 tasks.md UC-15-03)
- [x] UC-15-04 [P1] — domain 维度"应用领域"语义自洽 + 2 级层次(单维度涵盖业务+场景;详见 tasks.md UC-15-04)
- [x] UC-14-01 [P2] — Re-suggest button 直接覆写 doc.tags(替代手动从候选 list 一个个 apply;复用 IF-04-12)
- [x] UC-14-02 [P2] — TagFilterBar sidebar chip 用 displayName(zh)替代 slug
- [ ] IF-16-01 [P1] — Repo info + readme 刷新调度:`lib/refresh-scheduler.ts` 纯函数 + `app/api/cron/refresh-stale-repos` API route + 阈值规则(`fetchedAt > 14d` AND GH 新 commit)+ readme 截断检测(`<!-- truncated -->` OR size < 5KB)+ per-run limit 10(详见 tasks.md IF-16-01,add.md DA-22;支撑 UC-01-04 升级: 解决 stale 2K readme bug + 自动化避免逐个手动刷新)
- [ ] IF-15-01 polish [P2] — taxonomy schema polish 3 步(详见 tasks.md §1.2 IF-15-01 'taxonomy schema polish' 子段): 步 1 删 `dimensions[].color` (3 文件 + 1 test) / 步 2 `dim.name` → `dim.name_i18n: {zh, en}` + 新 `displayDimensionName` helper (1 UI 切换) / 步 3 删 `tags[].name` shim (软迁移, `TagFrontmatterSchema.name` 改 optional, 5 个 UI consumer 改 `displayTagName`, 4 test 改断言);IF-15-01 主干已在 Sprint 6 [x], 本条目补 backlog 防止 task-dev 疏漏

## MileStone 02 — 跨设备同步 + 大库性能 + 扩展生态

> **主题**: 当个人知识库增长到 1000+ repos 时,原生文件存储 + REST 抓取开始吃力;同时用户希望从外部(Notion / Obsidian / GitHub stars)拉数据进来。
> **主题**: 单用户项目走向"长期生产可用"——跨设备无缝、大库(10k+)仍流畅、第三方扩展入口。

## Backlog

> 所有 `[ ]` 待办 Task 项按 **功能相似度（function simulation）、实现亲和度 (implementation affinity)** 分类 —— 同 sprint 一起做的任务尽量落在一类里（即：setup 成本集中）,但也要考虑优先级和。

### **UI / 交互** —— 前端组件、chip、按钮、表单、键盘行为

- [ ] UC-14-02 polish [P2] — sidebar 三连 polish(详见 tasks.md §1.1 UC-14-02 段文扩展): ① Active chips 挪顶部(搜框下、dim 段上)② 4 dim 加折叠手风琴(localStorage 记忆,首次全折叠)③ dim label i18n(zh/en 字典 4 键 → `t('dim.${dim}')`);UC-14-02 在 Sprint 6 段已 [x],本次为段文升级,代码实现待 task-dev 拆 3 commit
- [ ] UC-14-03 [P2] — TagFilterBar 点击 cycle 从 4 态降到 3 态(砍 `'only'` 模式);saved view URL 旧 `=` 前缀迁移到 `+`(`lib/repo-filter.ts` TagMode type + `lib/view-store.ts` + `server/actions/views.ts` + 3 组件;迁移在 serialize 阶段)

### **集成 / 同步** —— 外部服务接入(GitHub OAuth、Notion、跨设备同步)

- [ ] UC-06-04 [P3] — 用户能从 Notion / Obsidian 导入现有笔记
- [ ] UC-09-04 [P3] — 用户能用 OAuth 登录 GitHub 同步 star 列表
- [ ] UC-XX-01 — 跨设备同步(git / iCloud / Dropbox / Obsidian LiveSync 集成) **(占位,待细化)**
- [ ] IF-02-07 [P3] — GitHub GraphQL API(一次拿全元数据,省 rate limit)
- [ ] IF-02-08 [P3] — GitHub webhook 监听(替代手动 refresh)

### **LLM / AI** —— AI 能力深化、流式输出、A/B test

- [ ] UC-XX-02 — LLM 流式输出(实时显示建议生成过程) **(占位,待细化)**

### **数据 / 存储** —— schema、cache、跨文件事务、外部索引层

- [ ] IF-01-07 [P3] — 数据 schema 加 `updatedAt` + 软删除字段(增量同步前置)
- [ ] IF-01-08 [P3] — 跨文件事务(如 info.json + notes.md 同时写)
- [ ] IF-04-08 [P3] — SQLite 索引层(10k+ repos 时 `listRepos` 加速)—— 原 Backlog IF-04-06 重新编号

### **引擎 / 性能** —— 检索、worker、并发计算

- [ ] IF-XX-01 — 向量检索(10k+ repos 用 MiniSearch 已不够) **(占位,待细化)**
- [ ] IF-04-09 [P3] — Web Worker 跑搜索 / 排序(主线程不卡)—— 原 Backlog IF-04-07 重新编号

### **架构占位** —— 需要先做架构决策(锁模型 / 插件契约)才能实现的远期功能

- [ ] UC-XX-03 — 多用户协作(v3+,需先重构文件锁为 OT/CRDT) **(占位,待细化)**
- [ ] IF-XX-02 — 插件 / 扩展 API(第三方自定义 scraper / tag editor / exporter) **(占位,待细化)**
