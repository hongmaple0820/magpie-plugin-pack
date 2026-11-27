import test from "node:test";
import assert from "node:assert/strict";
import { startLoopbackServer } from "../lib/oauth/loopback.mjs";
import { buildGeminiAuthUrl, exchangeGeminiCode } from "../lib/gemini/oauth.mjs";
import { buildTraeLoginUrl, exchangeTraeRefreshToken, parseTraeCallbackUrl } from "../lib/trae/oauth.mjs";
import { buildQrLoginUrl, pollRaccoonQr, refreshRaccoonToken } from "../lib/raccoon/oauth.mjs";
import { buildLoomySigningString, loomySignHeaders, sendLoomySmsCode, verifyLoomySmsCode } from "../lib/loomy/login.mjs";

test("loopback server: receives callback and resolves cleanly", async () => {
  const srv = await startLoopbackServer({
    preferredPort: 0,
    callbackPath: "/cb",
    timeoutMs: 10_000,
    handleRequest(url) {
      return { done: true, value: url.searchParams.get("code") };
    },
  });
  const waitP = srv.wait();
  const res = await fetch(`http://127.0.0.1:${srv.port}/cb?code=abc123`);
  assert.equal(res.status, 200);
  assert.equal(await waitP, "abc123");
});

test("gemini oauth: builds valid loopback URL and exchanges code with client_secret", async () => {
  const { url, redirectUri } = buildGeminiAuthUrl({ port: 9999, state: "st-1" });
  const parsed = new URL(url);
  assert.equal(parsed.searchParams.get("redirect_uri"), "http://localhost:9999/oauth-callback");
  assert.equal(parsed.searchParams.get("state"), "st-1");
  assert.equal(parsed.searchParams.get("access_type"), "offline");

  let sawSecret = false;
  const mockFetch = async (target, init) => {
    if (String(target).includes("oauth2.googleapis.com/token")) {
      sawSecret = String(init?.body || "").includes("client_secret=");
      return Response.json({ access_token: "ya29.tok", refresh_token: "1//ref", expires_in: 3600 });
    }
    return Response.json({ email: "dev@example.com" });
  };

  const out = await exchangeGeminiCode({ code: "code-1", redirectUri, fetcher: mockFetch });
  assert.equal(sawSecret, true);
  assert.equal(out.accessToken, "ya29.tok");
  assert.equal(out.refreshToken, "1//ref");
  assert.equal(out.email, "dev@example.com");
});

test("trae oauth: builds 17-param URL, parses callback, and exchanges refresh token", async () => {
  const loginUrl = buildTraeLoginUrl({
    regionId: "trae-cn",
    machineId: "a".repeat(32),
    deviceId: "1234567890123456",
    callbackUrl: "http://127.0.0.1:18080/authorize",
  });
  const parsed = new URL(loginUrl);
  assert.equal(parsed.searchParams.get("auth_callback_url"), "http://127.0.0.1:18080/authorize");
  assert.equal(parsed.searchParams.get("auth_from"), "solo");
  assert.equal(parsed.searchParams.get("auth_type"), "local");

  const cb = new URL(
    "http://127.0.0.1:18080/authorize?refreshToken=rt-1&userInfo=" +
      encodeURIComponent(JSON.stringify({ UserID: "u-9", ScreenName: "Tester" })),
  );
  const res = parseTraeCallbackUrl(cb);
  assert.equal(res.ok, true);
  assert.equal(res.info.refreshToken, "rt-1");
  assert.equal(res.info.uid, "u-9");

  const exchanged = await exchangeTraeRefreshToken({
    regionId: "trae-cn",
    refreshToken: "rt-1",
    fetcher: async () => Response.json({ Result: { Token: "jwt-new", RefreshToken: "rt-2", TokenExpireDuration: 7200 } }),
  });
  assert.equal(exchanged.accessToken, "jwt-new");
  assert.equal(exchanged.refreshToken, "rt-2");
});

test("raccoon qr oauth: builds login url, polls status, and refreshes token", async () => {
  assert.match(buildQrLoginUrl("deadbeef"), /\/login\/mp\?code=deadbeef/);
  const poll = await pollRaccoonQr("deadbeef", async () =>
    Response.json({ code: 0, data: { status: "success", access_token: "acc-1", refresh_token: "ref-1" } }),
  );
  assert.equal(poll.status, "success");
  assert.equal(poll.accessToken, "acc-1");

  const ref = await refreshRaccoonToken("ref-1", async () =>
    Response.json({ code: 0, data: { access_token: "acc-2", refresh_token: "ref-2" } }),
  );
  assert.equal(ref.accessToken, "acc-2");
  assert.equal(ref.refreshToken, "ref-2");
});

test("loomy sms login: signs HMAC-SHA1 and completes send/verify flow", async () => {
  const s = buildLoomySigningString({
    method: "POST",
    path: "/login/phone/sendMsgCode",
    body: '{"a":1}',
    date: "Tue, 24 Nov 2026 10:00:00 GMT",
    nonce: "n-1",
  });
  assert.ok(s.endsWith("\n\n"));

  const headers = loomySignHeaders({ method: "POST", path: "/login/phone/sendMsgCode", body: '{"a":1}' });
  assert.match(headers.Authorization, /^account 2thryby66wxi53sk:.+$/);
  assert.ok(headers["Content-MD5"]);

  const msgid = await sendLoomySmsCode("13800138000", async () =>
    Response.json({ result: { code: "000000" }, data: { msgid: "m-1" } }),
  );
  assert.equal(msgid, "m-1");

  const session = await verifyLoomySmsCode({ phone: "13800138000", code: "123456", msgid }, async () =>
    Response.json({ result: { code: "000000" }, data: { session: "sess-hex", userid: "u-1" } }),
  );
  assert.equal(session.session, "sess-hex");
  assert.equal(session.userid, "u-1");
});
