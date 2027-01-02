// Kestrel · 隼枢 loopback protocol bridge (zero external deps).
// Discovers the local Kestrel gateway (`~/.kestrel` or `~/.local-mcp-hub`),
// adapts live sessions, pending approvals/questions, token usage, and direct
// messaging into the unified `magpie-hud` contract used by both the desktop
// HUD / Dynamic Island / Pet and `magpie-hub-x` (App / Mini Program / H5).
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { classifyCommandRisk } from "./safety/command-risk.mjs";
import { readSettings } from "./settings.mjs";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);
const READ_TTL_MS = 2500;
const OFFLINE_BACKOFF_MS = 8000;
const DEFAULT_TIMEOUT_MS = 900;

let cachedSessions = null; // { key, at, rows }
let cachedAsks = null; // { key, at, rows }
let cachedUsage = null; // { key, at, value }
let cachedStatus = { online: false, url: null, lastCheckedAt: 0, error: null, sessionCount: 0, askCount: 0 };
let offlineUntilByKey = new Map();

export function resetKestrelBridgeCache() {
  cachedSessions = null;
  cachedAsks = null;
  cachedUsage = null;
  cachedStatus = { online: false, url: null, lastCheckedAt: 0, error: null, sessionCount: 0, askCount: 0 };
  offlineUntilByKey = new Map();
}

function readJsonSafe(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function readTextSafe(file) {
  try {
    return readFileSync(file, "utf8").trim();
  } catch {
    return "";
  }
}

function isHttpUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

function isLoopbackUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    return (u.protocol === "http:" || u.protocol === "https:") && LOOPBACK_HOSTS.has(u.hostname);
  } catch {
    return false;
  }
}

function candidateHomes(env) {
  // Respect test isolation strictly so unit tests never leak into a developer's live :3333 daemon.
  if (env.MAGPIE_AGENTS_HOME) {
    return [join(env.MAGPIE_AGENTS_HOME, ".kestrel"), join(env.MAGPIE_AGENTS_HOME, ".local-mcp-hub")];
  }
  const list = [];
  if (env.KESTREL_HOME) list.push(env.KESTREL_HOME);
  if (env.HUB_HOME) list.push(env.HUB_HOME);
  const home = homedir();
  list.push(join(home, ".kestrel"), join(home, ".local-mcp-hub"));
  return [...new Set(list)];
}

export function discoverKestrelConfig(env = process.env) {
  const envUrl = typeof env.MAGPIE_KESTREL_URL === "string" ? env.MAGPIE_KESTREL_URL.trim() : "";
  if (envUrl) {
    if (!isHttpUrl(envUrl)) return null;
    const baseUrl = envUrl.replace(/\/+$/, "");
    return {
      home: null,
      baseUrl,
      token: String(env.MAGPIE_KESTREL_TOKEN || "").trim(),
      source: "env",
    };
  }
  for (const dir of candidateHomes(env)) {
    if (!dir || !existsSync(dir)) continue;
    const cfgPath = join(dir, "config.json");
    const cfg = existsSync(cfgPath) ? readJsonSafe(cfgPath) : null;
    const token =
      readTextSafe(join(dir, "auth-token")) ||
      readTextSafe(join(dir, "admin-token")) ||
      String(cfg?.adminToken || cfg?.authToken || "").trim();
    if (!cfg && !token) continue;
    const rawHost = String(cfg?.host || "127.0.0.1").trim();
    const host = LOOPBACK_HOSTS.has(rawHost) ? (rawHost === "::1" ? "[::1]" : rawHost) : "127.0.0.1";
    const port = Number.isInteger(cfg?.port) && cfg.port >= 1 && cfg.port <= 65535 ? cfg.port : 3333;
    const baseUrl = `http://${host}:${port}`;
    if (!isLoopbackUrl(baseUrl)) continue;
    return { home: dir, baseUrl, token, source: dir };
  }
  return null;
}

function cacheKeyOf(cfg) {
  return `${cfg.baseUrl}|${cfg.token ? "tok" : "notok"}`;
}

function resolveGuardMode(override) {
  if (override === "enforce" || override === "warn" || override === "off") return override;
  try {
    return readSettings()?.safety?.commandRiskGuard ?? "enforce";
  } catch {
    return "enforce";
  }
}

