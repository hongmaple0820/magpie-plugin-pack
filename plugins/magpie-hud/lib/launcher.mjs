// 目标 Agent 启动、窗口前置与项目目录跳转模块（零外部依赖，跨平台安全白名单）。
//
// 职责：
//   1. GUI 类 Agent（Antigravity / Codex / DSH / Cursor / TRAE / VS Code / Windsurf 等）：
//      优先查找已运行窗口并置顶（若传入 project 优先匹配标题含项目名的窗口）；未运行时拉起应用。
//   2. CLI 类 Agent（Claude Code / OpenCode / MiMo / Gemini / Qwen / Kimi / Pi 等）：
//      在目标项目目录中打开终端窗口并可附带续会命令（如 `claude --resume <id>`）。
//   3. 严格白名单校验 client id 与路径，拒绝命令注入。
import { existsSync } from "node:fs";
import { basename, join } from "node:path";
import { execFile, spawn } from "node:child_process";
import { homedir } from "node:os";

const HOME = () => process.env.MAGPIE_AGENTS_HOME || homedir();

// 各客户端启动与窗口前置描述表
export const LAUNCH_SPECS = Object.freeze({
  claude: {
    kind: "cli",
    bin: "claude",
    procNames: ["claude"],
    resumeArgs: (id) => (id ? ["--resume", id] : []),
  },
  "claude-desktop": {
    kind: "gui",
    procNames: ["Claude"],
    winExe: ["AppData/Local/AnthropicClaude/claude.exe", "AppData/Local/Programs/claude-desktop/Claude.exe"],
    winAppId: "Claude_pzs8sxrjxfjjc!Claude",
    winAppxName: "Claude",
    macApp: "Claude",
  },
  codex: {
    kind: "gui",
    bin: "codex",
    procNames: ["Codex", "codex"],
    winAppId: "OpenAI.Codex_2p2nqsd0c76g0!App",
    winAppxName: "OpenAI.Codex",
    uri: "codex://",
    macApp: "Codex",
    resumeArgs: (id) => (id ? ["resume", id] : []),
  },
  dsh: {
    kind: "gui",
    bin: "dsh",
    procNames: ["DeepSeek Harness", "dsh"],
    winExe: [
      "AppData/Local/Programs/DeepSeek Harness/DeepSeek Harness.exe",
      "E:/Users/Administrator/AppData/Local/Programs/DeepSeek Harness/DeepSeek Harness.exe",
    ],
    macApp: "DeepSeek Harness",
  },
  antigravity: {
    kind: "gui",
    procNames: ["Antigravity"],
    winExe: ["AppData/Local/Programs/antigravity/Antigravity.exe"],
    winAppId: "electron.app.Antigravity",
    macApp: "Antigravity",
  },
  agy: {
    kind: "cli",
    bin: "agy",
    procNames: ["agy"],
  },
  opencode: {
    kind: "cli",
    bin: "opencode",
    procNames: ["opencode"],
    resumeArgs: (id) => (id ? ["-s", id] : []),
  },
  mimocode: {
    kind: "cli",
    bin: "mimocode",
    procNames: ["mimocode"],
    resumeArgs: (id) => (id ? ["-s", id] : []),
  },
  gemini: {
    kind: "cli",
    bin: "gemini",
    procNames: ["gemini"],
    resumeArgs: (id) => (id ? ["--resume", id] : []),
  },
  qwen: {
    kind: "cli",
    bin: "qwen",
    procNames: ["qwen"],
    resumeArgs: (id) => (id ? ["--resume", id] : []),
  },
  kimi: {
    kind: "cli",
    bin: "kimi",
    procNames: ["kimi"],
  },
  cursor: {
    kind: "gui",
    bin: "cursor",
    procNames: ["Cursor"],
    winExe: ["AppData/Local/Programs/cursor/Cursor.exe"],
    macApp: "Cursor",
  },
  trae: {
    kind: "gui",
    bin: "trae",
    procNames: ["Trae", "TRAE"],
    winExe: ["AppData/Local/Programs/Trae/Trae.exe"],
    macApp: "Trae",
  },
  "trae-cn": {
    kind: "gui",
    bin: "trae",
    procNames: ["Trae CN", "Trae"],
    winExe: ["AppData/Local/Programs/Trae CN/Trae CN.exe"],
    macApp: "Trae CN",
  },
  vscode: {
    kind: "gui",
    bin: "code",
    procNames: ["Code"],
    winExe: ["AppData/Local/Programs/Microsoft VS Code/Code.exe"],
    macApp: "Visual Studio Code",
  },
  windsurf: {
    kind: "gui",
    bin: "windsurf",
    procNames: ["Windsurf"],
    winExe: ["AppData/Local/Programs/Windsurf/Windsurf.exe"],
    macApp: "Windsurf",
  },
  codebuddy: {
    kind: "gui",
    bin: "codebuddy",
    procNames: ["CodeBuddy", "codebuddy"],
    winExe: ["AppData/Local/Programs/CodeBuddy/CodeBuddy.exe"],
    macApp: "CodeBuddy",
  },
  workbuddy: {
    kind: "gui",
    bin: "workbuddy",
    procNames: ["WorkBuddy", "workbuddy"],
    winExe: ["AppData/Local/Programs/WorkBuddy/WorkBuddy.exe"],
    macApp: "WorkBuddy",
  },
  "workbuddy-ai": {
    kind: "gui",
    bin: "workbuddy-ai",
    procNames: ["WorkBuddy AI", "WorkBuddy"],
    macApp: "WorkBuddy AI",
  },
  qoder: {
    kind: "gui",
    bin: "qoder",
    procNames: ["Qoder"],
    winExe: ["AppData/Local/Programs/Qoder/Qoder.exe"],
    macApp: "Qoder",
  },
  zcode: {
    kind: "cli",
    bin: "zcode",
    procNames: ["zcode"],
  },
  zed: {
    kind: "gui",
    bin: "zed",
    procNames: ["Zed"],
    macApp: "Zed",
  },
  kiro: {
    kind: "gui",
    bin: "kiro",
    procNames: ["Kiro"],
    winExe: ["AppData/Local/Programs/Kiro/Kiro.exe"],
    macApp: "Kiro",
  },
  cherrystudio: {
    kind: "gui",
    procNames: ["Cherry Studio"],
    winExe: ["AppData/Local/Programs/cherry-studio/Cherry Studio.exe"],
    macApp: "Cherry Studio",
  },
  obsidian: {
    kind: "gui",
    procNames: ["Obsidian"],
    winExe: ["AppData/Local/Programs/obsidian/Obsidian.exe"],
    macApp: "Obsidian",
  },
  openclaw: {
    kind: "cli",
    bin: "openclaw",
    procNames: ["openclaw"],
  },
  pi: {
    kind: "cli",
    bin: "pi",
    procNames: ["pi"],
  },
  goose: {
    kind: "cli",
    bin: "goose",
    procNames: ["goose"],
  },
  copilot: {
    kind: "cli",
    bin: "copilot",
    procNames: ["copilot"],
  },
  droid: {
    kind: "cli",
    bin: "droid",
    procNames: ["droid"],
  },
  magpie: {
    kind: "gui",
    bin: "magpie",
    procNames: ["magpie"],
    macApp: "Magpie",
  },
});

