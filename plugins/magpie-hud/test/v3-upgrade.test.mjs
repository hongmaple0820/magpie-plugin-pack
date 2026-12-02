import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const home = mkdtempSync(join(tmpdir(), "hud-v3-"));
const chDir = join(home, "channel");
process.env.MAGPIE_AGENTS_HOME = home;
process.env.MAGPIE_HUD_CHANNEL = chDir;

const { AGENTS, detectAgents } = await import("../lib/agents.mjs");
const { readSettings, writeSettings, sanitize } = await import("../lib/settings.mjs");
const { claudeHookStatus, installClaudeHooks, uninstallClaudeHooks } = await import("../lib/claude-hooks.mjs");
const { autoConnectAll, channelsOverview, openCodeHookStatus, uninstallOpenCodeObserver } = await import("../lib/channel-auto.mjs");
const { createTestAsk, pendingAsks, answerAsk } = await import("../lib/channel.mjs");

test("agents catalog aligns with latest Magpie additions (bub / pi-desktop / orca)", () => {
  assert.ok(AGENTS.bub, "bub registered");
  assert.ok(AGENTS["pi-desktop"], "pi-desktop registered");
  assert.ok(AGENTS.orca, "orca registered");
  assert.ok(Object.keys(AGENTS).length >= 105, "full host-aligned catalog");
  const list = detectAgents();
  assert.ok(Array.isArray(list) && list.length >= 105);
});

test("v3 settings sanitize and merge nested notifications / sound / pet", () => {
  const s = sanitize({
    hudMode: "notch",
    notchWidth: 999,
    hudMaxEngines: 1,
    notifications: { onApproval: false, dndStart: "23:00", dndEnd: "bad" },
    sound: { preset: "cyber", volume: 5 },
    pet: { skin: "ink", size: "lg", x: 1200, y: 800 },
  });
  assert.equal(s.hudMode, "notch");
  assert.equal(s.notchWidth, 360);
  assert.equal(s.hudMaxEngines, 2);
  assert.equal(s.notifications.onApproval, false);
  assert.equal(s.notifications.dndStart, "23:00");
  assert.equal(s.notifications.dndEnd, "");
  assert.equal(s.sound.preset, "cyber");
  assert.equal(s.sound.volume, 1);
  assert.equal(s.pet.skin, "ink");
  assert.equal(s.pet.size, "lg");

  writeSettings({ pet: { skin: "pixel" } });
  writeSettings({ pet: { size: "sm" } });
  const after = readSettings();
  assert.equal(after.pet.skin, "pixel", "nested pet.skin preserved across partial patch");
  assert.equal(after.pet.size, "sm");
});

test("Claude hooks install, preserve existing user settings, and cleanly uninstall", () => {
  const claudeDir = join(home, ".claude");
  mkdirSync(claudeDir, { recursive: true });
  writeFileSync(join(claudeDir, "settings.json"), JSON.stringify({ model: "custom-model", hooks: { Stop: [{ matcher: "keep", hooks: [{ type: "command", command: "echo keep" }] }] } }));

  const before = claudeHookStatus(process.env, chDir);
  assert.equal(before.installed, false);

  const inst = installClaudeHooks(chDir, process.env);
  assert.equal(inst.ok, true);
  assert.equal(inst.status.installed, true);
  assert.equal(inst.status.managedCount, 3);

  const raw = JSON.parse(readFileSync(join(claudeDir, "settings.json"), "utf8"));
  assert.equal(raw.model, "custom-model", "user settings preserved");
  assert.equal(raw.hooks.Stop.length, 2, "existing user Stop hook preserved");

  const uninst = uninstallClaudeHooks(process.env, chDir);
  assert.equal(uninst.ok, true);
  assert.equal(uninst.status.installed, false);
  const rawAfter = JSON.parse(readFileSync(join(claudeDir, "settings.json"), "utf8"));
  assert.equal(rawAfter.hooks.Stop.length, 1, "only user Stop hook remains");
});

test("sandbox test ask card supports approval (allowed-always) & question roundtrip with auto-cleanup", () => {
  const created = createTestAsk("approval", chDir);
  assert.equal(created.ok, true);
  assert.ok(pendingAsks(chDir).some((a) => a.id === created.id));

  const ans = answerAsk(created.id, "allowed-always", chDir);
  assert.equal(ans.ok, true);
  assert.ok(!pendingAsks(chDir).some((a) => a.id === created.id), "test approval self-cleans after answer");

  const q = createTestAsk("question", chDir);
  assert.equal(q.ok, true);
  const qAns = answerAsk(q.id, { answers: [{ id: "q1", selected: ["继续执行单元测试"] }] }, chDir);
  assert.equal(qAns.ok, true);
  assert.ok(!pendingAsks(chDir).some((a) => a.id === q.id), "test question self-cleans after answer");
});

test("autoConnectAll connects installed hook-capable clients without touching uninstalled ones", () => {
  const ocDir = join(home, ".config", "opencode");
  mkdirSync(ocDir, { recursive: true });
  const res = autoConnectAll(chDir, process.env);
  assert.equal(res.ok, true);
  assert.equal(openCodeHookStatus(process.env).installed, true, "OpenCode observer auto-installed when ~/.config/opencode exists");
  assert.equal(claudeHookStatus(process.env, chDir).installed, true, "Claude hooks auto-installed when ~/.claude exists");
  const ov = channelsOverview(process.env, chDir);
  assert.ok(ov.hooked.length === 3 && ov.nativeDirect.length >= 4);
  uninstallOpenCodeObserver(process.env);
  assert.equal(openCodeHookStatus(process.env).installed, false);
});

process.on("exit", () => rmSync(home, { recursive: true, force: true }));
