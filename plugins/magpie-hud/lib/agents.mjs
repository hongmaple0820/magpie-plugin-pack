// agent 注册表与「已安装」判定——与宿主 magpie 全量对齐（95+ 静态目录 + 动态同步宿主 applied/wsl）。
//
// 设计原则：
//   1. 静态表覆盖宿主 `magpie agents` 的全部内置 agent（含 CLI、桌面应用、IDE、插件形态）
//      及常见外部编码 agent，给出跨平台（Windows/macOS/Linux）确定数据目录。
//   2. 动态同步：当 `~/.config/magpie/applied.json` 或 `wsl.json` 存在时（遵循
//      `MAGPIE_AGENTS_HOME` 隔离，不污染空 HOME 测试），自动合并宿主实际检测到的
//      agent（含 `claude@wsl:Ubuntu-24.04`、`hermes@wsl:Ubuntu-24.04`、`claude#mem`
//      及未来新版 magpie 新增的任意 agent），始终与宿主保持一致。
//   3. 注意边界：「已安装」= 数据目录存在或宿主已登记；「可扫描会话」取决于是否有对应
//      转录/数据库扫描器（见 lib/clients.mjs）；「可发消息」目前支持 Claude Code / Codex / DSH。
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { execFile } from "node:child_process";
import { join } from "node:path";
import { homedir } from "node:os";
import { CLIENTS } from "./clients.mjs";

function homeDir() {
  return process.env.MAGPIE_AGENTS_HOME || homedir();
}

function isIsolatedTest() {
  return Boolean(process.env.MAGPIE_AGENTS_HOME);
}

// 跳过的巨型缓存目录，防止同步递归扫描阻塞 Bun/Node 事件循环
const SKIP_DIRS = new Set([
  "node_modules", ".git", "Cache", "Code Cache", "GPUCache", "CachedData",
  "DawnCache", "GrShaderCache", "ShaderCache", "blob_storage", "Service Worker",
  "Crashpad", "IndexedDB", "Local Storage", "Session Storage", "logs", "backups",
  "auto-backups", "snapshots", "CachedExtensions", "CachedExtensionVSIXs", "WebStorage",
]);

// 运行中进程名 → Agent ID 精确映射（Windows/macOS/Linux 小写去后缀精确匹配，避免误伤 claudeweb / gemini-web2api 等无关进程）
const PROCESS_EXACT_MAP = new Map([
  ["antigravity", "antigravity"],
  ["antigravity-cli", "antigravity"],
  ["agy", "antigravity"],
  ["codex", "codex"],
  ["codex-cli", "codex"],
  ["codex-desktop", "codex"],
  ["claude", "claude"],
  ["claude-code", "claude"],
  ["claude-desktop", "claude-desktop"],
  ["dsh", "dsh"],
  ["deepseek harness", "dsh"],
  ["opencode", "opencode"],
  ["mimocode", "mimocode"],
  ["gemini", "gemini"],
  ["gemini-cli", "gemini"],
  ["qwen", "qwen"],
  ["qwen-code", "qwen"],
  ["cursor", "cursor"],
  ["trae cn", "trae-cn"],
  ["trae-cn", "trae-cn"],
  ["trae", "trae"],
  ["windsurf", "windsurf"],
  ["codebuddy", "codebuddy"],
  ["workbuddy", "workbuddy"],
  ["qoder", "qoder"],
  ["zcode", "zcode"],
  ["zed", "zed"],
  ["kiro", "kiro"],
  ["cherrystudio", "cherrystudio"],
  ["cherry studio", "cherrystudio"],
  ["obsidian", "obsidian"],
  ["alma", "alma"],
  ["openclaw", "openclaw"],
  ["astrbot", "astrbot"],
  ["kestrel", "kestrel"],
  ["kestrel-server", "kestrel"],
  ["kestrel-desktop", "kestrel"],
  ["code", "vscode"],
]);

