<p align="center"><img src="../logo.svg" width="128" alt="鹊巢 logo"/></p>

<h1 align="center">鹊巢 · <code>magpie-plugin-pack</code></h1>

<p align="center">两个独立插件：<strong>27 家网页版 / IDE AI 渠道（<code>magpie-nest</code>）</strong> + <strong>本机 AI coding agent 桌面 HUD 与 7 个 MCP 工具（<code>magpie-hud</code>）</strong></p>

<p align="center">
  <strong><a href="README.md">English</a> · <a href="README.zh-CN.md">简体中文</a></strong> · <strong><a href="https://hongmaple0820.github.io/magpie-plugin-pack/">在线静态官网</a></strong> · <strong><a href="../CONTRIBUTING.zh-CN.md">参与开源贡献</a></strong>
</p>

> \[ **免费非商用** \] · \[ **允许二次开发** \] · \[ **必须保留署名与上游链接** \] · \[ **商用请联系作者付费授权：[2496155694@qq.com](mailto:2496155694@qq.com)** \] · [完整协议](../LICENSE)

<p align="center">
  <a href="https://github.com/hongmaple0820/magpie-plugin-pack/actions/workflows/test.yml"><img src="https://github.com/hongmaple0820/magpie-plugin-pack/actions/workflows/test.yml/badge.svg" alt="tests"/></a>
  <a href="../LICENSE"><img src="https://img.shields.io/badge/License-Community%20v1.0%20(Noncommercial)-10b981.svg" alt="License"/></a>
  <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/Node.js-%3E%3D22-339933.svg" alt="Node.js"/></a>
  <a href="https://hongmaple0820.github.io/magpie-plugin-pack/"><img src="https://img.shields.io/badge/Website-GitHub%20Pages-6366f1.svg" alt="Docs Website"/></a>
  <a href="../CONTRIBUTING.zh-CN.md"><img src="https://img.shields.io/badge/PRs-welcome-f59e0b.svg" alt="PRs Welcome"/></a>
</p>

本仓库（`magpie-plugin-pack`）发布**两个互相独立的插件**，都在 `plugins/` 下、都是标准的 OpenCode v1 插件包，可以只装一个：

| 插件 | 是什么 | 安装 |
| --- | --- | --- |
| **`magpie-nest`** | 一个零依赖合订包，覆盖 **27 家网页版 / IDE AI 渠道**（`config` / `auth` / `provider`）；入口导出 27 个插件函数，内置 **Coding-Agent 工具调用桥**、**RiskGuard v2 防封护栏**与 **一键 OAuth / 浏览器登录**——**一次安装，27 个渠道各自登录、互不影响** | `magpie plugin add <仓库路径>/plugins/magpie-nest` |
| **`magpie-hud`** | 本机 AI coding agent 的桌面 HUD：一个插件两半——**面板**（105+ Agent 对齐、27 类本地会话扫描、全量厂商额度、用量花费、风控冷却状态、消息投递链）+ **7 个 MCP 工具**（`list_sessions` / `send_message` / `start_session` / `get_message` / `list_quotas` / `get_usage_summary` / `update_hud_settings`）；Windows 装好即拉起常驻桌面窗口 | `magpie plugin add <仓库路径>/plugins/magpie-hud` |

多账号、故障切换、额度展示、自动更新都由 `magpie` 负责。

---

## 包含的插件

### `magpie-nest`：27 家网页版 / IDE AI 渠道

全部位于 [plugins/magpie-nest](../plugins/magpie-nest)。渠道代码在 `lib/<id>/`，协议细节与登录字段见各 `lib/<id>/README.md`。

