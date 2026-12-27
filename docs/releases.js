/* Magpie Plugin Pack release data — single source for the Roadmap & Changelog sections.
   Mirrors ROADMAP.md and CHANGELOG.md in the repository root, and `version` mirrors package.json.
   Update all three together; scripts/site-check.mjs fails the build when they drift. */
window.MAGPIE_RELEASES = {
  version: '0.5.1',
  updated: '2026-12-24',
  roadmap: [
    {
      id: 'now',
      status: 'now',
      titleZh: '正在进行',
      titleEn: 'Now',
      scopeZh: 'v0.5.x · 主线',
      scopeEn: 'v0.5.x · mainline',
      items: [
        {
          zh: '更多 Agent 宿主与多端协作回执：跟随主流 AI 编程宿主扩展协议与网页渠道改版持续补齐适配，并深化与鹊枢 X（Magpie Hub X）的移动端灵动岛、穿戴端与跨设备协作回执体验。',
          en: 'More Agent Host Integrations & Multi-Device Receipts: keep up with mainstream AI coding host protocols and web-channel changes while deepening multi-device collaboration receipts with Magpie Hub X across mobile dynamic islands and wearables.'
        }
      ]
    },
    {
      id: 'next',
      status: 'next',
      titleZh: '下一步',
      titleEn: 'Next',
      scopeZh: 'v0.5.2 / v0.6',
      scopeEn: 'v0.5.2 / v0.6',
      items: [
        {
          zh: '双插件发布看板：在官网集中呈现 magpie-nest 与 magpie-hud 的历史版本、离线整包、独立安装包与 Ed25519 / SHA-256 校验值。',
          en: 'A unified release dashboard on the site displaying historical versions, offline bundles, standalone installers, and Ed25519 / SHA-256 checksums for both magpie-nest and magpie-hud.'
        },
        {
          zh: '官方 Ed25519 公钥固定与轮换演练：在客户端内置正式发布公钥（DEFAULT_RELEASE_PUBLIC_KEYS），补齐密钥轮换与应急吊销操作手册。',
          en: 'Pin official Ed25519 release public keys (DEFAULT_RELEASE_PUBLIC_KEYS) in the client with documented key-rotation and revocation drills.'
        },
        {
          zh: '社区皮肤包与扩展精选库：基于 scripts/scaffold.mjs 安全校验门禁建立社区声明式宠物皮肤包、渠道适配器与 HUD 面板示例库。',
          en: 'A curated community gallery of declarative pet packs, channel adapters and HUD panels verified through scripts/scaffold.mjs.'
        }
      ]
    },
    {
      id: 'later',
      status: 'later',
      titleZh: '更远规划',
      titleEn: 'Later',
      scopeZh: 'v0.6+',
      scopeEn: 'v0.6+',
      items: [
        {
          zh: '多机只读状态镜像与会话导出：面向团队或双机开发的局域网/中继只读状态镜像与脱敏协作回执导出。',
          en: 'Local or relayed read-only status mirroring and redacted session/receipt export for multi-machine and team workflows.'
        },
        {
          zh: '社区 PR 自动沙箱门禁：为社区提交的渠道适配器与皮肤包提供自动化契约与安全扫描工作流。',
          en: 'Automated PR sandbox verification workflows for community-contributed channel adapters and pet packs.'
        }
      ]
    }
  ],
  changelog: [
    {
      version: '0.5.1',
      date: '2026-12-24',
      current: true,
      itemsZh: [
        '**修复 Release `SHA256SUMS.txt` 并发覆盖并升级全量工作流至 Node 24 Actions（`.github/workflows/{hud-standalone,hud-native,test,pages,deploy-cloudflare-pages}.yml`、`scripts/build-standalone.mjs`、`scripts/dual-deploy-gate.mjs`）**：`hud-standalone.yml` 改为输出独立校验文件 `SHA256SUMS-standalone.txt`（`writeSha256Sums` 支持可选 `filename` 参数），彻底避免与 `hud-native.yml` 的 `SHA256SUMS.txt` 在同 Tag 并发发版时互相覆盖，保证轻量 npm 版 `magpie-hud` 运行时按需下载与 `release.mjs` 资产核验始终可读全量原生二进制校验；同步将全部 5 份 GitHub Actions 工作流升级至 Node 24 原生版本（`actions/checkout@v7`、`actions/setup-node@v7`、`actions/upload-artifact@v7`、`actions/download-artifact@v8`、`actions/configure-pages@v6`、`actions/upload-pages-artifact@v5`、`actions/deploy-pages@v5`、`cloudflare/wrangler-action@v4`、`softprops/action-gh-release@v3`），消除 Node 20 弃用注解。',
        '**全站强化「求 Star」引导（官网 + 四份 README + 两个插件 README + 平台清单文案）**：官网新增 5 处高对比赭褐色 Star 入口——顶栏 `#headerStar`、首屏主按钮 `#heroStar`、首屏求助条 `#starCallout`（含 10 分钟缓存、失败静默隐藏的真实 Star 数 `data-star-count`，只读 GitHub 公开 API，绝不编造）、社区章节 `#starCommunity` 与页脚 `.footer-star`；四份 README 顶部徽章区新增动态 `img.shields.io/github/stars` 徽章与「Star us on GitHub」号召，文末 `## ⭐ Star History` 补上号召链接与 Star 徽章；`plugins/magpie-hud/README.md` 与 `plugins/magpie-nest/README.md` 顶部增加 Star 引导；`catalog/source.json` 的 `pack.star.message` 措辞强化并同步到 4 个平台清单与双语 `catalog/LISTING*.md`；开源规范升至 **v2.14**（§8 新增「求 Star 引导必须醒目」），新增 `scripts/star-gate.mjs` 与 8 条负向测试并接入 `site-check`（扩至 40 项）。',
        '**HUD 站点卡片移除 npm 周下载展示，部署脚本补全同步 / 门禁预检（`plugins/magpie-hud/lib/site-stats.mjs`、`plugins/magpie-hud/webapp/app/view-overview.mjs`、`plugins/magpie-hud/test/site-stats.test.mjs`、`scripts/deploy-site.mjs`、`scripts/dual-deploy-gate.mjs`、`.github/workflows/pages.yml`、`.github/workflows/deploy-cloudflare-pages.yml`、开源规范 v2.15）**：npm 下载量口径易失真且与仓库实际发布状态容易不一致，`lib/site-stats.mjs` 不再请求 `api.npmjs.org` 并删除 npm 聚合字段，总览卡片只保留自建访问统计（`PV · UV · 在线 / 今日`）与 GitHub `Stars / Forks / Open issues`（GitHub 公开 API，失败只降级该路显示 `—`）；`docs:sync` 同步更新 `docs/receipt/api.mjs`；双托管工作流 `paths` 补齐 `scripts/**`、`catalog/source.json`、插件 README 与 `.github/README*.md`，`deploy-site.mjs` 实发前先执行 4 个同步脚本 + `site:check`（`--dry-run` 零动作），`dual-deploy` 门禁与负向测试校验这些路径与预检调用；开源规范升至 **v2.15**。',
        '**HUD 站点数据改为 Vercount + 自建 Worker 双源分工（`docs/index.html`、`plugins/magpie-hud/lib/site-stats.mjs`、`plugins/magpie-hud/webapp/app/view-overview.mjs`、`plugins/magpie-hud/webapp/shared/api.mjs`、`plugins/magpie-hud/test/site-stats.test.mjs`、`scripts/site-check.mjs`、开源规范 v2.16）**：两套计数源都保留、各司其职——官网 `<head>` 挂 `https://events.vercount.one/js` 产生真实计数，HUD 服务端只读 `https://events.vercount.one/api/v2/log?url=<主站 URL>` 的 `site_pv` / `site_uv` 作为 **PV / UV**；**在线人数与「今日」**仍由自建共享 Worker（`stats.hongmaple.top`）提供；GitHub `Stars / Forks / Open issues` 不变。前端脚注如实标注「PV/UV：Vercount · 在线/今日：自建 Worker（无 Cookie）」，三路各自 TTL 缓存 + 单飞 + 超时 + 逐路降级，任一源失败只让对应格显示 `—`，绝不编造数字；`site-check` 与规范放开并限定唯一允许的外域计数脚本 `events.vercount.one/js`，其余第三方统计 SDK 仍禁止。'
      ],
      itemsEn: [
        '**Isolated standalone Release checksums (`SHA256SUMS-standalone.txt`) and upgraded all workflows to Node 24 Actions (`.github/workflows/{hud-standalone,hud-native,test,pages,deploy-cloudflare-pages}.yml`, `scripts/build-standalone.mjs`, `scripts/dual-deploy-gate.mjs`)**: `hud-standalone.yml` now writes `SHA256SUMS-standalone.txt` via the new optional `filename` parameter on `writeSha256Sums`, eliminating the concurrent race where standalone uploads overwrote `hud-native.yml`\'s `SHA256SUMS.txt` and broke runtime native-binary verification and `release.mjs` asset checks; upgraded all 5 GitHub Actions workflows to Node 24 native releases (`actions/checkout@v7`, `actions/setup-node@v7`, `actions/upload-artifact@v7`, `actions/download-artifact@v8`, `actions/configure-pages@v6`, `actions/upload-pages-artifact@v5`, `actions/deploy-pages@v5`, `cloudflare/wrangler-action@v4`, `softprops/action-gh-release@v3`), clearing all Node 20 deprecation annotations.',
        '**Made the Star call-to-action prominent everywhere (website + four READMEs + both plugin READMEs + marketplace copy)**: the site now has five high-contrast warm-coloured Star entries — header `#headerStar`, hero primary button `#heroStar`, hero callout `#starCallout` (with a real Star count cached for 10 minutes and silently hidden on failure via `data-star-count`, read-only from GitHub\'s public API and never fabricated), community `#starCommunity` and footer `.footer-star`. All four READMEs gained a live `img.shields.io/github/stars` badge and "Star us on GitHub" call-out in the top badge area, and their bottom `## ⭐ Star History` sections now include a call-to-action link and badge; `plugins/magpie-hud/README.md` and `plugins/magpie-nest/README.md` gained a short top Star banner; `catalog/source.json`\'s `pack.star.message` was strengthened and synced to the four platform manifests and bilingual `catalog/LISTING*.md`; Open Source Guidelines bumped to **v2.14** (§8 "prominent Star call-to-action required"), with new `scripts/star-gate.mjs` plus 8 negative tests wired into `site-check` (now 40 checks).',
        '**Removed the npm weekly-download tile from the HUD site card and added sync/check preflight to the deploy script (`plugins/magpie-hud/lib/site-stats.mjs`, `plugins/magpie-hud/webapp/app/view-overview.mjs`, `plugins/magpie-hud/test/site-stats.test.mjs`, `scripts/deploy-site.mjs`, `scripts/dual-deploy-gate.mjs`, `.github/workflows/pages.yml`, `.github/workflows/deploy-cloudflare-pages.yml`, Open Source Guidelines v2.15)**: npm download figures are easy to misread and drift from what is actually published, so `lib/site-stats.mjs` no longer calls `api.npmjs.org` and drops the npm aggregate entirely; the overview card keeps only the self-hosted traffic cells (`PV · UV · Online / Today`) and GitHub `Stars / Forks / Open issues` (public GitHub API, failing routes degrade to `—`). `docs:sync` refreshes `docs/receipt/api.mjs`. Both deploy workflows now watch `scripts/**`, `catalog/source.json`, plugin READMEs and `.github/README*.md`, and `deploy-site.mjs` runs the four sync scripts plus `site:check` before deploying (`--dry-run` stays side-effect free); the `dual-deploy` gate and its negative tests enforce these paths and the preflight call. Open Source Guidelines bumped to **v2.15**.',
        '**Split HUD site stats across Vercount and the self-hosted Worker (`docs/index.html`, `plugins/magpie-hud/lib/site-stats.mjs`, `plugins/magpie-hud/webapp/app/view-overview.mjs`, `plugins/magpie-hud/webapp/shared/api.mjs`, `plugins/magpie-hud/test/site-stats.test.mjs`, `scripts/site-check.mjs`, Open Source Guidelines v2.16)**: both counting sources are kept and assigned distinct roles — the website loads `https://events.vercount.one/js` in `<head>` to produce real counts, and the HUD server reads `https://events.vercount.one/api/v2/log?url=<site URL>` (`site_pv` / `site_uv`) for **PV / UV**; **online visitors and "Today"** continue to come from the self-hosted shared Worker (`stats.hongmaple.top`); GitHub `Stars / Forks / Open issues` are unchanged. The card footnote honestly discloses "PV/UV: Vercount · Online/Today: self-hosted Worker (no cookies)"; all three sources use per-source TTL caching, single-flight, timeout and per-route degradation, so a failing source renders `—` for only its own cells and no figure is ever fabricated. `site-check` and the guidelines now allow exactly one external counter script (`events.vercount.one/js`) while still forbidding all other third-party analytics SDKs.'
      ]
    },
    {
      version: '0.5.0',
      date: '2026-12-23',
      itemsZh: [
        '**接入自建多站点共享计数 Worker，HUD 站点卡片改为四格 PV · UV · 在线 / 今日 + GitHub Star（`docs/site.js`、`plugins/magpie-hud/lib/site-stats.mjs`、`plugins/magpie-hud/webapp/app/view-overview.mjs`、`plugins/magpie-hud/webapp/app.css`、共享 Worker `stats-worker/src/index.js`）**：官网 `#feedback` 只保留留言板，原统计面板、`docs/stats-snapshot.js` 与 `npm run stats:sync` 已移除；访问统计改为复用自建多站点共享计数 Worker（`https://stats.hongmaple.top`，一个 Worker + 一个 KV 给多个项目分账，**不另建 Worker、不接第三方计数脚本**，上一轮自建的 `workers/site-stats/` 已退役）。共享 Worker 的 `SITES` 白名单新增 `magpie-plugin-pack`（允许来源：`magpie-plugin-pack.hongmaple.top`、`magpie-plugin-pack.pages.dev`、`hongmaple0820.github.io`）；官网 `docs/site.js` 声明 `TELEMETRY_API` / `TELEMETRY_SITE`，`GET /api/stats?site=magpie-plugin-pack` 纯读、`POST /api/hit?site=magpie-plugin-pack`（body `{ vid }`）才计数，超时 12s，校验 `r.ok` / `j.ok === true` / `j.site === TELEMETRY_SITE`，四道防污染闸（本地预览只读、`document.prerendering`、`navigator.webdriver`、`sessionStorage` 同会话只 hit 一次 + 60s 缓存）、`POST` 失败退化一次纯 `GET`、快照带 `heartbeat` 时定时 `POST /api/ping` 续在线。鹊楼 `lib/site-stats.mjs` 只读 `/api/stats?site=magpie-plugin-pack`（访问统计 60s TTL、GitHub / npm 10 分钟 TTL、单飞、12s 超时、逐路降级，`site` 不匹配或 `ok !== true` 一律判失败），总览「站点数据」卡片首屏四格：第一行 `PV · UV · 在线`（在线带指示灯，0 人时 `data-online="idle"` 置灰停动画，`onlineCapped` 显示 `1000+`），第二行「今日」（取 `todayUv`），另列 GitHub Stars / Forks / Open issues 与 npm 周下载，数字 `tabular-nums`，状态 `loading → ready | offline`，脚注「自建聚合计数 · 无 Cookie · 不采集个人信息」；`GET /api/site-stats` 供前端读取，`MAGPIE_HUD_OFFLINE=1` 离线零请求。开源规范升至 **v2.12**（§12 改为共享计数 Worker 口径），`scripts/site-check.mjs` 同步校验共享 Worker 契约、禁用第三方统计脚本并确认不再存在自建第二套 Worker；`plugins/magpie-hud/test/site-stats.test.mjs` 更新为 12 项。',
        '**顶部导航折叠与自适应重构（`docs/index.html`、`docs/site.js`、`docs/site.css`）**：14 个章节入口不再挤成一行——顶栏只保留 5 个高频直链（概览 / 双插件 / 渠道 / 安装 / 文档），其余 9 个收进「更多」下拉（含章节编号、`aria-haspopup` / `aria-expanded` 同步、点外部或 `Esc` 关闭、点条目后自动收起）；`≤1120px` 断点整体收起平铺导航、显示汉堡按钮，右侧滑出抽屉一次列全 01–14 全部章节（`role="dialog"` + `aria-modal`、遮罩点击 / 关闭按钮 / `Esc` 关闭、锁背景滚动、关窗焦点回到汉堡）；**移除原先 `overflow-x: auto` 的横向滚动方案**——滚动条会把后面的入口藏起来，等同于「菜单看不到」，现在任何宽度都不会横向溢出，`≤640px` 时标题自动省略把空间让给按钮；抽屉内容从 `#siteNav` 克隆并按章节编号重排，菜单保持单一数据源（切换中英文时抽屉标签自动跟随）；下拉与命令面板互斥，避免两层遮罩与层级（95 vs 90）打架；新增 `scripts/nav-gate.mjs` 与 7 条负向测试，`site-check` 扩至 **39 项**。',
        '**全局搜索升级为命令面板（`docs/index.html`、`docs/site.js`、`docs/site.css`）**：顶栏新增常驻搜索入口，`Ctrl/⌘+K` 与 `/` 在页面**任意位置**直接唤起命令面板（不再把页面滚回首屏），`Esc` / 点击遮罩 / 关闭按钮退出并锁定背景滚动；索引在原有渠道、FAQ、更新日志、路线图、教程、文档之外新增**章节锚点**（搜「安装 / 许可证 / 赞助」直接跳到对应章节并高亮）与**插件包**（搜包名或“干什么”可命中包简介、标签与亮点），结果带类别标签、命中条数与空结果建议；首屏大搜索框与命令面板共用同一份索引（`SEARCH_SCOPES`），并支持 `?search=关键词` 可分享深链；`site-check` 的全站检索门禁同步覆盖命令面板、索引类别与快捷键。',
        '**插件面板开机加载动画与骨架屏（`webapp/boot.mjs`、`webapp/app.html`、`webapp/app.css`、`page/boot-veil.js`）**：鹊楼主控制台与 `#focus=agents|usage|settings` 三个槽位面板启动时先展示**不少于 5 秒**的品牌开机动画（五段真实阶段文案 + 进度条 + 三层环绕轨道 + 品牌标记），支持点击「跳过动画」或按 `Escape` 提前结束；数据未就绪时进度封顶 `96%`、不假装完成，退场 `460ms` 淡出后无缝交接骨架屏（4 个 KPI + 2 个面板占位 + 扫光），数据返回由 `bootReady()` 收尾，`HARD_CAP_MS=9000` 硬上限兜底，后台标签页另有 `setTimeout` 兜底防 rAF 节流卡死；HUD 常驻悬浮条与桌宠不做遮挡，改为 `data-state="loading"` / `:empty` 呼吸占位；`page/*.html` 四个跳转入口加极简遮罩避免先闪白；全部尊重 `prefers-reduced-motion` 与 `?anim=0`，`boot-guard.js` 空壳兜底超时同步放宽到 10 秒以免误报。',
        '**官网赞助页与顶部赞助商横幅（`docs/index.html`、`docs/site.js`、`docs/site.css`、四份 README）**：新增 `#sponsor`「赞助与伙伴」独立章节（第 14 节，进入导航与页脚编号），含当前赞助商 OpenDesign Router 的真实使用场景与三条价值点、`rel="sponsored noopener noreferrer"` 推广链接、**不增加用户费用的透明披露段落**、公开的「我们怎么选伙伴」三条原则与「成为赞助商」入口；顶部新增可关闭轮播横幅（`PARTNER` 身份标签 + 赞助商推荐 / 成为赞助商两条内容 + 上一条 / 下一条 / 关闭），关闭状态写入 `localStorage`、`prefers-reduced-motion` 下不自动轮播、悬停与聚焦暂停；四份 README 各加一条克制的赞助推荐并明确标注「赞助链接 / sponsored link」；开源规范升至 **v2.10** 新增 §14「赞助与商业推荐披露」，`site-check` 扩至 **38 项**并新增 `scripts/sponsor-gate.mjs` 与 7 条负向测试。',
        '**双托管入口统一与官网页脚防失联**：新增 `docs/site-links.js` 作为 GitHub Pages 镜像（`https://hongmaple0820.github.io/magpie-plugin-pack/`）与 Cloudflare 自定义域名主站（`https://magpie-plugin-pack.hongmaple.top/`）的唯一数据源；官网页脚同时展示两个入口（静态 URL 兜底 + 脚本覆盖），四份 README 与 `docs/RELEASE.md` 同步写明双入口，`site-check` 新增 1 项门禁及负向测试；开源规范升至 **v2.9** 并 §13 约定双入口防失联，修正自定义域名改用 REST API 绑定与自动创建 DNS CNAME。',
        '**Cloudflare Pages 首次部署幂等创建项目**：`deploy-cloudflare-pages.yml` 在部署前通过 Cloudflare REST API 检查 `magpie-plugin-pack` 项目，不存在则以 `production_branch=main` 创建，已存在则复用，修复首次部署 `Project not found (8000007)`。',
        '**Cloudflare Secrets 支持从终端环境变量读取**：`scripts/setup-secrets.mjs` 优先读取当前终端 `CLOUDFLARE_API_TOKEN`（不回显、不出现在 argv / JSON 输出），未设置时仍走隐藏输入；账号 ID 支持 `CLOUDFLARE_ACCOUNT_ID` 或 `--account-id`，并纳入 `dual-deploy` 门禁与负向测试。',
        '**npm 周下载改为双插件汇总，双托管部署脚本统一固定版本 Wrangler（`plugins/magpie-hud/lib/site-stats.mjs`、`plugins/magpie-hud/webapp/app/view-overview.mjs`、`plugins/magpie-hud/test/site-stats.test.mjs`、`scripts/deploy-site.mjs`、`scripts/dual-deploy-gate.mjs`、开源规范 v2.13）**：HUD 站点卡片的 npm 周下载不再查询 `private: true` 的根包 `magpie-plugin-pack`，改为并行读取两个 publishable 插件包 `magpie-hud` 与 `magpie-nest` 的官方 `last-week` 端点后汇总合计并保留分项明细（悬停可见 `magpie-hud + magpie-nest` 拆分），任一包失败按整路降级显示 `—`，绝不拿半份总数冒充总量；`scripts/deploy-site.mjs` 的 Cloudflare 通道改用固定版本 `npx --yes wrangler@4.160.0 pages deploy … --branch main --commit-dirty=true`，不再依赖本机 `cf` CLI（`cf` v0.15 无 `pages deploy`），并删除不存在的 `wrangler pages domain add` 命令（自定义域名由部署工作流经 Cloudflare Pages REST API 幂等绑定），`dual-deploy` 门禁与负向测试同步禁止 `cf` 与伪造域名命令；开源规范升至 **v2.13**。',
        '**鹊楼 HUD 超薄横屏、触边竖状屏与自适应刘海屏重构（`desktop-rust/src/`、`webapp/hud/`）**：桌面横屏压缩为 `40px` 超薄形态，拖触左右屏幕边缘自动变形为 `62px` 竖状屏并支持左右反向展开抽屉；全形态支持自由拖动与上下左右四边中心自动居中吸附；刘海屏升级为紧凑自适应宽度（`notchWidth: 0`）与离顶自由悬浮灵动岛；重绘 `35+` 主流 Agent 专属高辨识度品牌图标（同步至 `docs/receipt/icons.mjs`），并在横/竖态与抽屉中直显鲜明会话状态与工具阶段短标。',
        '**零宿主独立 PC 便携包、独立 CLI 与 Stdio MCP（`bin/magpie-hud.mjs`、`lib/standalone.mjs`、`lib/mcp-stdio.mjs`、`desktop-rust/src/sidecar.rs`）**：脱离 Magpie 宿主也可独立运行——Rust 原生壳内置侧车生命周期管理（自动拉起同级 `magpie-hud-server` 并随窗回收零孤儿进程），提供标准 `NDJSON` / `Content-Length` 双帧协议 Stdio MCP 服务暴露全部 10 个工具；新增 `scripts/build-standalone.mjs`、`scripts/installers/windows-magpie-hud.nsi` 与 `.github/workflows/hud-standalone.yml`，支持 Windows / macOS / Linux 便携包与安装包构建并可选内置 `magpie-hubd` 二进制。',
        '**多 Bot 工作区协作、阻塞式 Claude 审批与鹊枢 X 扫码配对（`lib/collab-hub.mjs`、`lib/claude-hooks.mjs`、`lib/hub-bridge.mjs`、`lib/qr-svg.mjs`）**：控制台新增「协作」视图与 `/api/collab/*` 路由，支持多 Bot 通讯录、项目群聊/私聊、`@Bot` / `@all` 并发派发、工作区文件树与安全附件上传、受管会话创建/分叉/删除/恢复及远端主机探测；`Claude PermissionRequest` 钩子升级为真实阻塞式审批（带单调防重应答锁 `ALREADY_ANSWERED` 与无心跳/超时 fail-open 保护）；新增零依赖 SVG 二维码生成与 `magpie-hubd` 本地桥（一键启停穿透网关、签发 `magpie://pair` 扫码配对与设备吊销）。',
        '**服务端热路径单飞防击穿与缓存提速（`lib/pageservice.mjs`、`lib/lifecycle.mjs`、`lib/network.mjs`、`lib/usage/`）**：新增按 `settings.json` stat 签名缓存的轻量 `readHostChinaMirror` 与 15 秒 `findMagpieCli` 缓存，彻底消除 `/api/network` 每次请求扫全 `PATH` 的阻塞（20 并发中位耗时提速 ~4.8×）；为 `/api/hud-snapshot` 补齐 `snapshotInflight` 单飞锁与 `snapshotEpoch` 防脏写回守卫；为 `/api/state`、`/api/quotas`、`/api/tokens` 复用序列化 `Buffer`，并为 `gateway` 账簿聚合新增文件签名缓存（新增 `test/hotpath-cache.test.mjs` 专项验证）。',
        '**双托管站点部署、Cloudflare Secrets 一键初始化与 CI-First 防线（`scripts/deploy-site.mjs`、`scripts/setup-secrets.mjs`、`scripts/release.mjs`）**：新增零依赖双托管部署工具与 `.github/workflows/deploy-cloudflare-pages.yml`（支持 GitHub Pages + Cloudflare Pages 自定义域名、默认 `cf` CLI、HTTPS 200 轮询核验与缺失 Secret 显式报错）；新增 PyNaCl SealedBox 加密写入 Secrets 工具与 `release-and-deploy.ps1/.cmd`；`release.mjs` 默认等待云端 5 平台 Rust 构建并校验 `SHA256SUMS.txt` 后再发布 npm；官网新增右下角快速回顶/直底按钮（`#quickJump`），开源规范升至 **v2.7**（§12 / §13），`site-check.mjs` 扩充至 36 项门禁。',
        '**鹊巢 (magpie-nest) 0.5.0 与全量回归验收**：`magpie-nest` 对齐 `0.5.0`（27 渠道离线巡检全部 `READY`、300/300 单测通过、零运行时依赖）；`magpie-hud` 单测增至 **347/347**、Rust 原生壳 `cargo test --release` **57/57**、轻量 npm 包体 `643 KB`（小于 `1 MB`）、80 条会话诚实性检查 0 违例。'
      ],
      itemsEn: [
        '**Adopted the shared multi-site counting Worker; HUD site card now shows four cells PV · UV · Online / Today plus GitHub Stars (`docs/site.js`, `plugins/magpie-hud/lib/site-stats.mjs`, `plugins/magpie-hud/webapp/app/view-overview.mjs`, `plugins/magpie-hud/webapp/app.css`, shared Worker `stats-worker/src/index.js`)**: the website\'s `#feedback` keeps only the guestbook; the old stats panel, `docs/stats-snapshot.js` and `npm run stats:sync` are gone. Traffic counting now reuses the self-hosted shared multi-site Worker (`https://stats.hongmaple.top` — one Worker + one KV split across projects; **no new Worker and no third-party counter script**, and the previous `workers/site-stats/` has been retired). The shared Worker\'s `SITES` allowlist gained `magpie-plugin-pack` (allowed origins: `magpie-plugin-pack.hongmaple.top`, `magpie-plugin-pack.pages.dev`, `hongmaple0820.github.io`). `docs/site.js` declares `TELEMETRY_API` / `TELEMETRY_SITE`; `GET /api/stats?site=magpie-plugin-pack` is read-only while `POST /api/hit?site=magpie-plugin-pack` (body `{ vid }`) counts, with a 12s timeout, validation of `r.ok` / `j.ok === true` / `j.site === TELEMETRY_SITE`, four anti-pollution gates (local preview read-only, `document.prerendering`, `navigator.webdriver`, one hit per tab session via `sessionStorage` plus a 60s cache), `POST` falling back to a single pure `GET`, and a `heartbeat`-driven `POST /api/ping` to keep presence alive. The HUD\'s `lib/site-stats.mjs` only reads `/api/stats?site=magpie-plugin-pack` (60s TTL for traffic, 10-minute TTL for GitHub / npm, single-flight, 12s timeout, per-source degradation; a mismatched `site` or `ok !== true` is treated as failure). The overview "Site data" card renders four cells: row one `PV · UV · Online` (with a live dot, greyed out and animation stopped via `data-online="idle"` at 0, `1000+` when `onlineCapped`), row two "Today" (`todayUv`), plus GitHub Stars / Forks / Open issues and npm weekly downloads; numbers use `tabular-nums`, the state machine is `loading → ready | offline`, and the footnote reads "self-hosted aggregate counting · no cookies · no personal data collected". `GET /api/site-stats` feeds the front end and `MAGPIE_HUD_OFFLINE=1` makes zero requests. Open Source Guidelines bumped to **v2.12** (§12 moved to the shared Worker contract); `scripts/site-check.mjs` now verifies the shared Worker contract, forbids third-party counters and asserts no second self-hosted Worker exists; `plugins/magpie-hud/test/site-stats.test.mjs` updated to 12 cases.',
        '**Collapsible header navigation and responsive overhaul (`docs/index.html`, `docs/site.js`, `docs/site.css`)**: the 14 section entries no longer fight for one row — the header keeps 5 high-traffic links (Overview / Packages / Channels / Install / Docs) and moves the other 9 into a "More" dropdown (section numbers kept, `aria-haspopup` / `aria-expanded` kept in sync, closes on outside click or `Esc` and after picking an entry). At `≤1120px` the flat nav collapses entirely and a hamburger appears, sliding in a drawer that lists all sections 01–14 (`role="dialog"` + `aria-modal`, backdrop / close button / `Esc` to dismiss, background scroll locked, focus returned to the hamburger). The old `overflow-x: auto` horizontal scroll is **gone** — a scrollbar simply hid the later entries, which users read as "the menu is gone"; nothing overflows horizontally at any width now, and below `640px` the brand ellipsises to give the buttons room. The drawer is cloned from `#siteNav` and re-sorted by section number so the menu keeps a single source of truth (drawer labels follow language switches), and the dropdown is mutually exclusive with the command palette so the two overlays (z-index 95 vs 90) never stack. Added `scripts/nav-gate.mjs` with 7 negative tests; `site-check` now runs **39 checks**.',
        '**Global search upgraded to a command palette (`docs/index.html`, `docs/site.js`, `docs/site.css`)**: the header now has a persistent search entry, and `Ctrl/⌘+K` or `/` opens the command palette from **anywhere on the page** (no more being scrolled back to the hero), with `Esc`, backdrop click or the close button to exit while the background scroll is locked. The index keeps channels, FAQ, changelog, roadmap, tutorials and docs, and adds **section anchors** (searching "install", "license" or "sponsor" jumps straight to that section and highlights it) plus **plugin packages** (searching a package name or what it does hits its summary, tags and highlights). Results show a category tag, the hit count and a suggestion when nothing matches; the hero search box and the palette share one index (`SEARCH_SCOPES`), and `?search=keyword` is a shareable deep link. The `site-check` search gate now covers the palette, the new index kinds and the shortcuts.',
        '**Plugin panel boot animation and skeleton screen (`webapp/boot.mjs`, `webapp/app.html`, `webapp/app.css`, `page/boot-veil.js`)**: the Magpie HUD console and all three `#focus=agents|usage|settings` slot panels now open with a brand splash that runs for **at least 5 seconds** (five real phase captions, progress bar, triple orbit ring, brand mark); it can be skipped by clicking "Skip animation" or pressing `Escape`. Progress caps at `96%` until data actually arrives so it never fakes completion, the splash fades out over `460ms` and hands over to a skeleton screen (4 KPI tiles + 2 panel placeholders + sweep), `bootReady()` closes it out when the first fetch settles, `HARD_CAP_MS=9000` is the hard ceiling, and a `setTimeout` fallback covers background-tab rAF throttling. The always-on HUD bar and the desktop pet never block the screen and instead use a breathing `data-state="loading"` / `:empty` placeholder; the four `page/*.html` redirect entries paint a minimal veil so the window never flashes white. Everything honours `prefers-reduced-motion` and `?anim=0`, and the `boot-guard.js` blank-shell fallback timeout moved to 10 seconds to avoid false alarms.',
        '**Site sponsorship page and top sponsor ribbon (`docs/index.html`, `docs/site.js`, `docs/site.css`, four READMEs)**: added a dedicated `#sponsor` "Sponsorship & partners" section (section 14, wired into the nav and footer numbering) with the current sponsor OpenDesign Router, its real usage scenario and three value points, a `rel="sponsored noopener noreferrer"` link, an explicit disclosure that it costs the reader nothing extra, the public "how we pick a partner" rules, and a "become a sponsor" entry. Added a dismissible rotating top ribbon (`PARTNER` label, sponsor pitch plus become-a-sponsor pitch, previous/next/dismiss controls); the dismiss state persists in `localStorage`, auto-rotation is disabled under `prefers-reduced-motion`, and hover/focus pauses it. All four READMEs gained one restrained recommendation marked as a "sponsored link". Open Source Guidelines bumped to **v2.10** with the new §14 sponsorship disclosure rules, `site-check` expanded to **38 checks**, and `scripts/sponsor-gate.mjs` ships with 7 negative tests.',
        '**Unified dual-host entries and a no-single-point-of-failure site footer**: added `docs/site-links.js` as the single source of truth for the GitHub Pages mirror (`https://hongmaple0820.github.io/magpie-plugin-pack/`) and the Cloudflare custom-domain primary site (`https://magpie-plugin-pack.hongmaple.top/`); the site footer now shows both entries (static URL fallback plus script override), all four READMEs and `docs/RELEASE.md` describe both, and `site-check` gained one gate with negative tests. Open Source Guidelines moved to **v2.9** with a §13 dual-entry rule, and the domain binding docs now reflect the REST API + automatic DNS CNAME flow.',
        '**Idempotent Cloudflare Pages project creation on first deploy**: `deploy-cloudflare-pages.yml` now checks for the `magpie-plugin-pack` project via the Cloudflare REST API and creates it with `production_branch=main` when missing, reusing it otherwise; fixes first-deploy `Project not found (8000007)`.',
        '**Cloudflare Secrets setup accepts token from terminal environment**: `scripts/setup-secrets.mjs` now prefers `CLOUDFLARE_API_TOKEN` from the current terminal (never echoed or exposed in argv / JSON) and falls back to hidden input; account ID can come from `CLOUDFLARE_ACCOUNT_ID` or `--account-id`, guarded by the `dual-deploy` gate and negative tests.',
        '**npm weekly downloads now aggregate both plugin packages, and the dual-host deploy script pins Wrangler (`plugins/magpie-hud/lib/site-stats.mjs`, `plugins/magpie-hud/webapp/app/view-overview.mjs`, `plugins/magpie-hud/test/site-stats.test.mjs`, `scripts/deploy-site.mjs`, `scripts/dual-deploy-gate.mjs`, Open Source Guidelines v2.13)**: the HUD site card no longer queries the `private: true` root package `magpie-plugin-pack`; it fetches the official `last-week` endpoint for both publishable plugin packages `magpie-hud` and `magpie-nest`, sums them and keeps the per-package breakdown (hover shows the `magpie-hud + magpie-nest` split). If either package fails the whole npm route degrades to `—` rather than passing off half a total as the sum. The Cloudflare branch of `scripts/deploy-site.mjs` now runs pinned `npx --yes wrangler@4.160.0 pages deploy … --branch main --commit-dirty=true` instead of relying on a local `cf` CLI (`cf` v0.15 has no `pages deploy`), and the nonexistent `wrangler pages domain add` command is gone (custom domains are bound idempotently by the deploy workflow through the Cloudflare Pages REST API); the `dual-deploy` gate and its negative tests now reject `cf` and the fake domain command. Open Source Guidelines bumped to **v2.13**.',
        '**Magpie HUD thin bar, edge vertical rail & adaptive notch overhaul (`desktop-rust/src/`, `webapp/hud/`)**: slimmed the horizontal bar to `40px` and added automatic transformation into a `62px` vertical rail when dragged against the left/right screen edges (with inward-opening drawers); enabled free dragging with four-edge center snapping across all forms; upgraded notch mode to compact content-adaptive width (`notchWidth: 0`) and detached floating island styling; redrew `35+` distinct Agent brand icons (synced to `docs/receipt/icons.mjs`) with crisp status and active-tool pills across collapsed bars and drawers.',
        '**Zero-host standalone PC bundle, CLI & Stdio MCP (`bin/magpie-hud.mjs`, `lib/standalone.mjs`, `lib/mcp-stdio.mjs`, `desktop-rust/src/sidecar.rs`)**: runs independently without the Magpie host—the Rust native shell auto-spawns and cleanly reaps the adjacent `magpie-hud-server` sidecar (zero orphan processes), and ships a dual-framing (`NDJSON` / `Content-Length`) Stdio MCP server exposing all 10 tools; added `scripts/build-standalone.mjs`, `scripts/installers/windows-magpie-hud.nsi`, and `.github/workflows/hud-standalone.yml` for Windows / macOS / Linux portable archives and installers with optional bundled `magpie-hubd`.',
        '**Multi-bot workspace collab, blocking Claude hooks & Magpie Hub X QR pairing (`lib/collab-hub.mjs`, `lib/claude-hooks.mjs`, `lib/hub-bridge.mjs`, `lib/qr-svg.mjs`)**: added the Collab workspace view and `/api/collab/*` APIs supporting bot directories, project group/DM rooms, parallel `@Bot` / `@all` dispatch, safe workspace file browsing and attachment uploads, managed session create/fork/delete/restore, and remote host probing; upgraded Claude `PermissionRequest` hooks to true blocking approvals with monotonic `ALREADY_ANSWERED` fencing and fail-open timeout protection; added zero-dependency SVG QR generation and a local `magpie-hubd` bridge for one-click daemon start/stop, `magpie://pair` offers, and device revocation.',
        '**Server hot-path single-flight guard & response caching (`lib/pageservice.mjs`, `lib/lifecycle.mjs`, `lib/network.mjs`, `lib/usage/`)**: introduced stat-signature-cached `readHostChinaMirror` and a 15s `findMagpieCli` cache to eliminate full-`PATH` scans on `/api/network` (~4.8x faster median latency under 20x concurrency); added `snapshotInflight` single-flight deduplication and a `snapshotEpoch` stale-write guard to `/api/hud-snapshot`; reused pre-serialized `Buffer` responses on `/api/state`, `/api/quotas`, and `/api/tokens`, and added file-signature caching for `gateway` ledger aggregation (verified by `test/hotpath-cache.test.mjs`).',
        '**Dual-host site deployment, one-shot Cloudflare Secrets & CI-First release guard (`scripts/deploy-site.mjs`, `scripts/setup-secrets.mjs`, `scripts/release.mjs`)**: added zero-dependency dual-host deployment tooling and `.github/workflows/deploy-cloudflare-pages.yml` (GitHub Pages + Cloudflare Pages custom domains, `cf` CLI by default, HTTPS 200 verification, loud failure on missing secrets); added PyNaCl SealedBox secret provisioning and `release-and-deploy.ps1/.cmd`; `release.mjs` now waits for 5-platform Rust CI assets and validates `SHA256SUMS.txt` before npm publish; added floating site quick-jump buttons (`#quickJump`), bumped Open Source Guidelines to **v2.7** (§12 / §13), and expanded `site-check.mjs` to 36 checks.',
        '**Magpie Nest 0.5.0 & full regression verification**: aligned `magpie-nest` to `0.5.0` (all 27 channels `READY` in offline smoke checks, 300/300 unit tests passing, zero runtime dependencies); `magpie-hud` reaches **347/347** unit tests, **57/57** Rust `cargo test --release` tests, a `643 KB` lightweight npm tarball (under `1 MB`), and 0 violations across 80 honesty-check sessions.'
      ]
    },
    {
      version: '0.4.1',
      date: '2026-12-18',
      itemsZh: [
        '**鹊楼 HUD 跨进程探测与下载响应优化（`lib/desktop.mjs`、`lib/pageservice.mjs`）**：新增跨进程桌面 HUD PID 探测（Windows `tasklist` CSV / POSIX `pgrep -f`）并对齐 13 维体检文案，避免独立 CLI `status` / `doctor` 将宿主已拉起的 HUD 误报为未运行；修复 `POST /api/desktop {action:"download"}` 单次请求触发 3 次同步 `tasklist` 阻塞事件循环（预检查改用 `desktopStatus({ probeExternal: false })` 并复用单次 `desktopStatus()`），为 `detectExternalDesktopPids` 增加 2 秒短 TTL 内存缓存（`noteLaunch()` 自动清除，自定义 `spawnSyncImpl` 不走缓存）。',
        '**测试隔离与高负载压测加固（`plugins/magpie-hud/test/`）**：隔离 `test/desktop-download.test.mjs` 外网请求并补齐重复受理去重校验，在 `test/desktop.test.mjs` 补充 `probeExternal: false` 与自定义 `spawnSyncImpl` 单测，并将 `test/v6-overhaul.test.mjs` 并发压测扩大至 100 并发全接口预热及总耗时护栏。',
        '**鹊巢 (magpie-nest) 0.4.1**：对齐 `0.4.1` 主版本，27 家渠道离线巡检与 300 项单测全部通过，保持零运行时依赖。',
        '**CI 与文档门禁**：规范化文档同步脚本 CRLF 比对并为 `LICENSE` 强制 LF（`.gitattributes`、`scripts/sync-docs.mjs`、`scripts/site-check.mjs`）。'
      ],
      itemsEn: [
        '**Magpie HUD external-process probe & async download fix (`lib/desktop.mjs`, `lib/pageservice.mjs`)**: added cross-process desktop HUD PID detection (Windows `tasklist` CSV / POSIX `pgrep -f`) and aligned 13-dimension Doctor copy so standalone CLI `status` / `doctor` no longer misreport host-launched HUDs as stopped; fixed `POST /api/desktop {action:"download"}` triggering 3 synchronous `tasklist` probes on the event loop by pre-checking `desktopStatus({ probeExternal: false })` and reusing a single `desktopStatus()` call, and added a 2s short-TTL memory cache to `detectExternalDesktopPids` (cleared in `noteLaunch()`, bypassed for custom `spawnSyncImpl`).',
        '**Test isolation & high-load stress hardening (`plugins/magpie-hud/test/`)**: isolated external network requests in `test/desktop-download.test.mjs` with duplicate-request dedupe assertions, added `probeExternal: false` and custom `spawnSyncImpl` unit tests in `test/desktop.test.mjs`, and expanded `test/v6-overhaul.test.mjs` to 100 concurrent requests with full-endpoint warm-up and a wall-time guard.',
        '**Magpie Nest 0.4.1**: aligned to `0.4.1` with all 27 channels passing offline smoke checks and 300 unit tests passing while keeping zero runtime dependencies.',
        '**CI & doc sync gates**: normalized CRLF comparison in doc sync checks and enforced LF for `LICENSE` (`.gitattributes`, `scripts/sync-docs.mjs`, `scripts/site-check.mjs`).'
      ]
    },
    {
      version: '0.4.0',
      date: '2026-12-17',
      itemsZh: [
        '**鹊楼 HUD 双形态与六维交互（v8 Phase 1 + v9 Phase 1）**：收敛桌面形态为常规悬浮条（`bar`）与刘海屏（`notch`），自动迁移旧版 `dock` / `orb` 配置并清理冗余样式；补齐六维交互矩阵（单击 / 双击 / 长按 / 右键 / 滚轮 / 全局快捷键）与微环遥测胶囊（<= 96px）；`package.json` 与 `lib/tools.mjs` 全面对齐 **10 个 MCP 工具**，新增设置草案隔离预览（`/api/settings/draft`，含 TTL 过期与误读诊断）并在 HUD 顶栏提供内联接受/放弃横幅。',
        '**高危命令审批护栏（v9 Phase 2）**：新增零依赖 POSIX / Windows Shell 混淆还原与风险定级引擎（`lib/safety/`），精准拦截 32 类混淆绕过攻击载荷（14 类常规开发命令零误报）；`critical` 级别审批在审批卡与小鹊对话中强制禁用「总是允许」与盲批，要求二次确认。',
        '**双引擎流式语音转写与双门限 VAD（v8 Phase 2）**：新增 Windows SAPI 本地离线流式转写与 OpenAI 兼容转写 API 双引擎（API 异常自动回退 SAPI），配套 `AudioWorklet` 采集、双门限静音切分与 `voiceMode=off` 零占用硬开关。',
        '**小鹊桌宠物理、8 态导演与 Markdown 便签（v8 Phase 3）**：落地弹簧抛掷物理引擎（`webapp/pet/physics.mjs`，支持软边界回弹与 HUD 檐口落脚）、8 态工具级导演、TTS 同步自适应气泡、滚轮缩放、本地安全 Markdown 便签（`lib/notes.mjs`）与番茄钟专注模式。',
        '**本地中英 BM25 分层记忆、预算治理与分级静默（v9 Phase 4）**：新增零依赖中英混合 Okapi BM25 检索引擎（`lib/memory/bm25.mjs`，千篇便签召回 P95 < 10ms），统一召回便签、待办、聊天与活跃会话并在小鹊气泡底部附带可解释回合回执；新增三桶滑动窗口预算治理器（`lib/budget-governor.mjs`、`/api/budget`）与按 Agent 三档通知静默（`notifications.byAgent`）。',
        '**声明式安全皮肤包、三段睡觉、Ed25519 验签与 13 维自愈（v9 Phase 5）**：新增零脚本声明式宠物皮肤包（`lib/pet-packs.mjs`、`/api/pet/packs`），前后端双层白名单 100% 拦截 12 类 SVG XSS 载荷；落地三段式睡觉接力（600ms / 4.2s / 450ms）与 `prefers-reduced-motion` / `?anim=0` 静态门禁；新增内置 `node:crypto` Ed25519 多公钥轮换验签与 `.mh-new` 原子事务回滚（`lib/updater-verify.mjs`）；Doctor 体检扩充至 **13 维**（新增便签、对话记忆、语音就绪度与快捷键校验）并接入一键自愈。',
        '**Rust 原生壳模块化与看门狗（v9 Phase 3）**：将 `desktop-rust/src/main.rs` 精简至 <= 550 行，拆分为 `hotkey.rs` / `hud_window.rs` / `pet_window.rs` / `ipc.rs` / `mouse_lease.rs` / `watchdog.rs`；新增全局 `Esc×2` 急停、有限租约 `MouseLease` 点击穿透与系统休眠恢复看门狗。',
        '**鹊巢 (magpie-nest) 0.4.0**：27 家网页版 / IDE AI 渠道、Coding-Agent Tool Bridge、RiskGuard v2 与离线巡检对齐 `0.4.0` 主版本，保持零运行时依赖。',
        '**交互式 CLI 2.0 与多平台市场清单**：新增零依赖 `magpie-pack` CLI（`scripts/magpie-pack.mjs`），由 `install.ps1` / `install.sh` / `uninstall.*` 统一转发（带品牌横幅、计划摘要、脏工作区保护 `update`、默认保留数据的 `uninstall` 与 `PURGE` 二次确认、非 TTY 纯 JSON）；新增 `catalog/source.json` 与 `scripts/sync-marketplace.mjs`，单一数据源同步 4 份平台市场清单与双语 `catalog/LISTING*.md`。',
        '**官网全站体验、3D 热敏小票与发版门禁**：官网新增纯前端全站检索（`/` 或 `Ctrl / ⌘ K`）、`#docs` 站内 Markdown 文档中心与阅读器（含插件 README）、`#receipt` 3D 热敏算力小票在线体验（复用主项目 WebGL 物理引擎）、`#roadmap` / `#changelog` / `#tutorial` / `#faq` / `#feedback` 留言板与离线统计快照降级、`favicon.svg` 及 `npm run docs:sync` / `docs:check` 自动防漂移；补齐双语 `TUTORIAL.md` / `FAQ.md` 与开源规范 §9–§12，加固 `scripts/release.mjs`（消除 Windows `DEP0190` 警告与测试离线环境变量泄漏）。'
      ],
      itemsEn: [
        '**Magpie HUD dual forms & six-axis interaction (v8 Phase 1 + v9 Phase 1)**: converged desktop layouts to `bar` and `notch` with automatic migration from legacy `dock` / `orb` settings and dead-CSS cleanup; added a six-axis interaction matrix (click / double-click / hold / right-click / wheel / global hotkeys) and an ultra-compact micro-ring telemetry pill (<= 96px); aligned `package.json` and `lib/tools.mjs` on **10 MCP tools**, and added isolated settings draft previews (`/api/settings/draft` with TTL expiry and misreading diagnostics) rendered as an inline accept/discard banner.',
        '**Destructive command safety guard (v9 Phase 2)**: added a zero-dependency POSIX and Windows shell de-obfuscation and risk-grading engine (`lib/safety/`) blocking 32 obfuscated critical attack payloads with zero false positives across 14 benign dev commands; disabled always-allow and blind pet-chat approvals for `critical` risk and enforced two-step confirmation.',
        '**Dual-engine streaming STT & dual-threshold VAD (v8 Phase 2)**: added offline Windows SAPI and OpenAI-compatible API streaming transcription with automatic API-to-SAPI fallback, `AudioWorklet` capture, two-stage silence segmentation, and a zero-overhead `voiceMode=off` kill switch.',
        '**Desktop pet Xiaoque physics, 8-state director & Markdown notes (v8 Phase 3)**: shipped a spring-and-throw physics engine (`webapp/pet/physics.mjs` with soft-clamp bounce and HUD ledge landing), an 8-state tool-level director, TTS-synced balanced speech bubbles, wheel zoom, safe local Markdown notes (`lib/notes.mjs`), and a Pomodoro focus mode.',
        '**Local bilingual BM25 memory, budget governor & per-agent muting (v9 Phase 4)**: added a zero-dependency CJK+EN Okapi BM25 engine (`lib/memory/bm25.mjs`, P95 < 10ms over 1,000 notes) unifying notes, todos, chat, and active sessions with collapsible turn memory receipts; added a 3-bucket sliding-window budget governor (`lib/budget-governor.mjs`, `/api/budget`) and 3-tier per-agent notification muting (`notifications.byAgent`).',
        '**Declarative safe pet packs, 3-stage sleep, Ed25519 updates & 13-dimension doctor (v9 Phase 5)**: added script-free declarative pet packs (`lib/pet-packs.mjs`, `/api/pet/packs`) with dual server/client allowlists blocking 100% of 12 SVG XSS vectors; shipped a 3-stage sleep relay (600ms / 4.2s / 450ms) with `prefers-reduced-motion` and `?anim=0` static gates; added zero-dependency `node:crypto` Ed25519 multi-key manifest verification and `.mh-new` atomic rollback (`lib/updater-verify.mjs`); expanded Doctor self-heal to **13 dimensions** (adding notes, pet-chat, voice readiness, and hotkey sanity).',
        '**Modular Rust native shell & watchdogs (v9 Phase 3)**: refactored `desktop-rust/src/main.rs` to <= 550 lines by extracting `hotkey.rs`, `hud_window.rs`, `pet_window.rs`, `ipc.rs`, `mouse_lease.rs`, and `watchdog.rs`; added global `Esc x2` emergency stop, finite `MouseLease` click-through, and sleep/resume recovery.',
        '**Magpie Nest 0.4.0**: aligned all 27 web-session and IDE AI channels, Coding-Agent Tool Bridge, RiskGuard v2, and offline channel smoke checks to `0.4.0` while keeping zero runtime dependencies.',
        '**Interactive CLI 2.0 & multi-platform marketplace manifests**: added the zero-dependency `magpie-pack` CLI (`scripts/magpie-pack.mjs`) delegated by `install.ps1` / `install.sh` / `uninstall.*` (branded banner, plan summary, dirty-worktree-safe `update`, keep-data-by-default `uninstall` with `PURGE` double confirmation, non-TTY pure JSON); added single-source `catalog/source.json` and `scripts/sync-marketplace.mjs` generating 4 platform manifests and bilingual `catalog/LISTING*.md`.',
        '**Website experience, live 3D thermal receipt & release gates**: added pure front-end site-wide search (`/` or `Ctrl / Cmd K`), in-site `#docs` Markdown reader (including plugin READMEs), live `#receipt` 3D WebGL thermal receipt reusing the main physics engine, `#roadmap` / `#changelog` / `#tutorial` / `#faq` / `#feedback` guestbook with dated offline stats fallback, `favicon.svg`, and `npm run docs:sync` / `docs:check` drift checks; added bilingual `TUTORIAL.md` / `FAQ.md` and guidelines §9-§12, and hardened `scripts/release.mjs` (eliminating Windows `DEP0190` warnings and isolating offline test env vars).'
      ]
    },
    {
      version: '0.3.5',
      date: '2026-12-14',
      itemsZh: [
        '**鹊楼 (magpie-hud) 0.3.5**：增量尾读请求账簿、扫描缓存与 `ETag / 304` 快照/静态资源缓存带来热路径数量级提速；五态流体光晕边框与低闪烁渲染；互动桌宠「小鹊」v3.0（星轨灵鹊皮肤、阻尼眼动追踪、Q 弹物理、打盹勿扰与桌面待办）；8 维系统健康体检与一键自愈中心；Rust 原生壳轮询与托盘升级。',
        '**鹊巢 (magpie-nest) 0.3.5**：27 家网页版 / IDE 渠道与 Tool Bridge、RiskGuard v2 对齐当前主版本，保持零运行时依赖。',
        '**安装脚本**：`install.ps1` / `install.sh` 接入 `doctor` / `heal` 子命令。'
      ],
      itemsEn: [
        '**Magpie HUD 0.3.5**: incremental ledger tail reads, scanner caching and `ETag / 304` snapshot and static-asset caching deliver order-of-magnitude hot-path speedups; five-state fluid aura border and low-flicker rendering; desktop pet Xiaoque v3.0 (Starlight skin, damped eye tracking, squash physics, nap mode and desktop todos); 8-dimension doctor and one-click self-heal centre; Rust shell polling and tray upgrades.',
        '**Magpie Nest 0.3.5**: 27 web-session / IDE channels with Tool Bridge and RiskGuard v2 aligned to the current release, still zero runtime dependencies.',
        '**Install scripts**: `install.ps1` / `install.sh` gained `doctor` and `heal` subcommands.'
      ]
    },
    {
      version: '0.3.4',
      date: '2026-12-06',
      itemsZh: [
        '修复桌面 HUD 引擎下载在反代下 `Failed to fetch`：下载改为异步受理（202）并后台执行，前端轮询进度与真实错误，通过 SSE 广播完成/失败。',
        '新增 `test/desktop-download.test.mjs` 回归用例。'
      ],
      itemsEn: [
        'Fixed `Failed to fetch` when downloading the desktop HUD engine behind a reverse proxy: downloads are now accepted asynchronously (202) and run in the background, with progress polling and real error reporting on the front end plus SSE completion events.',
        'Added the `test/desktop-download.test.mjs` regression test.'
      ]
    },
    {
      version: '0.3.3',
      date: '2026-12-05',
      itemsZh: [
        '新增普通脚本启动守卫 `webapp/boot-guard.js`：前端模块异常或 6 秒未渲染时直接在页面顶部给出原因与升级指引。',
        '发布门禁增加包内前端脚本逐文件语法检查。'
      ],
      itemsEn: [
        'Added the classic-script boot guard `webapp/boot-guard.js` that surfaces the failure reason and upgrade hint when front-end modules crash or fail to render within 6 seconds.',
        'Added per-file syntax checking for bundled front-end scripts to the release gate.'
      ]
    },
    {
      version: '0.3.2',
      date: '2026-12-05',
      itemsZh: [
        '修复 npm 安装形态下整页空白（重复 `const` 声明）与反代下根绝对资源路径 404，页面资源统一改为相对路径。',
        '修复端口被占导致插件装载超时：先探测并复用自家服务，再短退避重试。'
      ],
      itemsEn: [
        'Fixed the blank page on npm installs (duplicate `const` declaration) and 404s for root-absolute assets behind a reverse proxy; all page assets now use relative paths.',
        'Fixed plugin load timeouts when the port is occupied by probing and reusing our own service first, then retrying with a short backoff.'
      ]
    },
    {
      version: '0.3.1',
      date: '2026-12-02',
      itemsZh: [
        '鹊楼桌面 HUD 四形态（灵动药丸 / 刘海双翼 / 圆形星环 / 侧边竖条）、四边磁吸与横竖自适应、独立互动桌宠「小鹊」。',
        '多源情报雷达、双口径用量与 3D 热敏算力小票、三路 Agent 钩子自动接入/同步/安全卸载。',
        '生命周期引擎 `lib/lifecycle.mjs` 与跨平台 `install` / `update` / `uninstall` / `status` 脚本体系。'
      ],
      itemsEn: [
        'Magpie HUD four desktop forms (bar / notch / orb / dock), four-edge snapping with adaptive orientation, and the standalone interactive pet Xiaoque.',
        'Multi-source intel radar, dual-ledger usage and 3D thermal compute receipt, plus automatic install / sync / safe uninstall for three Agent hook channels.',
        'Lifecycle engine `lib/lifecycle.mjs` and the cross-platform `install` / `update` / `uninstall` / `status` script family.'
      ]
    },
    {
      version: '0.3.0',
      date: '2026-11-22',
      itemsZh: [
        '鹊巢 27 家网页版 / IDE AI 渠道合订包：独立 `nest-*` 命名空间、一键浏览器 / OAuth 登录、Coding-Agent 工具调用桥与 RiskGuard v2 防封护栏。'
      ],
      itemsEn: [
        'Magpie Nest omnibus package with 27 web-session / IDE AI channels: isolated `nest-*` namespace, one-click browser / OAuth login, Coding-Agent Tool Bridge and RiskGuard v2 anti-ban guardrails.'
      ]
    }
  ]
};
