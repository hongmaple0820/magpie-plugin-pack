import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer, request as httpRequest } from "node:http";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  deckDaemonAssetSpec,
  deckDaemonCacheDir,
  ensureDeckDaemonBinary,
  isBridgeTransportError,
  isPidAlive,
  probeDeckBridge,
  resolveDeckDaemonBinary,
  verifySha256,
} from "../lib/deck-bridge.mjs";
import { desktopStatus } from "../lib/desktop.mjs";
import { stopPageServices, createPageService, probeHudService } from "../lib/pageservice.mjs";
import { AGENTS_TOOLS, createAgentsTools } from "../lib/tools.mjs";

const ALL_10_TOOLS = [
  "list_sessions",
  "send_message",
  "start_session",
  "get_message",
  "list_quotas",
  "get_usage_summary",
  "update_hud_settings",
  "get_reset_radar",
  "get_ai_briefing",
  "get_free_token_deals",
];

function saveEnv(keys) {
  const saved = {};
  for (const k of keys) saved[k] = process.env[k];
  return saved;
}

function restoreEnv(saved) {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
}

async function startMockDeckDaemon({ token = "test-deck-token-123", handler } = {}) {
  const home = mkdtempSync(join(tmpdir(), "magpie-deck-home-"));
  const calls = [];
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const rawBody = Buffer.concat(chunks).toString("utf8");
    let body = {};
    if (rawBody.trim()) {
      try { body = JSON.parse(rawBody); } catch { body = {}; }
    }
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    calls.push({
      method: req.method,
      pathname: url.pathname,
      authorization: req.headers.authorization ?? null,
      body,
    });

    if (req.headers.authorization !== `Bearer ${token}`) {
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: false, code: "UNAUTHORIZED", error: "Invalid token" }));
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/events") {
      if (handler) {
        const custom = await handler("__sse__", body, req, res);
        if (custom === true) return;
      }
      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache",
      });
      res.write(`event: upstream\ndata: ${JSON.stringify({ ok: true, from: "mock-deckd" })}\n\n`);
      const timer = setTimeout(() => {
        if (!res.writableEnded) res.end();
      }, 150);
      timer.unref?.();
      req.on("close", () => clearTimeout(timer));
      return;
    }

    if (handler) {
      const custom = await handler(`${req.method} ${url.pathname}`, body, req, res);
      if (custom === true) return;
    }

    if (req.method === "POST" && url.pathname === "/api/bridge/handshake") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({
        ok: true,
        protocolVersion: 1,
        daemonVersion: "0.1.0",
        environmentId: "env_mock_deck_01",
        hostName: "MOCK-DECK-HOST",
        capabilities: ["truth-v2", "mcp-proxy-10"],
        mcpTools: [...ALL_10_TOOLS],
      }));
      return;
    }

    if (req.method === "POST" && url.pathname.startsWith("/api/mcp/")) {
      const toolName = decodeURIComponent(url.pathname.slice("/api/mcp/".length));
      if (handler) {
        const custom = await handler(toolName, body, req, res);
        if (custom === true) return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({
        proxied: true,
        tool: toolName,
        echoArgs: body,
        environmentId: "env_mock_deck_01",
        sessions: toolName === "list_sessions" ? [] : undefined,
        startFolders: toolName === "list_sessions" ? {} : undefined,
        clients: toolName === "list_quotas" ? [] : undefined,
      }));
      return;
    }

    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: false, code: "NOT_FOUND", error: "Not found" }));
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();

  writeFileSync(join(home, "daemon.token"), `${token}\n`, "utf8");
  writeFileSync(
    join(home, "daemon.lock"),
    JSON.stringify({
      version: 1,
      pid: process.pid,
      environmentId: "env_mock_deck_01",
      hostName: "MOCK-DECK-HOST",
      httpPort: port,
      wsPort: 0,
      capabilities: ["truth-v2", "mcp-proxy-10"],
      startedAt: Date.now(),
    }, null, 2),
    "utf8",
  );

  return {
    home,
    port,
    token,
    calls,
    server,
    async close() {
      await new Promise((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      });
      rmSync(home, { recursive: true, force: true });
    },
  };
}

