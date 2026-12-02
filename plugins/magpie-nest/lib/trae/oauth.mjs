// TRAE CN / Global local loopback OAuth login and refresh.
// Implements the full 17-param authorization URL + local callback on 127.0.0.1:18080
// (falling back to an ephemeral port if busy) and ExchangeToken rotation.

import { randomBytes } from "node:crypto";
import { startLoopbackServer } from "../oauth/loopback.mjs";

export const TRAE_CALLBACK_PORT = 18080;
export const TRAE_CALLBACK_PATH = "/authorize";
export const TRAE_EXCHANGE_PATH = "/cloudide/api/v3/trae/oauth/ExchangeToken";
export const TRAE_USER_INFO_PATH = "/cloudide/api/v3/trae/GetUserInfo";

const OAUTH_REALMS = {
  "trae-cn": {
    consoleHost: "https://www.trae.cn",
    oauthHost: "https://api.trae.com.cn",
    clientId: "en1oxy7wnw8j9n",
    ideVersion: "0.1.52",
    pluginVersion: "2.3.62834",
  },
  "trae-global": {
    consoleHost: "https://www.trae.ai",
    oauthHost: "https://api-sg-central.trae.ai",
    clientId: "en1oxy7wnw8j9n",
    ideVersion: "0.1.52",
    pluginVersion: "2.3.62834",
  },
};

export function oauthRealmOf(regionId) {
  const key = String(regionId ?? "").replace(/^nest-/, "");
  return OAUTH_REALMS[key] ?? OAUTH_REALMS["trae-cn"];
}

export function generateTraeMachineId() {
  return randomBytes(16).toString("hex");
}

export function generateTraeDeviceId() {
  let out = "";
  const bytes = randomBytes(16);
  for (let i = 0; i < 16; i++) out += String(bytes[i] % 10);
  return out;
}

export function machineTraceId(machineId, deviceId) {
  const joined = String(machineId) + String(deviceId);
  return joined.length >= 16 ? joined.slice(-16) : joined.padStart(16, "0");
}

export function buildTraeLoginUrl({ regionId, machineId, deviceId, callbackUrl }) {
  const realm = oauthRealmOf(regionId);
  const params = new URLSearchParams({
    login_version: "1",
    auth_from: "solo",
    login_channel: "native_ide",
    plugin_version: realm.pluginVersion,
    auth_type: "local",
    client_id: realm.clientId,
    redirect: "0",
    login_trace_id: machineTraceId(machineId, deviceId),
    auth_callback_url: callbackUrl,
    machine_id: machineId,
    device_id: deviceId,
    x_device_id: deviceId,
    x_machine_id: machineId,
    x_device_brand: "PC",
    x_device_type: "PC",
    x_os_version: "1.0",
    x_app_version: realm.ideVersion,
    x_app_type: "stable",
  });
  return `${realm.consoleHost}/authorization?${params.toString()}`;
}

function parseJsonParam(raw) {
  if (!raw) return undefined;
  const candidates = [raw];
  try {
    const decoded = decodeURIComponent(raw);
    if (decoded !== raw) candidates.push(decoded);
  } catch {}
  for (const item of candidates) {
    try {
      const parsed = JSON.parse(item);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
    } catch {}
  }
  return undefined;
}

export function fixNicknameMojibake(raw, uid = "") {
  if (!raw) return "";
  try {
    const fixed = Buffer.from(raw, "latin1").toString("utf8");
    if (fixed && !fixed.includes("\uFFFD") && [...fixed].every((c) => c.charCodeAt(0) >= 32)) {
      return fixed;
    }
  } catch {}
  if (!/[\u4e00-\u9fff]/.test(raw) && uid) return "用户" + String(uid).slice(-4);
  return raw;
}

export function parseTraeCallbackUrl(url) {
  const query = url.searchParams;
  const userInfo = parseJsonParam(query.get("userInfo"));
  const userJwt = parseJsonParam(query.get("userJwt"));
  const authCodeInfo = parseJsonParam(query.get("authCodeInfo"));

  const refreshToken = String(query.get("refreshToken") || userJwt?.RefreshToken || "").trim();
  const jwtToken = String(userJwt?.Token || "").trim();
  const uid = String(userInfo?.UserID || query.get("uid") || "").trim();
  const nickname = fixNicknameMojibake(String(userInfo?.ScreenName || "").trim(), uid);
  const authCode = String(query.get("code") || authCodeInfo?.code || query.get("authCodeInfo") || "").trim();

  if (!refreshToken && !jwtToken) {
    if (authCode) {
      return {
        ok: false,
        reason: "TRAE 返回了 PKCE 授权码流程，暂不支持自动交换；请改用下方的手动粘贴令牌",
      };
    }
    return { ok: false, reason: "回调未携带 refreshToken 或 userJwt.Token" };
  }

  return {
    ok: true,
    info: {
      refreshToken,
      accessToken: refreshToken ? "" : jwtToken,
      uid,
      nickname,
    },
  };
}

export function uidFromJwt(token) {
  try {
    const parts = String(token ?? "").trim().split(".");
    if (parts.length !== 3) return "";
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    return String(payload?.uid ?? payload?.user_id ?? payload?.userId ?? payload?.sub ?? "").trim();
  } catch {
    return "";
  }
}