/** 精确匹配进程名（支持传完整路径或带 .exe 后缀的进程名） */
export function matchProcessName(rawName) {
  const base = String(rawName ?? "")
    .trim()
    .split(/[\\/]/)
    .pop()
    .replace(/\.exe$/i, "")
    .toLowerCase();
  if (!base) return null;
  return PROCESS_EXACT_MAP.get(base) ?? null;
}

// 统一跨平台目录助记：全部为相对 home 的路径片段，宁缺不猜。
export const AGENTS = {
  // ── 核心 CLI / 主流编码 Agent ─────────────────────────────────────────
  claude: { name: "Claude Code", dirs: [".claude"], transcripts: [".claude/projects"] },
  "claude-desktop": { name: "Claude Desktop", dirs: ["AppData/Local/Claude", "AppData/Roaming/Claude", "Library/Application Support/Claude", ".config/Claude"] },
  "claude-science": { name: "Claude Science", dirs: [".claude-science"] },
  "claude#mem": { name: "Claude Code · mem", dirs: [".claude-mem"] },
  codex: { name: "Codex", dirs: [".codex"], transcripts: [".codex/sessions"] },
  dsh: { name: "DeepSeek Harness", dirs: [".dsh"], transcripts: [".dsh/sessions"] },
  gemini: { name: "Gemini CLI", dirs: [".gemini/settings.json", ".gemini/tmp", ".gemini"], transcripts: [".gemini/tmp"] },
  antigravity: { name: "Antigravity", dirs: [".antigravity", ".gemini/antigravity"], transcripts: [".gemini/antigravity/brain"] },
  agy: { name: "Antigravity CLI", dirs: [".gemini/antigravity-cli"], transcripts: [".gemini/antigravity-cli/brain"] },
  opencode: { name: "OpenCode", dirs: [".config/opencode", ".local/share/opencode", ".opencode", "AppData/Roaming/opencode"], transcripts: [".local/share/opencode/opencode.db", ".local/share/opencode/storage/session"] },
  openchamber: { name: "OpenChamber", dirs: [".config/openchamber", ".openchamber"] },
  mimocode: { name: "MiMo Code", dirs: [".config/mimocode", ".local/share/mimocode", ".mimocode"], transcripts: [".local/share/mimocode/mimocode.db"] },
  kilo: { name: "Kilo Code", dirs: [".config/kilo", ".local/share/kilo", ".kilocode"], transcripts: [".local/share/kilo/kilo.db"] },
  qwen: { name: "Qwen Code", dirs: [".qwen"], transcripts: [".qwen/projects"] },
  kimi: { name: "Kimi Code", dirs: [".kimi", ".kimi-code"], transcripts: [".kimi/sessions", ".kimi-code/sessions"] },
  "kimi-code-desktop": { name: "Kimi Code Desktop", dirs: [".kimi-desktop", "AppData/Roaming/Kimi", "Library/Application Support/Kimi"] },
  workbuddy: { name: "WorkBuddy", dirs: [".workbuddy"], transcripts: [".workbuddy/projects"] },
  "workbuddy-ai": { name: "WorkBuddy AI", dirs: [".workbuddy-ai"], transcripts: [".workbuddy-ai/projects"] },
  codebuddy: { name: "CodeBuddy", dirs: [".codebuddy"], transcripts: [".codebuddy/projects"] },
  zcode: { name: "ZCode", dirs: [".zcode"], transcripts: [".zcode/cli/db/db.sqlite"] },
  grok: { name: "Grok Build", dirs: [".grok"] },
  "grok-app": { name: "Grok App", dirs: [".grok-app", "AppData/Roaming/Grok", "Library/Application Support/Grok"] },
  openclaw: { name: "OpenClaw", dirs: [".openclaw", ".clawdbot"], transcripts: [".openclaw/agents"] },
  pi: { name: "Pi", dirs: [".pi/agent", ".pi"], transcripts: [".pi/agent/sessions"] },
  omp: { name: "omp", dirs: [".omp/agent", ".omp"], transcripts: [".omp/agent/sessions"] },
  omo: { name: "OmO", dirs: [".config/omo", ".omo"] },
  goose: { name: "Goose", dirs: [".config/goose", ".local/share/goose", "AppData/Roaming/Block/goose", ".goose"], transcripts: [".local/share/goose/sessions/sessions.db", "AppData/Roaming/Block/goose/data/sessions/sessions.db"] },
  hermes: { name: "Hermes Agent", dirs: [".hermes"], transcripts: [".hermes/state.db"] },
  droid: { name: "Droid", dirs: [".factory", ".droid"], transcripts: [".factory/sessions"] },
  cline: { name: "Cline", dirs: [".cline", "Documents/Cline", "AppData/Roaming/Code/User/globalStorage/saoudrizwan.claude-dev", "Library/Application Support/Code/User/globalStorage/saoudrizwan.claude-dev"], transcripts: [".cline/data/sessions", ".cline/data/tasks"] },
  roo: { name: "Roo Code", dirs: [".roo", "AppData/Roaming/Code/User/globalStorage/rooveterinaryinc.roo-cline", "Library/Application Support/Code/User/globalStorage/rooveterinaryinc.roo-cline"] },
  qoder: { name: "Qoder", dirs: [".qoder", "AppData/Roaming/Qoder", "Library/Application Support/Qoder"], transcripts: [".qoder/projects"] },
  "qoder-cn": { name: "Qoder CN", dirs: [".qoder-cn", "AppData/Roaming/QoderCN", "Library/Application Support/QoderCN"], transcripts: [".qoder-cn/projects"] },
  trae: { name: "TRAE", dirs: [".trae", "AppData/Roaming/Trae", "AppData/Roaming/TRAE", "Library/Application Support/Trae"] },
  "trae-cn": { name: "TRAE CN", dirs: [".trae-cn", "AppData/Roaming/Trae CN", "Library/Application Support/Trae CN"] },
  devin: { name: "Devin", dirs: [".devin", ".local/share/devin", ".config/devin"], transcripts: [".local/share/devin/cli/sessions.db"] },
  copilot: { name: "Copilot CLI", dirs: [".copilot", ".config/github-copilot"], transcripts: [".copilot/session-state"] },
  "copilot-jetbrains": { name: "Copilot (JetBrains)", dirs: [".config/github-copilot/intellij", "AppData/Local/github-copilot"] },
  cursor: { name: "Cursor CLI", dirs: [".cursor", "AppData/Roaming/Cursor", "Library/Application Support/Cursor"], transcripts: [".cursor/chats", ".cursor/projects"] },
  "cursor-local": { name: "Cursor Private Inference", dirs: [".cursor-local"] },

  // ── IDE 与编辑器宿主 ──────────────────────────────────────────────────
  vscode: { name: "VS Code", dirs: ["AppData/Roaming/Code/User", "Library/Application Support/Code/User", ".config/Code/User"] },
  "vscode-insiders": { name: "VS Code Insiders", dirs: ["AppData/Roaming/Code - Insiders/User", "Library/Application Support/Code - Insiders/User", ".config/Code - Insiders/User"] },
  vscodium: { name: "VSCodium", dirs: ["AppData/Roaming/VSCodium/User", "Library/Application Support/VSCodium/User", ".config/VSCodium/User"] },
  zed: { name: "Zed", dirs: [".config/zed", ".zed", "AppData/Roaming/Zed", "Library/Application Support/Zed"] },
  windsurf: { name: "Windsurf", dirs: [".codeium/windsurf", ".windsurf", "AppData/Roaming/Windsurf", "Library/Application Support/Windsurf"] },
  deveco: { name: "DevEco Code", dirs: [".deveco", ".config/deveco"] },
  air: { name: "JetBrains Air", dirs: [".config/jetbrains-air", ".jetbrains-air"] },
  "air-ide": { name: "Air (JetBrains IDEs)", dirs: [".config/air-ide", ".air-ide"] },
  obsidian: { name: "Obsidian", dirs: ["AppData/Roaming/obsidian", "Library/Application Support/obsidian", ".config/obsidian"] },
  cherrystudio: { name: "Cherry Studio", dirs: ["AppData/Roaming/CherryStudio", "Library/Application Support/CherryStudio", ".config/CherryStudio"] },
  raycast: { name: "Raycast", dirs: ["Library/Application Support/com.raycast.macos", ".config/raycast"] },

  // ── 宿主 magpie 扩展生态（与 `magpie agents` 全量表对齐） ──────────────
  astrbot: { name: "AstrBot", dirs: [".astrbot"] },
  jcode: { name: "jcode", dirs: [".jcode"] },
  t3code: { name: "T3 Code", dirs: [".t3"] },
  crush: { name: "Crush", dirs: [".config/crush", ".crush"] },
  dim: { name: "Dim", dirs: [".dim", ".config/dim"] },
  stepcode: { name: "StepCode", dirs: [".stepcode", ".config/stepcode"] },
  mothx: { name: "MothX", dirs: [".mothx", ".config/mothx"] },
  penguin: { name: "PenguinHarness", dirs: [".penguin", ".config/penguin"] },
  aside: { name: "Aside", dirs: [".aside", ".config/aside"] },
  "prime-agent": { name: "Prime Agent", dirs: [".prime-agent", ".config/prime-agent"] },
  mu: { name: "mu", dirs: [".mu", ".config/mu"] },
  "zoo-code": { name: "Zoo Code", dirs: [".zoo-code", ".config/zoo-code"] },
  "ds-bot": { name: "DS Bot", dirs: [".ds-bot", ".config/ds-bot"] },
  reasonix: { name: "Reasonix Studio", dirs: [".reasonix", "AppData/Roaming/Reasonix", "Library/Application Support/Reasonix"] },
  commandcode: { name: "Command Code", dirs: [".commandcode", ".config/commandcode"] },
  fx: { name: "fx", dirs: [".fx", ".config/fx"] },
  morph: { name: "Mister Morph", dirs: [".morph", ".config/morph"] },
  muse: { name: "Muse Code", dirs: [".muse", ".config/muse"] },
  empryo: { name: "Empryo", dirs: [".empryo", ".config/empryo"] },
  nanobot: { name: "nanobot", dirs: [".nanobot", ".config/nanobot"] },
  miniq: { name: "miniQ", dirs: [".miniq", ".config/miniq"] },
  paimon: { name: "Paimon", dirs: [".paimon", ".config/paimon"] },
  ante: { name: "Ante", dirs: [".ante", ".config/ante"] },
  qwenpaw: { name: "QwenPaw", dirs: [".qwenpaw", ".config/qwenpaw"] },
  vibe: { name: "Mistral Vibe", dirs: [".vibe", ".config/vibe"] },
  "minimax-code": { name: "MiniMax Code", dirs: [".minimax-code", ".config/minimax-code"] },
  kigi: { name: "Kigi", dirs: [".kigi", ".config/kigi"] },
  pencil: { name: "Pencil", dirs: [".pencil", "AppData/Roaming/Pencil", "Library/Application Support/Pencil"] },
  paseo: { name: "Paseo", dirs: [".paseo", ".config/paseo"] },
  openpencil: { name: "OpenPencil", dirs: [".openpencil", ".config/openpencil"] },
  openbot: { name: "OpenBot", dirs: [".openbot", ".config/openbot"] },
  "craft-agents": { name: "Craft Agents", dirs: [".craft-agents", ".config/craft-agents"] },
  "tuanjie-cowork": { name: "Tuanjie Cowork", dirs: [".tuanjie-cowork", "AppData/Roaming/TuanjieCowork"] },
  newmax: { name: "NewMax", dirs: [".newmax", ".config/newmax"] },
  liveagent: { name: "LiveAgent", dirs: [".liveagent", ".config/liveagent"] },
  kirocrew: { name: "Kiro Crew", dirs: [".kirocrew"] },
  openmausbot: { name: "OpenMausBot", dirs: [".openmausbot", ".config/openmausbot"] },
  avibe: { name: "Avibe", dirs: [".avibe", ".config/avibe"] },
  kun: { name: "Kun", dirs: [".kun", ".config/kun"] },
  "nowledge-mem": { name: "Nowledge Mem", dirs: [".nowledge-mem", ".config/nowledge-mem"] },
  hanako: { name: "OpenHanako", dirs: [".hanako", ".openhanako", ".config/hanako"] },
  atomcode: { name: "AtomCode", dirs: [".atomcode", ".config/atomcode"] },
  "open-code-review": { name: "Open Code Review", dirs: [".open-code-review", ".config/open-code-review"] },
  snow: { name: "Snow CLI", dirs: [".snow", ".config/snow"] },
  alma: { name: "Alma", dirs: [".alma", "AppData/Roaming/Alma", "Library/Application Support/Alma"] },
  shelley: { name: "Shelley", dirs: [".shelley", ".config/shelley"] },
  cindy: { name: "Cindy", dirs: [".cindy", ".config/cindy"] },
  aionui: { name: "AionUi", dirs: [".aionui", "AppData/Roaming/AionUi", "Library/Application Support/AionUi"] },
  lody: { name: "Lody", dirs: [".lody", ".config/lody"] },

  // ── 常见社区编码 Agent + 宿主补齐 + 宿主自身 ──────────────────────────
  bub: { name: "Bub", dirs: [".bub", ".config/bub"] },
  "pi-desktop": { name: "PI-Desktop", dirs: [".pi-desktop", "AppData/Roaming/PI-Desktop", "Library/Application Support/PI-Desktop"] },
  orca: { name: "Orca", dirs: [".orca", ".config/orca", "AppData/Roaming/Orca", "Library/Application Support/Orca"] },
  continue: { name: "Continue", dirs: [".continue"] },
  aider: { name: "Aider", dirs: [".aider"] },
  amp: { name: "Amp", dirs: [".amp", ".config/amp"] },
  kiro: { name: "Kiro", dirs: [".kiro", "AppData/Roaming/Kiro", "Library/Application Support/Kiro"] },
  kestrel: { name: "Kestrel · 隼枢", dirs: [".kestrel", ".local-mcp-hub"], transcripts: [".kestrel/brain.db", ".local-mcp-hub/brain.db"] },
  magpie: { name: "magpie", dirs: [".config/magpie"] },
};

