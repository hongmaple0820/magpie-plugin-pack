// 形态 3：侧边停靠竖条（Dock Mode）——专为贴左/贴右设计，彻底解决 240px 压爆横条问题。
import { attachTooltip, el, svgEl } from "../shared/components.mjs";
import { clamp, fmtMoney, quotaMetric, until } from "../shared/format.mjs";
import { brandSvg, clientMeta, uiIcon } from "../shared/icons.mjs";
import { buildDrawer } from "./mode-bar.mjs";

export function renderDockMode(root, ctx) {
  const { settings, providers, sessions, channel, tokens, expanded, onToggleExpand, onDrag, onSwitchMode } = ctx;
  const polarity = settings?.quotaPolarity ?? "remaining";

  if (expanded) {
    const shell = el("div", "hud-glass dock-expanded");
    const head = el("div", "dock-exp-head");
    head.addEventListener("mousedown", (ev) => {
      if (ev.button !== 0 || ev.target.closest("button")) return;
      onDrag();
    });
    const title = el("div", "dock-exp-title");
    const brand = el("div", "bar-brand");
    brand.append(uiIcon("sparkles", 12));
    title.append(brand, el("span", "", "鹊楼 HUD"));
    head.append(title);

    const acts = el("div", "hd-foot-acts");
    const orbBtn = el("button", "bar-icon-btn");
    orbBtn.type = "button";
    orbBtn.append(uiIcon("orb", 14));
    orbBtn.addEventListener("click", () => onSwitchMode("orb"));
    attachTooltip(orbBtn, "切换悬浮球");

    const closeBtn = el("button", "bar-icon-btn");
    closeBtn.type = "button";
    closeBtn.append(uiIcon("chevronUp", 14));
    closeBtn.addEventListener("click", () => onToggleExpand(false));
    attachTooltip(closeBtn, "收起为侧边竖条");

    acts.append(orbBtn, closeBtn);
    head.append(acts);
    shell.append(head, buildDrawer({ ...ctx, mode: "dock" }));
    root.replaceChildren(shell);
    return { w: 364 };
  }

  // 收起态：64px 纤细竖排图标栏
  const shell = el("div", "hud-glass dock-shell");
  const strip = el("div", "dock-strip");
  strip.addEventListener("mousedown", (ev) => {
    if (ev.button !== 0 || ev.target.closest("button, [role='button']")) return;
    onDrag();
  });

  const brand = el("div", "bar-brand");
  brand.append(uiIcon("sparkles", 13));
  attachTooltip(brand, "鹊楼侧边停靠 · 按住拖动");
  strip.append(brand);

  const asksCount = (channel?.asks ?? []).filter((a) => !a.answered).length;
  if (asksCount > 0) {
    const warn = el("button", "bar-pill warn", String(asksCount));
    warn.type = "button";
    warn.style.padding = "0 7px";
    warn.style.height = "22px";
    warn.addEventListener("click", () => onToggleExpand(true));
    attachTooltip(warn, `${asksCount} 项待办，点击处理`);
    strip.append(warn);
  }

  const runningByClient = new Set(sessions.filter((s) => s.state === "running").map((s) => s.client));
  const items = providers.slice(0, 4);
  for (const p of items) {
    const meta = clientMeta(p.provider);
    const m = quotaMetric(p.usedPct, polarity);
    const btn = el("div", "dock-agent");
    btn.setAttribute("role", "button");
    btn.addEventListener("click", () => onToggleExpand(true));

    const svg = svgEl("svg", { class: "dock-ring", viewBox: "0 0 42 42", "aria-hidden": "true" });
    const r = 18;
    const circ = 2 * Math.PI * r;
    svg.append(svgEl("circle", { cx: 21, cy: 21, r, fill: "none", stroke: "var(--track)", "stroke-width": "3" }));
    if (m.barPct > 0.5) {
      svg.append(svgEl("circle", {
        cx: 21, cy: 21, r, fill: "none",
        stroke: m.level === "bad" ? "var(--bad)" : m.level === "warn" ? "var(--warn)" : meta.color,
        "stroke-width": "3", "stroke-linecap": "round",
        "stroke-dasharray": `${(circ * clamp(m.barPct, 0, 100)) / 100} ${circ}`,
        transform: "rotate(-90 21 21)",
      }));
    }
    btn.append(svg);

    const icon = brandSvg(p.provider, 16);
    icon.style.color = meta.color;
    btn.append(icon);

    if (runningByClient.has(p.provider)) btn.append(el("i", "dock-live-dot"));
    attachTooltip(btn, `${p.name || meta.name}\n${m.display}${p.resetsAt ? " · " + until(p.resetsAt) : ""}`);
    strip.append(btn);
  }

  const cost = el("div", "dock-stat privacy-blur", fmtMoney(tokens?.cost?.usd, settings));
  strip.append(cost);

  const expBtn = el("button", "bar-icon-btn");
  expBtn.type = "button";
  expBtn.append(uiIcon("chevronDown", 14));
  expBtn.addEventListener("click", () => onToggleExpand(true));
  attachTooltip(expBtn, "展开详情");
  strip.append(expBtn);

  shell.append(strip);
  root.replaceChildren(shell);
  return { w: 72 };
}
