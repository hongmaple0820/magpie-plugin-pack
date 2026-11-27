// 视图 1：总览（5 KPI 卡片 + 防爆建议 + 待办审批 + 活跃会话 + 核心额度快览）
import { agentAvatar, askCard, attachTooltip, el, equalizer, linearMeter } from "../shared/components.mjs";
import { ago, fmtLatency, fmtMoney, fmtPct, phaseText, quotaMetric, shortNum, until } from "../shared/format.mjs";
import { clientMeta, uiIcon } from "../shared/icons.mjs";
import { api } from "../shared/api.mjs";

function buildChannelSetupCard(dsh, onChanged) {
  const box = el("div", "mh-ask");
  box.style.borderLeftColor = "var(--muted)";
  box.append(
    el("p", "mh-ask-reason", "安装 DSH 回话通道后，可在桌面 HUD 与指挥台一键批准工具调用、回答提问。"),
    el("p", "mh-ask-sub", "安装目录：" + (dsh?.dshHome || "~/.dsh")),
  );
  const acts = el("div", "mh-ask-acts");
  const btn = el("button", "mh-btn primary", "一键装到 DSH");
  btn.type = "button";
  btn.addEventListener("click", async () => {
    btn.disabled = true;
    btn.textContent = "正在安装…";
    const out = await api.channelInstall("install");
    if (!out.ok) {
      btn.disabled = false;
      btn.textContent = "重试安装";
      acts.append(el("span", "mh-pill bad", out.error || "安装失败"));
      return;
    }
    btn.textContent = "已装，请重启 DSH";
    onChanged();
  });
  acts.append(btn);
  box.append(acts);
  return box;
}

