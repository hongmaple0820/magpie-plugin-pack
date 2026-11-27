// 共享高工艺 UI 零件库：HUD 与完整指挥台复用，零 innerHTML，全部安全 DOM。
import { brandSvg, clientMeta } from "./icons.mjs";
import { ago, clamp, quotaMetric } from "./format.mjs";
import { api } from "./api.mjs";

const SVGNS = "http://www.w3.org/2000/svg";

export function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

export function svgEl(tag, attrs = {}) {
  const n = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  return n;
}

export function agentAvatar(clientId, size = 24) {
  const meta = clientMeta(clientId);
  const box = el("span", "mh-avatar");
  box.style.width = size + "px";
  box.style.height = size + "px";
  box.style.background = meta.color;
  box.append(brandSvg(clientId, Math.round(size * 0.62)));
  return box;
}

export function equalizer(color) {
  const box = el("span", "eq");
  box.setAttribute("aria-hidden", "true");
  if (color) box.style.color = color;
  box.append(el("i"), el("i"), el("i"));
  return box;
}

export function linearMeter(barPct, level = "ok") {
  const wrap = el("div", "mh-meter");
  const fill = el("i", level);
  fill.style.width = clamp(barPct ?? 0, 0, 100) + "%";
  wrap.append(fill);
  return wrap;
}

const LEVEL_COLOR = { ok: "var(--ok)", warn: "var(--warn)", bad: "var(--bad)", off: "var(--muted)" };

/**
 * 精致抗锯齿额度圆环（仅用于 ≥46px 卡片主环，永不挤字）。
 */
export function quotaRing(usedPercents, size = 56, polarity = "remaining") {
  const svg = svgEl("svg", { class: "mh-ring", width: size, height: size, viewBox: `0 0 ${size} ${size}`, "aria-hidden": "true" });
  const list = (usedPercents ?? []).filter((v) => typeof v === "number" && Number.isFinite(v)).slice(0, 3);
  const center = size / 2;
  const stroke = list.length <= 1 ? 4.5 : 3.6;

  list.forEach((used, idx) => {
    const r = center - stroke / 2 - 2 - idx * (stroke + 2.5);
    if (r <= 4) return;
    const circ = 2 * Math.PI * r;
    const m = quotaMetric(used, polarity);
    svg.append(svgEl("circle", { cx: center, cy: center, r, fill: "none", stroke: "var(--track)", "stroke-width": stroke }));
    if (m.barPct > 0.5) {
      svg.append(svgEl("circle", {
        cx: center, cy: center, r, fill: "none",
        stroke: LEVEL_COLOR[m.level], "stroke-width": stroke, "stroke-linecap": "round",
        "stroke-dasharray": `${(circ * m.barPct) / 100} ${circ}`,
        transform: `rotate(-90 ${center} ${center})`,
      }));
    }
  });

  const worst = list.length ? Math.max(...list) : null;
  const metric = quotaMetric(worst, polarity);
  const val = svgEl("text", {
    x: center, y: center + 1, "text-anchor": "middle", "dominant-baseline": "middle",
    fill: metric.level === "bad" ? "var(--bad)" : "var(--fg)",
    "font-size": size >= 54 ? "12.5" : "10.5", "font-weight": "650", "font-family": "var(--mono)",
  });
  val.textContent = worst == null ? "—" : metric.isOver ? "满" : String(Math.round(metric.value));
  if (worst != null && !metric.isOver) {
    const u = svgEl("tspan", { "font-size": "8.5", fill: "var(--muted)", "font-weight": "500" });
    u.textContent = "%";
    val.append(u);
  }
  svg.append(val);
  return svg;
}

export function sparkline(points, { height = 24, color = "var(--primary)" } = {}) {
  if (!Array.isArray(points) || points.length < 2) return null;
  const W = 240;
  const H = height;
  const PAD = 2.5;
  const vals = points.map((p) => (typeof p === "number" ? p : p.v));
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = max - min || 1;
  const svg = svgEl("svg", { class: "mh-spark", viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: "none", "aria-hidden": "true" });
  const xs = vals.map((_, i) => PAD + (i / (vals.length - 1)) * (W - 2 * PAD));
  const ys = vals.map((v) => H - PAD - ((v - min) / span) * (H - 2 * PAD));
  const d = xs.map((x, i) => (i ? "L" : "M") + x.toFixed(1) + " " + ys[i].toFixed(1)).join(" ");
  svg.append(svgEl("path", { d: `${d} L${xs[xs.length - 1].toFixed(1)} ${H} L${xs[0].toFixed(1)} ${H} Z`, fill: color, opacity: "0.14" }));
  svg.append(svgEl("path", { d, fill: "none", stroke: color, "stroke-width": "1.6", "vector-effect": "non-scaling-stroke" }));
  return svg;
}

/**
 * 统一审批与提问卡片：主面板和桌面 HUD 共用同一套协议（approval 必发 allowed-once / rejected）。
 */
