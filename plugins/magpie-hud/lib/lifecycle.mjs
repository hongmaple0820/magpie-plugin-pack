// 鹊楼 (magpie-hud) 生命周期、标准更新、自动更新与安全卸载引擎。
//
// 职责：
//   1. 与宿主 Magpie 插件规范对齐：解析 plugins.json / settings.json / plugin-updates.json 与 magpie CLI；
//   2. 诚实识别当前安装形态（npm / github / local-git / local-dir / unregistered），绝不在本地开发仓库误执行破坏性覆盖；
//   3. 多源更新检测（npmmirror / npmjs / GitHub Releases / 宿主缓存），支持离线开关与频率缓存；
//   4. 安全更新编排（停桌面 HUD 释锁 → 执行更新 → 同步过期钩子 → 按需重启 HUD）；
//   5. 渐进式安全卸载（dry-run 预览清单 → 停 HUD → 清托管钩子 → 可选清理数据 → 注销插件）。
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { agentsRoot, atomicWriteJson } from "./delivery/claude.mjs";
import { channelRoot } from "./channel.mjs";
import { channelsOverview, syncInstalledHooks, uninstallAllHooks } from "./channel-auto.mjs";
import { clearFailMark, desktopBinary, desktopStatus, retryDesktop, stopAllHudProcesses } from "./desktop.mjs";
import { readSettings } from "./settings.mjs";

const HERE = dirname(fileURLToPath(import.meta.url)); // lib/
export const PLUGIN_ROOT = resolve(HERE, "..");
export const GITHUB_REPO = "hongmaple0820/magpie-plugin-pack";
export const RELEASE_TAG_PREFIX = "hud-v";

export function defaultExec(cmd, args = [], opts = {}) {
  const res = spawnSync(cmd, args, {
    encoding: "utf8",
    windowsHide: true,
    timeout: opts.timeoutMs ?? 20_000,
    cwd: opts.cwd,
    env: opts.env,
  });
  return {
    ok: res.status === 0 && !res.error,
    status: res.status ?? (res.error ? 1 : 0),
    stdout: String(res.stdout ?? ""),
    stderr: String(res.stderr ?? res.error?.message ?? ""),
  };
}

export function parseSemver(input) {
  if (typeof input !== "string") return null;
  const clean = input.trim().replace(/^v/i, "");
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+.*)?$/.exec(clean);
  if (!m) return null;
  return {
    raw: `${m[1]}.${m[2]}.${m[3]}${m[4] ? "-" + m[4] : ""}`,
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    pre: m[4] ? m[4].split(".") : [],
  };
}

export function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return null;
  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;
  if (pa.pre.length === 0 && pb.pre.length === 0) return 0;
  if (pa.pre.length === 0) return 1; // 正式版大于预发布版
  if (pb.pre.length === 0) return -1;
  const len = Math.max(pa.pre.length, pb.pre.length);
  for (let i = 0; i < len; i++) {
    const x = pa.pre[i];
    const y = pb.pre[i];
    if (x == null) return -1;
    if (y == null) return 1;
    const xn = /^\d+$/.test(x) ? Number(x) : null;
    const yn = /^\d+$/.test(y) ? Number(y) : null;
    if (xn != null && yn != null) {
      if (xn !== yn) return xn > yn ? 1 : -1;
    } else if (xn != null) {
      return -1;
    } else if (yn != null) {
      return 1;
    } else if (x !== y) {
      return x > y ? 1 : -1;
    }
  }
  return 0;
}

