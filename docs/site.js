(() => {
  const REPO_URL = 'https://github.com/hongmaple0820/magpie-plugin-pack'
  const STORAGE_LANG = 'magpie.pack.site.lang'
  const STORAGE_THEME = 'magpie.pack.site.theme'

  const ICONS = {
    'magpie-nest': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><defs><linearGradient id="nestSky" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#243353"/><stop offset="1" stop-color="#0d1420"/></linearGradient><linearGradient id="nestBowl" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#9a6a33"/><stop offset="1" stop-color="#5c3a16"/></linearGradient><linearGradient id="nestTail" x1="1" x2="0" y1="1" y2="0"><stop offset="0" stop-color="#12404b"/><stop offset="1" stop-color="#46cbe2"/></linearGradient></defs><rect width="128" height="128" rx="28" fill="url(#nestSky)"/><path d="M68 76 C56 62 46 48 38 36 C33 29 30 24 26 19 C33 23 38 29 44 37 C52 49 60 60 72 70 Z" fill="url(#nestTail)"/><ellipse cx="74" cy="66" rx="17" ry="14" fill="#f2f5f7"/><path d="M56 59 Q68 51 83 57 Q76 67 63 68 Q55 65 56 59 Z" fill="#20242c"/><circle cx="88" cy="50" r="12" fill="#20242c"/><circle cx="92" cy="48" r="2.2" fill="#ffc44d"/><path d="M99 48 L110 51.5 L99 55 Z" fill="#ffc44d"/><path d="M20 90 Q64 82 108 90 Q104 112 64 116 Q24 112 20 90 Z" fill="url(#nestBowl)"/><ellipse cx="42" cy="88" rx="7.5" ry="6.5" fill="#f59f1b"/><ellipse cx="64" cy="92" rx="9" ry="7" fill="#38bdf8"/><ellipse cx="84" cy="88" rx="7" ry="6" fill="#e9558c"/></svg>`,
    'magpie-hud': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><defs><linearGradient id="hudSky" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#243353"/><stop offset="1" stop-color="#0d1420"/></linearGradient><linearGradient id="hudCyan" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stop-color="#7fd8ea"/><stop offset="0.55" stop-color="#38bdf8"/><stop offset="1" stop-color="#1f7288"/></linearGradient><linearGradient id="hudGold" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stop-color="#ffd98a"/><stop offset="1" stop-color="#f59f1b"/></linearGradient></defs><rect width="128" height="128" rx="28" fill="url(#hudSky)"/><circle cx="64" cy="54" r="28" fill="none" stroke="#ffffff" stroke-opacity=".14" stroke-width="5.5"/><circle cx="64" cy="54" r="28" fill="none" stroke="url(#hudCyan)" stroke-width="5.5" stroke-linecap="round" stroke-dasharray="128 176" transform="rotate(-90 64 54)"/><path d="M24 94 Q64 78 104 94 L94 98 Q64 87 34 98 Z" fill="url(#hudCyan)"/><path d="M36 96 L92 96 L88 108 L40 108 Z" fill="#18253d" stroke="#38bdf8" stroke-opacity=".45" stroke-width="1.5"/><rect x="49" y="99" width="8" height="6" rx="1.5" fill="url(#hudGold)"/><rect x="60" y="99" width="8" height="6" rx="1.5" fill="url(#hudGold)" opacity=".85"/><rect x="71" y="99" width="8" height="6" rx="1.5" fill="#34d399"/><path d="M47 59 Q58 46 77 45 Q70 55 59 61 L51 66 Z" fill="#f2f5f7"/><circle cx="71" cy="48" r="1.8" fill="#ffd98a"/></svg>`,
  }

  const PLUGINS = [
    {
      id: 'magpie-nest',
      version: '0.3.0',
      depsLabel: { en: '0 runtime deps', zh: '零运行依赖' },
      testCmd: 'npm --workspace=plugins/magpie-nest test && npm run smoke:nest',
      installCmd: 'magpie plugin add "<path-to-repo>/plugins/magpie-nest"',
      en: {
        title: 'Magpie Nest (鹊巢)',
        subtitle: 'plugins/magpie-nest · 27 Web-Session & IDE AI Channels',
        summary: 'One zero-dependency omnibus package exporting 27 isolated nest-* AI providers — each signed in independently with Coding-Agent Tool Bridge, RiskGuard v2 anti-ban guardrails, and one-click browser/OAuth login.',
        tags: ['27 Channels', 'nest-* Isolated', 'Tool Bridge', 'RiskGuard v2'],
        highlights: [
          '10 web-session channels with zero-dependency CDP one-click browser login (Chrome/Edge auto-discovery, proxy passthrough, multi-account pools)',
          '5 pure-API automated OAuth / WeChat QR / SMS flows (Gemini Code Assist, TRAE CN/Global, LobsterAI, Raccoon, Loomy)',
          'Coding-Agent Tool Bridge (lib/bridge/toolBridge.mjs) adds tools / tool_calls & multi-turn memory to web channels',
          'RiskGuard v2 strict serialization (maxConcurrency: 1), jitter, 429 + Retry-After failover, and HUD cooldown sync',
        ],
        quickSample: `magpie plugin login nest-inkstone\nmagpie provider test nest-inkstone\nmagpie quota`,
      },
      zh: {
        title: '鹊巢 · magpie-nest',
        subtitle: 'plugins/magpie-nest · 27 家网页版 / IDE AI 渠道合订',
        summary: '零运行时依赖的 27 渠道合订包，统一使用 nest-* 独立命名空间；一次安装、各自登录互不影响，内置 Coding-Agent 工具调用桥、RiskGuard v2 防封护栏与一键浏览器 / OAuth 登录。',
        tags: ['27 家渠道', 'nest-* 零冲突', '工具调用桥', 'RiskGuard v2'],
        highlights: [
          '10 家网页渠道支持零依赖手写 CDP 一键弹窗抓令牌，自动发现 Chrome/Edge、透传代理并支持同渠道多账号池',
          '5 家纯 API 自动化 OAuth / 微信扫码 / 短信登录（Gemini Code Assist、TRAE 国内外、LobsterAI、Raccoon、Loomy）',
          '内置 Coding-Agent 工具调用桥（lib/bridge/toolBridge.mjs），让网页渠道具备 tools / tool_calls 与多轮记忆',
          'RiskGuard v2 单账号严格串行、拟人抖动、429 + Retry-After 自动切号，并实时同步冷却状态到鹊楼 HUD',
        ],
        quickSample: `magpie plugin login nest-inkstone\nmagpie provider test nest-inkstone\nmagpie quota`,
      },
    },
    {
      id: 'magpie-hud',
      version: '0.3.1',
      depsLabel: { en: '1 dep (fzstd)', zh: '1 个依赖 (fzstd)' },
      testCmd: 'npm --workspace=plugins/magpie-hud test && npm --workspace=plugins/magpie-hud run check',
      installCmd: 'magpie plugin add "<path-to-repo>/plugins/magpie-hud"',
      en: {
        title: 'Magpie HUD (鹊楼)',
        subtitle: 'plugins/magpie-hud · Desktop HUD Panel + 7 MCP Tools',
        summary: 'One plugin, two halves sharing one honest data engine: an always-on-top Windows Desktop HUD & web dashboard (105+ host-aligned agents, 27 session scanners, quota rings, 3D thermal receipt) plus 7 MCP tools.',
        tags: ['105+ Agents', '27 Scanners', '7 MCP Tools', 'Rust + WebView2'],
        highlights: [
          'Full parity with host magpie: 105+ agent definitions, dynamic WSL sync, and 27 local session scanners with strict mtime honesty invariants',
          'Provider quota ring cards, burn rate, smart failover recommendations, 24h/7d/30d/90d cost tracking (unpriced kept explicit), and RiskGuard status',
          '7 MCP tools: list_sessions, send_message, start_session, get_message, list_quotas, get_usage_summary, update_hud_settings',
          'Windows native shell (Rust + WebView2 default + Go Win32 GDI fallback) plus DSH companion channel for in-panel approval replies',
        ],
        quickSample: `# Verify honesty invariants & npm pack tarball\nnpm --workspace=plugins/magpie-hud run check\n\n# Start standalone HUD tests\nnpm --workspace=plugins/magpie-hud test`,
      },
      zh: {
        title: '鹊楼 · magpie-hud',
        subtitle: 'plugins/magpie-hud · 桌面悬浮 HUD + 7 个 MCP 工具',
        summary: '一个插件两半、共用同一套诚实数据引擎：Windows 常驻桌面悬浮 HUD 与总览面板（105+ Agent 对齐、27 类本地会话扫描、全渠道额度环、3D 热敏算力小票）+ 面向任意 MCP Agent 的 7 个工具。',
        tags: ['105+ Agents', '27 类扫描器', '7 个 MCP 工具', 'Rust + WebView2'],
        highlights: [
          '与宿主 magpie 全量对齐：105+ Agent 定义 + 动态同步 WSL 实例，27 类本地会话扫描严格遵循 mtime 诚实口径',
          '全量渠道额度环卡、烧录率、智能切号推荐、24h/7d/30d/90d 花费统计（对不上价的请求单列 unpriced）与风控冷却视图',
          '7 个 MCP 工具：list_sessions / send_message / start_session / get_message / list_quotas / get_usage_summary / update_hud_settings',
          'Windows 原生桌面壳（Rust + WebView2 默认 + Go Win32 GDI 兜底），并支持安装 DSH 伴生插件在面板侧直接代答审批',
        ],
        quickSample: `# 校验诚实不变量与发布包完整性\nnpm --workspace=plugins/magpie-hud run check\n\n# 运行 magpie-hud 单元测试\nnpm --workspace=plugins/magpie-hud test`,
      },
    },
  ]

  const CHANNELS = [
    { id: 'nest-inkstone', mode: 'direct', badge: 'CN', en: { name: 'Shusheng Inkstone', detail: 'Orbit Agent + TokenPlan API dual channel & credit usage', login: 'Windows client one-click import / Web SSO' }, zh: { name: '书生·端砚', detail: 'Orbit Agent + TokenPlan API 双通道与墨点用量', login: 'Windows 本机端砚一键导入 / 网页 SSO' } },
    { id: 'nest-lobsterai', mode: 'oauth', badge: 'CN', en: { name: 'Youdao LobsterAI', detail: '18 models (DeepSeek V4, Kimi K2.x, Qwen3, MiniMax M3, GLM-5.x), daily check-in', login: 'Loopback OAuth / redirect token' }, zh: { name: '有道 LobsterAI', detail: '18 个模型（DeepSeek V4 / Kimi / Qwen3 / GLM-5.x），每日签到', login: '一键本地回调 OAuth / 粘贴令牌' } },
    { id: 'nest-zai-web', mode: 'browser', badge: 'Global', en: { name: 'Z.ai Web', detail: 'GLM-5.3 / 5.2 / 5.1 / 5 OpenAI-compatible passthrough', login: 'One-click browser login / token' }, zh: { name: 'Z.ai 网页版', detail: 'GLM-5.3 / 5.2 / 5.1 / 5，OpenAI 兼容直通', login: '浏览器一键登录 / 粘贴令牌' } },
    { id: 'nest-opencode-free', mode: 'direct', badge: 'Free', en: { name: 'OpenCode Free Pool', detail: '9 anonymous pool models, zero account or key required', login: 'One-click enable (no input)' }, zh: { name: 'OpenCode 免密通道', detail: '9 个匿名池免费模型，无需账号与密钥', login: '一键启用（无输入）' } },
    { id: 'nest-glm', mode: 'browser', badge: 'CN', en: { name: 'Zhipu ChatGLM Web', detail: 'GLM-5.3 / 5.2 / 5, signed requests + cumulative stream + Tool Bridge', login: 'One-click browser login / refresh token' }, zh: { name: '智谱清言网页版', detail: 'GLM-5.3 / 5.2 / 5，签名请求 + 累积流 + 工具调用桥', login: '浏览器一键登录 / refresh_token' } },
    { id: 'nest-qwen-ai', mode: 'browser', badge: 'Global', en: { name: 'Qwen AI Web (chat.qwen.ai)', detail: '10 models, session-then-message + Tool Bridge', login: 'One-click browser login / web token' }, zh: { name: 'Qwen AI 国际网页版', detail: '10 个模型，先建会话再发消息 + 工具调用桥', login: '浏览器一键登录 / 粘贴令牌' } },
    { id: 'nest-perplexity', mode: 'browser', badge: 'Global', en: { name: 'Perplexity Web', detail: '11 models (Sonar / GPT-5.4 / Claude / Gemini / Grok), SSE patch stream', login: 'One-click browser login / session cookie' }, zh: { name: 'Perplexity 网页版', detail: '11 个模型（Sonar / GPT-5.4 / Claude / Gemini / Grok），SSE 差分流', login: '浏览器一键登录 / 会话 Cookie' } },
    { id: 'nest-kimi-web', mode: 'browser', badge: 'CN', en: { name: 'Kimi Web', detail: 'K3 / K2.7-Code / K2.6 / K2.5, gRPC-Web framing + Tool Bridge', login: 'One-click browser login / access token' }, zh: { name: 'Kimi 网页版', detail: 'K3 / K2.7-Code / K2.6 / K2.5，gRPC-Web 封装 + 工具调用桥', login: '浏览器一键登录 / access_token' } },
    { id: 'nest-qwen-web', mode: 'browser', badge: 'CN', en: { name: 'Tongyi Qianwen Web', detail: '9 Qwen3 models, full multi-turn memory + reasoning + Tool Bridge', login: 'One-click browser login / cookie' }, zh: { name: '通义千问网页版', detail: '9 个 Qwen3 模型，完整多轮记忆 + 思考分片 + 工具调用桥', login: '浏览器一键登录 / Cookie' } },
    { id: 'nest-doubao', mode: 'browser', badge: 'CN', en: { name: 'Doubao Web', detail: 'Real-browser pageStream/pageRequest + multi-turn memory + Tool Bridge', login: 'One-click browser login / cookie' }, zh: { name: '豆包网页版', detail: '真浏览器 pageStream/pageRequest + 多轮记忆 + 工具调用桥', login: '浏览器一键登录 / Cookie' } },
    { id: 'nest-loomy', mode: 'oauth', badge: 'CN', en: { name: 'iFlytek Loomy', detail: '8 models + dynamic catalog + points quota + daily check-in', login: 'SMS verification / session token' }, zh: { name: '讯飞 Loomy', detail: '8 个模型 + 动态目录 + 积分额度 + 每日自动签到', login: '手机短信验证码 / 会话令牌' } },
    { id: 'nest-gemini-code-assist', mode: 'oauth', badge: 'Global', en: { name: 'Gemini Code Assist', detail: 'v1internal native Function Calling (thoughtSignature) + 5h/7d quota', login: 'Google loopback OAuth / JSON' }, zh: { name: 'Gemini Code Assist', detail: 'v1internal 原生 Function Calling（含 thoughtSignature）+ 5h/7d 额度', login: 'Google 本地回调 OAuth / 凭据 JSON' } },
    { id: 'nest-raccoon', mode: 'oauth', badge: 'CN', en: { name: 'SenseTime Raccoon Work', detail: 'Dynamic catalog + points balance + auto-refresh', login: 'WeChat QR polling / browser / token' }, zh: { name: '商汤 Raccoon Work', detail: '动态模型目录 + 积分余额额度 + 自动续期', login: '微信扫码纯 API 轮询 / 浏览器 / 令牌' } },
    { id: 'nest-agnes', mode: 'direct', badge: 'Global', en: { name: 'Agnes AI', detail: 'Text models via API key (image/video not implemented)', login: 'Paste API key' }, zh: { name: 'Agnes AI', detail: '文本模型通道（图像/视频未实现）', login: '粘贴 API Key' } },
    { id: 'nest-deepseek-web', mode: 'browser', badge: 'CN', en: { name: 'DeepSeek Web', detail: 'Bundled sha3 PoW wasm + deferred cleanup + Tool Bridge', login: 'One-click browser login / token JSON' }, zh: { name: 'DeepSeek 网页版', detail: '随包 sha3 PoW wasm + 延迟会话清理 + 工具调用桥', login: '浏览器一键登录 / 令牌 JSON' } },
    { id: 'nest-chatgpt-web', mode: 'browser', badge: 'Exp', en: { name: 'ChatGPT Web (Experimental)', detail: 'Sentinel handshake + local PoW/turnstile + /f/conversation + Tool Bridge', login: 'One-click browser login / access token' }, zh: { name: 'ChatGPT 网页版（实验性）', detail: 'sentinel 握手 + 本地 PoW/turnstile + /f/conversation + 工具桥', login: '浏览器一键登录 / access token' } },
    { id: 'nest-qoder', mode: 'oauth', badge: 'Global', en: { name: 'Alibaba Qoder Global', detail: 'qoder.com · 17 models, COSY encrypted envelope', login: 'Device-code OAuth / PAT' }, zh: { name: '阿里 Qoder 国际版', detail: 'qoder.com · 17 个模型，COSY 加密信封', login: '设备码 OAuth / 粘贴 PAT' } },
    { id: 'nest-qoder-cn', mode: 'oauth', badge: 'CN', en: { name: 'Alibaba Qoder China', detail: 'qoder.cn · 11 models (qmodel_* family)', login: 'Device-code OAuth / PAT' }, zh: { name: '阿里 Qoder 中国版', detail: 'qoder.cn · 11 个模型（qmodel_* 族）', login: '设备码 OAuth / 粘贴 PAT' } },
    { id: 'nest-trae-global', mode: 'oauth', badge: 'Global', en: { name: 'ByteDance TRAE Global', detail: 'trae.ai · ~67 models, SOLO protocol + auto-refresh', login: 'Loopback OAuth / IDE token' }, zh: { name: '字节 TRAE 国际版', detail: 'trae.ai · 实测 67 个模型，SOLO 协议 + 自动续期', login: '一键本地回调 OAuth / IDE 令牌' } },
    { id: 'nest-trae-cn', mode: 'oauth', badge: 'CN', en: { name: 'ByteDance TRAE China', detail: 'trae.cn · ~88 models, SOLO protocol + auto-refresh', login: 'Loopback OAuth / IDE token' }, zh: { name: '字节 TRAE 中国版', detail: 'trae.cn · 实测 88 个模型，SOLO 协议 + 自动续期', login: '一键本地回调 OAuth / IDE 令牌' } },
    { id: 'nest-workbuddy-ai', mode: 'oauth', badge: 'Global', en: { name: 'Tencent WorkBuddy Global', detail: 'workbuddy.ai · 21 models, OpenAI-compatible', login: 'One-click OAuth / token' }, zh: { name: '腾讯 WorkBuddy 国际版', detail: 'workbuddy.ai · 21 个模型，OpenAI 兼容', login: 'OAuth 一键登录 / 粘贴令牌' } },
    { id: 'nest-workbuddy', mode: 'oauth', badge: 'CN', en: { name: 'Tencent WorkBuddy China', detail: 'workbuddy.cn · 17 models via copilot.tencent.com', login: 'One-click OAuth / token' }, zh: { name: '腾讯 WorkBuddy 中国版', detail: 'workbuddy.cn · 17 个模型（copilot.tencent.com）', login: 'OAuth 一键登录 / 粘贴令牌' } },
    { id: 'nest-codebuddy', mode: 'oauth', badge: 'CN', en: { name: 'Tencent CodeBuddy China', detail: 'copilot.tencent.com · dedicated CodeBuddy product slot', login: 'One-click OAuth / token' }, zh: { name: '腾讯 CodeBuddy 中国版', detail: 'copilot.tencent.com · 与 WorkBuddy 同协议独立产品', login: 'OAuth 一键登录 / 粘贴令牌' } },
    { id: 'nest-autoclaw', mode: 'oauth', badge: 'Global', en: { name: 'Zhipu AutoClaw Global', detail: 'autoglm.ai · 4 models with official client fingerprint headers', login: 'One-click OAuth / token' }, zh: { name: '智谱 AutoClaw 国际版', detail: 'autoglm.ai · 4 个模型，官方客户端指纹头', login: 'OAuth 一键登录 / 粘贴令牌' } },
    { id: 'nest-autoclaw-cn', mode: 'oauth', badge: 'CN', en: { name: 'Zhipu AutoClaw China', detail: 'zhipuai.cn · 4 models for mainland accounts', login: 'SMS login / token' }, zh: { name: '智谱 AutoClaw 国内版', detail: 'zhipuai.cn · 4 个模型，国内独立账号体系', login: '手机验证码登录 / 粘贴令牌' } },
    { id: 'nest-cline', mode: 'oauth', badge: 'Global', en: { name: 'Cline', detail: 'OpenAI-compatible dynamic catalog (Free / Recommended / Cline Pass)', login: 'Device-code OAuth / workos token' }, zh: { name: 'Cline', detail: 'OpenAI 兼容，动态拉取免费 / 推荐 / Cline Pass 模型目录', login: '浏览器设备码 OAuth / workos 令牌' } },
    { id: 'nest-minimax', mode: 'oauth', badge: 'CN', en: { name: 'MiniMax Code China', detail: 'Anthropic Messages bridge · M3.1-Flash / M3 / M2.7-highspeed / M2.7', login: 'Device-code OAuth' }, zh: { name: 'MiniMax Code 中国版', detail: 'Anthropic Messages 端点，M3.1-Flash / M3 / M2.7 系列', login: '设备码 OAuth' } },
  ]

  const UI = {
    en: {
      navOverview: 'Overview',
      navPlugins: 'Plugins',
      navChannels: '27 Channels',
      navInstall: 'Install',
      navContrib: 'Contributing',
      navSponsor: 'License & Sponsor',
      langLabel: '中文',
      themeDark: 'Dark',
      themeLight: 'Light',
      eyebrow: 'Open Source · 27 Web/IDE Channels · Desktop HUD + 7 MCP Tools',
      heroTitlePre: 'Two Independent Plugins for',
      heroTitleGrad: 'Magpie & Local AI Agents',
      heroLead: 'Install magpie-nest for 27 isolated web-session & IDE AI channels with Coding-Agent Tool Bridge and RiskGuard v2, and magpie-hud for an always-on-top native Desktop HUD, 105+ host-aligned agents, 27 session scanners, and 7 MCP tools.',
      ctaExplore: 'Explore Plugins',
      ctaChannels: 'Browse 27 Channels',
      ctaInstall: 'Install Commands',
      metricChannels: 'Web & IDE Channels',
      metricAgents: 'Host-Aligned Agents',
      metricScanners: 'Session Scanners',
      metricMcp: 'MCP Agent Tools',
      pluginsTitle: 'Two Independent Plugins',
      pluginsDesc: 'Each package under plugins/ is a standard OpenCode v1 plugin you can install, enable, or update on its own. Click Read Docs for full capabilities, login flows, and test commands.',
      showcaseCaption: 'Magpie HUD (鹊楼) preview: frameless floating top HUD pill, desktop pet Xiaoque, overview dashboard with 24h usage curves, and interactive 3D thermal compute receipt.',
      shotBar: 'Floating HUD (bar / notch): brand orb, agent chips, 24h usage, tightest quota ring, collapse arrow.',
      shotDock: 'Side dock: snaps to the left / right screen edge automatically and returns to the bar when dragged back.',
      shotSessions: 'Dashboard · sessions: all seven views render, live/pending/done colouring, TOKEN totals.',
      shotQuotas: 'Quotas: high-risk alert with switchable backup channels, live 429 log, native subscription windows.',
      shotUsage: 'Usage & performance: dual-ledger banner, token totals, cache hit rate, gateway P95 latency.',
      shotIntel: 'Intel radar: reset cross-check across users / vendors, distinguishing pending notices from confirmed resets.',
      shotSettings: 'Settings · pet: three skins and idle / working / pending / pat / sleepy mood previews.',
      shotReceipt: '3D thermal receipt: dual-ledger reconciliation, engine breakdown, cache savings, rate-limit marker.',
      shotChannels: 'Magpie → Providers: 27 nest-* channels listed independently with no community-plugin clash.',
      shotCoexist: 'HUD over the host window: stays on top, draggable, pet moves independently.',
      readDocs: 'Read Docs',
      sourceLink: 'Source',
      channelsTitle: '27-Channel Directory (magpie-nest)',
      channelsDesc: 'Every channel uses an isolated nest-* namespace with independent credentials. Vendors with China & Global editions ship both. Click any Provider ID to copy it.',
      filterAll: 'All (27)',
      filterBrowser: 'Browser Login (9)',
      filterOauth: 'OAuth / QR / SMS (15)',
      filterDirect: 'Client Import / Direct (3)',
      searchPh: 'Search provider ID, vendor, or model…',
      noMatch: 'No matching channels found. Try another keyword or switch category.',
      installTitle: 'Interactive Install & CLI Command Builder',
      installDesc: 'Select the plugins you want to install, choose your platform or workflow, and copy ready-to-run commands.',
      selectAll: 'Select Both',
      tabWindows: 'Windows (PowerShell)',
      tabUnix: 'macOS / Linux (Bash)',
      tabVerify: 'Login & Verify',
      copyBtn: 'Copy',
      copiedBtn: 'Copied ✓',
      archTitle: 'Engineering Principles & Guardrails',
      archDesc: 'Built for reliability, zero-conflict isolation, honest telemetry, and cross-platform testability.',
      pillars: [
        { num: '01 · ZERO-CONFLICT', title: 'Isolated nest-* Namespace & Decoupled Packs', desc: 'All 27 channels share zero state and never collide with community plugins. magpie-nest and magpie-hud install, test, and publish independently.' },
        { num: '02 · RISKGUARD V2', title: 'Tool Bridge & Anti-Ban Protection', desc: 'Per-account serialization (maxConcurrency: 1), jitter, 402/risk detection, and 429 + Retry-After failover keep web channels safe while Tool Bridge powers coding agents.' },
        { num: '03 · HONESTY-FIRST HUD', title: 'Truthful Telemetry & Dual Native Shells', desc: '27 local session scanners follow strict mtime honesty invariants, unpriced spend stays explicit, and Windows ships Rust + WebView2 with Go Win32 GDI fallback.' },
      ],
      contribTitle: 'Open-Source Contributing',
      contribDesc: 'Bug fixes, upstream protocol drift patches, new AI channel adapters, translations, and Desktop HUD enhancements are all warmly welcome!',
      steps: [
        { n: '01', title: 'Fork & Clone', desc: 'Fork the repo on GitHub, run npm install (only fzstd for HUD), and create a feature branch.' },
        { n: '02', title: 'Edit or Add Channel', desc: 'Keep entry index.mjs pure (plugin functions only) and isolate new channels under lib/<id>/.' },
        { n: '03', title: 'Run Verification Gate', desc: 'Run npm test, hud honesty/packaging checks, and smoke:nest before opening a PR.' },
        { n: '04', title: 'Submit a PR', desc: 'Use Conventional Commits and never include cookies, tokens, secrets, or local paths.' },
      ],
      contribGuideBtn: 'Read CONTRIBUTING.md',
      contribIssueBtn: 'Open an Issue',
      contribPrBtn: 'Submit a PR',
      contribLicenseBtn: 'Community License v1.0',
      sponsorSectionTitle: 'Knowledge Planet, Sponsorship & License',
      sponsorSectionDesc: 'Join our Knowledge Planet developer community, support open-source maintenance voluntarily, or review Community License v1.0 & commercial licensing contacts.',
      planetPill: '¥99 / year',
      planetTitle: 'Knowledge Planet',
      planetDesc: 'Grow together with serious AI coding developers in 枫琳agent社群 (hosted by 夏韵鸿枫 / 鸿枫).',
      planetCommunityName: '枫琳agent社群',
      planetPerk1: 'Exclusive skill packs & config templates',
      planetPerk2: 'Deep real-world case study breakdowns',
      planetPerk3: '1v1 Q&A with community experts',
      planetPerk4: 'Early access to new features',
      planetCta: 'Join Knowledge Planet ↗',
      planetBoundary: 'Personal/developer learning community only — does not grant a commercial license. Commercial use requires a separate written agreement.',
      sponsorCardPill: 'Voluntary',
      licenseCardTitle: 'Magpie Plugin Pack Community License v1.0',
      licenseCardDesc: 'Built on PolyForm Noncommercial License 1.0.0 plus attribution and commercial licensing terms. Free to use, study, fork, and modify for noncommercial purposes; credit the author & upstream repository; contact the author for commercial licensing.',
      licTagFree: 'Noncommercial Free',
      licTagDerive: 'Derivatives Allowed',
      licTagCredit: 'Attribution Required',
      licTagComm: 'Commercial: Paid License',
      contactAuthorLabel: 'Author',
      contactEmailLabel: 'Email (Commercial License)',
      contactWechatLabel: 'WeChat (Author)',
      contactQqIdLabel: 'QQ (Author)',
      contactWebsiteLabel: 'Author Website',
      contactQqLabel: 'QQ Group (Tech Discussion)',
      contactPlanetLabel: 'Knowledge Planet',
      contactXLabel: 'X (Twitter)',
      contactBilibiliLabel: 'Bilibili',
      contactGithubLabel: 'GitHub Upstream',
      readLicenseBtn: 'Read Full License ↗',
      commercialInquiryBtn: 'Commercial Licensing Inquiry',
      sponsorCardTitle: 'Voluntary Sponsorship',
      sponsorCardDesc: 'If Magpie Nest (27 AI channels) or Magpie HUD saved you time, voluntary sponsorship helps fund ongoing protocol updates and community maintenance. Completely optional — never affects your noncommercial license rights.',
      qrWechat: 'WeChat Pay',
      qrAlipay: 'Alipay',
      qrZoomHint: 'Scan with WeChat · Click to zoom',
      qrZoomHintAli: 'Scan with Alipay · Click to zoom',
      qrZoomHintZsxq: 'Scan to join · Click to zoom',
      qrZoomHintOa: 'Scan to follow · Click to zoom',
      oaPill: 'WeChat Official Account',
      oaTitle: 'WeChat Official Account · 鸿枫技术栈',
      oaDesc: 'Scan to follow release updates, Agent engineering notes, and open-source tutorials.',
      footerPlanet: 'Knowledge Planet',
      footerText: 'Community License v1.0 (Noncommercial Free) · By 鸿枫 / hongmaple',
      closeLabel: 'Close',
      drawerOverview: 'Core Capabilities',
      drawerInstall: 'Install Command',
      drawerQuick: 'Quick Usage',
      drawerVerify: 'Verification Command',
    },
    zh: {
      navOverview: '概览',
      navPlugins: '双插件',
      navChannels: '27 渠道',
      navInstall: '安装配置',
      navContrib: '参与开源',
      navSponsor: '许可与打赏',
      langLabel: 'EN',
      themeDark: '暗色',
      themeLight: '亮色',
      eyebrow: '开源免费 · 27 家网页/IDE AI 渠道 · 桌面 HUD + 7 个 MCP 工具',
      heroTitlePre: '鹊巢插件包',
      heroTitleGrad: '27 渠道聚合与本机 Agent 桌面 HUD',
      heroLead: '包含两个互相独立的标准 OpenCode v1 插件：magpie-nest 一次安装接入 27 家网页版 / IDE AI 渠道（内置工具调用桥与 RiskGuard v2）；magpie-hud 提供常驻桌面 HUD、105+ Agent 对齐、27 类本地会话扫描与 7 个 MCP 工具。',
      ctaExplore: '了解两个插件',
      ctaChannels: '浏览 27 家渠道',
      ctaInstall: '生成安装命令',
      metricChannels: '网页 / IDE 渠道',
      metricAgents: '宿主对齐 Agent',
      metricScanners: '本地会话扫描器',
      metricMcp: 'MCP 工具数',
      pluginsTitle: '两个互相独立的插件',
      pluginsDesc: 'plugins/ 下两个插件互不依赖，可按需只装一个或全部安装。点击「查看文档」可在当前页面直接查阅完整能力、命令与验证方式。',
      showcaseCaption: '鹊楼（magpie-hud）效果预览：顶部无边框悬浮 HUD 胶囊、桌面小宠「小鹊」、总览面板（含 24h 用量趋势）与 3D 柔性热敏算力小票。',
      shotBar: '顶部常驻 HUD（bar / notch）：品牌球、Agent 胶囊、24h 用量、最紧额度环卡与收起按钮，切横/竖自适应不抖动。',
      shotDock: '侧边竖条 dock：拖贴屏幕左右边缘自动切换，拖回中央恢复横条。',
      shotSessions: '指挥台 · 会话：七个视图全部渲染，在跑 / 待处理 / 刚完成分色，TOKEN 计量有值。',
      shotQuotas: '额度：高危预警并给出可切换备用渠道，实时 429 限流记录，Agent 原生订阅窗口。',
      shotUsage: '用量与性能：双口径横幅、Token 合计、缓存命中率、网关 P95 延迟。',
      shotIntel: '情报雷达：各厂商重置多源交叉核验，区分「待生效预告」与「已确认重置」。',
      shotSettings: '设置 · 桌宠：三套皮肤与「空闲 / 工作中 / 待审批 / 摸头开心 / 打盹」情绪预览。',
      shotReceipt: '3D 热敏小票：双口径核对、Engine 消耗明细、缓存省钱与限流标记。',
      shotChannels: 'Magpie → 供应商：27 个 nest-* 渠道独立列出，不与社区插件冲突。',
      shotCoexist: 'HUD 悬浮于宿主窗口之上：置顶可拖，桌宠可独立拖动。',
      readDocs: '查看文档',
      sourceLink: '源码',
      channelsTitle: '27 家 AI 渠道目录（magpie-nest）',
      channelsDesc: '所有渠道统一采用 nest-* 独立命名空间与独立凭据槽位；国内外分帐号厂商均收录双版本。点击任意 Provider ID 可一键复制。',
      filterAll: '全部 (27)',
      filterBrowser: '浏览器一键登录 (9)',
      filterOauth: 'OAuth / 扫码 / 短信 (15)',
      filterDirect: '客户端导入 / 直连 (3)',
      searchPh: '搜索渠道 ID、厂商或模型名…',
      noMatch: '没有匹配的渠道，请更换关键词或切换分类。',
      installTitle: '交互式安装与 CLI 命令生成器',
      installDesc: '勾选需要安装的插件，切换操作系统或登录验证流程，即可一键复制可执行命令。',
      selectAll: '全选两个插件',
      tabWindows: 'Windows (PowerShell)',
      tabUnix: 'macOS / Linux (Bash)',
      tabVerify: '登录与自测',
      copyBtn: '一键复制',
      copiedBtn: '已复制 ✓',
      archTitle: '工程原则与安全护栏',
      archDesc: '围绕零冲突隔离、防风控保护、诚实数据口径与跨平台自动化校验构建。',
      pillars: [
        { num: '01 · ZERO-CONFLICT', title: 'nest-* 零冲突隔离与双包解耦', desc: '27 个渠道之间零共享状态，绝不覆盖社区单插件；magpie-nest 与 magpie-hud 各自独立安装、测试与发布。' },
        { num: '02 · RISKGUARD V2', title: '工具调用桥与防封护栏', desc: '单账号严格串行、拟人抖动、402/业务风控识别与 429 + Retry-After 自动切号，配合 Tool Bridge 让网页渠道流畅驱动 Coding Agent。' },
        { num: '03 · HONESTY-FIRST HUD', title: '诚实遥测与双原生桌面壳', desc: '27 类会话扫描严格遵守 mtime 诚实口径，未定价费用显式归为 unpriced；Windows 提供 Rust+WebView2 默认壳与 Go GDI 兜底壳。' },
      ],
      contribTitle: '欢迎参与开源共建',
      contribDesc: '无论是修复 Bug、跟进上游协议变更、新增 AI 渠道适配、完善双语文档，还是增强桌面 HUD 体验，都欢迎提 Issue 与 PR！',
      steps: [
        { n: '01', title: 'Fork 并克隆', desc: '在 GitHub Fork 仓库并克隆到本地，执行 npm install（仅 HUD 依赖 fzstd）后新建分支。' },
        { n: '02', title: '开发或新增渠道', desc: '保持入口 index.mjs 纯净（只导出插件函数），新渠道协议代码独立放在 lib/<id>/。' },
        { n: '03', title: '运行全量闸门', desc: '提交前跑通 npm test、HUD 诚实与打包校验以及离线 smoke:nest 检查。' },
        { n: '04', title: '提交 Pull Request', desc: '使用 Conventional Commits 规范，确保不夹带真实 Cookie、Token 或本地路径。' },
      ],
      contribGuideBtn: '阅读贡献指南',
      contribIssueBtn: '提交 Issue',
      contribPrBtn: '发起 PR',
      contribLicenseBtn: '社区许可协议 v1.0',
      sponsorSectionTitle: '知识星球、自愿赞赏与许可协议',
      sponsorSectionDesc: '加入知识星球进阶社群、自愿赞赏支持开源维护，或查看社区许可协议 v1.0 与商业授权联系方式。',
      planetPill: '¥99 / 年',
      planetTitle: '知识星球 · 进阶社群',
      planetDesc: '加入「枫琳agent社群」（星主：夏韵鸿枫 / 鸿枫），和认真的 AI 编码开发者一起成长。',
      planetCommunityName: '枫琳agent社群',
      planetPerk1: '专属技能包和配置模板',
      planetPerk2: '深度实战案例拆解',
      planetPerk3: '社区专家 1v1 答疑',
      planetPerk4: '新功能优先体验权',
      planetCta: '加入知识星球 ↗',
      planetBoundary: '边界说明：知识星球为个人/开发者进阶学习社群，不等同于商业授权；商业用途须走邮箱或官网单独签约。',
      sponsorCardPill: '完全自愿',
      licenseCardTitle: '鹊巢插件包社区许可协议 v1.0',
      licenseCardDesc: '基于 PolyForm Noncommercial License 1.0.0 叠加署名与商用授权条款：非商用免费学习、使用、修改与二次开发；必须保留作者与上游仓库声明；任何商业用途请先联系作者获取书面付费授权。',
      licTagFree: '非商用免费',
      licTagDerive: '允许二次开发',
      licTagCredit: '强制署名与上游',
      licTagComm: '商用需付费授权',
      contactAuthorLabel: '作者',
      contactEmailLabel: '邮箱（商业授权）',
      contactWechatLabel: '微信号（作者）',
      contactQqIdLabel: 'QQ 号（作者）',
      contactWebsiteLabel: '作者官网',
      contactQqLabel: 'QQ 群（技术交流）',
      contactPlanetLabel: '知识星球',
      contactXLabel: 'X (Twitter)',
      contactBilibiliLabel: 'B 站（Bilibili）',
      contactGithubLabel: 'GitHub 上游仓库',
      readLicenseBtn: '查看完整协议 ↗',
      commercialInquiryBtn: '咨询商业授权',
      sponsorCardTitle: '自愿赞赏支持',
      sponsorCardDesc: '如果鹊巢（27 家 AI 渠道）或鹊楼桌面 HUD 为你节省了时间，欢迎自愿赞赏支持持续跟进渠道协议变更与社区维护。赞赏完全自愿，不影响许可证授予的任何非商业使用权。',
      qrWechat: '微信赞赏',
      qrAlipay: '支付宝赞赏',
      qrZoomHint: '微信扫码 · 点击放大',
      qrZoomHintAli: '支付宝扫码 · 点击放大',
      qrZoomHintZsxq: '微信扫码加入 · 点击放大',
      qrZoomHintOa: '微信扫码关注 · 点击放大',
      oaPill: '微信公众号',
      oaTitle: '微信公众号 · 鸿枫技术栈',
      oaDesc: '微信扫码关注，获取版本更新动态、AI Agent 工程实战与开源教程分享。',
      footerPlanet: '知识星球',
      footerText: '社区许可协议 v1.0（非商用免费） · 作者：鸿枫 / hongmaple',
      closeLabel: '关闭',
      drawerOverview: '核心能力',
      drawerInstall: '安装命令',
      drawerQuick: '常用命令',
      drawerVerify: '自测命令',
    },
  }

  function safeStorageGet(key, fallback) {
    try {
      return localStorage.getItem(key) || fallback
    } catch {
      return fallback
    }
  }

  function safeStorageSet(key, val) {
    try {
      localStorage.setItem(key, val)
    } catch {}
  }

  const state = {
    lang: safeStorageGet(STORAGE_LANG, 'en') === 'zh' ? 'zh' : 'en',
    theme: safeStorageGet(STORAGE_THEME, 'dark') === 'light' ? 'light' : 'dark',
    channelFilter: 'all',
    channelSearch: '',
    selectedPkgs: new Set(['magpie-nest', 'magpie-hud']),
    installTab: 'windows',
    activePluginId: null,
  }

  function esc(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
  }

  async function copyText(text, btn) {
    const t = UI[state.lang]
    const prev = btn ? btn.textContent : ''
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text)
      } else {
        const ta = document.createElement('textarea')
        ta.value = text
        ta.style.position = 'fixed'
        ta.style.opacity = '0'
        document.body.appendChild(ta)
        ta.select()
        document.execCommand('copy')
        document.body.removeChild(ta)
      }
      if (btn) {
        btn.textContent = t.copiedBtn
        setTimeout(() => { btn.textContent = prev || t.copyBtn }, 1500)
      }
    } catch {}
  }

  function applyTheme() {
    document.documentElement.setAttribute('data-theme', state.theme)
    const btn = document.getElementById('themeToggle')
    if (btn) {
      const t = UI[state.lang]
      btn.textContent = state.theme === 'dark' ? `☀ ${t.themeLight}` : `☾ ${t.themeDark}`
    }
  }

  function renderStaticCopy() {
    const t = UI[state.lang]
    document.documentElement.lang = state.lang === 'zh' ? 'zh-CN' : 'en'
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const key = el.getAttribute('data-i18n')
      if (key && typeof t[key] === 'string') el.textContent = t[key]
    })
    const langBtn = document.getElementById('langToggle')
    if (langBtn) langBtn.textContent = t.langLabel
    const searchEl = document.getElementById('channelSearch')
    if (searchEl) searchEl.placeholder = t.searchPh
    applyTheme()
  }

  function renderPlugins() {
    const grid = document.getElementById('pluginGrid')
    if (!grid) return
    const t = UI[state.lang]
    grid.innerHTML = PLUGINS.map((p) => {
      const loc = p[state.lang]
      return `
        <article class="plugin-card">
          <div class="plugin-card-head">
            <div class="plugin-icon-wrap" aria-hidden="true">${ICONS[p.id] || ''}</div>
            <div class="plugin-title-col">
              <h3 class="plugin-name">${esc(loc.title)}</h3>
              <div class="plugin-pkg">${esc(loc.subtitle)}</div>
            </div>
            <span class="version-pill">v${esc(p.version)}</span>
          </div>
          <p class="plugin-desc">${esc(loc.summary)}</p>
          <ul class="plugin-bullets">${loc.highlights.map((h) => `<li>${esc(h)}</li>`).join('')}</ul>
          <div class="tag-row">
            <span class="meta-tag accent">${esc(p.depsLabel[state.lang])}</span>
            ${loc.tags.map((tag) => `<span class="meta-tag">${esc(tag)}</span>`).join('')}
          </div>
          <div class="plugin-actions">
            <button type="button" class="btn btn-primary btn-sm" data-open-doc="${esc(p.id)}">${esc(t.readDocs)}</button>
            <a class="btn btn-secondary btn-sm" href="${REPO_URL}/tree/main/plugins/${esc(p.id)}" target="_blank" rel="noreferrer noopener">${esc(t.sourceLink)} ↗</a>
          </div>
        </article>`
    }).join('')

    grid.querySelectorAll('[data-open-doc]').forEach((btn) => {
      btn.addEventListener('click', () => openDrawer(btn.getAttribute('data-open-doc')))
    })
  }

  function renderChannels() {
    const grid = document.getElementById('channelGrid')
    if (!grid) return
    const t = UI[state.lang]
    const q = state.channelSearch.trim().toLowerCase()
    const filtered = CHANNELS.filter((c) => {
      if (state.channelFilter !== 'all' && c.mode !== state.channelFilter) return false
      if (!q) return true
      const hay = `${c.id} ${c.badge} ${c.en.name} ${c.en.detail} ${c.en.login} ${c.zh.name} ${c.zh.detail} ${c.zh.login}`.toLowerCase()
      return hay.includes(q)
    })

    if (!filtered.length) {
      grid.innerHTML = `<p style="grid-column:1/-1;color:var(--text-muted);padding:20px 0;">${esc(t.noMatch)}</p>`
      return
    }

    grid.innerHTML = filtered.map((c) => {
      const loc = c[state.lang]
      const badgeClass = c.badge === 'Free' ? 'emerald' : c.badge === 'Exp' ? 'amber' : ''
      return `
        <article class="channel-card">
          <div class="channel-top">
            <button type="button" class="channel-id-btn" data-copy-id="${esc(c.id)}" title="Click to copy provider ID">${esc(c.id)}</button>
            <span class="meta-tag ${badgeClass}">${esc(c.badge)}</span>
          </div>
          <h3 class="channel-name">${esc(loc.name)}</h3>
          <p class="channel-detail">${esc(loc.detail)}</p>
          <div class="channel-login">${esc(loc.login)}</div>
        </article>`
    }).join('')

    grid.querySelectorAll('[data-copy-id]').forEach((btn) => {
      btn.addEventListener('click', () => copyText(btn.getAttribute('data-copy-id'), btn))
    })
  }

  function buildInstallSnippet() {
    const hasNest = state.selectedPkgs.has('magpie-nest')
    const hasHud = state.selectedPkgs.has('magpie-hud')
    const both = hasNest && hasHud

    if (state.installTab === 'windows') {
      if (both) {
        return [
          'git clone https://github.com/hongmaple0820/magpie-plugin-pack.git',
          'cd magpie-plugin-pack',
          '',
          '# One-shot install for both magpie-nest and magpie-hud (safe to re-run)',
          '.\\install.ps1',
        ].join('\n')
      }
      const lines = [
        'git clone https://github.com/hongmaple0820/magpie-plugin-pack.git',
        'cd magpie-plugin-pack',
        '',
      ]
      if (hasNest) lines.push('magpie plugin add "$PWD\\plugins\\magpie-nest"')
      if (hasHud) lines.push('magpie plugin add "$PWD\\plugins\\magpie-hud"')
      return lines.join('\n')
    }

    if (state.installTab === 'unix') {
      if (both) {
        return [
          'git clone https://github.com/hongmaple0820/magpie-plugin-pack.git',
          'cd magpie-plugin-pack',
          '',
          '# One-shot install for both magpie-nest and magpie-hud (safe to re-run)',
          './install.sh',
        ].join('\n')
      }
      const lines = [
        'git clone https://github.com/hongmaple0820/magpie-plugin-pack.git',
        'cd magpie-plugin-pack',
        '',
      ]
      if (hasNest) lines.push('magpie plugin add "$PWD/plugins/magpie-nest"')
      if (hasHud) lines.push('magpie plugin add "$PWD/plugins/magpie-hud"')
      return lines.join('\n')
    }

    const verifyLines = ['# Sign in, inspect quotas, and run automated checks']
    if (hasNest) {
      verifyLines.push('magpie plugin login nest-inkstone')
      verifyLines.push('magpie provider test nest-inkstone')
      verifyLines.push('magpie quota')
      verifyLines.push('npm run smoke:nest')
    }
    if (hasHud) {
      verifyLines.push('npm --workspace=plugins/magpie-hud run check')
    }
    verifyLines.push('npm test')
    return verifyLines.join('\n')
  }

  function renderInstallBuilder() {
    const selector = document.getElementById('pkgSelector')
    const codeEl = document.getElementById('installCode')
    if (selector) {
      selector.innerHTML = PLUGINS.map((p) => {
        const active = state.selectedPkgs.has(p.id)
        return `<button type="button" class="pkg-toggle${active ? ' is-selected' : ''}" data-toggle-pkg="${esc(p.id)}" aria-pressed="${active}">
          <span class="pkg-check">${active ? '✓' : ''}</span>
          <span>${esc(p.id)} (v${esc(p.version)})</span>
        </button>`
      }).join('')
      selector.querySelectorAll('[data-toggle-pkg]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.getAttribute('data-toggle-pkg')
          if (state.selectedPkgs.has(id) && state.selectedPkgs.size > 1) state.selectedPkgs.delete(id)
          else state.selectedPkgs.add(id)
          renderInstallBuilder()
        })
      })
    }
    if (codeEl) codeEl.textContent = buildInstallSnippet()
    document.querySelectorAll('[data-install-tab]').forEach((btn) => {
      const active = btn.getAttribute('data-install-tab') === state.installTab
      btn.classList.toggle('is-active', active)
      btn.setAttribute('aria-selected', String(active))
    })
  }

  function renderPillarsAndSteps() {
    const t = UI[state.lang]
    const pillarsEl = document.getElementById('pillarsGrid')
    if (pillarsEl) {
      pillarsEl.innerHTML = t.pillars.map((item) => `
        <div class="pillar-card">
          <div class="pillar-num">${esc(item.num)}</div>
          <h3>${esc(item.title)}</h3>
          <p>${esc(item.desc)}</p>
        </div>`).join('')
    }
    const stepsEl = document.getElementById('contribGrid')
    if (stepsEl) {
      stepsEl.innerHTML = t.steps.map((s) => `
        <div class="step-card">
          <div class="step-badge">${esc(s.n)}</div>
          <h4>${esc(s.title)}</h4>
          <p>${esc(s.desc)}</p>
        </div>`).join('')
    }
  }

  function openDrawer(pluginId) {
    const p = PLUGINS.find((item) => item.id === pluginId)
    if (!p) return
    state.activePluginId = pluginId
    const t = UI[state.lang]
    const loc = p[state.lang]
    const backdrop = document.getElementById('docsModal')
    const iconEl = document.getElementById('drawerIcon')
    const titleEl = document.getElementById('drawerTitle')
    const pkgEl = document.getElementById('drawerPkg')
    const bodyEl = document.getElementById('drawerBody')

    if (iconEl) iconEl.innerHTML = ICONS[p.id] || ''
    if (titleEl) titleEl.textContent = `${loc.title} · v${p.version}`
    if (pkgEl) pkgEl.textContent = loc.subtitle

    if (bodyEl) {
      bodyEl.innerHTML = `
        <p style="margin-top:0;color:var(--text-muted);font-size:14.5px;">${esc(loc.summary)}</p>
        <div class="tag-row">
          <span class="meta-tag accent">v${esc(p.version)}</span>
          <span class="meta-tag">${esc(p.depsLabel[state.lang])}</span>
          ${loc.tags.map((tag) => `<span class="meta-tag">${esc(tag)}</span>`).join('')}
        </div>
        <div class="drawer-section">
          <h4>${esc(t.drawerOverview)}</h4>
          <ul class="drawer-list">${loc.highlights.map((h) => `<li>${esc(h)}</li>`).join('')}</ul>
        </div>
        <div class="drawer-section">
          <div class="tabs-bar">
            <h4 style="margin:0;">${esc(t.drawerInstall)}</h4>
            <button type="button" class="btn btn-secondary btn-sm" id="drawerCopyInstall">${esc(t.copyBtn)}</button>
          </div>
          <pre class="code-block">${esc(p.installCmd)}</pre>
        </div>
        <div class="drawer-section">
          <div class="tabs-bar">
            <h4 style="margin:0;">${esc(t.drawerQuick)}</h4>
            <button type="button" class="btn btn-secondary btn-sm" id="drawerCopyQuick">${esc(t.copyBtn)}</button>
          </div>
          <pre class="code-block">${esc(loc.quickSample)}</pre>
        </div>
        <div class="drawer-section">
          <h4>${esc(t.drawerVerify)}</h4>
          <pre class="code-block">${esc(p.testCmd)}</pre>
        </div>
        <div class="contrib-links">
          <a class="btn btn-primary btn-sm" href="${REPO_URL}/blob/main/plugins/${esc(p.id)}/README.md" target="_blank" rel="noreferrer noopener">README.md ↗</a>
          <a class="btn btn-secondary btn-sm" href="${REPO_URL}/tree/main/plugins/${esc(p.id)}" target="_blank" rel="noreferrer noopener">GitHub Source ↗</a>
        </div>`

      const copyInstall = document.getElementById('drawerCopyInstall')
      if (copyInstall) copyInstall.addEventListener('click', () => copyText(p.installCmd, copyInstall))
      const copyQuick = document.getElementById('drawerCopyQuick')
      if (copyQuick) copyQuick.addEventListener('click', () => copyText(loc.quickSample, copyQuick))
    }

    if (backdrop) {
      backdrop.classList.add('is-open')
      backdrop.setAttribute('aria-hidden', 'false')
    }
  }

  function closeDrawer() {
    state.activePluginId = null
    const backdrop = document.getElementById('docsModal')
    if (backdrop) {
      backdrop.classList.remove('is-open')
      backdrop.setAttribute('aria-hidden', 'true')
    }
  }

  function renderAll() {
    renderStaticCopy()
    renderPlugins()
    renderChannels()
    renderInstallBuilder()
    renderPillarsAndSteps()
    if (state.activePluginId) openDrawer(state.activePluginId)
  }

  function init() {
    const langBtn = document.getElementById('langToggle')
    if (langBtn) {
      langBtn.addEventListener('click', () => {
        state.lang = state.lang === 'zh' ? 'en' : 'zh'
        safeStorageSet(STORAGE_LANG, state.lang)
        renderAll()
      })
    }

    const themeBtn = document.getElementById('themeToggle')
    if (themeBtn) {
      themeBtn.addEventListener('click', () => {
        state.theme = state.theme === 'dark' ? 'light' : 'dark'
        safeStorageSet(STORAGE_THEME, state.theme)
        applyTheme()
      })
    }

    document.querySelectorAll('[data-channel-filter]').forEach((pill) => {
      pill.addEventListener('click', () => {
        state.channelFilter = pill.getAttribute('data-channel-filter') || 'all'
        document.querySelectorAll('[data-channel-filter]').forEach((p) => p.classList.toggle('is-active', p === pill))
        renderChannels()
      })
    })

    const searchEl = document.getElementById('channelSearch')
    if (searchEl) {
      searchEl.addEventListener('input', (e) => {
        state.channelSearch = e.target.value || ''
        renderChannels()
      })
    }

    document.querySelectorAll('[data-install-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.installTab = btn.getAttribute('data-install-tab') || 'windows'
        renderInstallBuilder()
      })
    })

    const selectAllBtn = document.getElementById('selectAllPkgs')
    if (selectAllBtn) {
      selectAllBtn.addEventListener('click', () => {
        state.selectedPkgs = new Set(PLUGINS.map((p) => p.id))
        renderInstallBuilder()
      })
    }

    const copyInstallBtn = document.getElementById('copyInstallBtn')
    if (copyInstallBtn) {
      copyInstallBtn.addEventListener('click', () => copyText(buildInstallSnippet(), copyInstallBtn))
    }

    const closeBtn = document.getElementById('drawerClose')
    if (closeBtn) closeBtn.addEventListener('click', closeDrawer)
    const modal = document.getElementById('docsModal')
    if (modal) {
      modal.addEventListener('click', (e) => {
        if (e.target === modal) closeDrawer()
      })
    }
    const lb = document.getElementById('qrLightbox')
    const lbImg = document.getElementById('qrLightboxImg')
    const lbCap = document.getElementById('qrLightboxCaption')
    const lbClose = document.getElementById('qrLightboxClose')
    const lbPrev = document.getElementById('qrLightboxPrev')
    const lbNext = document.getElementById('qrLightboxNext')
    const lbBackdrop = document.getElementById('qrLightboxBackdrop')
    const galleryImgs = Array.from(document.querySelectorAll('.showcase-card img'))
    let lbMode = 'qr'
    let lbIndex = 0

    function openGalleryLightbox(index) {
      if (!lb || !lbImg || !galleryImgs.length) return
      lbMode = 'gallery'
      lbIndex = ((index % galleryImgs.length) + galleryImgs.length) % galleryImgs.length
      const img = galleryImgs[lbIndex]
      const fig = img.closest('figure')
      const capEl = fig ? fig.querySelector('figcaption') : null
      const caption = (capEl && capEl.textContent ? capEl.textContent.trim() : img.alt) || ''
      lbImg.src = img.getAttribute('src') || ''
      lbImg.alt = img.alt || 'Zoomed screenshot'
      if (lbCap) lbCap.textContent = `${lbIndex + 1} / ${galleryImgs.length} · ${caption}`
      lb.classList.remove('is-qr')
      lb.classList.add('is-open')
      lb.setAttribute('aria-hidden', 'false')
    }

    function openQrLightbox(src, rawTitle) {
      if (!lb || !lbImg) return
      lbMode = 'qr'
      const t = UI[state.lang]
      const titleKey =
        rawTitle === 'Alipay' ? 'qrAlipay' :
        rawTitle === 'Knowledge Planet' ? 'planetTitle' :
        rawTitle === 'WeChat Official Account' ? 'oaTitle' : 'qrWechat'
      lbImg.src = src
      lbImg.alt = t[titleKey] || rawTitle || 'Zoomed QR'
      if (lbCap) lbCap.textContent = t[titleKey] || rawTitle || ''
      lb.classList.add('is-qr')
      lb.classList.add('is-open')
      lb.setAttribute('aria-hidden', 'false')
    }

    function closeQrLightbox() {
      if (!lb) return
      lb.classList.remove('is-open')
      lb.setAttribute('aria-hidden', 'true')
    }

    galleryImgs.forEach((img, idx) => {
      img.addEventListener('click', () => openGalleryLightbox(idx))
    })

    document.querySelectorAll('#sponsorship img[data-zoom-src]').forEach((img) => {
      img.addEventListener('click', () => {
        openQrLightbox(img.getAttribute('src') || img.getAttribute('data-zoom-src'), img.getAttribute('data-zoom-title'))
      })
    })
    if (lbPrev) lbPrev.addEventListener('click', () => { if (lbMode === 'gallery') openGalleryLightbox(lbIndex - 1) })
    if (lbNext) lbNext.addEventListener('click', () => { if (lbMode === 'gallery') openGalleryLightbox(lbIndex + 1) })
    if (lbClose) lbClose.addEventListener('click', closeQrLightbox)
    if (lbBackdrop) lbBackdrop.addEventListener('click', closeQrLightbox)

    document.addEventListener('keydown', (e) => {
      if (lb && lb.classList.contains('is-open')) {
        if (e.key === 'Escape') closeQrLightbox()
        else if (e.key === 'ArrowLeft' && lbMode === 'gallery') openGalleryLightbox(lbIndex - 1)
        else if (e.key === 'ArrowRight' && lbMode === 'gallery') openGalleryLightbox(lbIndex + 1)
      } else if (e.key === 'Escape' && state.activePluginId) {
        closeDrawer()
      }
    })

    renderAll()
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init)
  } else {
    init()
  }
})()
