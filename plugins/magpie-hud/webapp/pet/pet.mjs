// 互动桌宠「小鹊（Pip）」独立窗口控制器 v2.0
// 交互升级：
//   - 地面胶囊：一眼可见关键状态（待办数 / 工作中 / 24h Token + 最近重置倒计时）
//   - 悬停快捷浮坞：卡片 / 换肤 / 指挥台 / 隐藏，一键直达，不必盲记手势
//   - 单击小鹊：展开底部锚定快捷指挥卡（审批快回 + 单击直达启动/前置 Agent + Token 计量 + 额度与重置预告）
//   - 双击小鹊：摸摸头趣味互动；右键小鹊：直接选择皮肤 / 尺寸 / 指挥台 / 隐藏
import { api } from "../shared/api.mjs";
import { agentAvatar, askCard, attachTooltip, el } from "../shared/components.mjs";
import { effectiveTheme, fmtMoney, quotaMetric, shortNum, shortUntil, until, upcomingResets } from "../shared/format.mjs";
import { clientMeta, uiIcon } from "../shared/icons.mjs";
import { dispatchAlert } from "../shared/notify-center.mjs";
import { playSound } from "../shared/sound.mjs";
import { mountCarousel, stopCarousel } from "../hud/adaptive.mjs";
import { resolveHudEngines, statusLabel } from "../hud/engine-bar.mjs";
import { buildPetSvg, PET_SKIN_META } from "./skins.mjs";

const root = document.getElementById("pet-root");
const params = new URLSearchParams(location.search);

const bridge = (() => {
  try {
    if (typeof window.ipc?.postMessage === "function") {
      return { ok: true, post: (msg) => window.ipc.postMessage(JSON.stringify(msg)) };
    }
  } catch { /* ignore */ }
  return { ok: false, post: () => {} };
})();

let store = {
  state: null,
  quotas: null,
  tokens: null,
  channel: null,
  settings: null,
  agents: null,
  recommendations: null,
  intelResets: null,
  offline: false,
};

let cardOpen = params.get("ring") === "1" || params.get("card") === "1";
let menuOpen = false;
let readySignaled = false;
let sseConnected = false;
let chitchat = "";
let chitchatTimer = null;
let blurTimer = null;
let happyUntil = 0;
let lastActivityAt = Date.now();
let seenAskIds = new Set();
let baselineDone = false;
let seenForecastIds = new Set();
let forecastBaselineDone = false;

const CHITCHAT_LINES = [
  "啾啾！我在盯着所有本地 Agent，审批与限流第一时间叫你～",
  "摸摸头电量 +100%！单击我可以直达所有 Agent 和额度面板哦。",
  "点任意 Agent 图标即可一键前置或启动，省去到处切窗口的麻烦～",
  "右键可随时换皮肤、调大小或收起我哦。",
];

function sizePx(size) {
  if (size === "sm") return 72;
  if (size === "lg") return 104;
  return 88;
}

function resolveMood(engines, asks) {
  if (asks.length > 0) return "waiting";
  if (Date.now() < happyUntil) return "happy";
  const running = (engines?.all ?? []).some((e) => e.status === "working");
  if (running) return "working";
  if (Date.now() - lastActivityAt > 90_000) return "sleep";
  return "idle";
}

function say(text, ms = 3600) {
  chitchat = text;
  clearTimeout(chitchatTimer);
  chitchatTimer = setTimeout(() => {
    chitchat = "";
    render();
  }, ms);
  render();
}

function syncSize(wantW, wantH) {
  requestAnimationFrame(() => {
    const target = root.firstElementChild || root;
    const rect = target.getBoundingClientRect();
    const finalW = Math.max(106, Math.ceil(wantW ?? (rect.width + 12)));
    const finalH = Math.max(114, Math.ceil(wantH ?? (rect.height + 12)));
    bridge.post({ cmd: "resize_pet", w: finalW, h: finalH });
  });
}

function openDashboard() {
  const url = location.origin + "/";
  if (bridge.ok) bridge.post({ cmd: "open", url });
  else window.open(url, "_blank", "noopener");
}

