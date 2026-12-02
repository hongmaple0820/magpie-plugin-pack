// 通用无头 CLI Agent 投递适配器：支持 OpenCode / MiMo Code / Gemini CLI / Qwen Code。
//
// 设计原则：
//   1. 每家均使用实测验证过的官方 CLI 续会 / 无头执行参数：
//        - opencode : `opencode run [--session <id>] --format json <text>`
//        - mimocode : `mimocode run [--session <id>] --format json <text>`
//        - qwen     : `qwen [--resume <id> | --session-id <uuid>] --output-format json -p <text>`
//        - gemini   : `gemini [--session-file <file> | --resume <id> | --session-id <uuid>] --output-format json -p <text>`
//   2. 非阻塞异步执行：send_message / start_session 立即落盘投递回执并返回 state="started"，
//      子进程结束后原子更新回执为 state="done"（含提取出的真实回答文本）或 state="refused"（含真实错误）；
//      get_message 读回执即可拿到最终答案。
//   3. 每家命令都可用 `MAGPIE_AGENTS_<CLIENT>_CMD` 环境变量覆盖（方便测试或自定义路径）。
import { accessSync, constants as fsConstants, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { delimiter, dirname, extname, join } from "node:path";
import { homedir } from "node:os";
import { randomUUID } from "node:crypto";

export const CLI_AGENT_SPECS = Object.freeze({
  opencode: Object.freeze({ id: "opencode", name: "OpenCode", envVar: "MAGPIE_AGENTS_OPENCODE_CMD", defaultBin: "opencode" }),
  mimocode: Object.freeze({ id: "mimocode", name: "MiMo Code", envVar: "MAGPIE_AGENTS_MIMOCODE_CMD", defaultBin: "mimocode" }),
  gemini: Object.freeze({ id: "gemini", name: "Gemini CLI", envVar: "MAGPIE_AGENTS_GEMINI_CMD", defaultBin: "gemini" }),
  qwen: Object.freeze({ id: "qwen", name: "Qwen Code", envVar: "MAGPIE_AGENTS_QWEN_CMD", defaultBin: "qwen" }),
});

export const CLI_AGENT_IDS = Object.freeze(Object.keys(CLI_AGENT_SPECS));

const RUN_TIMEOUT_MS = 180_000;
const availCache = new Map(); // bin → { ok, at }
const AVAIL_TTL_MS = 60_000;

export function isCliAgent(client) {
  return Boolean(client && CLI_AGENT_SPECS[client]);
}

function homeDir() {
  return process.env.MAGPIE_AGENTS_HOME || homedir();
}

function deliveriesRoot(client) {
  return join(homeDir(), ".magpie-agents", "deliveries", client);
}

function receiptPath(client, requestId) {
  const safe = String(requestId || "").replace(/[^a-zA-Z0-9._-]/g, "_");
  return join(deliveriesRoot(client), `${safe}.json`);
}

function writeReceipt(client, requestId, data) {
  const file = receiptPath(client, requestId);
  try {
    mkdirSync(dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(data, null, 2));
    renameSync(tmp, file);
  } catch { /* ignore */ }
}

export function readDeliveryReceipt(client, requestId) {
  try {
    const file = receiptPath(client, requestId);
    if (!existsSync(file)) return null;
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

export function cliCommandOf(client) {
  const spec = CLI_AGENT_SPECS[client];
  if (!spec) return null;
  const raw = process.env[spec.envVar] || spec.defaultBin;
  return raw.split(/\s+/).filter(Boolean);
}

export function stripClientPrefix(client, sessionId) {
  const s = String(sessionId ?? "");
  const prefix = `${client}:`;
  return s.startsWith(prefix) ? s.slice(prefix.length) : s;
}

function findExecutableInPath(bin) {
  const pathEnv = process.env.PATH ?? process.env.Path ?? "";
  if (!pathEnv || !bin) return false;
  const dirs = new Set(
    pathEnv
      .split(delimiter)
      .map((d) => d.trim().replace(/^"(.*)"$/, "$1"))
      .filter(Boolean),
  );
  if (process.platform === "win32") {
    const hasExt = extname(bin) !== "";
    const exts = hasExt
      ? [""]
      : (process.env.PATHEXT || ".COM;.EXE;.BAT;.CMD")
          .split(";")
          .map((e) => e.trim())
          .filter(Boolean);
    for (const dir of dirs) {
      for (const ext of exts) {
        const full = join(dir, hasExt ? bin : bin + ext);
        try {
          if (statSync(full).isFile()) return true;
        } catch { /* ignore */ }
      }
    }
    return false;
  }
  for (const dir of dirs) {
    const full = join(dir, bin);
    try {
      if (statSync(full).isFile()) {
        accessSync(full, fsConstants.X_OK);
        return true;
      }
    } catch { /* ignore */ }
  }
  return false;
}

/**
 * 检查目标 CLI 是否可执行（带 60s 缓存；若设置了自定义 *_CMD 环境变量直接视为可用）。
 */
export function isCliAvailable(client) {
  const spec = CLI_AGENT_SPECS[client];
  if (!spec) return false;
  if (process.env[spec.envVar]) return true;
  const bin = spec.defaultBin;
  const now = Date.now();
  const cached = availCache.get(bin);
  if (cached && now - cached.at < AVAIL_TTL_MS) return cached.ok;
  const ok = findExecutableInPath(bin);
  availCache.set(bin, { ok, at: now });
  return ok;
}

export function resetCliAvailCache() {
  availCache.clear();
}

/**
 * 从 CLI 的 JSON / NDJSON / 纯文本输出里提取助手回答文本与新 sessionId（若有）。
 */
export function parseCliOutput(client, stdout) {
  const raw = String(stdout ?? "").trim();
  if (!raw) return { answer: "", rawSessionId: null };

  // 1. 尝试整体 JSON（如 gemini/qwen --output-format json）
  try {
    const j = JSON.parse(raw);
    if (j && typeof j === "object" && !Array.isArray(j)) {
      const answer =
        (typeof j.response === "string" && j.response) ||
        (typeof j.result === "string" && j.result) ||
        (typeof j.part?.text === "string" && j.part.text) ||
        (typeof j.text === "string" && j.text) ||
        (typeof j.content === "string" && j.content) ||
        (typeof j.message?.content === "string" && j.message.content) ||
        "";
      const rawSessionId = j.session_id || j.sessionId || j.sessionID || j.id || null;
      if (answer || rawSessionId) return { answer: answer.trim(), rawSessionId: rawSessionId ? String(rawSessionId) : null };
    }
  } catch { /* 非单 JSON，按 NDJSON 行扫 */ }

  // 2. 按 NDJSON 逐行提取（如 opencode/mimocode run --format json）
  let parts = [];
  let rawSessionId = null;
  let parsedAny = false;
  for (const line of raw.split(/\r?\n/)) {
    const t = line.trim();
    if (!t.startsWith("{")) continue;
    try {
      const j = JSON.parse(t);
      parsedAny = true;
      if (!rawSessionId) {
        const sid = j.sessionID || j.sessionId || j.session_id || j.part?.sessionID;
        if (sid) rawSessionId = String(sid);
      }
      if (j.type === "text" && typeof j.part?.text === "string") parts.push(j.part.text);
      else if (typeof j.response === "string") parts.push(j.response);
      else if (typeof j.text === "string" && (j.type === "text" || j.type === "assistant" || j.role === "assistant")) parts.push(j.text);
      else if (typeof j.content === "string" && (j.role === "assistant" || j.type === "assistant")) parts.push(j.content);
    } catch { /* ignore */ }
  }
  if (parsedAny) {
    return { answer: parts.join("").trim(), rawSessionId };
  }

  // 3. 回落到纯文本输出
  return { answer: raw, rawSessionId: null };
}

function buildSendArgs(client, { rawSessionId, sessionFile, text }) {
  if (client === "opencode" || client === "mimocode") {
    return ["run", "--session", rawSessionId, "--format", "json", text];
  }
  if (client === "qwen") {
    return ["--resume", rawSessionId, "--output-format", "json", "-p", text];
  }
  if (client === "gemini") {
    if (sessionFile && sessionFile.endsWith(".json") && !sessionFile.endsWith("logs.json") && existsSync(sessionFile)) {
      return ["--session-file", sessionFile, "--output-format", "json", "-p", text];
    }
    return ["--resume", rawSessionId, "--output-format", "json", "-p", text];
  }
  throw new Error(`Unsupported CLI client: ${client}`);
}

function buildStartArgs(client, { newSessionId, title, text }) {
  if (client === "opencode" || client === "mimocode") {
    const args = ["run", "--format", "json"];
    if (title) args.push("--title", title);
    args.push(text);
    return args;
  }
  if (client === "qwen" || client === "gemini") {
    return ["--session-id", newSessionId, "--output-format", "json", "-p", text];
  }
  throw new Error(`Unsupported CLI client: ${client}`);
}

function spawnDelivery({ client, requestId, sessionId, args, cwd }) {
  const [cmd, ...base] = cliCommandOf(client);
  const effectiveCwd = cwd && existsSync(cwd) ? cwd : homeDir();
  const startedAtMs = Date.now();

  writeReceipt(client, requestId, {
    id: requestId,
    client,
    sessionId,
    state: "started",
    reason: null,
    answer: null,
    startedAtMs,
    completedAtMs: null,
  });

  // Windows 上 .cmd/.bat CLI（如 npm 全局装的 opencode/gemini/qwen）需 shell: true 才能直接 spawn，
  // 若命令已显式指定 node 等可执行文件（如测试里的 `node fake.mjs`）则无需 shell。
  const useShell = process.platform === "win32" && !process.env[CLI_AGENT_SPECS[client].envVar];
  let child;
  try {
    child = spawn(cmd, [...base, ...args], {
      cwd: effectiveCwd,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
      shell: useShell,
    });
  } catch (err) {
    const reason = `${CLI_AGENT_SPECS[client].name} 启动失败：${err.message}`;
    writeReceipt(client, requestId, {
      id: requestId,
      client,
      sessionId,
      state: "refused",
      reason,
      answer: null,
      startedAtMs,
      completedAtMs: Date.now(),
    });
    return { ok: false, reason };
  }

  let stdout = "";
  let stderr = "";
  let settled = false;
  const finish = (patch) => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    writeReceipt(client, requestId, {
      id: requestId,
      client,
      sessionId,
      startedAtMs,
      completedAtMs: Date.now(),
      ...patch,
    });
  };

  const timer = setTimeout(() => {
    try { child.kill(); } catch { /* ignore */ }
    finish({ state: "expired", reason: `${CLI_AGENT_SPECS[client].name} 执行超时（>${Math.round(RUN_TIMEOUT_MS / 1000)}s）。`, answer: null });
  }, RUN_TIMEOUT_MS);
  if (typeof timer.unref === "function") timer.unref();

  child.stdout?.on("data", (chunk) => {
    if (stdout.length < 256 * 1024) stdout += chunk.toString("utf8");
  });
  child.stderr?.on("data", (chunk) => {
    if (stderr.length < 32 * 1024) stderr += chunk.toString("utf8");
  });
  child.on("error", (err) => {
    finish({ state: "refused", reason: `${CLI_AGENT_SPECS[client].name} 命令不可用：${err.message}`, answer: null });
  });
  child.on("close", (code) => {
    if (code === 0) {
      const parsed = parseCliOutput(client, stdout);
      const resolvedSessionId = parsed.rawSessionId ? `${client}:${parsed.rawSessionId}` : sessionId;
      finish({
        sessionId: resolvedSessionId,
        state: "done",
        reason: null,
        answer: parsed.answer || "(已完成，无文本输出)",
      });
    } else {
      const detail = (stderr || stdout).trim().slice(0, 240);
      finish({
        state: "refused",
        reason: `${CLI_AGENT_SPECS[client].name} 退出码 ${code}${detail ? `：${detail}` : ""}`,
        answer: null,
      });
    }
  });
  if (typeof child.unref === "function") child.unref();

  return { ok: true, sessionId };
}

/**
 * 向已存在的 OpenCode / MiMo Code / Gemini CLI / Qwen Code 会话发送消息。
 */
export function sendToCliAgent({ client, requestId, sessionId, sessionFile, project, text }) {
  if (!isCliAgent(client)) return { ok: false, reason: `不支持的 CLI 客户端：${client}` };
  if (!isCliAvailable(client)) {
    const spec = CLI_AGENT_SPECS[client];
    return { ok: false, reason: `未在本机 PATH 找到 ${spec.defaultBin} 命令，无法向 ${spec.name} 投递消息。` };
  }
  const rawSessionId = stripClientPrefix(client, sessionId);
  const args = buildSendArgs(client, { rawSessionId, sessionFile, text });
  return spawnDelivery({ client, requestId, sessionId, args, cwd: project });
}

/**
 * 启动一个新的 OpenCode / MiMo Code / Gemini CLI / Qwen Code 会话。
 */
export function startCliAgent({ client, requestId, folder, text, title }) {
  if (!isCliAgent(client)) return { ok: false, reason: `不支持的 CLI 客户端：${client}` };
  if (!isCliAvailable(client)) {
    const spec = CLI_AGENT_SPECS[client];
    return { ok: false, reason: `未在本机 PATH 找到 ${spec.defaultBin} 命令，无法启动 ${spec.name} 会话。` };
  }
  const newUuid = randomUUID();
  const sessionId = `${client}:${newUuid}`;
  const args = buildStartArgs(client, { newSessionId: newUuid, title, text });
  return spawnDelivery({ client, requestId, sessionId, args, cwd: folder });
}
