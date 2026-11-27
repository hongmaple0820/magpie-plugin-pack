// Standard Google OAuth 2.0 loopback login for Gemini Code Assist.
// Binds localhost (IPv4 + IPv6) on a dynamic port, exchanges code with
// client_secret (required by Google's token endpoint for this client), and
// returns the same JSON credential shape credOf() expects.

import { randomBytes } from "node:crypto";
import { CLIENT_ID, TOKEN_ENDPOINT } from "./constants.mjs";
import { CLIENT_SECRET } from "./client-secret.mjs";
import { startLoopbackServer } from "../oauth/loopback.mjs";

export const GEMINI_AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
export const GEMINI_USERINFO_ENDPOINT = "https://www.googleapis.com/oauth2/v2/userinfo";
export const GEMINI_CALLBACK_PATH = "/oauth-callback";
export const GEMINI_AUTH_TIMEOUT_MS = 6 * 60 * 1000;

export const GEMINI_SCOPES = [
  "openid",
  "https://www.googleapis.com/auth/cloud-platform",
  "https://www.googleapis.com/auth/userinfo.email",
  "https://www.googleapis.com/auth/userinfo.profile",
  "https://www.googleapis.com/auth/cclog",
  "https://www.googleapis.com/auth/experimentsandconfigs",
];

export function buildGeminiAuthUrl({ port, state, clientId = CLIENT_ID }) {
  const redirectUri = `http://localhost:${port}${GEMINI_CALLBACK_PATH}`;
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: GEMINI_SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    state,
  });
  return {
    url: `${GEMINI_AUTH_ENDPOINT}?${params.toString()}`,
    redirectUri,
  };
}

export async function exchangeGeminiCode({ code, redirectUri, fetcher = fetch, clientId = CLIENT_ID, clientSecret = CLIENT_SECRET }) {
  const form = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri,
    client_id: clientId,
    client_secret: clientSecret,
  });
  const res = await fetcher(TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: form.toString(),
    signal: AbortSignal.timeout(30_000),
  });
  const text = await res.text().catch(() => "");
  if (!res.ok) {
    throw new Error(`gemini: Google 令牌交换失败（HTTP ${res.status}）：${text.slice(0, 200)}`);
  }
  const data = JSON.parse(text);
  if (!data?.access_token) {
    throw new Error("gemini: Google 令牌响应缺少 access_token");
  }
  const expiresIn = Number(data.expires_in) || 3600;
  const expiry = Date.now() + expiresIn * 1000;

  let email = "";
  try {
    const infoRes = await fetcher(GEMINI_USERINFO_ENDPOINT, {
      headers: { Authorization: "Bearer " + data.access_token, Accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
    });
    if (infoRes.ok) {
      const info = await infoRes.json();
      if (typeof info?.email === "string") email = info.email.trim();
    }
  } catch {
    /* userinfo is optional */
  }

  return {
    accessToken: data.access_token,
    refreshToken: typeof data.refresh_token === "string" ? data.refresh_token : "",
    expiry,
    email,
  };
}

export function geminiOAuthMethod() {
  return {
    type: "oauth",
    label: "Google 账号一键登录（浏览器自动回调，推荐）",
    async authorize(_inputs, context = {}) {
      const state = randomBytes(16).toString("hex");
      const server = await startLoopbackServer({
        preferredPort: 0,
        host: "127.0.0.1",
        dualStack: true,
        callbackPath: GEMINI_CALLBACK_PATH,
        timeoutMs: GEMINI_AUTH_TIMEOUT_MS,
        handleRequest(url) {
          const err = url.searchParams.get("error");
          if (err) {
            return { error: `Google 授权被拒绝：${err}` };
          }
          const returnedState = url.searchParams.get("state") || "";
          if (returnedState !== state) {
            return { error: "OAuth state 校验失败，请重新发起登录" };
          }
          const code = url.searchParams.get("code") || "";
          if (!code) {
            return { error: "回调缺少授权码 code" };
          }
          return { done: true, value: { code } };
        },
      });

      const { url, redirectUri } = buildGeminiAuthUrl({ port: server.port, state });
      return {
        url,
        method: "auto",
        instructions: [
          "浏览器将打开 Google 授权页，请登录并点击允许。",
          "授权完成后将自动跳回本地回调地址并完成登录，无需复制粘贴（6 分钟内有效，支持二次验证）。",
        ].join("\n"),
        async callback(_value, ctx = {}) {
          try {
            const { code } = await server.wait(ctx?.signal ?? context?.signal);
            const token = await exchangeGeminiCode({ code, redirectUri });
            const packed = JSON.stringify({
              access_token: token.accessToken,
              refresh_token: token.refreshToken,
              expiry: token.expiry,
            });
            return {
              type: "success",
              access: packed,
              refresh: token.refreshToken,
              key: packed,
              expires: token.expiry,
              ...(token.email ? { accountId: token.email, label: token.email } : {}),
            };
          } catch (error) {
            server.close();
            return { type: "failed", error: String(error?.message ?? error) };
          }
        },
      };
    },
  };
}
