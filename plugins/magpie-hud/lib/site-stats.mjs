// 站点数据聚合（零依赖）：把「官网访问统计 + 仓库热度」收成一份快照给鹊楼总览面板用。
//   v2.16 起双计数源分工（两套都保留）：
//   1. Vercount 公开计数 API —— PV / UV（官网挂 events.vercount.one/js 产生真实计数，
//      HUD 只读 GET https://events.vercount.one/api/v2/log?url=<主站 URL> 的 site_pv / site_uv）；
//   2. 自建多站点共享计数 Worker（Cloudflare Worker + KV，独立部署）——
//      GET /api/stats?site=magpie-plugin-pack 只读，提供在线人数与「今日」独立访客（todayUv）；
//   3. GitHub 公开 REST API —— stars / forks / watchers / open issues。
//   v2.15 起不再展示 npm 周下载等第三方下载数：npm 包名 / 统计口径易失真且容易误导，
//   仓库热度统一只认 GitHub 公开 API，避免出现不准确的数字。
//
// 设计红线：
//   - 只读不写：HUD 服务端永远只发 GET 读快照，绝不给自己刷访问量；
//   - Worker 必须校验 r.ok、j.ok === true、j.site === TELEMETRY_SITE，不符按失败显示 —；
//   - Vercount 必须校验 status === "success" 且 site_pv / site_uv 为有限非负数，不符按失败显示 —；
//   - 任何一路失败都不抛异常，只标记 degraded，其余数据照常显示；
//   - 访问统计 60s TTL（在线人数按分钟缓存，与 Worker 对齐），Vercount / 仓库 10 分钟 TTL，
//     单飞合并并发读；超时 12s；
//   - 复用 MAGPIE_HUD_OFFLINE=1 全局离线开关，离线时 0 请求。

export const GITHUB_REPO = "hongmaple0820/magpie-plugin-pack";
/** 自建多站点共享计数 Worker 的站点 id（必须在 Worker 的 SITES 白名单里）。 */
export const TELEMETRY_SITE = "magpie-plugin-pack";
/** 计数服务默认地址；可用 MAGPIE_SITE_STATS_ENDPOINT 覆盖（自测 / 本地服务）。 */
export const DEFAULT_STATS_ENDPOINT = "https://stats.hongmaple.top";
/** Vercount 公开计数读取端点（v2）；可用 MAGPIE_VERCOUNT_ENDPOINT 覆盖。 */
export const DEFAULT_VERCOUNT_ENDPOINT = "https://events.vercount.one/api/v2/log";
/** Vercount 统计的站点 URL（与官网主站一致）；可用 MAGPIE_VERCOUNT_URL 覆盖。 */
export const DEFAULT_VERCOUNT_URL = "https://magpie-plugin-pack.hongmaple.top/";
/** Vercount / 仓库数据缓存 TTL。 */
export const SITE_STATS_TTL_MS = 10 * 60_000;
/** 访问统计缓存 TTL：在线人数按分钟缓存，60s 足够新鲜。 */
export const TELEMETRY_TTL_MS = 60_000;
/** 单路请求超时（与前端接入规范一致：12s）。 */
export const SITE_STATS_TIMEOUT_MS = 12_000;

const REASON = {
  offline: "离线模式（MAGPIE_HUD_OFFLINE=1），已跳过请求",
  timeout: "请求超时",
  unsupported: "当前运行时没有 fetch",
};

function envString(env, key) {
  const raw = typeof env?.[key] === "string" ? env[key].trim() : "";
  return raw;
}

export function statsEndpoint(env = process.env) {
  const base = envString(env, "MAGPIE_SITE_STATS_ENDPOINT") || DEFAULT_STATS_ENDPOINT;
  return String(base).replace(/\/+$/, "");
}

export function vercountEndpoint(env = process.env) {
  return envString(env, "MAGPIE_VERCOUNT_ENDPOINT") || DEFAULT_VERCOUNT_ENDPOINT;
}

export function vercountSiteUrl(env = process.env) {
  return envString(env, "MAGPIE_VERCOUNT_URL") || DEFAULT_VERCOUNT_URL;
}

/** GitHub 仓库对象 → 展示用字段（缺字段即视为无效）。 */
export function normalizeGithub(json) {
  if (!json || typeof json !== "object") return null;
  const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const stars = num(json.stargazers_count);
  if (stars == null) return null;
  return {
    stars,
    forks: num(json.forks_count),
    watchers: num(json.subscribers_count),
    issues: num(json.open_issues_count),
    pushedAt: typeof json.pushed_at === "string" ? json.pushed_at : null,
  };
}