function readJsonSafe(file) {
  try {
    if (!existsSync(file)) return null;
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

export function readPackageMeta(pkgDir = PLUGIN_ROOT) {
  const pkg = readJsonSafe(join(pkgDir, "package.json")) ?? {};
  const nestPkgPath = resolve(pkgDir, "..", "magpie-nest", "package.json");
  const nestPkg = readJsonSafe(nestPkgPath);
  return {
    name: typeof pkg.name === "string" ? pkg.name : "magpie-hud",
    version: typeof pkg.version === "string" ? pkg.version : "0.0.0",
    magpieName: typeof pkg.magpie?.name === "string" ? pkg.magpie.name : "鹊楼",
    description: typeof pkg.description === "string" ? pkg.description : "",
    repositoryUrl: typeof pkg.repository?.url === "string" ? pkg.repository.url : `https://github.com/${GITHUB_REPO}`,
    nestVersion: typeof nestPkg?.version === "string" ? nestPkg.version : null,
    nestDir: nestPkg ? dirname(nestPkgPath) : null,
  };
}

export function magpieConfigDir(env = process.env) {
  if (env.MAGPIE_AGENTS_HOME) {
    return join(env.MAGPIE_AGENTS_HOME, ".config", "magpie");
  }
  const candidates = [];
  if (env.XDG_CONFIG_HOME) candidates.push(join(env.XDG_CONFIG_HOME, "magpie"));
  candidates.push(join(homedir(), ".config", "magpie"));
  if (env.APPDATA) candidates.push(join(env.APPDATA, "magpie"));
  return candidates.find((p) => existsSync(p)) ?? candidates[0];
}

export function findMagpieCli(env = process.env, platform = process.platform) {
  if (env.MAGPIE_CLI && existsSync(env.MAGPIE_CLI)) return env.MAGPIE_CLI;
  const binNames = platform === "win32"
    ? ["magpie.exe", "magpie-windows-amd64.exe", "magpie.cmd"]
    : ["magpie"];
  const pathDirs = String(env.PATH || env.Path || "").split(platform === "win32" ? ";" : ":").filter(Boolean);
  for (const dir of pathDirs) {
    for (const name of binNames) {
      const p = join(dir, name);
      if (existsSync(p)) return p;
    }
  }
  if (platform === "win32") {
    const extras = [
      env.ProgramFiles ? join(env.ProgramFiles, "magpie-windows-amd64.exe") : null,
      env["ProgramFiles(x86)"] ? join(env["ProgramFiles(x86)"], "magpie-windows-amd64.exe") : null,
      env.LOCALAPPDATA ? join(env.LOCALAPPDATA, "magpie", "magpie-windows-amd64.exe") : null,
    ].filter(Boolean);
    for (const p of extras) {
      if (existsSync(p)) return p;
    }
  }
  return null;
}

function matchPluginSpec(spec, pluginName) {
  if (typeof spec !== "string" || !spec) return false;
  const norm = spec.replace(/\\/g, "/").toLowerCase();
  const needle = pluginName.toLowerCase();
  if (norm === needle || norm === `npm:${needle}`) return true;
  if (norm.startsWith(`${needle}@`) || norm.startsWith(`npm:${needle}@`)) return true;
  if (norm.includes(`/${needle}`) || norm.endsWith(needle)) return true;
  return false;
}

export function stripSpecTag(spec) {
  if (typeof spec !== "string") return "";
  if (spec.startsWith("npm:")) return spec.slice(4).replace(/@[^@/]+$/, "");
  if (/^@[^/]+\/[^@]+@/.test(spec)) return spec.replace(/@[^@]+$/, "");
  if (!spec.startsWith("github:") && !/^[a-zA-Z]:[\\/]|^\.|^\//.test(spec)) {
    return spec.replace(/@[^@/]+$/, "");
  }
  return spec;
}

export function readHostContext(env = process.env) {
  const dir = magpieConfigDir(env);
  const pluginsFile = join(dir, "plugins.json");
  const settingsFile = join(dir, "settings.json");
  const updatesFile = join(dir, "plugin-updates.json");

  const pluginsJson = readJsonSafe(pluginsFile);
  const list = Array.isArray(pluginsJson?.plugins) ? pluginsJson.plugins : [];
  const hudEntry = list.find((e) => matchPluginSpec(e?.spec, "magpie-hud")) ?? null;
  const nestEntry = list.find((e) => matchPluginSpec(e?.spec, "magpie-nest")) ?? null;

  const hostSettings = readJsonSafe(settingsFile) ?? {};
  const updatesJson = readJsonSafe(updatesFile) ?? {};
  const updatedList = Array.isArray(updatesJson.updated) ? updatesJson.updated : [];
  const looked = updatesJson.looked && typeof updatesJson.looked === "object" ? updatesJson.looked : {};

  const hudUpdated = updatedList.filter((u) => matchPluginSpec(u?.package, "magpie-hud")).slice(-3);
  const hudLookedKey = Object.keys(looked).find((k) => matchPluginSpec(k, "magpie-hud")) ?? null;

  return {
    configDir: dir,
    cliPath: findMagpieCli(env),
    registered: Boolean(hudEntry),
    entry: hudEntry ? {
      spec: String(hudEntry.spec || ""),
      autoupdate: hudEntry.autoupdate ?? "default",
      disabled: Boolean(hudEntry.disabled),
    } : null,
    nestRegistered: Boolean(nestEntry),
    nestEntry: nestEntry ? {
      spec: String(nestEntry.spec || ""),
      autoupdate: nestEntry.autoupdate ?? "default",
      disabled: Boolean(nestEntry.disabled),
    } : null,
    updateEveryMinutes: Number.isFinite(hostSettings.updateEvery) ? hostSettings.updateEvery : null,
    chinaMirror: Boolean(hostSettings.chinaMirror),
    hostCheckedAt: typeof updatesJson.checked === "string" ? updatesJson.checked : null,
    hostWaiting: updatesJson.waiting ?? null,
    hostUpdatedHistory: hudUpdated,
    hostLooked: hudLookedKey ? { key: hudLookedKey, ...looked[hudLookedKey] } : null,
  };
}

function findGitRoot(startDir) {
  let cur = resolve(startDir);
  for (let i = 0; i < 6; i++) {
    if (existsSync(join(cur, ".git"))) return cur;
    const parent = dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return null;
}

function isLocalPathSpec(spec) {
  if (typeof spec !== "string" || !spec) return false;
  return /^[a-zA-Z]:[\\/]|^\.{1,2}[\\/]|^\//.test(spec) || (!spec.startsWith("github:") && !spec.startsWith("npm:") && existsSync(spec));
}

export function detectInstallMode(pkgDir = PLUGIN_ROOT, pluginEntry = null, execFn = defaultExec) {
  const spec = typeof pluginEntry?.spec === "string" ? pluginEntry.spec : null;
  if (spec && spec.startsWith("github:")) {
    return {
      mode: "github",
      label: "GitHub 仓库托管",
      canAutoApply: true,
      spec,
      dirty: false,
      branch: null,
      repoRoot: null,
    };
  }
  if (spec && !isLocalPathSpec(spec)) {
    return {
      mode: "npm",
      label: "npm 包托管安装",
      canAutoApply: true,
      spec,
      dirty: false,
      branch: null,
      repoRoot: null,
    };
  }

  const gitRoot = findGitRoot(pkgDir);
  if (gitRoot) {
    let dirty = false;
    let branch = null;
    try {
      const br = execFn("git", ["-C", gitRoot, "rev-parse", "--abbrev-ref", "HEAD"]);
      if (br.ok) branch = br.stdout.trim() || null;
      const st = execFn("git", ["-C", gitRoot, "status", "--porcelain"]);
      if (st.ok) dirty = st.stdout.trim().length > 0;
    } catch { /* ignore */ }
    return {
      mode: "local-git",
      label: "本地 Git 开发仓库",
      canAutoApply: false,
      spec,
      dirty,
      branch,
      repoRoot: gitRoot,
    };
  }

  if (spec) {
    return {
      mode: "local-dir",
      label: "本地文件夹就地加载",
      canAutoApply: false,
      spec,
      dirty: false,
      branch: null,
      repoRoot: null,
    };
  }

  return {
    mode: "unregistered",
    label: "未在 Magpie 登记（独立目录）",
    canAutoApply: false,
    spec: null,
    dirty: false,
    branch: null,
    repoRoot: null,
  };
}

function updateCachePath(env = process.env) {
  return join(agentsRoot(env), "update-cache.json");
}

function summarizeReleaseBody(body) {
  if (typeof body !== "string" || !body.trim()) return "";
  return body
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.trimEnd())
    .filter((l) => !/^!\[|^<!--/.test(l.trim()))
    .join("\n")
    .trim()
    .slice(0, 600);
}

async function fetchJsonWithTimeout(url, fetchFn, timeoutMs = 4500, headers = {}) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  timer.unref?.();
  try {
    const res = await fetchFn(url, {
      signal: ac.signal,
      headers: {
        "accept": "application/json",
        "user-agent": "magpie-hud-lifecycle/1.0",
        ...headers,
      },
    });
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* ignore */ }
    return { ok: res.ok, status: res.status, json };
  } catch (error) {
    return { ok: false, status: 0, error: String(error?.message ?? error) };
  } finally {
    clearTimeout(timer);
  }
}

function buildUpdatePayload({ currentVersion, remoteSources, host, offline, cached = false, checkedAt }) {
  let latestVersion = null;
  let releaseUrl = `https://github.com/${GITHUB_REPO}/releases`;
  let releaseNotes = "";
  let publishedAt = null;
  let sourceUsed = null;

  for (const s of remoteSources) {
    if (s.status !== "ok" || !s.version) continue;
    if (!latestVersion || compareSemver(s.version, latestVersion) > 0) {
      latestVersion = s.version;
      sourceUsed = s.id;
    }
    if (s.releaseUrl) releaseUrl = s.releaseUrl;
    if (s.notes && !releaseNotes) releaseNotes = s.notes;
    if (s.publishedAt && !publishedAt) publishedAt = s.publishedAt;
  }

  const hostLatest = host?.hostUpdatedHistory?.[host.hostUpdatedHistory.length - 1]?.to ?? null;
  if (hostLatest && (!latestVersion || compareSemver(hostLatest, latestVersion) > 0)) {
    latestVersion = hostLatest;
    sourceUsed = sourceUsed || "magpie-host";
  }

  const cmp = latestVersion ? compareSemver(latestVersion, currentVersion) : null;
  const available = cmp === 1;

  return {
    currentVersion,
    latestVersion: latestVersion || currentVersion,
    available,
    offline,
    cached,
    checkedAt,
    sourceUsed,
    releaseUrl,
    releaseNotes,
    publishedAt,
    sources: remoteSources,
  };
}

export async function checkForUpdates({
  force = false,
  settings = readSettings(),
  env = process.env,
  fetchFn = fetch,
  pkgDir = PLUGIN_ROOT,
  nowFn = () => Date.now(),
} = {}) {
  const pkg = readPackageMeta(pkgDir);
  const host = readHostContext(env);
  const cacheFile = updateCachePath(env);
  const cachedData = readJsonSafe(cacheFile);
  const updCfg = settings?.updates ?? {};
  const intervalMs = Math.max(0, Number(updCfg.checkIntervalHours ?? 6)) * 3_600_000;
  const now = nowFn();

  const offline = env.MAGPIE_HUD_OFFLINE === "1" || env.MAGPIE_HUD_INTEL_OFFLINE === "1";
  if (offline) {
    const cachedSources = Array.isArray(cachedData?.sources) ? cachedData.sources : [];
    const out = buildUpdatePayload({
      currentVersion: pkg.version,
      remoteSources: cachedSources,
      host,
      offline: true,
      cached: Boolean(cachedData),
      checkedAt: cachedData?.checkedAt ?? now,
    });
    return out;
  }

  if (!force && cachedData && cachedData.currentVersion === pkg.version && intervalMs > 0 && now - (cachedData.checkedAt || 0) < intervalMs) {
    return { ...cachedData, cached: true, offline: false };
  }

  if (!force && updCfg.autoCheck === false && cachedData) {
    return { ...cachedData, cached: true, offline: false };
  }

  const preferCn = updCfg.useMirror === "cn" || (updCfg.useMirror !== "official" && host.chinaMirror);
  const npmPrimary = preferCn
    ? { id: "npmmirror", label: "npm 国内镜像", url: `https://registry.npmmirror.com/${encodeURIComponent(pkg.name)}/latest` }
    : { id: "npmjs", label: "npm 官方源", url: `https://registry.npmjs.org/${encodeURIComponent(pkg.name)}/latest` };
  const npmFallback = preferCn
    ? { id: "npmjs", label: "npm 官方源", url: `https://registry.npmjs.org/${encodeURIComponent(pkg.name)}/latest` }
    : { id: "npmmirror", label: "npm 国内镜像", url: `https://registry.npmmirror.com/${encodeURIComponent(pkg.name)}/latest` };

  const ghUrl = `https://api.github.com/repos/${GITHUB_REPO}/releases?per_page=10`;

  const probeNpm = async (spec) => {
    const r = await fetchJsonWithTimeout(spec.url, fetchFn);
    if (r.ok && r.json?.version) {
      return { id: spec.id, label: spec.label, status: "ok", version: String(r.json.version), checkedAt: now };
    }
    if (r.status === 404) {
      return { id: spec.id, label: spec.label, status: "not-published", error: "尚未发布到该 npm 仓库", checkedAt: now };
    }
    return { id: spec.id, label: spec.label, status: "error", error: r.error || `HTTP ${r.status}`, checkedAt: now };
  };

  const probeGitHub = async () => {
    const r = await fetchJsonWithTimeout(ghUrl, fetchFn);
    if (r.ok && Array.isArray(r.json)) {
      const rel = r.json.find((item) => !item.draft && typeof item.tag_name === "string" && item.tag_name.startsWith(RELEASE_TAG_PREFIX));
      if (!rel) {
        return { id: "github", label: "GitHub Releases", status: "not-published", error: "未找到 hud-v* 正式发行版", checkedAt: now };
      }
      const ver = rel.tag_name.slice(RELEASE_TAG_PREFIX.length).replace(/^v/, "");
      return {
        id: "github",
        label: "GitHub Releases",
        status: "ok",
        version: ver,
        releaseUrl: rel.html_url || `https://github.com/${GITHUB_REPO}/releases/tag/${rel.tag_name}`,
        notes: summarizeReleaseBody(rel.body),
        publishedAt: rel.published_at || null,
        checkedAt: now,
      };
    }
    if (r.status === 403 || r.status === 429) {
      return { id: "github", label: "GitHub Releases", status: "rate-limited", error: `GitHub API 限流 (HTTP ${r.status})`, checkedAt: now };
    }
    return { id: "github", label: "GitHub Releases", status: "error", error: r.error || `HTTP ${r.status}`, checkedAt: now };
  };

  const [primaryNpmRes, ghRes] = await Promise.all([probeNpm(npmPrimary), probeGitHub()]);
  const sources = [primaryNpmRes];
  if (primaryNpmRes.status !== "ok") {
    sources.push(await probeNpm(npmFallback));
  }
  sources.push(ghRes);

  const out = buildUpdatePayload({
    currentVersion: pkg.version,
    remoteSources: sources,
    host,
    offline: false,
    cached: false,
    checkedAt: now,
  });

  try {
    atomicWriteJson(cacheFile, out);
  } catch { /* ignore cache write error */ }

  return out;
}

function dirSizeStats(dir) {
  let files = 0;
  let bytes = 0;
  if (!existsSync(dir)) return { files, bytes };
  const walk = (d) => {
    for (const ent of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, ent.name);
      if (ent.isDirectory()) walk(p);
      else {
        files++;
        try { bytes += statSync(p).size; } catch { /* ignore */ }
      }
    }
  };
  walk(dir);
  return { files, bytes };
}