function openSession(id) {
  if (bridge.ok) bridge.post({ cmd: "open", id });
  else window.open(location.origin + "/?session=" + encodeURIComponent(id), "_blank", "noopener");
}

function buildQuickCard({ settings, petCfg, skin, asks, engines, providers, tokens, quotas, mood }) {
  const card = el("div", "hud-glass pet-card");

  const head = el("div", "pet-chead");
  const titleText = asks.length
    ? `待你处理 · ${asks.length} 项`
    : mood === "working"
      ? "小鹊值守 · 工作中"
      : "小鹊桌面管家";
  const titleWrap = el("div", "pet-ctitle-wrap");
  titleWrap.append(el("span", `pet-mood-dot m-${mood}`), el("span", "pet-btitle", titleText));
  head.append(titleWrap);

  const acts = el("div", "pet-bacts");
  const skinBtn = el("button", "bar-icon-btn");
  skinBtn.type = "button";
  skinBtn.append(uiIcon("sparkles", 13));
  attachTooltip(skinBtn, "换一套小鹊皮肤");
  skinBtn.addEventListener("click", async (ev) => {
    ev.stopPropagation();
    const idx = PET_SKIN_META.findIndex((s) => s.id === skin);
    const nextSkin = PET_SKIN_META[(idx + 1) % PET_SKIN_META.length];
    store.settings = { ...settings, pet: { ...petCfg, skin: nextSkin.id } };
    render();
    await api.saveSettings({ pet: { skin: nextSkin.id } });
    say(`已换装「${nextSkin.name}」`, 2200);
  });

  const panelBtn = el("button", "bar-icon-btn");
  panelBtn.type = "button";
  panelBtn.append(uiIcon("external", 13));
  attachTooltip(panelBtn, "打开完整指挥台");
  panelBtn.addEventListener("click", (ev) => {
    ev.stopPropagation();
    openDashboard();
  });

  const closeBtn = el("button", "bar-icon-btn", "×");
  closeBtn.type = "button";
  closeBtn.addEventListener("click", (ev) => {
    ev.stopPropagation();
    cardOpen = false;
    render();
  });

  acts.append(skinBtn, panelBtn, closeBtn);
  head.append(acts);
  card.append(head);

  const body = el("div", "pet-cbody");

  // 1. 待审批 / 提问卡（最高优先）
  if (asks.length) {
    const askWrap = el("div", "pet-ask-list");
    for (const a of asks.slice(0, 2)) {
      askWrap.append(askCard(a, {
        sessions: store.state?.sessions ?? [],
        compact: true,
        onAnswered: () => {
          happyUntil = Date.now() + 3200;
          playSound("complete", settings.sound);
          setTimeout(pollChannel, 450);
        },
        onOpenSession: openSession,
      }));
    }
    body.append(askWrap);
  }

  // 2. 一键直达 Agent 栏（单击即前置或启动目标应用，所见即所得）
  const list = (engines.shown?.length ? engines.shown : engines.all ?? []).slice(0, 6);
  if (list.length) {
    const engSec = el("div", "pet-sec");
    engSec.append(el("div", "pet-sec-lbl", "一键切入 Agent（单击前置/启动）"));
    const grid = el("div", "pet-eng-grid");
    for (const eng of list) {
      const btn = el("button", `pet-eng-btn st-${eng.status}`);
      btn.type = "button";
      btn.style.setProperty("--eng-color", eng.color);
      btn.append(
        agentAvatar(eng.id, 18),
        el("span", "pet-eng-name", eng.short),
        el("span", `pet-eng-st st-${eng.status}`, statusLabel(eng.status)),
      );
      attachTooltip(btn, `${eng.name} · ${statusLabel(eng.status)}\n单击前置或启动`);
      btn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        api.launchAgent({
          client: eng.id,
          sessionId: eng.latestSession?.id || "",
          project: eng.latestSession?.project || "",
          mode: "focus",
        });
        happyUntil = Date.now() + 1800;
        say(`正在打开 ${eng.name}…`, 2200);
      });
      grid.append(btn);
    }
    engSec.append(grid);
    body.append(engSec);
  }

  // 3. 实时遥测条：24h Token + 最紧额度 + 多 Agent 重置预告轮播
  const topQ = providers[0] ?? null;
  const allResets = upcomingResets(quotas, 10);
  const polarity = settings.quotaPolarity ?? "remaining";
  const m = topQ ? quotaMetric(topQ.usedPct, polarity) : null;

  const statsRow = el("div", "pet-stats");
  const tokStat = el("div", "pet-stat-box");
  tokStat.append(
    el("span", "pet-stat-k", "24h Token"),
    el("b", "pet-stat-v tabular privacy-blur", store.tokens?.totals ? shortNum(store.tokens.totals.total) : "—"),
    el("span", "pet-stat-sub privacy-blur", store.tokens?.cost?.usd > 0 ? fmtMoney(store.tokens.cost.usd, settings) : "本地+网关"),
  );

  const qStat = el("div", "pet-stat-box");
  qStat.append(
    el("span", "pet-stat-k", topQ ? `${clientMeta(topQ.provider).short} 额度` : "额度健康"),
    el("b", `pet-stat-v tabular ${m?.level ?? ""}`, m ? m.short : "—"),
    el("span", "pet-stat-sub", topQ?.window || "暂无限额"),
  );

  const rStat = el("div", "pet-stat-box");
  const officialAlerts = [];
  if (settings?.intel?.injectHudCarousel !== false) {
    for (const p of store.intelResets?.providers ?? []) {
      for (const f of p?.pending ?? []) {
        officialAlerts.push({
          key: `official:${p.provider}:${f.id || f.title}`,
          provider: p.provider,
          name: p.label || p.provider,
          window: f.kind === "reset_card" ? "官方重置卡" : "官方公告预告",
          isOfficialAlert: true,
          windowText: f.windowText || f.title || "即将重置",
          quote: f.quote || "",
        });
      }
    }
  }
  const resetQueue = [...officialAlerts, ...allResets];
  if (resetQueue.length > 0) {
    rStat.classList.add("is-carousel");
    mountCarousel("pet-card-reset", rStat, resetQueue, (box, item, { index, total, next }) => {
      const headRow = el("div", "pet-stat-head");
      headRow.append(el("span", "pet-stat-k", item.isOfficialAlert ? "官方预告" : "最近重置"));
      if (total > 1) {
        const pager = el("button", "pet-stat-pager", `${index + 1}/${total}`);
        pager.type = "button";
        pager.addEventListener("click", (ev) => {
          ev.stopPropagation();
          next();
        });
        headRow.append(pager);
      }
      const pMeta = clientMeta(item.provider);
      const valText = item.isOfficialAlert
        ? `${pMeta.short} 公告`
        : (item.resetsAt ? shortUntil(item.resetsAt) : (item.runsOut || "—"));
      const subText = item.isOfficialAlert
        ? (item.windowText || item.window)
        : `${pMeta.short}${item.window ? ` · ${item.window}` : ""}`;
      box.replaceChildren(
        headRow,
        el("b", `pet-stat-v tabular${item.isOfficialAlert ? " ok" : ""}`, valText),
        el("span", "pet-stat-sub", subText),
      );
      attachTooltip(box, `${item.name || pMeta.name} · ${item.window}\n${item.isOfficialAlert ? (item.quote || item.windowText) : (item.resetsAt ? until(item.resetsAt) : (item.runsOut || ""))}${total > 1 ? "\n悬停暂停 · 滚轮/点序号切换" : ""}`);
    }, { intervalMs: 4500 });
  } else {
    stopCarousel("pet-card-reset");
    rStat.append(
      el("span", "pet-stat-k", "最近重置"),
      el("b", "pet-stat-v tabular", "—"),
      el("span", "pet-stat-sub", "无预告"),
    );
  }

  statsRow.append(tokStat, qStat, rStat);
  body.append(statsRow);

  // 4. 快捷操作底栏：切换 HUD 形态 / 隐藏桌宠
  const foot = el("div", "pet-cfoot");
  const modeWrap = el("div", "pet-modes");
  for (const [mId, lbl] of [["bar", "药丸"], ["notch", "刘海"], ["orb", "星环"]]) {
    const b = el("button", `pet-mode-btn${settings.hudMode === mId ? " on" : ""}`, lbl);
    b.type = "button";
    b.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      const patch = mId === "notch"
        ? { hudMode: "notch", notch: true, position: "top-center" }
        : { hudMode: mId, ...(mId === "bar" ? { notch: false } : {}) };
      await api.saveSettings(patch);
      say(`顶部 HUD 已切为${lbl}模式`, 2000);
    });
    modeWrap.append(b);
  }
  const hideBtn = el("button", "hd-link", "收起桌宠");
  hideBtn.type = "button";
  hideBtn.addEventListener("click", async (ev) => {
    ev.stopPropagation();
    await api.saveSettings({ pet: { enabled: false } });
    bridge.post({ cmd: "hide" });
  });
  foot.append(modeWrap, hideBtn);
  body.append(foot);

  card.append(body);
  return card;
}

