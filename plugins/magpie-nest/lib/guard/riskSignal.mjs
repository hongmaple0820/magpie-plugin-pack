// Pure risk-signal classification and retry-after parsing for web-session channels.
// Zero dependencies; designed to work inside magpie's loader.fetch contract.

/** Explicit anti-bot, captcha, or account-ban wording. */
export const HARD_RISK_PATTERN =
  /captcha|验证码|滑块|风控|风险控制|安全验证|banned|封禁|账号异常|risk.?control|please.?(log\s?in|sign\s?in).?again|710022004|cf-chl|<title>\s*just a moment\b/i;

/** Rate-limit wording (often wrapped inside 429 or 4xx/200 JSON). */
export const RATE_LIMIT_PATTERN =
  /频率限制|频率超出|使用量已超出|too many requests|rate.?limit|frequency limit|usage exceeds|请求过于频繁|"code"\s*:\s*4011\b/i;

/** Quota / balance exhaustion wording (402 or business JSON code 402 / 4008 / 1005). */
export const QUOTA_EXHAUSTED_PATTERN =
  /积分不足|余额不足|额度不足|墨点不足|耗尽|exceeded the quota|quota.?exceeded|insufficient[_\s]+(?:points|balance|credits|quota)|"code"\s*:\s*(?:"?402"?|4008)\b/i;

/** Explicit revoked/expired session markers inside HTTP 200/4xx JSON envelopes. */
export const AUTH_DEAD_PATTERN =
  /"code"\s*:\s*(?:"?100002"?|40100|40101)\b|token rejected|session expired|invalid.?token|登录已过期/i;

/** Explicit reset timestamp in Chinese or English messages, e.g. "将在 2026-11-24 18:00:00 UTC+8 重置". */
const RESET_TIME_PATTERN = /(?:将在|reset at)\s+([\d-]+\s+[\d:]+)\s+(UTC[+-]\d+(?::\d+)?)/i;

/** Upper bound honoured from a server Retry-After header (10 minutes). */
export const RETRY_AFTER_MAX_MS = 10 * 60 * 1000;

/** Upper bound honoured from a parsed reset timestamp in body text (24 hours). */
export const RESET_TIME_MAX_MS = 24 * 60 * 60 * 1000;

export function hasHardRiskWording(text) {
  if (!text || typeof text !== "string") return false;
  return HARD_RISK_PATTERN.test(text);
}

export function hasRateLimitWording(text) {
  if (!text || typeof text !== "string") return false;
  return RATE_LIMIT_PATTERN.test(text);
}

export function hasQuotaExhaustedWording(text) {
  if (!text || typeof text !== "string") return false;
  return QUOTA_EXHAUSTED_PATTERN.test(text);
}

export function hasAuthDeadWording(text) {
  if (!text || typeof text !== "string") return false;
  return AUTH_DEAD_PATTERN.test(text);
}

/**
 * Parse RFC 9110 Retry-After (delay-seconds or HTTP-date) into milliseconds.
 * Returns undefined if missing or unparseable.
 */
export function parseRetryAfterMs(value, nowMs = Date.now()) {
  if (value === undefined || value === null) return undefined;
  const raw = Array.isArray(value) ? value[0] : value;
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;

  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const seconds = Number(trimmed);
    if (!Number.isFinite(seconds) || seconds < 0) return undefined;
    return Math.min(Math.round(seconds * 1000), RETRY_AFTER_MAX_MS);
  }

  const targetMs = Date.parse(trimmed);
  if (Number.isNaN(targetMs)) return undefined;
  return Math.min(Math.max(0, targetMs - nowMs), RETRY_AFTER_MAX_MS);
}

/**
 * Extract a future reset timestamp from error body text, if present.
 * Returns remaining milliseconds or undefined.
 */
export function parseResetTimeMs(bodyText, nowMs = Date.now()) {
  if (!bodyText || typeof bodyText !== "string") return undefined;
  const m = RESET_TIME_PATTERN.exec(bodyText);
  if (!m) return undefined;
  const targetMs = Date.parse(`${m[1]} ${m[2]}`);
  if (Number.isNaN(targetMs)) return undefined;
  const diff = targetMs - nowMs;
  if (diff <= 0) return undefined;
  return Math.min(diff, RESET_TIME_MAX_MS);
}

/**
 * Classify an upstream HTTP status + error body into a guard action:
 *  - "ok"           : 2xx without hard-risk wording
 *  - "auth_expired" : 401 (host should mark sign-in expired and fail over)
 *  - "hard_risk"    : captcha / slider / ban / Cloudflare challenge (cool account down immediately)
 *  - "rate_limit"   : 429 or explicit rate-limit wording (pass Retry-After to host; escalate after strikes)
 *  - "error"        : ordinary 4xx/5xx error
 */
export function classifyResponse({ status, bodyText = "", retryAfterHeader, nowMs = Date.now() }) {
  const code = Number(status) || 0;
  const text = typeof bodyText === "string" ? bodyText : "";

  if (code === 401 || hasAuthDeadWording(text)) {
    return { kind: "auth_expired", reason: text.slice(0, 200) || "HTTP 401" };
  }

  if (hasHardRiskWording(text)) {
    return { kind: "hard_risk", reason: text.slice(0, 200) };
  }

  if (code === 403 && (/cloudflare|access denied|attention required/i.test(text) || text.trim().startsWith("<!DOCTYPE html"))) {
    return { kind: "hard_risk", reason: "HTTP 403 anti-bot challenge" };
  }

  if (code === 402 || hasQuotaExhaustedWording(text)) {
    const retryAfterMs = parseRetryAfterMs(retryAfterHeader, nowMs) ?? parseResetTimeMs(text, nowMs);
    return {
      kind: "quota_exhausted",
      ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
      reason: text.slice(0, 200) || `HTTP ${code}`,
    };
  }

  if (code === 429 || (code >= 400 && hasRateLimitWording(text))) {
    const retryAfterMs = parseRetryAfterMs(retryAfterHeader, nowMs) ?? parseResetTimeMs(text, nowMs);
    return {
      kind: "rate_limit",
      ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
      reason: text.slice(0, 200) || `HTTP ${code}`,
    };
  }

  if (code >= 200 && code < 300) {
    return { kind: "ok" };
  }

  return { kind: "error", reason: text.slice(0, 200) || `HTTP ${code}` };
}
