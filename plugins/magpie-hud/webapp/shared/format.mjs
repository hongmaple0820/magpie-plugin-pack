// 纯函数格式化与额度极性计算：桌面 HUD 与完整指挥台共用，可独立单测。

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function percentOf(w) {
  const v = w?.percent ?? w?.usedPercent;
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/**
 * 统一额度口径：默认 remaining（剩余），也支持 used（已用）。
 * 彻底解决 128% 挤进圆环与极性混淆的问题。
 * @param {number|null} usedPct 已用百分比（0..100+）
 * @param {"remaining"|"used"} [polarity="remaining"]
 */
export function quotaMetric(usedPct, polarity = "remaining") {
  if (typeof usedPct !== "number" || !Number.isFinite(usedPct)) {
    return { value: null, barPct: 0, display: "—", short: "—", level: "off", isOver: false, label: "" };
  }
  const used = Math.max(0, usedPct);
  const isOver = used > 100;
  const remaining = Math.max(0, 100 - used);
  const level = used >= 90 ? "bad" : used >= 70 ? "warn" : "ok";

  if (polarity === "used") {
    return {
      value: used,
      barPct: clamp(used, 0, 100),
      display: isOver ? `超额 +${Math.round(used - 100)}%` : `已用 ${Math.round(used)}%`,
      short: isOver ? `+${Math.round(used - 100)}%` : `${Math.round(used)}%`,
      level,
      isOver,
      label: "已用",
    };
  }

  return {
    value: remaining,
    barPct: clamp(remaining, 0, 100),
    display: isOver ? `超额 +${Math.round(used - 100)}%` : `剩余 ${Math.round(remaining)}%`,
    short: isOver ? "0%" : `${Math.round(remaining)}%`,
    level,
    isOver,
    label: "剩余",
  };
}

export function shortNum(n) {
  if (typeof n !== "number" || !Number.isFinite(n)) return "—";
  if (n <= 0) return "0";
  if (n >= 1e9) return (n / 1e9).toFixed(2).replace(/\.?0+$/, "") + "B";
  if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 1 : 2).replace(/\.?0+$/, "") + "M";
  if (n >= 1e3) return (n / 1e3).toFixed(n >= 1e4 ? 1 : 1).replace(/\.0$/, "") + "K";
  return String(Math.round(n));
}

export function fmtMoney(usd, settings = {}) {
  if (typeof usd !== "number" || !Number.isFinite(usd)) return "—";
  const cur = settings?.currency === "CNY" ? "CNY" : "USD";
  const rate = Number.isFinite(settings?.cnyRate) ? settings.cnyRate : 7.25;
  const val = cur === "CNY" ? usd * rate : usd;
  const sym = cur === "CNY" ? "¥" : "$";
  if (val >= 1000) return sym + Math.round(val).toLocaleString();
  if (val >= 100) return sym + val.toFixed(1);
  return sym + val.toFixed(2);
}

export function fmtLatency(ms) {
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms <= 0) return "—";
  if (ms >= 1000) return (ms / 1000).toFixed(ms >= 10000 ? 0 : 1) + "s";
  return Math.round(ms) + "ms";
}

export function fmtPct(ratio) {
  if (typeof ratio !== "number" || !Number.isFinite(ratio)) return "—";
  return Math.round(ratio * 1000) / 10 + "%";
}

export function ago(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return "";
  const d = Math.max(0, Date.now() - ms);
  if (d < 45_000) return "刚刚";
  if (d < 3_600_000) return Math.round(d / 60_000) + " 分钟前";
  if (d < 86_400_000) return Math.round(d / 3_600_000) + " 小时前";
  return Math.round(d / 86_400_000) + " 天前";
}

export function until(iso) {
  if (!iso) return "";
  const t = typeof iso === "number" ? iso : Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const d = t - Date.now();
  if (d <= 0) return "即将重置";
  const h = d / 3_600_000;
  if (h < 1) return Math.max(1, Math.round(d / 60_000)) + " 分钟后重置";
  if (h < 48) return h.toFixed(h < 10 ? 1 : 0) + " 小时后重置";
  return Math.round(h / 24) + " 天后重置";
}

export function effectiveTheme(settings) {
  const want = settings?.theme ?? "auto";
  if (want === "dark" || want === "light") return want;
  const host = settings?.hostTheme?.theme ?? "system";
  if (host === "dark" || host === "light") return host;
  if (typeof window !== "undefined" && window.matchMedia) {
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  return "dark";
}

export function phaseText(session) {
  if (session?.pending) return "等你处理";
  if (session?.state === "running" || session?.phase === "working") return "工作中";
  if (session?.state === "unknown" || session?.phase === "unknown") return "状态未知";
  return session?.reachable ? "空闲" : "闲置";
}

/**
 * 归一化各 Provider 最吃紧的窗口（每家只取一个代表窗口用于总览/HUD）。
 */
export function summarizeProviders(quotas, opts = {}) {
  const usedSet = opts.usedProviders instanceof Set ? opts.usedProviders : null;
  const showAll = !!opts.showAll;
  const byProvider = new Map();

  const allAccounts = quotas?.providers ?? [];
  const filtered = showAll || !usedSet || usedSet.size === 0
    ? allAccounts
    : allAccounts.filter((a) => usedSet.has(a.provider));

  const add = (provider, name, plan, user, w) => {
    const p = percentOf(w);
    if (p == null) return;
    const prev = byProvider.get(provider);
    if (!prev || p > prev.usedPct) {
      byProvider.set(provider, {
        provider,
        name: name || provider,
        plan: plan || null,
        user: user || null,
        window: w.name || w.shortLabel || "额度",
        usedPct: p,
        resetsAt: w.resetsAt || w.resetAt || null,
        runsOut: w.runsOut || null,
        windows: (prev?.windows ?? []).concat({ name: w.name || w.shortLabel || "额度", usedPct: p, resetsAt: w.resetsAt || w.resetAt || null }),
      });
    } else {
      prev.windows.push({ name: w.name || w.shortLabel || "额度", usedPct: p, resetsAt: w.resetsAt || w.resetAt || null });
    }
  };

  for (const a of filtered) {
    if (a.drift) continue;
    for (const w of a.windows ?? []) add(a.provider, a.name, a.plan, a.user, w);
  }
  // 兜底：若 magpie 聚合额度为空，用自家 CLI 读取的 claude/codex 额度
  if (!byProvider.size) {
    for (const c of quotas?.clients ?? []) {
      if (c?.status !== "ok") continue;
      for (const q of c.quotas ?? []) add(c.client, c.client, c.account?.plan, c.account?.label, q);
    }
  }
  return [...byProvider.values()].sort((a, b) => b.usedPct - a.usedPct);
}
