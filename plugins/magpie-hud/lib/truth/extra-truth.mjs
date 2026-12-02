// 扩展事件真值折叠器：OpenCode / MiMo Code（SQLite message+part）、
// Qwen Code（JSONL 尾部事件）、Gemini CLI（chats/session-*.json 结构化消息）。
//
// 严格遵守 honesty.mjs 契约：
//   - 只有真正读到可证伪事件时，才输出 source.kind = "events" | "transcript" 与 phase = working/waiting/idle；
//   - 没读到有效事件时，phase 必须为 "unknown" 且带闭集 unknown.reason（"no-evidence" 或 "unread"）；
//   - 绝不拿文件 mtime 冒充运行态。
import { closeSync, openSync, readSync, statSync } from "node:fs";

const TAIL_BYTES = 32 * 1024;
// 超过 20 分钟无任何新事件写入的未收口回合视为已中断/闲置，避免陈旧死会话产生大量幽灵「在跑」
const STALE_WORKING_MS = 20 * 60_000;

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

function makeTruthRow({ kind, phase, rule, lastMs, now, unknownReason = null, pending = null }) {
  const nowMs = Math.round(now);
  const at = lastMs ? Math.round(lastMs) : null;
  let finalPhase = phase;
  let finalRule = rule ?? null;
  if (phase === "working" && at && nowMs - at > STALE_WORKING_MS) {
    finalPhase = "idle";
    finalRule = (rule ? rule.split(":")[0] : kind) + ":stale-turn";
  }
  const verified = finalPhase !== "unknown";
  const state = finalPhase === "working" || finalPhase === "waiting" ? "running" : finalPhase === "idle" ? "idle" : "unknown";
  return {
    state,
    phase: finalPhase,
    source: {
      kind,
      verified,
      rule: finalRule,
      seq: null,
      observedAt: nowMs,
      lagMs: at ? Math.max(0, nowMs - at) : null,
    },
    presence: null,
    recent: { lastWriteMs: at },
    pending: finalPhase === "waiting" ? pending : null,
    unknown: finalPhase === "unknown" ? { reason: unknownReason || "no-evidence" } : null,
  };
}

/**
 * OpenCode / MiMo Code SQLite 事件真值折叠。
 * 依据 session 最新一条 `message` 与其 `part` 记录判断当前回合是否已收口。
 */
export function foldOpenCodeDbTruth(db, sessionId, now = Date.now(), fallbackMs = 0) {
  try {
    const msg = db
      .prepare("SELECT id, time_created, time_updated, data FROM message WHERE session_id = ? ORDER BY time_updated DESC, rowid DESC LIMIT 1")
      .get(sessionId);
    if (!msg) {
      return makeTruthRow({ kind: "events", phase: "unknown", rule: null, lastMs: fallbackMs, now, unknownReason: "no-evidence" });
    }
    let data = null;
    try {
      data = typeof msg.data === "string" ? JSON.parse(msg.data) : msg.data;
    } catch {
      return makeTruthRow({ kind: "events", phase: "unknown", rule: null, lastMs: toMs(msg.time_updated) || fallbackMs, now, unknownReason: "unread" });
    }
    const role = data?.role;
    const lastMs = toMs(data?.time?.completed ?? data?.time?.updated ?? msg.time_updated ?? msg.time_created) || fallbackMs;

    if (role === "user") {
      return makeTruthRow({ kind: "events", phase: "working", rule: "opencode:user-open", lastMs, now });
    }

    if (role === "assistant") {
      let parts = [];
      try {
        parts = db
          .prepare("SELECT time_updated, data FROM part WHERE message_id = ? ORDER BY time_updated DESC, rowid DESC LIMIT 8")
          .all(msg.id)
          .map((r) => {
            try { return typeof r.data === "string" ? JSON.parse(r.data) : r.data; } catch { return null; }
          })
          .filter(Boolean);
      } catch { /* part 表缺失时退化为仅看 message.data */ }

      const activeTool = parts.find(
        (p) => p?.type === "tool" && ["pending", "running"].includes(String(p?.state?.status ?? "").toLowerCase()),
      );
      if (activeTool) {
        return makeTruthRow({ kind: "events", phase: "working", rule: "opencode:tool-running", lastMs, now });
      }

      const stepFinish = parts.find((p) => p?.type === "step-finish");
      if (
        data?.time?.completed ||
        data?.error ||
        data?.finish === "stop" ||
        data?.finish === "end_turn" ||
        (stepFinish && ["stop", "end_turn", "length"].includes(String(stepFinish.reason ?? "")))
      ) {
        return makeTruthRow({ kind: "events", phase: "idle", rule: "opencode:turn-complete", lastMs, now });
      }

      if (stepFinish && stepFinish.reason === "tool-calls") {
        return makeTruthRow({ kind: "events", phase: "working", rule: "opencode:tool-calls", lastMs, now });
      }

      return makeTruthRow({ kind: "events", phase: "working", rule: "opencode:assistant-open", lastMs, now });
    }

    return makeTruthRow({ kind: "events", phase: "unknown", rule: null, lastMs, now, unknownReason: "no-evidence" });
  } catch {
    return makeTruthRow({ kind: "events", phase: "unknown", rule: null, lastMs: fallbackMs, now, unknownReason: "unread" });
  }
}

