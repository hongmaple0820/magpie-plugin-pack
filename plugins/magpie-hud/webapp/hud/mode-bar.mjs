// 桌面 HUD 展开抽屉（Bar / Orb / Dock 三形态共享同一套高质量内容块）
import { agentAvatar, askCard, attachTooltip, el, equalizer, linearMeter } from "../shared/components.mjs";
import { ago, fmtMoney, fmtPct, phaseText, quotaMetric, shortNum, until } from "../shared/format.mjs";
import { clientMeta, uiIcon } from "../shared/icons.mjs";

export function buildDrawer(ctx) {
  const { state, tokens, channel, settings, recommendations, providers, sessions, bridge, onSwitchMode, onOpenPanel, onOpenSession, onAnswered } = ctx;
  const polarity = settings?.quotaPolarity ?? "remaining";
  const drawer = el("div", "hud-drawer");

  // 1. 待你处理（最高优先级：来自 /api/channel 真实卡片，支持审批与提问）
  const asks = (channel?.asks ?? []).filter((a) => !a.answered);
  if (asks.length) {
    const sec = el("section", "hd-sec");
    const head = el("div", "hd-head");
    head.append(el("h2", "", "待你处理"), el("span", "", `${asks.length} 项`));
    sec.append(head);
    for (const a of asks) {
      sec.append(askCard(a, {
        sessions: state?.sessions ?? [],
        compact: true,
        onAnswered,
        onOpenSession,
      }));
    }
    drawer.append(sec);
  }

  // 2. 智能防爆与备用渠道提醒
  const atRisk = recommendations?.atRisk ?? [];
  if (atRisk.length) {
    const top = atRisk[0];
    const alt = recommendations?.alternatives?.[0];
    const alert = el("div", "hd-alert");
    alert.append(uiIcon("alert", 14));
    const txt = el("div");
    const pName = clientMeta(top.provider).short;
    const msg = el("span");
    msg.append(el("b", "", `${pName} · ${top.window} 仅剩 ${Math.round(top.remainingPct)}%`));
    if (alt) {
      msg.append(document.createTextNode("，可切至 "));
      msg.append(el("span", "hd-alt", `${clientMeta(alt.provider).short}（剩 ${alt.remainingPct}%）`));
    }
    txt.append(msg);
    alert.append(txt);
    drawer.append(alert);
  }

  // 3. 活跃与最近会话
  const running = sessions.filter((s) => s.state === "running" || s.pending);
  const shown = (running.length ? running : sessions.slice(0, 4)).slice(0, 5);
  const sSec = el("section", "hd-sec");
  const sHead = el("div", "hd-head");
  sHead.append(
    el("h2", "", running.length ? "活跃会话" : "最近会话"),
    el("span", "", running.length ? `${running.length} 个进行中` : `共 ${state?.total ?? sessions.length} 个`),
  );
  sSec.append(sHead);
  const ul = el("ul", "hd-list");
  if (!shown.length) {
    ul.append(el("li", "hd-ssub", "暂无活跃会话"));
  } else {
    for (const s of shown) {
      const li = el("li", "hd-srow");
      li.addEventListener("click", () => onOpenSession(s.id));
      li.append(agentAvatar(s.client, 22));
      const mid = el("div");
      mid.style.minWidth = "0";
      mid.append(el("div", "hd-stitle", s.title || s.id));
      const meta = clientMeta(s.client);
      const subBits = [meta.short];
      if (s.folder || s.project) subBits.push(s.folder || s.project);
      mid.append(el("div", "hd-ssub", subBits.join(" · ")));
      li.append(mid);

      const right = el("div", "hd-sright");
      if (s.pending) {
        right.append(el("span", "mh-pill warn", "等你"));
      } else if (s.state === "running") {
        right.append(equalizer("var(--ok)"), el("span", "", "工作中"));
      } else {
        const ts = s.evidence?.mtimeMs || s.recent?.lastWriteMs;
        right.append(el("span", "", ts ? ago(ts) : phaseText(s)));
      }
      li.append(right);
      ul.append(li);
    }
  }
  sSec.append(ul);
  drawer.append(sSec);

  // 4. 核心额度条（Top 4，用清晰线性进度条，拒绝小圆环挤字）
  if (providers.length) {
    const qSec = el("section", "hd-sec");
    const qHead = el("div", "hd-head");
    qHead.append(el("h2", "", "额度健康"), el("span", "", polarity === "remaining" ? "显示剩余" : "显示已用"));
    qSec.append(qHead);
    const grid = el("div", "hd-qgrid");
    for (const p of providers.slice(0, 4)) {
      const m = quotaMetric(p.usedPct, polarity);
      const row = el("div", "hd-qrow");
      const top = el("div", "hd-qtop");
      top.append(agentAvatar(p.provider, 18));
      top.append(el("span", "hd-qname", p.name || clientMeta(p.provider).name));
      top.append(el("span", "hd-qpct " + m.level, m.display));
      row.append(top, linearMeter(m.barPct, m.level));
      const meta = el("div", "hd-qmeta");
      meta.append(el("span", "", p.window || "额度"));
      meta.append(el("span", "", p.runsOut || (p.resetsAt ? until(p.resetsAt) : "")));
      row.append(meta);
      grid.append(row);
    }
    qSec.append(grid);
    drawer.append(qSec);
  }

  // 5. 底栏：用量 + 形态切换 + 指挥台
  const foot = el("div", "hd-foot");
  const left = el("span", "privacy-blur");
  const tok = shortNum(tokens?.totals?.total);
  const cost = fmtMoney(tokens?.cost?.usd, settings);
  const hit = tokens?.totals?.cacheHitRate != null ? ` · 缓存 ${fmtPct(tokens.totals.cacheHitRate)}` : "";
  left.textContent = `24h ${tok} tok · ${cost}${hit}`;
  foot.append(left);

  const acts = el("div", "hd-foot-acts");
  const nextMode = ctx.mode === "orb" ? "bar" : "orb";
  const modeBtn = el("button", "hd-link", nextMode === "orb" ? "悬浮球" : "药丸栏");
  modeBtn.type = "button";
  modeBtn.addEventListener("click", (ev) => { ev.stopPropagation(); onSwitchMode(nextMode); });
  acts.append(modeBtn);

  const openBtn = el("button", "hd-link");
  openBtn.type = "button";
  openBtn.append(document.createTextNode("指挥台"), uiIcon("external", 12));
  openBtn.addEventListener("click", (ev) => { ev.stopPropagation(); onOpenPanel(); });
  acts.append(openBtn);
  foot.append(acts);
  drawer.append(foot);

  return drawer;
}

