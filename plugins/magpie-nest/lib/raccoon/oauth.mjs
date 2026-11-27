// SenseTime Raccoon Work pure-API WeChat QR polling login & token refresh.
// Zero browser / CDP dependency; avoids the uncatchable office-raccoon:// custom scheme.

import { randomBytes } from "node:crypto";
import { API_BASE } from "./constants.mjs";

export const RACCOON_AUTH_PREFIX = "/api/web/auth/v1";
const POLL_INTERVAL_MS = 2000;
const QR_TIMEOUT_MS = 5 * 60 * 1000;
const CLIENT_HEADERS = {
  "X-Raccoon-Language": "zh",
  "X-Client-Platform": "desktop",
};

export async function fetchRaccoonUserInfo(accessToken, fetcher = fetch) {
  try {
    const res = await fetcher(`${API_BASE}${RACCOON_AUTH_PREFIX}/user_info`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
        ...CLIENT_HEADERS,
      },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return {};
    const body = await res.json().catch(() => null);
    const data = body?.data ?? body ?? {};
    const userId = String(data?.user_id ?? data?.uid ?? data?.id ?? "").trim();
    const nickname = String(data?.nickname ?? data?.name ?? data?.username ?? data?.phone ?? "").trim();
    const officeCode = String(data?.org_code ?? data?.office_code ?? data?.officeCode ?? "").trim();
    return { userId, nickname, officeCode };
  } catch {
    return {};
  }
}

export function generateQrCode() {
  return randomBytes(16).toString("hex");
}

export function buildQrLoginUrl(code) {
  const params = new URLSearchParams({ code, appname: "商汤小浣熊官网" });
  return `${API_BASE}/login/mp?${params.toString()}`;
}

function decodeJwtExpMs(token) {
  try {
    const parts = String(token).split(".");
    if (parts.length !== 3) return undefined;
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    return typeof payload?.exp === "number" ? payload.exp * 1000 : undefined;
  } catch {
    return undefined;
  }
}

export async function pollRaccoonQr(code, fetcher = fetch) {
  try {
    const res = await fetcher(`${API_BASE}${RACCOON_AUTH_PREFIX}/login_with_qrcode_code`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ qrcode_code: code }),
      signal: AbortSignal.timeout(15_000),
    });
    const body = await res.json().catch(() => null);
    if (!body || body.code !== 0 || !body.data) return { status: "pending" };
    const status = String(body.data.status || "");
    if (status === "canceled") return { status: "canceled" };
    if (status === "logging") return { status: "logging" };
    if (status === "success") {
      const accessToken = String(body.data.access_token || "").trim();
      const refreshToken = String(body.data.refresh_token || "").trim();
      if (!accessToken) return { status: "pending" };
      return {
        status: "success",
        accessToken,
        refreshToken,
        expires: decodeJwtExpMs(accessToken) ?? Date.now() + 24 * 3600 * 1000,
      };
    }
  } catch {}
  return { status: "pending" };
}

export async function refreshRaccoonToken(refreshToken, fetcher = fetch) {
  const res = await fetcher(`${API_BASE}${RACCOON_AUTH_PREFIX}/refresh`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...CLIENT_HEADERS },
    body: JSON.stringify({ refresh_token: refreshToken }),
    signal: AbortSignal.timeout(20_000),
  });
  const body = await res.json().catch(() => null);
  if (res.status === 401 || body?.code === 200003) {
    throw Object.assign(new Error("Raccoon Work: 登录态已过期，请重新扫码登录"), {
      status: 401,
      signIn: "expired",
    });
  }
  if (!res.ok || !body || body.code !== 0 || !body.data?.access_token) {
    throw new Error(`Raccoon Work 续期失败（HTTP ${res.status}）`);
  }
  const accessToken = String(body.data.access_token).trim();
  const nextRefresh = String(body.data.refresh_token || refreshToken).trim();
  return {
    accessToken,
    refreshToken: nextRefresh,
    expires: decodeJwtExpMs(accessToken) ?? Date.now() + 24 * 3600 * 1000,
  };
}

export function raccoonQrMethod() {
  return {
    type: "oauth",
    label: "微信扫码登录 Raccoon Work（纯 API 轮询，支持自动续期，推荐）",
    async authorize(_inputs, context = {}) {
      const code = generateQrCode();
      const url = buildQrLoginUrl(code);
      return {
        url,
        method: "auto",
        instructions: [
          "浏览器将打开商汤小浣熊微信登录页（或手机微信扫码打开该链接），完成授权后插件自动轮询获取令牌。",
          "通过此方式登录会保存 refresh_token，支持到期自动无感续期。",
        ].join("\n"),
        async callback(_value, ctx = {}) {
          const signal = ctx?.signal ?? context?.signal;
          const deadline = Date.now() + QR_TIMEOUT_MS;
          while (Date.now() < deadline) {
            if (signal?.aborted) return { type: "failed", error: "扫码登录已取消" };
            const res = await pollRaccoonQr(code);
            if (res.status === "canceled") {
              return { type: "failed", error: "已在手机端取消授权，请重新发起" };
            }
            if (res.status === "success") {
              const user = await fetchRaccoonUserInfo(res.accessToken);
              const accountId = user.nickname || user.userId || "raccoon-qr";
              return {
                type: "success",
                access: res.accessToken,
                refresh: res.refreshToken,
                key: res.accessToken,
                expires: res.expires,
                accountId,
                ...(user.nickname ? { label: user.nickname } : {}),
                ...(user.officeCode ? { officeCode: user.officeCode } : {}),
              };
            }
            await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
          }
          return { type: "failed", error: "微信扫码超时（5 分钟），请重试" };
        },
      };
    },
  };
}