export async function fetchTraeUserInfo({ regionId, accessToken, fetcher = fetch }) {
  const realm = oauthRealmOf(regionId);
  try {
    const res = await fetcher(`${realm.oauthHost}${TRAE_USER_INFO_PATH}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: `Cloud-IDE-JWT ${accessToken}`,
        "User-Agent": `Trae/${realm.ideVersion}`,
      },
      body: "{}",
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return { uid: "", nickname: "" };
    const json = await res.json().catch(() => null);
    const r = json?.Result ?? json?.data ?? json ?? {};
    const uid = String(r?.UserID ?? r?.user_id ?? r?.uid ?? "").trim();
    const nickname = fixNicknameMojibake(String(r?.ScreenName ?? r?.nickname ?? r?.name ?? "").trim(), uid);
    return { uid, nickname };
  } catch {
    return { uid: "", nickname: "" };
  }
}

export async function exchangeTraeRefreshToken({ regionId, refreshToken, fetcher = fetch }) {
  const realm = oauthRealmOf(regionId);
  const res = await fetcher(`${realm.oauthHost}${TRAE_EXCHANGE_PATH}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "User-Agent": `Trae/${realm.ideVersion}`,
    },
    body: JSON.stringify({
      ClientID: realm.clientId,
      RefreshToken: refreshToken,
      ClientSecret: "-",
      UserID: "",
    }),
    signal: AbortSignal.timeout(30_000),
  });
  const text = await res.text().catch(() => "");
  if (!res.ok) {
    throw Object.assign(
      new Error(`TRAE ExchangeToken 失败（HTTP ${res.status}）：${text.slice(0, 200)}`),
      { status: res.status === 401 || res.status === 403 ? 401 : 502, signIn: res.status === 401 ? "expired" : undefined },
    );
  }
  const json = JSON.parse(text);
  const result = json?.Result ?? json?.data ?? json;
  const accessToken = String(result?.Token ?? result?.token ?? result?.AccessToken ?? "").trim();
  const nextRefresh = String(result?.RefreshToken ?? result?.refresh_token ?? refreshToken).trim();
  const expireAt = Number(result?.TokenExpireAt ?? result?.token_expire_at ?? 0);
  const duration = Number(result?.TokenExpireDuration ?? result?.token_expire_duration ?? 0);
  if (!accessToken) {
    throw new Error("TRAE ExchangeToken 响应缺少 Token");
  }
  const expires =
    expireAt > 1e12 ? expireAt : expireAt > 1e9 ? expireAt * 1000 : duration > 0 ? Date.now() + duration * 1000 : Date.now() + 10 * 24 * 3600 * 1000;
  const uid = String(result?.UserID ?? result?.user_id ?? result?.uid ?? "").trim();

  return { accessToken, refreshToken: nextRefresh, expires, ...(uid ? { uid } : {}) };
}

export function traeOAuthMethod(regionId, realmName) {
  return {
    type: "oauth",
    label: `一键浏览器登录 ${realmName}（自动回调，推荐）`,
    async authorize(_inputs, context = {}) {
      const machineId = generateTraeMachineId();
      const deviceId = generateTraeDeviceId();
      const server = await startLoopbackServer({
        preferredPort: TRAE_CALLBACK_PORT,
        host: "127.0.0.1",
        callbackPath: TRAE_CALLBACK_PATH,
        timeoutMs: 10 * 60 * 1000,
        handleRequest(url) {
          const parsed = parseTraeCallbackUrl(url);
          if (!parsed.ok) return { error: parsed.reason };
          return { done: true, value: parsed.info };
        },
      });
      const callbackUrl = `http://127.0.0.1:${server.port}${TRAE_CALLBACK_PATH}`;
      const loginUrl = buildTraeLoginUrl({ regionId, machineId, deviceId, callbackUrl });

      return {
        url: loginUrl,
        method: "auto",
        instructions: [
          `浏览器将打开 ${realmName} 授权页，完成登录后将自动回传给 magpie，无需手动抓包粘贴。`,
          "授权成功后自动保存设备指纹与刷新令牌，支持自动续期。",
        ].join("\n"),
        async callback(_value, ctx = {}) {
          try {
            const info = await server.wait(ctx?.signal ?? context?.signal);
            let accessToken = info.accessToken;
            let refreshToken = info.refreshToken;
            let expires = 0;
            let uid = info.uid;
            let nickname = info.nickname;

            if (refreshToken) {
              const exchanged = await exchangeTraeRefreshToken({ regionId, refreshToken });
              accessToken = exchanged.accessToken;
              refreshToken = exchanged.refreshToken;
              expires = exchanged.expires;
              if (!uid && exchanged.uid) uid = exchanged.uid;
            }
            if (!uid && accessToken) {
              uid = uidFromJwt(accessToken);
            }
            if ((!uid || !nickname) && accessToken) {
              const fetched = await fetchTraeUserInfo({ regionId, accessToken });
              if (!uid && fetched.uid) uid = fetched.uid;
              if (!nickname && fetched.nickname) nickname = fetched.nickname;
            }

            return {
              type: "success",
              access: accessToken,
              refresh: refreshToken,
              key: accessToken,
              ...(expires ? { expires } : {}),
              uid,
              machineId,
              deviceId,
              ...(nickname ? { accountId: nickname, label: nickname } : uid ? { accountId: uid } : {}),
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
