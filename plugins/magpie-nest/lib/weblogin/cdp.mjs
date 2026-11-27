// DevTools-protocol glue for the web-login engine: find or open the page
// on the channel's site, watch its cookies and storage for the token, and
// mirror what ChatLink's inAppLogin does for one provider at a time.
//
// Watch-then-poll: HttpOnly cookies never reach DOM events, so besides
// Network events a slow poll re-reads cookies and storage every interval.
// One full check per 1.5s, the throttle ChatLink found necessary.

import { listTargets } from "./browser.mjs";
import { wsConnect } from "./ws.mjs";

const FULL_CHECK_THROTTLE_MS = 1500;

export function isExpiredJwt(value, nowMs = Date.now(), skewMs = 60_000) {
  if (typeof value !== "string") return false;
  const parts = value.trim().split(".");
  if (parts.length !== 3) return false;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    if (typeof payload?.exp === "number" && Number.isFinite(payload.exp)) {
      return payload.exp * 1000 <= nowMs + skewMs;
    }
  } catch {
    return false;
  }
  return false;
}

export function cookieMatchesDomains(cookieDomain, targetDomains) {
  const clean = String(cookieDomain ?? "").trim().replace(/^\./, "").toLowerCase();
  if (!clean) return false;
  return targetDomains.some((d) => {
    const target = String(d).trim().replace(/^\./, "").toLowerCase();
    return clean === target || clean.endsWith("." + target);
  });
}

export function describeNetError(errorText, loginUrl) {
  let host = loginUrl;
  try {
    host = new URL(loginUrl).host;
  } catch {}
  const text = String(errorText ?? "");
  if (/ERR_CONNECTION_TIMED_OUT/i.test(text)) {
    return `无法连接到 ${host}（连接超时），该网站可能需要国际代理，请设置 HTTPS_PROXY / MAGPIE_NEST_PROXY 后重试`;
  }
  if (/ERR_NAME_NOT_RESOLVED/i.test(text)) {
    return `无法解析 ${host} 的域名（DNS 失败），请检查网络或代理设置`;
  }
  if (/ERR_CONNECTION_REFUSED|ERR_CONNECTION_RESET/i.test(text)) {
    return `与 ${host} 的连接被拒绝或重置，请检查网络或代理设置`;
  }
  return "";
}

