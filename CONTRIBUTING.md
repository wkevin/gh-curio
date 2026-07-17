# Contributing to gh-curio

> 目标：让一个新贡献者 **30 分钟内** 走通 dev / test / build，并发出去第一个 PR。

如果你只是想用 gh-curio 而不想改代码，跳过本文件，读 [README.md](./README.md) 和 [DEVELOPMENT.md](./DEVELOPMENT.md) 即可。

---

## 0. 读前必看（3 份文档）

| 文档 | 何时读 |
|---|---|
| [README.md](./README.md) | 先读。产品定位、快速开始、目录约定。 |
| [docs/prd.md](./docs/prd.md) | 第二份。数据模型、架构图、字段归属。 |
| [DEVELOPMENT.md](./DEVELOPMENT.md) | 第三份。仓库结构、关键 lib 函数、扩展点。 |
| [docs/tasks.md](./docs/tasks.md) | 选任务时读。看 P0 / P1 段的 `M*-T*` 编号。 |

---

## 1. 环境要求

| 工具 | 版本 | 备注 |
|---|---|---|
| Node.js | **>= 20** | 已测试 Node 20 / 24 |
| pnpm | **9.x** | `corepack enable && corepack prepare pnpm@9.15.0 --activate` |
| Git | 任意 | 提交需要 `Co-Authored-By` 行 |

> 本项目**不用 npm / yarn**。请使用 pnpm（锁文件是 `pnpm-lock.yaml`）。

可选：

- `GITHUB_TOKEN` —— 提高 GitHub API 限额。需要 `addRepo` 大量抓取时再配。
- `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` —— LLM 自动打标。不配也能用，只是没 LLM 建议。

---

## 2. Dev Setup（5 步）

```bash
# 1. fork & clone
git clone git@github.com:<your-name>/gh-curio.git
cd gh-curio

# 2. 安装依赖
pnpm install

# 3. 复制环境变量模板
cp .env.example .env       # 可选：填入 API key 启用 LLM / GitHub

# 4. 跑测试 + 类型检查（确认 baseline 全绿）
pnpm test
pnpm typecheck

# 5. 起 dev server
pnpm dev                   # → http://localhost:3636
```

Dev server 第一次会创建数据目录 `~/.gh-curio/`（可用 `CURIO_USER_DIR` 覆盖）。随便加一个 repo 试试。

### 2.1 IDE 提示

- **VS Code**：装 `dbaeumer.vscode-eslint`、`esbenp.prettier-vscode`、`bradlc.vscode-tailwindcss`。项目根目录有 `.editorconfig` / `.prettierrc` / `.eslintrc.json`，插件会自动读。
- **其他 IDE**：保持 2 空格缩进、LF 换行、UTF-8、Prettier 默认配置即可。详见 `.editorconfig`。

---

## 3. 日常开发命令

| 命令 | 作用 |
|---|---|
| `pnpm dev` | 起 dev server（端口 3636，HMR） |
| `pnpm build` | 生产构建（`next build`） |
| `pnpm start` | 跑生产 build（默认端口 3000） |
| `pnpm test` | 跑全部单测（vitest run，CI 模式） |
| `pnpm test:watch` | 跑单测（watch 模式） |
| `pnpm typecheck` | `tsc --noEmit` |
| `pnpm lint` | `next lint` |
| `pnpm lint:fix` | `next lint --fix` |
| `pnpm format` | `prettier --write .` |
| `pnpm format:check` | `prettier --check .`（CI 用） |

### 3.1 推荐工作流

```bash
# 写代码
pnpm test:watch          # 另一终端，watch 模式跑测试

# 提交前
pnpm typecheck && pnpm test && pnpm lint
pnpm format              # 顺手跑一下格式化
```

> Pre-commit hook 当前**不强制**。但请在 push 前本地跑过 `typecheck + test + lint + format`。

---

## 4. 测试规范