test("Test 1: active magpie-deckd handshake skips desktop launch & port collision and proxies all 10 MCP tools", async () => {
  const saved = saveEnv(["MAGPIE_DECK_HOME", "MAGPIE_HUD_DESKTOP", "MAGPIE_HUD_PAGE_PORT", "MAGPIE_HUD_OFFLINE"]);
  const mock = await startMockDeckDaemon();
  try {
    process.env.MAGPIE_DECK_HOME = mock.home;
    delete process.env.MAGPIE_HUD_DESKTOP;
    delete process.env.MAGPIE_HUD_PAGE_PORT;
    process.env.MAGPIE_HUD_OFFLINE = "1";

    const bridge = await probeDeckBridge();
    assert.ok(bridge, "probeDeckBridge returns bridge handle");
    assert.equal(bridge.connected, true);
    assert.equal(bridge.environmentId, "env_mock_deck_01");
    assert.equal(bridge.hostName, "MOCK-DECK-HOST");
    assert.equal(bridge.httpPort, mock.port);
    assert.equal(bridge.baseUrl, `http://127.0.0.1:${mock.port}`);
    assert.deepEqual(bridge.mcpTools, ALL_10_TOOLS);

    const { MagpieHudPlugin } = await import("../index.mjs");
    // Pass options.port equal to mock.port to prove startPageService skips binding and avoids EADDRINUSE
    const hooks = await MagpieHudPlugin({}, { port: mock.port });
    assert.ok(hooks && hooks.tool, "plugin returns tool hook");
    assert.deepEqual(Object.keys(hooks.tool), ALL_10_TOOLS);

    const ds = desktopStatus();
    assert.equal(ds.wanted, false);
    assert.equal(ds.started, false);
    assert.equal(ds.reason, "delegated to magpie-deckd");

    for (const toolName of ALL_10_TOOLS) {
      const sampleArgs = toolName === "send_message"
        ? { to: "s1", text: "hello" }
        : toolName === "start_session"
          ? { client: "codex", text: "init" }
          : toolName === "get_message"
            ? { id: "m1" }
            : {};
      const raw = await hooks.tool[toolName].execute(sampleArgs, {});
      const parsed = JSON.parse(raw);
      assert.equal(parsed.proxied, true, `${toolName} should proxy to mock daemon`);
      assert.equal(parsed.tool, toolName);
      assert.deepEqual(parsed.echoArgs, sampleArgs);
    }

    const mcpCalls = mock.calls.filter((c) => c.pathname.startsWith("/api/mcp/"));
    assert.equal(mcpCalls.length, 10);
    for (const c of mcpCalls) {
      assert.equal(c.authorization, `Bearer ${mock.token}`);
    }
  } finally {
    await stopPageServices();
    await mock.close();
    restoreEnv(saved);
  }
});