| 供应商 id | 渠道 | 登录方式 |
| --- | --- | --- |
| `nest-inkstone` | 书生·端砚（Discovery）云端模型：Orbit Agent + TokenPlan API 双通道、墨点用量 | Windows 本机端砚客户端一键导入（无需浏览器、无需任何输入），或网页 SSO |
| `nest-lobsterai` | 有道 LobsterAI：18 个模型（DeepSeek V4 / Kimi K2.x / Qwen3.x / MiniMax M3 / Doubao Seed 2.x / GLM-5.x）、SSE-only 端点聚合、每日签到带积分 | 一键本地回调 OAuth（推荐），或手动粘贴回跳地址 / Token |
| `nest-zai-web` | Z.ai 网页版：GLM-5.3 / 5.2 / 5.1 / 5，OpenAI 兼容端点直通 | 浏览器一键登录（推荐），或粘贴网页令牌 |
| `nest-opencode-free` | OpenCode 免密免费通道：9 个匿名池模型，无需账号与密钥 | 一键启用（无输入） |
| `nest-glm` | 智谱清言网页版：GLM-5.3 / 5.2 / 5，签名请求 + 累积式分片流 + 工具调用桥 | 浏览器一键登录（推荐），或粘贴 `chatglm_refresh_token` |
| `nest-qwen-ai` | Qwen AI 网页版（`chat.qwen.ai`）：10 个模型，先建会话再发消息 + 工具调用桥 | 浏览器一键登录（推荐），或粘贴网页令牌 |
| `nest-perplexity` | Perplexity 网页版：11 个模型（auto / sonar / pplx_pro / GPT-5.4 / Claude / Gemini / Grok），SSE 差分补丁流 | 浏览器一键登录（推荐），或粘贴会话 Cookie |
| `nest-kimi-web` | Kimi 网页版：K3 / K2.7-Code / K2.6 / K2.5，gRPC-Web 帧封装 + 工具调用桥 | 浏览器一键登录（推荐），或粘贴访问令牌 |
| `nest-qwen-web` | 通义千问网页版：9 个 Qwen3 模型，完整多轮记忆 + 思考分片 + 工具调用桥 | 浏览器一键登录（推荐），或粘贴 Cookie / `tongyi_sso_ticket` |
| `nest-doubao` | 豆包网页版：真浏览器 `pageStream` / `pageRequest` 通道 + 完整多轮记忆 + 工具调用桥 | 浏览器一键登录（推荐），或粘贴 Cookie |
| `nest-loomy` | 讯飞 Loomy：8 个模型 + 动态模型目录 + 每日/永久积分额度 + 每日自动签到 | 手机短信验证码登录（推荐），或粘贴会话令牌 |
| `nest-gemini-code-assist` | Gemini Code Assist：v1internal 原生 Function Calling（含 `thoughtSignature` 续传）+ 5h/7d 额度 | Google OAuth 一键本地回调（推荐），或粘贴凭据 JSON |
| `nest-raccoon` | 商汤 Raccoon Work：动态模型目录 + 积分余额额度 + 自动续期 | 微信扫码纯 API 轮询（推荐）、浏览器一键登录或粘贴令牌 |
| `nest-agnes` | Agnes AI 文本模型（图像/视频未实现） | 粘贴 API Key |
| `nest-deepseek-web` | DeepSeek 网页版：sha3 PoW（wasm 随包）+ 延迟会话清理 + 工具调用桥 | 浏览器一键登录（推荐），或粘贴 token / 凭据 JSON |
| `nest-chatgpt-web` | ChatGPT 网页版（**实验性**）：sentinel 握手 + 本地 PoW/turnstile + `/f/conversation` 协议 + 可选真浏览器通道 + 工具调用桥 | 浏览器一键登录（推荐），或粘贴 access token / 凭据 JSON |
| `nest-qoder` | 阿里 Qoder **国际版**（`qoder.com`）：17 个模型，COSY 加密信封 | 设备码 OAuth，或粘贴 PAT |
| `nest-qoder-cn` | 阿里 Qoder **中国版**（`qoder.cn`）：11 个模型，模型 key 与国际版不同（`qmodel_*` 族） | 设备码 OAuth，或粘贴 PAT |
| `nest-trae-global` | 字节 TRAE **国际版**（`trae.ai`）：账号目录实测 67 个模型，SOLO 协议 + 自动续期 | 一键本地回调 OAuth（推荐），或粘贴 IDE 令牌 |
| `nest-trae-cn` | 字节 TRAE **中国版**（`trae.cn`）：账号目录实测 88 个模型，SOLO 协议 + 自动续期 | 一键本地回调 OAuth（推荐），或粘贴 IDE 令牌 |
| `nest-workbuddy-ai` | 腾讯 WorkBuddy **国际版**（`workbuddy.ai`）：21 个模型，OpenAI 兼容 + UA 分档 | OAuth 一键登录，或粘贴访问令牌 |
| `nest-workbuddy` | 腾讯 WorkBuddy **中国版**（`workbuddy.cn`，走 `copilot.tencent.com`）：17 个模型 | OAuth 一键登录，或粘贴访问令牌 |
| `nest-codebuddy` | 腾讯 CodeBuddy **中国版**（`copilot.tencent.com`）：与中国版 WorkBuddy 同协议不同产品 | OAuth 一键登录，或粘贴访问令牌 |
| `nest-autoclaw` | 智谱 AutoClaw **国际版**（`autoglm.ai`）：4 个模型，官方客户端指纹头 | OAuth 一键登录（含滑块引导），或粘贴令牌 |
| `nest-autoclaw-cn` | 智谱 AutoClaw **国内版**（`zhipuai.cn`）：4 个模型 | 手机验证码登录，或粘贴令牌 |
| `nest-cline` | Cline：OpenAI 兼容端点，模型目录动态取远端（免费 / 推荐 / Cline Pass 三段） | 浏览器设备码 OAuth（推荐），或粘贴 `workos:` 令牌 |
| `nest-minimax` | MiniMax Code（中国版）：Anthropic Messages 端点，实测 4 个模型（M3.1-Flash / M3 / M2.7-highspeed / M2.7） | 设备码 OAuth（唯一方式） |

