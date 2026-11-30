// 扩展多 Agent 会话扫描器（零外部依赖，严格遵守 mtime 诚实口径）。
//
// 覆盖宿主 magpie 生态中带有本地 JSON / JSONL / SQLite 会话落盘的主流 coding agent：
//   - 文件转录：Gemini CLI、Qwen Code、CodeBuddy、WorkBuddy、WorkBuddy AI、
//              Cline (v3/v4)、Roo Code、Qoder、Qoder CN、Kimi Code、OpenClaw、
//              Pi、omp、Factory Droid、Copilot CLI、OpenCode 旧版 JSON
//   - 本地 SQLite（仅在 .db/.sqlite 文件真实存在时惰性加载 Node 内置 `node:sqlite`，
//              Node <22.5 自动降级跳过，不报错）：
//              OpenCode、MiMo Code、Kilo Code、ZCode、Goose、Hermes Agent、Devin
//
// 诚实性契约：这些客户端暂未接入实时事件流/签到，因此全部经由 `mtimeRow` 输出
// `source.kind = "mtime"`、`phase = "unknown"`、`unknown.reason = "no-truth-source"`，
// 保证 tools/check/honesty.mjs 零违例。
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { foldGeminiSession, foldOpenCodeDbTruth, foldQwenTranscript } from "../truth/extra-truth.mjs";
import { CLI_AGENT_SPECS, isCliAvailable } from "../delivery/cli-agents.mjs";

const DB_SESSION_LIMIT = 25;
const sqliteCache = new Map(); // dbPath → { key, rows }

let sqliteModPromise = null;
async function loadSqlite() {
  if (!sqliteModPromise) {
    sqliteModPromise = import("node:sqlite").catch(() => null);
  }
  return sqliteModPromise;
}

