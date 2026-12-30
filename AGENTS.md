# AGENTS.md — magpie-plugin-pack

`magpie-plugin-pack` 是双插件 npm workspaces 仓库（Node.js >= 22 ESM），包含鹊巢 `plugins/magpie-nest`（27 网页/IDE 渠道 + RiskGuard v2 + Tool Bridge，零第三方运行时依赖）与鹊楼 `plugins/magpie-hud`（桌面 HUD、105+ Agent 检测、27 会话扫描器、10 个 MCP 工具、Vanilla WebApp 与 Rust/WebView2 原生壳）。
详细团队协作与 `/swarm` 规范见根目录 `GEMINI.md`。本文件保持精简稳定以命中所有智能体的共享缓存前缀。

## 准确命令

- 全量测试（根目录）：`npm test`（`node scripts/test-all.mjs`）
- `magpie-hud` 单测与契约检查：`cd plugins/magpie-hud && npm test && npm run check`
- `magpie-hud` 冒烟：`cd plugins/magpie-hud && npm run smoke:hud`
- `magpie-nest` 单测与渠道冒烟：`cd plugins/magpie-nest && npm test` / 根目录 `npm run smoke:nest`
- Rust 原生壳测试与构建（仅改动 `desktop-rust/**` 时）：`cd plugins/magpie-hud/desktop-rust && cargo test --release && cargo build --release`
- 离线打包预演（只读预检）：`npm run release:dry`

## 分工表（Lane -> 路径）

| 角色 / 分工 | 负责路径 | 验证命令 |
|---|---|---|
| `@nest` (`nest-worker`) | `plugins/magpie-nest/**` | `cd plugins/magpie-nest && npm test` + `npm run smoke:nest` |
| `@hud-core` (`hud-core-worker`) | `plugins/magpie-hud/lib/**`, `plugins/magpie-hud/dsh/**` | `cd plugins/magpie-hud && npm test && npm run check` |
| `@hud-ui` (`hud-ui-worker`) | `plugins/magpie-hud/webapp/**`, `plugins/magpie-hud/page/**` | `cd plugins/magpie-hud && npm test && npm run check` |
| `@hud-rust` (`hud-rust-worker`) | `plugins/magpie-hud/desktop-rust/src/**` | `cd plugins/magpie-hud/desktop-rust && cargo test --release && cargo build --release` |
| `@tests` (`test-worker`) | `plugins/*/test/**`, `plugins/magpie-hud/tools/**`, `scripts/release.test.mjs` | `npm test` + `cd plugins/magpie-hud && npm run check` |
| `@verifier` (`verifier`) | 全仓库只读评审与重跑验收 | 逐项核对路径/行号并重跑对应验收命令 |

## 完成标准

1. `npm test` 与 `plugins/magpie-hud` 下 `npm run check` 全部通过（涉及区域追加 `smoke:nest` / `cargo test --release`）。
2. 使用不同模型的 `@verifier` 签字确认 `[approved]`。
3. 每条结论附带仓库相对路径、从 1 开始的行号及真实命令输出。

## 禁止事项（详见 `.agents/rules/never.md`）

- 严禁 `git push`、发布 npm / GitHub Release、执行 `scripts/release.mjs`（`--dry-run` 除外）、合并或打标签。
- 严禁安装依赖或修改 `package-lock.json` / `Cargo.lock`。
- 严禁在 `plugins/magpie-nest/index.mjs` 或 `plugins/magpie-hud/index.mjs` 导出非插件辅助函数。
- 严禁触碰 `.env`、`secrets/`、`LICENSE` 及未授权预编译二进制（`*.exe`、`*.dll`）。
- 严禁跳过测试、删除/削弱断言，或在无命令输出时宣称完成。
