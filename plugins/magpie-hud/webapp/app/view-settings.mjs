// 视图 6：分组设置中心（每一项开关都 100% 真实驱动桌面 HUD 与主指挥台）
import { el } from "../shared/components.mjs";
import { ago } from "../shared/format.mjs";
import { clientMeta } from "../shared/icons.mjs";
import { api } from "../shared/api.mjs";

const POSITIONS = [
  ["top-center", "顶部居中"],
  ["top-left", "左上"],
  ["top-right", "右上"],
  ["left", "贴左"],
  ["right", "贴右"],
  ["custom", "自定义"],
];

const HUD_MODES = [
  ["bar", "灵动药丸"],
  ["orb", "双环悬浮球"],
  ["dock", "侧边竖条"],
];

function makeToggle(checked, onChange) {
  const btn = el("button", "toggle" + (checked ? " on" : ""));
  btn.type = "button";
  btn.setAttribute("role", "switch");
  btn.setAttribute("aria-checked", String(!!checked));
  btn.addEventListener("click", () => onChange(!checked));
  return btn;
}

function makeRow(title, desc, ...controls) {
  const row = el("div", "s-row-item");
  const label = el("div", "s-label");
  label.append(el("b", "", title));
  if (desc) label.append(el("span", "", desc));
  const ctrl = el("div", "s-ctrl");
  ctrl.append(...controls);
  row.append(label, ctrl);
  return row;
}

function makePreview(s) {
  const stage = el("div", "hud-preview");
  const pill = el("div", "hp-pill");
  const mode = s.hudMode === "orb"
    ? "orb"
    : s.hudMode === "dock" || (s.autoShape !== false && (s.position === "left" || s.position === "right"))
      ? "dock"
      : "bar";

  if (mode === "orb") {
    pill.style.width = "26px";
    pill.style.height = "26px";
    pill.style.borderRadius = "50%";
  } else if (mode === "dock") {
    pill.style.width = "16px";
    pill.style.height = "52px";
    pill.style.borderRadius = "8px";
  } else {
    pill.style.width = "116px";
    pill.style.height = "16px";
    pill.style.borderRadius = s.notch ? "0 0 8px 8px" : "999px";
  }

  const pos = s.position || "top-center";
  if (pos === "top-left") { pill.style.left = "10px"; pill.style.top = s.notch ? "0" : "8px"; }
  else if (pos === "top-right") { pill.style.right = "10px"; pill.style.top = s.notch ? "0" : "8px"; }
  else if (pos === "left") { pill.style.left = "8px"; pill.style.top = "50%"; pill.style.transform = "translateY(-50%)"; }
  else if (pos === "right") { pill.style.right = "8px"; pill.style.top = "50%"; pill.style.transform = "translateY(-50%)"; }
  else if (pos === "custom") { pill.style.left = "62%"; pill.style.top = "44%"; }
  else { pill.style.left = "50%"; pill.style.top = s.notch ? "0" : "8px"; pill.style.transform = "translateX(-50%)"; }

  pill.style.opacity = String(s.opacity ?? 0.94);
  stage.append(pill);
  return stage;
}

