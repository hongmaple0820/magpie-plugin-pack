import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as nest from "../index.mjs";
import {
  classifyLiveResponse,
  formatMarkdownReport,
  inspectChannels,
} from "../tools/smoke-channels.mjs";

test("all 27 magpie-nest channels maintain unique provider IDs, non-empty models, auth.loader and zero drift", async () => {
  const exportedFns = Object.entries(nest).filter(([, v]) => typeof v === "function");
  assert.equal(exportedFns.length, 27, `预期 27 个渠道导出函数，实际 ${exportedFns.length}`);

  const tmp = mkdtempSync(join(tmpdir(), "nest-contract-27-"));
  try {
    const out = await inspectChannels({
      mode: "probe",
      authFile: join(tmp, "empty-auth.json"),
      healthFile: join(tmp, "empty-health.json"),
    });
    assert.equal(out.summary.total, 27);
    assert.equal(out.summary.drift, 0, `存在契约异常渠道: ${JSON.stringify(out.results.filter((r) => r.status !== "READY"))}`);
    assert.equal(out.summary.passed, 27, "全部 27 渠道离线巡检必须 READY");

    const seenIds = new Set();
    for (const row of out.results) {
      assert.ok(row.id && typeof row.id === "string", `导出 ${row.exportName} 缺少 provider id`);
      assert.ok(!seenIds.has(row.id), `重复的 provider id: ${row.id}`);
      seenIds.add(row.id);
      assert.equal(row.status, "READY", `渠道 ${row.id} 状态应为 READY，实际为 ${row.status}: ${row.detail}`);
      assert.ok(row.models > 0, `渠道 ${row.id} 静态模型目录不能为空`);
      assert.ok(Array.isArray(row.methods) && row.methods.length > 0, `渠道 ${row.id} 必须声明至少一种登录方式`);
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("classifyLiveResponse detects upstream protocol drift across WAF, empty body, schema shift, and broken SSE", () => {
  // 1. Cloudflare / WAF HTML 挑战页
  const waf = classifyLiveResponse({
    status: 200,
    headers: new Headers({ "content-type": "text/html; charset=utf-8" }),
    bodyText: "<!DOCTYPE html><html><title>Just a moment...</title></html>",
    isStream: false,
  });
  assert.equal(waf.status, "PROTOCOL_DRIFT");
  assert.match(waf.detail, /HTML|WAF/i);

  // 2. HTML 伪装成 application/json
  const disguisedHtml = classifyLiveResponse({
    status: 200,
    headers: new Headers({ "content-type": "application/json" }),
    bodyText: "<html><body>Access Denied</body></html>",
    isStream: false,
  });
  assert.equal(disguisedHtml.status, "PROTOCOL_DRIFT");

  // 3. HTTP 200 空正文
  const emptyBody = classifyLiveResponse({
    status: 200,
    headers: new Headers({ "content-type": "application/json" }),
    bodyText: "   \n  ",
    isStream: false,
  });
  assert.equal(emptyBody.status, "PROTOCOL_DRIFT");
  assert.match(emptyBody.detail, /空/);

  // 4. HTTP 200 嵌业务错误 JSON
  const bizErr = classifyLiveResponse({
    status: 200,
    headers: new Headers({ "content-type": "application/json" }),
    bodyText: JSON.stringify({ error: { code: "upstream_changed", message: "deprecated endpoint" } }),
    isStream: false,
  });
  assert.equal(bizErr.status, "PROTOCOL_DRIFT");
  assert.match(bizErr.detail, /deprecated endpoint/);

  // 5. HTTP 200 JSON 字段结构漂移（缺少 assistant 文本字段）
  const schemaShift = classifyLiveResponse({
    status: 200,
    headers: new Headers({ "content-type": "application/json" }),
    bodyText: JSON.stringify({ data: { answer_v3: "moved field" } }),
    isStream: false,
  });
  assert.equal(schemaShift.status, "PROTOCOL_DRIFT");
  assert.match(schemaShift.detail, /缺少 assistant/);

  // 6. 非 JSON 文本
  const plainText = classifyLiveResponse({
    status: 200,
    headers: new Headers({ "content-type": "text/plain" }),
    bodyText: "upstream proxy error",
    isStream: false,
  });
  assert.equal(plainText.status, "PROTOCOL_DRIFT");

  // 7. 502 / 503 上游网关故障
  const gw502 = classifyLiveResponse({
    status: 502,
    headers: new Headers({ "content-type": "text/plain" }),
    bodyText: "Bad Gateway",
    isStream: false,
  });
  assert.equal(gw502.status, "PROTOCOL_DRIFT");
  assert.match(gw502.detail, /502/);

  // 8. 401 / 403 鉴权过期与 429 冷却
  const auth403 = classifyLiveResponse({
    status: 403,
    headers: new Headers({ "x-magpie-sign-in": "expired" }),
    bodyText: "forbidden",
    isStream: false,
  });
  assert.equal(auth403.status, "AUTH_EXPIRED");

  const rate429 = classifyLiveResponse({
    status: 429,
    headers: new Headers({ "retry-after": "60" }),
    bodyText: "too many requests",
    isStream: false,
  });
  assert.equal(rate429.status, "COOLDOWN");
  assert.match(rate429.detail, /Retry-After=60s/);

  // 9. SSE 空流 / 截断流 / 仅 [DONE] -> PROTOCOL_DRIFT
  const emptySse = classifyLiveResponse({
    status: 200,
    headers: new Headers({ "content-type": "text/event-stream" }),
    bodyText: "data: [DONE]\n",
    isStream: true,
  });
  assert.equal(emptySse.status, "PROTOCOL_DRIFT");

  const brokenSse = classifyLiveResponse({
    status: 200,
    headers: new Headers({ "content-type": "text/event-stream" }),
    bodyText: "event: ping\ndata: {not-json\n",
    isStream: true,
  });
  assert.equal(brokenSse.status, "PROTOCOL_DRIFT");

  // 10. 多厂商合法返回（OpenAI reasoning / Anthropic / Gemini / SSE reasoning）均判 PASS
  assert.equal(
    classifyLiveResponse({
      status: 200,
      headers: new Headers({ "content-type": "application/json" }),
      bodyText: JSON.stringify({ choices: [{ message: { reasoning_content: "OK" } }] }),
      isStream: false,
    }).status,
    "PASS",
  );
  assert.equal(
    classifyLiveResponse({
      status: 200,
      headers: new Headers({ "content-type": "application/json" }),
      bodyText: JSON.stringify({ content: [{ type: "text", text: "OK" }] }),
      isStream: false,
    }).status,
    "PASS",
  );
  assert.equal(
    classifyLiveResponse({
      status: 200,
      headers: new Headers({ "content-type": "application/json" }),
      bodyText: JSON.stringify({ candidates: [{ content: { parts: [{ text: "OK" }] } }] }),
      isStream: false,
    }).status,
    "PASS",
  );
  assert.equal(
    classifyLiveResponse({
      status: 200,
      headers: new Headers({ "content-type": "text/event-stream" }),
      bodyText: 'data: {"choices":[{"delta":{"reasoning_content":"thinking"}}]}\ndata: [DONE]\n',
      isStream: true,
    }).status,
    "PASS",
  );
});

test("multi-account auth and markdown report never leak tokens, cookies, or refresh secrets", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "nest-redact-"));
  const authFile = join(tmp, "plugin-auth.json");
  const secrets = [
    "tok_super_secret_access_001",
    "ref_super_secret_refresh_002",
    "cookie_session_value_003",
  ];
  writeFileSync(
    authFile,
    JSON.stringify({
      "nest-chatgpt-web#acc1": { access: secrets[0], refresh: secrets[1], expires: Date.now() + 600_000 },
      "nest-chatgpt-web#acc2": { cookie: secrets[2], expires: Date.now() - 600_000 },
    }),
  );
  try {
    const out = await inspectChannels({
      mode: "probe",
      channels: ["nest-chatgpt-web"],
      authFile,
      healthFile: join(tmp, "missing-health.json"),
    });
    assert.equal(out.results.length, 1);
    assert.equal(out.results[0].accounts, 2);
    assert.equal(out.results[0].authStatus, "signed-in");

    const report = formatMarkdownReport(out);
    const jsonDump = JSON.stringify(out);
    for (const s of secrets) {
      assert.ok(!report.includes(s), `Markdown 报告泄露凭据: ${s}`);
      assert.ok(!jsonDump.includes(s), `JSON 输出泄露凭据: ${s}`);
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
