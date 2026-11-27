// 页面内请求：把对话请求放到真实浏览器页面里发。
//
// 为什么要这么做：有些网关（豆包）除了 cookie 和指纹 query，还按「请求是不是
// 真浏览器发的」做风控——同样的 cookie、同样的指纹，Node 直接 fetch 会被判
// STREAM_ERROR 710022004 rate limited / subtype: slide（滑块验证）。页面内
// fetch 带着真实的 TLS 指纹、UA、sec-ch-ua、referrer 与 JS 上下文，风控放行。
//
// 代价：需要常驻一个浏览器实例。这里按 profile 复用同一个窗口，闲置超时后
// 自动关闭，避免留下僵尸窗口。

import { findBrowser, freePort, killProfileHolders, launchBrowser, killBrowser, profileDirFor, waitCdp } from "./browser.mjs";
import { listTargets } from "./browser.mjs";
import { wsConnect } from "./ws.mjs";

const IDLE_CLOSE_MS = 5 * 60 * 1000;
const sessions = new Map(); // profileDir -> { port, child, ws, send, ready, idleAt, onBinding }
const profileLocks = new Map(); // profileDir -> Promise tail
let reapTimer = null;

function ensureReapTimer() {
  if (reapTimer) return;
  reapTimer = setInterval(() => {
    reapIdleSessions();
    if (sessions.size === 0 && reapTimer) {
      clearInterval(reapTimer);
      reapTimer = null;
    }
  }, 60_000);
  reapTimer.unref?.();
}

function withProfileLock(profileDir, fn) {
  const prev = profileLocks.get(profileDir) ?? Promise.resolve();
  let release;
  const gate = new Promise((r) => {
    release = r;
  });
  const tail = prev.then(() => gate, () => gate);
  profileLocks.set(profileDir, tail);
  return prev
    .catch(() => {})
    .then(fn)
    .finally(() => {
      release();
      if (profileLocks.get(profileDir) === tail) profileLocks.delete(profileDir);
    });
}

function delay(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms).unref?.();
  });
}

/** 建立（或复用）一个带 DevTools 的浏览器会话。 */
async function openSession(profileDir, startUrl) {
  const existing = sessions.get(profileDir);
  if (existing?.ws?.open) {
    existing.idleAt = Date.now();
    return existing;
  }

  const exe = findBrowser();
  if (!exe) throw new Error("页面内请求需要 Chrome 或 Edge；设置 MAGPIE_NEST_BROWSER 指向可执行文件");

  await killProfileHolders(profileDir);
  const port = await freePort();
  const child = launchBrowser({ exe, profileDir, port, startUrl, offscreen: true });
  await waitCdp(port, 25000);

  const targets = await listTargets(port);
  const page = targets.find((t) => t.type === "page");
  if (!page) throw new Error("页面内请求：浏览器没有可用页面");

  const ws = await wsConnect(
    { host: "127.0.0.1", port, path: page.webSocketDebuggerUrl.replace(/^ws:\/\/[^/]+/, "") },
    { timeoutMs: 10000 },
  );

  let nextId = 0;
  const pending = new Map();
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      if (!ws.open) return reject(new Error("页面内请求：连接已断开"));
      const id = ++nextId;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });

  const bindingHandlers = new Map();
  ws.onMessage((raw) => {
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
      return;
    }
    if (msg.method === "Runtime.bindingCalled") {
      const handler = bindingHandlers.get(msg.params?.name);
      if (handler) handler(msg.params?.payload);
    }
  });
  ws.onClose(() => {
    for (const { reject } of pending.values()) reject(new Error("页面内请求：连接已断开"));
    pending.clear();
    bindingHandlers.clear();
    sessions.delete(profileDir);
    killBrowser(child).catch(() => {});
  });

  await send("Page.enable").catch(() => {});
  await send("Runtime.enable").catch(() => {});

  const session = { port, child, ws, send, ready: false, idleAt: Date.now(), bindingHandlers };
  sessions.set(profileDir, session);
  ensureReapTimer();
  return session;
}

/** 等到页面停在目标域上，并且 localStorage 里能看到该渠道的令牌。 */
async function ensureLoggedIn(session, targetDomains, tokenKeys, timeoutMs) {
  const started = Date.now();
  const onDomain = (url) => {
    try {
      const host = new URL(url).hostname;
      return targetDomains.some((d) => host === d || host.endsWith("." + d));
    } catch {
      return false;
    }
  };
  for (;;) {
    const targets = await listTargets(session.port).catch(() => []);
    const page = targets.find((t) => t.type === "page" && onDomain(t.url));
    if (page) {
      if (!tokenKeys?.length) return page;
      const probe = await session
        .send("Runtime.evaluate", {
          expression: "JSON.stringify(Object.keys(localStorage))",
          returnByValue: true,
        })
        .catch(() => null);
      const keys = (() => {
        try {
          return JSON.parse(probe?.result?.value || "[]");
        } catch {
          return [];
        }
      })();
      if (tokenKeys.every((k) => keys.includes(k))) return page;
    }
    if (Date.now() - started > timeoutMs) {
      throw new Error("页面内请求：" + timeoutMs / 1000 + " 秒内浏览器没有停在已登录的页面");
    }
    await delay(700);
  }
}

