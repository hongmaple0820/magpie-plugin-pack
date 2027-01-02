import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { matchProcessName, AGENTS } from "../lib/agents.mjs";
import { clientOf } from "../lib/clients.mjs";
import { listSessions } from "../lib/sessions.mjs";
import { createMessaging } from "../lib/messaging.mjs";
import { pendingAsksWithKestrel } from "../lib/channel.mjs";
import {
  answerKestrelAsk,
  discoverKestrelConfig,
  fetchKestrelAsks,
  fetchKestrelSessions,
  fetchKestrelUsage,
  resetKestrelBridgeCache,
} from "../lib/kestrel-bridge.mjs";

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8"))); }
      catch { resolve(null); }
    });
  });
}

describe("kestrel-bridge", () => {
  let tmpHome;
  let server;
  let port;
  let savedEnv;
  const recorded = { approvals: [], questions: [], chats: [] };

  beforeEach(async () => {
    resetKestrelBridgeCache();
    recorded.approvals = [];
    recorded.questions = [];
    recorded.chats = [];
    tmpHome = mkdtempSync(join(tmpdir(), "magpie-kestrel-test-"));
    savedEnv = {
      MAGPIE_AGENTS_HOME: process.env.MAGPIE_AGENTS_HOME,
      MAGPIE_KESTREL_URL: process.env.MAGPIE_KESTREL_URL,
      MAGPIE_KESTREL_TOKEN: process.env.MAGPIE_KESTREL_TOKEN,
      MAGPIE_HUD_SESSIONS_CACHE: process.env.MAGPIE_HUD_SESSIONS_CACHE,
    };
    process.env.MAGPIE_AGENTS_HOME = tmpHome;
    process.env.MAGPIE_HUD_SESSIONS_CACHE = join(tmpHome, "sessions-cache.json");
    delete process.env.MAGPIE_KESTREL_URL;
    delete process.env.MAGPIE_KESTREL_TOKEN;

    const recentTs = Date.now() - 5000;
    server = http.createServer(async (req, res) => {
      const auth = req.headers.authorization || "";
      if (auth !== "Bearer test-secret-tok") {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: false, error: "unauthorized" }));
        return;
      }
      const url = new URL(req.url || "/", "http://127.0.0.1");
      res.setHeader("Content-Type", "application/json");
      if (req.method === "GET" && url.pathname === "/api/brain/sessions") {
        res.end(JSON.stringify({
          ok: true,
          sessions: [
            {
              sessionId: "ks-run-1",
              title: "Refactor gateway auth",
              workspaceId: "ws-main",
              providerId: "deepseek",
              model: "deepseek-chat",
              archived: false,
              createdAt: recentTs - 10_000,
              updatedAt: recentTs,
            },
            {
              sessionId: "ks-wait-2",
              title: "Wait for approval",
              workspaceId: "ws-ops",
              archived: false,
              createdAt: recentTs - 10_000,
              updatedAt: recentTs + 1000,
            },
            {
              sessionId: "ks-arch-3",
              title: "Archived session",
              archived: true,
              createdAt: recentTs - 20_000,
              updatedAt: recentTs - 15_000,
            },
          ],
        }));
        return;
      }
      if (req.method === "GET" && url.pathname === "/api/brain/sessions/active") {
        res.end(JSON.stringify({ ok: true, activeSessionIds: ["ks-run-1"], activeGroupIds: [], runs: [] }));
        return;
      }
      if (req.method === "GET" && url.pathname === "/api/brain/approvals") {
        res.end(JSON.stringify({
          ok: true,
          approvals: [
            {
              id: "ap-99",
              sessionId: "ks-wait-2",
              toolName: "proc_exec",
              summary: "rm -rf /tmp/build-cache",
              riskLevel: "high",
              source: "agent",
              createdAt: 1700000201000,
            },
          ],
        }));
        return;
      }
      if (req.method === "POST" && url.pathname === "/api/brain/approvals/ap-99") {
        const body = await readBody(req);
        recorded.approvals.push(body);
        res.end(JSON.stringify({ ok: true }));
        return;
      }
      if (req.method === "GET" && url.pathname === "/api/brain/questions") {
        res.end(JSON.stringify({
          ok: true,
          questions: [
            {
              id: "q-7",
              sessionId: "ks-run-1",
              question: "Proceed with schema migration?",
              options: ["Yes", "Skip"],
              multiSelect: false,
              createdAt: 1700000202000,
            },
          ],
        }));
        return;
      }
      if (req.method === "POST" && url.pathname === "/api/brain/questions/q-7") {
        const body = await readBody(req);
        recorded.questions.push(body);
        res.end(JSON.stringify({ ok: true }));
        return;
      }
      if (req.method === "POST" && url.pathname === "/api/brain/chat") {
        const body = await readBody(req);
        recorded.chats.push(body);
        res.end(JSON.stringify({ ok: true, runId: "run-123", sessionId: body.sessionId, reply: "Roger from Kestrel" }));
        return;
      }
      if (req.method === "GET" && url.pathname === "/api/brain/usage") {
        res.end(JSON.stringify({
          ok: true,
          usage: {
            todayPromptTokens: 1200,
            todayCompletionTokens: 300,
            todayTotalTokens: 1500,
            todayCostUsd: 0.0025,
            todayCalls: 4,
            recent: [],
          },
        }));
        return;
      }
      res.writeHead(404);
      res.end(JSON.stringify({ ok: false, error: "not_found" }));
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    port = server.address().port;
  });

  afterEach(async () => {
    await new Promise((resolve) => server.close(resolve));
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    try { rmSync(tmpHome, { recursive: true, force: true }); } catch { /* ignore */ }
  });

  function writeKestrelHome() {
    const dir = join(tmpHome, ".kestrel");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "config.json"), JSON.stringify({ host: "127.0.0.1", port }));
    writeFileSync(join(dir, "auth-token"), "test-secret-tok\n");
  }

  it("registers kestrel in agents and clients registries", () => {
    assert.equal(matchProcessName("kestrel-server.exe"), "kestrel");
    assert.equal(matchProcessName("kestrel"), "kestrel");
    assert.equal(matchProcessName("kestrel-desktop.exe"), "kestrel");
    assert.ok(AGENTS.kestrel);
    const meta = clientOf("kestrel");
    assert.equal(meta?.badge, "evidence");
    assert.equal(meta?.verified, true);
  });

  it("degrades cleanly when kestrel is not configured in isolated HOME", async () => {
    assert.equal(discoverKestrelConfig(process.env), null);
    assert.deepEqual(await fetchKestrelSessions(), []);
    assert.deepEqual(await fetchKestrelAsks(), []);
    assert.equal(await fetchKestrelUsage(), null);
  });

  it("lists kestrel sessions with verified events contract via listSessions()", async () => {
    writeKestrelHome();
    const res = await listSessions();
    const ksRows = res.sessions.filter((s) => s.client === "kestrel");
    assert.equal(ksRows.length, 2, "archived session should be skipped");
    const runRow = ksRows.find((s) => s.id === "ks-run-1");
    const waitRow = ksRows.find((s) => s.id === "ks-wait-2");
    assert.equal(runRow.state, "running");
    assert.equal(runRow.phase, "working");
    assert.equal(runRow.source.kind, "events");
    assert.equal(runRow.source.verified, true);
    assert.equal(waitRow.state, "waiting");
    assert.equal(waitRow.pending, true);
  });

  it("merges and answers kestrel approvals and questions", async () => {
    writeKestrelHome();
    const asks = await pendingAsksWithKestrel(join(tmpHome, "channel"));
    assert.equal(asks.length, 2);
    const ap = asks.find((a) => a.id === "kestrel_ap_ap-99");
    const q = asks.find((a) => a.id === "kestrel_q_q-7");
    assert.equal(ap.host, "kestrel");
    assert.equal(ap.risk.level, "critical");
    assert.equal(ap.risk.allowAlwaysBlocked, true);
    assert.equal(q.kind, "question");

    const apRes = await answerKestrelAsk(ap.id, "allowed-once");
    assert.equal(apRes.ok, true);
    assert.deepEqual(recorded.approvals, [{ approved: true, rememberTool: false }]);

    const qRes = await answerKestrelAsk(q.id, { answers: [{ id: "q-7", selected: ["Yes"] }] });
    assert.equal(qRes.ok, true);
    assert.deepEqual(recorded.questions, [{ answer: "Yes", selectedOptions: ["Yes"] }]);
  });

  it("delivers direct messages to kestrel sessions via messaging.send()", async () => {
    writeKestrelHome();
    const listing = await listSessions();
    const messaging = createMessaging();
    const sent = await messaging.send(
      { to: "ks-run-1", text: "Check build status", human: true },
      { allSessions: listing.sessions },
    );
    assert.equal(sent.state, "done");
    assert.equal(sent.answer, "Roger from Kestrel");
    assert.equal(recorded.chats.length, 1);
    assert.equal(recorded.chats[0].sessionId, "ks-run-1");
  });

  it("fetches normalized usage summary", async () => {
    writeKestrelHome();
    const usage = await fetchKestrelUsage();
    assert.equal(usage.totalTokens, 1500);
    assert.equal(usage.inputTokens, 1200);
    assert.equal(usage.outputTokens, 300);
    assert.equal(usage.calls, 4);
  });

  it("enforces http/https protocol validation on MAGPIE_KESTREL_URL", () => {
    writeKestrelHome();
    const mk = (proto, rest) => `${proto}:${rest}`;
    for (const bad of [
      mk("file", "///etc/passwd"),
      mk("ftp", "//127.0.0.1:3333"),
      mk("javascript", "alert(1)"),
      mk("ws", "//127.0.0.1:3333"),
      "not-a-valid-url",
    ]) {
      assert.equal(
        discoverKestrelConfig({ ...process.env, MAGPIE_KESTREL_URL: bad }),
        null,
        `must reject invalid MAGPIE_KESTREL_URL: ${bad}`,
      );
    }

    const okHttp = discoverKestrelConfig({
      ...process.env,
      MAGPIE_KESTREL_URL: `  ${mk("http", `//127.0.0.1:${port}///`)}  `,
      MAGPIE_KESTREL_TOKEN: " env-tok ",
    });
    assert.deepEqual(okHttp, {
      home: null,
      baseUrl: mk("http", `//127.0.0.1:${port}`),
      token: "env-tok",
      source: "env",
    });

    const okHttps = discoverKestrelConfig({
      ...process.env,
      MAGPIE_KESTREL_URL: mk("https", "//127.0.0.1:8443/"),
    });
    assert.equal(okHttps?.baseUrl, mk("https", "//127.0.0.1:8443"));
    assert.equal(okHttps?.source, "env");
  });

  it("guards channelWatcher in pageservice.mjs against overlapping polls", () => {
    const pageServicePath = join(dirname(fileURLToPath(import.meta.url)), "..", "lib", "pageservice.mjs");
    const src = readFileSync(pageServicePath, "utf8");
    assert.match(src, /let channelPolling = false;/);
    assert.match(src, /if \(!sseClients\.size \|\| channelPolling\) return;/);
    assert.match(src, /channelPolling = true;/);
    assert.match(src, /finally\s*\{\s*channelPolling = false;\s*\}/);
  });
});