function buildContextMenu({ settings, petCfg, skin }) {
  const menu = el("div", "hud-glass pet-menu");
  menu.addEventListener("click", (ev) => ev.stopPropagation());

  menu.append(el("div", "pet-menu-title", "切换皮肤"));
  const skinRow = el("div", "pet-menu-row");
  for (const s of PET_SKIN_META) {
    const b = el("button", `pet-chip-opt${skin === s.id ? " on" : ""}`, s.name);
    b.type = "button";
    b.addEventListener("click", async () => {
      store.settings = { ...settings, pet: { ...petCfg, skin: s.id } };
      menuOpen = false;
      render();
      await api.saveSettings({ pet: { skin: s.id } });
    });
    skinRow.append(b);
  }
  menu.append(skinRow);

  menu.append(el("div", "pet-menu-title", "大小"));
  const sizeRow = el("div", "pet-menu-row");
  for (const [sz, lbl] of [["sm", "小"], ["md", "中"], ["lg", "大"]]) {
    const b = el("button", `pet-chip-opt${(petCfg.size || "md") === sz ? " on" : ""}`, lbl);
    b.type = "button";
    b.addEventListener("click", async () => {
      store.settings = { ...settings, pet: { ...petCfg, size: sz } };
      menuOpen = false;
      render();
      await api.saveSettings({ pet: { size: sz } });
    });
    sizeRow.append(b);
  }
  menu.append(sizeRow);

  const actRow = el("div", "pet-menu-acts");
  const openBtn = el("button", "mh-btn xs primary", "打开指挥台");
  openBtn.type = "button";
  openBtn.addEventListener("click", () => {
    menuOpen = false;
    openDashboard();
    render();
  });
  const hideBtn = el("button", "mh-btn xs danger", "隐藏桌宠");
  hideBtn.type = "button";
  hideBtn.addEventListener("click", async () => {
    menuOpen = false;
    await api.saveSettings({ pet: { enabled: false } });
    bridge.post({ cmd: "hide" });
  });
  actRow.append(openBtn, hideBtn);
  menu.append(actRow);
  return menu;
}