export function getDataStats(env = process.env) {
  const dir = agentsRoot(env);
  const managedNames = ["hud-settings.json", "update-cache.json", "quota-history.jsonl", "intel-cache.json", "channel", "bin"];
  const managedFiles = [];
  let fileCount = 0;
  let totalBytes = 0;

  for (const name of managedNames) {
    const p = join(dir, name);
    if (!existsSync(p)) continue;
    try {
      const st = statSync(p);
      if (st.isDirectory()) {
        const sub = dirSizeStats(p);
        fileCount += sub.files;
        totalBytes += sub.bytes;
        managedFiles.push({ name, path: p, files: sub.files, bytes: sub.bytes });
      } else {
        fileCount++;
        totalBytes += st.size;
        managedFiles.push({ name, path: p, files: 1, bytes: st.size });
      }
    } catch { /* ignore */ }
  }

  return { dir, exists: existsSync(dir), fileCount, totalBytes, managedFiles };
}

export async function getLifecycleStatus({
  forceCheck = false,
  settings = readSettings(),
  env = process.env,
  fetchFn = fetch,
  execFn = defaultExec,
  pkgDir = PLUGIN_ROOT,
  nowFn = () => Date.now(),
  root = channelRoot(env),
} = {}) {
  const pkg = readPackageMeta(pkgDir);
  const host = readHostContext(env);
  const install = detectInstallMode(pkgDir, host.entry, execFn);
  const update = await checkForUpdates({ force: forceCheck, settings, env, fetchFn, pkgDir, nowFn });
  const overview = channelsOverview(env, root);
  const hooked = overview.hooked ?? [];
  const installedCount = hooked.filter((h) => h.installed).length;
  const outdatedCount = hooked.filter((h) => h.needsUpdate).length;
  const detectedCount = hooked.filter((h) => h.detected).length;

  return {
    at: nowFn(),
    package: pkg,
    host,
    install,
    update,
    hooks: {
      hooked,
      installedCount,
      outdatedCount,
      detectedCount,
    },
    desktop: desktopStatus(),
    data: getDataStats(env),
  };
}

