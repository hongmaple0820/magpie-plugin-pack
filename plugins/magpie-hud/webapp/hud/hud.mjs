// 桌面 HUD 主控制器：统一消费 /api/settings、/api/channel（含心跳）、/api/state、/api/quotas、/api/tokens、/api/recommendations。
import { api } from "../shared/api.mjs";
import { effectiveTheme, summarizeProviders } from "../shared/format.mjs";
import { renderBarMode } from "./mode-bar.mjs";
import { renderOrbMode } from "./mode-orb.mjs";
import { renderDockMode } from "./mode-dock.mjs";

const root = document.getElementById("hud-root");
const params = new URLSearchParams(location.search);
if (params.get("anim") === "0") document.documentElement.classList.add("static");

// IPC 桥：与 desktop-rust (wry) 通信；在普通浏览器中静默降级为预览态。
const bridge = (() => {
  try {
    if (typeof window.ipc?.postMessage === "function") {
      return { ok: true, post: (msg) => window.ipc.postMessage(JSON.stringify(msg)) };
    }
  } catch { /* ignore */ }
  return { ok: false, post: () => {} };
})();

let expanded = params.get("expand") === "1";
let modeOverride = params.get("mode"); // 调试/截图可用 ?mode=bar|orb|dock
let store = {
  state: null,
  quotas: null,
  tokens: null,
  channel: null,
  settings: null,
  recommendations: null,
  agents: null,
  offline: false,
};

function resolveMode(settings) {
  if (modeOverride && ["bar", "orb", "dock"].includes(modeOverride)) return modeOverride;
  if (settings?.hudMode === "orb") return "orb";
  if (settings?.hudMode === "dock") return "dock";
  if (settings?.autoShape !== false && (settings?.position === "left" || settings?.position === "right")) {
    return "dock";
  }
  return "bar";
}

function applyVisualSettings(settings) {
  const s = settings ?? {};
  document.documentElement.dataset.theme = effectiveTheme(s);
  document.documentElement.style.setProperty("--hud-alpha", String(s.opacity ?? 0.94));
  document.documentElement.classList.toggle("notch", !!s.notch && resolveMode(s) === "bar");
  document.documentElement.classList.toggle("privacy", !!s.privacyMode);
}

function filterSessions(raw, settings, agentsInfo) {
  let rows = Array.isArray(raw) ? raw : [];
  const want = Array.isArray(settings?.agents) ? settings.agents : [];
  if (want.length) rows = rows.filter((r) => want.includes(r.client));
  const installed = Array.isArray(agentsInfo?.agents) && agentsInfo.agents.length
    ? new Set(agentsInfo.agents.filter((a) => a.installed).map((a) => a.id))
    : null;
  if (installed) rows = rows.filter((r) => installed.has(r.client === "deepseek" ? "dsh" : r.client));
  if (settings?.onlyActive) {
    const cutoff = Date.now() - 2 * 3600_000;
    rows = rows.filter((r) => r.pending || r.state === "running" || (r.recent?.lastWriteMs ?? r.evidence?.mtimeMs ?? 0) >= cutoff);
  }
  const rank = (s) => (s.pending ? 0 : s.state === "running" ? 1 : 2);
  return rows.slice().sort((a, b) => rank(a) - rank(b));
}

function syncSize(wantW) {
  requestAnimationFrame(() => {
    const rect = root.getBoundingClientRect();
    const h = Math.max(48, Math.ceil(rect.height));
    document.documentElement.style.height = h + "px";
    const msg = { cmd: "resize", h };
    if (Number.isFinite(wantW)) msg.w = Math.round(wantW);
    bridge.post(msg);
  });
}

function render() {
  const mode = resolveMode(store.settings);
  root.dataset.mode = mode;
  root.dataset.state = store.offline && !store.state ? "offline" : "ready";
  applyVisualSettings(store.settings);

  const sessions = filterSessions(store.state?.sessions, store.settings, store.agents);
  const usedProviders = new Set([
    ...Object.keys(store.tokens?.byProvider ?? {}),
    ...(store.state?.sessions ?? []).map((x) => x.client),
  ]);
  const providers = summarizeProviders(store.quotas, {
    usedProviders,
    showAll: !!store.settings?.showAllProviders,
  });

  const ctx = {
    ...store,
    sessions,
    providers,
    expanded,
    bridge,
    onToggleExpand: (force) => {
      expanded = typeof force === "boolean" ? force : !expanded;
      render();
    },
    onDrag: () => bridge.post({ cmd: "drag" }),
    onSwitchMode: async (next) => {
      modeOverride = null;
      store.settings = { ...(store.settings ?? {}), hudMode: next };
      expanded = false;
      render();
      const saved = await api.saveSettings({ hudMode: next });
      if (saved && !saved.error) store.settings = { ...store.settings, ...saved };
      render();
    },
    onOpenPanel: () => {
      const url = location.origin + "/";
      if (bridge.ok) bridge.post({ cmd: "open", url });
      else window.open(url, "_blank", "noopener");
    },
    onOpenSession: (id) => {
      if (bridge.ok) bridge.post({ cmd: "open", id });
      else window.open(location.origin + "/?session=" + encodeURIComponent(id), "_blank", "noopener");
    },
    onAnswered: () => {
      setTimeout(pollChannel, 600);
    },
  };

  let hint;
  if (mode === "orb") hint = renderOrbMode(root, ctx);
  else if (mode === "dock") hint = renderDockMode(root, ctx);
  else hint = renderBarMode(root, ctx);

  syncSize(hint?.w);
}

async function pollChannel() {
  if (document.visibilityState === "hidden") return;
  const ch = await api.channel();
  if (!ch) return;
  const prevAsks = (store.channel?.asks ?? []).length;
  store.channel = ch;
  const nextAsks = (ch.asks ?? []).filter((a) => !a.answered).length;
  // 有新待批出现时主动通知渲染（不抢焦点，但徽章立刻闪烁）
  if (nextAsks !== prevAsks || expanded) render();
}

async function pollAll() {
  if (document.visibilityState === "hidden") return;
  try {
    const [state, quotas, tokens, channel, settings, recommendations, agents] = await Promise.all([
      api.state(),
      api.quotas().catch(() => null),
      api.tokens("24h").catch(() => null),
      api.channel(),
      api.settings(),
      api.recommendations(),
      store.agents ? Promise.resolve(store.agents) : api.agents(),
    ]);
    store = { state, quotas, tokens, channel, settings, recommendations, agents, offline: false };
    render();
  } catch (error) {
    store.offline = true;
    bridge.post({ cmd: "log", text: "HUD 取数失败：" + String(error?.message ?? error) });
    render();
  }
}

pollAll();
setInterval(pollChannel, 3000);
setInterval(pollAll, 5000);