test("Test 2: missing daemon.lock and stale dead-PID daemon.lock return null and fall back to embedded engine", async () => {
  const saved = saveEnv([
    "MAGPIE_DECK_HOME",
    "MAGPIE_AGENTS_HOME",
    "MAGPIE_HUD_DESKTOP",
    "MAGPIE_HUD_PAGE_PORT",
    "MAGPIE_HUD_OFFLINE",
    "DSH_HOME",
  ]);
  const deckHome = mkdtempSync(join(tmpdir(), "magpie-deck-missing-"));
  const agentsHome = mkdtempSync(join(tmpdir(), "magpie-agents-fallback-"));
  try {
    process.env.MAGPIE_DECK_HOME = deckHome;
    process.env.MAGPIE_AGENTS_HOME = agentsHome;
    process.env.MAGPIE_HUD_DESKTOP = "0";
    process.env.MAGPIE_HUD_PAGE_PORT = "0";
    process.env.MAGPIE_HUD_OFFLINE = "1";
    process.env.DSH_HOME = "";

    // 2a: missing daemon.lock
    const missing = await probeDeckBridge();
    assert.equal(missing, null, "missing daemon.lock returns null");

    // 2b: stale daemon.lock with a guaranteed dead PID
    const deadChild = spawnSync(process.execPath, ["-e", "process.exit(0)"]);
    const deadPid = deadChild.pid;
    assert.ok(Number.isInteger(deadPid) && deadPid > 0);
    assert.equal(isPidAlive(deadPid), false, "exited child PID should not be alive");

    writeFileSync(join(deckHome, "daemon.token"), "stale-token\n", "utf8");
    writeFileSync(
      join(deckHome, "daemon.lock"),
      JSON.stringify({
        version: 1,
        pid: deadPid,
        environmentId: "env_stale",
        hostName: "STALE-HOST",
        httpPort: 3477,
      }),
      "utf8",
    );
    const stale = await probeDeckBridge();
    assert.equal(stale, null, "stale dead-PID daemon.lock returns null");

    // 2c: MagpieHudPlugin falls back to local embedded engine & all 10 tools work locally
    const { MagpieHudPlugin } = await import("../index.mjs");
    const hooks = await MagpieHudPlugin({}, {});
    assert.deepEqual(Object.keys(hooks.tool), Object.keys(AGENTS_TOOLS));

    const sessionsOut = JSON.parse(await hooks.tool.list_sessions.execute({}, {}));
    assert.deepEqual(sessionsOut.sessions, []);
    assert.ok(sessionsOut.startFolders && typeof sessionsOut.startFolders === "object");

    const quotasOut = JSON.parse(await hooks.tool.list_quotas.execute({}, {}));
    assert.ok(Array.isArray(quotasOut.clients));

    const sendOut = JSON.parse(await hooks.tool.send_message.execute({ to: "missing", text: "hi" }, {}));
    assert.equal(sendOut.state, "refused");
  } finally {
    await stopPageServices();
    rmSync(deckHome, { recursive: true, force: true });
    rmSync(agentsHome, { recursive: true, force: true });
    restoreEnv(saved);
  }
});

test("Test 3: mid-session transport failure falls back cleanly while 4xx validation error is surfaced without masking", async () => {
  const saved = saveEnv([
    "MAGPIE_DECK_HOME",
    "MAGPIE_AGENTS_HOME",
    "MAGPIE_HUD_DESKTOP",
    "MAGPIE_HUD_PAGE_PORT",
    "MAGPIE_HUD_OFFLINE",
    "DSH_HOME",
  ]);
  const agentsHome = mkdtempSync(join(tmpdir(), "magpie-agents-t3-"));
  const mock = await startMockDeckDaemon({
    handler: async (toolName, body, _req, res) => {
      if (toolName === "send_message" && !body?.text) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({
          ok: false,
          code: "INVALID_MCP_ARGS",
          error: "Missing required field: text",
        }));
        return true;
      }
      if (toolName === "list_quotas") {
        res.writeHead(503, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: false, code: "TEMP_UNAVAILABLE", error: "503" }));
        return true;
      }
      return false;
    },
  });

  try {
    process.env.MAGPIE_DECK_HOME = mock.home;
    process.env.MAGPIE_AGENTS_HOME = agentsHome;
    process.env.MAGPIE_HUD_DESKTOP = "0";
    process.env.MAGPIE_HUD_PAGE_PORT = "0";
    process.env.MAGPIE_HUD_OFFLINE = "1";
    process.env.DSH_HOME = "";

    const bridge = await probeDeckBridge();
    assert.ok(bridge);

    // Direct invokeMcp 4xx error retains statusCode & is NOT classified as transport error
    await assert.rejects(
      () => bridge.invokeMcp("send_message", {}),
      (err) => {
        assert.equal(err.statusCode, 400);
        assert.equal(err.code, "INVALID_MCP_ARGS");
        assert.equal(isBridgeTransportError(err), false);
        return true;
      },
    );

    const tools = createAgentsTools({ deckBridge: bridge });

    // 4xx validation refusal surfaces cleanly without falling back to local
    const clientErrOut = JSON.parse(await tools.send_message.execute({}, {}));
    assert.equal(clientErrOut.ok, false);
    assert.equal(clientErrOut.statusCode, 400);
    assert.equal(clientErrOut.code, "INVALID_MCP_ARGS");

    // 5xx error falls back seamlessly to local embedded tool
    const quotaFallback = JSON.parse(await tools.list_quotas.execute({}, {}));
    assert.ok(Array.isArray(quotaFallback.clients), "5xx falls back to local list_quotas");
    assert.equal(quotaFallback.proxied, undefined);

    // Transport failure (daemon closed mid-session) falls back seamlessly to local embedded tool
    await mock.close();
    const sessionsFallback = JSON.parse(await tools.list_sessions.execute({}, {}));
    assert.deepEqual(sessionsFallback.sessions, []);
    assert.equal(sessionsFallback.proxied, undefined);
  } finally {
    await stopPageServices();
    rmSync(agentsHome, { recursive: true, force: true });
    restoreEnv(saved);
  }
});

