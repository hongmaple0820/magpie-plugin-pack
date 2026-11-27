// Zero-dependency local HTTP loopback callback server for OAuth flows.
// Shared by gemini, trae, lobsterai, etc.

import http from "node:http";

/** Track active preferred-port listeners so re-clicking login cleanly reclaims the official port. */
const activeByPort = new Map();

const BRAND_SVG = `<svg viewBox="0 0 48 48" width="44" height="44" aria-hidden="true"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#38bdf8"/><stop offset="1" stop-color="#46cbe2"/></linearGradient></defs><rect width="48" height="48" rx="14" fill="#182235" stroke="rgba(56,189,248,.35)"/><path d="M13 31c5-7 11-11 22-14-3 6-8 12-16 16l-6-2z" fill="url(#g)"/><circle cx="31" cy="18" r="2.2" fill="#ffd98a"/></svg>`;

const SUCCESS_HTML = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>鹊巢 · 授权成功</title>
<style>body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:radial-gradient(circle at 50% 0%,#1a2842 0%,#0d1420 70%);color:#f1f5f9}
.card{padding:32px 40px;border-radius:16px;background:rgba(20,28,44,.86);border:1px solid rgba(148,163,184,.18);backdrop-filter:blur(18px);box-shadow:0 20px 50px rgba(0,0,0,.45);text-align:center;max-width:420px}
.badge{display:inline-flex;align-items:center;gap:6px;padding:3px 10px;border-radius:999px;background:rgba(52,211,153,.14);color:#34d399;font-size:12px;font-weight:600;margin:14px 0 10px}
h1{font-size:20px;margin:0 0 8px;color:#f8fafc;letter-spacing:-.01em}p{margin:0;font-size:13px;color:#94a3b8;line-height:1.65}</style>
</head><body><div class="card">${BRAND_SVG}<div class="badge">● 授权已完成</div><h1>已安全回传至 Magpie</h1><p>凭证与刷新令牌已自动保存，您现在可以安全关闭此标签页并返回 Magpie 使用。</p></div></body></html>`;

function errorHtml(message) {
  const safe = String(message ?? "授权失败")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>鹊巢 · 授权未完成</title>
<style>body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:radial-gradient(circle at 50% 0%,#2b1822 0%,#0d1420 70%);color:#f1f5f9}
.card{padding:32px 40px;border-radius:16px;background:rgba(24,24,36,.88);border:1px solid rgba(248,113,113,.28);backdrop-filter:blur(18px);box-shadow:0 20px 50px rgba(0,0,0,.45);text-align:center;max-width:460px}
.badge{display:inline-flex;align-items:center;gap:6px;padding:3px 10px;border-radius:999px;background:rgba(248,113,113,.15);color:#f87171;font-size:12px;font-weight:600;margin:14px 0 10px}
h1{font-size:20px;margin:0 0 8px;color:#f8fafc}p{margin:0;font-size:13px;color:#cbd5e1;line-height:1.65}</style>
</head><body><div class="card">${BRAND_SVG}<div class="badge">● 授权未完成</div><h1>请返回 Magpie 重试</h1><p>${safe}</p></div></body></html>`;
}

function listenOne(server, port, host) {
  return new Promise((resolve, reject) => {
    const onError = (err) => {
      server.off("listening", onListening);
      reject(err);
    };
    const onListening = () => {
      server.off("error", onError);
      resolve(server.address().port);
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(port, host);
  });
}

/**
 * Start a short-lived loopback HTTP callback server.
 *
 * `handleRequest(url)` returns:
 *   - `{ done: true, value, html? }` to resolve `waitForResult()` and close the server;
 *   - `{ done: false, status?, html? }` to reply without finishing (e.g. favicon);
 *   - `{ error: string, status? }` to reject `waitForResult()` and close the server.
 */
export async function startLoopbackServer({
  preferredPort = 0,
  host = "127.0.0.1",
  dualStack = false,
  callbackPath = "/callback",
  timeoutMs = 300_000,
  handleRequest,
}) {
  let settled = false;
  let resolveResult;
  let rejectResult;
  const resultPromise = new Promise((resolve, reject) => {
    resolveResult = resolve;
    rejectResult = reject;
  });

  const servers = [];
  let timer = null;
  let boundPort = 0;

  if (preferredPort > 0 && activeByPort.has(preferredPort)) {
    try {
      activeByPort.get(preferredPort)();
    } catch {}
    activeByPort.delete(preferredPort);
  }

  const closeAll = () => {
    clearTimeout(timer);
    if (boundPort > 0 && activeByPort.get(boundPort) === closeAll) {
      activeByPort.delete(boundPort);
    }
    for (const srv of servers) {
      try {
        srv.close();
      } catch {}
    }
  };

  const listener = (req, res) => {
    const url = new URL(req.url || "/", `http://${host}`);
    if (callbackPath && url.pathname !== callbackPath) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not Found");
      return;
    }

    Promise.resolve()
      .then(() => handleRequest(url, req))
      .then((outcome) => {
        if (!outcome || outcome.done === false) {
          res.writeHead(outcome?.status ?? 200, { "Content-Type": "text/html; charset=utf-8" });
          res.end(outcome?.html ?? "OK");
          return;
        }
        if (outcome.error) {
          res.writeHead(outcome.status ?? 400, { "Content-Type": "text/html; charset=utf-8" });
          res.end(errorHtml(outcome.error));
          if (!settled) {
            settled = true;
            closeAll();
            rejectResult(new Error(outcome.error));
          }
          return;
        }
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(outcome.html ?? SUCCESS_HTML);
        if (!settled) {
          settled = true;
          closeAll();
          resolveResult(outcome.value);
        }
      })
      .catch((err) => {
        const msg = String(err?.message ?? err);
        res.writeHead(500, { "Content-Type": "text/html; charset=utf-8" });
        res.end(errorHtml(msg));
        if (!settled) {
          settled = true;
          closeAll();
          rejectResult(err);
        }
      });
  };

  const primary = http.createServer(listener);
  servers.push(primary);
  let port;
  try {
    port = await listenOne(primary, preferredPort, host);
  } catch {
    port = await listenOne(primary, 0, host);
  }
  boundPort = port;
  if (preferredPort > 0 && port === preferredPort) {
    activeByPort.set(port, closeAll);
  }

  if (dualStack) {
    // Best-effort IPv6 loopback on the same port (browsers often resolve localhost to ::1).
    const v6 = http.createServer(listener);
    try {
      await listenOne(v6, port, "::1");
      servers.push(v6);
    } catch {
      try {
        v6.close();
      } catch {}
    }
  }

  timer = setTimeout(() => {
    if (!settled) {
      settled = true;
      closeAll();
      rejectResult(Object.assign(new Error("登录回调超时，请重新发起授权"), { timeout: true }));
    }
  }, timeoutMs);
  timer.unref?.();

  return {
    port,
    close: closeAll,
    wait(signal) {
      if (!signal) return resultPromise;
      return new Promise((resolve, reject) => {
        if (signal.aborted) {
          closeAll();
          reject(new Error("授权已取消"));
          return;
        }
        const onAbort = () => {
          if (!settled) {
            settled = true;
            closeAll();
            reject(new Error("授权已取消"));
          }
        };
        signal.addEventListener("abort", onAbort, { once: true });
        resultPromise.then(
          (val) => {
            signal.removeEventListener("abort", onAbort);
            resolve(val);
          },
          (err) => {
            signal.removeEventListener("abort", onAbort);
            reject(err);
          },
        );
      });
    },
  };
}