> **国内外双版本都收**：Qwen（`nest-qwen-ai` / `nest-qwen-web`）、智谱（`nest-zai-web` / `nest-glm`）、Qoder、TRAE、腾讯 WorkBuddy、智谱 AutoClaw 各有中国版与国际版，两版是厂商侧**互不通用的账号体系**，所以各占一个 provider id，各自登录、各自计费。
>
> **零冲突独立命名空间**：27 个渠道统一使用 `nest-*` 前缀（显示名均带「鹊巢 · 」），与你已装的社区单插件完全隔离、互不覆盖，也不会共用凭据槽位。
>
> ⚠️ 这些渠道全部是**逆向网页协议**，非官方 API：上游改版随时可能失效；账号有限流/封禁风险，勿用主力号。

#### 浏览器一键登录 & 防风控护栏（v0.3.0）

- **10 家网页会话渠道支持弹出浏览器自动抓取令牌**：覆盖 `zai-web`、`glm`、`qwen-web`、`qwen-ai`、`kimi-web`、`doubao`、`perplexity`、`raccoon`、`deepseek-web`、`chatgpt-web`。跨平台自动发现 Chrome/Edge（Windows / macOS / Linux），透传代理环境变量（`MAGPIE_NEST_PROXY` / `HTTPS_PROXY`），自动拒收旧过期 JWT、手动关窗立即结束，并从邮箱 / JWT / 指纹派生独立 `accountId` 以支持**同渠道多账号池**。
- **5 家纯 API 自动化 OAuth / 扫码 / 短信登录**：`gemini-code-assist`、`trae-cn` / `trae-global`、`lobsterai`（本地自动回调），`raccoon`（微信扫码轮询 + 自动续期），`loomy`（HMAC-SHA1 短信验证码 + 额度 + 每日签到）。
- **Coding-Agent 工具调用桥（`lib/bridge/toolBridge.mjs`）**：让所有网页逆向渠道真正具备 OpenCode / DSH / Claude Code 所需的 `tools` / `tool_calls` 与完整多轮上下文能力；`gemini-code-assist` 原生支持 `functionDeclarations` + `thoughtSignature` 续传。
- **RiskGuard v2 防封护栏 & 鹊楼联动**：单账号严格串行（`maxConcurrency: 1`）+ 拟人化随机抖动 + HTTP 200/4xx 业务风控与 402 额度耗尽识别 + 指数退避本地熔断（返回 `429 + Retry-After` 触发宿主自动切号），并将脱敏冷却状态同步展示到 `magpie-hud` 桌面悬浮栏。

已验证（2026-11-10，真实账号逐条跑通）：