export async function fetchKestrelJson(path, opts = {}) {
  const env = opts.env ?? process.env;
  const cfg = opts.config ?? discoverKestrelConfig(env);
  if (!cfg) return { ok: false, offline: true, error: "kestrel_not_configured" };
  const key = cacheKeyOf(cfg);
  const now = Date.now();
  const bypassBackoff = opts.bypassBackoff === true || Boolean(opts.fetchImpl);
  if (!bypassBackoff && (offlineUntilByKey.get(key) ?? 0) > now) {
    return { ok: false, offline: true, error: "kestrel_offline_backoff" };
  }
  const doFetch = opts.fetchImpl ?? globalThis.fetch;
  if (typeof doFetch !== "function") {
    return { ok: false, offline: true, error: "fetch_unavailable" };
  }
  const headers = { Accept: "application/json", ...(opts.headers ?? {}) };
  if (cfg.token) headers.Authorization = `Bearer ${cfg.token}`;
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  try {
    const res = await doFetch(`${cfg.baseUrl}${path}`, {
      method: opts.method ?? "GET",
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: AbortSignal.timeout(opts.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    });
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = null; }
    if (!res.ok) {
      return { ok: false, status: res.status, error: json?.error || `http_${res.status}`, data: json };
    }
    offlineUntilByKey.delete(key);
    cachedStatus = { ...cachedStatus, online: true, url: cfg.baseUrl, lastCheckedAt: now, error: null };
    return { ok: true, status: res.status, data: json };
  } catch (err) {
    if (!opts.fetchImpl) offlineUntilByKey.set(key, now + OFFLINE_BACKOFF_MS);
    const msg = String(err?.message ?? err);
    cachedStatus = { ...cachedStatus, online: false, url: cfg.baseUrl, lastCheckedAt: now, error: msg };
    return { ok: false, offline: true, error: msg };
  }
}

function mapKestrelSession(raw, activeSet, approvalSet, now) {
  const id = String(raw?.sessionId || raw?.id || "").trim();
  if (!id) return null;
  const rawTs = Number(raw?.updatedAt ?? raw?.createdAt ?? 0);
  const mtimeMs = Number.isFinite(rawTs) && rawTs > 0 ? Math.round(rawTs) : now;
  const isWaiting = approvalSet.has(id);
  const isRunning = activeSet.has(id);
  const state = isWaiting ? "waiting" : isRunning ? "running" : "idle";
  const phase = isWaiting ? "waiting" : isRunning ? "working" : "idle";
  return {
    mtimeMs,
    session: {
      id,
      client: "kestrel",
      file: null,
      title: String(raw?.title || id).slice(0, 80),
      project: String(raw?.workspaceName || raw?.workspaceId || "Kestrel"),
      state,
      phase,
      pending: isWaiting,
      source: {
        kind: "events",
        verified: true,
        rule: "kestrel:api",
        seq: null,
        observedAt: now,
        lagMs: Math.max(0, now - mtimeMs),
      },
      presence: "online",
      recent: { lastWriteMs: mtimeMs },
      reachable: true,
      reason: "Kestrel 隼枢本地网关在线，支持实时会话监控与指令投递。",
      self: null,
    },
  };
}

export async function fetchKestrelSessions(opts = {}) {
  const env = opts.env ?? process.env;
  const cfg = discoverKestrelConfig(env);
  if (!cfg) return [];
  const now = opts.now ?? Date.now();
  const key = cacheKeyOf(cfg);
  if (!opts.force && !opts.fetchImpl && cachedSessions && cachedSessions.key === key && now - cachedSessions.at < READ_TTL_MS) {
    return cachedSessions.rows;
  }
  const [sessRes, activeRes, approvalsRes] = await Promise.all([
    fetchKestrelJson("/api/brain/sessions", { ...opts, config: cfg }),
    fetchKestrelJson("/api/brain/sessions/active", { ...opts, config: cfg }),
    fetchKestrelJson("/api/brain/approvals", { ...opts, config: cfg }),
  ]);
  if (!sessRes.ok) {
    return [];
  }
  const list = Array.isArray(sessRes.data?.sessions) ? sessRes.data.sessions : [];
  const activeSet = new Set(Array.isArray(activeRes.data?.activeSessionIds) ? activeRes.data.activeSessionIds : []);
  const approvalList = Array.isArray(approvalsRes.data?.approvals) ? approvalsRes.data.approvals : [];
  const approvalSet = new Set(approvalList.map((a) => String(a?.sessionId || "")).filter(Boolean));
  const rows = [];
  for (const s of list) {
    if (s?.archived) continue;
    const mapped = mapKestrelSession(s, activeSet, approvalSet, now);
    if (mapped) rows.push(mapped);
  }
  if (!opts.fetchImpl) cachedSessions = { key, at: now, rows };
  cachedStatus = { ...cachedStatus, online: true, url: cfg.baseUrl, lastCheckedAt: now, sessionCount: rows.length };
  return rows;
}

