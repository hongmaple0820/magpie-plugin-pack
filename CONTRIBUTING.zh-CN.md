# 参与开源贡献 · Magpie Plugin Pack

<p align="center">
  <a href="./CONTRIBUTING.md">English</a> · <strong>简体中文</strong> · <a href="./README.md">简体中文 README</a>
</p>

感谢你对 **鹊巢插件包（Magpie Plugin Pack：`magpie-nest` 与 `magpie-hud`）** 的关注！无论是修复 Bug、跟进上游网页协议变更、新增 AI 渠道适配、完善文档与双语翻译，还是增强桌面 HUD 体验，我们都非常欢迎你的 Issue 与 Pull Request。

---

## 1. 环境准备与本地开发

- **Node.js `>= 22`**（使用内置 `node:test`、原生 `fetch` 与 ESM）
- **Git**
- *（可选，仅在重新编译 Windows 原生桌面壳时需要）* Rust 工具链（`cargo`）或 Go 工具链（`go`）

```bash
# 1. Fork 本仓库并克隆到本地
git clone https://github.com/<你的用户名>/magpie-plugin-pack.git
cd magpie-plugin-pack

# 2. 安装 workspace 依赖（仅 magpie-hud 依赖 fzstd；magpie-nest 保持零依赖）
npm install

# 3. 跨平台运行两个插件的全部测试
npm test
```

在本地 `magpie` 中调试当前仓库源码：

```powershell
# Windows（一键添加 plugins/magpie-nest 与 plugins/magpie-hud）
.\install.ps1

# 或单独添加其中一个插件
magpie plugin add "<你的本地路径>/magpie-plugin-pack/plugins/magpie-nest"
magpie plugin add "<你的本地路径>/magpie-plugin-pack/plugins/magpie-hud"
```

```bash
# macOS / Linux
./install.sh
```

## 2. 开发与代码规范

1. **入口模块纯净**：宿主会把入口模块（`index.mjs`）导出的每一个函数都当作插件执行，所有辅助函数一律放在 `lib/` 下。
   - `plugins/magpie-nest/index.mjs` 只导出各渠道插件函数（由 `test/pack-install.test.mjs` 守卫）。
   - `plugins/magpie-hud/index.mjs` 只导出 `MagpieHudPlugin`（由 `test/entry.test.mjs` 守卫）。
2. **双插件解耦与精简依赖**：`magpie-nest` 与 `magpie-hud` 互不依赖、可独立安装发布；`magpie-nest` 保持零运行时依赖，`magpie-hud` 禁止随意引入冗余第三方包。
3. **零冲突独立命名空间**：`magpie-nest` 所有渠道统一使用 `nest-*` 前缀，渠道间零共享状态，凭据槽位完全隔离。
4. **诚实口径与风控护栏**：修改 `magpie-hud` 时严格遵守 `tools/check/honesty.mjs` 诚实不变量（对不上价的请求单列 `unpriced`，不臆造数据）；修改 `magpie-nest` 时保留 `RiskGuard v2` 防封护栏。
5. **安全与隐私**：严禁提交真实 Cookie、会话 Token、OAuth 密钥、API Key、个人本机盘符路径或真实会话记录。

## 3. 提交 PR 前全量自检

```bash
# 运行整个仓库的全部单测（跨平台）
npm test

# 分包测试与打包/诚实校验
npm --workspace=plugins/magpie-nest test
npm --workspace=plugins/magpie-hud test
npm --workspace=plugins/magpie-hud run check

# 离线渠道冒烟检查
npm run smoke:nest
```

## 4. 提交规范与新增渠道

- 使用 Conventional Commits（如 `feat(magpie-nest): ...`、`fix(magpie-hud): ...`、`docs(site): ...`、`test(magpie-nest): ...`）。
- 若向 `magpie-nest` 贡献新渠道（`plugins/magpie-nest/lib/<id>/`）：
  1. 在 `lib/<id>/` 下提供协议实现与渠道专属 `README.md`；
  2. 使用 `nest-<id>` provider id 并在 `plugins/magpie-nest/index.mjs` 导出插件函数；
  3. 同步更新 `plugins/magpie-nest/test/pack-install.test.mjs` 并补充单测/冒烟测试；
  4. 同步更新 `.github/README.md`、`.github/README.zh-CN.md`、根目录 `README.md` 与静态官网 `docs/site.js`。

## 5. 贡献许可说明

提交 Pull Request 即表示你同意你的贡献代码遵循 **[《Magpie Plugin Pack 社区许可协议 v1.0》](./LICENSE)** 发布。