| 渠道 | 抓到的令牌 | 用时 |
| --- | --- | --- |
| `zai-web` | localStorage token | 3 秒 |
| `kimi-web` | localStorage `access_token` | 3 秒（令牌直接对话成功） |
| `glm` | cookie `chatglm_refresh_token` | 5 秒 |
| `qwen-web` | cookie（实测得出，旧的 `tongyi_sso_ticket` 已失效） | 5 秒 |
| `qwen-ai` | localStorage `qwen_access_token_state` + 整套 cookie | 5 秒 |
| `raccoon` | cookie `xhx_token` + 整套 cookie | 4 秒（对话 200） |
| `doubao` | cookie 集 + 指纹 query | 见下方说明 |
| `perplexity` | cookie `next-auth.session-token` | 待验证 |

- 零依赖：WebSocket 客户端、CDP 会话、浏览器启动均手写（`lib/weblogin/`）；4 分钟超时，失败回退粘贴令牌；配置目录在 `%LOCALAPPDATA%\magpie-nest-weblogin\<渠道>\`；找不到浏览器可用 `MAGPIE_NEST_BROWSER` 指定路径。
- **豆包的风控**：豆包会校验是否由真实浏览器发起请求（返回 `710022004 rate limited`），插件将请求放进真实页面里发（`lib/weblogin/pagefetch.mjs`）。连续自动化调用可能触发风控冷却，遇到限频请暂缓调用。

---

### `magpie-hud`：本机 AI coding agent 的桌面 HUD

<p align="center">
  <img src="../docs/magpie-hud-showcase.jpg" alt="鹊楼 (magpie-hud) 桌面悬浮 HUD、桌宠「小鹊」与总览面板（含 24h 用量趋势与 3D 热敏算力小票）" width="100%"/>
  <br/>
  <sub>鹊楼（magpie-hud）效果预览：顶部无边框悬浮 HUD 胶囊、桌面小宠「小鹊」、总览面板与 3D 柔性热敏算力小票</sub>
</p>

| 顶部常驻 HUD（bar / notch 横条） | 侧边竖条 dock（贴边缘自动切换） |
| --- | --- |
| ![顶部 HUD 胶囊](../docs/assets/hud-bar.png) | ![侧边竖条 dock](../docs/assets/hud-dock-vertical.png) |

| 完整指挥台 · 会话视图 | 额度视图（高危预警 + 429 记录） |
| --- | --- |
| ![指挥台会话视图](../docs/assets/hud-panel-sessions.png) | ![额度视图](../docs/assets/view-quotas.jpg) |

| 用量与性能（双口径透明对照） | 情报雷达（多源交叉核验） |
| --- | --- |
| ![用量与性能视图](../docs/assets/view-usage.png) | ![情报雷达视图](../docs/assets/view-intel-radar.png) |

| 设置 · 桌宠皮肤与情绪预览 | 3D 热敏算力小票 |
| --- | --- |
| ![设置 · 桌宠皮肤](../docs/assets/settings-pet-skins.jpg) | ![3D 热敏算力小票](../docs/assets/receipt-thermal.jpg) |

| Magpie「插件 → 供应商」渠道列表 | HUD 与宿主 Magpie 同屏 |
| --- | --- |
| ![Magpie 渠道页](../docs/assets/magpie-channels.jpg) | ![HUD 与 Magpie 同屏](../docs/assets/hud-in-chat.jpg) |

一个插件两半，数据引擎（会话扫描 / journal / 额度读取）共用：

- **面板半**（给人看）：与宿主 `magpie` 全量对齐（静态 105+ agent + 动态同步 `applied.json`/`wsl.json` 含 WSL 变体，**27 类主流 agent 本地会话扫描**，严格遵守 `mtime` 诚实口径）；每客户端/全渠道额度环卡（最满窗口百分比 + 重置倒计时 + 24h 走势 + 烧录率 + 智能切号推荐）、24h/7d/30d/90d 用量花费（**对不上价的请求单列 `unpriced`**）；RiskGuard 冷却展示、消息投递与 15 秒提醒卡。插件「页面」与 magpie「面板」两个呈现位都能用。
- **工具半**（给 agent）：**7 个 MCP 工具**对所有能接 MCP 的 agent 可用——`list_sessions` / `send_message` / `start_session` / `get_message` / `list_quotas` / `get_usage_summary` / `update_hud_settings`。
- **桌面 HUD**（Windows）：装插件即自动拉起一个常驻桌面的原生窗口。默认 **Rust + WebView2 壳 + 真页面**（`desktop-rust/`，52px 状态栏，双击展开在跑会话、待批审批的批准/拒绝与汇总）；**Go + Win32 GDI 手绘版**（`desktop-native/`）作兜底，不依赖 WebView2；两种都缺则静默跳过，页面功能不受影响。
- 能**替你答**：通过设置页「回话通道 → 装到 DSH」（重启生效）把 approval / user-question 抢过来，直接在面板侧作答。
- **平台边界**：桌面 HUD 三平台都有（Windows x64 / macOS Apple Silicon + Intel / Linux x64，均由 GitHub Actions 云端编译）。各平台差异见 [plugins/magpie-hud/README.md](../plugins/magpie-hud/README.md#平台支持矩阵)：Linux 无托盘与点击穿透，macOS 无「第二实例前置窗口」。页面与 7 个 MCP 工具全平台可用。

---

## 安装与使用

> **环境要求**：Node.js `>= 22`，已安装 Magpie（或兼容 OpenCode v1 插件协议的宿主）。

```powershell
git clone https://github.com/hongmaple0820/magpie-plugin-pack.git
cd magpie-plugin-pack

