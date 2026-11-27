// 鹊楼 2.0 完整指挥台主控制器：
// 1. 左侧 6 视图导航（总览 / 会话 / 额度 / 用量与性能 / 消息协作 / 设置）；
// 2. 彻底修复 Magpie 三个嵌入式面板槽位（#focus=agents | usage | settings）；
// 3. 统一数据拉取与先写 store 再渲染（杜绝首屏卡片闪现消失竞态）。
import { api } from "../shared/api.mjs";
import { el } from "../shared/components.mjs";
import { effectiveTheme, summarizeProviders } from "../shared/format.mjs";
import { uiIcon } from "../shared/icons.mjs";
import { pendingReplies, quotaAlerts, STATE_TEXT } from "../shared/notify.mjs";
import { renderOverview } from "./view-overview.mjs";
import { renderSessionsView } from "./view-sessions.mjs";
import { renderQuotasView } from "./view-quotas.mjs";
import { renderUsageView } from "./view-usage.mjs";
import { renderMessagesView } from "./view-messages.mjs";
import { renderSettingsView } from "./view-settings.mjs";

const params = new URLSearchParams(location.search);
if (params.get("anim") === "0") document.documentElement.classList.add("static");

const embedded = (() => {
  try { return window.parent !== window; } catch { return true; }
})();
if (embedded) document.documentElement.classList.add("embedded");

// 修复历史正则漏掉 settings 的 Bug：支持 agents | usage | settings
const focusSlot = (() => {
  const m = /focus=(agents|usage|settings)/.exec(location.hash || "");
  return m ? m[1] : null;
})();

const slotMode = Boolean((embedded && focusSlot) || focusSlot === "settings");
if (slotMode) document.body.classList.add("slot-mode");

// 面板嵌入高度自报（Magpie pluginpages.js PANEL_MAX = 2400）
function reportHeight() {
  if (!embedded) return;
  let lastH = -1;
  const send = () => {
    const h = Math.ceil(document.documentElement.getBoundingClientRect().height);
    if (h === lastH) return;
    lastH = h;
    try { window.parent.postMessage({ magpie: 1, method: "size", params: { height: h } }, "*"); } catch { /* ignore */ }
  };
  new ResizeObserver(send).observe(document.documentElement);
  send();
}

const NAV_ITEMS = [
  { id: "overview", label: "总览", sub: "全局态势与待办优先", icon: "overview" },
  { id: "sessions", label: "会话", sub: "实时会话检视与统一回话", icon: "sessions" },
  { id: "quotas", label: "额度", sub: "全量厂商套餐、掉速与防爆建议", icon: "quotas" },
  { id: "usage", label: "用量与性能", sub: "Token、费用估算、缓存省钱与网关延迟", icon: "usage" },
  { id: "messages", label: "消息协作", sub: "Agent 间消息链路与回复审计", icon: "messages" },
  { id: "settings", label: "设置", sub: "桌面 HUD 形态、外观、币种与回话通道", icon: "settings" },
];

const initialView = (() => {
  if (focusSlot === "settings") return "settings";
  if (focusSlot === "agents") return "sessions";
  if (focusSlot === "usage") return "quotas";
  if (params.get("session")) return "sessions";
  const tab = params.get("tab");
  if (tab && NAV_ITEMS.some((n) => n.id === tab)) return tab;
  return "overview";
})();

const store = {
  view: initialView,
  slotMode,
  focusSlot,
  tokenPeriod: "24h",
  selectedSessionId: params.get("session") || null,
  state: null,
  quotas: null,
  history: null,
  quotaHistory: null,
  tokens: null,
  agents: null,
  channel: null,
  settings: null,
  displays: null,
  desktop: null,
  recommendations: null,
  loading: true,
  error: null,
};

// 提醒状态（纯函数判定）
let notifiedMsgs = new Set();
let msgBaseline = false;
let quotaPrev = {};
let quotaSeeded = false;

function showBanner(title, detail) {
  const b = document.getElementById("banner");
  b.replaceChildren(el("b", "", title), el("span", "", detail));
  b.hidden = false;
}
function hideBanner() {
  document.getElementById("banner").hidden = true;
}

function showToast({ title, detail, kind = "msg" }) {
  const card = el("div", "toast" + (kind === "quota" ? " quota" : ""));
  card.append(el("b", "", title));
  if (detail) card.append(el("p", "", detail));
  const x = el("button", "", "×");
  x.type = "button";
  x.addEventListener("click", () => card.remove());
  card.append(x);
  document.getElementById("toasts").append(card);
  setTimeout(() => card.remove(), kind === "quota" ? 18_000 : 14_000);
}

