// 全引擎通道自动接入管理器：
// 解决用户困惑「为什么要点一键安装到 DSH？其他 Agent 呢？能不能自动装？」
//
// 清晰分三类，并支持开机/启动时全自动静默接入本机已安装的可挂钩客户端：
//   1. 可挂钩审批/实时通道（由鹊楼自动静默安装并托管，也可随时一键卸载）：
//      - DeepSeek Harness (DSH)：实时审批拦截 + 提问 + 对话直发
//      - Claude Code：原生 Hooks 实时上报权限审批、提问与回合完成
//      - OpenCode：轻量 Observer 插件实时上报会话活跃与等待事件
//   2. 原生免安装直连（无需装任何插件，开箱即用）：
//      - Codex / Gemini CLI / Qwen Code / MiMo Code
//   3. 免安装进程与窗口监控（实时活进程感知 + 转录扫描 + 一键前置应用窗口）：
//      - Antigravity / Cursor / TRAE / Windsurf / WorkBuddy / CodeBuddy / VS Code 等
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import { channelRoot, channelStatus } from "./channel.mjs";
import { install as installDsh, status as dshStatus, uninstall as uninstallDsh } from "./dsh-plugin.mjs";
import { claudeHookStatus, installClaudeHooks, uninstallClaudeHooks } from "./claude-hooks.mjs";

function homeDir(env = process.env) {
  return env.MAGPIE_AGENTS_HOME || homedir();
}

function openCodeConfigDir(env = process.env) {
  return join(homeDir(env), ".config", "opencode");
}

function openCodePluginFile(env = process.env) {
  return join(openCodeConfigDir(env), "plugin", "magpie-hud-observer.mjs");
}

function buildOpenCodeObserver(root) {
  const rootJson = JSON.stringify(root);
  return `// magpie-hud-opencode-observer: 自动由鹊楼 (magpie-hud) 托管，向统一通道上报 OpenCode 实时事件
import { appendFileSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = ${rootJson};

function writeAtomic(file, obj) {
  try {
    mkdirSync(dirnameSafe(file), { recursive: true });
    const tmp = file + "." + process.pid + ".tmp";
    writeFileSync(tmp, JSON.stringify(obj));
    renameSync(tmp, file);
  } catch { /* never block OpenCode */ }
}

function dirnameSafe(p) {
  const idx = Math.max(p.lastIndexOf("/"), p.lastIndexOf("\\\\"));
  return idx > 0 ? p.slice(0, idx) : ".";
}

export const MagpieHudObserver = async () => ({
  event: async ({ event }) => {
    try {
      const now = Date.now();
      const type = String(event?.type ?? "");
      const sid = String(event?.properties?.sessionID ?? event?.properties?.id ?? "opencode");
      if (type.startsWith("session.") || type.startsWith("permission.")) {
        writeAtomic(join(ROOT, "sessions", "opencode_" + sid.replace(/[^a-zA-Z0-9._-]/g, "_") + ".json"), {
          id: "opencode:" + sid,
          at: now,
          host: "opencode",
          event: type,
        });
        appendFileSync(join(ROOT, "activity.jsonl"), JSON.stringify({
          at: now,
          host: "opencode",
          sessionId: "opencode:" + sid,
          kind: type,
        }) + "\\n");
      }
      if (type === "permission.updated" || type === "permission.asked") {
        const id = "ask_oc" + now.toString(36) + Math.random().toString(36).slice(2, 6);
        writeAtomic(join(ROOT, "asks", id + ".json"), {
          id,
          kind: "approval",
          sessionId: "opencode:" + sid,
          host: "opencode",
          at: now,
          toolName: String(event?.properties?.title ?? event?.properties?.type ?? "OpenCode Permission"),
          reason: String(event?.properties?.pattern ?? event?.properties?.title ?? "OpenCode 请求执行权限"),
          displayReason: { zh: String(event?.properties?.title ?? "OpenCode 请求执行权限"), en: String(event?.properties?.title ?? "OpenCode permission request") },
        });
      }
    } catch { /* ignore */ }
  },
});

export default MagpieHudObserver;
`;
}

export function openCodeHookStatus(env = process.env, root = channelRoot(env)) {
  const dir = openCodeConfigDir(env);
  const file = openCodePluginFile(env);
  const dirExists = existsSync(dir);
  const installed = existsSync(file);
  let fresh = false;
  if (installed) {
    try {
      fresh = readFileSync(file, "utf8") === buildOpenCodeObserver(root);
    } catch { /* ignore */ }
  }
  return {
    detected: dirExists,
    dirExists,
    installed,
    upToDate: Boolean(installed && fresh),
    needsUpdate: Boolean(installed && !fresh),
    file,
  };
}

export function installOpenCodeObserver(root = channelRoot(), env = process.env) {
  try {
    const file = openCodePluginFile(env);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, buildOpenCodeObserver(root), "utf8");
    return { ok: true, status: openCodeHookStatus(env, root) };
  } catch (error) {
    return { ok: false, error: String(error?.message ?? error) };
  }
}

