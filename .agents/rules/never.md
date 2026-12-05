# 硬性禁止事项（适用于每位成员、每项分工）

1. **严禁外部发布与远端变更**：禁止执行 `git push`、`npm publish`、GitHub Release、运行 `scripts/release.mjs`（`--dry-run` 除外）、合并分支或创建/推送 Git 标签。
2. **严禁擅自装包与改锁文件**：未经人类明确书面同意，禁止安装/卸载/升级依赖，禁止修改 `package-lock.json` 或 `plugins/magpie-hud/desktop-rust/Cargo.lock`。
3. **严禁触碰敏感与受保护资产**：禁止读取、修改或提交 `.env`、`secrets/`、`LICENSE`、预编译原生二进制（`*.exe`、`*.dll`、`magpie-hud-native-*`），以及未经授权的 `plugins/magpie-hud/corpus/*.log` 与基准快照。
4. **严禁破坏插件入口导出契约**：`plugins/magpie-nest/index.mjs` 与 `plugins/magpie-hud/index.mjs` **只能导出插件函数**；严禁从入口文件导出辅助函数、常量或内部工具。
5. **严禁破坏测试完整性**：严禁删除已有测试、添加 `skip` / `todo` 绕过失败、削弱断言、新增无依据的报错屏蔽或放宽 `honesty.mjs` / `packaging.mjs` 契约检查。
6. **严禁越界修改**：每位执行者只能在任务简报与 `AGENTS.md` 指定的路径范围内修改文件；发现需要跨分工改动的共享文件时，必须在看板向 `@coordinator` 报告，绝不私自修改。
7. **严禁无据宣称完成**：任何 `[done]` 或“已修复/能用了”的声明，必须附带仓库相对路径、从 1 开始的行号以及对应验收命令的真实终端输出。
8. **严禁向 Neon 传入 `thinking_budget`**：通过 API 调用 Gemini 4 Neon 时必须使用 `thinking_level`，严禁传入 `thinking_budget`（会返回 HTTP 400）。