export function renderSettingsView(body, actEl, ctx) {
  const { store, actions } = ctx;
  const s = store.settings;
  actEl.replaceChildren(el("span", "muted", "修改后立即保存并同步到桌面 HUD"));

  if (!s) {
    body.replaceChildren(el("div", "empty-box", "正在加载设置…"));
    return;
  }

  const stack = el("div", "settings-stack");

  // ── 组 1：桌面 HUD 控制与形态 ────────────────────────────
  const g1 = el("section", "s-group");
  const g1Head = el("div", "s-group-head");
  const desk = store.desktop;
  const deskBadge = desk?.alive
    ? el("span", "mh-pill ok", `运行中 · PID ${desk.pid}`)
    : !s.enabled
      ? el("span", "mh-pill", "已关闭")
      : desk?.failMark
        ? el("span", "mh-pill bad", `上次失败 (${ago(desk.failMark.at) || "此前"})`)
        : el("span", "mh-pill warn", desk?.reason || "未运行");
  g1Head.append(el("h2", "", "桌面 HUD 浮窗"), deskBadge);
  g1.append(g1Head);

  // 启用开关 + 启停控制按钮
  const deskBtns = [];
  const enableToggle = makeToggle(s.enabled !== false, async (next) => {
    actions.updateSettings({ enabled: next }, true);
    await actions.controlDesktop(next ? "start" : "stop");
  });
  deskBtns.push(enableToggle);
  if (s.enabled !== false) {
    const btn = el("button", "mh-btn", desk?.alive ? "重启浮窗" : "立即拉起");
    btn.type = "button";
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      btn.textContent = "处理中…";
      await actions.controlDesktop(desk?.alive ? "restart" : "start");
    });
    deskBtns.push(btn);
  }
  g1.append(makeRow("启用桌面常驻 HUD", "关闭后会立即停止桌面浮窗进程，且下次启动不再拉起", ...deskBtns));

  // 实时位置与形态预览
  const prevRow = el("div", "s-row-item");
  prevRow.append(makePreview(s));
  g1.append(prevRow);

  // 形态选择
  const modeSeg = el("div", "seg");
  for (const [val, lbl] of HUD_MODES) {
    const b = el("button", (s.hudMode ?? "bar") === val ? "on" : "", lbl);
    b.type = "button";
    b.addEventListener("click", () => actions.updateSettings({ hudMode: val }, true));
    modeSeg.append(b);
  }
  g1.append(makeRow("HUD 形态", "灵动药丸适合顶栏，双环悬浮球极简常驻，侧边竖条适合贴左/右边缘", modeSeg));

  // 吸附位置
  const posSeg = el("div", "seg");
  for (const [val, lbl] of POSITIONS) {
    const b = el("button", s.position === val ? "on" : "", lbl);
    b.type = "button";
    b.addEventListener("click", () => actions.updateSettings({ position: val }, true));
    posSeg.append(b);
  }
  g1.append(makeRow("屏幕停靠位置", "直接拖动 HUD 窗口会自动记录为自定义坐标", posSeg));

  // 多显示器
  const screens = store.displays?.screens ?? [];
  if (screens.length > 1) {
    const scSeg = el("div", "seg");
    const opts = [{ id: "", label: "主屏" }, ...screens.map((sc) => ({ id: sc.id, label: `${sc.name || sc.id.slice(0, 8)} ${sc.width}×${sc.height}` }))];
    for (const o of opts) {
      const b = el("button", (s.screen ?? "") === o.id ? "on" : "", o.label);
      b.type = "button";
      b.addEventListener("click", () => actions.updateSettings({ screen: o.id }, true));
      scSeg.append(b);
    }
    g1.append(makeRow("目标显示器", "选择桌面 HUD 停靠的屏幕", scSeg));
  }

  // 透明度
  const range = document.createElement("input");
  range.type = "range";
  range.min = "40";
  range.max = "100";
  range.value = String(Math.round((s.opacity ?? 0.94) * 100));
  const rVal = el("span", "tabular", range.value + "%");
  range.addEventListener("input", () => { rVal.textContent = range.value + "%"; });
  range.addEventListener("change", () => actions.updateSettings({ opacity: Number(range.value) / 100 }, true));
  g1.append(makeRow("玻璃背景不透明度", "建议 88%–96%，既保留通透感又避免底层文字透出显脏", range, rVal));

  g1.append(makeRow("刘海贴顶模式", "紧贴屏幕物理顶端，上方直角下方圆角（仅药丸形态生效）", makeToggle(!!s.notch, (v) => actions.updateSettings({ notch: v }, true))));
  g1.append(makeRow("窗口总在最前", "开启后 HUD 悬浮在所有普通应用窗口之上", makeToggle(s.alwaysOnTop !== false, (v) => actions.updateSettings({ alwaysOnTop: v }, true))));
  stack.append(g1);

  // ── 组 2：外观、货币与隐私 ──────────────────────────────
  const g2 = el("section", "s-group");
  g2.append(Object.assign(el("div", "s-group-head"), { innerText: "" }));
  g2.firstChild.append(el("h2", "", "外观、货币与隐私"));

  const thSeg = el("div", "seg");
  for (const [val, lbl] of [["auto", "跟随 Magpie"], ["dark", "深色 Obsidian"], ["light", "浅色 Ceramic"]]) {
    const b = el("button", (s.theme ?? "auto") === val ? "on" : "", lbl);
    b.type = "button";
    b.addEventListener("click", () => actions.updateSettings({ theme: val }, true));
    thSeg.append(b);
  }
  g2.append(makeRow("界面主题", "桌面 HUD 与完整指挥台同步生效", thSeg));

  const polSeg = el("div", "seg");
  for (const [val, lbl] of [["remaining", "显示剩余 (推荐)"], ["used", "显示已用"]]) {
    const b = el("button", (s.quotaPolarity ?? "remaining") === val ? "on" : "", lbl);
    b.type = "button";
    b.addEventListener("click", () => actions.updateSettings({ quotaPolarity: val }, true));
    polSeg.append(b);
  }
  g2.append(makeRow("额度百分比口径", "全局统一进度条与文字的剩余/已用语义", polSeg));

  const curSeg = el("div", "seg");
  for (const [val, lbl] of [["USD", "USD ($)"], ["CNY", "CNY (¥)"]]) {
    const b = el("button", (s.currency ?? "USD") === val ? "on" : "", lbl);
    b.type = "button";
    b.addEventListener("click", () => actions.updateSettings({ currency: val }, true));
    curSeg.append(b);
  }
  const rateInput = el("input", "num-input");
  rateInput.type = "number";
  rateInput.step = "0.05";
  rateInput.min = "1";
  rateInput.max = "20";
  rateInput.value = String(s.cnyRate ?? 7.25);
  rateInput.title = "USD → CNY 汇率";
  rateInput.addEventListener("change", () => {
    const n = Number(rateInput.value);
    if (Number.isFinite(n) && n >= 1 && n <= 20) actions.updateSettings({ cnyRate: n }, true);
  });
  g2.append(makeRow("计费币种与汇率", "折算费用展示单位；切换 CNY 时按右侧汇率换算", curSeg, el("span", "muted", "汇率"), rateInput));

  g2.append(makeRow("隐私脱敏模式", "录屏或截屏分享时自动模糊金额、账号名与项目路径（悬停临时可见）", makeToggle(!!s.privacyMode, (v) => actions.updateSettings({ privacyMode: v }, true))));
  stack.append(g2);

  // ── 组 3：数据源与过滤 ──────────────────────────────────
  const g3 = el("section", "s-group");
  const g3Head = el("div", "s-group-head");
  g3Head.append(el("h2", "", "数据源与过滤"));
  g3.append(g3Head);

  const clientsAvail = [...new Set((store.state?.sessions ?? []).map((x) => x.client))];
  if (clientsAvail.length) {
    const wrap = el("div", "s-ctrl");
    const curAgents = Array.isArray(s.agents) ? s.agents : [];
    for (const cid of clientsAvail) {
      const active = curAgents.length === 0 || curAgents.includes(cid);
      const b = el("button", "chip-btn" + (active ? " on" : ""), clientMeta(cid).short);
      b.type = "button";
      b.addEventListener("click", () => {
        const set = new Set(curAgents.length ? curAgents : clientsAvail);
        if (set.has(cid)) set.delete(cid); else set.add(cid);
        const next = clientsAvail.filter((c) => set.has(c));
        actions.updateSettings({ agents: next.length === clientsAvail.length || next.length === 0 ? [] : next }, true);
      });
      wrap.append(b);
    }
    g3.append(makeRow("监控的客户端", "点选过滤会话列表与桌面 HUD 显示的 Agent", wrap));
  }

  const allAgents = store.agents?.agents ?? [];
  const installedAgents = allAgents.filter((a) => a.installed);
  if (installedAgents.length) {
    const wrap = el("div", "s-ctrl");
    wrap.style.flexWrap = "wrap";
    wrap.style.justifyContent = "flex-end";
    wrap.style.maxWidth = "440px";
    for (const a of installedAgents.slice(0, 24)) {
      const pill = el("span", "mh-pill" + (a.active ? " ok" : ""), a.name || clientMeta(a.id).short);
      pill.title = [
        a.id,
        a.scanner ? "支持会话扫描" : "目录/配置已检测",
        a.hostSynced ? "已与宿主 Magpie 同步" : "",
        a.dir || "",
      ].filter(Boolean).join(" · ");
      wrap.append(pill);
    }
    if (installedAgents.length > 24) {
      wrap.append(el("span", "mh-pill", `+${installedAgents.length - 24}`));
    }
    g3.append(makeRow(
      `本机已检测宿主 Agent（${installedAgents.length}/${allAgents.length}）`,
      "与宿主 magpie 全量对齐（含 WSL 变体）；绿色表示 7 天内活跃",
      wrap,
    ));
  }

  g3.append(makeRow("只看活跃会话", "仅显示正在工作、等你处理或近 2 小时内有活动的会话", makeToggle(!!s.onlyActive, (v) => actions.updateSettings({ onlyActive: v }, true))));
  g3.append(makeRow("额度区显示全部 Provider", "默认只显示当前活跃/有账簿记录的 Provider，开启后展示 Magpie 采集的全部渠道", makeToggle(!!s.showAllProviders, (v) => actions.updateSettings({ showAllProviders: v }, true))));
  stack.append(g3);

  // ── 组 4：DSH 审批与回话通道 ────────────────────────────
  const g4 = el("section", "s-group");
  const ch = store.channel;
  const cch = ch?.channel ?? {};
  const dsh = ch?.dsh ?? {};
  const chLabel = !ch
    ? "读取中…"
    : cch.online
      ? "通道在线"
      : dsh.fileThere
        ? (dsh.needsRestart || !dsh.loaded ? "已装，等待 DSH 重启" : "已装，DSH 未运行")
        : "未安装";
  const g4Head = el("div", "s-group-head");
  g4Head.append(el("h2", "", "回话与审批通道"), el("span", "mh-pill " + (cch.online ? "ok" : "warn"), chLabel));
  g4.append(g4Head);

  const installed = !!dsh.fileThere;
  const chBtn = el("button", installed ? "mh-btn danger" : "mh-btn primary", installed ? "卸载 DSH 通道" : "一键安装到 DSH");
  chBtn.type = "button";
  chBtn.addEventListener("click", async () => {
    chBtn.disabled = true;
    chBtn.textContent = "处理中…";
    const out = await api.channelInstall(installed ? "uninstall" : "install");
    if (!out.ok) {
      chBtn.disabled = false;
      chBtn.textContent = out.error || "操作失败";
      return;
    }
    await actions.refreshChannel();
    renderSettingsView(body, actEl, ctx);
  });
  g4.append(makeRow("DeepSeek Harness 插件", `通道目录：${cch.dir || "~/.magpie-agents/channel"}`, chBtn));
  stack.append(g4);

  body.replaceChildren(stack);
}
