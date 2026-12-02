// 视图 7：多源情报雷达（重置对比 / 热点与日报 / Token 羊毛 / 数据源健康）。
// 全部采用安全 DOM 构建（零 innerHTML），外部链接统一 noopener。
import { api } from "../shared/api.mjs";
import { agentAvatar, el } from "../shared/components.mjs";
import { ago, fmtPct, quotaMetric } from "../shared/format.mjs";
import { clientMeta, uiIcon } from "../shared/icons.mjs";

let activeSubtab = "resets"; // resets | briefing | deals | health
let dealQuery = "";
let storyState = new Map(); // publicId -> { loading, content, error }
let intelBusy = false;

const SUBTABS = [
  { id: "resets", label: "重置对比", icon: "radar" },
  { id: "briefing", label: "热点与日报", icon: "flame" },
  { id: "deals", label: "Token 羊毛", icon: "gift" },
  { id: "health", label: "数据源健康", icon: "shield" },
];

function extLink(href, label, cls = "mh-btn xs ghost") {
  const a = el("a", cls, label);
  a.href = href;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  return a;
}

function consensusBadge(consensus) {
  if (consensus === "agreed") return el("span", "mh-pill ok intel-cons", "多源核验一致");
  if (consensus === "ahead") return el("span", "mh-pill primary intel-cons", "有源更新领先");
  if (consensus === "single") return el("span", "mh-pill warn intel-cons", "单源覆盖");
  return el("span", "mh-pill intel-cons", "暂无数据");
}

function healthStatusPill(status) {
  if (status === "online") return el("span", "mh-pill ok", "在线");
  if (status === "degraded") return el("span", "mh-pill warn", "部分降级");
  if (status === "disabled") return el("span", "mh-pill", "已停用");
  if (status === "offline") return el("span", "mh-pill bad", "离线/不可达");
  return el("span", "mh-pill", "待巡检");
}