function checkNotifications() {
  const msgs = store.state?.messages ?? [];
  const next = pendingReplies(notifiedMsgs, msgs, msgBaseline);
  notifiedMsgs = next.seen;
  msgBaseline = next.baselineDone;
  for (const m of next.fresh) {
    const title = `${m.from?.title || m.from?.client || "?"} → ${m.to?.title || m.to?.client || "?"} · ${STATE_TEXT[m.state] || m.state}`;
    showToast({ title });
  }

  const wins = (store.quotas?.providers ?? []).flatMap((a) =>
    (a.windows ?? []).filter((w) => typeof w.percent === "number").map((w) => ({
      key: `${a.provider}|${a.user ?? ""}|${w.name}`,
      provider: a.name || a.provider,
      window: w.name,
      percent: w.percent,
    })),
  );
  const qa = quotaAlerts(quotaPrev, wins, 90, { seed: !quotaSeeded });
  quotaPrev = qa.prev;
  quotaSeeded = true;
  for (const w of qa.fresh) {
    showToast({
      kind: "quota",
      title: `${w.provider} · ${w.window} 仅剩 ${Math.max(0, Math.round(100 - w.percent))}%`,
      detail: "已达高危阈值，可在额度页查看空闲备用渠道。",
    });
  }
}

function applyThemeAndFlags() {
  const s = store.settings ?? {};
  document.documentElement.dataset.theme = effectiveTheme(s);
  document.documentElement.classList.toggle("privacy", !!s.privacyMode);

  const pBtn = document.getElementById("btn-privacy");
  pBtn.replaceChildren(uiIcon(s.privacyMode ? "eyeOff" : "eye", 14));
  pBtn.classList.toggle("on", !!s.privacyMode);

  const cBtn = document.getElementById("btn-currency");
  cBtn.textContent = s.currency === "CNY" ? "¥" : "$";
  cBtn.classList.toggle("on", s.currency === "CNY");

  const polBtn = document.getElementById("btn-polarity");
  polBtn.textContent = s.quotaPolarity === "used" ? "用" : "剩";
  polBtn.classList.toggle("on", s.quotaPolarity === "used");
}

function getVisibleSessions() {
  let rows = Array.isArray(store.state?.sessions) ? store.state.sessions : [];
  const want = Array.isArray(store.settings?.agents) ? store.settings.agents : [];
  if (want.length) rows = rows.filter((r) => want.includes(r.client));
  const installed = Array.isArray(store.agents?.agents) && store.agents.agents.length
    ? new Set(store.agents.agents.filter((a) => a.installed).map((a) => a.id))
    : null;
  if (installed) rows = rows.filter((r) => installed.has(r.client === "deepseek" ? "dsh" : r.client));
  if (store.settings?.onlyActive) {
    const cutoff = Date.now() - 2 * 3600_000;
    rows = rows.filter((r) => r.pending || r.state === "running" || (r.recent?.lastWriteMs ?? r.evidence?.mtimeMs ?? 0) >= cutoff);
  }
  const rank = (s) => (s.pending ? 0 : s.state === "running" ? 1 : 2);
  return rows.slice().sort((a, b) => rank(a) - rank(b));
}

function getUsedProvidersSet() {
  return new Set([
    ...Object.keys(store.tokens?.byProvider ?? {}),
    ...(store.state?.sessions ?? []).map((x) => x.client),
  ]);
}

function renderSidebar() {
  const nav = document.getElementById("sb-nav");
  if (!nav) return;
  const sessions = getVisibleSessions();
  const running = sessions.filter((s) => s.state === "running").length;
  const asksCount = (store.channel?.asks ?? []).filter((a) => !a.answered).length;
  const riskCount = (store.recommendations?.atRisk ?? []).length;

  const statusEl = document.getElementById("sb-status");
  if (statusEl) {
    statusEl.textContent = asksCount
      ? `${asksCount} 项待办`
      : running
        ? `${running} 个会话工作中`
        : `${store.state?.total ?? sessions.length} 个会话`;
    statusEl.className = "sb-sub" + (running > 0 ? " live" : "");
  }

  nav.replaceChildren();
  for (const item of NAV_ITEMS) {
    const btn = el("button", "nav-item" + (store.view === item.id ? " on" : ""));
    btn.type = "button";
    btn.append(uiIcon(item.icon, 15), el("span", "", item.label));
    if (item.id === "overview" && asksCount > 0) btn.append(el("span", "nav-badge warn", String(asksCount)));
    if (item.id === "sessions" && running > 0) btn.append(el("span", "nav-badge ok", String(running)));
    if (item.id === "quotas" && riskCount > 0) btn.append(el("span", "nav-badge bad", String(riskCount)));
    btn.addEventListener("click", () => actions.navigate(item.id));
    nav.append(btn);
  }
}

let lastMountedView = null;

function renderActiveView() {
  const body = document.getElementById("view-body");
  const titleEl = document.getElementById("view-title");
  const subEl = document.getElementById("view-sub");
  const actEl = document.getElementById("view-actions");

  const meta = NAV_ITEMS.find((n) => n.id === store.view) ?? NAV_ITEMS[0];
  titleEl.textContent = meta.label;
  subEl.textContent = meta.sub;

  const viewChanged = lastMountedView !== store.view;
  lastMountedView = store.view;
  if (viewChanged) {
    body.replaceChildren();
    actEl.replaceChildren();
  }

  const ctx = {
    store,
    viewChanged,
    actions,
    sessions: getVisibleSessions(),
    usedProviders: getUsedProvidersSet(),
    summaryProviders: summarizeProviders(store.quotas, {
      usedProviders: getUsedProvidersSet(),
      showAll: !!store.settings?.showAllProviders,
    }),
  };

  const runners = {
    overview: renderOverview,
    sessions: renderSessionsView,
    quotas: renderQuotasView,
    usage: renderUsageView,
    messages: renderMessagesView,
    settings: renderSettingsView,
  };
  try {
    (runners[store.view] ?? renderOverview)(body, actEl, ctx);
  } catch (error) {
    console.error("[鹊楼] 视图渲染失败:", store.view, error);
    body.replaceChildren(el("div", "empty-box", "当前视图渲染异常：" + String(error?.message ?? error)));
  }
}

