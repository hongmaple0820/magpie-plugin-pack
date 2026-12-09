// 鹊楼 (magpie-hud) <-> 鹊枢 (magpie-deckd) 薄桥接客户端。
//
// 探测 MAGPIE_DECK_HOME（默认 ~/.magpie-deck）下的 daemon.lock 与 daemon.token：
//   - 若本地存在存活的 magpie-deckd 守护进程且 /api/bridge/handshake 握手成功，
//     返回桥接句柄以复用守护进程并代理 10 个 MCP 工具；
//   - 否则返回 null，使插件无缝降级回内置数据引擎。
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { homedir } from "node:os";
import path from "node:path";

export const DECK_RELEASE_REPO = "hongmaple0820/magpie-deck";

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

  const openEventStream = ({ timeoutMs = 3000 } = {}) =>
    new Promise((resolve) => {
      let settled = false;
      let upstreamReq = null;
      const done = (val) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(val);
      };
      const timer = setTimeout(() => {
        try { upstreamReq?.destroy(); } catch { /* ignore */ }
        done({ ok: false });
      }, timeoutMs);
      timer.unref?.();

      try {
        upstreamReq = httpRequest(
          {
            hostname: "127.0.0.1",
            port: lock.httpPort,
            path: "/api/events",
            method: "GET",
            headers: {
              Authorization: `Bearer ${token}`,
              Accept: "text/event-stream",
            },
          },
          (upRes) => {
            const ct = String(upRes.headers["content-type"] || "").toLowerCase();
            if (upRes.statusCode !== 200 || !ct.includes("text/event-stream")) {
              upRes.resume();
              try { upstreamReq?.destroy(); } catch { /* ignore */ }
              done({ ok: false });
              return;
            }
            upRes.pause();
            done({
              ok: true,
              start({ onChunk, onEnd } = {}) {
                let ended = false;
                const finish = () => {
                  if (ended) return;
                  ended = true;
                  onEnd?.();
                };
                upRes.on("data", (chunk) => onChunk?.(chunk));
                upRes.on("end", finish);
                upRes.on("close", finish);
                upRes.on("error", finish);
                upRes.resume();
              },
              abort() {
                try { upRes.destroy(); } catch { /* ignore */ }
                try { upstreamReq?.destroy(); } catch { /* ignore */ }
              },
            });
          },
        );
        upstreamReq.on("error", () => {
          try { upstreamReq?.destroy(); } catch { /* ignore */ }
          done({ ok: false });
        });
        upstreamReq.end();
      } catch {
        done({ ok: false });
      }
    });

  const forwardApiRequest = async ({
    method = "GET",
    pathWithQuery,
    contentType = null,
    bodyBuffer = null,
    timeoutMs = DEFAULT_MCP_TIMEOUT_MS,
  }) => {
    const reqAc = new AbortController();
    const reqTimer = setTimeout(() => reqAc.abort(), timeoutMs);
    reqTimer.unref?.();

    const headers = {
      Authorization: `Bearer ${token}`,
      Accept: "application/json, text/plain, */*",
    };
    if (contentType) headers["Content-Type"] = contentType;

    let res;
    try {
      res = await fetchFn(`${baseUrl}${pathWithQuery}`, {
        method,
        headers,
        body: method !== "GET" && method !== "HEAD" && bodyBuffer ? bodyBuffer : undefined,
        signal: reqAc.signal,
      });
    } catch (err) {
      throw new DeckBridgeError(err?.message || `magpie-deckd transport failure for ${pathWithQuery}`, {
        statusCode: null,
        code: err?.name === "AbortError" ? "BRIDGE_TIMEOUT" : (err?.code || "BRIDGE_TRANSPORT_ERROR"),
        isTransportError: true,
      });
    } finally {
      clearTimeout(reqTimer);
    }

    const resBuffer = Buffer.from(await res.arrayBuffer());
    return {
      status: res.status,
      contentType: res.headers.get("content-type") || "application/json; charset=utf-8",
      bodyBuffer: resBuffer,
    };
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
    forwardApiRequest,
    openEventStream,
  };
}

/**
 * Pure-Rust `magpie-deckd` binary convergence helpers (Phase 1B v1.0-GA).
 */
