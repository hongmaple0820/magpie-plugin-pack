# CLAUDE.md — magpie-plugin-pack

本仓库遵循根目录 `AGENTS.md`（精简命令、分工边界与完成标准）及 `GEMINI.md`（多智能体团队规则）。开始前先阅读 `AGENTS.md`。

## 项目速览

- **仓库**：`E:\project\maple\magpie-plugin-pack`（Node.js >= 22 ESM，npm workspaces）
- **插件一 `plugins/magpie-nest`（鹊巢）**：27 网页/IDE 渠道，独立 `nest-*` 命名空间，零第三方运行时依赖。
- **插件二 `plugins/magpie-hud`（鹊楼）**：桌面 HUD（`webapp/`、`page/`、`lib/`、`dsh/`）、10 个 MCP 工具、`desktop-rust/`（`tao`/`wry`/WebView2 原生壳），运行时依赖仅 `fzstd`。

## 关键架构红线

1. **单职责入口导出契约**：`plugins/magpie-nest/index.mjs` 与 `plugins/magpie-hud/index.mjs` 严禁导出辅助函数（宿主会把每个导出函数当作独立插件加载执行）。
2. **零依赖 / 打包完整性**：`magpie-nest` 保持零第三方运行时依赖；`magpie-hud` 修改后必须通过 `npm run check`（`honesty.mjs` + `packaging.mjs`）。
3. **只读优先与真实输出**：改代码前先定位文件与行号；交付前必须实跑 `npm test` 与对应模块检查并贴出真实输出。
4. **严禁越权发布与改锁文件**：未经书面明确同意，禁止 `npm install`、修改 `package-lock.json`/`Cargo.lock`、`git push` 或实际发版。

## 常用验收命令

```bash
npm test
cd plugins/magpie-hud && npm test && npm run check
npm run smoke:nest
```