# 一键安装两个插件（重复执行安全）
.\install.ps1                  # Windows
# ./install.sh                 # macOS / Linux

# 或按需单独安装
magpie plugin add "<你的路径>/magpie-plugin-pack/plugins/magpie-nest"   # 27 渠道合订
magpie plugin add "<你的路径>/magpie-plugin-pack/plugins/magpie-hud"    # 桌面 HUD + 7 个 MCP 工具
```

- 或在 magpie 应用里：**插件 → 添加插件**，填入上面的文件夹路径。两个插件各自独立，互不影响。

### 登录与自测

```powershell
magpie plugin login nest-inkstone     # Windows 可一键从本机端砚客户端导入，或走网页 SSO
magpie provider test nest-inkstone    # 发最小探测请求
magpie quota                          # 查看额度与 5h/7d 窗口
magpie plugin                         # 查看插件 / 账号 / 模型列表
```

### 更新、体检与安全卸载

```powershell
# 查看当前安装形态、版本、桌面 HUD 与钩子健康度
.\install.ps1 -Action status              # Windows（或 ./install.sh status）

# 安全更新（先停桌面 HUD 解除文件锁，保护未提交 Git 改动，并同步过期钩子）
.\install.ps1 -Action update              # Windows（或 ./install.sh update）

# 安全卸载（停止 HUD、卸载托管钩子、从 Magpie 注销；默认保留个人数据，加 -PurgeData / --purge-data 一并清除）
.\uninstall.ps1                           # Windows（或 ./uninstall.sh）
```

- **npm / GitHub 托管安装**：可在鹊楼设置页第 8 节开启**自动检查 / 自动静默更新**并联动 `magpie plugin autoupdate`。
- **本地目录 / Git 安装**：更新后在「插件 → 已安装」里开关一次或重启 Magpie 生效。

---

## 在线静态官网

- **GitHub Pages 在线访问**：[https://hongmaple0820.github.io/magpie-plugin-pack/](https://hongmaple0820.github.io/magpie-plugin-pack/)
- **源码位置**：[`docs/index.html`](../docs/index.html) / [`docs/site.css`](../docs/site.css) / [`docs/site.js`](../docs/site.js)（零构建，默认英文并支持顶部一键切换 `中文 / EN` 与暗/亮色主题、27 渠道搜索与筛选、交互式安装命令生成器以及许可与打赏区）。
- **自动部署**：通过 [`.github/workflows/pages.yml`](./workflows/pages.yml) 自动发布。
- **本地预览**：直接双击打开 `docs/index.html` 或执行 `npx serve docs`。

---

## 测试与目录结构

```bash
npm test
# 等价于 node scripts/test-all.mjs —— 遍历 plugins/*/package.json 跑包内 npm test