test("Test 4: plugins/magpie-hud/index.mjs strictly exports ONLY MagpieHudPlugin", async () => {
  const entry = await import("../index.mjs");
  assert.deepEqual(Object.keys(entry), ["MagpieHudPlugin"]);
  assert.equal(typeof entry.MagpieHudPlugin, "function");
});

function makeLocalFallbackEngine() {
  return {
    listSessions: async () => ({
      total: 1,
      running: 0,
      byClient: { codex: 1 },
      sessions: [{ id: "local-s1", client: "codex", state: "idle", title: "Local fallback" }],
    }),
    journal: () => ({ messages: [] }),
    listQuotas: async () => ({
      clients: [{ client: "codex", plan: "plus", windows: [] }],
    }),
    providerQuotas: () => ({ providers: [], totals: null, at: Date.now() }),
    agents: () => [],
    tokenUsage: () => ({ totals: { input: 0, output: 0 } }),
    send: async (args) => ({ id: "local-msg-1", state: "queued", echo: args }),
    getMessage: (id) => ({ id, state: "done" }),
  };
}

test("Test 5: pageservice proxies API & SSE with server-side Bearer auth while enforcing Magpie host CSP/CORS/Origin", async () => {
  const saved = saveEnv(["MAGPIE_DECK_HOME", "MAGPIE_HUD_DESKTOP", "MAGPIE_HUD_OFFLINE"]);
  const mock = await startMockDeckDaemon({
    handler: async (routeKey, body, _req, res) => {
      if (routeKey === "GET /api/state") {
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
          "Set-Cookie": "secret=should-not-leak",
        });
        res.end(JSON.stringify({ proxied: true, total: 2, running: 1, sessions: [{ id: "deck-s1" }] }));
        return true;
      }
      if (routeKey === "GET /api/hud-snapshot") {
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ proxied: true, state: { total: 2, running: 1, sessions: [] } }));
        return true;
      }
      if (routeKey === "POST /api/send") {
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ proxied: true, id: "deck-msg-99", state: "queued", received: body }));
        return true;
      }
      return false;
    },
  });

  const svc = createPageService({
    port: 0,
    engine: makeLocalFallbackEngine(),
    deckBridge: await (async () => {
      process.env.MAGPIE_DECK_HOME = mock.home;
      return probeDeckBridge();
    })(),
  });

  try {
    process.env.MAGPIE_HUD_DESKTOP = "0";
    process.env.MAGPIE_HUD_OFFLINE = "1";
    const boundPort = await svc.start();
    assert.notEqual(boundPort, mock.port);
    const base = `http://127.0.0.1:${boundPort}`;

    // 1. Serves /app.html with Magpie sandbox CSP and NO frame-ancestors
    const htmlRes = await fetch(`${base}/app.html`, { headers: { Origin: "null" } });
    assert.equal(htmlRes.status, 200);
    const csp = htmlRes.headers.get("content-security-policy") || "";
    assert.ok(csp.includes("sandbox allow-scripts"), `expected sandbox allow-scripts in CSP: ${csp}`);
    assert.ok(!csp.includes("frame-ancestors"), `CSP must not include frame-ancestors: ${csp}`);
    assert.equal(htmlRes.headers.get("access-control-allow-origin"), "*");
    const htmlBody = await htmlRes.text();
    assert.ok(!htmlBody.includes(mock.token));

    // 2. Rejects foreign Origin and wrong Host with 403
    const badOrigin = await fetch(`${base}/api/state`, { headers: { Origin: "https://evil.example" } });
    assert.equal(badOrigin.status, 403);
    const badHostStatus = await new Promise((resolve, reject) => {
      const req = httpRequest(
        { hostname: "127.0.0.1", port: boundPort, path: "/api/state", method: "GET", headers: { Host: "evil.example:3477" } },
        (res) => {
          res.resume();
          resolve(res.statusCode);
        },
      );
      req.on("error", reject);
      req.end();
    });
    assert.equal(badHostStatus, 403);

    // 3. Proxies GET /api/state & /api/hud-snapshot with server-side Bearer token and strips Set-Cookie
    const stateRes = await fetch(`${base}/api/state`, { headers: { Origin: "null" } });
    assert.equal(stateRes.status, 200);
    assert.equal(stateRes.headers.get("x-magpie-deck-bridge"), "connected");
    assert.equal(stateRes.headers.get("set-cookie"), null);
    const stateJson = await stateRes.json();
    assert.equal(stateJson.proxied, true);
    assert.equal(stateJson.total, 2);

    const snapRes = await fetch(`${base}/api/hud-snapshot`, { headers: { Origin: "null" } });
    assert.equal(snapRes.status, 200);
    assert.equal(snapRes.headers.get("x-magpie-deck-bridge"), "connected");

    // 4. Proxies POST /api/send
    const postRes = await fetch(`${base}/api/send`, {
      method: "POST",
      headers: { Origin: "null", "Content-Type": "application/json" },
      body: JSON.stringify({ to: "deck-s1", text: "ping upstream" }),
    });
    assert.equal(postRes.status, 200);
    assert.equal(postRes.headers.get("x-magpie-deck-bridge"), "connected");
    const postJson = await postRes.json();
    assert.equal(postJson.id, "deck-msg-99");
    assert.equal(postJson.received.text, "ping upstream");

    // Verify upstream received Bearer token on every proxied call and token never leaked to browser
    const proxiedCalls = mock.calls.filter((c) => ["/api/state", "/api/hud-snapshot", "/api/send"].includes(c.pathname));
    assert.equal(proxiedCalls.length, 3);
    for (const c of proxiedCalls) {
      assert.equal(c.authorization, `Bearer ${mock.token}`);
    }
    assert.ok(!JSON.stringify(postJson).includes(mock.token));

    // 5. Proxies SSE /api/events
    const sseRes = await fetch(`${base}/api/events`, { headers: { Origin: "null" } });
    assert.equal(sseRes.status, 200);
    assert.equal(sseRes.headers.get("x-magpie-deck-bridge"), "connected");
    assert.ok((sseRes.headers.get("content-type") || "").includes("text/event-stream"));
    const sseText = await sseRes.text();
    assert.ok(sseText.includes("event: hello"));
    assert.ok(sseText.includes("mock-deckd"));
    assert.ok(!sseText.includes(mock.token));
  } finally {
    await svc.stop();
    await mock.close();
    restoreEnv(saved);
  }
});