function mapApprovalRiskLevel(rawRisk) {
  const s = String(rawRisk || "low").toLowerCase();
  if (s === "critical" || s === "high" || s === "medium" || s === "low") return s;
  return "low";
}

function mapKestrelApproval(a, guardMode, now) {
  const rawId = String(a?.id || "").trim();
  if (!rawId) return null;
  const toolName = String(a?.toolName || "");
  const argsStr = String(a?.summary || "");
  const computed = classifyCommandRisk(toolName, argsStr, { guardMode, reason: a?.summary });
  const level = mapApprovalRiskLevel(a?.riskLevel || computed?.level);
  const rank = { low: 0, medium: 1, high: 2, critical: 3 };
  const risk = rank[level] > rank[computed?.level ?? "low"]
    ? { ...computed, level, allowAlwaysBlocked: level === "critical" }
    : computed;
  const at = Number(a?.createdAt) > 0 ? Math.round(Number(a.createdAt)) : now;
  return {
    id: `kestrel_ap_${rawId}`,
    kind: "approval",
    blocking: true,
    sessionId: String(a?.sessionId || ""),
    host: "kestrel",
    cwd: "",
    at,
    ageMs: Math.max(0, now - at),
    stale: false,
    toolName,
    callId: rawId,
    reason: argsStr || `等待审批工具 ${toolName}`,
    displayReason: {
      zh: argsStr || `Kestrel 工具审批：${toolName}`,
      en: argsStr || `Kestrel tool approval: ${toolName}`,
    },
    arguments: argsStr,
    questions: [],
    timed: false,
    answered: null,
    risk,
  };
}

function mapKestrelQuestion(q, now) {
  const rawId = String(q?.id || "").trim();
  if (!rawId) return null;
  const at = Number(q?.createdAt) > 0 ? Math.round(Number(q.createdAt)) : now;
  const options = Array.isArray(q?.options) ? q.options.map(String) : [];
  return {
    id: `kestrel_q_${rawId}`,
    kind: "question",
    blocking: true,
    sessionId: String(q?.sessionId || ""),
    host: "kestrel",
    cwd: "",
    at,
    ageMs: Math.max(0, now - at),
    stale: false,
    toolName: "ask_user",
    callId: rawId,
    reason: String(q?.question || "等待用户回答"),
    displayReason: {
      zh: String(q?.question || "Kestrel 向你提问"),
      en: String(q?.question || "Kestrel question"),
    },
    arguments: "",
    questions: [
      {
        id: rawId,
        prompt: String(q?.question || ""),
        options,
        multiSelect: Boolean(q?.multiSelect),
        placeholder: q?.placeholder ? String(q.placeholder) : "",
      },
    ],
    timed: false,
    answered: null,
  };
}

export async function fetchKestrelAsks(opts = {}) {
  const env = opts.env ?? process.env;
  const cfg = discoverKestrelConfig(env);
  if (!cfg) return [];
  const now = opts.now ?? Date.now();
  const key = cacheKeyOf(cfg);
  if (!opts.force && !opts.fetchImpl && cachedAsks && cachedAsks.key === key && now - cachedAsks.at < READ_TTL_MS) {
    return cachedAsks.rows;
  }
  const guardMode = resolveGuardMode(opts.guardMode);
  const [apRes, qRes] = await Promise.all([
    fetchKestrelJson("/api/brain/approvals", { ...opts, config: cfg }),
    fetchKestrelJson("/api/brain/questions", { ...opts, config: cfg }),
  ]);
  if (!apRes.ok && !qRes.ok) return [];
  const rows = [];
  for (const a of Array.isArray(apRes.data?.approvals) ? apRes.data.approvals : []) {
    const mapped = mapKestrelApproval(a, guardMode, now);
    if (mapped) rows.push(mapped);
  }
  for (const q of Array.isArray(qRes.data?.questions) ? qRes.data.questions : []) {
    const mapped = mapKestrelQuestion(q, now);
    if (mapped) rows.push(mapped);
  }
  rows.sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
  if (!opts.fetchImpl) cachedAsks = { key, at: now, rows };
  cachedStatus = { ...cachedStatus, askCount: rows.length };
  return rows;
}