export async function cdpWatch({
  port,
  channelId,
  loginUrl,
  targetDomains,
  tokenSources,
  timeoutMs,
  signal,
  extraCookies,
  extraQuery,
  extraHeaderKeys = [],
  triggerChat,
}) {
  const domainMatch = (url) => {
    if (!url) return false;
    let host;
    try {
      host = new URL(url).hostname;
    } catch {
      return false;
    }
    return targetDomains.some((d) => host === d || host.endsWith("." + d));
  };

  let target = await findTarget(port, domainMatch);
  if (!target) target = await openTarget(port, loginUrl);
  if (!target) throw new Error("browser: no usable page on 127.0.0.1:" + port);

  const ws = await wsConnect(
    { host: "127.0.0.1", port, path: target.webSocketDebuggerUrl.replace(/^ws:\/\/[^/]+/, "") },
    { timeoutMs: 10000 },
  );

  let nextId = 0;
  const pending = new Map();
  const reportedNetworkTokens = new Set();
  let lastFullCheck = 0;
  let tokenFound = null;
  let tokenVia = null;
  let sessionMeta = null;
  let userAgent = "";
  let lastNetHint = "";
  let windowClosed = false;
  const extraHeaders = {};
  const wantedHeaderKeys = new Set(extraHeaderKeys.map((k) => String(k).toLowerCase()));
  const startedAt = Date.now();

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      if (!ws.open) return reject(new Error("cdp: connection closed"));
      const id = ++nextId;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });

  ws.onMessage((raw) => {
    const msg = JSON.parse(raw);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error("cdp: " + msg.error.message));
      else resolve(msg.result);
      return;
    }
    handleEvent(msg.method, msg.params).catch(() => {});
  });

  const closedPromise = new Promise((resolve) =>
    ws.onClose(() => {
      windowClosed = true;
      resolve();
    }),
  );

  ws.onClose(() => {
    windowClosed = true;
    for (const { reject } of pending.values()) {
      reject(new Error("cdp: connection closed"));
    }
    pending.clear();
  });

  const guard = (fn, ...args) =>
    fn(...args).catch((error) => {
      if (signal?.aborted) throw error;
      return undefined;
    });

  async function findTarget(port, domainMatch) {
    const targets = await listTargets(port);
    return (
      targets.find((t) => t.type === "page" && domainMatch(t.url)) ??
      targets.find((t) => t.type === "page")
    );
  }

  async function openTarget(port, url) {
    try {
      const res = await fetch("http://127.0.0.1:" + port + "/json/new?" + encodeURIComponent(url), {
        method: "PUT",
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  }

  function headerValue(headers, name) {
    for (const [k, v] of Object.entries(headers || {})) {
      if (k.toLowerCase() === name.toLowerCase()) return String(v);
    }
    return null;
  }

  function captureExtraHeaders(headers) {
    if (wantedHeaderKeys.size === 0 || !headers) return;
    for (const [k, v] of Object.entries(headers)) {
      const lower = k.toLowerCase();
      if (wantedHeaderKeys.has(lower) && v) {
        extraHeaders[lower] = String(v).trim();
      }
    }
  }

  function matchNetworkHeaderSources(headers, suffix = "") {
    for (const source of tokenSources) {
      if (source.type !== "networkHeader") continue;
      const raw = headerValue(headers, source.key);
      if (!raw) continue;
      const token = extractFromPattern(raw, source);
      if (token && !reportedNetworkTokens.has(token)) {
        reportedNetworkTokens.add(token);
        acceptToken(token, "network header " + source.key + suffix, source);
      }
    }
  }

  async function handleEvent(method, params) {
    if (method === "Network.loadingFailed") {
      if (params?.type === "Document" && params?.errorText) {
        const hint = describeNetError(params.errorText, loginUrl);
        if (hint) lastNetHint = hint;
      }
      return;
    }
    if (method === "Network.requestWillBeSent") {
      const url = params?.request?.url ?? "";
      const headers = params?.request?.headers ?? {};
      if (!domainMatch(url)) return;
      captureExtraHeaders(headers);
      if (extraQuery && /fp=verify_/.test(url)) {
        try {
          const q = new URL(url).searchParams;
          for (const key of ["device_id", "fp", "msToken", "a_bogus", "tea_uuid", "web_id"]) {
            const v = q.get(key);
            if (v) fpQuery[key] = v;
          }
        } catch {}
      }
      matchNetworkHeaderSources(headers);
      return;
    }
    if (
      method === "Network.requestWillBeSentExtraInfo" ||
      method === "Network.responseReceivedExtraInfo"
    ) {
      const headers = params?.headers ?? {};
      captureExtraHeaders(headers);
      matchNetworkHeaderSources(headers, " (extra)");
      return;
    }
    if (method.startsWith("Storage.")) {
      await fullCheck();
      return;
    }
  }

  function extractFromPattern(raw, source) {
    const value = String(raw).trim();
    if (!value) return null;
    if (source.extractPattern) {
      const m = new RegExp(source.extractPattern, "i").exec(value);
      if (!m || !m[1]) return null;
      return m[1].trim();
    }
    return value;
  }

  async function readAll() {
    const entries = [];
    try {
      // Network.getAllCookies avoids missing cookies set on sibling subdomains
      // after OAuth redirects (target.url stays frozen at the initial URL).
      const all = await send("Network.getAllCookies").catch(() => null);
      const rawCookies = all?.cookies ?? (await send("Network.getCookies", { urls: [target.url] }))?.cookies ?? [];
      const scoped = rawCookies.filter((c) => cookieMatchesDomains(c.domain, targetDomains));
      lastCookies = scoped;
      for (const c of scoped) {
        entries.push({ where: "cookie", key: c.name, value: c.value });
      }
    } catch {}
    try {
      if (!userAgent) {
        const uaRes = await send("Runtime.evaluate", { expression: "navigator.userAgent", returnByValue: true });
        if (typeof uaRes?.result?.value === "string") userAgent = uaRes.result.value;
      }
      const expr = "JSON.stringify(Object.entries(localStorage))";
      const result = await send("Runtime.evaluate", { expression: expr, returnByValue: true });
      for (const [key, value] of JSON.parse(result?.result?.value || "[]")) {
        entries.push({ where: "localStorage", key, value: String(value) });
      }
    } catch {}
    for (const source of tokenSources) {
      if (source.type !== "sessionFetch") continue;
      try {
        const hrefRes = await send("Runtime.evaluate", { expression: "location.href", returnByValue: true });
        if (!domainMatch(hrefRes?.result?.value)) continue;
        const evalExpr = `(async () => {
          try {
            const r = await fetch(${JSON.stringify(source.url)}, { credentials: "include" });
            if (!r.ok) return "";
            return await r.text();
          } catch { return ""; }
        })()`;
        const res = await send("Runtime.evaluate", {
          expression: evalExpr,
          awaitPromise: true,
          returnByValue: true,
        });
        const text = String(res?.result?.value || "").trim();
        if (text) entries.push({ where: "sessionFetch", key: source.url, value: text });
      } catch {}
    }
    return entries;
  }

  async function fullCheck() {
    if (tokenFound && (!extraQuery || Object.keys(fpQuery).length > 0)) return;
    if (Date.now() - lastFullCheck < FULL_CHECK_THROTTLE_MS) return;
    lastFullCheck = Date.now();
    try {
      const entries = await readAll();
      for (const entry of entries) {
        for (const source of tokenSources) {
          if (source.type === "networkHeader") continue;
          if (source.type === "sessionFetch") {
            if (entry.where === "sessionFetch" && entry.key === source.url) {
              acceptToken(entry.value, "sessionFetch " + source.url, source);
            }
            continue;
          }
          if (source.key !== entry.key) continue;
          if ((source.type === "cookie") !== (entry.where === "cookie")) continue;
          acceptToken(entry.value, source.type + " " + entry.key, source);
        }
      }
    } catch {}
  }

  function acceptToken(rawValue, via, source) {
    if (tokenFound) return;
    let value = typeof rawValue === "string" ? rawValue.trim() : "";
    if (!value) return;
    let parsedMeta = null;
    if (value.startsWith("{")) {
      // AppKit-wrapped / 结构化值：{"value":"…","__version":"0"} 或声明了 jsonField
      try {
        const wrapped = JSON.parse(value);
        const field = source?.jsonField;
        if (field && typeof wrapped?.[field] === "string") value = wrapped[field].trim();
        else if (typeof wrapped?.value === "string") value = wrapped.value.trim();
        // Capture optional session metadata (e.g. ChatGPT /api/auth/session).
        const email = typeof wrapped?.user?.email === "string" ? wrapped.user.email.trim() : "";
        const name = typeof wrapped?.user?.name === "string" ? wrapped.user.name.trim() : "";
        const userId = typeof wrapped?.user?.id === "string" ? wrapped.user.id.trim() : "";
        const chatgptAccountId =
          typeof wrapped?.account?.id === "string"
            ? wrapped.account.id.trim()
            : typeof wrapped?.accounts?.default?.account?.account_id === "string"
              ? wrapped.accounts.default.account.account_id.trim()
              : "";
        if (email || name || userId || chatgptAccountId) {
          parsedMeta = {
            ...(email ? { email } : {}),
            ...(name ? { name } : {}),
            ...(userId ? { userId } : {}),
            ...(chatgptAccountId ? { chatgptAccountId } : {}),
          };
        }
      } catch {}
    }
    if (value.length < 16 || /^\d+$/.test(value)) return;
    // Reject expired JWTs left over in a reused browser profile so re-login does not flash-close.
    if (isExpiredJwt(value)) return;
    tokenFound = value;
    tokenVia = via;
    if (parsedMeta) sessionMeta = parsedMeta;
  }

  // WAF cookie 集：有的网关（chat.qwen.ai 走阿里 WAF）只认浏览器整套 cookie，
  // 裸 Bearer 会被挑战页拦下。登录时把它们收齐，随令牌一起落库。
  function collectCookies() {
    const out = [];
    for (const c of lastCookies) {
      const v = String(c.value ?? "");
      if (v) out.push(c.name + "=" + v);
    }
    return out.join("; ");
  }
  let lastCookies = [];
  const fpQuery = {};

  await guard(() => send("Network.enable"));
  await guard(() => send("DOMStorage.enable"));
  await guard(() => send("Storage.enable"));
  await fullCheck();

  const poll = setInterval(() => {
    fullCheck().catch(() => {});
  }, FULL_CHECK_THROTTLE_MS);

  // 主令牌命中后仍可能要等指纹 query：渠道声明了 triggerChat 就在页面里发一条
  // 消息，让真实 chat 请求把 fp/msToken/a_bogus 带出来（豆包就是这样）。
  /**
   * 触发一次真实对话请求，好让指纹参数（fp/msToken/a_bogus）出现在 URL 里。
   * 步骤：可选导航到对话页 → 等输入框就绪 → 填字 → 回车/点发送。
   */
  async function triggerChatOnce() {
    const spec = typeof triggerChat === "string" ? { text: triggerChat } : triggerChat || {};
    try {
      if (spec.navigate) {
        await send("Page.navigate", { url: spec.navigate }).catch(() => {});
        await delay(3000);
      }
      const readyMs = Number(spec.readyMs) || 15000;
      const sel = String(spec.readySelector || "textarea");
      const started = Date.now();
      for (;;) {
        const probe = await send("Runtime.evaluate", {
          expression: "!!document.querySelector(" + JSON.stringify(sel) + ")",
          returnByValue: true,
        }).catch(() => null);
        if (probe?.result?.value === true) break;
        if (Date.now() - started > readyMs) return;
        await delay(700);
      }
      const typed = await send("Runtime.evaluate", {
        expression: `(() => {
          const ta = document.querySelector(${JSON.stringify(sel)});
          if (!ta) return 'no-input';
          ta.focus();
          const text = ${JSON.stringify(String(spec.text || "hi"))};
          if (ta.tagName === 'TEXTAREA') {
            const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
            setter.call(ta, text);
            ta.dispatchEvent(new Event('input', { bubbles: true }));
          } else {
            document.execCommand('insertText', false, text);
          }
          return ta.value === text || ta.textContent.includes(text) ? 'typed' : 'typed-partial';
        })()`,
        returnByValue: true,
      }).catch(() => null);
      await delay(1200);
      await send("Runtime.evaluate", {
        expression: `(() => {
          const form = document.querySelector('form');
          if (form) {
            const btn = [...form.querySelectorAll('button')].filter((b) => !b.disabled && b.type === 'submit').pop();
            if (btn) { btn.click(); return 'clicked'; }
          }
          const ta = document.querySelector(${JSON.stringify(sel)});
          if (ta) {
            for (const type of ['keydown', 'keypress', 'keyup']) {
              ta.dispatchEvent(new KeyboardEvent(type, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
            }
            return 'enter';
          }
          return 'no-action';
        })()`,
        returnByValue: true,
      }).catch(() => {});
    } catch {}
  }

  const onAbort = () => {
    try {
      ws.close();
    } catch {}
  };
  signal?.addEventListener?.("abort", onAbort);

  let triggered = false;
  try {
    while (Date.now() - startedAt < timeoutMs) {
      const done = tokenFound && (!extraQuery || Object.keys(fpQuery).length > 0);
      if (done) break;
      if (windowClosed || !ws.open || signal?.aborted) break;
      if (tokenFound && extraQuery && !triggered) {
        triggered = true;
        await triggerChatOnce();
      }
      await Promise.race([closedPromise, delay(500)]);
    }
  } finally {
    signal?.removeEventListener?.("abort", onAbort);
    clearInterval(poll);
    try {
      ws.close();
    } catch {}
  }

  if (signal?.aborted) throw new Error("browser login: aborted");
  if (!tokenFound && windowClosed) {
    throw new Error("browser login: 登录窗口已关闭，授权已取消");
  }
  if (!tokenFound) {
    const seconds = Math.round(timeoutMs / 1000);
    const suffix = lastNetHint ? "；" + lastNetHint : "";
    throw Object.assign(new Error("browser login: " + channelId + " " + seconds + " 秒内没有出现令牌" + suffix), {
      timeout: true,
    });
  }
  return {
    token: tokenFound,
    via: tokenVia,
    target,
    ...(sessionMeta ? { sessionMeta } : {}),
    ...(userAgent ? { userAgent } : {}),
    ...(extraCookies ? { cookieJar: collectCookies() } : {}),
    ...(extraQuery && Object.keys(fpQuery).length ? { fpQuery } : {}),
    ...(Object.keys(extraHeaders).length ? { extraHeaders } : {}),
  };
}

function delay(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms).unref?.();
  });
}
