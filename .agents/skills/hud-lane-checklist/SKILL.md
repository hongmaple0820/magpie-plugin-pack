---
name: hud-lane-checklist
description: 检查 magpie-hud 的状态诚实性（honesty.mjs）、双轨轻量打包（packaging.mjs）与跨平台桌面壳边界。
---
# Magpie HUD 专项验收清单

在 `plugins/magpie-hud/**` 任一分工（`@hud-core`、`@hud-ui`、`@hud-rust`、`@tests`）交卷前，必须核对以下四项：

1. **状态诚实性（`tools/check/honesty.mjs`）**
   - 每条会话状态必须带有 `source.kind`，绝不允许无来源状态。
   - `source.kind === "mtime"` 的记录，`phase` 必须为 `unknown`。
   - `phase === "unknown"` 且来源为事件或注册表时，`unknown.reason` 必须使用闭集根代码（`no-truth-source`、`no-evidence`、`unread`、`tap-mismatch`、`decode`、`seq-gap`，允许冒号参数），严禁写入带空格的自然语言散文。
2. **双轨轻量打包（`tools/check/packaging.mjs`）**
   - `plugins/magpie-hud/package.json` 的 `files` 白名单必须包含 `index.mjs`、`lib`、`webapp`、`page`、`dsh`。
   - 严禁把废弃目录 `desktop/` 或任何 `*.exe`、`*.dll`、`magpie-hud-native-*` 二进制加入 `files`。
   - `npm pack` 产物 `.tgz` 总大小必须保持 `< 1 MB`，且挂载 `fzstd` 后能独立 `import('./index.mjs')` 与 `import('./lib/desktop.mjs')`。
3. **跨平台原生桌面壳（`desktop-rust/`）**
   - 产物命名需与 `lib/desktop.mjs` 的 `desktopBinary(platform, arch)` 保持一致（Windows `magpie-hud-native.exe`、macOS `magpie-hud-native-darwin-{arm64,x64}`、Linux `magpie-hud-native-linux-x64`）。
   - Linux 目标严禁引入 `tray-icon` / GTK 托盘硬依赖。
4. **必跑验收命令**
   - `npm test --workspace=plugins/magpie-hud`
   - `cd plugins/magpie-hud && npm run check`
   - 改动 `desktop-rust/**` 时：`cd plugins/magpie-hud/desktop-rust && cargo test --release && cargo build --release`