function renderResetsTab(wrap, resets) {
  const notice = el("div", "rec-banner info");
  const left = el("div", "rec-left");
  left.append(
    uiIcon("shield", 15),
    el("span", "", "以下为「全网官方重置公告与状态」交叉核验（AIHOT + Si Reset + 官方 Statuspage），与您的个人套餐余额周期严格分区，互不混淆。"),
  );
  notice.append(left);
  wrap.append(notice);

  const providers = resets?.providers ?? [];
  if (!providers.length) {
    wrap.append(el("div", "empty-box", "暂未获取到外部重置公告数据（可点击右上角「巡检全部源」或检查网络设置）。"));
    return;
  }

  const grid = el("div", "intel-reset-grid");
  for (const p of providers) {
    const hasPend = (p.pending?.length ?? 0) > 0;
    const card = el("section", `card intel-card${hasPend ? " is-pending" : ""}`);

    const head = el("div", "card-head");
    const titleWrap = el("div", "intel-card-title");
    titleWrap.append(agentAvatar(p.provider, 22), el("b", "", p.label));
    if (p.vendorStatus) {
      const vs = p.vendorStatus;
      titleWrap.append(
        el("span", `mh-pill ${vs.healthy ? "ok" : "warn"}`, vs.healthy ? "官网正常" : `官网 ${vs.indicator}`),
      );
    }
    head.append(titleWrap, consensusBadge(p.comparison?.consensus));
    card.append(head);

    // 1. 待生效官方预告（最高高亮）
    if (hasPend) {
      for (const f of p.pending) {
        const box = el("div", "intel-pending-box");
        const top = el("div", "intel-pending-top");
        top.append(
          el("span", "mh-pill warn", f.kind === "reset_card" ? "重置卡预告" : "待生效预告"),
          el("b", "", f.windowText || f.title || "即将重置"),
        );
        box.append(top);
        if (f.scope) box.append(el("div", "intel-meta", `适用范围：${f.scope}`));
        if (f.quote) box.append(el("p", "intel-quote", `${f.author ? `${f.author}: ` : ""}${f.quote}`));
        if (f.postUrl) {
          const row = el("div", "intel-links");
          row.append(extLink(f.postUrl, `查看原帖 (${f.postTime || "X"})`));
          box.append(row);
        }
        card.append(box);
      }
    } else {
      card.append(el("div", "intel-empty-pending", "暂无新的待生效预告"));
    }

    // 2. 最近一次已确认事实
    if (p.latest) {
      const lat = el("div", "intel-latest-box");
      const top = el("div", "intel-latest-top");
      top.append(
        el("span", "intel-k", p.latest.kind === "reset_card" ? "最近重置卡" : "最近确认重置"),
        el("b", "tabular", p.latest.confirmTime || "—"),
      );
      lat.append(top);
      if (p.latest.scope) lat.append(el("div", "intel-meta", `适用：${p.latest.scope}`));
      if (p.latest.quote) lat.append(el("p", "intel-quote", `${p.latest.author ? `${p.latest.author}: ` : ""}${p.latest.quote}`));
      if (p.latest.postUrl) {
        const links = el("div", "intel-links");
        links.append(extLink(p.latest.postUrl, "原帖依据"));
        if (p.calendarUrl) links.append(extLink(p.calendarUrl, "重置日历"));
        lat.append(links);
      }
      card.append(lat);
    }

    // 3. 多源交叉核验对照表（AIHOT vs Si Reset）
    const cmp = el("div", "intel-compare-table");
    const cmpTitle = el("div", "intel-compare-head");
    cmpTitle.append(el("span", "", "多源对照"), el("span", "muted", p.comparison?.note || ""));
    cmp.append(cmpTitle);

    const rows = el("div", "intel-compare-rows");
    const ai = p.comparison?.perSource?.aihot;
    const si = p.comparison?.perSource?.["si-reset"];
    const srcPairs = [
      [
        "AIHOT MCP",
        ai
          ? `最新 ${ai.lastResetDate || "—"} · ${p.stats?.resetCount90d != null ? `90天${p.stats.resetCount90d}次` : "在线"}`
          : "未覆盖 / 离线",
        Boolean(ai),
      ],
      [
        "Si Reset",
        si
          ? `最新 ${si.lastResetDate || "—"} · ${si.totalResets != null ? `累计${si.totalResets}次` : "在线"}${si.avgIntervalDays != null ? ` · 均隔${si.avgIntervalDays}天` : ""}`
          : "未覆盖 / 离线",
        Boolean(si),
      ],
    ];
    for (const [name, desc, ok] of srcPairs) {
      const r = el("div", "intel-compare-row");
      r.append(
        el("span", `intel-src-tag ${ok ? "ok" : "off"}`, name),
        el("span", "intel-src-val tabular", desc),
      );
      rows.append(r);
    }
    cmp.append(rows);
    card.append(cmp);

    grid.append(card);
  }
  wrap.append(grid);
}