function cleanPromptText(raw, maxChars) {
  if (typeof raw !== "string") return "";
  let s = raw
    .replace(/<system-reminder[\s\S]*?<\/system-reminder>/gi, " ")
    .replace(/<user_info>[\s\S]*?<\/user_info>/gi, " ")
    .replace(/<context>[\s\S]*?<\/context>/gi, " ")
    .replace(/#conversationId\{[^}]*\}/g, "")
    .replace(/#senderId\{[^}]*\}/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (s.length > maxChars) s = s.slice(0, maxChars);
  return s;
}

function toMs(v) {
  if (v == null) return 0;
  if (typeof v === "number" && Number.isFinite(v)) {
    if (v <= 0) return 0;
    return v < 1e11 ? Math.round(v * 1000) : Math.round(v);
  }
  if (typeof v === "string") {
    const n = Number(v);
    if (Number.isFinite(n) && n > 0) return n < 1e11 ? Math.round(n * 1000) : Math.round(n);
    const parsed = Date.parse(v);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }
  return 0;
}

function extractTextFromContent(c) {
  if (typeof c === "string") return c;
  if (Array.isArray(c)) {
    for (const part of c) {
      if (typeof part === "string" && part.trim()) return part;
      if (part && typeof part === "object") {
        if (typeof part.text === "string" && part.text.trim()) return part.text;
        if (typeof part.content === "string" && part.content.trim()) return part.content;
      }
    }
  }
  if (c && typeof c === "object") {
    if (typeof c.text === "string") return c.text;
    if (Array.isArray(c.parts)) return extractTextFromContent(c.parts);
    if (c.content != null) return extractTextFromContent(c.content);
  }
  return "";
}

function readTextSafe(file, maxBytes = 64 * 1024) {
  try {
    const raw = readFileSync(file, "utf8");
    return raw.length > maxBytes ? raw.slice(0, maxBytes) : raw;
  } catch {
    return "";
  }
}

function readDirSafe(dir) {
  try {
    return readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

function statSafe(p) {
  try {
    return statSync(p);
  } catch {
    return null;
  }
}

function dbStatKey(dbFile) {
  const base = statSafe(dbFile);
  if (!base) return null;
  const wal = statSafe(dbFile + "-wal");
  return {
    size: base.size + (wal?.size ?? 0),
    mtimeMs: Math.max(base.mtimeMs, wal?.mtimeMs ?? 0),
  };
}

function cliReachability(client, fallbackReason) {
  const spec = CLI_AGENT_SPECS[client];
  if (!spec) {
    return { reachable: false, reason: fallbackReason || `${client} 暂未接入消息投递通道（只读监控）。` };
  }
  if (isCliAvailable(client)) {
    return { reachable: true, reason: `${spec.name} CLI 已就绪，支持发消息与继续会话。` };
  }
  return { reachable: false, reason: `未在本机 PATH 找到 ${spec.defaultBin} 命令（只读监控）。` };
}

function makeMtimeEntry(ctx, { client, id, file, title, project, mtimeMs, reason, truth = null }) {
  const cleanProject = typeof project === "string" ? project.trim() : "";
  const folder = cleanProject ? basename(cleanProject.replace(/[\\/]+$/, "")) : "";
  const statusFields = truth ?? ctx.mtimeRow(mtimeMs || 0, ctx.now);
  const reach = cliReachability(client, reason);
  return {
    mtimeMs: mtimeMs || 0,
    session: {
      id: `${client}:${id}`,
      client,
      file: file ?? null,
      title: cleanPromptText(title || "", ctx.TITLE_CHARS),
      project: cleanProject,
      folder,
      ...statusFields,
      reachable: reach.reachable,
      reason: reach.reason,
      self: null,
    },
  };
}

// ── 1. Gemini CLI (`~/.gemini/tmp/<proj>/{chats/session-*.json, logs.json}`) ──
function scanGemini(ctx) {
  const root = join(ctx.home, ".gemini", "tmp");
  if (!existsSync(root)) return [];
  const out = [];
  for (const proj of readDirSafe(root)) {
    if (!proj.isDirectory()) continue;
    const projDir = join(root, proj.name);
    const projectRoot = readTextSafe(join(projDir, ".project_root"), 1024).trim() || proj.name;

    // 优先扫 chats/session-*.json
    const chatsDir = join(projDir, "chats");
    let foundChat = false;
    if (existsSync(chatsDir)) {
      for (const f of readDirSafe(chatsDir)) {
        if (!f.isFile() || !f.name.endsWith(".json")) continue;
        const file = join(chatsDir, f.name);
        const st = statSafe(file);
        if (!st) continue;
        foundChat = true;
        const meta = ctx.metaOf(file, st, (p) => {
          try {
            const j = JSON.parse(readFileSync(p, "utf8"));
            const msgs = Array.isArray(j?.messages) ? j.messages : [];
            const firstUser = msgs.find((m) => m?.type === "user" || m?.role === "user");
            const text = extractTextFromContent(firstUser?.content ?? firstUser?.message ?? firstUser?.parts);
            return {
              id: j?.sessionId || f.name.replace(/\.json$/i, ""),
              title: cleanPromptText(j?.title || text, ctx.TITLE_CHARS),
              mtimeMs: toMs(j?.lastUpdated || j?.startTime) || st.mtimeMs,
              truth: foldGeminiSession(j, st.mtimeMs, ctx.now),
            };
          } catch {
            return { id: f.name.replace(/\.json$/i, ""), title: "", mtimeMs: st.mtimeMs, truth: null };
          }
        });
        const sid = meta?.id || f.name.replace(/\.json$/i, "");
        out.push(makeMtimeEntry(ctx, {
          client: "gemini",
          id: sid,
          file,
          title: meta?.title || "",
          project: projectRoot,
          mtimeMs: meta?.mtimeMs || st.mtimeMs,
          truth: meta?.truth ?? null,
        }));
      }
    }

    // 兜底扫 logs.json（老版本或轻对话记录）
    if (!foundChat) {
      const logsFile = join(projDir, "logs.json");
      const st = statSafe(logsFile);
      if (!st) continue;
      const meta = ctx.metaOf(logsFile, st, (p) => {
        try {
          const arr = JSON.parse(readFileSync(p, "utf8"));
          if (!Array.isArray(arr)) return { rows: [] };
          const byId = new Map();
          for (const item of arr) {
            const sid = item?.sessionId;
            if (!sid) continue;
            const ts = toMs(item.timestamp) || st.mtimeMs;
            const cur = byId.get(sid);
            if (!cur) {
              byId.set(sid, {
                id: sid,
                title: item.type === "user" ? cleanPromptText(item.message || "", ctx.TITLE_CHARS) : "",
                mtimeMs: ts,
              });
            } else {
              if (ts > cur.mtimeMs) cur.mtimeMs = ts;
              if (!cur.title && item.type === "user") cur.title = cleanPromptText(item.message || "", ctx.TITLE_CHARS);
            }
          }
          const rows = [...byId.values()].sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, 12);
          return { rows };
        } catch {
          return { rows: [] };
        }
      });
      for (const r of meta?.rows ?? []) {
        out.push(makeMtimeEntry(ctx, {
          client: "gemini",
          id: r.id,
          file: logsFile,
          title: r.title,
          project: projectRoot,
          mtimeMs: r.mtimeMs || st.mtimeMs,
        }));
      }
    }
  }
  return out;
}

// ── 2. Qwen Code (`~/.qwen/projects/<proj>/chats/*.jsonl`) ──
function scanQwen(ctx) {
  const root = join(ctx.home, ".qwen", "projects");
  if (!existsSync(root)) return [];
  const out = [];
  for (const proj of readDirSafe(root)) {
    if (!proj.isDirectory()) continue;
    const chatsDir = join(root, proj.name, "chats");
    const targetDir = existsSync(chatsDir) ? chatsDir : join(root, proj.name);
    for (const f of readDirSafe(targetDir)) {
      if (!f.isFile() || !f.name.endsWith(".jsonl")) continue;
      const file = join(targetDir, f.name);
      const st = statSafe(file);
      if (!st) continue;
      const id = f.name.slice(0, -6);
      const meta = ctx.metaOf(file, st, (p) => {
        let title = "";
        let cwd = "";
        for (const j of ctx.parseLines(ctx.readHead(p))) {
          if (!cwd && typeof j?.cwd === "string") cwd = j.cwd;
          if (!title && (j?.type === "user" || j?.message?.role === "user")) {
            title = cleanPromptText(extractTextFromContent(j?.message?.parts ?? j?.message?.content ?? j?.content), ctx.TITLE_CHARS);
          }
          if (title && cwd) break;
        }
        return { title, cwd, truth: foldQwenTranscript(p, ctx.now, st.mtimeMs) };
      });
      out.push(makeMtimeEntry(ctx, {
        client: "qwen",
        id,
        file,
        title: meta?.title || "",
        project: meta?.cwd || proj.name,
        mtimeMs: st.mtimeMs,
        truth: meta?.truth ?? null,
      }));
    }
  }
  return out;
}

// ── 3. CodeBuddy / WorkBuddy / WorkBuddy AI (`~/.{codebuddy,workbuddy,workbuddy-ai}/projects/<proj>/*.jsonl`) ──
function scanBuddyFamily(ctx) {
  const variants = [
    { client: "codebuddy", dir: join(ctx.home, ".codebuddy", "projects") },
    { client: "workbuddy", dir: join(ctx.home, ".workbuddy", "projects") },
    { client: "workbuddy-ai", dir: join(ctx.home, ".workbuddy-ai", "projects") },
  ];
  const out = [];
  for (const { client, dir } of variants) {
    if (!existsSync(dir)) continue;
    for (const proj of readDirSafe(dir)) {
      if (!proj.isDirectory()) continue;
      const projDir = join(dir, proj.name);
      for (const f of readDirSafe(projDir)) {
        if (!f.isFile() || !f.name.endsWith(".jsonl")) continue;
        const file = join(projDir, f.name);
        const st = statSafe(file);
        if (!st) continue;
        const id = f.name.slice(0, -6);
        const metaFile = join(projDir, `${id}.meta.json`);
        const meta = ctx.metaOf(file, st, (p) => {
          let title = "";
          let cwd = "";
          // 若同目录有 <id>.meta.json，优先读标题/工作区
          if (existsSync(metaFile)) {
            try {
              const mj = JSON.parse(readFileSync(metaFile, "utf8"));
              if (typeof mj?.title === "string") title = mj.title;
              if (typeof mj?.cwd === "string") cwd = mj.cwd;
              else if (typeof mj?.workspacePath === "string") cwd = mj.workspacePath;
            } catch { /* ignore */ }
          }
          if (!title || !cwd) {
            for (const j of ctx.parseLines(ctx.readHead(p))) {
              if (!cwd && typeof j?.cwd === "string") cwd = j.cwd;
              if (!title && (j?.role === "user" || j?.type === "user" || j?.message?.role === "user")) {
                const raw = extractTextFromContent(j?.content ?? j?.message?.content);
                // 若 Workspace Folder 嵌在 system-reminder 里，先顺手提取路径
                if (!cwd && typeof raw === "string") {
                  const m = /Workspace Folder:\s*([^\r\n<]+)/i.exec(raw);
                  if (m) cwd = m[1].trim();
                }
                const cleaned = cleanPromptText(raw, ctx.TITLE_CHARS);
                if (cleaned) title = cleaned;
              }
              if (title && cwd) break;
            }
          }
          return { title: cleanPromptText(title, ctx.TITLE_CHARS), cwd };
        });
        out.push(makeMtimeEntry(ctx, {
          client,
          id,
          file,
          title: meta?.title || "",
          project: meta?.cwd || proj.name,
          mtimeMs: st.mtimeMs,
        }));
      }
    }
  }
  return out;
}

// ── 4. 通用 Claude-like / JSONL 项目目录扫描（Qoder / Qoder CN / Pi / omp / Droid / Kimi / OpenClaw / Copilot） ──
function extractGenericJsonlMeta(ctx, p) {
  let title = "";
  let cwd = "";
  for (const j of ctx.parseLines(ctx.readHead(p))) {
    if (!cwd) {
      const c = j?.cwd || j?.workingDirectory || j?.workspace || j?.session?.cwd || j?.payload?.cwd;
      if (typeof c === "string" && c.trim()) cwd = c.trim();
    }
    if (!title) {
      if (typeof j?.title === "string" && j.title.trim()) {
        title = j.title;
      } else if (
        j?.type === "user" ||
        j?.role === "user" ||
        j?.message?.role === "user" ||
        (j?.type === "message" && j?.message?.role === "user") ||
        (j?.type === "user.message")
      ) {
        const raw = extractTextFromContent(
          j?.message?.content ?? j?.message?.parts ?? j?.content ?? j?.data?.content ?? j?.text ?? j?.prompt,
        );
        const cleaned = cleanPromptText(raw, ctx.TITLE_CHARS);
        if (cleaned) title = cleaned;
      }
    }
    if (title && cwd) break;
  }
  return { title: cleanPromptText(title, ctx.TITLE_CHARS), cwd };
}

function walkJsonlFiles(root, maxDepth = 3, limit = 60) {
  if (!existsSync(root)) return [];
  const files = [];
  const walk = (d, depth) => {
    if (depth > maxDepth || files.length >= limit) return;
    for (const e of readDirSafe(d)) {
      if (e.name.startsWith(".") || e.name === "subagents" || e.name === "node_modules") continue;
      const p = join(d, e.name);
      if (e.isDirectory()) {
        walk(p, depth + 1);
      } else if (e.isFile() && e.name.endsWith(".jsonl")) {
        const st = statSafe(p);
        if (st) files.push({ file: p, name: e.name, parent: basename(d), st });
      }
    }
  };
  walk(root, 0);
  files.sort((a, b) => b.st.mtimeMs - a.st.mtimeMs);
  return files.slice(0, 30);
}

function scanJsonlClient(ctx, client, roots) {
  const out = [];
  const seenIds = new Set();
  for (const root of roots) {
    for (const item of walkJsonlFiles(root)) {
      const base = item.name.slice(0, -6);
      const id = base === "events" || base === "context" || base === "transcript" ? item.parent : base;
      if (seenIds.has(id)) continue;
      seenIds.add(id);
      const meta = ctx.metaOf(item.file, item.st, (p) => extractGenericJsonlMeta(ctx, p));
      out.push(makeMtimeEntry(ctx, {
        client,
        id,
        file: item.file,
        title: meta?.title || "",
        project: meta?.cwd || (item.parent !== "sessions" && item.parent !== "projects" ? item.parent : ""),
        mtimeMs: item.st.mtimeMs,
      }));
    }
  }
  return out;
}

// ── 5. Cline (v3/v4) & Roo Code ──
function scanClineAndRoo(ctx) {
  const out = [];

  // Cline 4: ~/.cline/data/sessions/<id>/<id>.json
  const v4Root = join(ctx.home, ".cline", "data", "sessions");
  if (existsSync(v4Root)) {
    for (const e of readDirSafe(v4Root)) {
      if (!e.isDirectory()) continue;
      const manifest = join(v4Root, e.name, `${e.name}.json`);
      const st = statSafe(manifest);
      if (!st) continue;
      const meta = ctx.metaOf(manifest, st, (p) => {
        try {
          const j = JSON.parse(readFileSync(p, "utf8"));
          return {
            title: cleanPromptText(j?.title || j?.task || j?.prompt || "", ctx.TITLE_CHARS),
            cwd: j?.cwd || j?.workspacePath || "",
            mtimeMs: toMs(j?.updatedAt || j?.createdAt) || st.mtimeMs,
          };
        } catch {
          return { title: "", cwd: "", mtimeMs: st.mtimeMs };
        }
      });
      out.push(makeMtimeEntry(ctx, {
        client: "cline",
        id: e.name,
        file: manifest,
        title: meta?.title || "",
        project: meta?.cwd || "",
        mtimeMs: meta?.mtimeMs || st.mtimeMs,
      }));
    }
  }

  // Cline 3 / Roo tasks: ui_messages.json
  const editors = ["Code", "Code - Insiders", "VSCodium", "Cursor", "Windsurf", "Antigravity"];
  const taskRoots = [
    { client: "cline", dir: join(ctx.home, ".cline", "data", "tasks") },
    ...editors.flatMap((ed) => [
      { client: "cline", dir: join(ctx.home, "AppData", "Roaming", ed, "User", "globalStorage", "saoudrizwan.claude-dev", "tasks") },
      { client: "cline", dir: join(ctx.home, "Library", "Application Support", ed, "User", "globalStorage", "saoudrizwan.claude-dev", "tasks") },
      { client: "cline", dir: join(ctx.home, ".config", ed, "User", "globalStorage", "saoudrizwan.claude-dev", "tasks") },
      { client: "roo", dir: join(ctx.home, "AppData", "Roaming", ed, "User", "globalStorage", "rooveterinaryinc.roo-cline", "tasks") },
      { client: "roo", dir: join(ctx.home, "Library", "Application Support", ed, "User", "globalStorage", "rooveterinaryinc.roo-cline", "tasks") },
      { client: "roo", dir: join(ctx.home, ".config", ed, "User", "globalStorage", "rooveterinaryinc.roo-cline", "tasks") },
    ]),
  ];
  const seen = new Set(out.map((x) => x.session.id));
  for (const { client, dir } of taskRoots) {
    if (!existsSync(dir)) continue;
    for (const e of readDirSafe(dir)) {
      if (!e.isDirectory()) continue;
      const fullId = `${client}:${e.name}`;
      if (seen.has(fullId)) continue;
      const uiFile = join(dir, e.name, "ui_messages.json");
      const st = statSafe(uiFile);
      if (!st) continue;
      seen.add(fullId);
      const meta = ctx.metaOf(uiFile, st, (p) => {
        try {
          const arr = JSON.parse(readFileSync(p, "utf8"));
          const first = Array.isArray(arr) ? arr.find((m) => typeof m?.text === "string" && m.text.trim()) : null;
          return { title: cleanPromptText(first?.text || "", ctx.TITLE_CHARS) };
        } catch {
          return { title: "" };
        }
      });
      out.push(makeMtimeEntry(ctx, {
        client,
        id: e.name,
        file: uiFile,
        title: meta?.title || "",
        project: "",
        mtimeMs: st.mtimeMs,
      }));
    }
  }
  return out;
}

// ── 6. OpenCode 旧版 JSON 会话（`~/.local/share/opencode/storage/session/**/*.json`） ──
function scanOpenCodeLegacy(ctx) {
  const root = join(ctx.home, ".local", "share", "opencode", "storage", "session");
  if (!existsSync(root)) return [];
  const out = [];
  const walk = (d, depth = 0) => {
    if (depth > 2) return;
    for (const e of readDirSafe(d)) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p, depth + 1);
      else if (e.isFile() && e.name.endsWith(".json")) {
        const st = statSafe(p);
        if (!st) continue;
        const meta = ctx.metaOf(p, st, (fp) => {
          try {
            const j = JSON.parse(readFileSync(fp, "utf8"));
            if (j?.parentID || j?.parent_id) return { skip: true };
            return {
              id: j?.id || e.name.slice(0, -5),
              title: cleanPromptText(j?.title || "", ctx.TITLE_CHARS),
              cwd: j?.directory || "",
              mtimeMs: toMs(j?.time?.updated ?? j?.time_updated) || st.mtimeMs,
            };
          } catch {
            return { id: e.name.slice(0, -5), title: "", cwd: "", mtimeMs: st.mtimeMs };
          }
        });
        if (meta?.skip) continue;
        out.push(makeMtimeEntry(ctx, {
          client: "opencode",
          id: meta?.id || e.name.slice(0, -5),
          file: p,
          title: meta?.title || "",
          project: meta?.cwd || "",
          mtimeMs: meta?.mtimeMs || st.mtimeMs,
        }));
      }
    }
  };
  walk(root, 0);
  return out;
}

// ── 7. SQLite 会话读取器（OpenCode / MiMo Code / Kilo / ZCode / Goose / Hermes / Devin） ──
async function scanSqliteFamily(ctx) {
  const specs = [
    // OpenCode / MiMo / Kilo / ZCode 共用 `session` 表结构
    { client: "opencode", paths: [join(ctx.home, ".local", "share", "opencode", "opencode.db")], table: "session" },
    { client: "mimocode", paths: [join(ctx.home, ".local", "share", "mimocode", "mimocode.db")], table: "session" },
    { client: "kilo", paths: [join(ctx.home, ".local", "share", "kilo", "kilo.db")], table: "session" },
    { client: "zcode", paths: [join(ctx.home, ".zcode", "cli", "db", "db.sqlite")], table: "session" },
    // Goose / Hermes / Devin 使用 `sessions` 表
    {
      client: "goose",
      paths: [
        join(ctx.home, ".local", "share", "goose", "sessions", "sessions.db"),
        join(ctx.home, "AppData", "Roaming", "Block", "goose", "data", "sessions", "sessions.db"),
      ],
      table: "sessions",
    },
    { client: "hermes", paths: [join(ctx.home, ".hermes", "state.db")], table: "sessions" },
    { client: "devin", paths: [join(ctx.home, ".local", "share", "devin", "cli", "sessions.db")], table: "sessions" },
  ];

  // 仅当至少存在一个真实 DB 文件时才惰性导入 node:sqlite（保证空 HOME 测试零开销、零 warning）
  const existing = [];
  for (const spec of specs) {
    for (const dbPath of spec.paths) {
      const st = dbStatKey(dbPath);
      if (st) {
        existing.push({ ...spec, dbPath, st });
        break;
      }
    }
  }
  if (!existing.length) return [];

  const sqlite = await loadSqlite();
  if (!sqlite?.DatabaseSync) return [];

  const out = [];
  for (const { client, dbPath, table, st } of existing) {
    const cacheKey = `${st.size}:${st.mtimeMs}`;
    let rows = sqliteCache.get(dbPath)?.key === cacheKey ? sqliteCache.get(dbPath).rows : null;
    if (!rows) {
      let db = null;
      try {
        db = new sqlite.DatabaseSync(dbPath, { open: true, readOnly: true });
        const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
        if (!cols.length) {
          rows = [];
        } else {
          const colSet = new Set(cols);
          const idCol = colSet.has("id") ? "id" : colSet.has("session_id") ? "session_id" : null;
          if (!idCol) {
            rows = [];
          } else {
            const titleCol = ["title", "description", "name"].find((c) => colSet.has(c)) ?? null;
            const dirCol = ["directory", "working_dir", "cwd", "path"].find((c) => colSet.has(c)) ?? null;
            const updatedCol = ["time_updated", "updated_at", "last_active_at", "started_at", "time_created", "created_at"].find((c) => colSet.has(c)) ?? null;

            const where = [];
            if (colSet.has("parent_id")) where.push("parent_id IS NULL");
            if (colSet.has("time_archived")) where.push("time_archived IS NULL");
            if (colSet.has("time_deleted")) where.push("time_deleted IS NULL");
            const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
            const orderSql = updatedCol ? `ORDER BY ${updatedCol} DESC` : "";
            const sel = [
              `${idCol} AS id`,
              titleCol ? `${titleCol} AS title` : "'' AS title",
              dirCol ? `${dirCol} AS dir` : "'' AS dir",
              updatedCol ? `${updatedCol} AS updated` : "0 AS updated",
            ].join(", ");

            const hasMsgTable =
              (client === "opencode" || client === "mimocode") &&
              Boolean(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='message'").get());
            const rawRows = db.prepare(`SELECT ${sel} FROM ${table} ${whereSql} ${orderSql} LIMIT ${DB_SESSION_LIMIT}`).all();
            rows = rawRows
              .filter((r) => r?.id)
              .map((r) => {
                const sid = String(r.id);
                const updatedMs = toMs(r.updated) || st.mtimeMs;
                return {
                  id: sid,
                  title: cleanPromptText(String(r.title ?? ""), ctx.TITLE_CHARS),
                  cwd: String(r.dir ?? ""),
                  mtimeMs: updatedMs,
                  truth: hasMsgTable ? foldOpenCodeDbTruth(db, sid, ctx.now, updatedMs) : null,
                };
              });
          }
        }
      } catch {
        rows = [];
      } finally {
        try { db?.close(); } catch { /* ignore */ }
      }
      sqliteCache.set(dbPath, { key: cacheKey, rows });
    }

    for (const r of rows) {
      out.push(makeMtimeEntry(ctx, {
        client,
        id: r.id,
        file: dbPath,
        title: r.title,
        project: r.cwd,
        mtimeMs: r.mtimeMs || st.mtimeMs,
        truth: r.truth ?? null,
      }));
    }
  }
  return out;
}

/**
 * 扫描全部扩展宿主 agent 的本地会话（统一通过 sessions.mjs 注入的工具函数与缓存）。
 */
export async function extraAgentSessions(ctx) {
  const out = [
    ...scanGemini(ctx),
    ...scanQwen(ctx),
    ...scanBuddyFamily(ctx),
    ...scanClineAndRoo(ctx),
    ...scanOpenCodeLegacy(ctx),
    ...scanJsonlClient(ctx, "qoder", [
      join(ctx.home, ".qoder", "projects"),
      join(ctx.home, "AppData", "Roaming", "Qoder", "SharedClientCache", "cli", "projects"),
      join(ctx.home, "Library", "Application Support", "Qoder", "SharedClientCache", "cli", "projects"),
    ]),
    ...scanJsonlClient(ctx, "qoder-cn", [
      join(ctx.home, ".qoder-cn", "projects"),
    ]),
    ...scanJsonlClient(ctx, "kimi", [
      join(ctx.home, ".kimi", "sessions"),
      join(ctx.home, ".kimi-code", "sessions"),
    ]),
    ...scanJsonlClient(ctx, "openclaw", [
      join(ctx.home, ".openclaw", "agents"),
      join(ctx.home, ".clawdbot", "agents"),
    ]),
    ...scanJsonlClient(ctx, "pi", [
      join(ctx.home, ".pi", "agent", "sessions"),
    ]),
    ...scanJsonlClient(ctx, "omp", [
      join(ctx.home, ".omp", "agent", "sessions"),
    ]),
    ...scanJsonlClient(ctx, "droid", [
      join(ctx.home, ".factory", "sessions"),
    ]),
    ...scanJsonlClient(ctx, "copilot", [
      join(ctx.home, ".copilot", "session-state"),
    ]),
    ...(await scanSqliteFamily(ctx)),
  ];

  // 同一 client:id 可能同时出现在旧版 JSON 与 SQLite DB（如 OpenCode），按最新 mtime 去重
  const dedup = new Map();
  for (const item of out) {
    const k = item.session.id;
    const prev = dedup.get(k);
    if (!prev || item.mtimeMs > prev.mtimeMs) dedup.set(k, item);
  }
  return [...dedup.values()];
}
