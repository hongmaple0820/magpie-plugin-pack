## 变更摘要 / Summary

<!-- 请简述本次 PR 解决的问题或新增的能力 / Briefly describe what this PR changes and why -->

- 涉及范围 / Affected scope:
  - [ ] `plugins/magpie-nest`（27 渠道网页版 / IDE AI 插件合订包）
  - [ ] `plugins/magpie-hud`（桌面 HUD 面板 / 原生壳 / 10 个 MCP 工具）
  - [ ] 根目录文档 / 静态官网（`docs/` / `README.md` / `.github/`）
  - [ ] CI 工作流 / 安装脚本（`.github/workflows/` / `install.*`）

## 关联 Issue / Related Issue

Closes #

## 验证与自测 / Verification

<!-- 请粘贴你运行过的测试命令与通过结果 -->

- [ ] `npm test` 全部通过
- [ ] 如涉及 `magpie-hud`：`npm --workspace=plugins/magpie-hud run check` 通过
- [ ] 如涉及 `magpie-nest`：`npm run smoke:nest` 通过且入口仅导出插件函数
- [ ] 未包含真实 Cookie、Token、密钥或个人本机路径
