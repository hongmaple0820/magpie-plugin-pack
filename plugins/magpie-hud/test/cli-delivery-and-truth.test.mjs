import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const home = mkdtempSync(join(tmpdir(), "hud-cli-truth-"));
process.env.MAGPIE_AGENTS_HOME = home;
process.env.MAGPIE_HUD_SESSIONS_CACHE = join(home, ".magpie-hud", "sessions-cache.json");

// 创建一个跨平台的伪 CLI 脚本（模拟 opencode / qwen / gemini JSON 返回）
const fakeCli = join(home, "fake-agent-cli.mjs");
writeFileSync(
  fakeCli,
  `
const args = process.argv.slice(2);
const isOpenCode = args[0] === "run";
if (isOpenCode) {
  console.log(JSON.stringify({ type: "text", sessionID: "ses_live_42", part: { text: "OpenCode ack: " + args[args.length - 1] } }));
} else {
  const pIdx = args.indexOf("-p");
  const prompt = pIdx >= 0 ? args[pIdx + 1] : args[args.length - 1];
  console.log(JSON.stringify({ session_id: "sid_cli_99", response: "CLI ack: " + prompt }));
}
`,
);

process.env.MAGPIE_AGENTS_OPENCODE_CMD = `node ${fakeCli}`;
process.env.MAGPIE_AGENTS_QWEN_CMD = `node ${fakeCli}`;
process.env.MAGPIE_AGENTS_GEMINI_CMD = `node ${fakeCli}`;

// 1. Gemini CLI 结构化会话（三种事件真值：working / waiting / idle）
const gChats = join(home, ".gemini", "tmp", "proj-g", "chats");
mkdirSync(gChats, { recursive: true });
writeFileSync(join(home, ".gemini", "tmp", "proj-g", ".project_root"), home);
writeFileSync(
  join(gChats, "session-idle.json"),
  JSON.stringify({
    sessionId: "g-idle",
    lastUpdated: new Date().toISOString(),
    messages: [
      { type: "user", content: "Explain event truth" },
      { type: "gemini", content: "Done." },
    ],
  }),
);
writeFileSync(
  join(gChats, "session-wait.json"),
  JSON.stringify({
    sessionId: "g-wait",
    lastUpdated: new Date().toISOString(),
    messages: [
      { type: "user", content: "Run deploy" },
      { type: "gemini", content: "", toolCalls: [{ name: "shell", status: "awaiting_approval", description: "rm -rf dist" }] },
    ],
  }),
);

// 2. Qwen Code JSONL（working + idle）
const qChats = join(home, ".qwen", "projects", "proj-q", "chats");
mkdirSync(qChats, { recursive: true });
writeFileSync(
  join(qChats, "q-working.jsonl"),
  JSON.stringify({ type: "user", cwd: home, message: { role: "user", parts: [{ text: "Fix build" }] } }) + "\n",
);
writeFileSync(
  join(qChats, "q-idle.jsonl"),
  [
    JSON.stringify({ type: "user", cwd: home, message: { role: "user", parts: [{ text: "Audit logs" }] } }),
    JSON.stringify({ type: "assistant", cwd: home, message: { role: "assistant", parts: [{ text: "All clean." }] } }),
  ].join("\n") + "\n",
);

