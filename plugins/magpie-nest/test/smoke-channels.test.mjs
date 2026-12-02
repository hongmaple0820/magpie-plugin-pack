import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { classifyLiveResponse, formatMarkdownReport, inspectChannels } from "../tools/smoke-channels.mjs";

test("probe mode inspects all 27 magpie-nest channels without leaking credentials", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "nest-smoke-"));
  const authFile = join(tmp, "plugin-auth.json");
  const healthFile = join(tmp, "nest-health.json");
  writeFileSync(
    authFile,
    JSON.stringify({
      "nest-chatgpt-web": { access: "SECRET_SHOULD_NEVER_APPEAR", expires: Date.now() + 3600_000 },
      "nest-doubao": { access: "SECRET_EXPIRED", expires: Date.now() - 10_000 },
    }),
  );
  writeFileSync(
    healthFile,
    JSON.stringify({
      accounts: {
        "nest-perplexity:acc1": { cooldownUntilMs: Date.now() + 120_000 },
      },
    }),
  );

  try {
    const out = await inspectChannels({ mode: "probe", authFile, healthFile });
    assert.equal(out.summary.total, 27, "应覆盖全部 27 个导出渠道");
    assert.equal(out.summary.drift, 0, "所有 27 个渠道契约均应健康");
    const byId = new Map(out.results.map((r) => [r.id, r]));
    assert.equal(byId.get("nest-chatgpt-web")?.authStatus, "signed-in");
    assert.equal(byId.get("nest-doubao")?.authStatus, "expired");
    assert.match(byId.get("nest-perplexity")?.riskStatus ?? "", /^cooldown\(/);

    const md = formatMarkdownReport(out);
    assert.ok(!md.includes("SECRET_SHOULD_NEVER_APPEAR"), "报告中绝不能泄露凭据");
    assert.ok(!md.includes("SECRET_EXPIRED"));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("live mode classifies PASS, AUTH_EXPIRED, COOLDOWN, and PROTOCOL_DRIFT accurately", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "nest-smoke-live-"));
  const authFile = join(tmp, "plugin-auth.json");
  writeFileSync(
    authFile,
    JSON.stringify({
      "mock-ok": { access: "tok1" },
      "mock-drift": { access: "tok2" },
      "mock-expired": { access: "tok3" },
      "mock-429": { access: "tok4" },
    }),
  );

  const mockPlugin = (id, responder) => async () => ({
    async config(cfg) {
      cfg.provider[id] = { name: id, api: "https://mock.local/v1", models: { "m-1": { name: "M1" } } };
    },
    auth: {
      provider: id,
      methods: [{ type: "api", label: "paste" }],
      async loader() {
        return { baseURL: "https://mock.local/v1", fetch: responder };
      },
    },
  });

  const plugins = {
    OkPlugin: mockPlugin("mock-ok", async () =>
      Response.json({ choices: [{ message: { role: "assistant", content: "OK" } }] }),
    ),
    DriftPlugin: mockPlugin("mock-drift", async () =>
      new Response("<!DOCTYPE html><html>Just a moment...</html>", {
        status: 200,
        headers: { "content-type": "text/html" },
      }),
    ),
    ExpiredPlugin: mockPlugin("mock-expired", async () =>
      new Response(JSON.stringify({ error: "unauthorized" }), {
        status: 401,
        headers: { "content-type": "application/json", "x-magpie-sign-in": "expired" },
      }),
    ),
    RateLimitPlugin: mockPlugin("mock-429", async () =>
      new Response("rate limited", { status: 429, headers: { "retry-after": "30" } }),
    ),
    UnsignedPlugin: mockPlugin("mock-unsigned", async () => {
      throw new Error("should not be called");
    }),
  };

  try {
    const out = await inspectChannels({ mode: "live", authFile, healthFile: join(tmp, "none.json"), plugins });
    const byId = new Map(out.results.map((r) => [r.id, r]));
    assert.equal(byId.get("mock-ok")?.status, "PASS");
    assert.equal(byId.get("mock-drift")?.status, "PROTOCOL_DRIFT");
    assert.equal(byId.get("mock-expired")?.status, "AUTH_EXPIRED");
    assert.equal(byId.get("mock-429")?.status, "COOLDOWN");
    assert.equal(byId.get("mock-unsigned")?.status, "SKIPPED");
    assert.equal(out.summary.drift, 1);
    assert.equal(out.summary.authExpired, 1);
    assert.equal(out.summary.cooldown, 1);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("classifyLiveResponse handles SSE streams cleanly", () => {
  const sse = [
    'data: {"choices":[{"delta":{"content":"O"}}]}',
    'data: {"choices":[{"delta":{"content":"K"}}]}',
    "data: [DONE]",
  ].join("\n");
  const verdict = classifyLiveResponse({
    status: 200,
    headers: new Headers({ "content-type": "text/event-stream" }),
    bodyText: sse,
    isStream: true,
  });
  assert.equal(verdict.status, "PASS");
  assert.match(verdict.detail, /2 chunks: OK/);
});