let saveTimer = null;
const actions = {
  navigate(viewId, opts = {}) {
    if (opts.sessionId) store.selectedSessionId = opts.sessionId;
    if (store.view !== viewId) {
      store.view = viewId;
      lastMountedView = null;
    }
    renderSidebar();
    renderActiveView();
  },
  openSession(id) {
    store.selectedSessionId = id;
    if (store.view !== "sessions") {
      store.view = "sessions";
      lastMountedView = null;
    }
    renderSidebar();
    renderActiveView();
  },
  async setPeriod(period) {
    store.tokenPeriod = period;
    store.tokens = await api.tokens(period);
    renderActiveView();
  },
  updateSettings(patch, immediate = false) {
    store.settings = { ...(store.settings ?? {}), ...patch };
    applyThemeAndFlags();
    renderActiveView();
    clearTimeout(saveTimer);
    const run = async () => {
      const saved = await api.saveSettings(patch);
      if (saved && !saved.error) {
        store.settings = { ...store.settings, ...saved };
        applyThemeAndFlags();
        if (store.view === "settings") renderActiveView();
      }
    };
    if (immediate) run();
    else saveTimer = setTimeout(run, 220);
  },
  async controlDesktop(action) {
    const res = await api.controlDesktop(action);
    store.desktop = res?.status ?? (await api.desktop());
    renderActiveView();
    return res;
  },
  async refreshChannel() {
    const ch = await api.channel();
    if (!ch) return;
    store.channel = ch;
    renderSidebar();
    if (store.view === "overview" || store.view === "settings") renderActiveView();
  },
  refreshAll,
};

async function refreshAll() {
  try {
    const [state, quotas, history, quotaHistory, tokens, agents, channel, settings, displays, desktop, recommendations] =
      await Promise.all([
        api.state(),
        api.quotas(),
        api.history(),
        api.quotaHistory(168),
        api.tokens(store.tokenPeriod),
        api.agents(),
        api.channel(),
        api.settings(),
        api.display(),
        api.desktop(),
        api.recommendations(),
      ]);

    // 先全部写入 store 再统一渲染，彻底消除「首屏 15 张卡，30 秒后消失 13 张」的竞态
    store.state = state;
    store.quotas = quotas;
    store.history = history;
    store.quotaHistory = quotaHistory;
    store.tokens = tokens;
    store.agents = agents;
    store.channel = channel;
    store.settings = settings ?? store.settings;
    store.displays = displays;
    store.desktop = desktop;
    store.recommendations = recommendations;
    store.loading = false;
    store.error = null;

    if (state?.requires || quotas?.requires) {
      showBanner("数据引擎未加载", "会话扫描或额度引擎不可用，请检查依赖或重装插件。");
    } else {
      hideBanner();
    }

    applyThemeAndFlags();
    checkNotifications();
    renderSidebar();
    renderActiveView();

    const upd = document.getElementById("sb-updated");
    if (upd) upd.textContent = "更新于 " + new Date().toLocaleTimeString();

    if (tokens?.scanning) {
      setTimeout(async () => {
        store.tokens = await api.tokens(store.tokenPeriod);
        if (store.view === "usage" || store.view === "overview") renderActiveView();
      }, 2500);
    }
  } catch (error) {
    store.error = String(error?.message ?? error);
    store.loading = false;
    showBanner("读取服务失败", store.error + "（服务可能在重启，稍后自动重试）");
  }
}

// 顶栏与侧栏快捷按钮接线
document.getElementById("sb-logo")?.append(uiIcon("sparkles", 15));
document.getElementById("btn-refresh")?.append(uiIcon("refresh", 14));

document.getElementById("btn-privacy")?.addEventListener("click", () => {
  actions.updateSettings({ privacyMode: !store.settings?.privacyMode }, true);
});
document.getElementById("btn-currency")?.addEventListener("click", () => {
  actions.updateSettings({ currency: store.settings?.currency === "CNY" ? "USD" : "CNY" }, true);
});
document.getElementById("btn-polarity")?.addEventListener("click", () => {
  actions.updateSettings({ quotaPolarity: store.settings?.quotaPolarity === "used" ? "remaining" : "used" }, true);
});
document.getElementById("btn-refresh")?.addEventListener("click", () => refreshAll());

reportHeight();
renderSidebar();
refreshAll();
setInterval(() => { if (document.visibilityState === "visible") actions.refreshChannel(); }, 4000);
setInterval(() => { if (document.visibilityState === "visible") refreshAll(); }, 25000);
