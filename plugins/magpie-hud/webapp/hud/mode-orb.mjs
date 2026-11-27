// 形态 2：双半环悬浮球（Orb Mode）——致敬 usage-float 并升级为多 Provider + 审批直达。
import { attachTooltip, el, svgEl } from "../shared/components.mjs";
import { clamp, fmtMoney, quotaMetric, until } from "../shared/format.mjs";
import { clientMeta } from "../shared/icons.mjs";
import { buildDrawer } from "./mode-bar.mjs";

function halfArc(c, r, isLeft) {
  return `M ${c} ${c + r} A ${r} ${r} 0 0 ${isLeft ? 1 : 0} ${c} ${c - r}`;
}

export function renderOrbMode(root, ctx) {
  const { settings, providers, sessions, channel, tokens, expanded, onToggleExpand, onDrag, onOpenPanel } = ctx;
  const polarity = settings?.quotaPolarity ?? "remaining";

  // 挑出左右半环展示的 2 家（优先用户配置的 orbProviders，否则取最紧/最活跃前 2 家）
  const wanted = Array.isArray(settings?.orbProviders) ? settings.orbProviders : [];
  const picked = [];
  for (const id of wanted) {
    const hit = providers.find((p) => p.provider === id);
    if (hit) picked.push(hit);
  }
  for (const p of providers) {
    if (picked.length >= 2) break;
    if (!picked.some((x) => x.provider === p.provider)) picked.push(p);
  }

  const stage = el("div", "orb-stage");
  const wrap = el("div", "orb-wrap");
  const disc = el("div", "orb-disc");
  disc.setAttribute("role", "button");

  // 拖拽 vs 点击分离（移动超过 4px 启动系统拖窗，否则展开/收起气泡）
  let start = null;
  let dragged = false;
  disc.addEventListener("mousedown", (ev) => {
    if (ev.button !== 0) return;
    start = { x: ev.screenX, y: ev.screenY };
    dragged = false;
  });
  disc.addEventListener("mousemove", (ev) => {
    if (!start || dragged) return;
    if (Math.hypot(ev.screenX - start.x, ev.screenY - start.y) > 4) {
      dragged = true;
      start = null;
      onDrag();
    }
  });
  disc.addEventListener("mouseup", () => {
    if (start && !dragged) onToggleExpand();
    start = null;
  });
  disc.addEventListener("mouseleave", () => { start = null; });
  disc.addEventListener("dblclick", (ev) => { ev.stopPropagation(); onOpenPanel(); });

  // 绘制高工艺双半环 SVG
  const S = 98;
  const C = S / 2;
  const svg = svgEl("svg", { class: "orb-svg", viewBox: `0 0 ${S} ${S}`, "aria-hidden": "true" });

  if (picked.length >= 2) {
    picked.slice(0, 2).forEach((p, idx) => {
      const isLeft = idx === 0;
      const meta = clientMeta(p.provider);
      const outer = quotaMetric(p.usedPct, polarity);
      const dOuter = halfArc(C, 43, isLeft);
      const lenOuter = Math.PI * 43;
      svg.append(svgEl("path", { d: dOuter, fill: "none", stroke: "var(--track)", "stroke-width": "5", "stroke-linecap": "round" }));
      if (outer.barPct > 0.5) {
        svg.append(svgEl("path", {
          d: dOuter, fill: "none",
          stroke: outer.level === "bad" ? "var(--bad)" : meta.color,
          "stroke-width": "5", "stroke-linecap": "round",
          "stroke-dasharray": `${(lenOuter * clamp(outer.barPct, 0, 100)) / 100} ${lenOuter}`,
        }));
      }
      // 内环：第二窗口（若有）
      const second = p.windows?.[1];
      if (second) {
        const inner = quotaMetric(second.usedPct, polarity);
        const dInner = halfArc(C, 36.5, isLeft);
        const lenInner = Math.PI * 36.5;
        svg.append(svgEl("path", { d: dInner, fill: "none", stroke: "var(--track)", "stroke-width": "2.6", "stroke-linecap": "round", opacity: "0.7" }));
        if (inner.barPct > 0.5) {
          svg.append(svgEl("path", {
            d: dInner, fill: "none",
            stroke: inner.level === "bad" ? "var(--bad)" : inner.level === "warn" ? "var(--warn)" : meta.color,
            "stroke-width": "2.6", "stroke-linecap": "round", opacity: "0.85",
            "stroke-dasharray": `${(lenInner * clamp(inner.barPct, 0, 100)) / 100} ${lenInner}`,
          }));
        }
      }
    });
  } else {
    // 单 Provider 或无额度：画整圆环
    const p = picked[0] ?? null;
    const m = quotaMetric(p?.usedPct ?? null, polarity);
    const r = 42;
    const circ = 2 * Math.PI * r;
    svg.append(svgEl("circle", { cx: C, cy: C, r, fill: "none", stroke: "var(--track)", "stroke-width": "5" }));
    if (p && m.barPct > 0.5) {
      const color = m.level === "bad" ? "var(--bad)" : m.level === "warn" ? "var(--warn)" : clientMeta(p.provider).color;
      svg.append(svgEl("circle", {
        cx: C, cy: C, r, fill: "none", stroke: color, "stroke-width": "5", "stroke-linecap": "round",
        "stroke-dasharray": `${(circ * m.barPct) / 100} ${circ}`,
        transform: `rotate(-90 ${C} ${C})`,
      }));
    }
  }
  disc.append(svg);

  // 球心数值排版
  const halves = el("div", "orb-halves" + (picked.length < 2 ? " single" : ""));
  if (picked.length >= 2) {
    for (const p of picked.slice(0, 2)) {
      const meta = clientMeta(p.provider);
      const m = quotaMetric(p.usedPct, polarity);
      const col = el("div", "orb-half");
      col.append(el("span", "orb-cap", meta.short));
      const num = el("span", "orb-num");
      num.style.color = m.level === "bad" ? "var(--bad)" : meta.color;
      if (m.value == null) num.textContent = "—";
      else if (m.isOver) num.textContent = "满";
      else { num.append(document.createTextNode(String(Math.round(m.value))), el("small", "", "%")); }
      col.append(num);
      const second = p.windows?.[1];
      col.append(el("span", "orb-sub", second ? quotaMetric(second.usedPct, polarity).short : (m.label || "")));
      halves.append(col);
    }
    disc.append(el("span", "orb-divider"));
  } else if (picked.length === 1) {
    const p = picked[0];
    const m = quotaMetric(p.usedPct, polarity);
    const col = el("div", "orb-half");
    col.append(el("span", "orb-cap", clientMeta(p.provider).short));
    const num = el("span", "orb-num", m.short);
    num.style.fontSize = "17px";
    num.style.color = m.level === "bad" ? "var(--bad)" : clientMeta(p.provider).color;
    col.append(num);
    col.append(el("span", "orb-sub privacy-blur", fmtMoney(tokens?.cost?.usd, settings)));
    halves.append(col);
  } else {
    const col = el("div", "orb-half");
    col.append(el("span", "orb-cap", "鹊楼"));
    col.append(el("span", "orb-num privacy-blur", fmtMoney(tokens?.cost?.usd, settings)));
    col.append(el("span", "orb-sub", `${sessions.length} 会话`));
    halves.append(col);
  }
  disc.append(halves);

  const tipLines = [
    "单击展开 · 按住拖动 · 双击打开指挥台",
    ...picked.map((p) => {
      const m = quotaMetric(p.usedPct, polarity);
      return `${p.name || p.provider}: ${m.display}${p.resetsAt ? " · " + until(p.resetsAt) : ""}`;
    }),
  ];
  attachTooltip(disc, tipLines.join("\n"));
  wrap.append(disc);

  // 右上角动态计数角标（待办优先，其次在跑）
  const asksCount = (channel?.asks ?? []).filter((a) => !a.answered).length;
  const runningCount = sessions.filter((s) => s.state === "running").length;
  if (asksCount > 0 || runningCount > 0) {
    const badge = el("button", "orb-badge" + (asksCount > 0 ? " warn" : ""), String(asksCount > 0 ? asksCount : runningCount));
    badge.type = "button";
    badge.addEventListener("click", (ev) => { ev.stopPropagation(); onToggleExpand(); });
    attachTooltip(badge, asksCount > 0 ? `${asksCount} 项待你处理` : `${runningCount} 个会话工作中`);
    wrap.append(badge);
  }

  stage.append(wrap);

  if (expanded) {
    const bubble = el("div", "hud-glass orb-bubble");
    bubble.append(buildDrawer({ ...ctx, mode: "orb" }));
    stage.append(bubble);
  }

  root.replaceChildren(stage);
  return { w: expanded ? 372 : 114 };
}
