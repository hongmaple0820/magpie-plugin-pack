// Claude Code Hooks 一键安装/卸载与状态诊断模块。
//
// 原理：
//   1. 将轻量的跨平台 Node 桥接脚本写入 `<channelRoot>/claude-hook.mjs`；
//   2. 在 `~/.claude/settings.json` 的 `hooks` 下安全追加托管条目（绝不覆盖用户已有其他 hooks），
//      监听 `Notification`（等待输入/权限通知）与 `Stop`（回合完成），写入统一通道目录；
//   3. 卸载时精确移除带 `magpie-hud-claude-hook` 标识的条目并删除桥接脚本。
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import { channelRoot } from "./channel.mjs";

const MARKER = "magpie-hud-claude-hook";

function claudeHome(env = process.env) {
  return join(env.MAGPIE_AGENTS_HOME || homedir(), ".claude");
}

function claudeSettingsPath(env = process.env) {
  return join(claudeHome(env), "settings.json");
}

function hookScriptPath(root = channelRoot()) {
  return join(root, "claude-hook.mjs");
}

function buildHookScript(root) {
  const rootJson = JSON.stringify(root);
  return `// ${MARKER}: Claude Code → 鹊楼通道事件桥（由 magpie-hud 自动托管）
import { appendFileSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = ${rootJson};
const eventName = process.argv[2] || "Notification";

let raw = "";
for await (const chunk of process.stdin) raw += chunk;
let payload = {};
try { payload = JSON.parse(raw || "{}"); } catch {}

const now = Date.now();
const sid = String(payload.session_id || payload.sessionId || "claude");
const cwd = String(payload.cwd || "");

function writeAtomic(file, obj) {
  mkdirSync(join(ROOT, "sessions"), { recursive: true });
  mkdirSync(join(ROOT, "asks"), { recursive: true });
  const tmp = file + "." + process.pid + ".tmp";
  writeFileSync(tmp, JSON.stringify(obj));
  renameSync(tmp, file);
}

try {
  // 更新签到心跳
  writeAtomic(join(ROOT, "sessions", "claude_" + sid.replace(/[^a-zA-Z0-9._-]/g, "_") + ".json"), {
    id: "claude:" + sid,
    at: now,
    host: "claude",
    cwd,
    event: eventName,
  });

  // 写入统一活动日志
  appendFileSync(join(ROOT, "activity.jsonl"), JSON.stringify({
    at: now,
    host: "claude",
    sessionId: "claude:" + sid,
    kind: eventName.toLowerCase(),
    message: String(payload.message || payload.title || eventName),
    cwd,
  }) + "\\n");

  // 若是权限/提问类通知，在通道中登记可交互提示
  if (eventName === "PermissionRequest") {
    const id = "ask_cc" + now.toString(36) + Math.random().toString(36).slice(2, 6);
    writeAtomic(join(ROOT, "asks", id + ".json"), {
      id,
      kind: "approval",
      sessionId: "claude:" + sid,
      host: "claude",
      at: now,
      toolName: String(payload.tool_name || payload.toolName || "Claude Tool"),
      reason: String(payload.message || "Claude Code 请求工具权限"),
      displayReason: { zh: String(payload.message || "Claude Code 请求执行工具"), en: String(payload.message || "Claude Code permission request") },
      arguments: payload.tool_input ? JSON.stringify(payload.tool_input).slice(0, 600) : "",
    });
  }
} catch { /* never block Claude Code */ }
`;
}

function readJsonObj(file) {
  try {
    if (!existsSync(file)) return {};
    const j = JSON.parse(readFileSync(file, "utf8"));
    return j && typeof j === "object" && !Array.isArray(j) ? j : {};
  } catch {
    return {};
  }
}

function writeJsonAtomic(file, obj) {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(obj, null, 2) + "\n", "utf8");
  renameSync(tmp, file);
}

function isManagedEntry(entry) {
  if (!entry || typeof entry !== "object") return false;
  const hooks = Array.isArray(entry.hooks) ? entry.hooks : [entry];
  return hooks.some((h) => typeof h?.command === "string" && (h.command.includes("claude-hook.mjs") || h.command.includes(MARKER)));
}

export function claudeHookStatus(env = process.env, root = channelRoot(env)) {
  const sPath = claudeSettingsPath(env);
  const script = hookScriptPath(root);
  const claudeDirExists = existsSync(claudeHome(env));
  const settings = readJsonObj(sPath);
  const hooks = settings.hooks && typeof settings.hooks === "object" ? settings.hooks : {};
  const requiredEvents = ["Notification", "Stop", "PermissionRequest"];
  let managedCount = 0;
  for (const list of Object.values(hooks)) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (isManagedEntry(item)) managedCount++;
    }
  }
  const eventsComplete = requiredEvents.every(
    (ev) => Array.isArray(hooks[ev]) && hooks[ev].some((item) => isManagedEntry(item)),
  );
  const scriptExists = existsSync(script);
  let scriptUpToDate = false;
  if (scriptExists) {
    try {
      scriptUpToDate = readFileSync(script, "utf8") === buildHookScript(root);
    } catch { /* ignore */ }
  }
  const installed = scriptExists && managedCount > 0;
  const upToDate = Boolean(installed && scriptUpToDate && eventsComplete);
  return {
    detected: claudeDirExists,
    installed,
    upToDate,
    needsUpdate: Boolean((scriptExists || managedCount > 0) && !upToDate),
    claudeDirExists,
    scriptExists,
    managedCount,
    settingsPath: sPath,
    scriptPath: script,
  };
}

export function installClaudeHooks(root = channelRoot(), env = process.env) {
  try {
    const sPath = claudeSettingsPath(env);
    const script = hookScriptPath(root);
    mkdirSync(dirname(script), { recursive: true });
    writeFileSync(script, buildHookScript(root), "utf8");

    const settings = readJsonObj(sPath);
    if (!settings.hooks || typeof settings.hooks !== "object") settings.hooks = {};

    const events = ["Notification", "Stop", "PermissionRequest"];
    for (const ev of events) {
      const existing = Array.isArray(settings.hooks[ev]) ? settings.hooks[ev].filter((x) => !isManagedEntry(x)) : [];
      existing.push({
        matcher: "",
        hooks: [
          {
            type: "command",
            command: `node ${JSON.stringify(script)} ${ev}`,
          },
        ],
      });
      settings.hooks[ev] = existing;
    }
    writeJsonAtomic(sPath, settings);
    return { ok: true, status: claudeHookStatus(env, root) };
  } catch (error) {
    return { ok: false, error: String(error?.message ?? error) };
  }
}

export function uninstallClaudeHooks(env = process.env, root = channelRoot(env)) {
  try {
    const sPath = claudeSettingsPath(env);
    const script = hookScriptPath(root);
    if (existsSync(sPath)) {
      const settings = readJsonObj(sPath);
      if (settings.hooks && typeof settings.hooks === "object") {
        for (const [ev, list] of Object.entries(settings.hooks)) {
          if (!Array.isArray(list)) continue;
          const filtered = list.filter((x) => !isManagedEntry(x));
          if (filtered.length) settings.hooks[ev] = filtered;
          else delete settings.hooks[ev];
        }
        if (Object.keys(settings.hooks).length === 0) delete settings.hooks;
        writeJsonAtomic(sPath, settings);
      }
    }
    if (existsSync(script)) rmSync(script, { force: true });
    return { ok: true, status: claudeHookStatus(env, root) };
  } catch (error) {
    return { ok: false, error: String(error?.message ?? error) };
  }
}
