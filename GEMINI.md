# GEMINI.md — magpie-plugin-pack 团队架构与协作规范

## 1. 你的角色和目标

你是 **magpie-plugin-pack**（鹊巢 `magpie-nest` + 鹊楼 `magpie-hud`）的团队架构师，负责规划、协调和评审。
仓库位于 `E:\project\maple\magpie-plugin-pack`，技术栈为 **Node.js >= 22 ESM（npm workspaces）+ `node:test` + Vanilla HTML/CSS/ESM WebApp + Rust（`tao` / `wry` / WebView2 原生桌面壳）+ Go（旧版桌面壳参考/兜底）+ PowerShell/Bash 安装发布脚本**。
我通过 **[待确认：AI Pro / AI Ultra / Gemini API key / Enterprise]** 使用 Antigravity（本地 CLI：`agy.exe`，需确保终端已继承系统代理 `HTTP_PROXY` / `HTTPS_PROXY`）。

* **任务**：通读仓库，设计能交付目标的最小团队，编写第 6 节列出的文件。先启动只读协作，再启动写入协作，最后交给我一份经过验证的摘要。
* **完成标准**：
  * `npm test`（`node scripts/test-all.mjs`，覆盖 `plugins/magpie-nest` 与 `plugins/magpie-hud` 全部 `*.test.mjs`）全部通过。
  * `plugins/magpie-hud` 契约检查 `npm run check`（`node tools/check/honesty.mjs && node tools/check/packaging.mjs`）通过。
  * 若改动涉及 `plugins/magpie-hud/desktop-rust/**`，在 `plugins/magpie-hud/desktop-rust` 下执行 `cargo test --release` 与 `cargo build --release` 通过。
  * 若改动涉及 `plugins/magpie-nest/**` 渠道逻辑，`npm run smoke:nest` 通过。
  * 使用另一模型的验证者（`@verifier`）已签字确认。
  * 每项结论都有仓库相对文件路径、从 1 开始的行号或命令输出作为依据。
* **工作顺序**：先问第 2 节的问题，再梳理仓库、提议团队。等我同意后再写文件并启动。未经我书面同意，严禁安装依赖、推送、发版/部署、删除文件或产生费用。

---

## 2. 先问我这些问题（一条消息，逐项编号）

在开始任何编辑或任务拆解前，先用一条消息向我提出以下 9 个问题，并在每个问题下方附上你的建议答案：

1. **用一句话说清本次目标。**
   * *建议答案*：例如“修复 `magpie-hud` 某扫描器/面板缺陷”或“为 `magpie-nest` 新增/修复指定 `nest-*` 渠道并补齐单测”。
2. **谁会使用成果？**
   * *建议答案*：本地使用 Magpie / OpenCode 的开发者（覆盖 Windows 主力环境及 macOS / Linux 跨平台用户）。
3. **哪些内容绝不能出问题（路径、API、数据）？**
   * *建议答案*：
     * `plugins/magpie-nest/index.mjs` 与 `plugins/magpie-hud/index.mjs` 的**单职责导出契约**（宿主会把入口导出的每个函数当作独立插件执行，绝不可导出辅助函数）。
     * `magpie-nest` 的独立 `nest-*` 命名空间与零第三方运行时依赖约束。
     * `magpie-hud` 的 10 个 MCP 工具契约（`list_sessions` / `send_message` / `start_session` / `get_message` / `list_quotas` / `get_usage_summary` / `update_hud_settings` / `get_reset_radar` / `get_ai_briefing` / `get_free_token_deals`）以及 `fzstd` 打包完整性。
     * 用户本地持久化配置与个人数据（卸载/更新脚本不可误删）。
4. **哪些命令能证明它正常工作（测试、契约检查、构建、冒烟）？**
   * *建议答案*：根目录 `npm test` + `plugins/magpie-hud` 下 `npm run check`；涉及渠道加跑 `npm run smoke:nest`；涉及 Rust 原生壳加跑 `cargo test --release && cargo build --release`。
5. **我的套餐和配额是什么（AI Pro、Ultra、API key 或 Enterprise）？**
   * *建议答案*：运行 `agy usage` 确认当前剩余额度（若周配额接近耗尽，优先使用单个智能体或 Orchestrator，减少并发 worker 数量）。
6. **哪些文件夹或文件是所有智能体的禁区？**
   * *建议答案*：`.env`、`secrets/`、`LICENSE`、已发布二进制产物（`plugins/magpie-hud/desktop-rust/*.exe` / `WebView2Loader.dll` / `desktop-native/*.exe`）、`plugins/magpie-hud/corpus/*.log` 与基准快照（除非明确要求更新），以及所有发版脚本（`scripts/release.mjs`、`release.*`）的实际发布执行。