/**
 * Vercount 公开计数响应 → PV / UV（供 HUD 展示）。
 * 兼容 v2 `{ status:"success", data:{ site_pv, site_uv, page_pv } }` 与 v1 直接字段；
 * status 非 success 或 site_pv / site_uv 缺失时判失败，绝不编造数字。
 */
export function normalizeVercount(json) {
  if (!json || typeof json !== "object") return null;
  if (json.status != null && json.status !== "success") return null;
  const data = json.data && typeof json.data === "object" ? json.data : json;
  const num = (v) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);
  const pv = num(data.site_pv);
  const uv = num(data.site_uv);
  if (pv == null || uv == null) return null;
  return { pv, uv, pagePv: num(data.page_pv) };
}

/**
 * 共享计数 Worker 响应 → 在线 / 今日（PV / UV 已改由 Vercount 提供）。
 * 硬性校验：ok === true、site 与 TELEMETRY_SITE 一致、pv 是数字；任一不符视为失败（展示 —）。
 */
export function normalizeSite(json) {
  if (!json || typeof json !== "object") return null;
  if (json.ok !== true) return null;
  if (json.site !== TELEMETRY_SITE) return null;
  const numOrNull = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const pv = numOrNull(json.pv);
  if (pv == null) return null;
  return {
    pv,
    uv: numOrNull(json.uv),
    todayPv: numOrNull(json.todayPv),
    todayUv: numOrNull(json.todayUv),
    online: numOrNull(json.online),
    onlineCapped: json.onlineCapped === true,
    heartbeat: numOrNull(json.heartbeat),
    day: typeof json.day === "string" ? json.day : null,
    ts: numOrNull(json.ts),
  };
}

function httpReason(status, label) {
  if (status === 400) return `${label} 被计数服务拒绝（HTTP 400，站点未登记或参数非法）`;
  if (status === 404) return label === "site" ? "计数服务未部署（HTTP 404）" : `${label} 不存在（HTTP 404）`;
  if (status === 403 || status === 429) return `${label} 触发限流（HTTP ${status}）`;
  return `${label} 返回 HTTP ${status}`;
}

/**
 * 创建一个带分级 TTL 缓存与单飞的站点数据读取器。
 * @param {{ fetchImpl?: typeof fetch, env?: NodeJS.ProcessEnv, now?: () => number, ttlMs?: number, telemetryTtlMs?: number, timeoutMs?: number }} [opts]
 */