// 3. OpenCode SQLite（含 message + part 表事件真值）
let hasSqlite = false;
try {
  const { DatabaseSync } = await import("node:sqlite");
  hasSqlite = true;
  const dbPath = join(home, ".local", "share", "opencode", "opencode.db");
  mkdirSync(join(dbPath, ".."), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE session (id TEXT, parent_id TEXT, directory TEXT, title TEXT, time_updated INTEGER, time_archived INTEGER);
    CREATE TABLE message (id TEXT, session_id TEXT, time_created INTEGER, time_updated INTEGER, data TEXT);
    CREATE TABLE part (id TEXT, message_id TEXT, session_id TEXT, time_created INTEGER, time_updated INTEGER, data TEXT);
  `);
  const now = Date.now();
  db.prepare("INSERT INTO session VALUES (?, NULL, ?, ?, ?, NULL)").run("ses_oc_done", home, "Done task", now);
  db.prepare("INSERT INTO message VALUES (?, ?, ?, ?, ?)").run(
    "m1",
    "ses_oc_done",
    now,
    now,
    JSON.stringify({ role: "assistant", time: { created: now, completed: now }, finish: "stop" }),
  );
  db.prepare("INSERT INTO session VALUES (?, NULL, ?, ?, ?, NULL)").run("ses_oc_run", home, "Running task", now);
  db.prepare("INSERT INTO message VALUES (?, ?, ?, ?, ?)").run(
    "m2",
    "ses_oc_run",
    now,
    now,
    JSON.stringify({ role: "assistant", time: { created: now } }),
  );
  db.prepare("INSERT INTO part VALUES (?, ?, ?, ?, ?, ?)").run(
    "p2",
    "m2",
    "ses_oc_run",
    now,
    now,
    JSON.stringify({ type: "tool", state: { status: "running" } }),
  );
  db.close();
} catch { /* Node <22.5 */ }

const { listSessions } = await import("../lib/sessions.mjs");
const { createMessaging } = await import("../lib/messaging.mjs");
const { desktopBinary } = await import("../lib/desktop.mjs");

async function waitForDone(messaging, msgId, timeoutMs = 4000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const res = messaging.get(msgId);
    if (res.state === "done" || res.state === "refused") return res;
    await new Promise((r) => setTimeout(r, 40));
  }
  return messaging.get(msgId);
}

test("event truth folds Gemini, Qwen, and OpenCode sessions with verified evidence", async () => {
  const listing = await listSessions();
  const byId = new Map(listing.sessions.map((s) => [s.id, s]));

  const gIdle = byId.get("gemini:g-idle");
  assert.equal(gIdle?.phase, "idle");
  assert.equal(gIdle?.source?.kind, "transcript");
  assert.equal(gIdle?.source?.verified, true);
  assert.equal(gIdle?.reachable, true);

  const gWait = byId.get("gemini:g-wait");
  assert.equal(gWait?.phase, "waiting");
  assert.equal(gWait?.state, "running");
  assert.equal(gWait?.pending?.kind, "approval");

  const qWork = byId.get("qwen:q-working");
  assert.equal(qWork?.phase, "working");
  assert.equal(qWork?.state, "running");
  assert.equal(qWork?.source?.kind, "transcript");

  const qIdle = byId.get("qwen:q-idle");
  assert.equal(qIdle?.phase, "idle");
  assert.equal(qIdle?.state, "idle");

  if (hasSqlite) {
    const ocDone = byId.get("opencode:ses_oc_done");
    assert.equal(ocDone?.phase, "idle");
    assert.equal(ocDone?.source?.kind, "events");
    assert.equal(ocDone?.source?.verified, true);

    const ocRun = byId.get("opencode:ses_oc_run");
    assert.equal(ocRun?.phase, "working");
    assert.equal(ocRun?.state, "running");
    assert.equal(ocRun?.source?.rule, "opencode:tool-running");
  }
});

test("send_message and start_session deliver to Qwen and OpenCode and collect answers", async () => {
  const listing = await listSessions();
  const messaging = createMessaging();

  // Send to existing Qwen session
  const sent = await messaging.send(
    { to: "qwen:q-idle", text: "Ping qwen", human: true },
    { allSessions: listing.sessions },
  );
  assert.equal(sent.state, "started");
  const got = await waitForDone(messaging, sent.id);
  assert.equal(got.state, "done");
  assert.match(got.answer, /CLI ack:.*Ping qwen/s);

  // Start new OpenCode session
  const started = await messaging.start(
    { client: "opencode", folder: "", text: "Hello opencode" },
    { allSessions: listing.sessions },
  );
  assert.equal(started.state, "started");
  const gotStart = await waitForDone(messaging, started.id);
  assert.equal(gotStart.state, "done");
  assert.match(gotStart.answer, /OpenCode ack: Hello opencode/);
});

test("desktopBinary never selects Windows .exe on macOS or Linux", () => {
  const macBin = desktopBinary("darwin", "arm64");
  assert.ok(macBin === null || !macBin.endsWith(".exe"), "macOS 不应选中 .exe: " + macBin);
  const linuxBin = desktopBinary("linux", "x64");
  assert.ok(linuxBin === null || !linuxBin.endsWith(".exe"), "Linux 不应选中 .exe: " + linuxBin);
});

process.on("exit", () => {
  delete process.env.MAGPIE_AGENTS_OPENCODE_CMD;
  delete process.env.MAGPIE_AGENTS_QWEN_CMD;
  delete process.env.MAGPIE_AGENTS_GEMINI_CMD;
  rmSync(home, { recursive: true, force: true });
});
