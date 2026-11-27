import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { isExpiredJwt } from "../lib/weblogin/cdp.mjs";
import { WEB_LOGIN_CHANNELS } from "../lib/weblogin/channels.mjs";
import { buildResult, deriveAccountIdentity } from "../lib/weblogin/index.mjs";
import { createRiskGuard } from "../lib/guard/riskGuard.mjs";
import { uidFromJwt } from "../lib/trae/oauth.mjs";
import {
  GeminiPlugin,
  contentsOf,
  marshalAlphabetical,
  storeThoughtSignature,
} from "../lib/gemini/index.mjs";
import { LoomyPlugin } from "../lib/loomy/index.mjs";
import { RaccoonPlugin } from "../lib/raccoon/index.mjs";

function makeJwt(payload) {
  const h = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const p = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${h}.${p}.sig`;
}

test("isExpiredJwt rejects expired tokens and accepts fresh ones", () => {
  const nowSec = Math.floor(Date.now() / 1000);
  const expired = makeJwt({ sub: "u1", exp: nowSec - 10 });
  const fresh = makeJwt({ sub: "u1", exp: nowSec + 3600 });
  assert.equal(isExpiredJwt(expired), true);
  assert.equal(isExpiredJwt(fresh), false);
  assert.equal(isExpiredJwt("not-a-jwt"), false);
});

test("deriveAccountIdentity avoids hardcoded browser collision for multi-account pooling", () => {
  const jwt = makeJwt({ email: "alice@example.com", exp: Math.floor(Date.now() / 1000) + 3600 });
  const id1 = deriveAccountIdentity(jwt, { channel: WEB_LOGIN_CHANNELS.kimi });
  assert.equal(id1.accountId, "alice@example.com");

  const id2 = deriveAccountIdentity("opaque-token-aaa-1234567890", { channel: WEB_LOGIN_CHANNELS.glm });
  const id3 = deriveAccountIdentity("opaque-token-bbb-1234567890", { channel: WEB_LOGIN_CHANNELS.glm });
  assert.notEqual(id2.accountId, "browser");
  assert.notEqual(id2.accountId, id3.accountId);

  const built = buildResult("tok-chatgpt-1234567890", WEB_LOGIN_CHANNELS["chatgpt-web"], {
    sessionMeta: { email: "bob@openai.test", chatgptAccountId: "acct-99" },
  });
  assert.equal(built.accountId, "bob@openai.test");
  assert.equal(JSON.parse(built.access).accountId, "acct-99");
});

test("weblogin channel rules fix doubao ttwid bug and enable extraCookies on qwen & perplexity", () => {
  const doubaoKeys = WEB_LOGIN_CHANNELS.doubao.tokenSources.map((s) => s.key);
  assert.ok(!doubaoKeys.includes("ttwid"), "doubao must not trigger on anonymous ttwid");
  assert.ok(doubaoKeys.includes("sessionid"));
  assert.equal(WEB_LOGIN_CHANNELS.qwen.extraCookies, true);
  assert.equal(WEB_LOGIN_CHANNELS.perplexity.extraCookies, true);
});

test("riskGuard v2 catches HTTP 200 in-band hard-risk / auth-dead / 402 quota and persists non-secret health", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nest-health-test-"));
  const healthFile = path.join(tmpDir, "nest-health.json");
  const prev = process.env.MAGPIE_NEST_HEALTH_FILE;
  process.env.MAGPIE_NEST_HEALTH_FILE = healthFile;
  try {
    const guard = createRiskGuard({ minIntervalMs: 0, jitterMs: 0, persistHealth: true });

    // 1. HTTP 200 JSON carrying 710022004 hard-risk
    const rRisk = await guard.run({ key: "doubao:acct1", label: "豆包" }, async () =>
      new Response(JSON.stringify({ error_code: 710022004, message: "rate limited" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    assert.equal(rRisk.status, 429);
    assert.ok(guard.isInCooldown("doubao:acct1"));
    const saved = JSON.parse(fs.readFileSync(healthFile, "utf8"));
    assert.equal(saved.cooldowns.length, 1);
    assert.equal(saved.cooldowns[0].provider, "doubao");

    // 2. HTTP 200 JSON carrying 100002 auth-dead
    const rDead = await guard.run({ key: "loomy:acct2", label: "Loomy" }, async () =>
      new Response(JSON.stringify({ code: "100002", msg: "session revoked" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    assert.equal(rDead.status, 401);
    assert.equal(rDead.headers.get("x-magpie-sign-in"), "expired");

    // 3. HTTP 402 quota exhausted -> 429 for failover
    const r402 = await guard.run({ key: "raccoon:acct3", label: "Raccoon" }, async () =>
      new Response(JSON.stringify({ code: 402, msg: "积分不足" }), {
        status: 402,
        headers: { "content-type": "application/json" },
      }),
    );
    assert.equal(r402.status, 429);
    assert.ok(Number(r402.headers.get("retry-after")) >= 60);
  } finally {
    if (prev === undefined) delete process.env.MAGPIE_NEST_HEALTH_FILE;
    else process.env.MAGPIE_NEST_HEALTH_FILE = prev;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("trae uidFromJwt extracts uid from JWT payload", () => {
  const jwt = makeJwt({ uid: "trae-user-42" });
  assert.equal(uidFromJwt(jwt), "trae-user-42");
});

test("gemini native tool_calls replay thoughtSignature and marshalAlphabetical sorts keys", () => {
  storeThoughtSignature("read_file", { path: "a.mjs" }, "sig-xyz-123");
  const { contents } = contentsOf([
    { role: "user", content: "read a.mjs" },
    {
      role: "assistant",
      content: null,
      tool_calls: [{ id: "tc1", type: "function", function: { name: "read_file", arguments: '{"path":"a.mjs"}' } }],
    },
    { role: "tool", tool_call_id: "tc1", content: "export const x = 1;" },
  ]);
  assert.equal(contents[1].role, "model");
  assert.equal(contents[1].parts[0].functionCall.name, "read_file");
  assert.equal(contents[1].parts[0].thoughtSignature, "sig-xyz-123");
  assert.equal(contents[2].parts[0].functionResponse.name, "read_file");

  assert.equal(marshalAlphabetical({ b: 1, a: { d: 2, c: 3 } }), '{"a":{"c":3,"d":2},"b":1}');
});

test("gemini, loomy, and raccoon expose auth.usage (and loomy auth.checkin)", async () => {
  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (url) => {
      const u = String(url);
      if (u.includes("retrieveUserQuotaSummary")) {
        return Response.json({
          buckets: [
            { bucketId: "gemini-5h", remainingFraction: 0.75, resetTime: "2026-11-25T18:00:00Z" },
            { bucketId: "gemini-weekly", remainingFraction: 0.9, resetTime: "2026-12-01T00:00:00Z" },
          ],
        });
      }
      if (u.includes("/points/records")) {
        return Response.json({ code: "000000", data: { dailyBalance: 120, balance: 500, availableBalance: 620 } });
      }
      if (u.includes("/points/first-login")) {
        return Response.json({ code: "000000", data: { points: 50 } });
      }
      if (u.includes("/api/web/points/v1/balance")) {
        return Response.json({ code: 0, data: { points: 888 } });
      }
      throw new Error("unexpected url: " + u);
    };

    const g = await GeminiPlugin();
    const gUsage = await g.auth.usage(async () => ({
      key: JSON.stringify({ access_token: "ya29.test", cloudaicompanionProject: "p1" }),
    }));
    assert.equal(gUsage.windows.length, 2);
    assert.equal(gUsage.windows[0].amount, 25);

    const l = await LoomyPlugin();
    const lUsage = await l.auth.usage(async () => ({ key: "loomy-tok" }));
    assert.equal(lUsage.balance, "620 积分");
    const lCheck = await l.auth.checkin(async () => ({ key: "loomy-tok" }));
    assert.equal(lCheck.outcome, "claimed");
    assert.equal(lCheck.credit, 50);

    const r = await RaccoonPlugin();
    const rUsage = await r.auth.usage(async () => ({ key: "rac-tok" }));
    assert.equal(rUsage.balance, "888 积分");
  } finally {
    globalThis.fetch = origFetch;
  }
});