function renderBriefingTab(wrap, briefing, onRerender) {
  if (!briefing) {
    wrap.append(el("div", "empty-box", "正在等待情报数据加载…"));
    return;
  }

  if (briefing.fallbackActive) {
    const fb = el("div", "rec-banner");
    fb.append(
      el("span", "", "主源 AIHOT 热点/日报当前不可达，已自动切换至国际社区兜底源（Hacker News AI + Hugging Face 每日论文）。"),
    );
    wrap.append(fb);
  }

  const topGrid = el("div", "intel-brief-grid");

  // 左栏：AIHOT 热点 Top 10（支持展开时间线脉络）
  const hotCard = el("section", "card");
  const hotHead = el("div", "card-head");
  hotHead.append(
    el("h2", "", "AI 热点 Top 10（AIHOT 多源聚合）"),
    el("span", "hint", `${briefing.hotTopics?.length || 0} 条热点`),
  );
  hotCard.append(hotHead);

  if (!briefing.hotTopics?.length) {
    hotCard.append(el("div", "empty-box", "AIHOT 热点榜暂不可用，请查看右侧国际社区与论文兜底流。"));
  } else {
    const list = el("div", "intel-list");
    for (const item of briefing.hotTopics) {
      const row = el("div", "intel-item-row");
      const main = el("div", "intel-item-main");
      const headLine = el("div", "intel-item-title");
      headLine.append(el("span", "intel-rank", `#${item.rank}`));
      headLine.append(extLink(item.url, item.title, "intel-link-title"));
      main.append(headLine);
      main.append(
        el("div", "intel-meta", [item.sources, item.sourceCount ? `${item.sourceCount} 个信源` : "", item.updatedAt ? `进展 ${item.updatedAt}` : ""].filter(Boolean).join(" · ")),
      );

      if (item.publicId) {
        const st = storyState.get(item.publicId);
        const btn = el("button", "mh-btn xs ghost", st?.loading ? "读取脉络…" : st?.content ? "收起脉络" : "查看脉络");
        btn.type = "button";
        btn.disabled = Boolean(st?.loading);
        btn.addEventListener("click", async () => {
          const cur = storyState.get(item.publicId);
          if (cur?.content) {
            storyState.delete(item.publicId);
            onRerender();
            return;
          }
          storyState.set(item.publicId, { loading: true });
          onRerender();
          try {
            const res = await api.intelStory(item.publicId);
            storyState.set(item.publicId, { loading: false, content: res?.content || "", error: res?.error || "" });
          } catch (err) {
            storyState.set(item.publicId, { loading: false, error: String(err?.message ?? err) });
          }
          onRerender();
        });
        row.append(main, btn);
        list.append(row);

        if (st && !st.loading) {
          const sBox = el("div", "intel-story-box");
          sBox.append(el("pre", "intel-story-pre", st.content || st.error || "暂无更多脉络"));
          list.append(sBox);
        }
      } else {
        row.append(main);
        list.append(row);
      }
    }
    hotCard.append(list);
  }
  topGrid.append(hotCard);

  // 右栏：今日 AI 日报（每日 08:00 发布）
  const dailyCard = el("section", "card");
  const d = briefing.daily;
  const dHead = el("div", "card-head");
  dHead.append(el("h2", "", d?.issueTitle || "AI 日报"));
  if (d?.pageUrl) dHead.append(extLink(d.pageUrl, "阅读原报"));
  dailyCard.append(dHead);

  if (!d) {
    dailyCard.append(el("div", "empty-box", "AIHOT 今日日报暂不可用，请参考下方 Hacker News 与 Hugging Face 每日论文。"));
  } else {
    if (d.headline) {
      const hl = el("div", "intel-headline");
      hl.append(el("span", "mh-pill primary", "头条"), el("b", "", d.headline));
      dailyCard.append(hl);
    }
    for (const sec of d.sections ?? []) {
      const secWrap = el("div", "intel-daily-sec");
      secWrap.append(el("div", "intel-sec-title", sec.name));
      for (const it of sec.items ?? []) {
        const row = el("div", "intel-daily-item");
        row.append(
          extLink(it.url, it.title, "intel-link-title"),
          el("div", "intel-meta", [it.source, it.extraCount ? `另外 ${it.extraCount} 家报道` : ""].filter(Boolean).join(" · ")),
        );
        if (it.summary) row.append(el("div", "intel-summary", it.summary));
        secWrap.append(row);
      }
      dailyCard.append(secWrap);
    }
    if (d.flashes?.length) {
      const fWrap = el("div", "intel-daily-sec");
      fWrap.append(el("div", "intel-sec-title", "快讯"));
      for (const fl of d.flashes.slice(0, 8)) {
        const row = el("div", "intel-flash-row");
        row.append(el("span", "intel-flash-time tabular", fl.time), extLink(fl.url, fl.title, "intel-link-title"), el("span", "muted", fl.source));
        fWrap.append(row);
      }
      dailyCard.append(fWrap);
    }
  }
  topGrid.append(dailyCard);
  wrap.append(topGrid);

  // 国际兜底与前沿论文双栏：Hacker News + Hugging Face Daily Papers
  const botGrid = el("div", "intel-brief-grid");

  const hnCard = el("section", "card");
  const hnHead = el("div", "card-head");
  hnHead.append(el("h2", "", "Hacker News AI 热帖（7 日高票）"), el("span", "hint", `${briefing.hn?.length || 0} 条`));
  hnCard.append(hnHead);
  if (!briefing.hn?.length) {
    hnCard.append(el("div", "empty-box", "暂无 HN 数据。"));
  } else {
    const list = el("div", "intel-list");
    for (const h of briefing.hn.slice(0, 10)) {
      const row = el("div", "intel-item-row");
      const main = el("div", "intel-item-main");
      main.append(extLink(h.url, h.title, "intel-link-title"));
      main.append(el("div", "intel-meta", `${h.points} 赞 · ${h.comments} 评论 · @${h.author}`));
      row.append(main, extLink(h.hnUrl, "讨论"));
      list.append(row);
    }
    hnCard.append(list);
  }
  botGrid.append(hnCard);

  const hfCard = el("section", "card");
  const hfHead = el("div", "card-head");
  hfHead.append(el("h2", "", "Hugging Face 每日论文"), el("span", "hint", `${briefing.hf?.length || 0} 篇`));
  hfCard.append(hfHead);
  if (!briefing.hf?.length) {
    hfCard.append(el("div", "empty-box", "暂无 HF Daily Papers 数据。"));
  } else {
    const list = el("div", "intel-list");
    for (const p of briefing.hf.slice(0, 10)) {
      const row = el("div", "intel-item-row");
      const main = el("div", "intel-item-main");
      main.append(extLink(p.url, p.title, "intel-link-title"));
      if (p.summary) main.append(el("div", "intel-summary", p.summary));
      main.append(el("div", "intel-meta", `arXiv:${p.id} · ▲ ${p.upvotes}`));
      row.append(main);
      list.append(row);
    }
    hfCard.append(list);
  }
  botGrid.append(hfCard);
  wrap.append(botGrid);
}