/**
 * 在页面里发一个请求。
 * 返回 { status, contentType, text }——SSE 由调用方自己投影。
 */
export async function pageRequest({
  channelId,
  profileDir,
  targetDomains,
  loginUrl,
  tokenKeys = [],
  url,
  body,
  headers = {},
  loginWaitMs = 300000,
  timeoutMs = 180000,
  onChunk,
}) {
  const dir = profileDir ?? profileDirFor(channelId);
  return await withProfileLock(dir, async () => {
    const session = await openSession(dir, loginUrl);

    let bindingName = "";
    try {
      await ensureLoggedIn(session, targetDomains, tokenKeys, loginWaitMs);

      // 页面可能停在别的路由（登录跳转、落地页）：先导航到对话页再发请求，
      // 否则同源检查会让 fetch 直接 TypeError: Failed to fetch。
      const current = await session
        .send("Runtime.evaluate", { expression: "location.href", returnByValue: true })
        .catch(() => null);
      const here = String(current?.result?.value || "");
      const sameOrigin = (() => {
        try {
          const host = new URL(here).hostname;
          return targetDomains.some((d) => host === d || host.endsWith("." + d));
        } catch {
          return false;
        }
      })();
      if (!sameOrigin) {
        await session.send("Page.navigate", { url: loginUrl }).catch(() => {});
        await delay(4000);
        await ensureLoggedIn(session, targetDomains, tokenKeys, loginWaitMs);
      }

      if (typeof onChunk === "function") {
        bindingName = "__magpieChunk_" + Math.random().toString(36).slice(2, 10);
        session.bindingHandlers.set(bindingName, onChunk);
        await session.send("Runtime.addBinding", { name: bindingName }).catch(() => {});
      }

      const expression = `(async () => {
        const res = await fetch(${JSON.stringify(url)}, {
          method: "POST",
          credentials: "include",
          headers: Object.assign({ "Content-Type": "application/json" }, ${JSON.stringify(headers)}),
          body: ${JSON.stringify(typeof body === "string" ? body : JSON.stringify(body))},
        });
        const contentType = res.headers.get("content-type") || "";
        const emit = ${bindingName ? `typeof window[${JSON.stringify(bindingName)}] === "function" ? window[${JSON.stringify(bindingName)}] : null` : "null"};
        if (emit && res.body) {
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let full = "";
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            const part = decoder.decode(value, { stream: true });
            full += part;
            if (part) emit(part);
          }
          const tail = decoder.decode();
          if (tail) { full += tail; emit(tail); }
          return JSON.stringify({ status: res.status, contentType, text: full });
        }
        const text = await res.text();
        return JSON.stringify({ status: res.status, contentType, text });
      })()`;

      const result = await session.send("Runtime.evaluate", {
        expression,
        awaitPromise: true,
        returnByValue: true,
        timeout: timeoutMs,
      });

      if (result?.exceptionDetails) {
        throw new Error("页面内请求失败：" + (result.exceptionDetails.text || "脚本异常"));
      }
      const value = result?.result?.value;
      if (!value) throw new Error("页面内请求：页面没有返回内容");
      session.idleAt = Date.now();
      return JSON.parse(value);
    } catch (error) {
      // 一次失败就关掉会话：下次重新拉起，避免带着半死窗口继续撞墙。
      await closePageSession(dir).catch(() => {});
      throw error;
    } finally {
      if (bindingName) session.bindingHandlers.delete(bindingName);
    }
  });
}

/**
 * 在真实浏览器页面里发一个流式请求，响应头一到达即返回标准 Response(ReadableStream)，
 * 通过 CDP Runtime.addBinding 实时推流回 Node，流结束后才释放同 profile 串行锁。
 */