export function askCard(ask, { sessions = [], compact = false, onAnswered, onOpenSession } = {}) {
  const isQ = ask.kind === "question";
  const box = el("div", "mh-ask " + (isQ ? "question" : "approval"));
  box.dataset.id = ask.id;

  const head = el("div", "mh-ask-head");
  head.append(el("span", "mh-pill " + (isQ ? "live" : "warn"), isQ ? "提问" : "审批"));
  const matched = sessions.find((s) => s.id === ask.sessionId);
  const title = isQ ? (matched?.title || ask.sessionId || "提问") : (ask.toolName || "工具调用");
  head.append(el("span", "mh-ask-tool", title));
  if (ask.stale) head.append(el("span", "mh-pill bad", "可能过期"));
  head.append(el("span", "mh-ask-when", ago(ask.at)));
  if (ask.sessionId && onOpenSession) {
    const go = el("button", "mh-btn ghost", "会话");
    go.type = "button";
    go.style.height = "20px";
    go.style.padding = "0 6px";
    go.style.fontSize = "10.5px";
    go.addEventListener("click", (ev) => { ev.stopPropagation(); onOpenSession(ask.sessionId); });
    head.append(go);
  }
  box.append(head);

  const zh = ask.displayReason?.zh || "";
  const en = ask.displayReason?.en || ask.reason || "";
  if (zh || en) box.append(el("p", "mh-ask-reason", zh || en));
  if (!compact && zh && en && en !== zh) box.append(el("p", "mh-ask-sub", en));

  const submit = async (value, label) => {
    for (const b of box.querySelectorAll("button")) b.disabled = true;
    const out = await api.answerAsk(ask.id, value);
    const acts = box.querySelector(".mh-ask-acts");
    if (out.ok) {
      box.classList.add("sent");
      acts?.replaceChildren(el("span", "mh-pill ok", "已" + label + "，等待接手"));
      onAnswered?.(ask.id);
      return;
    }
    for (const b of box.querySelectorAll("button")) b.disabled = false;
    acts?.querySelector(".mh-err")?.remove();
    const err = el("span", "mh-err", out.error || "发送失败");
    err.style.color = "var(--bad)";
    err.style.fontSize = "11px";
    acts?.append(err);
  };

  if (!isQ) {
    if (ask.arguments) {
      const det = el("details", "mh-ask-args");
      det.append(el("summary", "", "查看调用参数"), el("pre", "", ask.arguments));
      box.append(det);
    }
    const acts = el("div", "mh-ask-acts");
    const yes = el("button", "mh-btn primary", "允许一次");
    yes.type = "button";
    yes.addEventListener("click", () => submit("allowed-once", "允许"));
    const no = el("button", "mh-btn danger", "拒绝");
    no.type = "button";
    no.addEventListener("click", () => submit("rejected", "拒绝"));
    acts.append(yes, no);
    box.append(acts);
    return box;
  }

  // 提问卡（单选/多选/自填）
  const qs = Array.isArray(ask.questions) ? ask.questions : [];
  const parts = [];
  qs.forEach((q, idx) => {
    const wrap = el("div", "mh-ask-q");
    wrap.append(el("div", "mh-ask-qlabel", q.label || "问题 " + (idx + 1)));
    const opts = el("div", "mh-ask-opts");
    const sync = () => {
      const missing = parts.filter(({ opts: o, other: inp }) => !o.querySelector(".on") && !inp.value.trim()).length;
      if (goBtn) goBtn.disabled = missing > 0;
    };
    for (const o of Array.isArray(q.options) ? q.options : []) {
      const btn = el("button", "mh-ask-opt", o.label || o.value || "");
      btn.type = "button";
      btn.dataset.v = String(o.value ?? "");
      btn.addEventListener("click", () => {
        if (q.multiSelect) btn.classList.toggle("on");
        else for (const sib of opts.children) sib.classList.toggle("on", sib === btn);
        sync();
      });
      opts.append(btn);
    }
    wrap.append(opts);
    const other = el("input", "mh-ask-input");
    other.placeholder = "或者直接输入回答…";
    other.addEventListener("input", () => {
      const missing = parts.filter(({ opts: o, other: inp }) => !o.querySelector(".on") && !inp.value.trim()).length;
      if (goBtn) goBtn.disabled = missing > 0;
    });
    wrap.append(other);
    parts.push({ q, opts, other });
    box.append(wrap);
  });

  const acts = el("div", "mh-ask-acts");
  const goBtn = el("button", "mh-btn primary", qs.length > 1 ? "提交答案" : "提交");
  goBtn.type = "button";
  goBtn.disabled = qs.length > 0;
  goBtn.addEventListener("click", () => {
    const answers = parts.map(({ q, opts, other }) => {
      const row = { id: String(q.id ?? ""), selected: [...opts.querySelectorAll(".on")].map((b) => b.dataset.v) };
      if (other.value.trim()) row.custom = other.value.trim();
      return row;
    });
    submit({ answers }, "提交");
  });
  acts.append(goBtn);
  box.append(acts);
  return box;
}

// 轻量零延迟自定义 Tooltip（替代迟钝的原生 title）
let tipNode = null;
function ensureTip() {
  if (tipNode) return tipNode;
  tipNode = el("div");
  tipNode.id = "mh-tooltip";
  document.body.append(tipNode);
  return tipNode;
}

export function attachTooltip(node, textFn) {
  const show = () => {
    const text = typeof textFn === "function" ? textFn() : textFn;
    if (!text) return;
    const tip = ensureTip();
    tip.textContent = text;
    tip.classList.add("show");
    const rect = node.getBoundingClientRect();
    const tw = tip.offsetWidth;
    const th = tip.offsetHeight;
    let left = rect.left + rect.width / 2 - tw / 2;
    left = clamp(left, 8, Math.max(8, window.innerWidth - tw - 8));
    let top = rect.top - th - 8;
    if (top < 8) top = rect.bottom + 8;
    tip.style.left = Math.round(left) + "px";
    tip.style.top = Math.round(top) + "px";
  };
  const hide = () => tipNode?.classList.remove("show");
  node.addEventListener("mouseenter", show);
  node.addEventListener("mouseleave", hide);
  node.addEventListener("focus", show);
  node.addEventListener("blur", hide);
}
