import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const home = mkdtempSync(join(tmpdir(), "hud-host-parity-"));
process.env.MAGPIE_AGENTS_HOME = home;
process.env.MAGPIE_HUD_SESSIONS_CACHE = join(home, ".magpie-hud", "sessions-cache.json");

// 1. 宿主 magpie 动态配置：applied.json + wsl.json
mkdirSync(join(home, ".config", "magpie"), { recursive: true });
writeFileSync(
  join(home, ".config", "magpie", "applied.json"),
  JSON.stringify({
    "claude@wsl:Ubuntu-24.04": { at: new Date().toISOString(), fields: { model: "auto/deepseek" } },
    "future-host-agent": { at: new Date().toISOString(), fields: { model: "auto/test" } },
  }),
);
writeFileSync(
  join(home, ".config", "magpie", "wsl.json"),
  JSON.stringify({
    "Ubuntu-24.04": {
      name: "Ubuntu-24.04",
      home: "/home/dev",
      root: "\\\\wsl.localhost\\Ubuntu-24.04",
      has: { "bin:hermes": true, "dir:.hermes": true },
    },
  }),
);

// 2. 多 Agent 会话夹具
// Gemini CLI (chats + logs fallback)
mkdirSync(join(home, ".gemini", "tmp", "demo-proj", "chats"), { recursive: true });
writeFileSync(join(home, ".gemini", "tmp", "demo-proj", ".project_root"), "/work/demo-proj");
writeFileSync(
  join(home, ".gemini", "tmp", "demo-proj", "chats", "session-g1.json"),
  JSON.stringify({
    sessionId: "g1",
    lastUpdated: new Date().toISOString(),
    messages: [{ type: "user", content: "Inspect gemini parser" }],
  }),
);

// Qwen Code
mkdirSync(join(home, ".qwen", "projects", "e--demo", "chats"), { recursive: true });
writeFileSync(
  join(home, ".qwen", "projects", "e--demo", "chats", "q1.jsonl"),
  JSON.stringify({
    type: "user",
    cwd: "E:\\demo",
    message: { role: "user", parts: [{ text: "Fix qwen build" }] },
  }) + "\n",
);

// WorkBuddy AI (with <system-reminder> stripping + meta.json)
mkdirSync(join(home, ".workbuddy-ai", "projects", "p1"), { recursive: true });
writeFileSync(
  join(home, ".workbuddy-ai", "projects", "p1", "wb1.jsonl"),
  JSON.stringify({
    type: "message",
    role: "user",
    content: [
      {
        type: "input_text",
        text: "<system-reminder data-role=\"user-context\">Workspace Folder: E:\\proj\\wb</system-reminder>\nBuild landing page",
      },
    ],
  }) + "\n",
);

// Cline v4
mkdirSync(join(home, ".cline", "data", "sessions", "c4-1"), { recursive: true });
writeFileSync(
  join(home, ".cline", "data", "sessions", "c4-1", "c4-1.json"),
  JSON.stringify({ title: "Refactor Cline hooks", cwd: "/repo/cline", updatedAt: Date.now() }),
);

// OpenClaw
mkdirSync(join(home, ".openclaw", "agents", "main", "sessions"), { recursive: true });
writeFileSync(
  join(home, ".openclaw", "agents", "main", "sessions", "oc1.jsonl"),
  JSON.stringify({ type: "user", cwd: "/repo/claw", content: "Deploy claw worker" }) + "\n",
);

// Qoder + Kimi + Pi + Droid + Copilot
mkdirSync(join(home, ".qoder", "projects", "qp"), { recursive: true });
writeFileSync(
  join(home, ".qoder", "projects", "qp", "qd1.jsonl"),
  JSON.stringify({ type: "user", cwd: "/repo/qoder", message: { role: "user", content: "Add Qoder test" } }) + "\n",
);
mkdirSync(join(home, ".kimi", "sessions", "ks1"), { recursive: true });
writeFileSync(
  join(home, ".kimi", "sessions", "ks1", "context.jsonl"),
  JSON.stringify({ role: "user", content: "Summarize Kimi diff" }) + "\n",
);
mkdirSync(join(home, ".pi", "agent", "sessions", "proj"), { recursive: true });
writeFileSync(
  join(home, ".pi", "agent", "sessions", "proj", "pi1.jsonl"),
  JSON.stringify({ type: "message", message: { role: "user", content: "Run pi check" } }) + "\n",
);

