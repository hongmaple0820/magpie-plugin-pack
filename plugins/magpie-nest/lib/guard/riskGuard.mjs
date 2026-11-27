// Lightweight in-process Risk Guard for magpie-nest web-session providers.
//
// Why this exists inside a magpie plugin:
//   magpie's host handles multi-account failover and general retry, but it does
//   not know that web-session channels get flagged/banned when:
//     1. a single account fires concurrent requests (humans never do),
//     2. requests start at machine-like zero intervals, or
//     3. an account keeps hammering after a captcha/slider/risk-control signal.
//
// This module enforces per-account serialization, human-like randomized jitter,
// and exponential account cooldown on hard-risk signals, while returning standard
// HTTP 429 + Retry-After responses so magpie's host cleanly fails over to another
// account or provider without burning the flagged account.

import { createHash } from "node:crypto";
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { classifyResponse } from "./riskSignal.mjs";

export const DEFAULT_GUARD_OPTIONS = {
  minIntervalMs: 1200,
  jitterMs: 1500,
  baseCooldownMs: 10 * 60 * 1000,
  maxCooldownMs: 2 * 60 * 60 * 1000,
  rateLimitStrikeThreshold: 3,
  streamHoldTimeoutMs: 5 * 60 * 1000,
};

/** Hash a provider id + credential into a safe opaque account key (no secret stored). */
export function accountKeyOf(providerId, secret) {
  const raw = String(secret ?? "").trim();
  if (!raw) return `${providerId}:anonymous`;
  return `${providerId}:${createHash("sha256").update(`${providerId}\0${raw}`).digest("hex").slice(0, 16)}`;
}

/**
 * Derive a deterministic UUID-v4-shaped device identifier from provider + secret.
 * Prevents generating a brand-new device_id on every request (a common ban trigger).
 */
