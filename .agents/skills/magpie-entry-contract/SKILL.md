---
name: magpie-entry-contract
description: 检查 magpie-nest 与 magpie-hud 的入口纯插件导出契约、命名空间隔离、零依赖约束与 MCP 工具契约。
---
# Magpie 插件入口与契约检查清单

修改 `plugins/magpie-nest/**` 或 `plugins/magpie-hud/**` 并提交 `@verifier [done]` 前，逐项核对：

1. **纯插件导出约束**
   - `plugins/magpie-hud/index.mjs` 只能导出唯一的插件函数 `MagpieHudPlugin`。
   - `plugins/magpie-nest/index.mjs` 只能导出各渠道的插件函数（当前 27 个 `*Plugin`），严禁导出任何辅助函数、类型或常量——Magpie 宿主会把入口导出的每个函数当作独立插件执行。
2. **命名空间与故障隔离（`magpie-nest`）**
   - 每个渠道 ID 必须使用独立 `nest-*` 前缀，避免与社区插件冲突。
   - 中国版与国际版（如 `qwen`/`qwen-ai`、`glm`/`zai-web`、`qoder`/`qoder-cn`、`trae-cn`/`trae-global`、`workbuddy`/`workbuddy-ai`、`autoclaw`/`autoclaw-cn`）作为独立账号与 ID 维护，不可混用。
   - 保持 `plugins/magpie-nest/package.json` **零第三方运行时依赖**（无 `dependencies` 字段或为空）。
3. **10 个 MCP 工具契约（`magpie-hud`）**
   - 确认 `list_sessions`、`send_message`、`start_session`、`get_message`、`list_quotas`、`get_usage_summary`、`update_hud_settings`、`get_reset_radar`、`get_ai_briefing`、`get_free_token_deals` 的名称、参数结构与返回值向后兼容，且 `test/tools-contract.test.mjs` 通过。
4. **验证命令**
   - `npm test`
   - `npm run smoke:nest`（涉及 `magpie-nest` 时）