test("Test 6: pageservice gracefully falls back to local engine on 404 or mid-session daemon shutdown without returning requires:engine", async () => {
  const saved = saveEnv(["MAGPIE_DECK_HOME", "MAGPIE_AGENTS_HOME", "MAGPIE_HUD_DESKTOP", "MAGPIE_HUD_OFFLINE"]);
  const agentsHome = mkdtempSync(join(tmpdir(), "magpie-agents-proxy-fb-"));
  const mock = await startMockDeckDaemon({
    handler: async (routeKey, _body, _req, res) => {
      if (routeKey === "GET /api/quotas") {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: false, error: "not implemented upstream" }));
        return true;
      }
      return false;
    },
  });

  process.env.MAGPIE_DECK_HOME = mock.home;
  process.env.MAGPIE_AGENTS_HOME = agentsHome;
  process.env.MAGPIE_HUD_DESKTOP = "0";
  process.env.MAGPIE_HUD_OFFLINE = "1";

  const bridge = await probeDeckBridge();
  const svc = createPageService({
    port: 0,
    engine: makeLocalFallbackEngine(),
    deckBridge: bridge,
  });

  try {
    const boundPort = await svc.start();
    const base = `http://127.0.0.1:${boundPort}`;

    // 1. Upstream 404 on /api/quotas falls back to local engine
    const qRes = await fetch(`${base}/api/quotas`, { headers: { Origin: "null" } });
    assert.equal(qRes.status, 200);
    const qJson = await qRes.json();
    assert.equal(qJson.requires, undefined);
    assert.equal(qJson.clients[0].client, "codex");

    // 2. Upstream shutdown mid-session: POST /api/send body already read -> fallback engine still receives exact body
    await mock.close();
    const sendRes = await fetch(`${base}/api/send`, {
      method: "POST",
      headers: { Origin: "null", "Content-Type": "application/json" },
      body: JSON.stringify({ to: "local-s1", text: "survive daemon shutdown" }),
    });
    assert.equal(sendRes.status, 200);
    const sendJson = await sendRes.json();
    assert.equal(sendJson.requires, undefined);
    assert.equal(sendJson.id, "local-msg-1");
    assert.equal(sendJson.echo.text, "survive daemon shutdown");
    assert.equal(sendJson.echo.human, true);
  } finally {
    await svc.stop();
    rmSync(agentsHome, { recursive: true, force: true });
    restoreEnv(saved);
  }
});