function sanitizeId(s) {
  const clean = String(s || "").trim();
  return /^[a-zA-Z0-9._:@#-]{1,96}$/.test(clean) ? clean : "";
}

function stripPrefix(client, sessionId) {
  const s = String(sessionId || "").trim();
  if (!s) return "";
  const idx = s.indexOf(":");
  const raw = idx > 0 && s.slice(0, idx) === client ? s.slice(idx + 1) : s;
  return /^[a-zA-Z0-9._-]{1,128}$/.test(raw) ? raw : "";
}

function psRun(script, timeout = 5000) {
  return new Promise((resolve) => {
    try {
      execFile(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", script],
        { timeout, windowsHide: true },
        (err, stdout) => {
          resolve({ ok: !err, stdout: String(stdout || "").trim(), error: err ? String(err.message) : "" });
        },
      );
    } catch (e) {
      resolve({ ok: false, stdout: "", error: String(e?.message ?? e) });
    }
  });
}

function psSingleQuote(s) {
  return "'" + String(s || "").replace(/'/g, "''") + "'";
}

/**
 * 尝试前置已运行的桌面应用窗口（Windows 使用 Win32 SetForegroundWindow，macOS 使用 osascript）。
 */
async function focusRunningWindow(procNames, titleHint = "") {
  if (!procNames?.length) return false;
  if (process.platform === "win32") {
    const namesArr = procNames.map(psSingleQuote).join(",");
    const hint = psSingleQuote(titleHint);
    const script = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class MagpieWinFocus {
  [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
}
"@
$names = @(${namesArr})
$hint = ${hint}
$matched = @()
foreach ($p in (Get-Process | Where-Object { $_.MainWindowHandle -ne 0 })) {
  foreach ($n in $names) {
    if ($p.ProcessName -ieq $n) {
      $matched += $p; break
    }
  }
}
$target = $null
if ($hint -and $matched.Count -gt 1) {
  $target = $matched | Where-Object { $_.MainWindowTitle -ilike "*$hint*" } | Select-Object -First 1
}
if (-not $target) { $target = $matched | Select-Object -First 1 }
if ($target) {
  $h = $target.MainWindowHandle
  if ([MagpieWinFocus]::IsIconic($h)) { [MagpieWinFocus]::ShowWindowAsync($h, 9) | Out-Null }
  else { [MagpieWinFocus]::ShowWindowAsync($h, 5) | Out-Null }
  [MagpieWinFocus]::SetForegroundWindow($h) | Out-Null
  Write-Output "FOCUSED:$($target.ProcessName)"
}
`;
    const r = await psRun(script, 4500);
    return r.stdout.includes("FOCUSED:");
  }
  if (process.platform === "darwin") {
    const app = procNames[0];
    return new Promise((resolve) => {
      execFile("open", ["-a", app], { timeout: 3000 }, (err) => resolve(!err));
    });
  }
  return false;
}

function findWinExe(candidates = []) {
  const h = HOME();
  for (const rel of candidates) {
    const p = /^[a-zA-Z]:[\\/]/.test(rel) ? rel : join(h, rel);
    if (existsSync(p)) return p;
  }
  return null;
}

/**
 * 拉起 Windows Store / MSIX 桌面应用（如 OpenAI.Codex、Claude Desktop）。
 * 优先按包名动态查询 Get-StartApps 获取最新 AUMID，失败再回退静态 winAppId，经 explorer.exe 启动。
 */
async function launchWinStoreApp(winAppId, winAppxName) {
  if (process.platform !== "win32" || (!winAppId && !winAppxName)) return false;
  const fallback = String(winAppId || "").trim();
  const appx = String(winAppxName || "").trim();
  const script = `
$fallback = ${psSingleQuote(fallback)}
$appx = ${psSingleQuote(appx)}
$appId = $fallback
if ($appx) {
  try {
    $hit = Get-StartApps | Where-Object { $_.AppID -ilike "$appx*" -or $_.Name -ieq $appx } | Select-Object -First 1
    if ($hit -and $hit.AppID) { $appId = $hit.AppID }
  } catch {}
}
if ($appId -and $appId -match '^[A-Za-z0-9._!-]+$') {
  Start-Process explorer.exe -ArgumentList @("shell:AppsFolder\\$appId")
  Write-Output "MSIX_OK"
}
`;
  const r = await psRun(script, 5000);
  return r.stdout.includes("MSIX_OK");
}

async function isWinUriRegistered(uri) {
  const scheme = String(uri || "").split(":")[0].trim();
  if (!/^[a-zA-Z0-9+.-]+$/.test(scheme)) return false;
  const r = await psRun(`if (Test-Path "Registry::HKEY_CLASSES_ROOT\\${scheme}\\shell\\open\\command") { Write-Output "YES" }`, 2500);
  return r.stdout.includes("YES");
}

function spawnDetached(cmd, args = [], cwd = undefined) {
  try {
    const child = spawn(cmd, args, {
      cwd: cwd && existsSync(cwd) ? cwd : undefined,
      detached: true,
      stdio: "ignore",
      windowsHide: false,
    });
    child.unref();
    return true;
  } catch {
    return false;
  }
}

/**
 * 打开项目目录（资源管理器 / Finder）。
 */
export async function openFolder(dirPath) {
  const p = String(dirPath || "").trim();
  if (!p || !existsSync(p)) return { ok: false, error: "目标项目目录不存在。" };
  if (process.platform === "win32") {
    const ok = spawnDetached("explorer.exe", [p]);
    return ok ? { ok: true, action: "folder", path: p } : { ok: false, error: "无法打开资源管理器。" };
  }
  if (process.platform === "darwin") {
    return spawnDetached("open", [p]) ? { ok: true, action: "folder", path: p } : { ok: false, error: "无法打开 Finder。" };
  }
  return spawnDetached("xdg-open", [p]) ? { ok: true, action: "folder", path: p } : { ok: false, error: "无法打开目录。" };
}

/**
 * 聚焦或启动目标 Agent / 恢复目标会话。
 * @param {{ client: string, sessionId?: string, project?: string, mode?: "focus"|"launch"|"resume"|"folder" }} opts
 */
export async function launchOrFocusAgent({ client, sessionId = "", project = "", mode = "focus" } = {}) {
  const cid = sanitizeId(client).split("@")[0].split("#")[0];
  if (!cid) return { ok: false, error: "无效的 Agent 标识。" };

  if (mode === "folder") {
    return openFolder(project);
  }

  const spec = LAUNCH_SPECS[cid] ?? { kind: "cli", bin: cid, procNames: [cid] };
  const validProject = project && existsSync(project) ? project : "";
  const titleHint = validProject ? basename(validProject) : "";
  const rawSid = stripPrefix(cid, sessionId);

  // 1. 若是 GUI 应用且非强制新建，先尝试把已运行窗口置顶
  if (spec.kind === "gui" && mode !== "resume") {
    const focused = await focusRunningWindow(spec.procNames, titleHint);
    if (focused) {
      return { ok: true, action: "focused", client: cid, message: `已前置 ${cid} 窗口` };
    }
  }

  // 2. 启动 GUI 应用
  if (spec.kind === "gui") {
    if (process.platform === "win32") {
      const exe = findWinExe(spec.winExe);
      if (exe) {
        const args = validProject ? [validProject] : [];
        if (spawnDetached(exe, args, validProject)) {
          return { ok: true, action: "launched", client: cid, message: `已启动 ${cid}` };
        }
      }
      if (spec.winAppId || spec.winAppxName) {
        if (await launchWinStoreApp(spec.winAppId, spec.winAppxName)) {
          return { ok: true, action: "launched", client: cid, message: `已启动 ${cid}` };
        }
      }
      if (spec.uri && (await isWinUriRegistered(spec.uri))) {
        const ok = spawnDetached("cmd.exe", ["/c", "start", "", spec.uri]);
        if (ok) return { ok: true, action: "launched", client: cid, message: `已拉起 ${cid}` };
      }
      if (spec.bin) {
        const args = validProject ? [validProject] : [];
        if (spawnDetached("cmd.exe", ["/c", "start", "", spec.bin, ...args], validProject)) {
          return { ok: true, action: "launched", client: cid, message: `已通过命令启动 ${cid}` };
        }
      }
    } else if (process.platform === "darwin" && spec.macApp) {
      const args = validProject ? ["-a", spec.macApp, validProject] : ["-a", spec.macApp];
      if (spawnDetached("open", args)) {
        return { ok: true, action: "launched", client: cid, message: `已启动 ${spec.macApp}` };
      }
    }
    return { ok: false, error: `未找到 ${cid} 可执行程序或未能拉起。` };
  }

  // 3. CLI 类 Agent：在新终端窗口启动或续会
  const bin = spec.bin || cid;
  if (!/^[a-zA-Z0-9._-]+$/.test(bin)) {
    return { ok: false, error: `非法命令名：${bin}` };
  }
  const cliArgs = rawSid && typeof spec.resumeArgs === "function" ? spec.resumeArgs(rawSid) : [];
  if (process.platform === "win32") {
    const cwd = validProject || HOME();
    const cmdLine = [bin, ...cliArgs].join(" ");
    // 优先使用 Windows Terminal (wt.exe)，不存在则回落到 powershell
    const script = `
$cwd = ${psSingleQuote(cwd)}
$cmd = ${psSingleQuote(cmdLine)}
$wt = Get-Command wt.exe -ErrorAction SilentlyContinue
if ($wt) {
  Start-Process wt.exe -ArgumentList @("-d", $cwd, "powershell.exe", "-NoExit", "-Command", $cmd)
  Write-Output "OK:WT"
} else {
  Start-Process powershell.exe -WorkingDirectory $cwd -ArgumentList @("-NoExit", "-Command", $cmd)
  Write-Output "OK:PS"
}
`;
    const r = await psRun(script, 5000);
    if (r.stdout.includes("OK:")) {
      return {
        ok: true,
        action: rawSid ? "resumed" : "launched",
        client: cid,
        command: cmdLine,
        message: rawSid ? `已在终端恢复 ${cid} 会话` : `已在终端启动 ${cid}`,
      };
    }
    return { ok: false, error: r.error || `无法在终端拉起 ${bin}` };
  }

  if (process.platform === "darwin") {
    const cwd = validProject || HOME();
    const cmdLine = `cd ${JSON.stringify(cwd)} && ${[bin, ...cliArgs].join(" ")}`;
    const ok = spawnDetached("osascript", ["-e", `tell application "Terminal" to do script ${JSON.stringify(cmdLine)}`]);
    return ok ? { ok: true, action: "launched", client: cid } : { ok: false, error: "无法打开 Terminal" };
  }

  return { ok: false, error: "当前平台暂不支持自动打开终端启动 CLI。" };
}

/**
 * 原生系统通知兜底（Windows PowerShell Toast / BalloonTip，macOS osascript）。
 * 当 HUD 运行在浏览器或需要测试系统通知时，直接经本地服务弹出系统级通知。
 */
export async function sendNativeNotification({ title = "鹊楼 Magpie HUD", body = "" } = {}) {
  const cleanTitle = String(title || "鹊楼 Magpie HUD").slice(0, 120);
  const cleanBody = String(body || "").slice(0, 320);
  if (process.platform === "win32") {
    const t = psSingleQuote(cleanTitle);
    const b = psSingleQuote(cleanBody);
    const script = `
$title = ${t}
$body = ${b}
try {
  [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
  [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null
  $xml = New-Object Windows.Data.Xml.Dom.XmlDocument
  $escT = [System.Security.SecurityElement]::Escape($title)
  $escB = [System.Security.SecurityElement]::Escape($body)
  $xml.LoadXml("<toast><visual><binding template='ToastGeneric'><text>$escT</text><text>$escB</text></binding></visual></toast>")
  $toast = [Windows.UI.Notifications.ToastNotification]::new($xml)
  $appId = "{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe"
  [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($appId).Show($toast)
  Write-Output "TOAST_OK"
} catch {
  Add-Type -AssemblyName System.Windows.Forms
  $n = New-Object System.Windows.Forms.NotifyIcon
  $n.Icon = [System.Drawing.SystemIcons]::Information
  $n.BalloonTipTitle = $title
  $n.BalloonTipText = $body
  $n.Visible = $true
  $n.ShowBalloonTip(4500)
  Start-Sleep -Milliseconds 1200
  $n.Dispose()
  Write-Output "BALLOON_OK"
}
`;
    const r = await psRun(script, 6000);
    return { ok: r.stdout.includes("_OK"), method: r.stdout.includes("TOAST_OK") ? "toast" : "balloon", error: r.error || null };
  }
  if (process.platform === "darwin") {
    return new Promise((resolve) => {
      execFile(
        "osascript",
        ["-e", `display notification ${JSON.stringify(cleanBody)} with title ${JSON.stringify(cleanTitle)}`],
        { timeout: 3000 },
        (err) => resolve({ ok: !err, method: "osascript", error: err ? String(err.message) : null }),
      );
    });
  }
  return { ok: false, error: "当前系统不支持原生通知命令。" };
}
