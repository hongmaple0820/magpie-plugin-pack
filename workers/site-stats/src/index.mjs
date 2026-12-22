// 官网访问计数端点（Cloudflare Worker + KV，零依赖、零第三方 SDK）。
//
// 职责边界：
//   - POST /hit —— 官网首页静默上报一次访问，累加 PV / UV 与今日 PV / UV；
//   - GET  /    —— 返回聚合结果，供鹊楼 HUD 的「站点数据」卡片读取；
//   - GET  /health —— 存活探针（不计数）。
//
// 隐私红线：
//   - 不写 Cookie、不落原始 IP，只保存「IP + 服务端盐」的 SHA-256 前 8 字节；
//   - 只统计站点自身来源的上报（Origin 不在白名单直接 403）；
//   - UV 的判定靠访客哈希标记，标记只存放「最近访问日期」，不与其他数据关联。
//
// 计数口径（与 HUD 卡片文案保持一致）：
//   - pv      —— 历史累计访问次数（每次上报 +1，同一天刷新重复计）
//   - uv      —— 历史累计独立访客（同一访客哈希只计一次）
//   - todayPv —— 当天访问次数（UTC+8 自然日）
//   - todayUv —— 当天独立访客（当天未出现过的哈希 +1）
//
// 一致性说明：KV 是最终一致存储，没有原子自增，并发上报可能丢少量计数。
// 本项目定位是「有个真实数字可看」，不承担计费 / 报表职责，因此接受近似值。

const STATS_KEY = "agg";
const VISITOR_PREFIX = "s:";
const DAY_TIMEZONE_OFFSET_MIN = 8 * 60;
const JSON_HEADERS = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };

/** 允许上报的来源；可用环境变量 ALLOWED_ORIGINS（逗号分隔）覆盖或追加。 */
export const DEFAULT_ORIGINS = [
  "https://magpie-plugin-pack.pages.dev",
  "https://magpie-plugin-pack.hongmaple.top",
  "https://hongmaple0820.github.io",
];

/** 按 UTC+8 取自然日，避免 Cloudflare 边缘默认 UTC 导致「今日」错位。 */
export function isoDay(ms = Date.now()) {
  const shifted = new Date(ms + DAY_TIMEZONE_OFFSET_MIN * 60_000);
  return shifted.toISOString().slice(0, 10);
}

function num(v) {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;
}

/** 把 KV 里的原始字符串折成完整结构；跨天时清零今日计数。 */
export function normalizeAgg(raw, day) {
  let parsed = null;
  try {
    parsed = raw ? JSON.parse(raw) : null;
  } catch {
    parsed = null;
  }
  const agg = {
    pv: num(parsed?.pv),
    uv: num(parsed?.uv),
    day: typeof parsed?.day === "string" && parsed.day ? parsed.day : day,
    dayPv: num(parsed?.dayPv),
    dayUv: num(parsed?.dayUv),
    updatedAt: typeof parsed?.updatedAt === "string" ? parsed.updatedAt : null,
  };
  if (agg.day !== day) {
    agg.day = day;
    agg.dayPv = 0;
    agg.dayUv = 0;
  }
  return agg;
}

/** 对外返回结构（字段名与鹊楼 lib/site-stats.mjs 的 normalizeSite 对齐）。 */
export function publicShape(agg) {
  return {
    pv: agg.pv,
    uv: agg.uv,
    todayPv: agg.dayPv,
    todayUv: agg.dayUv,
    day: agg.day,
    updatedAt: agg.updatedAt,
  };
}