export function uninstallOpenCodeObserver(env = process.env, root = channelRoot(env)) {
  try {
    const file = openCodePluginFile(env);
    if (existsSync(file)) rmSync(file, { force: true });
    return { ok: true, status: openCodeHookStatus(env, root) };
  } catch (error) {
    return { ok: false, error: String(error?.message ?? error) };
  }
}

function hookStatusCode({ installed, upToDate, detected, online = false }) {
  if (online && installed && upToDate) return "online";
  if (installed && !upToDate) return "outdated";
  if (installed) return "up-to-date";
  if (detected) return "detected";
  return "not-detected";
}

/**
 * 全自动接入本机已安装的所有可挂钩 Agent（DSH / Claude Code / OpenCode）：
 *   - 检测到本机存在且未接入 → 自动静默安装；
 *   - 已接入但脚本/条目过期（needsUpdate）→ 自动同步更新到最新版本；
 *   - 绝不无故为未安装软件创建配置目录。
 */
export function autoConnectAll(root = channelRoot(), env = process.env) {
  const results = {};
  let installed = 0;
  let updated = 0;
  let skipped = 0;
  let failed = 0;

  const track = (key, res, wasInstalled) => {
    results[key] = res;
    if (res?.ok === false) failed++;
    else if (wasInstalled) updated++;
    else installed++;
  };

  // 1. DeepSeek Harness
  const dshSt = dshStatus(env, root);
  if ((dshSt.detected && !dshSt.fileThere) || dshSt.needsUpdate) {
    track("dsh", installDsh(root, env), dshSt.fileThere);
  } else {
    skipped++;
    results.dsh = { ok: true, skipped: true, installed: dshSt.fileThere, upToDate: dshSt.upToDate };
  }

  // 2. Claude Code
  const ccSt = claudeHookStatus(env, root);
  if ((ccSt.claudeDirExists && !ccSt.installed) || ccSt.needsUpdate) {
    track("claude", installClaudeHooks(root, env), ccSt.installed);
  } else {
    skipped++;
    results.claude = { ok: true, skipped: true, installed: ccSt.installed, upToDate: ccSt.upToDate };
  }

  // 3. OpenCode
  const ocSt = openCodeHookStatus(env, root);
  if ((ocSt.dirExists && !ocSt.installed) || ocSt.needsUpdate) {
    track("opencode", installOpenCodeObserver(root, env), ocSt.installed);
  } else {
    skipped++;
    results.opencode = { ok: true, skipped: true, installed: ocSt.installed, upToDate: ocSt.upToDate };
  }

  return {
    ok: failed === 0,
    results,
    summary: { installed, updated, skipped, failed },
    overview: channelsOverview(env, root),
  };
}

/**
 * 仅更新已经接入但过期（needsUpdate）的 Agent 钩子，不擅自安装未勾选客户端。
 */
export function syncInstalledHooks(root = channelRoot(), env = process.env) {
  const results = {};
  let updated = 0;
  let skipped = 0;
  let failed = 0;

  const dshSt = dshStatus(env, root);
  if (dshSt.fileThere && dshSt.needsUpdate) {
    results.dsh = installDsh(root, env);
    if (results.dsh.ok) updated++; else failed++;
  } else {
    skipped++;
    results.dsh = { ok: true, skipped: true, installed: dshSt.fileThere, upToDate: dshSt.upToDate };
  }

  const ccSt = claudeHookStatus(env, root);
  if ((ccSt.installed || ccSt.managedCount > 0) && ccSt.needsUpdate) {
    results.claude = installClaudeHooks(root, env);
    if (results.claude.ok) updated++; else failed++;
  } else {
    skipped++;
    results.claude = { ok: true, skipped: true, installed: ccSt.installed, upToDate: ccSt.upToDate };
  }

  const ocSt = openCodeHookStatus(env, root);
  if (ocSt.installed && ocSt.needsUpdate) {
    results.opencode = installOpenCodeObserver(root, env);
    if (results.opencode.ok) updated++; else failed++;
  } else {
    skipped++;
    results.opencode = { ok: true, skipped: true, installed: ocSt.installed, upToDate: ocSt.upToDate };
  }

  return {
    ok: failed === 0,
    results,
    summary: { updated, skipped, failed },
    overview: channelsOverview(env, root),
  };
}

/**
 * 安全卸载全部已托管的 Agent 钩子，绝不破坏用户原有其他配置。
 */