test("Test 7: /api/lifecycle exposes deckBridge.connected while preserving probeHudService recognition", async () => {
  const saved = saveEnv(["MAGPIE_DECK_HOME", "MAGPIE_AGENTS_HOME", "MAGPIE_HUD_DESKTOP", "MAGPIE_HUD_OFFLINE"]);
  const agentsHome = mkdtempSync(join(tmpdir(), "magpie-agents-lifecycle-"));
  const mock = await startMockDeckDaemon();

  process.env.MAGPIE_DECK_HOME = mock.home;
  process.env.MAGPIE_AGENTS_HOME = agentsHome;
  process.env.MAGPIE_HUD_DESKTOP = "0";
  process.env.MAGPIE_HUD_OFFLINE = "1";

  const bridge = await probeDeckBridge();
  const svc = createPageService({
    port: 0,
    engine: makeLocalFallbackEngine(),
    deckBridge: bridge,
  });

  try {
    const boundPort = await svc.start();
    const res = await fetch(`http://127.0.0.1:${boundPort}/api/lifecycle`, { headers: { Origin: "null" } });
    assert.equal(res.status, 200);
    const lc = await res.json();
    assert.ok(lc.install && typeof lc.install === "object");
    assert.ok(lc.desktop && typeof lc.desktop === "object");
    assert.equal(lc.deckBridge.connected, true);
    assert.equal(lc.deckBridge.environmentId, "env_mock_deck_01");
    assert.equal(lc.deckBridge.httpPort, mock.port);

    const probed = await probeHudService(boundPort, { timeoutMs: 3000 });
    assert.ok(probed, "probeHudService must still recognize pageservice when deckBridge is connected");
    assert.equal(probed.port, boundPort);
  } finally {
    await svc.stop();
    await mock.close();
    rmSync(agentsHome, { recursive: true, force: true });
    restoreEnv(saved);
  }
});