export async function answerKestrelAsk(id, value, opts = {}) {
  const cleanId = String(id || "");
  if (cleanId.startsWith("kestrel_ap_")) {
    const rawId = cleanId.slice("kestrel_ap_".length);
    if (!rawId) return { ok: false, error: "Kestrel 审批 id 不合法。" };
    const approved = value === "allowed-once" || value === "allowed-always" || value === true;
    const rememberTool = value === "allowed-always";
    const res = await fetchKestrelJson(`/api/brain/approvals/${encodeURIComponent(rawId)}`, {
      ...opts,
      method: "POST",
      body: { approved, rememberTool },
      bypassBackoff: true,
    });
    cachedAsks = null;
    cachedSessions = null;
    if (!res.ok) return { ok: false, error: res.error || "Kestrel 审批回传失败。" };
    return { ok: Boolean(res.data?.ok ?? true), id: cleanId, approved };
  }
  if (cleanId.startsWith("kestrel_q_")) {
    const rawId = cleanId.slice("kestrel_q_".length);
    if (!rawId) return { ok: false, error: "Kestrel 问题 id 不合法。" };
    const first = Array.isArray(value?.answers) ? value.answers[0] : null;
    const selectedOptions = Array.isArray(first?.selected) ? first.selected.map(String) : [];
    const answerText = typeof value === "string"
      ? value
      : String(value?.answer ?? opts.feedback ?? selectedOptions.join(", "));
    const res = await fetchKestrelJson(`/api/brain/questions/${encodeURIComponent(rawId)}`, {
      ...opts,
      method: "POST",
      body: { answer: answerText, selectedOptions },
      bypassBackoff: true,
    });
    cachedAsks = null;
    if (!res.ok) return { ok: false, error: res.error || "Kestrel 问题回传失败。" };
    return { ok: Boolean(res.data?.ok ?? true), id: cleanId };
  }
  return { ok: false, error: "非 Kestrel 请求 id。" };
}

export async function sendKestrelMessage({ sessionId, text, providerId, model, allowTools = true, ...opts } = {}) {
  const message = String(text ?? "").trim();
  if (!message) return { ok: false, error: "消息不能为空。" };
  const body = { message, allowTools: Boolean(allowTools) };
  if (sessionId) body.sessionId = String(sessionId);
  if (providerId) body.providerId = String(providerId);
  if (model) body.model = String(model);
  const res = await fetchKestrelJson("/api/brain/chat", {
    ...opts,
    method: "POST",
    body,
    timeoutMs: opts.timeoutMs ?? 15_000,
    bypassBackoff: true,
  });
  cachedSessions = null;
  if (!res.ok) return { ok: false, error: res.error || "Kestrel 会话投递失败。" };
  const reply = String(res.data?.reply ?? res.data?.text ?? res.data?.content ?? "");
  return {
    ok: true,
    id: String(res.data?.runId || res.data?.id || ""),
    sessionId: String(res.data?.sessionId || sessionId || ""),
    reply,
    raw: res.data,
  };
}

export async function fetchKestrelUsage(opts = {}) {
  const env = opts.env ?? process.env;
  const cfg = discoverKestrelConfig(env);
  if (!cfg) return null;
  const now = opts.now ?? Date.now();
  const key = cacheKeyOf(cfg);
  if (!opts.force && !opts.fetchImpl && cachedUsage && cachedUsage.key === key && now - cachedUsage.at < 10_000) {
    return cachedUsage.value;
  }
  const res = await fetchKestrelJson("/api/brain/usage", { ...opts, config: cfg });
  if (!res.ok || !res.data?.usage) return null;
  const u = res.data.usage;
  const normalized = {
    inputTokens: Number(u.todayPromptTokens ?? u.totalPromptTokens ?? 0),
    outputTokens: Number(u.todayCompletionTokens ?? u.totalCompletionTokens ?? 0),
    cacheReadTokens: 0,
    totalTokens: Number(u.todayTotalTokens ?? u.totalTokens ?? 0),
    costUsd: Number(u.todayCostUsd ?? u.totalCostUsd ?? 0),
    calls: Number(u.todayCalls ?? u.totalCalls ?? 0),
    recent: Array.isArray(u.recent) ? u.recent : [],
    budget: u.budget ?? null,
    updatedAt: now,
  };
  if (!opts.fetchImpl) cachedUsage = { key, at: now, value: normalized };
  return normalized;
}

export function getKestrelUsageCached() {
  return cachedUsage?.value ?? null;
}

export function getKestrelStatus() {
  const cfg = discoverKestrelConfig(process.env);
  return {
    configured: Boolean(cfg),
    online: cachedStatus.online,
    url: cachedStatus.url ?? cfg?.baseUrl ?? null,
    lastCheckedAt: cachedStatus.lastCheckedAt,
    sessionCount: cachedStatus.sessionCount,
    askCount: cachedStatus.askCount,
    error: cachedStatus.error,
  };
}