npm --workspace=plugins/magpie-hud run check   # 诚实不变量与打包检查
npm run smoke:nest                             # 离线渠道冒烟检查
```

GitHub Actions（[`.github/workflows/test.yml`](./workflows/test.yml)）在每次 push / PR 自动在 **ubuntu + windows** 双平台运行全量测试。

```text
magpie-plugin-pack/
├── .github/
│   ├── README.md / README.zh-CN.md     # GitHub 默认英文与中文 README
│   ├── PULL_REQUEST_TEMPLATE.md        # PR 模板
│   ├── ISSUE_TEMPLATE/                 # Bug / 功能建议模板
│   └── workflows/                      # test.yml、hud-native.yml、pages.yml
├── docs/                               # 静态官网（GitHub Pages）与设计文档
│   ├── index.html / site.css / site.js / .nojekyll
│   ├── magpie-hud-showcase.jpg
│   └── assets/                         # 赞赏收款码（wxPay.jpg / zfb.jpg）
├── README.md                           # 根目录简体中文 README
├── CONTRIBUTING.md / .zh-CN.md         # 中英双语开源贡献指南
├── LICENSE                             # Community License v1.0
├── install.ps1 / install.sh            # 一键安装两个插件
├── scripts/test-all.mjs                # 跨平台全量测试入口
└── plugins/
    ├── magpie-nest/                    # 27 渠道合订（零运行时依赖）
    └── magpie-hud/                     # 桌面 HUD：面板 + 7 个 MCP 工具