function readTailText(filePath, maxBytes = TAIL_BYTES) {
  let fd = null;
  try {
    const st = statSync(filePath);
    const size = st.size;
    const len = Math.min(size, maxBytes);
    const start = Math.max(0, size - len);
    const buf = Buffer.alloc(len);
    fd = openSync(filePath, "r");
    readSync(fd, buf, 0, len, start);
    return { text: buf.toString("utf8"), mtimeMs: st.mtimeMs };
  } catch {
    return null;
  } finally {
    if (fd != null) try { closeSync(fd); } catch { /* ignore */ }
  }
}

/**
 * Qwen Code 转录尾部事件真值折叠（~/.qwen/projects/<proj>/chats/<id>.jsonl）。
 */
export function foldQwenTranscript(filePath, now = Date.now(), fallbackMs = 0) {
  const tail = readTailText(filePath);
  if (!tail) {
    return makeTruthRow({ kind: "transcript", phase: "unknown", rule: null, lastMs: fallbackMs, now, unknownReason: "unread" });
  }
  const lines = tail.text.split(/\r?\n/).filter((l) => l.trim());
  let lastTurn = null;
  for (let i = lines.length - 1; i >= 0; i--) {
    let j;
    try { j = JSON.parse(lines[i]); } catch { continue; }
    const type = j?.type;
    const role = j?.message?.role ?? j?.role;
    if (type === "user" || role === "user") {
      lastTurn = { role: "user", j };
      break;
    }
    if (type === "assistant" || role === "assistant" || role === "model") {
      lastTurn = { role: "assistant", j };
      break;
    }
  }
  if (!lastTurn) {
    return makeTruthRow({ kind: "transcript", phase: "unknown", rule: null, lastMs: tail.mtimeMs || fallbackMs, now, unknownReason: "no-evidence" });
  }

  const lastMs = toMs(lastTurn.j?.timestamp) || tail.mtimeMs || fallbackMs;
  if (lastTurn.role === "user") {
    return makeTruthRow({ kind: "transcript", phase: "working", rule: "qwen:user-open", lastMs, now });
  }

  const parts = Array.isArray(lastTurn.j?.message?.parts)
    ? lastTurn.j.message.parts
    : Array.isArray(lastTurn.j?.message?.content)
      ? lastTurn.j.message.content
      : [];
  const hasToolCall = parts.some((p) => p?.functionCall || p?.type === "tool_use" || p?.type === "tool-call");
  if (hasToolCall) {
    return makeTruthRow({ kind: "transcript", phase: "working", rule: "qwen:tool-open", lastMs, now });
  }

  return makeTruthRow({ kind: "transcript", phase: "idle", rule: "qwen:turn-complete", lastMs, now });
}

/**
 * Gemini CLI 结构化会话文件事件真值折叠（~/.gemini/tmp/<proj>/chats/session-*.json）。
 */
export function foldGeminiSession(j, mtimeMs = 0, now = Date.now()) {
  if (!j || typeof j !== "object") {
    return makeTruthRow({ kind: "transcript", phase: "unknown", rule: null, lastMs: mtimeMs, now, unknownReason: "unread" });
  }
  const msgs = Array.isArray(j.messages) ? j.messages : [];
  let last = null;
  for (let i = msgs.length - 1; i >= 0; i--) {
    const m = msgs[i];
    if (!m || typeof m !== "object") continue;
    if (m.type === "user" || m.role === "user" || m.type === "gemini" || m.type === "assistant" || m.role === "model" || m.role === "assistant") {
      last = m;
      break;
    }
  }
  const lastMs = toMs(last?.timestamp ?? j.lastUpdated ?? j.startTime) || mtimeMs;
  if (!last) {
    return makeTruthRow({ kind: "transcript", phase: "unknown", rule: null, lastMs, now, unknownReason: "no-evidence" });
  }

  if (last.type === "user" || last.role === "user") {
    return makeTruthRow({ kind: "transcript", phase: "working", rule: "gemini:user-open", lastMs, now });
  }

  const toolCalls = Array.isArray(last.toolCalls) ? last.toolCalls : [];
  const awaiting = toolCalls.find((t) => String(t?.status ?? "").toLowerCase() === "awaiting_approval");
  if (awaiting) {
    return makeTruthRow({
      kind: "transcript",
      phase: "waiting",
      rule: "gemini:awaiting-approval",
      lastMs,
      now,
      pending: {
        kind: "approval",
        tool: awaiting.name || awaiting.displayName || "tool",
        summary: awaiting.description || awaiting.name || "等待 Gemini CLI 工具审批",
      },
    });
  }
  const running = toolCalls.find((t) =>
    ["scheduled", "executing", "validating", "running", "pending"].includes(String(t?.status ?? "").toLowerCase()),
  );
  if (running) {
    return makeTruthRow({ kind: "transcript", phase: "working", rule: "gemini:tool-running", lastMs, now });
  }

  return makeTruthRow({ kind: "transcript", phase: "idle", rule: "gemini:turn-complete", lastMs, now });
}
