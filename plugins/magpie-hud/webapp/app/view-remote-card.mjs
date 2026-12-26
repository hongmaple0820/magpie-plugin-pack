// 手机与小程序远控（鹊枢 X / magpie-hubd）本机配对与自愈穿透中心
import { el } from "../shared/components.mjs";
import { api } from "../shared/api.mjs";
import { uiIcon } from "../shared/icons.mjs";
import { collabApi } from "./collab-api.mjs";

function parseSafeSvg(svgMarkup) {
  if (typeof DOMParser === "undefined" || !svgMarkup) return null;
  const doc = new DOMParser().parseFromString(String(svgMarkup), "image/svg+xml");
  const svg = doc?.documentElement;
  if (!svg || svg.nodeName.toLowerCase() !== "svg") return null;
  return document.importNode(svg, true);
}

const TRACK_LABELS = {
  lan: "局域网直连",
  tailscale: "Tailscale 组网",
  tunnel: "公网加密隧道",
  relay: "E2EE 中继",
  loopback: "本机回环",
  unknown: "其他通道",
};

function makeDiagCard(title, stateText, stateCls, detailText) {
  const card = el("div", `rh-diag-card st-${stateCls || "idle"}`);
  const top = el("div", "rh-diag-top");
  top.append(
    el("span", "rh-diag-title", title),
    el("span", `mh-pill ${stateCls || ""}`.trim(), stateText),
  );
  card.append(top, el("div", "rh-diag-detail tabular", detailText));
  return card;
}