// OpenCode / MiMo Code / ZCode SQLite (if node:sqlite is available in this Node)
let hasSqlite = false;
try {
  const { DatabaseSync } = await import("node:sqlite");
  hasSqlite = true;
  for (const [rel, sid, title, dir] of [
    [".local/share/opencode/opencode.db", "ses_oc1", "OpenCode SQLite task", "/repo/opencode"],
    [".local/share/mimocode/mimocode.db", "ses_mm1", "MiMo SQLite task", "/repo/mimo"],
    [".zcode/cli/db/db.sqlite", "sess_zc1", "ZCode SQLite task", "/repo/zcode"],
  ]) {
    const dbPath = join(home, rel);
    mkdirSync(join(dbPath, ".."), { recursive: true });
    const db = new DatabaseSync(dbPath);
    db.exec("CREATE TABLE session (id TEXT, parent_id TEXT, directory TEXT, title TEXT, time_updated INTEGER, time_archived INTEGER)");
    db.prepare("INSERT INTO session VALUES (?, NULL, ?, ?, ?, NULL)").run(sid, dir, title, Date.now());
    db.close();
  }
} catch { /* Node <22.5 skips sqlite check gracefully */ }

const { AGENTS, detectAgents, agentName } = await import("../lib/agents.mjs");
const { CLIENTS } = await import("../lib/clients.mjs");
const { listSessions } = await import("../lib/sessions.mjs");

test("agent registry matches full host magpie catalog (>= 95 agents)", () => {
  const keys = Object.keys(AGENTS);
  assert.ok(keys.length >= 95, `expected >= 95 host agents, got ${keys.length}`);
  for (const id of [
    "claude", "codex", "dsh", "gemini", "antigravity", "agy", "opencode", "mimocode",
    "qwen", "workbuddy", "workbuddy-ai", "codebuddy", "zcode", "grok", "openclaw",
    "astrbot", "jcode", "t3code", "cherrystudio", "vscode", "hermes", "pi", "omp",
    "goose", "droid", "cline", "qoder", "qoder-cn", "trae", "devin", "claude#mem",
  ]) {
    assert.ok(AGENTS[id], `missing host agent ${id}`);
  }
});

test("detectAgents dynamically syncs host magpie applied.json & wsl.json", () => {
  const list = detectAgents();
  const byId = new Map(list.map((a) => [a.id, a]));
  assert.equal(byId.get("claude@wsl:Ubuntu-24.04")?.installed, true);
  assert.equal(byId.get("claude@wsl:Ubuntu-24.04")?.hostSynced, true);
  assert.equal(byId.get("claude@wsl:Ubuntu-24.04")?.name, "Claude Code · WSL Ubuntu-24.04");
  assert.equal(byId.get("hermes@wsl:Ubuntu-24.04")?.installed, true);
  assert.equal(byId.get("hermes@wsl:Ubuntu-24.04")?.name, "Hermes Agent · WSL Ubuntu-24.04");
  assert.equal(byId.get("future-host-agent")?.installed, true);
  assert.equal(agentName("claude@wsl:Ubuntu-24.04"), "Claude Code · WSL Ubuntu-24.04");
});

test("listSessions scans multi-agent fixtures and strictly preserves honesty invariants", async () => {
  const res = await listSessions();
  const byClient = new Map();
  for (const s of res.sessions) {
    byClient.set(s.client, s);
    // 严格遵守 honesty.mjs 契约
    assert.ok(s.source?.kind, `${s.id} must have source.kind`);
    if (s.source.kind === "mtime") {
      assert.equal(s.phase, "unknown", `${s.id} mtime row must have phase=unknown`);
      assert.equal(s.unknown?.reason, "no-truth-source", `${s.id} mtime row must have reason=no-truth-source`);
    }
    assert.ok(CLIENTS[s.client], `${s.client} must be registered in CLIENTS`);
  }

  assert.equal(byClient.get("gemini")?.title, "Inspect gemini parser");
  assert.equal(byClient.get("gemini")?.project, "/work/demo-proj");
  assert.equal(byClient.get("qwen")?.title, "Fix qwen build");
  assert.equal(byClient.get("workbuddy-ai")?.title, "Build landing page");
  assert.equal(byClient.get("workbuddy-ai")?.project, "E:\\proj\\wb");
  assert.equal(byClient.get("cline")?.title, "Refactor Cline hooks");
  assert.equal(byClient.get("openclaw")?.title, "Deploy claw worker");
  assert.equal(byClient.get("qoder")?.title, "Add Qoder test");
  assert.equal(byClient.get("kimi")?.title, "Summarize Kimi diff");
  assert.equal(byClient.get("pi")?.title, "Run pi check");

  if (hasSqlite) {
    assert.equal(byClient.get("opencode")?.title, "OpenCode SQLite task");
    assert.equal(byClient.get("mimocode")?.title, "MiMo SQLite task");
    assert.equal(byClient.get("zcode")?.title, "ZCode SQLite task");
  }
});

process.on("exit", () => rmSync(home, { recursive: true, force: true }));