- **框架**: [vitest](https://vitest.dev/)（`vitest run` 一次性 / `vitest` watch）。
- **位置**: 单元测试放 `lib/__tests__/*.test.ts`，跟被测代码 `lib/*.ts` 同名（`-` 分隔）。
- **写测试时**:
  - 不要碰真实 `~/.gh-curio` —— 用 `setRoot(tmpdir)` 把数据根切到 tmp。
  - 文件系统 fixture 用 `os.tmpdir()` + `fs.mkdtemp`，`afterEach` 清理。
  - 涉及 LLM 的测试用 `vi.mock('./llm-provider')` 替掉真实 HTTP。
  - 涉及时间的用 `vi.useFakeTimers()`，记得 `useRealTimers()` 收尾。
- **覆盖目标**: 见 `docs/tasks.md` M10（目前 P1 的 Server Action 单测 + E2E）。

跑单个文件：

```bash
pnpm test lib/__tests__/debounce.test.ts
```

---

## 5. Commit 规范

格式参考 [`docs/tasks.md`](./docs/tasks.md) 历史 commit：

```
<type>(<scope>): <subject>

<body 1-3 行描述做了什么>
```

### 5.1 Type

| Type | 何时用 |
|---|---|
| `feat` | 新功能 / 新用户故事 |
| `fix` | 修 bug |
| `chore` | 配置 / 依赖 / 杂事（无用户可见行为） |
| `docs` | 纯文档变更 |
| `refactor` | 重构（无新功能 / 无 bug 修复） |
| `style` | 纯格式化（prettier / eslint --fix） |
| `test` | 改 / 加测试 |
| `ci` | GitHub Actions / Dependabot / pre-commit |

### 5.2 Scope

用 M*-T* 任务编号对应的**主题**，例如 `M1-T3` 主题是"外部编辑器改 MD 后自动 refresh"：

- ✅ `feat(M1-T3): 外部编辑器改 MD 后 SSE 自动 refresh UI`
- ❌ `feat: add SSE`（缺 scope，看不出对应哪条 task）

### 5.3 Subject

- 祈使句，全小写中文或英文都行。**不**用句号结尾。
- ≤ 72 字符。**不**写 "WIP" / "tmp"。

### 5.4 Body

- 1-3 行，说清"为什么"和"做了什么"（commit message 的 high-level 摘要）。
- 复杂 PR 可写多段，但每段 ≤ 5 行。

### 5.5 示例

```
feat(M1-T5): 新贡献者能按文档走通 dev / test / build

- 写 CONTRIBUTING.md / DEVELOPMENT.md
- 关键 lib 函数加 JSDoc @example
```

### 5.6 AI 协作者

Claude 协助生成的 commit **必须**带：

```
Co-Authored-By: Claude <noreply@anthropic.com>
```

加在 `git commit` 的第二个 `-m` 参数里：

```bash
git commit -m "feat(M1-T5): 新贡献者能按文档走通 dev / test / build" \
           -m "Co-Authored-By: Claude <noreply@anthropic.com>"
```

---

## 6. PR 流程

1. **从 main 拉分支**：`git checkout -b feat/M1-T5-...` 或 `fix/...` / `chore/...`。
2. **本地全绿**：`pnpm typecheck && pnpm test && pnpm lint`。
3. **保持 commit 干净**：squash WIP commit；`git rebase -i main` 重整历史。
4. **push + 开 PR**：
   ```bash
   git push -u origin feat/M1-T5-...
   gh pr create --title "feat(M1-T5): ..." --body "..."
   ```
5. **PR 描述模板**（手写即可，不必 .github 模板）：
   - **What**: 一句话讲清改了什么
   - **Why**: 链接对应 `M*-T*` 任务 + 一句动机
   - **How**: 关键设计决策（特别是反直觉的）
   - **Test**: 怎么验证 + 跑过哪些命令
6. **CI 必须绿**（`pnpm typecheck` + `pnpm test` + `pnpm lint` + `pnpm audit --prod`）。CI 失败 24h 内没修会自动关。
7. **至少 1 个 review approval** 才能 merge。建议 `squash and merge`。

### 6.1 Dependabot / 自动 PR

- Dependabot 周一（Asia/Shanghai 09:00）开 PR，周更 patch + minor。
- **自动 group 的 patch / minor 升级**：review 锁文件 diff 通过即可合。
- **major 升级**：手动 review，留单独 PR。

---

## 7. 选任务从哪里开始

1. 看 [docs/tasks.md](./docs/tasks.md) §1.1 User Case / §1.2 Inner Feature 段(标题行 inline `[P?][状态]`)或 §0 Backlog 段的 `[ ]` raw 项。
2. **P0 > P1 > P2 > P3** 顺序挑。
3. 想认领的项：开 issue / 在 [已有的 milestone](#) 评论 "I'd like to take UC-XX-YY"。
4. 拉分支、写代码、PR。**一任务一 PR** —— 别把多个 `UC-XX-YY` 揉一起。

---

## 8. 报 Bug / 提 Feature

- **Bug**：开 issue，附：
  - 复现步骤（dev server / 命令行都行）
  - 预期 vs 实际
  - 截图 / `pnpm dev` 的 stderr JSON
  - 操作系统 / Node 版本
- **Feature**：先开 issue 讨论设计（特别是改数据模型 / 加新依赖的）。**实现前确认**，避免 PR 推到一半发现方向不对。

---

## 9. 行为准则

- 友善、就事论事、相信善意。
- 隐私敏感：gh-curio 是**个人**知识库，**永远不要**在 issue / PR / commit message 里贴真实的 `GITHUB_TOKEN` / `ANTHROPIC_API_KEY` / `~/.gh-curio/` 的真实内容。
- 公共数据 OK：示例 taxonomy、示例 repo MD 模板。

---

## 10. 许可证

贡献的代码遵循 [MIT](./LICENSE) 协议。PR 合并即视为同意。