const RECENT_MS = 7 * 86_400_000;
const DETECT_CACHE_TTL_MS = 15_000;
const RUNTIME_CACHE_TTL_MS = 8_000;

let detectCache = null; // { home, at, list }
let liveProcsCache = { at: 0, ids: new Set(), inflight: null };
let magpieCliCache = { at: 0, map: new Map(), inflight: null };

export function invalidateAgentsCache() {
  detectCache = null;
}

function newestUnder(target, depth = 1) {
  let newest = 0;
  try {
    const st = statSync(target);
    if (st.isFile()) return st.mtimeMs;
    // 注意：空目录自身 mtime 不算「有近期文件活动」（保留既有语义与 agents.test.mjs 契约）
  } catch {
    return 0;
  }
  const walk = (d, level) => {
    if (level > depth) return;
    let entries;
    try { entries = readdirSync(d, { withFileTypes: true }); } catch { return; }
    const limit = Math.min(entries.length, 120);
    for (let i = 0; i < limit; i++) {
      const e = entries[i];
      if (e.isDirectory() && SKIP_DIRS.has(e.name)) continue;
      const p = join(d, e.name);
      try {
        const st = statSync(p);
        if (st.mtimeMs > newest) newest = st.mtimeMs;
        if (e.isDirectory() && level < depth) walk(p, level + 1);
      } catch { /* 无权限等，跳过 */ }
    }
  };
  walk(target, 0);
  return newest;
}

