// Loomy (iFlytek) as a magpie provider.
//
// The endpoint is standard OpenAI chat completions with standard SSE, so both
// directions pass through: swap the credential, send the body, return the
// answer as it came.
//
// One asymmetry is worth knowing: the chat endpoint accepts only
// Authorization: Bearer, while the business endpoints accept only a token
// header. This plugin only talks to the chat endpoint.

import { ID, NAME, NPM, API_BASE, CHAT_PATH, modelRows, stripModel } from "./constants.mjs";
import { loomySmsMethod } from "./login.mjs";

function tokenOf(auth) {
  const value = auth?.key ?? auth?.access ?? auth?.token;
  return typeof value === "string" ? value.trim() : "";
}

function expired() {
  return Object.assign(new Error("Loomy: the session has expired, paste a new token"), {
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
        type: error?.signIn === "expired" ? "authentication_error" : "loomy_error",
      },
    }),
    { status, headers },
  );
}

export const LoomyPlugin = async () => ({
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
        const res = await fetch(API_BASE + "/models", {
          headers: { Authorization: "Bearer " + token, token, Accept: "application/json" },
          signal: AbortSignal.timeout(10_000),
        });
        if (!res.ok) return fallback;
        const body = await res.json().catch(() => null);
        const rows = body?.data ?? body?.models ?? body;
        if (!Array.isArray(rows) || !rows.length) return fallback;
        const out = {};
        for (const row of rows) {
          if (row?.type && row.type !== "chat") continue;
          const id = String(row?.id ?? row?.name ?? "").trim();
          if (!id || out[id]) continue;
          out[id] = {
            ...(fallback[id] ?? {}),
            name: typeof row.name === "string" ? row.name : fallback[id]?.name ?? id,
            tool_call: true,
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
    maxConcurrency: 2,
    methods: [
      loomySmsMethod(),
      {
        type: "api",
        label: "粘贴 Loomy 会话令牌",
        placeholder: "登录 Loomy 客户端后的 session token",
      },
    ],

    /** Loomy has no refresh endpoint; probe /points/records to detect revoked sessions (code 100002). */
    async refresh(auth) {
      const token = tokenOf(auth);
      if (!token) throw expired();
      const res = await fetch(API_BASE + "/points/records?pageNo=1&pageSize=1&recordType=all", {
        headers: { Authorization: "Bearer " + token, token, Accept: "application/json" },
        signal: AbortSignal.timeout(15_000),
      });
      if (res.status === 401 || res.status === 403) throw expired();
      const env = await res.json().catch(() => ({}));
      if (String(env?.code ?? "") === "100002") throw expired();
      return {};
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
                new Error("loomy: " + request.method + " " + path + " is not served by this provider"),
                { status: 404 },
              );
            }
            const token = tokenOf(await getAuth());
            if (!token) throw expired();

            const body = await request.json();
            const model = stripModel(body?.model) || "deepseek-v4-flash-0731";
            if (!modelRows()[model]) {
              throw Object.assign(new Error("loomy: no such model: " + model), { status: 404 });
            }
            body.model = model;

            const upstream = await fetch(API_BASE + CHAT_PATH, {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Accept: body.stream === true ? "text/event-stream" : "application/json",
                Authorization: "Bearer " + token,
                token,
              },
              body: JSON.stringify(body),
              ...(request.signal ? { signal: request.signal } : {}),
            });

            if (!upstream.ok) {
              const text = await upstream.text().catch(() => "");
              const out = new Headers(upstream.headers);
              out.delete("content-length");
              out.delete("content-encoding");
              if (upstream.status === 401 || /"code"\s*:\s*"?100002"?/.test(text)) {
                out.set("x-magpie-sign-in", "expired");
                return new Response(text, { status: 401, headers: out });
              }
              if (upstream.status === 402 || /积分不足|余额不足|insufficient[_\s]+(?:points|balance|credits)|"code"\s*:\s*"?402"?/i.test(text)) {
                out.set("retry-after", "300");
                return new Response(text, { status: 429, headers: out });
              }
              return new Response(text, { status: upstream.status, headers: out });
            }

            const out = new Headers();
            out.set("content-type", upstream.headers.get("content-type") ?? "application/json");
            out.set("cache-control", "no-cache");
            return new Response(upstream.body, { status: 200, headers: out });
          } catch (error) {
            return errorResponse(error);
          }
        },
      };
    },

    async usage(getAuth) {
      const token = tokenOf(await getAuth());
      if (!token) return { error: "请先登录 Loomy", windows: [] };
      try {
        const res = await fetch(API_BASE + "/points/records?pageNo=1&pageSize=1&recordType=all", {
          headers: { Authorization: "Bearer " + token, token, Accept: "application/json" },
          signal: AbortSignal.timeout(15_000),
        });
        if (!res.ok) {
          return { error: `积分查询失败（HTTP ${res.status}）`, windows: [], signIn: res.status === 401 ? "expired" : "kept" };
        }
        const json = await res.json().catch(() => ({}));
        if (String(json?.code ?? "") === "100002") {
          return { error: "会话已失效", windows: [], signIn: "expired" };
        }
        const data = json?.data ?? json?.result ?? {};
        const daily = Number(data?.dailyBalance) || 0;
        const permanent = Number(data?.balance) || 0;
        const available = Number(data?.availableBalance) || daily + permanent;
        return {
          plan: "Loomy",
          balance: `${available} 积分`,
          windows: [
            { name: "每日免费积分", balance: daily, unit: "积分", display: `余 ${daily} 积分`, aside: true },
            { name: "永久积分", balance: permanent, unit: "积分", display: `余 ${permanent} 积分`, aside: true },
          ],
        };
      } catch (error) {
        return { error: String(error?.message ?? error), windows: [], signIn: "kept" };
      }
    },

    async checkin(getAuth) {
      const token = tokenOf(await getAuth());
      if (!token) return { outcome: "failed", message: "loomy: 未登录" };
      try {
        const res = await fetch(API_BASE + "/points/first-login", {
          method: "POST",
          headers: { Authorization: "Bearer " + token, token, "Content-Type": "application/json", Accept: "application/json" },
          body: "{}",
          signal: AbortSignal.timeout(15_000),
        });
        const json = await res.json().catch(() => ({}));
        const code = String(json?.code ?? "");
        const msg = String(json?.message ?? json?.msg ?? json?.desc ?? "");
        if (res.status === 401 || code === "100002") {
          return { outcome: "failed", message: "loomy: 登录态已过期" };
        }
        if (code === "000000" || code === "0") {
          const granted = Number(json?.data?.points ?? json?.data?.credits ?? json?.data?.reward ?? 0) || 0;
          if (json?.data?.claimed === false || /已领取|已签到|already/i.test(msg)) {
            return { outcome: "done", message: "今日已领取 Loomy 每日积分" };
          }
          return { outcome: "claimed", credit: granted, message: granted > 0 ? `已签到，+${granted} 积分` : "Loomy 每日积分已领取" };
        }
        if (/已领取|已签到|already/i.test(msg)) {
          return { outcome: "done", message: msg || "今日已签到" };
        }
        return { outcome: "failed", message: msg || `HTTP ${res.status}` };
      } catch (error) {
        return { outcome: "failed", message: String(error?.message ?? error) };
      }
    },
  },
});
