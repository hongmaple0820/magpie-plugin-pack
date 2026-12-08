// 鹊楼 (magpie-hud) <-> 鹊枢 (magpie-deckd) 薄桥接客户端。
//
// 探测 MAGPIE_DECK_HOME（默认 ~/.magpie-deck）下的 daemon.lock 与 daemon.token：
//   - 若本地存在存活的 magpie-deckd 守护进程且 /api/bridge/handshake 握手成功，
//     返回桥接句柄以复用守护进程并代理 10 个 MCP 工具；
//   - 否则返回 null，使插件无缝降级回内置数据引擎。
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

export const BRIDGE_PROTOCOL_VERSION = 1;
const DEFAULT_HANDSHAKE_TIMEOUT_MS = 1500;
const DEFAULT_MCP_TIMEOUT_MS = 15_000;

export class DeckBridgeError extends Error {
  constructor(message, { statusCode = null, code = "DECK_BRIDGE_ERROR", payload = null, isTransportError = false } = {}) {
    super(message);
    this.name = "DeckBridgeError";
    this.statusCode = statusCode;
    this.code = code;
    this.payload = payload;
    this.isTransportError = Boolean(isTransportError);
  }
}

export function isBridgeTransportError(err) {
  if (!err) return true;
  if (typeof err.statusCode === "number" && err.statusCode >= 400 && err.statusCode < 500 && err.isTransportError !== true) {
    return false;
  }
  return true;
}

export function resolveDeckHome(homeDirOverride) {
  if (typeof homeDirOverride === "string" && homeDirOverride.trim().length > 0) {
    return path.resolve(homeDirOverride.trim());
  }
  const envHome = process.env.MAGPIE_DECK_HOME;
  if (typeof envHome === "string" && envHome.trim().length > 0) {
    return path.resolve(envHome.trim());
  }
  return path.join(homedir(), ".magpie-deck");
}

export function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    if (err && err.code === "EPERM") return true;
    return false;
  }
}

export function readDaemonLock(homeDir) {
  const lockPath = path.join(resolveDeckHome(homeDir), "daemon.lock");
  if (!existsSync(lockPath)) return null;
  try {
    const parsed = JSON.parse(readFileSync(lockPath, "utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    if (parsed.version !== 1) return null;
    if (!Number.isInteger(parsed.httpPort) || parsed.httpPort < 1 || parsed.httpPort > 65535) return null;
    if (!Number.isInteger(parsed.pid) || parsed.pid <= 0) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function readDaemonToken(homeDir) {
  const tokenPath = path.join(resolveDeckHome(homeDir), "daemon.token");
  if (!existsSync(tokenPath)) return null;
  try {
    const token = readFileSync(tokenPath, "utf8").trim();
    return token.length > 0 ? token : null;
  } catch {
    return null;
  }
}

async function readResponseJson(res) {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export async function probeDeckBridge({
  homeDir,
  timeoutMs = DEFAULT_HANDSHAKE_TIMEOUT_MS,
  mcpTimeoutMs = DEFAULT_MCP_TIMEOUT_MS,
  fetchFn = fetch,
} = {}) {
  const resolvedHome = resolveDeckHome(homeDir);
  const lock = readDaemonLock(resolvedHome);
  const token = readDaemonToken(resolvedHome);
  if (!lock || !token) return null;
  if (!isPidAlive(lock.pid)) return null;

  const baseUrl = `http://127.0.0.1:${lock.httpPort}`;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  timer.unref?.();

  let handshake;
  try {
    const res = await fetchFn(`${baseUrl}/api/bridge/handshake`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        protocolVersion: BRIDGE_PROTOCOL_VERSION,
        clientPlugin: "magpie-hud",
      }),
      signal: ac.signal,
    });
    if (!res.ok) return null;
    handshake = await readResponseJson(res);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }

  if (!handshake || handshake.ok !== true || handshake.protocolVersion !== BRIDGE_PROTOCOL_VERSION) {
    return null;
  }

  const invokeMcp = async (toolName, args = {}, callOpts = {}) => {
    const callTimeoutMs = Number.isFinite(callOpts.timeoutMs) ? callOpts.timeoutMs : mcpTimeoutMs;
    const reqAc = new AbortController();
    const reqTimer = setTimeout(() => reqAc.abort(), callTimeoutMs);
    reqTimer.unref?.();

    let res;
    try {
      res = await fetchFn(`${baseUrl}/api/mcp/${encodeURIComponent(String(toolName ?? ""))}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(args ?? {}),
        signal: reqAc.signal,
      });
    } catch (err) {
      throw new DeckBridgeError(err?.message || `magpie-deckd transport failure for ${toolName}`, {
        statusCode: null,
        code: err?.name === "AbortError" ? "BRIDGE_TIMEOUT" : (err?.code || "BRIDGE_TRANSPORT_ERROR"),
        isTransportError: true,
      });
    } finally {
      clearTimeout(reqTimer);
    }

    const body = await readResponseJson(res);
    if (res.status >= 400 && res.status < 500) {
      throw new DeckBridgeError(
        body?.error || `magpie-deckd rejected ${toolName} with HTTP ${res.status}`,
        {
          statusCode: res.status,
          code: body?.code || "HTTP_CLIENT_ERROR",
          payload: body,
          isTransportError: false,
        },
      );
    }
    if (!res.ok) {
      throw new DeckBridgeError(
        body?.error || `magpie-deckd failed ${toolName} with HTTP ${res.status}`,
        {
          statusCode: res.status,
          code: body?.code || "HTTP_SERVER_ERROR",
          payload: body,
          isTransportError: true,
        },
      );
    }
    if (body === null) {
      throw new DeckBridgeError(`magpie-deckd returned invalid JSON for ${toolName}`, {
        statusCode: res.status,
        code: "INVALID_JSON_RESPONSE",
        isTransportError: true,
      });
    }
    return body;
  };

  return {
    connected: true,
    environmentId: handshake.environmentId ?? lock.environmentId ?? null,
    hostName: handshake.hostName ?? lock.hostName ?? null,
    httpPort: lock.httpPort,
    baseUrl,
    capabilities: Array.isArray(handshake.capabilities)
      ? handshake.capabilities
      : (Array.isArray(lock.capabilities) ? lock.capabilities : []),
    mcpTools: Array.isArray(handshake.mcpTools) ? handshake.mcpTools : [],
    invokeMcp,
  };
}