export function createSiteStats(opts = {}) {
  const fetchImpl = opts.fetchImpl ?? globalThis.fetch;
  const env = opts.env ?? process.env;
  const now = opts.now ?? (() => Date.now());
  const ttlMs = Number.isFinite(opts.ttlMs) ? opts.ttlMs : SITE_STATS_TTL_MS;
  const telemetryTtlMs = Number.isFinite(opts.telemetryTtlMs) ? opts.telemetryTtlMs : TELEMETRY_TTL_MS;
  const timeoutMs = Number.isFinite(opts.timeoutMs) ? opts.timeoutMs : SITE_STATS_TIMEOUT_MS;

  let sitePart = null; // { data, error, at } —— Worker（在线 / 今日）
  let vercountPart = null; // { data, error, at } —— Vercount（PV / UV）
  let repoPart = null; // { github, githubError, at } —— GitHub
  let inflight = null;

  const isOffline = () => env?.MAGPIE_HUD_OFFLINE === "1";

  async function getJSON(url, label, headers) {
    const ac = typeof AbortController === "function" ? new AbortController() : null;
    const timer = ac ? setTimeout(() => ac.abort(), timeoutMs) : null;
    if (timer && typeof timer.unref === "function") timer.unref();
    try {
      const res = await fetchImpl(url, {
        headers: { Accept: "application/json", "User-Agent": "magpie-hud-site-stats", ...headers },
        signal: ac ? ac.signal : undefined,
      });
      if (!res || !res.ok) throw new Error(httpReason(res?.status ?? 0, label));
      return await res.json();
    } catch (err) {
      if (err?.name === "AbortError") throw new Error(`${label} ${REASON.timeout}`);
      throw err;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function collectSite(endpoint) {
    try {
      const url = `${endpoint}/api/stats?site=${encodeURIComponent(TELEMETRY_SITE)}`;
      const data = normalizeSite(await getJSON(url, "site"));
      if (!data) return { data: null, error: "计数服务响应缺少 pv / ok / site 校验不通过", at: now() };
      return { data, error: null, at: now() };
    } catch (err) {
      return { data: null, error: String(err?.message ?? err), at: now() };
    }
  }

  async function collectVercount() {
    try {
      const url = `${vercountEndpoint(env)}?url=${encodeURIComponent(vercountSiteUrl(env))}`;
      const data = normalizeVercount(await getJSON(url, "vercount"));
      if (!data) return { data: null, error: "Vercount 响应缺少 site_pv / site_uv 或 status 非 success", at: now() };
      return { data, error: null, at: now() };
    } catch (err) {
      return { data: null, error: String(err?.message ?? err), at: now() };
    }
  }

  async function collectRepo() {
    const githubToken = envString(env, "GITHUB_TOKEN");
    try {
      const out = normalizeGithub(
        await getJSON(
          `https://api.github.com/repos/${GITHUB_REPO}`,
          "github:repo",
          githubToken ? { Authorization: `Bearer ${githubToken}` } : {},
        ),
      );
      return out
        ? { github: out, githubError: null, at: now() }
        : { github: null, githubError: "github 响应缺少 stargazers_count", at: now() };
    } catch (err) {
      return { github: null, githubError: String(err?.message ?? err), at: now() };
    }
  }

  function build(at, cached) {
    const degraded = [];
    if (!repoPart?.github) degraded.push({ id: "github", error: repoPart?.githubError || "尚未采集" });
    if (!vercountPart?.data) degraded.push({ id: "vercount", error: vercountPart?.error || "尚未采集" });
    if (!sitePart?.data) degraded.push({ id: "site", error: sitePart?.error || "尚未采集" });
    return {
      at,
      endpoint: statsEndpoint(env),
      vercountEndpoint: vercountEndpoint(env),
      vercountUrl: vercountSiteUrl(env),
      cached,
      github: repoPart?.github ?? null,
      vercount: vercountPart?.data ?? null,
      site: sitePart?.data ?? null,
      degraded,
    };
  }

  function offlineSnapshot(reason) {
    return {
      at: now(),
      endpoint: statsEndpoint(env),
      vercountEndpoint: vercountEndpoint(env),
      vercountUrl: vercountSiteUrl(env),
      cached: false,
      github: null,
      vercount: null,
      site: null,
      degraded: [
        { id: "github", error: reason },
        { id: "vercount", error: reason },
        { id: "site", error: reason },
      ],
    };
  }

  return {
    /** 读快照：Worker 60s TTL，Vercount / 仓库 10 分钟 TTL；失败按 60s 重试；refresh=true 无条件重抓（仍受单飞保护）。 */
    async read({ refresh = false } = {}) {
      const at = now();
      if (isOffline() || typeof fetchImpl !== "function") {
        return offlineSnapshot(typeof fetchImpl !== "function" ? REASON.unsupported : REASON.offline);
      }
      const siteFresh = Boolean(sitePart && at - sitePart.at < telemetryTtlMs);
      const vercountFresh = Boolean(vercountPart && at - vercountPart.at < (vercountPart.data ? ttlMs : telemetryTtlMs));
      const repoFresh = Boolean(repoPart && at - repoPart.at < (repoPart.github ? ttlMs : telemetryTtlMs));
      if (!refresh && siteFresh && vercountFresh && repoFresh) return build(at, true);
      if (inflight) return inflight;
      inflight = (async () => {
        try {
          const needSite = refresh || !siteFresh;
          const needVercount = refresh || !vercountFresh;
          const needRepo = refresh || !repoFresh;
          const endpoint = statsEndpoint(env);
          const [nextSite, nextVercount, nextRepo] = await Promise.all([
            needSite ? collectSite(endpoint) : Promise.resolve(sitePart),
            needVercount ? collectVercount() : Promise.resolve(vercountPart),
            needRepo ? collectRepo() : Promise.resolve(repoPart),
          ]);
          if (needSite) sitePart = nextSite;
          if (needVercount) vercountPart = nextVercount;
          if (needRepo) repoPart = nextRepo;
          return build(now(), false);
        } finally {
          inflight = null;
        }
      })();
      return inflight;
    },
    /** 测试与手动清理用。 */
    reset() {
      sitePart = null;
      vercountPart = null;
      repoPart = null;
      inflight = null;
    },
    get cached() {
      if (!sitePart && !vercountPart && !repoPart) return null;
      return build(now(), true);
    },
  };
}