export async function applyPluginUpdate({
  settings = readSettings(),
  env = process.env,
  execFn = defaultExec,
  pkgDir = PLUGIN_ROOT,
  root = channelRoot(env),
  stopDesktopFn = stopAllHudProcesses,
  startDesktopFn = retryDesktop,
  port = 3477,
} = {}) {
  const pkg = readPackageMeta(pkgDir);
  const host = readHostContext(env);
  const install = detectInstallMode(pkgDir, host.entry, execFn);
  const steps = [];
  const wasDesktopAlive = desktopStatus().alive;
  let manualRequired = false;
  let command = null;

  // 1. 先停桌面 HUD，解除 Windows .exe 文件占用
  let stoppedHud = false;
  if (wasDesktopAlive || desktopBinary() != null) {
    try {
      const stopRes = stopDesktopFn({ keepWanted: true });
      stoppedHud = Boolean(stopRes?.stopped);
      steps.push({
        id: "stop-hud",
        label: "停止桌面 HUD 浮窗释放文件锁",
        status: "done",
        detail: stoppedHud ? "已优雅关闭运行中的桌面 HUD 进程" : "桌面 HUD 当前未在运行",
      });
    } catch (error) {
      steps.push({
        id: "stop-hud",
        label: "停止桌面 HUD 浮窗释放文件锁",
        status: "failed",
        detail: String(error?.message ?? error),
      });
    }
  } else {
    steps.push({ id: "stop-hud", label: "停止桌面 HUD 浮窗释放文件锁", status: "skipped", detail: "未检测到桌面二进制" });
  }

  // 2. 按安装形态执行更新
  let upgradeOk = false;
  if (install.mode === "npm" || install.mode === "github") {
    command = host.cliPath ? `"${host.cliPath}" plugin update` : "magpie plugin update";
    if (!host.cliPath) {
      manualRequired = true;
      steps.push({
        id: "upgrade-pkg",
        label: "通过 Magpie 升级插件包",
        status: "failed",
        detail: "未在 PATH 中找到 magpie CLI，请复制下方命令手动执行（或在 Magpie GUI 插件页点检查更新）。",
      });
    } else {
      const res = execFn(host.cliPath, ["plugin", "update"], { env, timeoutMs: 60_000 });
      if (res.ok) {
        upgradeOk = true;
        steps.push({ id: "upgrade-pkg", label: "通过 Magpie 升级插件包", status: "done", detail: "已调用 magpie plugin update 完成更新" });
      } else {
        manualRequired = true;
        steps.push({
          id: "upgrade-pkg",
          label: "通过 Magpie 升级插件包",
          status: "failed",
          detail: (res.stderr || res.stdout || "magpie plugin update 返回非零状态").trim().slice(0, 240),
        });
      }
    }
  } else if (install.mode === "local-git") {
    command = `git -C "${install.repoRoot}" pull --ff-only`;
    if (install.dirty) {
      manualRequired = true;
      steps.push({
        id: "upgrade-pkg",
        label: "安全保护：拉取 Git 最新提交",
        status: "failed",
        detail: `检测到本地仓库（${install.branch || "当前分支"}）有未提交改动，已自动跳过拉取以免覆盖你的代码。`,
      });
    } else {
      const pullRes = execFn("git", ["-C", install.repoRoot, "pull", "--ff-only"], { env, timeoutMs: 45_000 });
      if (pullRes.ok) {
        upgradeOk = true;
        steps.push({
          id: "upgrade-pkg",
          label: "拉取 Git 最新提交 (--ff-only)",
          status: "done",
          detail: pullRes.stdout.trim() || "本地仓库已同步至最新",
        });
      } else {
        manualRequired = true;
        steps.push({
          id: "upgrade-pkg",
          label: "拉取 Git 最新提交 (--ff-only)",
          status: "failed",
          detail: (pullRes.stderr || pullRes.stdout || "git pull 失败").trim().slice(0, 240),
        });
      }
    }
  } else {
    manualRequired = true;
    command = `magpie plugin add ${pkg.name}@latest`;
    steps.push({
      id: "upgrade-pkg",
      label: "升级插件本体",
      status: "skipped",
      detail: "当前以离线目录方式加载，请前往 GitHub Releases 下载新版本压缩包覆盖，或执行下方命令切换为托管包。",
    });
  }

  // 3. 同步所有已安装但过期的 Agent 钩子
  const syncRes = syncInstalledHooks(root, env);
  steps.push({
    id: "sync-hooks",
    label: "同步已安装的 Agent 钩子",
    status: syncRes.ok ? "done" : "failed",
    detail: `更新 ${syncRes.summary.updated} 路，跳过 ${syncRes.summary.skipped} 路${syncRes.summary.failed ? `，失败 ${syncRes.summary.failed} 路` : ""}`,
  });

  // 4. 若原本已启用桌面 HUD 且刚刚停过它，恢复拉起
  let restartedHud = false;
  if (settings?.enabled !== false && (wasDesktopAlive || upgradeOk) && desktopBinary() != null && port) {
    try {
      const stRes = startDesktopFn({ port });
      restartedHud = Boolean(stRes?.started);
      steps.push({
        id: "restart-hud",
        label: "恢复桌面 HUD 浮窗",
        status: restartedHud ? "done" : "skipped",
        detail: restartedHud ? `已重新拉起 HUD（PID ${stRes.pid}）` : (stRes?.reason || "未拉起"),
      });
    } catch (error) {
      steps.push({ id: "restart-hud", label: "恢复桌面 HUD 浮窗", status: "failed", detail: String(error?.message ?? error) });
    }
  }

  const lifecycle = await getLifecycleStatus({ forceCheck: upgradeOk, settings, env, execFn, pkgDir, root });
  return {
    ok: !steps.some((s) => s.status === "failed"),
    upgraded: upgradeOk,
    manualRequired,
    command,
    restartedHud,
    steps,
    lifecycle,
  };
}

