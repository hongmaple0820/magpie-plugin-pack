// Raccoon Work as a magpie provider.
//
// The endpoint speaks plain OpenAI chat completions, so both directions pass
// through. Two client headers are load-bearing, and an optional organisation
// code is added only when the account has one.
//
// One quirk is deliberately left alone: the server ACCEPTS reasoning_effort
// but it has no observable effect -- thinking is controlled by
// extra_body.thinking.type. Neither is sent, so the upstream default (thinking
// on) applies rather than silently changing answer quality.

import { ID, NAME, NPM, API_BASE, CHAT_PATH, modelRows, stripModel, clientHeaders } from "./constants.mjs";
import { webLoginMethod } from "../weblogin/index.mjs";
import { accountKeyOf, webRiskGuard } from "../guard/riskGuard.mjs";
import { raccoonQrMethod, refreshRaccoonToken } from "./oauth.mjs";

function tokenOf(auth) {
  const value = auth?.key ?? auth?.access ?? auth?.token;
  return typeof value === "string" ? value.trim() : "";
}

function officeOf(auth) {
  const value = auth?.officeCode;
  return typeof value === "string" ? value.trim() : "";
}

function expired() {
  return Object.assign(new Error("Raccoon Work: the token was refused, paste a new one"), {
    status: 401,
    signIn: "expired",
  });
}

function errorResponse(error) {
  const status = Number(error?.status) || 500;
  const headers = { "content-type": "application/json" };
  if (error?.signIn) headers["x-magpie-sign-in"] = String(error.signIn);
  return new Response(
    JSON.stringify({
      error: {
        message: String(error?.message ?? error),
        type: error?.signIn === "expired" ? "authentication_error" : "raccoon_error",
      },
    }),
    { status, headers },
  );
}

export const RaccoonPlugin = async () => ({
  async config(cfg) {
    cfg.provider ??= {};
    cfg.provider[ID] ??= {};
    const provider = cfg.provider[ID];
    provider.name ??= NAME;
    provider.npm ??= NPM;
    provider.api ??= API_BASE;
    provider.models = { ...(provider.models ?? {}), ...modelRows() };
  },

  provider: {
    id: ID,
    async models(provider, { auth } = {}) {
      const fallback = provider?.models ?? modelRows();
      const token = auth ? tokenOf(auth) : "";
      if (!token) return fallback;
      try {
        const res = await fetch(API_BASE + "/api/web/llm/v2/model_catalog", {
          headers: { ...clientHeaders(token, officeOf(auth)), Accept: "application/json" },
          signal: AbortSignal.timeout(10_000),
        });
        if (!res.ok) return fallback;
        const body = await res.json().catch(() => null);
        const rows = body?.data ?? body?.models ?? body;
        if (!Array.isArray(rows) || !rows.length) return fallback;
        const out = {};
        for (const row of rows) {
          const id = typeof row?.id === "string" ? row.id : row?.model;
          if (!id || out[id]) continue;
          out[id] = {
            ...(fallback[id] ?? {}),
            name: typeof row.name === "string" ? row.name : fallback[id]?.name ?? id,
            tool_call: true,
            reasoning: true,
          };
        }
        return Object.keys(out).length ? out : fallback;
      } catch {
        return fallback;
      }
    },
  },

  auth: {
    provider: ID,
    maxConcurrency: 1,
    refreshLead: 5 * 60 * 1000,
    methods: [
      raccoonQrMethod(),
      webLoginMethod({
        channel: "raccoon",
        label: "一键登录（弹出浏览器自动抓取）",
      }),

      {
        type: "api",
        label: "粘贴 Raccoon Work 访问令牌",
        placeholder: "RACCOON_ACCESS_TOKEN",
      },
    ],

    async refresh(auth) {
      const rt = String(auth?.refresh ?? "").trim();
      if (!rt) throw expired();
      try {
        const next = await refreshRaccoonToken(rt);
        return {
          access: next.accessToken,
          refresh: next.refreshToken,
          key: next.accessToken,
          expires: next.expires,
        };
      } catch (error) {
        if (error?.signIn) throw expired();
        throw error;
      }
    },

    async loader(getAuth) {
      return {
        baseURL: API_BASE,
        apiKey: "",
        async fetch(input, init) {
          const request = new Request(input, init);
          try {
            const path = new URL(request.url).pathname;
            if (request.method !== "POST" || !path.endsWith("/chat/completions")) {
              throw Object.assign(
                new Error("raccoon: " + request.method + " " + path + " is not served by this provider"),
                { status: 404 },
              );
            }
            const auth = await getAuth();
            const token = tokenOf(auth);
            if (!token) throw expired();

            const body = await request.json();
            const model = stripModel(body?.model);
            if (!modelRows()[model]) {
              throw Object.assign(new Error("raccoon: no such model: " + (model || "(none)")), { status: 404 });
            }
            body.model = model;

            return await webRiskGuard.run(
              { key: accountKeyOf(ID, token), signal: request.signal, label: NAME },
              async () => {
                const headers = clientHeaders(token, officeOf(auth));
                const cookieJar = typeof auth?.cookieJar === "string" ? auth.cookieJar.trim() : "";
                if (cookieJar) headers.Cookie = cookieJar;
                const upstream = await fetch(API_BASE + CHAT_PATH, {
                  method: "POST",
                  headers,
                  body: JSON.stringify(body),
                  ...(request.signal ? { signal: request.signal } : {}),
                });

                if (!upstream.ok) {
                  const text = await upstream.text().catch(() => "");
                  const out = new Headers(upstream.headers);
                  out.delete("content-length");
                  out.delete("content-encoding");
                  if (upstream.status === 401) out.set("x-magpie-sign-in", "expired");
                  const isQuota = upstream.status === 402 || /积分不足|余额不足|insufficient[_\s]+(?:points|balance|credits)|"code"\s*:\s*"?402"?/i.test(text);
                  if (isQuota) {
                    out.set("retry-after", "300");
                    return new Response(text, { status: 429, headers: out });
                  }
                  return new Response(text, { status: upstream.status, headers: out });
                }

                const out = new Headers();
                out.set("content-type", upstream.headers.get("content-type") ?? "application/json");
                out.set("cache-control", "no-cache");
                return new Response(upstream.body, { status: 200, headers: out });
              },
            );
          } catch (error) {
            return errorResponse(error);
          }
        },
      };
    },

    async usage(getAuth) {
      const auth = await getAuth();
      const token = tokenOf(auth);
      if (!token) return { error: "请先登录 Raccoon Work", windows: [] };
      try {
        const res = await fetch(API_BASE + "/api/web/points/v1/balance", {
          headers: { ...clientHeaders(token, officeOf(auth)), Accept: "application/json" },
          signal: AbortSignal.timeout(15_000),
        });
        if (!res.ok) {
          return { error: `积分查询失败（HTTP ${res.status}）`, windows: [], signIn: res.status === 401 ? "expired" : "kept" };
        }
        const json = await res.json().catch(() => ({}));
        const points = Number(json?.data?.points ?? json?.points ?? 0);
        return {
          plan: "Raccoon Work",
          balance: `${points} 积分`,
          windows: [
            {
              name: "可用积分",
              balance: points,
              unit: "积分",
              display: `余 ${points} 积分`,
              aside: true,
            },
          ],
        };
      } catch (error) {
        return { error: String(error?.message ?? error), windows: [], signIn: "kept" };
      }
    },
  },
});