/** IP + 盐 → 16 位十六进制访客哈希；拿不到 IP 时返回 null（退化为按 PV 计 UV）。 */
export async function visitorHash(ip, salt = "") {
  const raw = String(ip || "").trim();
  if (!raw) return null;
  const bytes = new TextEncoder().encode(`${salt}|${raw}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest).slice(0, 8))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function allowedOrigins(env) {
  const extra = typeof env?.ALLOWED_ORIGINS === "string" ? env.ALLOWED_ORIGINS.split(",") : [];
  const list = [...DEFAULT_ORIGINS, ...extra]
    .map((s) => String(s).trim().replace(/\/+$/, ""))
    .filter(Boolean);
  return [...new Set(list)];
}

function isAllowedOrigin(origin, env) {
  if (!origin) return null; // 无 Origin（curl / 服务端读取）不拦，读接口本身是公开数据
  const bare = origin.replace(/\/+$/, "");
  if (allowedOrigins(env).includes(bare)) return bare;
  // 本地开发预览放行，端口不限
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(bare)) return bare;
  return null;
}

function corsHeaders(origin) {
  if (!origin) return { Vary: "Origin" };
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

function json(body, status, origin) {
  return new Response(JSON.stringify(body), { status, headers: { ...JSON_HEADERS, ...corsHeaders(origin) } });
}

/**
 * 记录一次访问：读聚合 → 改计数 → 写回。
 * 写上控制在 1~2 次（聚合必写；访客标记仅在当天首次出现时写），尽量贴住 KV 免费额度。
 */
async function recordHit(env, request, now) {
  const kv = env?.SITE_STATS;
  if (!kv) throw new Error("缺少 KV 绑定 SITE_STATS（见 workers/site-stats/README.md）");

  const day = isoDay(now);
  const ip = request.headers.get("CF-Connecting-IP");
  const hash = await visitorHash(ip, env?.UV_SALT ?? "");
  const markerKey = hash ? `${VISITOR_PREFIX}${hash}` : null;

  const [rawAgg, lastSeen] = await Promise.all([kv.get(STATS_KEY), markerKey ? kv.get(markerKey) : Promise.resolve(null)]);

  const agg = normalizeAgg(rawAgg, day);
  agg.pv += 1;
  agg.dayPv += 1;

  let newUv = false;
  let newTodayUv = false;
  if (!markerKey) {
    // 拿不到 IP（本地预览 / 未经过 Cloudflare 代理）：按次计，宁可高估也不留空
    agg.dayUv += 1;
    newTodayUv = true;
  } else if (lastSeen == null) {
    agg.uv += 1;
    agg.dayUv += 1;
    newUv = true;
    newTodayUv = true;
  } else if (lastSeen !== day) {
    agg.dayUv += 1;
    newTodayUv = true;
  }

  agg.updatedAt = new Date(now).toISOString();

  await kv.put(STATS_KEY, JSON.stringify(agg));
  if (markerKey && newTodayUv) await kv.put(markerKey, day);

  return { agg, counted: { pv: true, uv: newUv, todayUv: newTodayUv } };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = isAllowedOrigin(request.headers.get("Origin"), env);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(origin ?? "") });
    }

    // 来源不明且带了 Origin：明确拒绝，避免被别的站点当免费计数器
    if (request.headers.get("Origin") && !origin) {
      return json({ ok: false, error: "origin not allowed" }, 403, null);
    }

    try {
      if (url.pathname === "/hit") {
        if (request.method !== "POST") {
          return json({ ok: false, error: "use POST" }, 405, origin);
        }
        const { agg, counted } = await recordHit(env, request, Date.now());
        return json({ ok: true, ...publicShape(agg), counted }, 200, origin);
      }

      if (url.pathname === "/" || url.pathname === "/api/stats") {
        if (request.method !== "GET") {
          return json({ ok: false, error: "use GET" }, 405, origin);
        }
        const kv = env?.SITE_STATS;
        if (!kv) throw new Error("缺少 KV 绑定 SITE_STATS");
        const agg = normalizeAgg(await kv.get(STATS_KEY), isoDay(Date.now()));
        return json({ ok: true, ...publicShape(agg) }, 200, origin);
      }

      if (url.pathname === "/health") {
        return json({ ok: true, kv: Boolean(env?.SITE_STATS), at: new Date().toISOString() }, 200, origin);
      }

      return json({ ok: false, error: "not found" }, 404, origin);
    } catch (err) {
      return json({ ok: false, error: String(err?.message ?? err) }, 500, origin);
    }
  },
};