function execAsync(cmd, args, timeout = 4000) {
  return new Promise((resolve) => {
    try {
      execFile(cmd, args, { timeout, windowsHide: true, maxBuffer: 2 * 1024 * 1024 }, (err, stdout) => {
        if (err) resolve("");
        else resolve(String(stdout ?? ""));
      });
    } catch {
      resolve("");
    }
  });
}

/**
 * 异步扫描本机活进程（非阻塞、8s 缓存；隔离测试下跳过）。
 */
export function refreshLiveProcesses() {
  if (isIsolatedTest()) return Promise.resolve(liveProcsCache.ids);
  if (liveProcsCache.inflight) return liveProcsCache.inflight;
  if (Date.now() - liveProcsCache.at < RUNTIME_CACHE_TTL_MS) return Promise.resolve(liveProcsCache.ids);

  liveProcsCache.inflight = (async () => {
    const found = new Set();
    try {
      const out = process.platform === "win32"
        ? await execAsync("tasklist", ["/FO", "CSV", "/NH"], 3500)
        : await execAsync("ps", ["-eo", "comm="], 3000);
      const lines = out.split(/\r?\n/);
      for (const raw of lines) {
        if (!raw.trim()) continue;
        const name = process.platform === "win32"
          ? (raw.split(",")[0] || "").replace(/^"|"$/g, "")
          : raw.trim();
        const agentId = matchProcessName(name);
        if (agentId) found.add(agentId);
      }
      liveProcsCache.ids = found;
      liveProcsCache.at = Date.now();
    } catch { /* ignore */ } finally {
      liveProcsCache.inflight = null;
    }
    return liveProcsCache.ids;
  })();
  return liveProcsCache.inflight;
}