test("Test 8: deckDaemonAssetSpec aligns with release-desktop matrix and resolveDeckDaemonBinary prefers workspace then cache", () => {
  assert.deepEqual(deckDaemonAssetSpec("win32", "x64"), {
    assetName: "magpie-deckd-windows-x64.exe",
    binName: "magpie-deckd.exe",
  });
  assert.deepEqual(deckDaemonAssetSpec("darwin", "arm64"), {
    assetName: "magpie-deckd-darwin-arm64",
    binName: "magpie-deckd",
  });
  assert.deepEqual(deckDaemonAssetSpec("darwin", "x64"), {
    assetName: "magpie-deckd-darwin-x64",
    binName: "magpie-deckd",
  });
  assert.deepEqual(deckDaemonAssetSpec("linux", "x64"), {
    assetName: "magpie-deckd-linux-x64",
    binName: "magpie-deckd",
  });
  assert.equal(deckDaemonAssetSpec("linux", "s390x"), null);

  const tmpRoot = mkdtempSync(join(tmpdir(), "magpie-deckd-res-"));
  try {
    const fakeHome = join(tmpRoot, "home");
    const fakeWorkspace = join(tmpRoot, "ws");
    const env = { MAGPIE_AGENTS_HOME: fakeHome };
    assert.equal(
      resolveDeckDaemonBinary("linux", "x64", env, { version: "2.0.0", workspaceDir: fakeWorkspace }),
      null,
    );

    const cacheDir = deckDaemonCacheDir("2.0.0", env);
    mkdirSync(cacheDir, { recursive: true });
    const cachedBin = join(cacheDir, "magpie-deckd");
    writeFileSync(cachedBin, "cached-bin");
    const fromCache = resolveDeckDaemonBinary("linux", "x64", env, {
      version: "2.0.0",
      workspaceDir: fakeWorkspace,
    });
    assert.equal(fromCache?.source, "cache");
    assert.equal(fromCache?.path, cachedBin);

    const wsBin = join(fakeWorkspace, "target", "release", "magpie-deckd");
    mkdirSync(join(fakeWorkspace, "target", "release"), { recursive: true });
    writeFileSync(wsBin, "workspace-bin");
    const fromWs = resolveDeckDaemonBinary("linux", "x64", env, {
      version: "2.0.0",
      workspaceDir: fakeWorkspace,
    });
    assert.equal(fromWs?.source, "workspace");
    assert.equal(fromWs?.path, wsBin);
  } finally {
    rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test("Test 9: ensureDeckDaemonBinary downloads, verifies SHA-256, rejects tampered downloads, reuses cache, and honors offline mode", async () => {
  const tmpRoot = mkdtempSync(join(tmpdir(), "magpie-deckd-dl-"));
  try {
    const offlineHome = join(tmpRoot, "offline-home");
    const offlineRes = await ensureDeckDaemonBinary({
      platform: "linux",
      arch: "x64",
      env: { MAGPIE_AGENTS_HOME: offlineHome, MAGPIE_HUD_OFFLINE: "1" },
      version: "2.0.0",
    });
    assert.equal(offlineRes.ok, false);
    assert.match(offlineRes.reason, /offline/i);

    const validBytes = Buffer.from("magpie-deckd-valid-payload");
    const validSha = createHash("sha256").update(validBytes).digest("hex");

    const tamperHome = join(tmpRoot, "tamper-home");
    const tamperRes = await ensureDeckDaemonBinary({
      platform: "linux",
      arch: "x64",
      env: { MAGPIE_AGENTS_HOME: tamperHome },
      version: "2.0.0",
      expectedSha256: validSha,
      fetchFn: async () => new Response(Buffer.from("tampered-payload"), { status: 200 }),
    });
    assert.equal(tamperRes.ok, false);
    assert.match(tamperRes.reason, /sha256 mismatch/i);
    assert.equal(
      resolveDeckDaemonBinary("linux", "x64", { MAGPIE_AGENTS_HOME: tamperHome }, { version: "2.0.0" }),
      null,
    );

    const cleanHome = join(tmpRoot, "clean-home");
    let fetchCalls = 0;
    const dlRes = await ensureDeckDaemonBinary({
      platform: "linux",
      arch: "x64",
      env: { MAGPIE_AGENTS_HOME: cleanHome },
      version: "2.0.0",
      expectedSha256: validSha,
      fetchFn: async (url) => {
        fetchCalls += 1;
        assert.ok(url.endsWith("/v2.0.0/magpie-deckd-linux-x64"), `Unexpected asset URL: ${url}`);
        return new Response(validBytes, { status: 200 });
      },
    });
    assert.equal(dlRes.ok, true);
    assert.equal(dlRes.source, "downloaded");
    assert.equal(fetchCalls, 1);
    assert.equal(verifySha256(dlRes.path, validSha).ok, true);

    const cachedRes = await ensureDeckDaemonBinary({
      platform: "linux",
      arch: "x64",
      env: { MAGPIE_AGENTS_HOME: cleanHome },
      version: "2.0.0",
      expectedSha256: validSha,
      fetchFn: async () => {
        throw new Error("Should reuse cache without fetching");
      },
    });
    assert.equal(cachedRes.ok, true);
    assert.equal(cachedRes.source, "cache");
    assert.equal(cachedRes.path, dlRes.path);
  } finally {
    rmSync(tmpRoot, { recursive: true, force: true });
  }
});