function renderDealsTab(wrap, deals, settings, onRerender) {
  if (!deals) {
    wrap.append(el("div", "empty-box", "正在扫描免费大模型算力与限免活动…"));
    return;
  }

  // 1. OpenRouter 实时 `:free` 零元模型列表
  const orCard = el("section", "card");
  const orHead = el("div", "card-head");
  orHead.append(
    el("h2", "", "OpenRouter 实时零元模型 (:free)"),
    el("span", "hint", `${deals.freeCount || 0} 个可用免费模型${deals.totalOpenRouterModels ? ` / 全目录 ${deals.totalOpenRouterModels}` : ""}`),
  );
  orCard.append(orHead);

  const searchBar = el("div", "intel-search-bar");
  const input = document.createElement("input");
  input.type = "search";
  input.className = "s-input intel-search-input";
  input.placeholder = "按模型名或厂商过滤（如 ernie / nvidia / nemotron / deepseek）…";
  input.value = dealQuery;
  input.addEventListener("input", () => {
    dealQuery = input.value;
    onRerender();
  });
  searchBar.append(input);
  orCard.append(searchBar);

  const q = dealQuery.trim().toLowerCase();
  const filteredModels = (deals.freeModels ?? []).filter((m) =>
    !q || m.id.toLowerCase().includes(q) || m.name.toLowerCase().includes(q) || m.vendor.toLowerCase().includes(q),
  );

  if (!filteredModels.length) {
    orCard.append(el("div", "empty-box", q ? `未找到匹配「${dealQuery}」的免费模型。` : "暂无 OpenRouter 免费模型数据。"));
  } else {
    const mGrid = el("div", "intel-deal-grid");
    for (const m of filteredModels.slice(0, 24)) {
      const box = el("div", "intel-deal-card");
      const top = el("div", "intel-deal-top");
      top.append(el("b", "intel-deal-name", m.name), el("span", "mh-pill ok", "$0/M"));
      box.append(top);
      box.append(el("div", "intel-meta tabular", [m.id, m.contextLength ? `${Math.round(m.contextLength / 1024)}K ctx` : ""].filter(Boolean).join(" · ")));
      const acts = el("div", "intel-links");
      const copyBtn = el("button", "mh-btn xs", "复制模型 ID");
      copyBtn.type = "button";
      copyBtn.addEventListener("click", async () => {
        try {
          await navigator.clipboard?.writeText(m.id);
          copyBtn.textContent = "已复制";
          setTimeout(() => { copyBtn.textContent = "复制模型 ID"; }, 1400);
        } catch { /* ignore */ }
      });
      acts.append(copyBtn, extLink(m.url, "查看详情"));
      box.append(acts);
      mGrid.append(box);
    }
    orCard.append(mGrid);
  }
  wrap.append(orCard);

  // 2. 下排双栏：AIHOT 社区免费额度资讯 + 本机已有可用渠道余额
  const botGrid = el("div", "intel-brief-grid");

  const newsCard = el("section", "card");
  const nHead = el("div", "card-head");
  nHead.append(el("h2", "", "近期限免与免费额度资讯（AIHOT 检索）"), el("span", "hint", `${deals.communityDeals?.length || 0} 条`));
  newsCard.append(nHead);
  if (!deals.communityDeals?.length) {
    newsCard.append(el("div", "empty-box", "暂无限免资讯（AIHOT 源可能离线或已停用）。"));
  } else {
    const list = el("div", "intel-list");
    for (const d of deals.communityDeals) {
      const row = el("div", "intel-item-row");
      const main = el("div", "intel-item-main");
      main.append(extLink(d.url, d.title, "intel-link-title"));
      if (d.summary) main.append(el("div", "intel-summary", d.summary));
      main.append(el("div", "intel-meta", [d.source, d.publishedAt, d.category].filter(Boolean).join(" · ")));
      row.append(main);
      if (d.originUrl) row.append(extLink(d.originUrl, "原文"));
      list.append(row);
    }
    newsCard.append(list);
  }
  botGrid.append(newsCard);

  const localCard = el("section", "card");
  const lHead = el("div", "card-head");
  lHead.append(el("h2", "", "本机已有可用配额 / 积分渠道"), el("span", "hint", `${deals.localChannels?.length || 0} 个可用`));
  localCard.append(lHead);
  if (!deals.localChannels?.length) {
    localCard.append(el("div", "empty-box", "暂未在本机 Magpie 台账中检测到空闲渠道。"));
  } else {
    const list = el("div", "intel-list");
    const polarity = settings?.quotaPolarity ?? "remaining";
    for (const ch of deals.localChannels) {
      const m = quotaMetric(ch.usedPct, polarity);
      const row = el("div", "intel-item-row");
      const left = el("div", "intel-item-main");
      left.append(el("b", "", `${ch.name || clientMeta(ch.provider).name} · ${ch.window}`));
      left.append(el("div", "intel-meta", [ch.display, ch.left != null ? `余额 ${ch.left}` : ""].filter(Boolean).join(" · ")));
      const right = el("span", `mh-pill ${m.level === "bad" ? "bad" : m.level === "warn" ? "warn" : "ok"}`, m.value != null ? m.short : "可用");
      row.append(left, right);
      list.append(row);
    }
    localCard.append(list);
  }
  botGrid.append(localCard);

  wrap.append(botGrid);
}

