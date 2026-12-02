// Si Reset 多厂商重置追踪备用适配器（静态 JSON 优先 + RSS 降级兜底）。
import { extractTweetId } from "./aihot.mjs";

const SUMMARY_URL = "https://si-reset.com/data/summary.json";
const RSS_URL = "https://si-reset.com/rss.xml";
const DEFAULT_TIMEOUT_MS = 5500;

const PROVIDER_MAP = {
  gemini: "antigravity",
  antigravity: "antigravity",
  codex: "codex",
  claude: "claude",
};

/**
 * 解析 `https://si-reset.com/data/summary.json`。
 */
export function parseSiResetSummary(json) {
  const providers = json?.providers;
  if (!providers || typeof providers !== "object") {
    throw new Error("si-reset summary missing providers");
  }
  const byProvider = {};
  for (const [key, v] of Object.entries(providers)) {
    const canonical = PROVIDER_MAP[String(key).toLowerCase()];
    if (!canonical || !v || typeof v !== "object") continue;
    const url = v.lastResetSourceUrl || v.lastResetUrl || "";
    byProvider[canonical] = {
      provider: canonical,
      name: v.name || canonical,
      product: v.product || "",
      account: v.account || "",
      accountUrl: v.accountUrl || "",
      totalResets: Number.isFinite(v.totalResets) ? v.totalResets : null,
      bankedResets: Number.isFinite(v.bankedResets) ? v.bankedResets : null,
      avgIntervalDays: Number.isFinite(v.avgIntervalDays) ? v.avgIntervalDays : null,
      longestWaitDays: Number.isFinite(v.longestWaitDays) ? v.longestWaitDays : null,
      firstResetAt: v.firstResetAt || null,
      lastResetAt: v.lastResetAt || null,
      lastResetType: v.lastResetType || "reset",
      lastResetScope: v.lastResetScope || "",
      lastResetUrl: url,
      tweetId: extractTweetId(url),
      lastResetNote: v.lastResetNote || "",
      generatedAt: json.generatedAt || null,
      sourceId: "si-reset",
    };
  }
  return {
    generatedAt: json.generatedAt || null,
    byProvider,
    sourceId: "si-reset",
  };
}

function xmlTag(block, tag) {
  const m = new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`, "i").exec(block);
  if (!m) return "";
  return m[1]
    .replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim();
}

/**
 * 当 `summary.json` 不可用时，解析 `https://si-reset.com/rss.xml` 作为二阶兜底。
 */
export function parseSiResetRss(xml) {
  const byProvider = {};
  for (const m of String(xml || "").matchAll(/<item>([\s\S]*?)<\/item>/gi)) {
    const blk = m[1];
    const title = xmlTag(blk, "title");
    const pubDate = xmlTag(blk, "pubDate");
    const link = xmlTag(blk, "link");
    const lower = title.toLowerCase();
    let canonical = null;
    if (lower.includes("gemini") || lower.includes("antigravity")) canonical = "antigravity";
    else if (lower.includes("codex")) canonical = "codex";
    else if (lower.includes("claude")) canonical = "claude";
    if (!canonical || byProvider[canonical]) continue;
    const ts = Date.parse(pubDate);
    byProvider[canonical] = {
      provider: canonical,
      name: canonical === "antigravity" ? "Google Gemini" : canonical === "codex" ? "OpenAI Codex" : "Anthropic Claude",
      product: "",
      account: "",
      accountUrl: "",
      totalResets: null,
      bankedResets: null,
      avgIntervalDays: null,
      longestWaitDays: null,
      firstResetAt: null,
      lastResetAt: Number.isFinite(ts) ? new Date(ts).toISOString() : pubDate || null,
      lastResetType: lower.includes("banked") ? "banked" : "reset",
      lastResetScope: "",
      lastResetUrl: link,
      tweetId: extractTweetId(link),
      lastResetNote: title,
      generatedAt: null,
      sourceId: "si-reset-rss",
    };
  }
  return {
    generatedAt: null,
    byProvider,
    sourceId: "si-reset",
  };
}

async function fetchText(url, { fetchImpl = fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { signal: ac.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchSiResets(opts = {}) {
  try {
    const text = await fetchText(SUMMARY_URL, opts);
    return parseSiResetSummary(JSON.parse(text));
  } catch (primaryErr) {
    try {
      const xml = await fetchText(RSS_URL, opts);
      const parsed = parseSiResetRss(xml);
      if (Object.keys(parsed.byProvider).length > 0) return parsed;
    } catch { /* fall through */ }
    throw primaryErr;
  }
}
