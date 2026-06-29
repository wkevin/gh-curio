我想做一个项目：

# 核心需求是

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

# tag

形态

- lib（库）
- app（应用）
- agent（智能体）
- infra（基础设施）

能力域（domain）

- vision
- text
- audio
- video
- multimodal

任务类型（task）

- ocr
- generation
- detection
- retrieval
- summarization
- embedding

业务领域（domain-app）

- design
- finance
- devtools
- networking
- productivity