export function renderRemoteHubSection({ actions, standalone = false }) {
  const sec = el("section", standalone ? "rh-page" : "s-group");
  sec.id = "sec-remote";

  if (!standalone) {
    const hdr = el("div", "s-group-hdr");
    hdr.append(
      el("h3", "", "移动互联与自愈穿透（鹊枢 X）"),
      el("p", "", "一键拉起局域网 + Tailscale + Cloudflare 自愈穿透网关，手机扫码秒连"),
    );
    sec.append(hdr);
  }

  const card = el("div", "lc-update-card rh-shell-card");
  const diagGrid = el("div", "rh-diag-grid");
  const statusLine = el("div", "muted tabular rh-status-line", "正在探测本机网关与穿透通道…");
  const pairGrid = el("div", "rh-pair-grid");
  const qrPane = el("div", "rh-qr-pane");
  const sidePane = el("div", "rh-side-pane");
  const candList = el("div", "rh-cand-list");
  const devList = el("div", "lc-src-list");

  let busy = false;
  let countdownTimer = null;
  let pairWatchTimer = null;
  let knownDeviceIds = new Set();

  const stopCountdown = () => {
    if (countdownTimer) {
      clearInterval(countdownTimer);
      countdownTimer = null;
    }
    if (pairWatchTimer) {
      clearInterval(pairWatchTimer);
      pairWatchTimer = null;
    }
  };

  const openQrLightbox = (svgMarkup, otp, uri) => {
    const backdrop = el("div", "qr-lightbox");
    backdrop.setAttribute("role", "dialog");
    backdrop.setAttribute("aria-modal", "true");
    const modal = el("div", "qr-lightbox-card");
    const head = el("div", "qr-lightbox-head");
    head.append(el("strong", "", "手机端扫码配对"), el("span", "mh-pill live tabular", `OTP ${otp || ""}`));
    const bigSvg = parseSafeSvg(svgMarkup);
    if (bigSvg) {
      bigSvg.setAttribute("width", "300");
      bigSvg.setAttribute("height", "300");
    }
    const acts = el("div", "qr-lightbox-acts");
    const copyBtn = el("button", "mh-btn primary", "复制配对链接");
    copyBtn.type = "button";
    copyBtn.addEventListener("click", () => {
      navigator.clipboard?.writeText(uri || "").catch(() => {});
      copyBtn.textContent = "已复制";
      setTimeout(() => { copyBtn.textContent = "复制配对链接"; }, 1600);
    });
    const closeBtn = el("button", "mh-btn ghost", "关闭 (Esc)");
    closeBtn.type = "button";
    const close = () => {
      document.removeEventListener("keydown", onKey);
      backdrop.remove();
    };
    const onKey = (ev) => {
      if (ev.key === "Escape") close();
    };
    closeBtn.addEventListener("click", close);
    backdrop.addEventListener("click", (ev) => {
      if (ev.target === backdrop) close();
    });
    document.addEventListener("keydown", onKey);
    acts.append(copyBtn, closeBtn);
    modal.append(head, ...(bigSvg ? [bigSvg] : []), acts);
    backdrop.append(modal);
    document.body.append(backdrop);
  };

  const renderDiagnostics = (res) => {
    if (!res?.running) {
      diagGrid.replaceChildren(
        makeDiagCard("本机网关", "未运行", "warn", "点击「生成配对码」或「一键自愈穿透」自动启动"),
        makeDiagCard("局域网 / Tailscale", "待机", "", "自动识别物理网卡，屏蔽 WSL/虚拟假 IP"),
        makeDiagCard("公网自愈穿透", "待机", "", "支持 Cloudflare 自动协议切换与 Fake-IP 绕过"),
      );
      candList.replaceChildren();
      return;
    }

    const ts = res.transportStatus ?? {};
    const tracks = ts.tracks ?? {};
    const ah = ts.autoHeal ?? {};
    const cands = Array.isArray(ts.candidates) ? ts.candidates : [];
    const probeLan = res.probe?.tracks?.lan;
    const probeTs = res.probe?.tracks?.tailscale;
    const probeCf = res.probe?.tracks?.cloudflared;

    const lanIps = probeLan?.ips?.length ? probeLan.ips.join(" / ") : (tracks.lan ? "物理网卡就绪" : "未检测到局域网");
    const tsSummary = tracks.tailscaleServe
      ? `Serve HTTPS 已开启`
      : (tracks.tailscaleDirect ? `直连 ${probeTs?.ipv4 || "100.x"}` : (probeTs?.installed ? "未登录/离线" : "未安装"));
    const cfSummary = tracks.cloudflared
      ? `隧道在线 · 协议 ${(ah.protocol || "auto").toUpperCase()}${ah.healCount ? ` · 自愈 ${ah.healCount} 次` : ""}`
      : (ah.lastError || (probeCf?.installed ? "未拉起公网隧道，可点击「一键自愈穿透」" : "未安装 cloudflared"));

    diagGrid.replaceChildren(
      makeDiagCard(
        "本机网关",
        "在线",
        "ok",
        `${res.hostName || res.hostId} · 端口 ${res.directPort} · 指纹 ${res.fingerprint}`,
      ),
      makeDiagCard(
        "局域网 / Tailscale",
        tracks.lan || tracks.tailscaleDirect || tracks.tailscaleServe ? "已就绪" : "受限",
        tracks.lan || tracks.tailscaleDirect || tracks.tailscaleServe ? "ok" : "warn",
        `${lanIps} · ${tsSummary}`,
      ),
      makeDiagCard(
        "公网穿透与自愈",
        tracks.cloudflared ? "公网可达" : (tracks.relay ? "中继兜底" : "仅局域网"),
        tracks.cloudflared ? "ok" : (tracks.relay ? "live" : "warn"),
        `${cfSummary}${ah.fakeIpDetected ? " · 已启用 DoH 绕过 Fake-IP" : ""}`,
      ),
    );

    const visibleCands = cands.filter((c) => c.track !== "loopback");
    if (visibleCands.length > 0) {
      const hdr = el("div", "rh-sub-title", `可用加密通道（手机端自动并发竞速 · ${visibleCands.length} 条）`);
      const rows = visibleCands.map((c) => {
        const row = el("div", "rh-cand-row");
        const pillCls = c.track === "tunnel" || c.track === "lan" ? "ok" : (c.track === "tailscale" ? "live" : "");
        row.append(
          el("span", `mh-pill ${pillCls}`.trim(), TRACK_LABELS[c.track] || c.track),
          el("code", "rh-cand-url privacy-blur", c.url),
        );
        return row;
      });
      candList.replaceChildren(hdr, ...rows);
    } else {
      candList.replaceChildren(
        el("div", "empty-box", "当前仅检测到本机回环地址，请点击「一键自愈穿透」拉起公网加密隧道。"),
      );
    }
  };

  const refreshStatus = async ({ announceNew = false } = {}) => {
    const res = await api.remoteHub();
    renderDiagnostics(res);
    if (!res?.running) {
      statusLine.textContent = "网关未运行 · 点击「生成配对码」将自动启动并拉起穿透通道";
      devList.replaceChildren();
      return;
    }
    const cands = res.transportStatus?.candidates ?? [];
    statusLine.textContent = `在线 · ${res.hostName || res.hostId} · 端口 ${res.directPort} · 指纹 ${res.fingerprint} · ${cands.length} 条通道`;

    const devs = Array.isArray(res.devices) ? res.devices : [];
    const activeIds = new Set(devs.filter((d) => !d.revokedAt).map((d) => d.deviceId));
    if (announceNew) {
      for (const d of devs) {
        if (!d.revokedAt && !knownDeviceIds.has(d.deviceId)) {
          actions?.toast?.({
            title: "新设备已加密接入",
            detail: `${d.name || d.deviceId} (${d.platform})`,
            kind: "ok",
          });
          stopCountdown();
          break;
        }
      }
    }
    knownDeviceIds = activeIds;

    const devHdr = el("div", "rh-sub-title", `已配对设备（${devs.filter((d) => !d.revokedAt).length} 台在线授权）`);
    if (!devs.length) {
      devList.replaceChildren(devHdr, el("div", "muted rh-empty-note", "暂无已配对移动设备。点击上方「生成配对码」即可扫码接入。"));
      return;
    }
    const rows = devs.map((d) => {
      const row = el("div", "lc-src-row");
      const label = el("span", "tabular", `${d.name || d.deviceId} (${d.platform}) · ${d.fingerprint}${d.revokedAt ? " [已吊销]" : ""}`);
      if (!d.revokedAt) {
        const revBtn = el("button", "mh-btn danger xs", "吊销");
        revBtn.type = "button";
        revBtn.addEventListener("click", async () => {
          if (busy) return;
          if (typeof window !== "undefined" && typeof window.confirm === "function") {
            if (!window.confirm(`确认吊销设备「${d.name || d.deviceId}」的访问权限？`)) return;
          }
          busy = true;
          revBtn.disabled = true;
          const out = await api.remoteHubRevoke(d.deviceId);
          busy = false;
          actions?.toast?.({ title: out?.ok ? "已吊销设备" : "吊销失败", kind: out?.ok ? "ok" : "bad" });
          await refreshStatus();
        });
        row.append(label, revBtn);
      } else {
        row.append(label);
      }
      return row;
    });
    devList.replaceChildren(devHdr, ...rows);
  };

  const genBtn = el("button", "mh-btn primary", "");
  genBtn.type = "button";
  genBtn.append(uiIcon("qr", 14), el("span", "", "生成配对码"));
  genBtn.addEventListener("click", async () => {
    if (busy) return;
    busy = true;
    genBtn.disabled = true;
    genBtn.lastChild.textContent = "签发中…";
    const out = await api.remoteHubPair();
    busy = false;
    genBtn.disabled = false;
    genBtn.lastChild.textContent = "刷新配对码";
    if (!out?.ok) {
      actions?.toast?.({ title: "签发失败", detail: out?.error || "", kind: "bad" });
      return;
    }
    if (out.autoStarted) {
      void refreshStatus();
    }
    stopCountdown();
    const svgNode = parseSafeSvg(out.qrSvg);
    const qrWrap = el("div", "qr-thumb");
    qrWrap.title = "点击放大二维码";
    if (svgNode) {
      qrWrap.append(svgNode);
      qrWrap.addEventListener("click", () => openQrLightbox(out.qrSvg, out.offer?.otp, out.uri));
    }
    const meta = el("div", "rh-qr-meta");
    const otpLine = el("b", "tabular rh-otp-code", `OTP ${out.offer?.otp || ""}`);
    const ttlSpan = el("span", "muted tabular", "");
    const expiresAt = Number(out.offer?.expiresAt) || (Date.now() + 180_000);
    const updateTtl = () => {
      if (!sec.isConnected) {
        stopCountdown();
        return;
      }
      const leftSec = Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));
      ttlSpan.textContent = leftSec > 0
        ? `指纹 ${out.offer?.fingerprint || ""} · 剩余 ${leftSec}s`
        : "配对码已过期，请重新生成";
      if (leftSec <= 0) stopCountdown();
    };
    updateTtl();
    countdownTimer = setInterval(updateTtl, 1000);
    pairWatchTimer = setInterval(() => {
      if (!sec.isConnected) {
        stopCountdown();
        return;
      }
      void refreshStatus({ announceNew: true });
    }, 3000);

    const copyBtn = el("button", "mh-btn ghost xs", "复制配对链接");
    copyBtn.type = "button";
    copyBtn.addEventListener("click", () => {
      navigator.clipboard?.writeText(out.uri || "").catch(() => {});
      copyBtn.textContent = "已复制";
      setTimeout(() => { copyBtn.textContent = "复制配对链接"; }, 1600);
      actions?.toast?.({ title: "已复制配对链接", kind: "ok" });
    });
    const zoomBtn = el("button", "mh-btn ghost xs", "放大二维码");
    zoomBtn.type = "button";
    zoomBtn.addEventListener("click", () => openQrLightbox(out.qrSvg, out.offer?.otp, out.uri));
    const btnRow = el("div", "s-ctrl");
    btnRow.append(copyBtn, zoomBtn);
    meta.append(otpLine, ttlSpan, btnRow);
    qrPane.replaceChildren(...(svgNode ? [qrWrap, meta] : [meta]));
  });

  const healBtn = el("button", "mh-btn", "");
  healBtn.type = "button";
  healBtn.append(uiIcon("wrench", 14), el("span", "", "一键自愈穿透"));
  healBtn.addEventListener("click", async () => {
    if (busy) return;
    busy = true;
    healBtn.disabled = true;
    healBtn.lastChild.textContent = "自愈中…";
    const out = await collabApi.remoteHubHeal();
    busy = false;
    healBtn.disabled = false;
    healBtn.lastChild.textContent = "一键自愈穿透";
    const cfAct = (out?.actions || []).find((a) => a.track === "cloudflared-quick");
    actions?.toast?.({
      title: out?.ok ? "穿透通道自愈完成" : "自愈失败",
      detail: cfAct?.url ? `公网隧道已就绪 (${String(cfAct.protocol || "").toUpperCase()})` : (cfAct?.error || out?.error || ""),
      kind: out?.ok ? "ok" : "bad",
    });
    await refreshStatus();
  });

  const probeBtn = el("button", "mh-btn ghost", "");
  probeBtn.type = "button";
  probeBtn.append(uiIcon("radar", 14), el("span", "", "检测公网连通"));
  probeBtn.addEventListener("click", async () => {
    if (busy) return;
    busy = true;
    probeBtn.disabled = true;
    probeBtn.lastChild.textContent = "探活中…";
    const out = await collabApi.remoteHubProbe();
    busy = false;
    probeBtn.disabled = false;
    probeBtn.lastChild.textContent = "检测公网连通";
    const probes = out?.probes ?? [];
    const okCount = probes.filter((p) => p.ok).length;
    actions?.toast?.({
      title: probes.length ? `公网探活 ${okCount}/${probes.length} 畅通` : "当前无公网隧道可探测",
      detail: probes.map((p) => `${p.track}: ${p.ok ? `${p.latencyMs}ms (${p.via})` : (p.error || "失败")}`).join(" · ") || "可点击「一键自愈穿透」自动拉起",
      kind: okCount > 0 ? "ok" : "warn",
    });
    await refreshStatus();
  });

  const startBtn = el("button", "mh-btn ghost", "启动网关");
  startBtn.type = "button";
  startBtn.addEventListener("click", async () => {
    if (busy) return;
    busy = true;
    startBtn.disabled = true;
    const out = await collabApi.remoteHubStart();
    busy = false;
    startBtn.disabled = false;
    actions?.toast?.({
      title: out?.ok ? (out.alreadyRunning ? "网关已在运行" : "已启动网关") : "启动失败",
      detail: out?.error || (out?.pid ? `PID ${out.pid}` : ""),
      kind: out?.ok ? "ok" : "bad",
    });
    setTimeout(() => { void refreshStatus(); }, 800);
  });

  const stopBtn = el("button", "mh-btn danger", "停止网关");
  stopBtn.type = "button";
  stopBtn.addEventListener("click", async () => {
    if (busy) return;
    busy = true;
    stopBtn.disabled = true;
    const out = await collabApi.remoteHubStop();
    busy = false;
    stopBtn.disabled = false;
    stopCountdown();
    qrPane.replaceChildren(el("div", "empty-box", "网关已停止。点击「生成配对码」可随时一键重新启动。"));
    actions?.toast?.({
      title: out?.stopped ? "已停止网关" : "网关未运行",
      detail: out?.error || "",
      kind: out?.ok ? "info" : "bad",
    });
    setTimeout(() => { void refreshStatus(); }, 400);
  });

  const refreshBtn = el("button", "mh-btn ghost", "");
  refreshBtn.type = "button";
  refreshBtn.append(uiIcon("refresh", 14), el("span", "", "刷新"));
  refreshBtn.addEventListener("click", () => { void refreshStatus(); });

  qrPane.append(
    el("div", "empty-box rh-qr-placeholder", "点击上方「生成配对码」签发 6 位一次性 OTP 与扫码二维码；手机端（Android / H5 / 小程序）扫码后自动并发竞速连接最快通道。"),
  );

  const actBar = el("div", "rh-act-bar");
  actBar.append(genBtn, healBtn, probeBtn, startBtn, stopBtn, refreshBtn);
  sidePane.append(candList, devList);
  pairGrid.append(qrPane, sidePane);
  card.append(actBar, diagGrid, statusLine, pairGrid);
  sec.append(card);

  void refreshStatus();
  return sec;
}

export function renderRemoteView(body, actEl, ctx) {
  const { actions } = ctx;
  const openSettingsBtn = el("button", "mh-btn ghost xs", "前往系统设置");
  openSettingsBtn.type = "button";
  openSettingsBtn.addEventListener("click", () => actions.navigate("settings"));
  actEl.replaceChildren(
    el("span", "muted", "端到端 X25519 + ChaCha20 加密 · 自动穿透与自愈看门狗"),
    openSettingsBtn,
  );
  body.replaceChildren(renderRemoteHubSection({ actions, standalone: true }));
}