// 名称 → id 反向查找表，用于解析 `magpie agents` CLI 输出
const NAME_TO_ID = (() => {
  const m = new Map();
  for (const [id, spec] of Object.entries(AGENTS)) {
    m.set(spec.name.toLowerCase(), id);
    m.set(id.toLowerCase(), id);
  }
  return m;
})();

function slugifyAgentName(name) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "agent";
}

/**
 * 异步同步宿主 `magpie agents` 输出（解析当前配置模型与检测状态，60s 缓存）。
 */
export function refreshMagpieCliAgents(force = false) {
  if (isIsolatedTest()) return Promise.resolve(magpieCliCache.map);
  if (magpieCliCache.inflight) return magpieCliCache.inflight;
  if (!force && Date.now() - magpieCliCache.at < 60_000) return Promise.resolve(magpieCliCache.map);

  magpieCliCache.inflight = (async () => {
    try {
      const bin = process.platform === "win32" ? "magpie.com" : "magpie";
      let out = await execAsync(bin, ["agents"], 5000);
      if (!out && process.platform === "win32") out = await execAsync("magpie", ["agents"], 5000);
      if (out) {
        const next = new Map();
        for (const line of out.split(/\r?\n/)) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          const cols = trimmed.split(/\s{2,}/);
          const displayName = cols[0]?.trim();
          if (!displayName || displayName.startsWith("magpie ")) continue;
          const rest = cols.slice(1).join("  ");
          const detected = !/not detected/i.test(rest);
          const id = NAME_TO_ID.get(displayName.toLowerCase()) || slugifyAgentName(displayName);
          next.set(id, {
            id,
            name: displayName,
            detected,
            model: detected ? (cols[1] || "").trim() : "",
            configPath: detected ? (cols[2] || "").trim() : "",
          });
        }
        if (next.size > 0) {
          magpieCliCache.map = next;
          magpieCliCache.at = Date.now();
          detectCache = null;
        }
      }
    } catch { /* ignore */ } finally {
      magpieCliCache.inflight = null;
    }
    return magpieCliCache.map;
  })();
  return magpieCliCache.inflight;
}