function render() {
  const settings = store.settings ?? {};
  const petCfg = settings.pet ?? {};
  const skin = params.get("skin") || petCfg.skin || "cyber";
  const spriteSize = sizePx(petCfg.size || "md");
  document.documentElement.dataset.theme = effectiveTheme(settings);
  document.documentElement.style.setProperty("--hud-alpha", String(settings.opacity ?? 0.94));

  const asks = (store.channel?.asks ?? []).filter((a) => !a.answered);
  const engines = resolveHudEngines({
    agents: store.agents,
    state: store.state,
    channel: store.channel,
    settings,
  });
  const usedProviders = new Set([
    ...Object.keys(store.tokens?.byProvider ?? {}),
    ...(store.state?.sessions ?? []).map((x) => x.client),
  ]);
  const providers = summarizeProvidersSafe(store.quotas, usedProviders, settings);

  const mood = resolveMood(engines, asks);
  root.dataset.mood = mood;

  const autoShowAsk = asks.length > 0 && petCfg.autoBubble !== false;
  const showCard = autoShowAsk || cardOpen;

  const stage = el("div", "pet-stage");

  // ── 1. 上方弹层：右键菜单 > 快捷指挥卡 > 轻气泡台词 ─────────
  if (!showCard) stopCarousel("pet-card-reset");
  if (menuOpen) {
    stage.append(buildContextMenu({ settings, petCfg, skin }));
  } else if (showCard) {
    stage.append(buildQuickCard({ settings, petCfg, skin, asks, engines, providers, tokens: store.tokens, quotas: store.quotas, mood }));
  } else if (chitchat) {
    stage.append(el("div", "hud-glass pet-say", chitchat));
  }

  // ── 2. 小鹊本体 + 悬停快捷浮坞 + 底部信息胶囊 ───────────
  const spriteBox = el("div", "pet-sprite-box");

  const spriteBtn = el("div", "pet-sprite-wrap");
  spriteBtn.setAttribute("role", "button");
  spriteBtn.append(buildPetSvg(skin, mood, spriteSize));

  const workingN = engines.all.reduce((n, e) => n + e.runningSessions, 0);
  if (asks.length > 0) {
    spriteBtn.append(el("span", "pet-count warn", String(asks.length)));
  } else if (workingN > 0) {
    spriteBtn.append(el("span", "pet-count ok", String(workingN)));
  }

  let dragStart = null;
  let didDrag = false;
  let suppressClick = false;
  spriteBtn.addEventListener("mousedown", (ev) => {
    if (ev.button !== 0) return;
    lastActivityAt = Date.now();
    dragStart = { x: ev.screenX, y: ev.screenY };
    didDrag = false;
  });
  spriteBtn.addEventListener("mousemove", (ev) => {
    if (!dragStart || didDrag || petCfg.interactive === false) return;
    if (Math.hypot(ev.screenX - dragStart.x, ev.screenY - dragStart.y) > 4) {
      didDrag = true;
      suppressClick = true;
      dragStart = null;
      bridge.post({ cmd: "drag_pet" });
    }
  });
  spriteBtn.addEventListener("mouseup", () => {
    if (dragStart && !didDrag) {
      menuOpen = false;
      cardOpen = !cardOpen;
      playSound("pet", settings.sound);
      render();
    }
    dragStart = null;
    if (suppressClick) setTimeout(() => { suppressClick = false; }, 120);
  });
  spriteBtn.addEventListener("mouseleave", () => { dragStart = null; });
  spriteBtn.addEventListener("dblclick", (ev) => {
    ev.stopPropagation();
    if (suppressClick) return;
    cardOpen = false;
    menuOpen = false;
    happyUntil = Date.now() + 2600;
    playSound("pet", settings.sound);
    say(CHITCHAT_LINES[Math.floor(Math.random() * CHITCHAT_LINES.length)], 3200);
  });
  spriteBtn.addEventListener("contextmenu", (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    menuOpen = !menuOpen;
    render();
  });

  attachTooltip(spriteBtn, "小鹊 · 单击打开管家卡 · 双击摸头 · 右键换肤/大小 · 按住拖动");
  spriteBox.append(spriteBtn);

  // 悬停快捷浮坞（不需要记住快捷键或右键）
  const dock = el("div", "pet-hover-dock");
  const dCard = el("button", "pet-dock-btn");
  dCard.type = "button";
  dCard.append(uiIcon("overview", 12));
  attachTooltip(dCard, cardOpen ? "收起快捷卡" : "展开快捷卡");
  dCard.addEventListener("click", (ev) => {
    ev.stopPropagation();
    menuOpen = false;
    cardOpen = !cardOpen;
    render();
  });

  const dSkin = el("button", "pet-dock-btn");
  dSkin.type = "button";
  dSkin.append(uiIcon("sparkles", 12));
  attachTooltip(dSkin, "切换皮肤");
  dSkin.addEventListener("click", async (ev) => {
    ev.stopPropagation();
    const idx = PET_SKIN_META.findIndex((s) => s.id === skin);
    const nextSkin = PET_SKIN_META[(idx + 1) % PET_SKIN_META.length];
    store.settings = { ...settings, pet: { ...petCfg, skin: nextSkin.id } };
    render();
    await api.saveSettings({ pet: { skin: nextSkin.id } });
  });

  const dDash = el("button", "pet-dock-btn");
  dDash.type = "button";
  dDash.append(uiIcon("external", 12));
  attachTooltip(dDash, "打开指挥台");
  dDash.addEventListener("click", (ev) => {
    ev.stopPropagation();
    openDashboard();
  });

  const dHide = el("button", "pet-dock-btn");
  dHide.type = "button";
  dHide.append(uiIcon("minus", 12));
  attachTooltip(dHide, "隐藏桌宠");
  dHide.addEventListener("click", async (ev) => {
    ev.stopPropagation();
    await api.saveSettings({ pet: { enabled: false } });
    bridge.post({ cmd: "hide" });
  });

  dock.append(dCard, dSkin, dDash, dHide);
  spriteBox.append(dock);

  // 地面信息胶囊（一眼可读：待办 / 工作中 / Token 与最近重置）
  const soonReset = upcomingResets(store.quotas, 1)[0] ?? null;
  let pillText = "小鹊 · 待命中";
  let pillCls = "";
  if (asks.length > 0) {
    pillText = `⚠ ${asks.length} 项待批`;
    pillCls = "warn";
  } else if (workingN > 0) {
    pillText = `● ${workingN} 工作中`;
    pillCls = "ok";
  } else if (store.tokens?.totals?.total > 0) {
    const tStr = shortNum(store.tokens.totals.total);
    const rStr = soonReset?.resetsAt ? ` · ↻${shortUntil(soonReset.resetsAt).replace("重置", "")}` : "";
    pillText = `${tStr}${rStr}`;
  }
  const groundPill = el("button", `pet-ground-pill ${pillCls}`, pillText);
  groundPill.type = "button";
  groundPill.addEventListener("click", (ev) => {
    ev.stopPropagation();
    menuOpen = false;
    cardOpen = !cardOpen;
    render();
  });
  spriteBox.append(groundPill);

  stage.append(spriteBox);
  root.replaceChildren(stage);

  const wantW = showCard ? 336 : menuOpen ? 290 : chitchat ? 248 : Math.max(122, spriteSize + 36);
  syncSize(wantW, null);

  if (!readySignaled && (store.settings || store.state)) {
    readySignaled = true;
    requestAnimationFrame(() => requestAnimationFrame(() => bridge.post({ cmd: "ready" })));
  }
}

