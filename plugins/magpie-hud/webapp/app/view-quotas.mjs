// 视图 3：额度与多账号管理（明确极性切换 + 仅看在用/全部切换 + 防爆备用推荐）
import { agentAvatar, el, linearMeter, quotaRing, sparkline } from "../shared/components.mjs";
import { ago, percentOf, quotaMetric, until } from "../shared/format.mjs";
import { clientMeta, uiIcon } from "../shared/icons.mjs";

function renderFallbackClients(host, quotas, history, polarity) {
  const clients = quotas?.clients ?? [];
  const series = history?.series ?? [];
  const grid = el("div", "quota-grid");
  let okCount = 0;

  for (const c of clients) {
    const meta = clientMeta(c.client);
    if (c?.status === "ok" && Array.isArray(c.quotas) && c.quotas.length) {
      okCount++;
      const card = el("div", "qcard");
      const top = el("div", "qcard-top");
      top.append(quotaRing(c.quotas.map((q) => percentOf(q)), 56, polarity));
      const id = el("div", "qcard-id");
      const title = el("div", "qcard-title");
      title.append(agentAvatar(c.client, 20), el("h3", "", meta.name));
      id.append(title);
      id.append(el("div", "qcard-sub privacy-blur", [c.account?.label, c.account?.plan].filter(Boolean).join(" · ") || "CLI 直连"));
      top.append(id);
      card.append(top);

      const list = el("div", "qwin-list");
      for (const q of c.quotas) {
        const m = quotaMetric(percentOf(q), polarity);
        const w = el("div", "qwin");
        const wTop = el("div", "qwin-top");
        wTop.append(el("span", "qwin-nm", q.name || q.id), el("span", "qwin-val " + m.level, m.display));
        w.append(wTop, linearMeter(m.barPct, m.level));
        const sub = el("div", "qwin-sub");
        sub.append(el("span", "", q.shortLabel || ""), el("span", "", q.resetAt ? until(q.resetAt) : ""));
        w.append(sub);
        list.append(w);
      }
      card.append(list);

      const row = series.find((s) => s.client === c.client);
      if (row) {
        const sp = sparkline(row.points);
        if (sp) card.append(sp);
        if (row.burn) {
          const hrs = row.burn.fullInMs ? row.burn.fullInMs / 3_600_000 : 0;
          const txt = hrs
            ? `消耗 ${row.burn.percentPerHour.toFixed(1)}%/h · 预计 ${hrs < 1 ? Math.max(1, Math.round(row.burn.fullInMs / 60_000)) + " 分钟" : hrs.toFixed(1) + "h"} 后满`
            : `消耗 ${row.burn.percentPerHour.toFixed(1)}%/h`;
          card.append(el("div", "qwin-sub", txt));
        }
      }
      grid.append(card);
    }
  }

  if (!okCount) {
    const notes = clients.map((c) => {
      const n = clientMeta(c.client).name;
      if (c?.status === "no_plan_limits") return `${n}：API Key 无套餐限制`;
      if (c?.status === "signed_out") return `${n}：未登录`;
      return `${n}：${c?.notice || "读取失败"}`;
    });
    const empty = el("div", "empty-box");
    empty.append(el("b", "", "暂未读取到套餐额度"));
    empty.append(document.createTextNode(notes.join(" · ") || "登录 Magpie 的任意 Provider 或 Claude/Codex CLI 后，这里会自动汇总全部窗口。"));
    host.append(empty);
    return;
  }
  host.append(grid);
}