function renderHealthTab(wrap, healthList, settings, actions, onForceRefresh) {
  const top = el("div", "rec-banner info");
  const left = el("div", "rec-left");
  left.append(
    uiIcon("shield", 15),
    el("span", "", "多源容灾机制：主源失效时自动切换至备用源（Si Reset / HN / HF），互不影响。您可以随时单独启停任意数据源。"),
  );
  const btn = el("button", "mh-btn primary xs", intelBusy ? "巡检中…" : "立即巡检全部源");
  btn.type = "button";
  btn.disabled = intelBusy;
  btn.addEventListener("click", onForceRefresh);
  top.append(left, btn);
  wrap.append(top);

  const grid = el("div", "intel-provider-grid");
  for (const h of healthList ?? []) {
    const card = el("section", "card intel-prov-card");
    const head = el("div", "card-head");
    head.append(el("b", "", h.name), healthStatusPill(h.status));
    card.append(head);
    card.append(el("div", "intel-meta", h.role));

    const stats = el("div", "intel-prov-stats tabular");
    stats.append(
      el("span", "", `缓存条数：${h.itemCount ?? 0}`),
      el("span", "", `延迟：${h.latencyMs != null ? `${h.latencyMs}ms` : "—"}`),
      el("span", "", `上次拉取：${h.fetchedAt ? ago(h.fetchedAt) : "未拉取"}`),
    );
    card.append(stats);
    if (h.error) card.append(el("div", "intel-err", `最近异常：${h.error}`));

    const foot = el("div", "intel-prov-foot");
    foot.append(extLink(h.url, "访问官网"));
    const toggle = el("button", "toggle" + (h.enabled ? " on" : ""));
    toggle.type = "button";
    toggle.setAttribute("role", "switch");
    toggle.setAttribute("aria-checked", String(!!h.enabled));
    toggle.addEventListener("click", () => {
      actions.updateSettings({ intel: { providers: { [h.id]: !h.enabled } } }, true);
      setTimeout(() => actions.refreshIntel(true), 120);
    });
    foot.append(toggle);
    card.append(foot);

    grid.append(card);
  }
  wrap.append(grid);
}

