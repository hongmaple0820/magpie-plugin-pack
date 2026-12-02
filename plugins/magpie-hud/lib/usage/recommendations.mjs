// 智能额度防爆建议：纯函数，基于 Magpie 全量额度快照计算高危窗口与空闲备用渠道。
// 原则：只使用有实测百分比的数据，不猜测未登录或无读数的渠道。

/**
 * 分析各 Provider 额度健康状态，找出吃紧窗口与宽裕备用渠道。
 * @param {object|null} quotas /api/quotas 响应对象
 * @param {{dangerUsedPct?: number, comfortableUsedPct?: number}} [opts]
 * @returns {{atRisk: Array<object>, alternatives: Array<object>, summary: {tight: number, warn: number, ok: number}}}
 */
export function recommendQuotas(quotas, opts = {}) {
  const dangerUsed = opts.dangerUsedPct ?? 85;
  const comfortableUsed = opts.comfortableUsedPct ?? 55;
  const byProvider = new Map();

  const register = (provider, name, user, windowName, usedPct, resetsAt, runsOut) => {
    if (typeof usedPct !== "number" || !Number.isFinite(usedPct)) return;
    const used = Math.max(0, usedPct);
    const remaining = Math.max(0, 100 - used);
    const cur = byProvider.get(provider) ?? {
      provider,
      name: name || provider,
      worstUsed: -1,
      worstWindow: null,
      windows: [],
    };
    const item = { provider, name: name || provider, user: user || null, window: windowName || "额度", usedPct: used, remainingPct: remaining, resetsAt: resetsAt || null, runsOut: runsOut || null };
    cur.windows.push(item);
    if (used > cur.worstUsed) {
      cur.worstUsed = used;
      cur.worstWindow = item;
    }
    byProvider.set(provider, cur);
  };

  for (const acc of quotas?.providers ?? []) {
    if (acc.drift) continue;
    for (const w of acc.windows ?? []) {
      register(acc.provider, acc.name, acc.user, w.name, w.percent, w.resetsAt, w.runsOut);
    }
  }
  if (!byProvider.size) {
    for (const c of quotas?.clients ?? []) {
      if (c?.status !== "ok") continue;
      for (const q of c.quotas ?? []) {
        register(c.client, c.client, c.account?.label, q.name || q.id, q.usedPercent, q.resetAt, null);
      }
    }
  }

  const atRisk = [];
  const alternatives = [];
  let tight = 0;
  let warn = 0;
  let ok = 0;

  for (const p of byProvider.values()) {
    for (const w of p.windows) {
      if (w.usedPct >= 90) tight++;
      else if (w.usedPct >= 70) warn++;
      else ok++;
      if (w.usedPct >= dangerUsed || Boolean(w.runsOut)) {
        atRisk.push(w);
      }
    }
    if (p.worstWindow && p.worstUsed <= comfortableUsed) {
      alternatives.push({
        provider: p.provider,
        name: p.name,
        remainingPct: Math.round(p.worstWindow.remainingPct),
        usedPct: Math.round(p.worstUsed),
        window: p.worstWindow.window,
        resetsAt: p.worstWindow.resetsAt,
      });
    }
  }

  atRisk.sort((a, b) => b.usedPct - a.usedPct);
  alternatives.sort((a, b) => b.remainingPct - a.remainingPct);

  const rateLimited = [];
  for (const n of quotas?.limitNotices ?? []) {
    const recent = n.ageMs == null || n.ageMs < 12 * 3_600_000;
    if (!recent) continue;
    if (n.status === 429 || n.why === "quota") {
      rateLimited.push({
        provider: n.provider,
        key: n.key,
        status: n.status,
        why: n.why,
        error: n.error,
        at: n.at,
      });
      if (!atRisk.some((w) => w.provider === n.provider && w.usedPct >= 99)) {
        atRisk.unshift({
          provider: n.provider,
          name: n.provider,
          user: n.account,
          window: "429 限流/爆额",
          usedPct: 100,
          remainingPct: 0,
          resetsAt: null,
          runsOut: "已触发限流",
          rateLimited: true,
        });
      }
    }
  }

  return {
    atRisk: atRisk.slice(0, 6),
    alternatives: alternatives.slice(0, 4),
    rateLimited: rateLimited.slice(0, 6),
    summary: { tight, warn, ok, limited: rateLimited.length },
  };
}
