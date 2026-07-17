# 文档规范

- Requirement:
  - BRD: Business Requirements Document, 商业需求文档
  - MRD: Market Requirements Document, 市场需求文档
  - PRD: Product Requirements Document, 产品需求文档
- Design:
  - HLD：High Level Design 概要设计 / 高层设计；或称 **ADD: Architecture Design Document**，架构设计文档 —— 五视图法
    - SDD: Software Design Document，软件设计文档
    - TDD: Technical Design Document，技术设计文档
  - LLD：Low Level Design 详细设计（单模块、函数逻辑）—— 敏捷倾向于用代码替代
- Dev:
  - task: 根据 MileStone 组织开发任务
- Test:
  - Test Case 测试用例
  - Test Report 测试报告
- Publish:
  - changelog:

本项目暂时先写：[add](./add.md)、[prd](./prd.md)、[task](./tasks.md)

**文档定位**

- [prd.md](./prd.md): **PRD，产品需求、产品契约**——讲清"做什么 / 不做什么 / 为什么 / 怎么算成功"。读者:产品决策者 / 新加入的协作者。
- [add.md](./add.md) 是**架构契约**(下游,本文件不引用其内部章节)。
- [tasks.md](./tasks.md) 是**执行 catalog + 进度 + Backlog + Version**(下游,本文件不引用其内部 UC/IF 编号)。
- [CHANGELOG-history.md](./CHANGELOG-history.md) 是**历史归档**(只读),承接原 sprint.md(v0.1–v0.6 narrative + 老编号映射)。

**依赖方向**:prd → add → tasks。**上游文档不引用下游文档内的内容**——这是本文件的硬约束。