export function deckDaemonAssetSpec(platform = process.platform, arch = process.arch) {
  if (platform === "win32" && arch === "x64") {
    return { assetName: "magpie-deckd-windows-x64.exe", binName: "magpie-deckd.exe" };
  }
  if (platform === "darwin" && arch === "arm64") {
    return { assetName: "magpie-deckd-darwin-arm64", binName: "magpie-deckd" };
  }
  if (platform === "darwin" && arch === "x64") {
    return { assetName: "magpie-deckd-darwin-x64", binName: "magpie-deckd" };
  }
  if (platform === "linux" && arch === "x64") {
    return { assetName: "magpie-deckd-linux-x64", binName: "magpie-deckd" };
  }
  return null;
}

export function deckDaemonCacheDir(version = "2.0.0", env = process.env) {
  const clean = String(version || "2.0.0").replace(/^v/i, "");
  const home = env?.MAGPIE_AGENTS_HOME || homedir();
  return path.join(home, ".magpie-agents", "bin", `deck-v${clean}`);
}

export function resolveDeckDaemonBinary(
  platform = process.platform,
  arch = process.arch,
  env = process.env,
  { version = "2.0.0", workspaceDir = null } = {},
) {
  const spec = deckDaemonAssetSpec(platform, arch);
  if (!spec) return null;

  if (workspaceDir) {
    for (const rel of [
      path.join("target", "release", spec.binName),
      path.join("target", "debug", spec.binName),
    ]) {
      const candidate = path.join(workspaceDir, rel);
      if (existsSync(candidate)) {
        return { path: candidate, source: "workspace", spec };
      }
    }
  }

  const cacheDir = deckDaemonCacheDir(version, env);
  for (const name of [spec.binName, spec.assetName]) {
    const cached = path.join(cacheDir, name);
    if (existsSync(cached)) {
      return { path: cached, source: "cache", spec };
    }
  }
  return null;
}

export function verifySha256(filePath, expectedHex) {
  const cleanExpected = String(expectedHex || "").trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(cleanExpected)) {
    return { ok: false, reason: "invalid sha256 hex digest" };
  }
  const actual = createHash("sha256").update(readFileSync(filePath)).digest("hex").toLowerCase();
  if (actual !== cleanExpected) {
    return { ok: false, reason: `sha256 mismatch: expected ${cleanExpected}, got ${actual}` };
  }
  return { ok: true, sha256: actual };
}

export async function ensureDeckDaemonBinary({
  platform = process.platform,
  arch = process.arch,
  env = process.env,
  version = "2.0.0",
  workspaceDir = null,
  fetchFn = fetch,
  expectedSha256 = null,
  releaseBaseUrl = `https://github.com/${DECK_RELEASE_REPO}/releases/download/v${String(version).replace(/^v/i, "")}`,
} = {}) {
  const existing = resolveDeckDaemonBinary(platform, arch, env, { version, workspaceDir });
  if (existing) {
    return { ok: true, ...existing };
  }
  const spec = deckDaemonAssetSpec(platform, arch);
  if (!spec) {
    return { ok: false, reason: `Unsupported platform/arch: ${platform}/${arch}` };
  }
  if (env?.MAGPIE_HUD_OFFLINE === "1" || env?.MAGPIE_DECK_OFFLINE === "1") {
    return { ok: false, reason: "offline mode enabled" };
  }

  const dir = deckDaemonCacheDir(version, env);
  mkdirSync(dir, { recursive: true });
  const targetPath = path.join(dir, spec.binName);
  const tmpPath = `${targetPath}.tmp-${process.pid}`;
  try {
    const url = `${releaseBaseUrl.replace(/\/+$/, "")}/${spec.assetName}`;
    const res = await fetchFn(url);
    if (!res.ok) {
      return { ok: false, reason: `HTTP ${res.status} fetching ${spec.assetName}` };
    }
    const buf = Buffer.from(await res.arrayBuffer());
    writeFileSync(tmpPath, buf);
    if (expectedSha256) {
      const chk = verifySha256(tmpPath, expectedSha256);
      if (!chk.ok) {
        rmSync(tmpPath, { force: true });
        return { ok: false, reason: chk.reason };
      }
    }
    renameSync(tmpPath, targetPath);
    if (platform !== "win32") {
      try { chmodSync(targetPath, 0o755); } catch { /* ignore */ }
    }
    return { ok: true, path: targetPath, source: "downloaded", spec };
  } catch (err) {
    rmSync(tmpPath, { force: true });
    return { ok: false, reason: err?.message || String(err) };
  }
}