export function renderOverview(body, actEl, ctx) {
  const { store, sessions, summaryProviders, actions } = ctx;
  const settings = store.settings ?? {};
  const polarity = settings.quotaPolarity ?? "remaining";
  const tokens = store.tokens;
  const channel = store.channel;
  const asks = (channel?.asks ?? []).filter((a) => !a.answered);
  const running = sessions.filter((s) => s.state === "running").length;

  actEl.replaceChildren();
  const refreshBtn = el("button", "mh-btn ghost");
  refreshBtn.type = "button";
  refreshBtn.append(uiIcon("refresh", 13), el("span", "", "刷新数据"));
  refreshBtn.addEventListener("click", () => actions.refreshAll());
  actEl.append(refreshBtn);

  const frag = document.createDocumentFragment();

  // 1. 顶部 5 块 KPI 瓦片
  const worst = summaryProviders[0] ?? null;
  const worstM = quotaMetric(worst?.usedPct ?? null, polarity);
  const cost = tokens?.cost?.usd;
  const saved = tokens?.cost?.cacheSavedUsd;
  const health = tokens?.health;
  const waitingTotal = asks.length || sessions.filter((s) => s.pending).length;

  const kpis = [
    {
      k: "最紧额度",
      v: worst ? worstM.short : "—",
      s: worst ? `${clientMeta(worst.provider).short} · ${worst.window}` : "暂无额度数据",
      cls: worst ? worstM.level : "",
      go: "quotas",
    },
    {
      k: "24h 花费",
      v: fmtMoney(cost, settings),
      s: saved > 0.01 ? `缓存已省 ${fmtMoney(saved, settings)}` : `${shortNum(tokens?.totals?.total)} tok`,
      cls: "",
      blur: true,
      go: "usage",
    },
    {
      k: "工作中会话",
      v: String(running),
      s: `共 ${store.state?.total ?? sessions.length} 个会话`,
      cls: running > 0 ? "ok" : "",
      go: "sessions",
    },
    {
      k: "待你处理",
      v: String(waitingTotal),
      s: waitingTotal > 0 ? "有审批或提问在等你" : "当前无阻塞待办",
      cls: waitingTotal > 0 ? "warn" : "",
      go: "sessions",
    },
    {
      k: "网关健康",
      v: health?.avgTtftMs ? fmtLatency(health.avgTtftMs) : "—",
      s: health?.errorRate != null ? `首字延迟 · 错误率 ${fmtPct(health.errorRate)}` : "暂无延迟采样",
      cls: health?.errorRate > 0.08 ? "bad" : health?.avgTtftMs > 5000 ? "warn" : "",
      go: "usage",
    },
  ];

  const kpiGrid = el("div", "kpi-grid");
  for (const item of kpis) {
    const card = el("button", "kpi " + item.cls);
    card.type = "button";
    const val = el("div", "kpi-v" + (item.blur ? " privacy-blur" : ""), item.v);
    card.append(el("div", "kpi-k", item.k), val, el("div", "kpi-s", item.s));
    card.addEventListener("click", () => actions.navigate(item.go));
    kpiGrid.append(card);
  }
  frag.append(kpiGrid);

  // 2. 智能额度防爆与备用推荐横幅
  const rec = store.recommendations;
  if (rec?.atRisk?.length) {
    const top = rec.atRisk[0];
    const ban = el("div", "rec-banner");
    const left = el("div", "rec-left");
    left.append(uiIcon("alert", 16));
    const copy = el("span");
    copy.append(
      el("b", "", `${clientMeta(top.provider).name}（${top.window}）仅剩 ${Math.round(top.remainingPct)}%`),
      document.createTextNode(top.runsOut ? ` · ${top.runsOut}` : ""),
    );
    left.append(copy);
    ban.append(left);

    if (rec.alternatives?.length) {
      const alts = el("div", "rec-alts");
      alts.append(el("span", "muted", "宽裕备用："));
      for (const alt of rec.alternatives.slice(0, 3)) {
        const pill = el("span", "mh-pill ok", `${clientMeta(alt.provider).short} 剩 ${alt.remainingPct}%`);
        alts.append(pill);
      }
      ban.append(alts);
    }
    frag.append(ban);
  }

  // 3. 下方双栏工作台
  const grid = el("div", "two-col");

  // 左栏：待办审批 + 活跃会话
  const colL = el("div");
  colL.style.display = "grid";
  colL.style.gap = "14px";

  const askCardWrap = el("section", "card");
  const cState = channel?.channel;
  const dsh = channel?.dsh;
  const askHead = el("div", "card-head");
  askHead.append(
    el("h2", "", "待你处理"),
    el("span", "hint", asks.length ? `${asks.length} 项待办` : cState?.online ? "通道在线" : dsh?.fileThere ? "等待 DSH 连接" : "通道未安装"),
  );
  askCardWrap.append(askHead);

  if (channel && !cState?.installed && !dsh?.fileThere) {
    askCardWrap.append(buildChannelSetupCard(dsh, () => actions.refreshChannel()));
  } else if (asks.length) {
    for (const a of asks) {
      askCardWrap.append(askCard(a, {
        sessions: store.state?.sessions ?? [],
        onAnswered: () => setTimeout(() => actions.refreshChannel(), 600),
        onOpenSession: (id) => actions.openSession(id),
      }));
    }
  } else {
    askCardWrap.append(el("div", "empty-box", cState?.online ? "所有审批与提问均已清空，Agent 正顺畅推进中。" : "通道未连接或当前没有待办事项。"));
  }
  colL.append(askCardWrap);

  const sessWrap = el("section", "card");
  const sHead = el("div", "card-head");
  const sMore = el("button", "mh-btn ghost", "全部会话 →");
  sMore.type = "button";
  sMore.addEventListener("click", () => actions.navigate("sessions"));
  sHead.append(el("h2", "", running ? `活跃会话（${running}）` : "最近会话"), sMore);
  sessWrap.append(sHead);

  const previewSessions = sessions.slice(0, 6);
  if (!previewSessions.length) {
    sessWrap.append(el("div", "empty-box", "暂未发现本地会话。打开 Claude Code、Codex 或 DSH 后这里会自动出现。"));
  } else {
    const list = el("div");
    list.style.display = "grid";
    list.style.gap = "2px";
    for (const s of previewSessions) {
      const row = el("div", "s-row");
      row.addEventListener("click", () => actions.openSession(s.id));
      row.append(agentAvatar(s.client, 24));
      const mid = el("div");
      mid.style.minWidth = "0";
      mid.append(el("div", "s-row-title", s.title || s.id));
      const meta = clientMeta(s.client);
      mid.append(el("div", "s-row-sub privacy-blur", [meta.name, s.folder || s.project].filter(Boolean).join(" · ")));
      row.append(mid);
      const end = el("div", "s-row-end");
      if (s.pending) end.append(el("span", "mh-pill warn", "等你"));
      else if (s.state === "running") end.append(equalizer("var(--ok)"), el("span", "mh-pill ok", "工作中"));
      else end.append(el("span", "mh-pill", phaseText(s)));
      row.append(end);
      list.append(row);
    }
    sessWrap.append(list);
  }
  colL.append(sessWrap);

  // 右栏：核心额度健康 + 24h 用量简报
  const colR = el("div");
  colR.style.display = "grid";
  colR.style.gap = "14px";

  const qWrap = el("section", "card");
  const qHead = el("div", "card-head");
  const qMore = el("button", "mh-btn ghost", "全部额度 →");
  qMore.type = "button";
  qMore.addEventListener("click", () => actions.navigate("quotas"));
  qHead.append(el("h2", "", "核心额度健康"), qMore);
  qWrap.append(qHead);

  if (!summaryProviders.length) {
    qWrap.append(el("div", "empty-box", "还没有读取到可计算进度的套餐额度。"));
  } else {
    const qList = el("div", "qwin-list");
    for (const p of summaryProviders.slice(0, 5)) {
      const m = quotaMetric(p.usedPct, polarity);
      const item = el("div", "qwin");
      const top = el("div", "qwin-top");
      const left = el("div", "rank-name");
      left.append(agentAvatar(p.provider, 18), el("span", "", p.name || clientMeta(p.provider).name));
      top.append(left, el("span", "qwin-val " + m.level, m.display));
      item.append(top, linearMeter(m.barPct, m.level));
      const sub = el("div", "qwin-sub");
      sub.append(el("span", "", p.window), el("span", "", p.runsOut || (p.resetsAt ? until(p.resetsAt) : "")));
      item.append(sub);
      qList.append(item);
    }
    qWrap.append(qList);
  }
  colR.append(qWrap);

  // 24h 用量微览
  const uWrap = el("section", "card");
  const uHead = el("div", "card-head");
  const uMore = el("button", "mh-btn ghost", "用量与性能 →");
  uMore.type = "button";
  uMore.addEventListener("click", () => actions.navigate("usage"));
  uHead.append(el("h2", "", "24h 消耗走势"), uMore);
  uWrap.append(uHead);

  const buckets = tokens?.buckets ?? [];
  if (buckets.length) {
    const peak = Math.max(1, ...buckets.map((b) => (b.in ?? 0) + (b.out ?? 0)));
    const bars = el("div", "chart-bars");
    bars.style.height = "84px";
    for (const b of buckets) {
      const col = el("div", "chart-col");
      const hIn = ((b.in ?? 0) / peak) * 100;
      const hOut = ((b.out ?? 0) / peak) * 100;
      if (hIn > 0) { const i = el("i", "c-in"); i.style.height = hIn + "%"; col.append(i); }
      if (hOut > 0) { const i = el("i", "c-out"); i.style.height = hOut + "%"; col.append(i); }
      attachTooltip(col, `${new Date(b.at).toLocaleString()}\n输入 ${shortNum(b.in)} · 输出 ${shortNum(b.out)}`);
      bars.append(col);
    }
    uWrap.append(bars);
    const sum = el("div", "qwin-sub");
    sum.append(
      el("span", "", `输入 ${shortNum(tokens.totals?.in)} · 输出 ${shortNum(tokens.totals?.out)}`),
      el("span", "", tokens.totals?.cacheHitRate != null ? `缓存命中 ${fmtPct(tokens.totals.cacheHitRate)}` : ""),
    );
    uWrap.append(sum);
  } else {
    uWrap.append(el("div", "empty-box", "最近 24 小时暂无 Token 消耗记录。"));
  }
  colR.append(uWrap);

  grid.append(colL, colR);
  frag.append(grid);
  body.replaceChildren(frag);
}
