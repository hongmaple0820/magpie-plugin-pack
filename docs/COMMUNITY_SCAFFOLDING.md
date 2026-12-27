# 社区皮肤包、渠道适配器与 HUD 面板脚手架指南

> 零外部依赖脚手架工具：`scripts/scaffold.mjs`（支持 `npm run scaffold -- ...`）

## 1. 快速生成模板

### 1.1 声明式宠物皮肤包 (`pet-pack`)
```bash
npm run scaffold -- create --type pet-pack --id jade-magpie --name "翠羽鹊" --author "你的名字" --out-dir ./community-packs
npm run scaffold -- verify --type pet-pack --dir ./community-packs/jade-magpie
```
- 产物：`pack.json` + `README.md`
- 本地测试：复制到 `~/.magpie-agents/pet-packs/<id>/` 并在鹊楼设置页选择。

### 1.2 鹊巢渠道适配器 (`channel`)
```bash
npm run scaffold -- create --type channel --id my-provider --name "My Provider" --author "你的名字" --out-dir ./community-channels
node --test ./community-channels/my-provider/test.mjs
npm run scaffold -- verify --type channel --dir ./community-channels/my-provider
```
- 产物：`index.mjs` + `test.mjs` + `README.md`
- 契约：导出工厂函数，注册 `cfg.provider[id].models` 并提供 `auth.provider`、`auth.methods`、`auth.loader`。

### 1.3 鹊楼扩展面板 (`hud-panel`)
```bash
npm run scaffold -- create --type hud-panel --id custom-view --name "自定义视图" --author "你的名字" --out-dir ./community-panels
npm run scaffold -- verify --type hud-panel --dir ./community-panels/custom-view
```
- 产物：`manifest.json` + `panel.html` + `panel.mjs` + `README.md`

---

## 2. 安全校验清单（PR 提交前必查）

| 扩展类型 | 强制安全基线 | 校验方式 |
|---|---|---|
| **宠物皮肤包 (`pet-pack`)** | 纯几何白名单 SVG；禁止 `<script>`、`<foreignObject>`、`<style>`、`<iframe>`、`on*` 事件、`javascript:`/`data:` URI、外链 `href`/`url()` | `sanitizePackSvg()` + `scaffold verify --type pet-pack` |
| **渠道适配器 (`channel`)** | 禁止硬编码凭据/密钥、禁止 `eval` / `new Function` / `child_process`；日志与报错严禁输出 token/cookie；零第三方运行时依赖 | `scaffold verify --type channel` + `npm run smoke:nest` |
| **HUD 面板 (`hud-panel`)** | 必须声明严格 `Content-Security-Policy`；禁止内联 `<script>`、内联 `on*=` 事件、外域 CDN 脚本、`innerHTML =` 与 `document.write` | `scaffold verify --type hud-panel` |

## 3. 跨机迁移联动

通过 `pet-pack` 校验的社区皮肤包安装至 `~/.magpie-agents/pet-packs/<id>/` 后，会自动纳入鹊楼的一键跨机迁移包（设置页「导出跨机迁移包」或 `magpie-hud export --out backup.json`），在目标机器导入时会再次经由 `sanitizePackSvg()` 白名单净化。