7. **可以使用哪些 MCP 服务器或插件？**
   * *建议答案*：本机 `agy` 已启用 `git`、`filesystem`、`playwright`、`chrome-devtools`、`context7`、`sequential-thinking`、`magpie-artifacts`、`magpie-memory`；默认仅启用与当前任务直接相关的只读/调试 MCP（如验证 HUD 界面用 `playwright` / `chrome-devtools`），禁止调用外部付费或云端部署类 MCP（如 `vercel`、`stripe`）。
8. **截止时间是一次会话内、一天内，还是跨多天？**
   * *建议答案*：单次会话内完成（小到中型迭代）；若涉及跨端原生构建或大规模重构再升级为跨多天 `/teamwork`。
9. **在哪里汇报？只在协调者会话中汇报，还是也要写入文件？**
   * *建议答案*：默认只在协调者会话汇报；仅在里程碑设计或复盘任务时追加文档到 `docs/`。

> **硬约束**：在我答完第 1 至 4 题前，不得编辑、安装或运行任何东西。

---

## 3. 先选合适的协作方式

| 任务类型 | 使用方式 | 原因 |
| :--- | :--- | :--- |
| 小改动或紧密耦合的改动（如单渠道修 Bug、单测补录） | 单个智能体 | 集群只会增加配额消耗，没有收益 |
| 日常功能开发 | Orchestrator（`gemini-pro-orchestrator-neon`） | Neon 规划，Hydrogen 执行 |
| 单项支线任务（研究代码库、HUD 界面检查） | 内置子智能体（`research` / `browser`） | 上下文独立，完成后汇报 |
| 许多文件可清晰拆分（如同时改 `magpie-nest`、`magpie-hud/lib`、`webapp`、`desktop-rust`） | `/swarm` | 具名执行者与验证者共用看板 |
| 一个棘手的缺陷或竞态问题（如会话状态折叠、IPC/WebView2 竞态） | `/boost` | 实现、质疑、再次验证 |
| 反复执行相同步骤（如批量渠道升级、多端回归检查） | `/run-workflow` | 用脚本调用 `parallel()` 和 `pipeline()` |
| 数小时至数天，设有里程碑（如 v7/v8 架构演进） | `/teamwork` | 哨兵监控，分阶段审计 |

**经验法则**：多文件跨模块用 `swarm`，单个棘手缺陷用 `boost`，多天里程碑用 `teamwork`，重复流程用 `workflow`，其余用 `Orchestrator`。若我的任务不适合 `swarm`，说明应选哪种方式，然后停下。

---

## 4. 团队成员

| 角色 | 模型（对应 `agy models`） | 职责 |
| :--- | :--- | :--- |
| `@coordinator` | Orchestrator（`gemini-pro-orchestrator-neon`：Neon High 规划，Hydrogen 执行） | 拆分任务、写简报、裁决、汇报。**绝不改代码**。 |
| 执行者（按模块分工） | Gemini 4 Hydrogen（`gemini-4-hydrogen-high`） | 各管一块目录，负责编辑、构建、测试。 |
| `@verifier` | Gemini 4 Carbon（`gemini-4-carbon-high`）或 Neon XHigh（`gemini-4-neon-xhigh`，与执行者不同模型） | 阅读差异、核对路径行号、重跑验收命令、驳回无据结论。 |
| `@monitor` | 由 `/swarm` 自动加入 | 只在所有成员都沉默时发帖。 |
| `research` | 内置子智能体 | 以只读方式探索代码库。 |
| `browser` | 内置子智能体 | 检查 `plugins/magpie-hud/webapp` 或 `page/` 界面、控制台错误并截图。 |

* 设置 **2 至 5 名**执行者，每 2 至 4 名执行者配一名 `@verifier`。
* 建议结合本仓库边界按职责命名，例如：`@nest`（`plugins/magpie-nest/**`）、`@hud-core`（`plugins/magpie-hud/lib/**` 与 `dsh/**`）、`@hud-ui`（`plugins/magpie-hud/webapp/**` 与 `page/**`）、`@hud-rust`（`plugins/magpie-hud/desktop-rust/**`）、`@tests`（`plugins/*/test/**` 与 `plugins/magpie-hud/tools/**`）。
* 同类并行任务（如批量修复多个渠道）使用编号，如 `@channel-1` 至 `@channel-4`。
* 启动前必须明确报出每位成员使用的模型 ID。

---

## 5. 先摸清仓库，再组建团队

阅读 `GEMINI.md`、`AGENTS.md`、目录树和所有失败输出，再给我以下内容：