export function stableDeviceId(providerId, secret) {
  const hex = createHash("sha256")
    .update(`device:${providerId}\0${String(secret ?? "")}`)
    .digest("hex");
  const variant = ((parseInt(hex.slice(16, 18), 16) & 0x3f) | 0x80).toString(16).padStart(2, "0");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(18, 20)}-${hex.slice(20, 32)}`;
}

function sleepAbortable(ms, signal) {
  if (ms <= 0) return Promise.resolve();
  if (signal?.aborted) {
    return Promise.reject(Object.assign(new Error("request aborted while waiting in risk guard"), { status: 499 }));
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener?.("abort", onAbort);
      resolve();
    }, ms);
    timer.unref?.();
    function onAbort() {
      clearTimeout(timer);
      reject(Object.assign(new Error("request aborted while waiting in risk guard"), { status: 499 }));
    }
    signal?.addEventListener?.("abort", onAbort, { once: true });
  });
}

function wrapStreamWithRelease(response, release, holdTimeoutMs) {
  if (!response?.body) {
    release();
    return response;
  }
  let released = false;
  const done = () => {
    if (released) return;
    released = true;
    clearTimeout(guardTimer);
    release();
  };
  const guardTimer = setTimeout(done, holdTimeoutMs);
  guardTimer.unref?.();

  const reader = response.body.getReader();
  const body = new ReadableStream({
    async pull(controller) {
      try {
        const { done: eof, value } = await reader.read();
        if (eof) {
          done();
          controller.close();
          return;
        }
        controller.enqueue(value);
      } catch (error) {
        done();
        controller.error(error);
      }
    },
    async cancel(reason) {
      try {
        await reader.cancel(reason);
      } finally {
        done();
      }
    },
  });

  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}

function cooldownResponse(label, remainingMs, reason) {
  const retryAfterSec = Math.max(1, Math.ceil(remainingMs / 1000));
  const mins = Math.max(1, Math.ceil(remainingMs / 60000));
  const detail = reason ? `（${reason}）` : "";
  return new Response(
    JSON.stringify({
      error: {
        message: `${label}: 该账号处于风控冷却中，约 ${mins} 分钟后恢复${detail}；已本地拦截请求以保护账号`,
        type: "risk_cooldown",
      },
    }),
    {
      status: 429,
      headers: {
        "content-type": "application/json",
        "retry-after": String(retryAfterSec),
      },
    },
  );
}

export function createRiskGuard(overrides = {}) {
  const cfg = { ...DEFAULT_GUARD_OPTIONS, ...overrides };
  const now = cfg.now ?? (() => Date.now());
  const random = cfg.random ?? (() => Math.random());

  // Per-account serialization tail promise & last start time.
  const queues = new Map();
  const lastStarts = new Map();
  // Per-account cooldown state: { strikes, until, reason, label }
  const cooldowns = new Map();
  // Consecutive 429 counter per account.
  const rateLimitStrikes = new Map();

  function healthFilePath() {
    if (cfg.persistHealth === false) return null;
    if (process.env.MAGPIE_NEST_HEALTH_FILE === "none") return null;
    if (process.env.MAGPIE_NEST_HEALTH_FILE) return process.env.MAGPIE_NEST_HEALTH_FILE;
    if (!cfg.persistHealth) return null;
    const home = process.env.MAGPIE_AGENTS_HOME || homedir();
    return join(home, ".magpie-agents", "nest-health.json");
  }

  function snapshotCooldowns() {
    const t = now();
    const out = [];
    for (const [key, entry] of cooldowns) {
      const rem = entry.until - t;
      if (rem <= 0) {
        cooldowns.delete(key);
        continue;
      }
      const provider = String(key).split(":")[0] || "unknown";
      out.push({
        provider,
        accountHash: String(key).split(":")[1] || "",
        label: entry.label || provider,
        strikes: entry.strikes,
        until: entry.until,
        remainingSec: Math.max(1, Math.ceil(rem / 1000)),
        reason: String(entry.reason || "风控冷却").slice(0, 120),
      });
    }
    return out;
  }

  function flushHealth() {
    const file = healthFilePath();
    if (!file) return;
    try {
      const payload = { version: 1, updatedAt: now(), cooldowns: snapshotCooldowns() };
      mkdirSync(dirname(file), { recursive: true });
      const tmp = file + ".tmp";
      writeFileSync(tmp, JSON.stringify(payload, null, 2));
      renameSync(tmp, file);
    } catch {
      /* health snapshot is best-effort for HUD visibility */
    }
  }

  function isDisabled() {
    if (typeof cfg.disabled === "boolean") return cfg.disabled;
    return process.env.MAGPIE_NEST_DISABLE_GUARD === "1";
  }

  function cooldownRemainingMs(key) {
    const entry = cooldowns.get(key);
    if (!entry) return 0;
    const rem = entry.until - now();
    if (rem <= 0) {
      cooldowns.delete(key);
      return 0;
    }
    return rem;
  }

  function isInCooldown(key) {
    return cooldownRemainingMs(key) > 0;
  }

  function markHardRisk(key, reason = "", label = "") {
    const prev = cooldowns.get(key);
    const strikes = (prev?.strikes ?? 0) + 1;
    const duration = Math.min(cfg.baseCooldownMs * Math.pow(2, strikes - 1), cfg.maxCooldownMs);
    cooldowns.set(key, { strikes, until: now() + duration, reason, label: label || prev?.label || "" });
    rateLimitStrikes.delete(key);
    flushHealth();
    return duration;
  }

  function markRateLimit(key, retryAfterMs, label = "") {
    const strikes = (rateLimitStrikes.get(key) ?? 0) + 1;
    rateLimitStrikes.set(key, strikes);
    if (strikes >= cfg.rateLimitStrikeThreshold) {
      const duration = Math.min(
        Math.max(retryAfterMs ?? 0, cfg.baseCooldownMs),
        cfg.maxCooldownMs,
      );
      const prev = cooldowns.get(key);
      cooldowns.set(key, {
        strikes: (prev?.strikes ?? 0) + 1,
        until: now() + duration,
        reason: `连续 ${strikes} 次限流`,
        label: label || prev?.label || "",
      });
      rateLimitStrikes.delete(key);
      flushHealth();
      return duration;
    }
    return 0;
  }

  function markSuccess(key) {
    rateLimitStrikes.delete(key);
    const entry = cooldowns.get(key);
    if (entry && entry.until <= now()) {
      cooldowns.delete(key);
      flushHealth();
    }
  }

  function reset(key) {
    if (key === undefined) {
      queues.clear();
      lastStarts.clear();
      cooldowns.clear();
      rateLimitStrikes.clear();
      return;
    }
    queues.delete(key);
    lastStarts.delete(key);
    cooldowns.delete(key);
    rateLimitStrikes.delete(key);
  }

  /**
   * Execute an upstream handler under per-account serialization, jitter, and
   * hard-risk cooldown protection. `fn` must return a Response.
   */
  async function run({ key, signal, label = "channel" }, fn) {
    if (isDisabled()) {
      return await fn();
    }

    const rem = cooldownRemainingMs(key);
    if (rem > 0) {
      return cooldownResponse(label, rem, cooldowns.get(key)?.reason);
    }

    // Acquire per-account serial gate.
    const prev = queues.get(key) ?? Promise.resolve();
    let release;
    const current = new Promise((resolve) => {
      release = resolve;
    });
    const tail = prev.then(() => current, () => current);
    queues.set(key, tail);

    const releaseGate = () => {
      release();
      if (queues.get(key) === tail) queues.delete(key);
    };

    try {
      await prev;
    } catch {
      /* previous turn failed; proceed */
    }

    // Re-check cooldown after waiting in queue (an earlier queued request may have triggered it).
    const remAfterWait = cooldownRemainingMs(key);
    if (remAfterWait > 0) {
      releaseGate();
      return cooldownResponse(label, remAfterWait, cooldowns.get(key)?.reason);
    }

    try {
      const last = lastStarts.get(key) ?? 0;
      if (last > 0) {
        const targetGap = cfg.minIntervalMs + Math.floor(random() * cfg.jitterMs);
        const waitMs = last + targetGap - now();
        if (waitMs > 0) {
          await sleepAbortable(waitMs, signal);
        }
      }
      lastStarts.set(key, now());

      const response = await fn();
      if (!(response instanceof Response)) {
        releaseGate();
        return response;
      }

      const contentType = (response.headers.get("content-type") || "").toLowerCase();
      const isStream = response.ok && contentType.includes("text/event-stream");
      if (isStream) {
        markSuccess(key);
        return wrapStreamWithRelease(response, releaseGate, cfg.streamHoldTimeoutMs);
      }

      if (response.ok) {
        // Inspect HTTP 200 JSON responses for in-band business risk / quota / auth-dead envelopes.
        if (contentType.includes("json")) {
          let peek = "";
          try {
            peek = (await response.clone().text()).slice(0, 4096);
          } catch {}
          if (peek && !peek.includes('"choices"')) {
            const inBand = classifyResponse({
              status: response.status,
              bodyText: peek,
              retryAfterHeader: response.headers.get("retry-after"),
              nowMs: now(),
            });
            if (inBand.kind === "hard_risk") {
              const appliedMs = markHardRisk(key, inBand.reason, label);
              releaseGate();
              return cooldownResponse(label, appliedMs, "检测到验证码/风控拦截");
            }
            if (inBand.kind === "auth_expired") {
              releaseGate();
              const headers = new Headers(response.headers);
              headers.delete("content-length");
              headers.delete("content-encoding");
              headers.set("x-magpie-sign-in", "expired");
              return new Response(peek, { status: 401, headers });
            }
            if (inBand.kind === "quota_exhausted") {
              releaseGate();
              const headers = new Headers(response.headers);
              headers.delete("content-length");
              headers.delete("content-encoding");
              headers.set("retry-after", String(Math.max(60, Math.ceil((inBand.retryAfterMs ?? 300_000) / 1000))));
              return new Response(peek, { status: 429, headers });
            }
          }
        }
        markSuccess(key);
        releaseGate();
        return response;
      }

      // Inspect error response without consuming the returned body.
      let bodyText = "";
      try {
        bodyText = await response.clone().text();
      } catch {}

      const classification = classifyResponse({
        status: response.status,
        bodyText,
        retryAfterHeader: response.headers.get("retry-after"),
        nowMs: now(),
      });

      if (classification.kind === "hard_risk") {
        const appliedMs = markHardRisk(key, classification.reason, label);
        releaseGate();
        return cooldownResponse(label, appliedMs, "检测到验证码/风控拦截");
      }

      if (classification.kind === "quota_exhausted") {
        releaseGate();
        const headers = new Headers(response.headers);
        headers.delete("content-length");
        headers.delete("content-encoding");
        headers.set("retry-after", String(Math.max(60, Math.ceil((classification.retryAfterMs ?? 300_000) / 1000))));
        return new Response(bodyText, { status: 429, headers });
      }

      if (classification.kind === "rate_limit") {
        markRateLimit(key, classification.retryAfterMs, label);
        releaseGate();
        if (classification.retryAfterMs && !response.headers.get("retry-after")) {
          const headers = new Headers(response.headers);
          headers.set("retry-after", String(Math.max(1, Math.ceil(classification.retryAfterMs / 1000))));
          return new Response(bodyText, { status: 429, headers });
        }
        return response;
      }

      releaseGate();
      return response;
    } catch (error) {
      releaseGate();
      throw error;
    }
  }

  return {
    run,
    isInCooldown,
    cooldownRemainingMs,
    snapshotCooldowns,
    markHardRisk,
    markRateLimit,
    markSuccess,
    reset,
  };
}

/** Shared default guard instance for web-session channels (persists non-secret cooldown state for magpie-hud). */
export const webRiskGuard = createRiskGuard({ persistHealth: true });
