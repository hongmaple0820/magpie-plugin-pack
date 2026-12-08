import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  isBridgeTransportError,
  isPidAlive,
  probeDeckBridge,
} from "../lib/deck-bridge.mjs";
import { desktopStatus } from "../lib/desktop.mjs";
import { stopPageServices } from "../lib/pageservice.mjs";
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