```

---

## 参与开源共建

欢迎社区开发者修复缺陷、跟进渠道协议变更、补充双语翻译、优化 HUD 体验或贡献新渠道！请阅读 [简体中文贡献指南](../CONTRIBUTING.zh-CN.md)（[English Contributing Guide](../CONTRIBUTING.md)）并发起 [Pull Request](https://github.com/hongmaple0820/magpie-plugin-pack/pulls)。

---

## 许可证

> **免费非商用 · 允许二次开发 · 必须保留署名与上游 · 商用需联系作者付费授权**

本项目采用 **[《Magpie Plugin Pack 社区许可协议 v1.0》](../LICENSE)**（基础文本为 PolyForm Noncommercial License 1.0.0，叠加署名与商用授权附加条款）。

| 你可以 | 你必须 | 你不可以 |
| :--- | :--- | :--- |
| ✅ 免费下载、运行、修改源码 | 📌 保留 `LICENSE` 文件与版权声明 | ❌ 任何直接或间接商业收益（售卖、付费中转号池、订阅、广告变现、公司生产部署等） |
| ✅ 基于源码二次开发（含闭源修改） | 📌 在 README 与界面/发行说明中显著标注原作者与上游仓库 | ❌ 将本项目或其衍生品打包进付费产品 |
| ✅ 用于个人学习、研究、教学、非营利场景 | 📌 衍生产品附带本协议全文或永久链接 | ❌ 用于任何违法、侵权或违背公序良俗的用途 |
| ✅ 非盈利性的公开演示与社区分享 | 📌 不得暗示原作者为你的衍生品背书 | ❌ 使用「Magpie Plugin Pack」「鹊巢」「鹊楼」「鸿枫」「hongmaple」作为你的商标或产品名 |

### 署名与上游声明（强制）

任何二次分发与衍生作品，请在说明文档首部与程序界面/发行说明中显著注明：

```text
本项目基于 Magpie Plugin Pack (magpie-nest / magpie-hud) 二次开发
原作者：鸿枫 / hongmaple
上游仓库：https://github.com/hongmaple0820/magpie-plugin-pack
本项目遵循《Magpie Plugin Pack 社区许可协议 v1.0》：见 LICENSE 文件
```

### 商业授权

**任何商业用途必须事先取得作者的书面授权并支付授权费用。** 未获授权的商业使用均属违约，作者保留追究法律责任的权利。

授权申请请说明：使用主体 / 使用场景 / 部署形态 / 预期营收规模 / 授权期限。

- 邮箱：**[2496155694@qq.com](mailto:2496155694@qq.com)**（主题请注明「Magpie Plugin Pack 商业授权」）
- 微信：**`mapleCx330`**
- QQ：**`2496155694`**
- 作者官网：**[https://scale-os.hongmaple.top/](https://scale-os.hongmaple.top/)**
- 项目官网：**[https://hongmaple0820.github.io/magpie-plugin-pack/](https://hongmaple0820.github.io/magpie-plugin-pack/)**
- 上游仓库 Issues：**[https://github.com/hongmaple0820/magpie-plugin-pack/issues](https://github.com/hongmaple0820/magpie-plugin-pack/issues)**

### 免责声明

本项目按 **「现状」（AS IS）** 提供，不附带任何明示或默示担保。使用、修改、部署、分发本项目的**全部风险（含上游网页协议变更、限流或第三方账号封禁风险）由使用者自行承担**；因使用本项目导致的任何直接或间接损失，作者不承担任何责任，且无义务提供更新、维护或技术支持。在适用法律允许的最大范围内，作者的赔偿责任上限为零。

---

## 知识星球、作者与打赏支持

**作者：** 鸿枫 / hongmaple · 微信：`mapleCx330` · QQ：`2496155694` · 作者官网：[https://scale-os.hongmaple.top/](https://scale-os.hongmaple.top/) · 项目官网：[https://hongmaple0820.github.io/magpie-plugin-pack/](https://hongmaple0820.github.io/magpie-plugin-pack/) · 邮箱：[2496155694@qq.com](mailto:2496155694@qq.com)

### 🪐 知识星球 · 枫琳agent社群（¥99/年）

加入 **枫琳agent社群**（星主：夏韵鸿枫 / 鸿枫），和认真的 AI 编码开发者一起成长：

- 专属技能包和配置模板
- 深度实战案例拆解
- 社区专家 1v1 答疑
- 新功能优先体验权

> 📌 直达链接：[https://t.zsxq.com/6T5Eq](https://t.zsxq.com/6T5Eq)
>
> ⚠️ 边界说明：知识星球为个人/开发者进阶学习社群，**不等同于商业授权**；任何商业用途须通过邮箱或作者官网单独签署商业授权协议。

<p align="center">
  <img src="../docs/assets/zsxq.jpg" alt="枫琳agent社群 · 知识星球" width="220" />
</p>

### ☕ 自愿赞赏

鹊巢插件包聚合了 **27 家网页版 / IDE AI 渠道（`magpie-nest`）** 与 **本机 AI Coding Agent 原生桌面 HUD + 7 个 MCP 工具（`magpie-hud`）**。如果这套插件为你节省了时间或提升了开发体验，欢迎自愿赞赏支持持续协议维护与社区迭代。

> 赞赏完全自愿，不影响你依许可证享有的任何非商业使用权。

<p align="center">
  <img src="../docs/assets/wxPay.jpg" alt="微信赞赏" width="220" />
  &nbsp;&nbsp;&nbsp;&nbsp;
  <img src="../docs/assets/zfb.jpg" alt="支付宝赞赏" width="220" />
</p>

**交流反馈与关注作者：**

| 渠道 | 地址 |
| --- | --- |
| 知识星球 | **枫琳agent社群**（¥99/年）：https://t.zsxq.com/6T5Eq （个人进阶学习社群，非商业授权） |
| 微信公众号 | **鸿枫技术栈**（下方扫码关注，获取更新动态与技术实战分享） |
| X (Twitter) | https://x.com/hongmaple0820 |
| B 站（Bilibili） | https://space.bilibili.com/435181713 |
| 微信 | `mapleCx330`（作者微信，技术合作与商业授权咨询） |
| QQ | `2496155694`（作者 QQ，技术合作与商业授权咨询） |
| QQ 群 | `628043364`（技术交流、问题反馈；**商业授权请走邮箱、官网或联系作者微信/QQ**） |
| 邮箱 | [2496155694@qq.com](mailto:2496155694@qq.com) |
| 作者官网 | https://scale-os.hongmaple.top/ |
| 项目官网 | https://hongmaple0820.github.io/magpie-plugin-pack/ |
| GitHub 上游 | https://github.com/hongmaple0820/magpie-plugin-pack |

<p align="center">
  <img src="../docs/assets/wechat-mp.png" alt="微信公众号：鸿枫技术栈" width="200" />
  <br/>
  <sub>微信公众号：<strong>鸿枫技术栈</strong></sub>
</p>