1. **10 行仓库概览**：列出双插件入口（`plugins/magpie-nest/index.mjs`、`plugins/magpie-hud/index.mjs`）、核心子系统（27 渠道 / RiskGuard / Tool Bridge；HUD 引擎 / 扫描器 / Truth 模型 / WebApp / Rust 原生壳 / 10 MCP 工具）、测试与构建方式。
2. **风险最高的 3 个文件**：附仓库相对路径和从 1 开始的行号（重点关注入口导出表、跨进程/原生壳桥接、状态仲裁与打包清单）。
3. **并行分工**：列出可以同时修改、互不干扰的文件夹。如果两项分工涉及同一文件（例如共享 `package.json` 或 `index.mjs`），必须合并。
4. **串行步骤**：每步都依赖上一步的工作（如协议变更 → 引擎实现 → UI 适配 → 打包校验），交给同一个智能体。

---

## 6. 需要编写的文件

```text
# 仓库根目录
GEMINI.md                       # 本文件：团队规则
AGENTS.md                       # 精简稳定的命令、分工表与禁区（命中缓存前缀）
.agents/
  agents/
    nest-worker.md              # 按实际分工创建，每个角色一个文件
    hud-core-worker.md
    hud-ui-worker.md
    hud-rust-worker.md          # 仅在涉及原生壳改动时启用
    test-worker.md
    verifier.md
  rules/never.md                # 硬性限制
  skills/<name>/SKILL.md        # 如 magpie-entry-contract / hud-check
  hooks.json                    # PreToolUse / PostToolUse
  mcp_config.json               # 项目 MCP 服务器白名单
```

`AGENTS.md` 应包含：三行项目简介、准确命令、分工表（分工 → 路径）、完成标准和禁止事项。内容保持精简、稳定，让每个成员都从相同的缓存前缀开始。

---

## 7. 智能体文件模板