export function renderIntelView(body, actEl, ctx) {
  const { store, actions } = ctx;
  const intel = store.intel;

  const refreshBtn = el("button", "mh-btn xs", intelBusy ? "巡检中…" : "巡检全部源");
  refreshBtn.type = "button";
  refreshBtn.disabled = intelBusy;
  const triggerRefresh = async () => {
    if (intelBusy) return;
    intelBusy = true;
    actions.navigate("intel");
    try {
      await actions.refreshIntel(true);
    } finally {
      intelBusy = false;
      actions.navigate("intel");
    }
  };
  refreshBtn.addEventListener("click", triggerRefresh);
  actEl.replaceChildren(
    el("span", "muted", intel?.at ? `巡检于 ${new Date(intel.at).toLocaleTimeString()}` : "按需巡检多源情报"),
    refreshBtn,
  );

  const stack = el("div", "intel-stack");

  if (store.settings?.intel?.enabled === false) {
    const offBox = el("div", "empty-box");
    const btn = el("button", "mh-btn primary xs", "开启多源情报雷达");
    btn.type = "button";
    btn.addEventListener("click", () => {
      actions.updateSettings({ intel: { enabled: true } }, true);
      setTimeout(() => actions.refreshIntel(true), 120);
    });
    offBox.append(el("b", "", "多源情报与外部巡检已关闭"), el("p", "", "当前不发起任何第三方外网请求；开启后可融合监控官方重置公告、AI 日报与免费算力。"), btn);
    stack.append(offBox);
    body.replaceChildren(stack);
    return;
  }

  // 子标签栏
  const bar = el("div", "intel-tabs");
  for (const t of SUBTABS) {
    const b = el("button", `intel-tab${activeSubtab === t.id ? " on" : ""}`);
    b.type = "button";
    b.append(uiIcon(t.icon, 14), el("span", "", t.label));
    if (t.id === "resets" && (intel?.resets?.pendingCount ?? 0) > 0) {
      b.append(el("span", "nav-badge warn", String(intel.resets.pendingCount)));
    }
    b.addEventListener("click", () => {
      activeSubtab = t.id;
      renderIntelView(body, actEl, ctx);
    });
    bar.append(b);
  }
  stack.append(bar);

  const panel = el("div", "intel-panel");
  const rerender = () => renderIntelView(body, actEl, ctx);
  if (activeSubtab === "briefing") renderBriefingTab(panel, intel?.briefing, rerender);
  else if (activeSubtab === "deals") renderDealsTab(panel, intel?.deals, store.settings, rerender);
  else if (activeSubtab === "health") renderHealthTab(panel, intel?.providersHealth, store.settings, actions, triggerRefresh);
  else renderResetsTab(panel, intel?.resets);

  stack.append(panel);
  body.replaceChildren(stack);
}