export async function pageStream({
  channelId,
  profileDir,
  targetDomains,
  loginUrl,
  tokenKeys = [],
  url,
  body,
  headers = {},
  loginWaitMs = 300000,
  timeoutMs = 180000,
  signal,
}) {
  const dir = profileDir ?? profileDirFor(channelId);
  const prev = profileLocks.get(dir) ?? Promise.resolve();
  let releaseLock;
  const gate = new Promise((r) => {
    releaseLock = r;
  });
  const tail = prev.then(() => gate, () => gate);
  profileLocks.set(dir, tail);

  let lockReleased = false;
  const unlock = () => {
    if (lockReleased) return;
    lockReleased = true;
    releaseLock();
    if (profileLocks.get(dir) === tail) profileLocks.delete(dir);
  };

  try {
    await prev.catch(() => {});
    if (signal?.aborted) throw new Error("页面内流式请求已取消");

    const session = await openSession(dir, loginUrl);
    await ensureLoggedIn(session, targetDomains, tokenKeys, loginWaitMs);

    const current = await session
      .send("Runtime.evaluate", { expression: "location.href", returnByValue: true })
      .catch(() => null);
    const here = String(current?.result?.value || "");
    const sameOrigin = (() => {
      try {
        const host = new URL(here).hostname;
        return targetDomains.some((d) => host === d || host.endsWith("." + d));
      } catch {
        return false;
      }
    })();
    if (!sameOrigin) {
      await session.send("Page.navigate", { url: loginUrl }).catch(() => {});
      await delay(4000);
      await ensureLoggedIn(session, targetDomains, tokenKeys, loginWaitMs);
    }

    const bindingName = "__magpieStream_" + Math.random().toString(36).slice(2, 10);
    await session.send("Runtime.addBinding", { name: bindingName });

    const encoder = new TextEncoder();
    let streamController = null;
    let settledHead = false;
    let resolveHead;
    let rejectHead;
    const headPromise = new Promise((res, rej) => {
      resolveHead = res;
      rejectHead = rej;
    });

    let finished = false;
    const finish = (err) => {
      if (finished) return;
      finished = true;
      clearTimeout(guardTimer);
      session.bindingHandlers.delete(bindingName);
      session.idleAt = Date.now();
      if (!settledHead) {
        settledHead = true;
        rejectHead(err || new Error("页面内流式请求在响应头到达前中断"));
      } else if (streamController) {
        try {
          if (err) streamController.error(err);
          else streamController.close();
        } catch {}
      }
      unlock();
    };

    const guardTimer = setTimeout(() => {
      closePageSession(dir).catch(() => {});
      finish(new Error("页面内流式请求超时"));
    }, timeoutMs);
    guardTimer.unref?.();

    const readable = new ReadableStream({
      start(controller) {
        streamController = controller;
      },
      cancel() {
        finish();
      },
    });

    if (signal) {
      signal.addEventListener("abort", () => finish(new Error("页面内流式请求已取消")), { once: true });
    }

    session.bindingHandlers.set(bindingName, (payload) => {
      const msg = String(payload ?? "");
      if (msg.startsWith("H:")) {
        if (!settledHead) {
          settledHead = true;
          try {
            const meta = JSON.parse(msg.slice(2));
            resolveHead(meta);
          } catch {
            resolveHead({ status: 200, contentType: "text/event-stream" });
          }
        }
        return;
      }
      if (msg.startsWith("C:")) {
        const text = msg.slice(2);
        if (text && streamController && !finished) {
          try {
            streamController.enqueue(encoder.encode(text));
          } catch {}
        }
        return;
      }
      if (msg === "E") {
        finish();
        return;
      }
      if (msg.startsWith("X:")) {
        const err = new Error("页面内流式请求失败：" + msg.slice(2));
        closePageSession(dir).catch(() => {});
        finish(err);
      }
    });

    const expression = `(async () => {
      const emit = window[${JSON.stringify(bindingName)}];
      try {
        const res = await fetch(${JSON.stringify(url)}, {
          method: "POST",
          credentials: "include",
          headers: Object.assign({ "Content-Type": "application/json" }, ${JSON.stringify(headers)}),
          body: ${JSON.stringify(typeof body === "string" ? body : JSON.stringify(body))},
        });
        const contentType = res.headers.get("content-type") || "";
        emit("H:" + JSON.stringify({ status: res.status, contentType }));
        if (res.body) {
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            const part = decoder.decode(value, { stream: true });
            if (part) emit("C:" + part);
          }
          const tail = decoder.decode();
          if (tail) emit("C:" + tail);
        } else {
          const text = await res.text();
          if (text) emit("C:" + text);
        }
        emit("E");
      } catch (e) {
        emit("X:" + String(e && e.message ? e.message : e));
      }
    })()`;

    // Fire-and-forget evaluate: events stream back through Runtime.bindingCalled.
    session
      .send("Runtime.evaluate", {
        expression,
        awaitPromise: false,
        returnByValue: false,
      })
      .catch((err) => {
        closePageSession(dir).catch(() => {});
        finish(err);
      });

    const meta = await headPromise;
    return new Response(readable, {
      status: Number(meta?.status) || 200,
      headers: { "content-type": meta?.contentType || "text/event-stream; charset=utf-8" },
    });
  } catch (error) {
    unlock();
    throw error;
  }
}

export async function closePageSession(profileDir) {
  const session = sessions.get(profileDir);
  if (!session) return;
  sessions.delete(profileDir);
  try {
    session.ws.close();
  } catch {}
  await killBrowser(session.child).catch(() => {});
}

/** 闲置回收：宿主进程里没有定时任务的地方，由每次调用顺手清理。 */
export function reapIdleSessions() {
  const now = Date.now();
  for (const [dir, session] of sessions) {
    if (now - session.idleAt > IDLE_CLOSE_MS) {
      closePageSession(dir).catch(() => {});
    }
  }
}