export function uninstallAllHooks(root = channelRoot(), env = process.env) {
  const results = {};
  let removed = 0;
  let skipped = 0;
  let failed = 0;

  const dshSt = dshStatus(env, root);
  if (dshSt.fileThere || dshSt.loaded) {
    results.dsh = uninstallDsh(env);
    if (results.dsh.ok) removed++; else failed++;
  } else {
    skipped++;
    results.dsh = { ok: true, skipped: true };
  }

  const ccSt = claudeHookStatus(env, root);
  if (ccSt.installed || ccSt.scriptExists || ccSt.managedCount > 0) {
    results.claude = uninstallClaudeHooks(env, root);
    if (results.claude.ok) removed++; else failed++;
  } else {
    skipped++;
    results.claude = { ok: true, skipped: true };
  }

  const ocSt = openCodeHookStatus(env, root);
  if (ocSt.installed) {
    results.opencode = uninstallOpenCodeObserver(env, root);
    if (results.opencode.ok) removed++; else failed++;
  } else {
    skipped++;
    results.opencode = { ok: true, skipped: true };
  }

  return {
    ok: failed === 0,
    results,
    summary: { removed, skipped, failed },
    overview: channelsOverview(env, root),
  };
}

/**
 * 返回对用户高度友好的全引擎通道能力总览（分 3 层：自动托管审批钩子 / 原生免装直连 / 进程与会话监控）。
 */
export function channelsOverview(env = process.env, root = channelRoot(env)) {
  const dsh = dshStatus(env, root);
  const claude = claudeHookStatus(env, root);
  const opencode = openCodeHookStatus(env, root);
  const cch = channelStatus(root);
  const dshInstalled = Boolean(dsh.fileThere);

  return {
    hooked: [
      {
        id: "dsh",
        name: "DeepSeek Harness",
        detected: Boolean(dsh.detected),
        installed: dshInstalled,
        upToDate: Boolean(dsh.upToDate),
        needsUpdate: Boolean(dsh.needsUpdate),
        path: dsh.pluginPath,
        statusCode: hookStatusCode({ installed: dshInstalled, upToDate: Boolean(dsh.upToDate), detected: Boolean(dsh.detected), online: Boolean(cch.online) }),
        capabilities: "实时权限审批 + 问答回复 + 对话直发",
        note: dsh.needsUpdate
          ? "检测到新版本钩子脚本，建议同步更新并重启 DSH"
          : dshInstalled
            ? cch.online ? "实时通道在线 · 已是最新版本" : "已接入最新钩子（重启 DSH 后自动上线）"
            : dsh.detected
              ? "检测到本机已装，可一键接入"
              : "未检测到 ~/.dsh 目录，仍可提前写入配置",
      },
      {
        id: "claude",
        name: "Claude Code",
        detected: Boolean(claude.claudeDirExists),
        installed: Boolean(claude.installed),
        upToDate: Boolean(claude.upToDate),
        needsUpdate: Boolean(claude.needsUpdate),
        path: claude.settingsPath,
        managedCount: claude.managedCount,
        statusCode: hookStatusCode({ installed: Boolean(claude.installed), upToDate: Boolean(claude.upToDate), detected: Boolean(claude.claudeDirExists) }),
        capabilities: "原生 Hooks 权限提醒 + 任务完成通知 + 队列回话",
        note: claude.needsUpdate
          ? "部分事件钩子或脚本版本已过期，可一键更新"
          : claude.installed
            ? `已安全托管 ${claude.managedCount} 个原生 Hook（不覆盖既有配置）`
            : claude.claudeDirExists
              ? "检测到本机已装，可一键接入"
              : "未检测到 ~/.claude 目录，仍可提前写入配置",
      },
      {
        id: "opencode",
        name: "OpenCode",
        detected: Boolean(opencode.dirExists),
        installed: Boolean(opencode.installed),
        upToDate: Boolean(opencode.upToDate),
        needsUpdate: Boolean(opencode.needsUpdate),
        path: opencode.file,
        statusCode: hookStatusCode({ installed: Boolean(opencode.installed), upToDate: Boolean(opencode.upToDate), detected: Boolean(opencode.dirExists) }),
        capabilities: "Observer 插件实时状态 + 权限提醒 + CLI 续会",
        note: opencode.needsUpdate
          ? "检测到新版本 Observer 脚本，可一键同步更新"
          : opencode.installed
            ? "已接入最新 Observer 插件"
            : opencode.dirExists
              ? "检测到本机已装，可一键接入"
              : "未检测到 ~/.config/opencode 目录，仍可提前写入配置",
      },
    ],
    nativeDirect: [
      { id: "codex", name: "Codex", capabilities: "原生免安装 · 事件真值监控 + 队列续会 + 一键前置窗口" },
      { id: "gemini", name: "Gemini CLI", capabilities: "原生免安装 · 结构化审批识别 + CLI 续会" },
      { id: "qwen", name: "Qwen Code", capabilities: "原生免安装 · 转录事件监控 + CLI 续会" },
      { id: "mimocode", name: "MiMo Code", capabilities: "原生免安装 · SQLite 事件监控 + CLI 续会" },
    ],
    monitorOnly: "Antigravity、Cursor、TRAE、Windsurf、WorkBuddy、CodeBuddy、VS Code 等 IDE 类客户端无需安装任何插件，自动实时监控活进程、会话、额度与 Token，并支持一键切回应用窗口。",
  };
}
