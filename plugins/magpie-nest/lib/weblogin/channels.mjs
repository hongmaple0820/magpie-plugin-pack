// Per-channel web-login rules, ported from ChatLink's tokenExtractionConfig
// (F:/maple/ChatLink/src/main/oauth/tokenExtractionConfig.ts) and the nest's
// own channel constants. Each entry says: which page to open, which domains
// to watch, and where the token lives — cookie, localStorage, or a network
// header. The storage shape of each channel's plugin then decides which
// credentials the login lands as (access, ticket, sessionToken, …).

export const WEB_LOGIN_CHANNELS = {
  "zai-web": {
    provider: "zai",
    loginUrl: "https://chat.z.ai",
    targetDomains: ["z.ai", "chat.z.ai"],
    tokenSources: [
      { type: "localStorage", key: "token" },
      { type: "cookie", key: "token" },
    ],
    windowTitle: "Z.ai 一键登录",
    timeoutMs: 240000,
  },
  glm: {
    provider: "glm",
    loginUrl: "https://chatglm.cn",
    targetDomains: ["chatglm.cn"],
    tokenSources: [{ type: "cookie", key: "chatglm_refresh_token" }],
    windowTitle: "GLM 一键登录",
    timeoutMs: 240000,
  },
  qwen: {
    provider: "qwen",
    loginUrl: "https://www.qianwen.com",
    targetDomains: ["qianwen.com", "aliyun.com"],
    // 优先抓真实的登录态 ticket，并收齐整套 cookie（含 _qk_bx_um_v1 与 WAF cookie）
    tokenSources: [
      { type: "cookie", key: "tongyi_sso_ticket" },
      { type: "cookie", key: "login_aliyunid_ticket" },
      { type: "cookie", key: "_qk_bx_um_v1" },
    ],
    extraCookies: true,
    windowTitle: "Qwen 一键登录",
    timeoutMs: 240000,
  },
  "qwen-ai": {
    provider: "qwen-ai",
    loginUrl: "https://chat.qwen.ai",
    targetDomains: ["qwen.ai", "chat.qwen.ai"],
    // 实测（2026-11-10）：裸 Bearer 会被阿里 WAF 拦（返回挑战页）；令牌在
    // localStorage 的 qwen_access_token_state（JSON 内 .token，281 字符），
    // WAF 放行还要整套浏览器 cookie。主令牌抓 state，extraCookies 全抓。
    tokenSources: [
      { type: "localStorage", key: "qwen_access_token_state", jsonField: "token" },
    ],
    extraCookies: true,
    windowTitle: "Qwen AI 一键登录",
    timeoutMs: 240000,
  },
  kimi: {
    provider: "kimi",
    loginUrl: "https://www.kimi.com",
    targetDomains: ["kimi.com"],
    // 实测（2026-11-10）：kimi 网页版把令牌写在 localStorage 的 access_token，
    // 请求头里并没有 Bearer——ChatLink 的 networkHeader 规则在当前版本抓不到，
    // 只盯着它会导致「登录成功但超时」。localStorage 放第一位。
    tokenSources: [
      { type: "localStorage", key: "access_token" },
      { type: "networkHeader", key: "token", urlPattern: "*://*.kimi.com/*", extractPattern: "^Bearer\\s+(.+)$" },
    ],
    windowTitle: "Kimi 一键登录",
    timeoutMs: 240000,
  },
  doubao: {
    provider: "doubao",
    loginUrl: "https://www.doubao.com",
    targetDomains: ["doubao.com"],
    // 必须等真正的登录态 cookie（sessionid / sessionid_ss）出现，绝不能用匿名访客也会有的 ttwid，
    // 否则未登录就会被误判完成并提前关窗。整套 cookie（含 ttwid）通过 extraCookies 一并收齐。
    tokenSources: [
      { type: "cookie", key: "sessionid" },
      { type: "cookie", key: "sessionid_ss" },
    ],
    extraCookies: true,
    extraQuery: true,
    // 指纹参数只在页面发对话请求时出现在 URL 里，登录动作本身不产生。
    // 拿到会话后自动在页面里发一条消息，把 fp/msToken/a_bogus 带出来。
    // 指纹只在页面发对话请求时出现在 URL 里。触发前先把页面导到对话页并等输入框
    // 就绪（首页落地页点不到），再注入一条消息。
    triggerChat: {
      text: "reply with exactly: OK",
      navigate: "https://www.doubao.com/chat/",
      readySelector: "textarea",
      readyMs: 20000,
    },
    windowTitle: "Doubao 一键登录",
    timeoutMs: 240000,
  },
  perplexity: {
    provider: "perplexity",
    loginUrl: "https://www.perplexity.ai",
    targetDomains: ["perplexity.ai"],
    tokenSources: [
      { type: "cookie", key: "__Secure-next-auth.session-token" },
      { type: "cookie", key: "next-auth.session-token" },
    ],
    extraCookies: true,
    windowTitle: "Perplexity 一键登录",
    timeoutMs: 240000,
  },
  raccoon: {
    provider: "raccoon",
    loginUrl: "https://xiaohuanxiong.com",
    targetDomains: ["xiaohuanxiong.com"],
    // 实测（2026-11-10）：登录态是 cookie xhx_token（432 字符），
    // 旧规则里的 sessionid 不存在。整套 cookie 随行（extraCookies）更稳。
    tokenSources: [
      { type: "cookie", key: "xhx_token" },
      { type: "cookie", key: "sessionid" },
    ],
    extraCookies: true,
    windowTitle: "Raccoon 一键登录",
    timeoutMs: 240000,
  },
  "deepseek-web": {
    provider: "deepseek-web",
    loginUrl: "https://chat.deepseek.com",
    targetDomains: ["deepseek.com", "chat.deepseek.com"],
    tokenSources: [
      { type: "localStorage", key: "userToken", jsonField: "value" },
      { type: "networkHeader", key: "authorization", extractPattern: "^Bearer\\s+(.+)$" },
    ],
    extraCookies: true,
    extraHeaderKeys: ["x-hif-dliq", "x-hif-leim", "x-client-version"],
    packJson: "deepseek-web",
    windowTitle: "DeepSeek 一键登录",
    timeoutMs: 240000,
  },
  "chatgpt-web": {
    provider: "chatgpt-web",
    loginUrl: "https://chatgpt.com",
    targetDomains: ["chatgpt.com", "openai.com"],
    tokenSources: [
      { type: "sessionFetch", url: "/api/auth/session", jsonField: "accessToken" },
      { type: "networkHeader", key: "authorization", extractPattern: "^Bearer\\s+(.+)$" },
    ],
    extraCookies: true,
    extraHeaderKeys: ["oai-device-id", "oai-client-version", "oai-client-build-number"],
    packJson: "chatgpt-web",
    windowTitle: "ChatGPT 一键登录",
    timeoutMs: 240000,
  },
};

export function webLoginChannel(providerId) {
  return WEB_LOGIN_CHANNELS[providerId] ?? null;
}