export function renderQuotasView(body, actEl, ctx) {
  const { store, usedProviders, actions } = ctx;
  const settings = store.settings ?? {};
  const polarity = settings.quotaPolarity ?? "remaining";
  const showAll = !!settings.showAllProviders;
  const allAccounts = store.quotas?.providers ?? [];
  const usedCount = allAccounts.filter((a) => usedProviders.has(a.provider)).length;

  // 顶栏控制：仅看在用 / 全部 + 显示剩余 / 已用
  actEl.replaceChildren();
  const filterSeg = el("div", "seg");
  const btnUsed = el("button", !showAll ? "on" : "", `仅看在用${usedCount ? ` (${usedCount})` : ""}`);
  btnUsed.type = "button";
  btnUsed.addEventListener("click", () => actions.updateSettings({ showAllProviders: false }, true));
  const btnAll = el("button", showAll ? "on" : "", `全部 (${allAccounts.length})`);
  btnAll.type = "button";
  btnAll.addEventListener("click", () => actions.updateSettings({ showAllProviders: true }, true));
  filterSeg.append(btnUsed, btnAll);

  const polSeg = el("div", "seg");
  const btnRem = el("button", polarity === "remaining" ? "on" : "", "显示剩余");
  btnRem.type = "button";
  btnRem.addEventListener("click", () => actions.updateSettings({ quotaPolarity: "remaining" }, true));
  const btnUse = el("button", polarity === "used" ? "on" : "", "显示已用");
  btnUse.type = "button";
  btnUse.addEventListener("click", () => actions.updateSettings({ quotaPolarity: "used" }, true));
  polSeg.append(btnRem, btnUse);
  actEl.append(filterSeg, polSeg);

  const frag = document.createDocumentFragment();

  // 智能防爆建议
  const rec = store.recommendations;
  if (rec?.atRisk?.length) {
    const ban = el("div", "rec-banner");
    const left = el("div", "rec-left");
    left.append(uiIcon("alert", 16));
    const names = rec.atRisk.slice(0, 2).map((w) => `${clientMeta(w.provider).short}·${w.window} (剩 ${Math.round(w.remainingPct)}%)`).join("、");
    left.append(el("span", "", `高危预警：${names}`));
    ban.append(left);
    if (rec.alternatives?.length) {
      const alts = el("div", "rec-alts");
      alts.append(el("span", "muted", "建议切换至："));
      for (const a of rec.alternatives) {
        alts.append(el("span", "mh-pill ok", `${clientMeta(a.provider).short} 剩 ${a.remainingPct}%`));
      }
      ban.append(alts);
    }
    frag.append(ban);
  }

  const accounts = showAll || usedProviders.size === 0
    ? allAccounts
    : allAccounts.filter((a) => usedProviders.has(a.provider));

  if (!accounts.length) {
    renderFallbackClients(frag, store.quotas, store.history, polarity);
    body.replaceChildren(frag);
    return;
  }

  // 7d 走势索引
  const histIndex = new Map();
  for (const s of store.quotaHistory?.series ?? []) histIndex.set(s.account + "\u0000" + s.window, s);

  // 按 provider 分组
  const groups = new Map();
  for (const a of accounts) {
    const list = groups.get(a.provider) ?? (groups.set(a.provider, []), groups.get(a.provider));
    list.push(a);
  }

  const grid = el("div", "quota-grid");
  for (const [providerId, list] of groups) {
    const meta = clientMeta(providerId);
    const measured = list.flatMap((a) => (a.windows ?? []).map((w) => percentOf(w)).filter((v) => v != null));
    const card = el("div", "qcard");

    const top = el("div", "qcard-top");
    if (measured.length) {
      top.append(quotaRing(measured.slice().sort((a, b) => b - a).slice(0, 3), 56, polarity));
    } else {
      top.append(agentAvatar(providerId, 44));
    }
    const id = el("div", "qcard-id");
    const title = el("div", "qcard-title");
    title.append(agentAvatar(providerId, 18), el("h3", "", list[0].name || meta.name));
    if (list[0].plan) title.append(el("span", "mh-pill live", list[0].plan));
    id.append(title);

    const bits = [];
    if (list.length > 1) bits.push(`${list.length} 个账号`);
    const lastRead = list.map((a) => a.readAt).filter(Boolean).sort().pop();
    const arbAt = Math.max(0, ...list.flatMap((a) => (a.windows ?? []).map((w) => w.arb?.observedAt ?? 0)));
    const readAt = Math.max(lastRead ? Date.parse(lastRead) : 0, arbAt);
    if (readAt) bits.push("读于 " + ago(readAt));
    if (bits.length) id.append(el("div", "qcard-sub", bits.join(" · ")));
    top.append(id);
    card.append(top);

    for (const a of list) {
      if (list.length > 1 && a.user) card.append(el("div", "qcard-acc privacy-blur", a.user));
      if (a.drift) {
        card.append(el("div", "qcard-sub", `字段结构变化（${a.drift}），暂无法计算进度。`));
        continue;
      }
      const wList = el("div", "qwin-list");
      for (const w of a.windows ?? []) {
        const p = percentOf(w);
        const item = el("div", "qwin");
        const wTop = el("div", "qwin-top");
        wTop.append(el("span", "qwin-nm", w.name));

        if (p != null) {
          const m = quotaMetric(p, polarity);
          wTop.append(el("span", "qwin-val " + m.level, m.display));
          item.append(wTop, linearMeter(m.barPct, m.level));
        } else {
          const valStr = w.left != null ? `剩 ${w.left}${w.unit ?? ""}` : (w.display || "—");
          wTop.append(el("span", "qwin-val", valStr));
          item.append(wTop);
        }

        const sub = el("div", "qwin-sub");
        const leftText = [];
        if (w.runsOut) leftText.push(w.runsOut);
        else if (w.resetsAt) leftText.push(until(w.resetsAt));
        if (w.arb && w.arb.cross > 0) leftText.push(`${w.arb.cross + 1} 源仲裁${w.arb.mismatch ? "·有分歧" : ""}`);
        sub.append(el("span", "", leftText.join(" · ")));

        const hist = histIndex.get((a.provider + "|" + (a.user ?? "")) + "\u0000" + w.name);
        if (hist?.dropPerHour > 0) {
          const burn = el("span", "", `▼ ${hist.dropPerHour.toFixed(2)}/h`);
          burn.style.color = "var(--warn)";
          sub.append(burn);
        }
        if (sub.childElementCount) item.append(sub);
        if (hist?.points?.length >= 2) {
          const sp = sparkline(hist.points.map((pt) => pt.left), { height: 22, color: meta.color });
          if (sp) item.append(sp);
        }
        wList.append(item);
      }
      if (wList.childElementCount) card.append(wList);
    }
    grid.append(card);
  }

  frag.append(grid);
  body.replaceChildren(frag);
}
