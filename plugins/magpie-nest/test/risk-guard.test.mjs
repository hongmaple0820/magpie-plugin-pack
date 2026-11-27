import test from "node:test";
import assert from "node:assert/strict";
import {
  classifyResponse,
  hasHardRiskWording,
  parseResetTimeMs,
  parseRetryAfterMs,
} from "../lib/guard/riskSignal.mjs";
import { accountKeyOf, createRiskGuard, stableDeviceId } from "../lib/guard/riskGuard.mjs";

test("riskSignal: classifies hard risk, rate limit, auth expired, and ok", () => {
  assert.equal(hasHardRiskWording("请完成滑块验证"), true);
  assert.equal(hasHardRiskWording("STREAM_ERROR 710022004 rate limited"), true);
  assert.equal(hasHardRiskWording("ordinary model error"), false);

  assert.equal(classifyResponse({ status: 401, bodyText: "unauthorized" }).kind, "auth_expired");
  assert.equal(classifyResponse({ status: 200, bodyText: "OK" }).kind, "ok");
  assert.equal(classifyResponse({ status: 403, bodyText: "触发安全验证，请过滑块" }).kind, "hard_risk");
  assert.equal(
    classifyResponse({ status: 403, bodyText: "<!DOCTYPE html><title>Just a moment...</title>" }).kind,
    "hard_risk",
  );

  const rl = classifyResponse({ status: 429, bodyText: "too many requests", retryAfterHeader: "45" });
  assert.equal(rl.kind, "rate_limit");
  assert.equal(rl.retryAfterMs, 45000);
});

test("riskSignal: parses Retry-After and reset timestamps", () => {
  const base = Date.parse("2026-11-24T10:00:00Z");
  assert.equal(parseRetryAfterMs("30", base), 30000);
  assert.equal(parseRetryAfterMs("Tue, 24 Nov 2026 10:02:00 GMT", base), 120000);
  assert.equal(parseRetryAfterMs("invalid", base), undefined);

  const resetMs = parseResetTimeMs("额度已用完，将在 2026-11-24 18:30:00 UTC+8 重置", base);
  assert.equal(resetMs, 30 * 60 * 1000);
});

test("riskGuard: serializes concurrent calls on the same account and injects jitter", async () => {
  const guard = createRiskGuard({
    minIntervalMs: 30,
    jitterMs: 10,
    random: () => 0.5,
    disabled: false,
  });

  const events = [];
  const p1 = guard.run({ key: "k1", label: "demo" }, async () => {
    events.push("start-1");
    await new Promise((r) => setTimeout(r, 40));
    events.push("end-1");
    return new Response("ok-1", { status: 200 });
  });
  const p2 = guard.run({ key: "k1", label: "demo" }, async () => {
    events.push("start-2");
    return new Response("ok-2", { status: 200 });
  });

  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(await r1.text(), "ok-1");
  assert.equal(await r2.text(), "ok-2");
  assert.deepEqual(events, ["start-1", "end-1", "start-2"]);
});

test("riskGuard: cools down account immediately on hard-risk and blocks subsequent calls locally", async () => {
  let clock = 1_000_000;
  const guard = createRiskGuard({
    minIntervalMs: 0,
    jitterMs: 0,
    baseCooldownMs: 60_000,
    now: () => clock,
    disabled: false,
  });

  let upstreamCalls = 0;
  const res1 = await guard.run({ key: "acct-a", label: "豆包" }, async () => {
    upstreamCalls += 1;
    return new Response(JSON.stringify({ error: "触发风控滑块验证" }), { status: 403 });
  });
  assert.equal(res1.status, 429);
  assert.equal(res1.headers.get("retry-after"), "60");
  assert.equal(guard.isInCooldown("acct-a"), true);

  // Second call during cooldown must NOT hit upstream.
  const res2 = await guard.run({ key: "acct-a", label: "豆包" }, async () => {
    upstreamCalls += 1;
    return new Response("should not happen", { status: 200 });
  });
  assert.equal(res2.status, 429);
  assert.equal(upstreamCalls, 1);

  // After cooldown expires, traffic resumes.
  clock += 61_000;
  assert.equal(guard.isInCooldown("acct-a"), false);
  const res3 = await guard.run({ key: "acct-a", label: "豆包" }, async () => {
    upstreamCalls += 1;
    return new Response("recovered", { status: 200 });
  });
  assert.equal(res3.status, 200);
  assert.equal(upstreamCalls, 2);
});

test("riskGuard: holds serial lock until SSE stream finishes", async () => {
  const guard = createRiskGuard({ minIntervalMs: 0, jitterMs: 0, disabled: false });
  const order = [];

  const p1 = guard.run({ key: "sse-acct", label: "sse" }, async () => {
    order.push("open-1");
    const stream = new ReadableStream({
      async start(controller) {
        controller.enqueue(new TextEncoder().encode("data: hi\n\n"));
        await new Promise((r) => setTimeout(r, 40));
        order.push("close-1");
        controller.close();
      },
    });
    return new Response(stream, {
      status: 200,
      headers: { "content-type": "text/event-stream" },
    });
  });

  const r1 = await p1;
  const p2 = guard.run({ key: "sse-acct", label: "sse" }, async () => {
    order.push("open-2");
    return new Response("ok", { status: 200 });
  });

  // Consume r1 stream so lock releases.
  const text1 = await r1.text();
  assert.equal(text1, "data: hi\n\n");
  const r2 = await p2;
  assert.equal(await r2.text(), "ok");
  assert.deepEqual(order, ["open-1", "close-1", "open-2"]);
});

test("accountKeyOf and stableDeviceId are deterministic and never expose secret", () => {
  const k1 = accountKeyOf("chatgpt-web", "secret-token-xyz");
  const k2 = accountKeyOf("chatgpt-web", "secret-token-xyz");
  assert.equal(k1, k2);
  assert.equal(k1.includes("secret-token"), false);

  const d1 = stableDeviceId("chatgpt-web", "secret-token-xyz");
  const d2 = stableDeviceId("chatgpt-web", "secret-token-xyz");
  assert.equal(d1, d2);
  assert.match(d1, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});
