// 形态 4：刘海双翼融合模式（Notch Mode）
// 专为刘海屏（以及喜欢顶部沉浸黑曜石岛的用户）打造：
//   左翼：多 Engine 圆形状态徽标组（工作中流光 / 待办脉冲 / 一键切换）
//   中区：物理刘海避让安全区（宽度可通过 settings.notchWidth 精细调节，永不遮挡信息）
//   右翼：待办提醒 + 核心额度条 + 花费 + 快捷切态/展开按钮
// 展开后平滑下延出完整的审批/问答/会话/额度指挥抽屉。
import { attachTooltip, el, equalizer, linearMeter } from "../shared/components.mjs";
import { buildResetCarouselItems, fmtMoney, quotaMetric, shortNum, shortUntil, until } from "../shared/format.mjs";
import { clientMeta, uiIcon } from "../shared/icons.mjs";
import { computeAdaptiveBudget, mountCarousel, stopCarousel, wireScrollStrip } from "./adaptive.mjs";
import { buildEngineChip } from "./engine-bar.mjs";
import { buildDrawer } from "./mode-bar.mjs";

export function renderNotchMode(root, ctx) {
  const {
    state, tokens, quotas, channel, settings, providers, engines, budget: ctxBudget,
    selectedEngine, expanded, onToggleExpand, onSelectEngine,
    onLaunchEngine, onDrag, onSwitchMode, offline,
  } = ctx;

  const budget = ctxBudget ?? computeAdaptiveBudget();
  const polarity = settings?.quotaPolarity ?? "remaining";
  const notchW = Math.min(
    Math.max(110, budget.notchMaxW - 310),
    Math.max(110, Number(settings?.notchWidth ?? 180)),
  );
  const shell = el("div", "hud-glass notch-shell");

  const wingBar = el("div", "notch-bar");
  wingBar.addEventListener("mousedown", (ev) => {
    if (ev.button !== 0 || ev.target.closest("button, [role='button']")) return;
    onDrag();
  });
  wingBar.addEventListener("dblclick", (ev) => {
    if (ev.target.closest("button, [role='button']")) return;
    onToggleExpand();
  });

  // ── 左翼：多 Engine 横向滚动排布（不截断、不挤入刘海区） ──────────
  const leftWing = el("div", "notch-wing left");
  const shown = engines?.shown ?? [];
  if (offline && !state) {
    leftWing.append(el("span", "hud-offline-inline", "连接中…"));
  } else if (shown.length) {
    const leftStrip = el("div", "eng-strip notch-strip");
    for (const eng of shown) {
      leftStrip.append(buildEngineChip(eng, {
        selected: selectedEngine === eng.id,
        size: budget.tier === "compact" ? 24 : 26,
        onSelect: (e) => onSelectEngine(e.id),
        onLaunch: (e) => onLaunchEngine(e),
      }));
    }
    leftWing.append(leftStrip);
    wireScrollStrip(leftStrip, { axis: "x", step: 96 });
  } else {
    const standby = el("button", "bar-pill standby compact");
    standby.type = "button";
    standby.append(el("i", "standby-dot"), el("span", "", "待命"));
    standby.addEventListener("click", () => onToggleExpand(true));
    attachTooltip(standby, "当前无运行中的 Agent，点击展开快捷启动");
    leftWing.append(standby);
  }
  wingBar.append(leftWing);

  // ── 中央：物理刘海避让安全区（点击可展开/收起） ──────────
  const gap = el("div", "notch-gap");
  gap.style.width = `${notchW}px`;
  gap.addEventListener("click", () => onToggleExpand());
  attachTooltip(gap, "刘海安全区 · 点击展开/收起 HUD");
  wingBar.append(gap);

  // ── 右翼：状态 + 额度 + 快捷操作 ───────────────────────
  const rightWing = el("div", "notch-wing right");
  const asksCount = (channel?.asks ?? []).filter((a) => !a.answered).length;
  const runningCount = (engines?.all ?? []).reduce((acc, e) => acc + (e.runningSessions || 0), 0);

  if (asksCount > 0) {
    const askPill = el("button", "bar-pill warn compact");
    askPill.type = "button";
    askPill.append(uiIcon("alert", 11), el("b", "", String(asksCount)), el("span", "", "待批"));
    askPill.addEventListener("click", () => onToggleExpand(true));
    attachTooltip(askPill, `${asksCount} 项审批/提问等你处理`);
    rightWing.append(askPill);
  } else if (runningCount > 0) {
    const runPill = el("button", "bar-pill live compact");
    runPill.type = "button";
    runPill.append(equalizer("var(--ok)"), el("b", "", String(runningCount)));
    runPill.addEventListener("click", () => onToggleExpand());
    attachTooltip(runPill, `${runningCount} 个会话正在工作`);
    rightWing.append(runPill);
  }

  if (tokens?.totals?.total > 0) {
    const tokChip = el("button", "notch-tok privacy-blur", shortNum(tokens.totals.total));
    tokChip.type = "button";
    tokChip.addEventListener("click", () => onToggleExpand());
    attachTooltip(tokChip, `24h Token ${shortNum(tokens.totals.total)} · 点击展开详情`);
    rightWing.append(tokChip);
  }

  const activeIntelResets = settings?.intel?.injectHudCarousel !== false ? ctx.intelResets : null;
  const carouselItems = buildResetCarouselItems(providers, quotas, { limit: 12, intelResets: activeIntelResets });
  if (carouselItems.length > 0) {
    const slot = el("div", "notch-quota-slot");
    mountCarousel("notch-quota", slot, carouselItems, (box, item, { index, total, animate, next }) => {
      const m = item.isOfficialAlert ? null : quotaMetric(item.usedPct, polarity);
      const q = el("button", `notch-quota${item.isOfficialAlert ? " is-official" : ""}${animate ? " bq-tick-in" : ""}`);
      q.type = "button";
      q.addEventListener("click", () => onToggleExpand());
      const pMeta = clientMeta(item.provider);
      const top = el("div", "bq-top");
      if (item.isOfficialAlert) {
        top.append(el("span", "bq-name", pMeta.short), el("span", "bq-official-tag", item.badge || "公告"));
        q.append(top);
      } else {
        top.append(
          el("span", "bq-name", pMeta.short),
          el("span", "bq-val " + m.level, m.value != null ? m.short : (item.resetsAt ? shortUntil(item.resetsAt) : item.runsOut || "—")),
        );
        q.append(top);
        if (m.value != null) q.append(linearMeter(m.barPct, m.level));
      }
      const foot = el("div", "nq-foot");
      const resetTxt = item.isOfficialAlert
        ? (item.windowText || "官方预告")
        : (item.resetsAt ? `↻ ${shortUntil(item.resetsAt)}` : (item.runsOut || item.window || ""));
      foot.append(el("span", "nq-reset", resetTxt));
      if (total > 1) {
        const pager = el("span", "nq-pager", `${index + 1}/${total}`);
        pager.setAttribute("role", "button");
        pager.addEventListener("click", (ev) => {
          ev.stopPropagation();
          next();
        });
        foot.append(pager);
      }
      q.append(foot);

      const others = total > 1
        ? carouselItems
            .filter((it) => it.key !== item.key)
            .slice(0, 3)
            .map((it) => `${clientMeta(it.provider).short}: ${it.isOfficialAlert ? (it.badge || "公告") : (it.resetsAt ? shortUntil(it.resetsAt) : (it.runsOut || "额度"))}`)
            .join(" · ")
        : "";
      attachTooltip(q, [
        item.isOfficialAlert ? `${item.name || pMeta.name} · 全网官方公告（非个人实时额度）` : `${item.name || pMeta.name} · ${item.window}`,
        item.isOfficialAlert ? item.windowText : (m?.value != null ? m.display : null),
        item.isOfficialAlert && item.quote ? item.quote : (!item.isOfficialAlert && item.resetsAt ? until(item.resetsAt) : (item.runsOut || null)),
        others ? `轮播队列: ${others}` : null,
        total > 1 ? "悬停暂停 · 滚轮/点序号切换 · 点击展开" : "点击展开详情",
      ].filter(Boolean).join("\n"));
      box.replaceChildren(q);
    }, { intervalMs: 4500 });
    rightWing.append(slot);
  } else {
    stopCarousel("notch-quota");
    rightWing.append(el("span", "bar-cost privacy-blur", fmtMoney(tokens?.cost?.usd, settings)));
  }

  const ringBtn = el("button", "bar-icon-btn");
  ringBtn.type = "button";
  ringBtn.append(uiIcon("orb", 13));
  ringBtn.addEventListener("click", () => onSwitchMode("orb"));
  attachTooltip(ringBtn, "切到圆形星环");
  rightWing.append(ringBtn);

  const expBtn = el("button", "bar-icon-btn");
  expBtn.type = "button";
  expBtn.append(uiIcon(expanded ? "chevronUp" : "chevronDown", 13));
  expBtn.addEventListener("click", () => onToggleExpand());
  attachTooltip(expBtn, expanded ? "收起" : "展开指挥卡片");
  rightWing.append(expBtn);

  wingBar.append(rightWing);
  shell.append(wingBar);

  if (expanded) {
    shell.append(buildDrawer({ ...ctx, mode: "notch" }));
  }

  root.replaceChildren(shell);
  const wingEach = Math.max(168, Math.min(shown.length, 5) * 30 + 36);
  const totalW = Math.min(budget.notchMaxW, Math.max(460, wingEach * 2 + notchW));
  return { w: totalW };
}