export function setHostAutoUpdate({
  target = "magpie-hud",
  mode = "default",
  env = process.env,
  execFn = defaultExec,
  pkgDir = PLUGIN_ROOT,
} = {}) {
  if (!["on", "off", "default"].includes(mode)) {
    return { ok: false, error: "autoUpdate 模式只支持 on / off / default。" };
  }
  if (!["magpie-hud", "magpie-nest"].includes(target)) {
    return { ok: false, error: "只支持设置 magpie-hud 或 magpie-nest。" };
  }
  const host = readHostContext(env);
  const entry = target === "magpie-nest" ? host.nestEntry : host.entry;
  if (!entry) {
    return { ok: false, error: `${target} 尚未在 Magpie 的 plugins.json 中登记。` };
  }
  if (isLocalPathSpec(entry.spec) || (!host.cliPath && detectInstallMode(pkgDir, entry, execFn).mode.startsWith("local-"))) {
    return {
      ok: false,
      error: "当前插件以本地文件夹路径加载，Magpie 宿主的 autoupdate 仅对 npm / GitHub 托管包生效；本地版可通过鹊楼内「自动检查更新」或 git pull 同步。",
    };
  }
  if (!host.cliPath) {
    return {
      ok: false,
      error: "未在 PATH 找到 magpie CLI，请手动执行命令。",
      command: `magpie plugin autoupdate ${stripSpecTag(entry.spec) || target} ${mode}`,
    };
  }
  const pkgRef = stripSpecTag(entry.spec) || target;
  const res = execFn(host.cliPath, ["plugin", "autoupdate", pkgRef, mode], { env, timeoutMs: 15_000 });
  if (!res.ok) {
    return { ok: false, error: (res.stderr || res.stdout || "设置失败").trim() };
  }
  return { ok: true, target, mode, host: readHostContext(env) };
}