export async function refreshAgentsRuntime(force = false) {
  await Promise.all([refreshLiveProcesses(), refreshMagpieCliAgents(force)]);
  if (force) detectCache = null;
  return detectAgents({ force });
}

function readJsonSafe(path) {
  try {
    if (!existsSync(path)) return null;
    const j = JSON.parse(readFileSync(path, "utf8"));
    return j && typeof j === "object" ? j : null;
  } catch {
    return null;
  }
}

/**
 * 动态读取宿主 `~/.config/magpie/{applied.json,wsl.json}`，把宿主检测到或已配置过的
 * agent（包含 WSL 实例如 `claude@wsl:Ubuntu-24.04` 及未来版本新增 agent）同步进来。
 * 严格限定在 homeDir() 下，保证 MAGPIE_AGENTS_HOME 隔离测试 100% 确定性。
 */
function readHostMagpieAgents(home) {
  const mpDir = join(home, ".config", "magpie");
  const extra = new Map(); // id → { atMs, dir, wslDistro, baseId }

  const applied = readJsonSafe(join(mpDir, "applied.json"));
  if (applied) {
    for (const [id, info] of Object.entries(applied)) {
      if (!id || typeof id !== "string") continue;
      const atMs = info?.at ? Date.parse(info.at) || 0 : 0;
      const wslMatch = /^([^@]+)@wsl:(.+)$/.exec(id);
      extra.set(id, {
        atMs,
        dir: null,
        baseId: wslMatch ? wslMatch[1] : id.split("#")[0],
        wslDistro: wslMatch ? wslMatch[2] : null,
      });
    }
  }

  const wsl = readJsonSafe(join(mpDir, "wsl.json"));
  if (wsl) {
    for (const [distroKey, d] of Object.entries(wsl)) {
      const distro = d?.name || distroKey;
      const has = d?.has;
      if (!has || typeof has !== "object") continue;
      const foundBases = new Set();
      for (const [k, v] of Object.entries(has)) {
        if (!v) continue;
        if (k.startsWith("bin:")) foundBases.add(k.slice(4));
        else if (k.startsWith("dir:.")) foundBases.add(k.slice(5));
      }
      for (const baseId of foundBases) {
        const id = `${baseId}@wsl:${distro}`;
        if (!extra.has(id)) {
          const uncDir = d?.root && d?.home ? `${d.root}${d.home.replace(/\//g, "\\")}\\.${baseId}` : null;
          extra.set(id, { atMs: 0, dir: uncDir, baseId, wslDistro: distro });
        }
      }
    }
  }
  return extra;
}

