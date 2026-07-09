# gh-curio — 产品需求文档 (PRD)

> 最后更新: 2026-07-09 · v1.0 · 状态: **v1 全部完成** + M14 待办（AI 建议术语 + 集成）
> 配套文档: [roadmap.md](./roadmap.md) · [design.md](./design.md)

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

1. **零摩擦入库** — 输入 URL 后 30 秒内自动入库（含 GitHub 元数据 + AI 建议标签）
2. **多维筛选** — 按 shape/modality/task/domain-app 四个维度交叉过滤
3. **可挂笔记** — 每个 repo / 每个 tag 都能挂自己的 Markdown 笔记
4. **可移植** — 每个实体一个 `.md` 文件 + YAML frontmatter，git 友好
5. **键盘可达** — 常见页面操作（添加 / 删除 / 主题切换 / 搜索 / 列表导航 / 编辑等）有专门的键盘快捷键，不依赖鼠标
6. **操作可配置可见性** — 写操作（添加 / 删除 repo、添加 / 删除 tag、编辑 taxonomy 等）默认仅在管理页可见，普通页通过 `config.uiVisibility` 控制哪些操作暴露；管理页始终可用所有操作
7. **AI 建议在 tag 框内集成** — "AI 建议"按钮在 tag-editor 内部，点后被建议的 tag 在列表里做特殊标记（虚线 border + Sparkles 图标），用户直接点击被标记的 tag 即完成添加；rationale 通过 hover tag chip 的 tooltip 显示（不占独立 section 空间）。LLM 品牌名（"Claude"）不出现在用户可见文案中，仅在 system prompt / JSDoc 注释作为技术引用。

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

> **数据模型 / 架构 / 已知风险 / 关键决策** → 详见 [`design.md`](./design.md) (4+1 view model) 与 [`decisions/`](./decisions/) (5 个核心 ADR)。本文档专注产品向（愿景 / 目标 / 场景 / 范围外）。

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
| M14 | AI 建议术语 + 集成  | 0%      | ✗    | T1 "Claude 建议" 改 "AI 建议" + tag 框内集成 + hover rationale + 一键应用 |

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


| 风险                             | 影响                | 缓解                             |
| -------------------------------- | ------------------- | -------------------------------- |
| GitHub repo rename 后本地不同步  | 数据"失踪"          | M2-T1 rename 同步（tasks P0）    |
| next dev HMR 不监听 .md 文件变动 | 外部编辑不实时反映  | M1-T3 chokidar + SSE             |
| gray-matter 历史 CVE             | prototype pollution | Zod schema 剥离未声明字段        |
| LLM 闭集被绕过                   | 标签污染            | JSON Schema enum + 二次 Zod 校验 |
| `$USER_ROOT` 误删                | 数据全失            | Git 备份 + 软删除 + `.trash/`    |