function summarizeProvidersSafe(quotas, usedProviders, settings) {
  if (!quotas) return [];
  const allAccounts = quotas.providers ?? [];
  const showAll = !!settings?.showAllProviders;
  const filtered = showAll || !usedProviders?.size
    ? allAccounts
    : allAccounts.filter((a) => usedProviders.has(a.provider));
  const byProvider = new Map();
  for (const a of filtered) {
    if (a?.drift) continue;
    const ws = Array.isArray(a.windows) ? a.windows : [];
    const primaries = ws.filter((w) => !w.aside);
    for (const w of (primaries.length ? primaries : ws)) {
      const p = w?.percent ?? w?.usedPercent;
      if (typeof p !== "number" || !Number.isFinite(p)) continue;
      const prev = byProvider.get(a.provider);
      if (!prev || p > prev.usedPct) {
        byProvider.set(a.provider, {
          provider: a.provider,
          name: a.name || a.provider,
          window: w.name || w.shortLabel || "额度",
          usedPct: p,
          resetsAt: w.resetsAt || w.resetAt || null,
          runsOut: w.runsOut || null,
        });
      }
    }
  }
  return [...byProvider.values()].sort((a, b) => b.usedPct - a.usedPct);
}

window.addEventListener("blur", () => {
  const asks = (store.channel?.asks ?? []).filter((a) => !a.answered);
  if (asks.length > 0 || (!cardOpen && !menuOpen)) return;
  clearTimeout(blurTimer);
  blurTimer = setTimeout(() => {
    menuOpen = false;
    cardOpen = false;
    render();
  }, 220);
});
window.addEventListener("focus", () => {
  clearTimeout(blurTimer);
});