export function agentName(id) {
  if (!id) return "";
  if (AGENTS[id]?.name) return AGENTS[id].name;
  const wslMatch = /^([^@]+)@wsl:(.+)$/.exec(id);
  if (wslMatch) {
    const base = AGENTS[wslMatch[1]]?.name ?? wslMatch[1];
    return `${base} · WSL ${wslMatch[2]}`;
  }
  const hashMatch = /^([^#]+)#(.+)$/.exec(id);
  if (hashMatch) {
    const base = AGENTS[hashMatch[1]]?.name ?? hashMatch[1];
    return `${base} · ${hashMatch[2]}`;
  }
  return id;
}

/**
 * 本机各 agent 的安装与活动情况（静态全量表 + 宿主 magpie 动态同步）。
 * @returns {Array<{id, name, installed, dir, lastActiveMs, active, transcripts, scanner, hostSynced}>}
 */
export function detectAgents(opts = {}) {
  const home = homeDir();
  const now = Date.now();
  const force = Boolean(opts?.force);
  if (!force && !isIsolatedTest() && detectCache && detectCache.home === home && now - detectCache.at < DETECT_CACHE_TTL_MS) {
    // 后台触发异步刷新活进程与宿主 CLI 列表（不阻塞当前请求）
    refreshLiveProcesses().catch(() => {});
    refreshMagpieCliAgents(false).catch(() => {});
    return detectCache.list;
  }
  if (!isIsolatedTest()) {
    refreshLiveProcesses().catch(() => {});
    refreshMagpieCliAgents(false).catch(() => {});
  }

  const hostExtra = readHostMagpieAgents(home);
  const liveProcs = isIsolatedTest() ? new Set() : liveProcsCache.ids;
  const cliMap = isIsolatedTest() ? new Map() : magpieCliCache.map;
  const out = [];
  const seen = new Set();

  for (const [id, spec] of Object.entries(AGENTS)) {
    seen.add(id);
    let foundDir = null;
    for (const rel of spec.dirs) {
      const p = join(home, rel);
      if (existsSync(p)) { foundDir = p; break; }
    }
    const hostInfo = hostExtra.get(id);
    const cliInfo = cliMap.get(id);
    const running = liveProcs.has(id);
    const dirMtime = foundDir ? newestUnder(foundDir) : 0;
    const lastActiveMs = Math.max(dirMtime, hostInfo?.atMs ?? 0);
    const installed = !!foundDir || !!hostInfo || Boolean(cliInfo?.detected) || running;
    out.push({
      id,
      name: spec.name,
      installed,
      running,
      dir: foundDir ?? hostInfo?.dir ?? (cliInfo?.configPath || null),
      lastActiveMs: lastActiveMs || null,
      active: running || (!!lastActiveMs && now - lastActiveMs < RECENT_MS),
      transcripts: spec.transcripts ?? [],
      scanner: Boolean(CLIENTS[id]),
      hostSynced: !!hostInfo || Boolean(cliInfo?.detected),
      magpieModel: cliInfo?.model || "",
      magpieSupported: cliMap.size ? cliMap.has(id) : true,
    });
  }

  // 追加宿主 magpie 动态发现的 agent（如 WSL 实例 `claude@wsl:Ubuntu-24.04` 或新版 magpie 新增 agent）
  for (const [id, hostInfo] of hostExtra.entries()) {
    if (seen.has(id)) continue;
    seen.add(id);
    const lastActiveMs = hostInfo.atMs || 0;
    out.push({
      id,
      name: agentName(id),
      installed: true,
      running: false,
      dir: hostInfo.dir ?? null,
      lastActiveMs: lastActiveMs || null,
      active: !!lastActiveMs && now - lastActiveMs < RECENT_MS,
      transcripts: [],
      scanner: Boolean(CLIENTS[id] || (hostInfo.baseId && CLIENTS[hostInfo.baseId])),
      hostSynced: true,
      magpieModel: "",
      magpieSupported: true,
    });
  }

  // 追加宿主 `magpie agents` CLI 中未来可能新增的任意 agent
  for (const [id, cliInfo] of cliMap.entries()) {
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      name: cliInfo.name || agentName(id),
      installed: Boolean(cliInfo.detected),
      running: liveProcs.has(id),
      dir: cliInfo.configPath || null,
      lastActiveMs: cliInfo.detected ? now : null,
      active: Boolean(cliInfo.detected),
      transcripts: [],
      scanner: Boolean(CLIENTS[id]),
      hostSynced: Boolean(cliInfo.detected),
      magpieModel: cliInfo.model || "",
      magpieSupported: true,
    });
  }

  out.sort((a, b) =>
    (Number(b.running) - Number(a.running)) ||
    (Number(b.installed) - Number(a.installed)) ||
    (Number(b.active) - Number(a.active)) ||
    a.name.localeCompare(b.name)
  );
  if (!isIsolatedTest()) detectCache = { home, at: now, list: out };
  return out;
}