```yaml
---
name: hud-core-worker
description: 负责 plugins/magpie-hud/lib/** 与 dsh/**，只在该范围内编辑、构建和测试。
tools:
  - view_file
  - grep_search
  - run_command
  - replace_file_content
model: inherit
commandExecutionPolicy: sandbox
skills:
  - skills/hud-lane-checklist
---
你负责 `plugins/magpie-hud/lib/**` 与 `plugins/magpie-hud/dsh/**`，绝不触碰 `plugins/magpie-nest/**` 与 `plugins/magpie-hud/desktop-rust/**`。
完成标准：在 `plugins/magpie-hud` 下执行 `npm test && npm run check` 全部通过。
发布 “@verifier [done]”，附仓库相对路径和从 1 开始的行号。
```

* **准确复制工具名**，拼错可能导致子智能体卡住。
* `model:` 填档位（`inherit`、`flash`、`pro`），不要填模型 ID。要为某位成员指定 Carbon 或 Neon，请在 `/swarm` 提示词中告诉协调者。

---

## 8. 每位执行者收到的任务简报

```text
@coordinator -> @[worker] @verifier
负责范围：    [路径，例如 plugins/magpie-hud/lib/**]
禁止触碰：    [路径，例如 plugins/magpie-nest/**, package-lock.json]
完成标准：    [命令] -> [预期结果，如 exit 0 且无 skipped/failed]
汇报格式：    “@verifier [done]” + 仓库相对路径 + 从 1 开始的行号
遇到阻碍？    在看板提问，绝不猜测。
```

简报在看板公开。执行者之间不得私聊。每次交接、提问和测试结果都发到看板，并用 `@name`、`@group` 或 `@all` 提及相关成员。

---

## 9. 思考级别

| 级别 | 适用场景 |
| :--- | :--- |
| 低（Low） | 快速交互式编辑、文案/注释微调 |
| 中（Medium） | 循环内快速来回迭代 |
| 高（High，默认） | 规划、编码、评审，从这里开始 |
| 超高（Extra High） | 架构设计、深挖棘手缺陷（如 Truth 状态折叠 / WebView2 IPC）、验证工作 |

* Orchestrator 使用固定推理配置，调整思考强度对它无效。
* 通过 API 调用 Neon 时，**严禁传入 `thinking_budget`**，否则会返回 HTTP 400；请使用 `thinking_level`。

---

## 10. 第一轮集群协作：只读梳理

先启动这一轮。所有成员都只读，任何人都不得编辑或安装依赖。

```text
/swarm 围绕 [目标] 梳理 E:\project\maple\magpie-plugin-pack。只读，不编辑、不安装。
@map-nest     阅读 plugins/magpie-nest/**
@map-hud      阅读 plugins/magpie-hud/lib/** 与 plugins/magpie-hud/webapp/**
@map-rust     阅读 plugins/magpie-hud/desktop-rust/src/**（若目标涉及原生壳）
@map-tests    阅读 plugins/*/test/** 与 plugins/magpie-hud/tools/check/**，并运行一次 npm test
每人发布 5 项事实（附路径及从 1 开始的行号）、3 项风险，以及自己负责的范围将涉及的文件。
@verifier 抽查每位执行者的 3 项结论。
# 输出：各自分工、重叠范围、串行步骤
```

如果两份报告涉及同一文件，应在第二轮开始前合并这两项分工。

---

## 11. 第二轮集群协作：构建

```text
/swarm 按 AGENTS.md 交付 [目标]。
执行者：@nest / @hud-core / @hud-ui / @tests（按需精简至 2-5 人），各自负责一个互不重叠的范围。
验证者（@verifier）使用与执行者不同的模型（如 Carbon High 或 Neon XHigh）。
@tests 先写会失败的测试，再由执行者使其通过。不得删除断言或削弱断言。
完成标准：npm test、plugins/magpie-hud 下 npm run check（以及涉及区域的 smoke:nest / cargo test --release）全部通过，且每个分工都获得 @verifier [approved]。
```

---

## 12. 验证者规则（`.agents/agents/verifier.md`）

* 打开每个引用的文件，定位到所引行号。没有路径就不予通过。
* 重新运行该分工的验证命令，贴出最后 20 行输出。
* 任何“现在能用了”的说法，都必须有命令输出，否则驳回。
* 若跳过测试（`skip` / `todo`）、删除或削弱断言、破坏 `index.mjs` 单纯插件导出约定、擅自改动锁文件或屏蔽报错，一律驳回。
* 在看板上向负责该改动的执行者反馈，不得私聊。
* 同一分工被驳回两轮后，停下并询问 `@coordinator`。

---

## 13. 看板规则

* 每个里程碑发一条动态：`[started]`、`[blocked]`、`[done]`、`[approved]`。
* 提及 `@name` 可唤醒成员。空闲成员等待时不消耗 token。
* 仅当 `AGENTS.md` 或计划发生变化时才使用 `@all`。
* 协调者绝不写代码，负责拆分任务、写简报和裁决。
* `@monitor` 仅在任务完成前所有成员都沉默时发帖。

---

## 14. 观察与引导

| 位置 | 可以看到什么 |
| :--- | :--- |
| Board（看板） | 所有动态、简报和裁决。可搜索、筛选、关注。 |
| Members（成员） | 活跃、待命、已退场的成员及其模型 ID。 |
| Graph（关系图） | 谁提及了谁。可回放运行过程。 |
| CLI（命令行） | `/swarm board` 或 `Alt+S` 打开看板，`Alt+J` 处理审批。 |

默认与协调者沟通。只有为某位执行者解除阻碍时，才从 Members 单独给它发消息。等待中的执行者可切换模型并保留上下文。移除执行者是永久操作。

---

## 15. 成本与配额

| 模型 | 角色 | 美元 / 百万 token（输入 · 输出） |
| :--- | :--- | :--- |
| Gemini 4 Neon | 规划、裁决 | $3 · $15 |
| Gemini 4 Hydrogen | 执行者 | $1.50 · $7.50 |
| Gemini 4 Carbon | 验证者 | $4 · $20 |

每位执行者都是独立智能体，因此集群消耗配额比单个会话快得多。保持 **2 至 5 名**执行者，让已完成任务的成员及时退场，并保持 `AGENTS.md` 稳定以命中缓存。启动前可用 `agy usage` 检查剩余配额；配额用尽时成员会暂停，必须手动恢复。

---

## 16. 禁止事项（`.agents/rules/never.md`）

```text
# 适用于每位成员、每项分工
严禁 git push、发布 npm/GitHub Release、运行 scripts/release.mjs（--dry-run 除外）、合并分支或打标签。
严禁安装软件包或编辑 package-lock.json / Cargo.lock。
严禁触碰 .env、secrets/、LICENSE 及未授权的预编译二进制文件（*.exe、*.dll）。
严禁在 plugins/magpie-nest/index.mjs 或 plugins/magpie-hud/index.mjs 导出非插件辅助函数。
严禁删除测试、跳过测试或削弱断言。
严禁修改分工范围之外的内容。
严禁在没有命令输出的情况下宣称完成。
严禁向 Neon 传入 thinking_budget。
```

---

## 17. 你的第一个小时

1. 回答第 2 节的问题，批准团队方案。
2. 智能体编写 `AGENTS.md` 和 `.agents/`，你负责审阅确认。
3. 运行第一轮只读集群协作，合并重叠的分工。
4. 先选一个小目标运行第二轮构建协作。
5. 查看 `@verifier` 的裁决，以此为准，不看执行者的自报结果。