export function planUninstall({ env = process.env, root = channelRoot(env), pkgDir = PLUGIN_ROOT } = {}) {
  const pkg = readPackageMeta(pkgDir);
  const host = readHostContext(env);
  const desktop = desktopStatus();
  const overview = channelsOverview(env, root);
  const installedHooks = (overview.hooked ?? []).filter((h) => h.installed);
  const data = getDataStats(env);
  const removeTarget = host.entry?.spec ? stripSpecTag(host.entry.spec) || pkg.name : pkg.name;

  return {
    ok: true,
    dryRun: true,
    package: pkg,
    desktop: {
      alive: desktop.alive,
      pid: desktop.pid,
      binary: desktop.binary,
    },
    hooks: installedHooks.map((h) => ({ id: h.id, name: h.name, path: h.path })),
    data,
    host: {
      registered: host.registered,
      spec: host.entry?.spec ?? null,
      cliPath: host.cliPath,
      rmCommand: `magpie plugin rm ${JSON.stringify(removeTarget)}`,
    },
  };
}

export async function executeUninstall({
  stopDesktop = true,
  removeHooks = true,
  removeData = false,
  unregisterPlugin = true,
  env = process.env,
  root = channelRoot(env),
  pkgDir = PLUGIN_ROOT,
  execFn = defaultExec,
  stopDesktopFn = stopAllHudProcesses,
} = {}) {
  const plan = planUninstall({ env, root, pkgDir });
  const steps = [];
  let manualCommand = null;

  // 1. 停止桌面 HUD + 清空失败标记
  if (stopDesktop) {
    try {
      const stopRes = stopDesktopFn({ keepWanted: false });
      clearFailMark();
      steps.push({
        id: "stop-hud",
        label: "停止桌面 HUD 与小鹊浮窗",
        status: "done",
        detail: stopRes.stopped ? "已终止桌面 HUD 进程并解除文件占用" : "桌面 HUD 未在运行（已清理残留状态）",
      });
    } catch (error) {
      steps.push({ id: "stop-hud", label: "停止桌面 HUD 与小鹊浮窗", status: "failed", detail: String(error?.message ?? error) });
    }
  } else {
    steps.push({ id: "stop-hud", label: "停止桌面 HUD 与小鹊浮窗", status: "skipped", detail: "已跳过" });
  }

  // 2. 卸载三路托管 Agent 钩子
  if (removeHooks) {
    const hookRes = uninstallAllHooks(root, env);
    steps.push({
      id: "remove-hooks",
      label: "安全卸载 Agent 托管钩子（保留既有配置）",
      status: hookRes.ok ? "done" : "failed",
      detail: `已卸载 ${hookRes.summary.removed} 路钩子，跳过 ${hookRes.summary.skipped} 路未接入客户端`,
    });
  } else {
    steps.push({ id: "remove-hooks", label: "安全卸载 Agent 托管钩子", status: "skipped", detail: "按用户选择保留已接入钩子" });
  }

  // 3. 可选清理鹊楼个人配置与统计缓存（默认不删，充分尊重用户数据）
  if (removeData) {
    let removedCount = 0;
    const errors = [];
    for (const item of plan.data.managedFiles) {
      try {
        rmSync(item.path, { recursive: true, force: true });
        removedCount++;
      } catch (error) {
        errors.push(`${item.name}: ${error?.message ?? error}`);
      }
    }
    steps.push({
      id: "remove-data",
      label: "清除个人设置与统计缓存",
      status: errors.length === 0 ? "done" : "failed",
      detail: errors.length === 0 ? `已清理 ${removedCount} 项鹊楼托管数据` : errors.join("; "),
    });
  } else {
    steps.push({
      id: "remove-data",
      label: "个人设置与历史统计数据",
      status: "skipped",
      detail: `已保留在 ${plan.data.dir}（下次重装即刻恢复）`,
    });
  }

  // 4. 从 Magpie 注销插件
  if (unregisterPlugin) {
    if (!plan.host.registered) {
      steps.push({ id: "unregister", label: "从 Magpie 插件列表注销", status: "skipped", detail: "未在 Magpie plugins.json 中登记" });
    } else if (!plan.host.cliPath) {
      manualCommand = plan.host.rmCommand;
      steps.push({
        id: "unregister",
        label: "从 Magpie 插件列表注销",
        status: "skipped",
        detail: "未检测到 magpie CLI，请复制下方命令或在 Magpie「插件 → 已安装」中点击移除。",
      });
    } else {
      const targetArg = stripSpecTag(plan.host.spec) || plan.package.name;
      let rmRes = execFn(plan.host.cliPath, ["plugin", "rm", targetArg], { env, timeoutMs: 20_000 });
      if (!rmRes.ok && targetArg !== plan.package.name) {
        rmRes = execFn(plan.host.cliPath, ["plugin", "rm", plan.package.name], { env, timeoutMs: 20_000 });
      }
      if (rmRes.ok) {
        steps.push({ id: "unregister", label: "从 Magpie 插件列表注销", status: "done", detail: `已移除 ${basename(plan.host.spec || plan.package.name)}` });
      } else {
        manualCommand = plan.host.rmCommand;
        steps.push({
          id: "unregister",
          label: "从 Magpie 插件列表注销",
          status: "failed",
          detail: (rmRes.stderr || rmRes.stdout || "magpie plugin rm 执行失败，请使用下方命令或在 GUI 移除").trim().slice(0, 200),
        });
      }
    }
  } else {
    steps.push({ id: "unregister", label: "从 Magpie 插件列表注销", status: "skipped", detail: "已保留插件登记" });
  }

  return {
    ok: !steps.some((s) => s.status === "failed"),
    dryRun: false,
    steps,
    manualCommand,
  };
}

// CLI：node lib/lifecycle.mjs status|check|sync-hooks|clean-hooks|stop-hud
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , cmd = "status", ...rest] = process.argv;
  const force = rest.includes("--force");
  if (cmd === "stop-hud") {
    console.log(JSON.stringify(stopAllHudProcesses({ keepWanted: !rest.includes("--disable") }), null, 2));
  } else if (cmd === "sync-hooks") {
    console.log(JSON.stringify(syncInstalledHooks(channelRoot(), process.env), null, 2));
  } else if (cmd === "clean-hooks") {
    console.log(JSON.stringify(uninstallAllHooks(channelRoot(), process.env), null, 2));
  } else if (cmd === "check") {
    console.log(JSON.stringify(await checkForUpdates({ force: true }), null, 2));
  } else {
    console.log(JSON.stringify(await getLifecycleStatus({ forceCheck: force }), null, 2));
  }
}