async function pollChannel() {
  if (document.visibilityState === "hidden") return;
  const ch = await api.channel();
  if (!ch) return;
  store.channel = ch;
  const asks = (ch.asks ?? []).filter((a) => !a.answered);
  if (!baselineDone) {
    for (const a of asks) seenAskIds.add(a.id);
    baselineDone = true;
  } else {
    for (const a of asks) {
      if (seenAskIds.has(a.id)) continue;
      seenAskIds.add(a.id);
      lastActivityAt = Date.now();
      dispatchAlert({
        event: a.kind === "question" ? "question" : "approval",
        title: a.kind === "question" ? "小鹊收到 Agent 提问" : `小鹊急报 · ${a.toolName || "权限审批"}`,
        body: a.displayReason?.zh || a.reason || "点击处理",
        dedupId: `ask:${a.id}`,
        settings: store.settings,
        bridge,
      });
    }
  }
  render();
}

let inflight = null;
let offlineRetryTimer = null;
async function pollAll(force = false) {
  if (!force && document.visibilityState === "hidden") return;
  if (inflight) return inflight;
  clearTimeout(offlineRetryTimer);
  offlineRetryTimer = null;
  inflight = (async () => {
    try {
      const snap = await api.hudSnapshot("24h", store.settings?.usageScope || "all");
      store = {
        state: snap.state,
        quotas: snap.quotas,
        tokens: snap.tokens,
        channel: snap.channel,
        settings: snap.settings,
        agents: snap.agents || store.agents,
        recommendations: snap.recommendations,
        intelResets: snap.intelResets ?? store.intelResets,
        offline: false,
      };
      const forecasts = [];
      for (const p of store.intelResets?.providers ?? []) {
        for (const f of p?.pending ?? []) {
          forecasts.push({
            id: `${p.provider}:${f.id || f.title}`,
            short: p.short || p.label || p.provider,
            windowText: f.windowText || f.title || "即将重置",
          });
        }
      }
      if (!forecastBaselineDone) {
        if (store.intelResets?.providers?.length) {
          for (const f of forecasts) seenForecastIds.add(f.id);
          forecastBaselineDone = true;
        }
      } else {
        for (const f of forecasts) {
          if (seenForecastIds.has(f.id)) continue;
          seenForecastIds.add(f.id);
          dispatchAlert({
            event: "reset_forecast",
            title: `小鹊预告 · ${f.short} 官方将重置额度`,
            body: f.windowText,
            dedupId: `forecast:${f.id}`,
            dedupTtlMs: 6 * 3600_000,
            settings: store.settings,
            bridge,
          });
        }
      }
      render();
    } catch {
      store.offline = true;
      clearTimeout(offlineRetryTimer);
      offlineRetryTimer = setTimeout(() => {
        offlineRetryTimer = null;
        pollAll(true);
      }, 2500);
    } finally { inflight = null; }
  })();
  return inflight;
}

pollAll(true);
api.subscribeEvents((type) => {
  if (type === "hello") {
    sseConnected = true;
    if (store.offline) pollAll(true);
  } else if (type === "disconnect") {
    sseConnected = false;
  } else if (type === "channel") {
    sseConnected = true;
    pollChannel();
  } else if (type === "settings") {
    sseConnected = true;
    pollAll(true);
  }
});
setInterval(() => { if (!sseConnected) pollChannel(); }, 4000);
setInterval(() => pollAll(false), 9000);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") pollAll(true);
});
