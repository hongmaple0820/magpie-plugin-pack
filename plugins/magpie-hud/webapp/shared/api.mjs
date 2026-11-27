// 统一 API 客户端：主面板与桌面 HUD 共享，不走任何 Wails 残留上报。

export const API_BASE = (() => {
  try { return new URLSearchParams(location.search).get("base") || ""; } catch { return ""; }
})();

export async function getJSON(path, init) {
  const res = await fetch(API_BASE + path, { cache: "no-store", ...init });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : {}; } catch {
    throw new Error(`${path} 返回非 JSON (HTTP ${res.status})`);
  }
  if (!res.ok) throw new Error(data?.error || `${path} → HTTP ${res.status}`);
  if (data && data.error) throw new Error(data.error);
  return data;
}

export async function postJSON(path, body = {}) {
  try {
    return await getJSON(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch (error) {
    return { ok: false, error: String(error?.message ?? error) };
  }
}

export const api = {
  state: () => getJSON("/api/state"),
  quotas: () => getJSON("/api/quotas"),
  history: () => getJSON("/api/history").catch(() => null),
  quotaHistory: (hours = 168) => getJSON("/api/quota-history?hours=" + hours).catch(() => null),
  tokens: (period = "24h") => getJSON("/api/tokens?period=" + encodeURIComponent(period)).catch(() => null),
  agents: () => getJSON("/api/agents").catch(() => null),
  channel: () => getJSON("/api/channel").catch(() => null),
  settings: () => getJSON("/api/settings").catch(() => null),
  saveSettings: (patch) => postJSON("/api/settings", patch),
  display: () => getJSON("/api/display").catch(() => null),
  desktop: () => getJSON("/api/desktop").catch(() => null),
  controlDesktop: (action) => postJSON("/api/desktop", { action }),
  recommendations: () => getJSON("/api/recommendations").catch(() => null),
  session: (id, hours = 24) => getJSON(`/api/session?id=${encodeURIComponent(id)}&hours=${hours}`),
  message: (id) => getJSON(`/api/message?id=${encodeURIComponent(id)}`),
  send: (payload) => postJSON("/api/send", payload),
  prompt: (session, text) => postJSON("/api/prompt", { session, text }),
  promptStatus: (session, id) => getJSON(`/api/prompt?session=${encodeURIComponent(session)}&id=${encodeURIComponent(id)}`).catch(() => null),
  answerAsk: (id, value) => postJSON("/api/asks/answer", { id, value }),
  channelInstall: (action) => postJSON("/api/channel/install", { action }),
};