export function renderBarMode(root, ctx) {
  const { state, tokens, channel, settings, providers, sessions, expanded, onToggleExpand, onDrag, onSwitchMode, offline } = ctx;
  const polarity = settings?.quotaPolarity ?? "remaining";
  const shell = el("div", "hud-glass bar-shell");

  const head = el("div", "bar-head");
  head.addEventListener("mousedown", (ev) => {
    if (ev.button !== 0 || ev.target.closest("button, [role='button']")) return;
    onDrag();
  });
  head.addEventListener("dblclick", (ev) => {
    if (ev.target.closest("button, [role='button']")) return;
    onToggleExpand();
  });

  // 品牌标
  const brand = el("div", "bar-brand");
  brand.append(uiIcon("sparkles", 13));
  attachTooltip(brand, "鹊楼 · 拖拽移动，双击展开");
  head.append(brand);

  if (offline && !state) {
    const off = el("div", "hud-offline", "正在连接鹊楼服务…");
    head.append(off);
    shell.append(head);
    root.replaceChildren(shell);
    return { w: 420 };
  }

  // 在跑胶囊
  const running = sessions.filter((s) => s.state === "running").length;
  const runPill = el("button", "bar-pill" + (running > 0 ? " live" : ""));
  runPill.type = "button";
  if (running > 0) runPill.append(equalizer("var(--ok)"));
  runPill.append(el("b", "", String(running)), el("span", "", running > 0 ? "在跑" : "空闲"));
  runPill.addEventListener("click", () => onToggleExpand());
  attachTooltip(runPill, `共 ${state?.total ?? sessions.length} 个会话，${running} 个在跑`);
  head.append(runPill);

  // 待批胶囊（来自 /api/channel 真实待办）
  const asksCount = (channel?.asks ?? []).filter((a) => !a.answered).length;
  if (asksCount > 0) {
    const askPill = el("button", "bar-pill warn");
    askPill.type = "button";
    askPill.append(uiIcon("alert", 12), el("b", "", String(asksCount)), el("span", "", "待办"));
    askPill.addEventListener("click", () => onToggleExpand(true));
    attachTooltip(askPill, `${asksCount} 项审批/提问等你处理`);
    head.append(askPill);
  }

  head.append(el("span", "bar-sep"));

  // Top 2 额度微进度条（消灭空洞与小环挤字）
  const qBox = el("div", "bar-quotas");
  if (providers.length) {
    for (const p of providers.slice(0, 2)) {
      const m = quotaMetric(p.usedPct, polarity);
      const item = el("div", "bq-item");
      item.setAttribute("role", "button");
      item.addEventListener("click", () => onToggleExpand());
      item.append(agentAvatar(p.provider, 18));
      const body = el("div", "bq-body");
      const top = el("div", "bq-top");
      top.append(el("span", "bq-name", clientMeta(p.provider).short), el("span", "bq-val " + m.level, m.short));
      body.append(top, linearMeter(m.barPct, m.level));
      item.append(body);
      attachTooltip(item, `${p.name || p.provider} · ${p.window}\n${m.display}${p.resetsAt ? " · " + until(p.resetsAt) : ""}`);
      qBox.append(item);
    }
  } else {
    const tokChip = el("span", "muted", `24h ${shortNum(tokens?.totals?.total)} tok`);
    tokChip.style.fontSize = "11px";
    qBox.append(tokChip);
  }
  head.append(qBox);

  head.append(el("span", "bar-sep"));

  // 今日花费
  const costText = fmtMoney(tokens?.cost?.usd, settings);
  const costEl = el("span", "bar-cost privacy-blur", costText);
  attachTooltip(costEl, `24h 花费 ${costText} · ${shortNum(tokens?.totals?.total)} tok`);
  head.append(costEl);

  // 快捷切换悬浮球
  const orbBtn = el("button", "bar-icon-btn");
  orbBtn.type = "button";
  orbBtn.append(uiIcon("orb", 14));
  orbBtn.addEventListener("click", () => onSwitchMode("orb"));
  attachTooltip(orbBtn, "切换为悬浮球");
  head.append(orbBtn);

  // 展开 / 收起
  const expBtn = el("button", "bar-icon-btn");
  expBtn.type = "button";
  expBtn.append(uiIcon(expanded ? "chevronUp" : "chevronDown", 14));
  expBtn.addEventListener("click", () => onToggleExpand());
  attachTooltip(expBtn, expanded ? "收起" : "展开详情");
  head.append(expBtn);

  shell.append(head);
  if (expanded) {
    shell.append(buildDrawer({ ...ctx, mode: "bar" }));
  }
  root.replaceChildren(shell);
  return { w: expanded ? 480 : 540 };
}
