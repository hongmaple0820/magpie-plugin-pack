// 站点数据聚合（零依赖）：把「官网访问量 + 仓库热度」收成一份快照给鹊楼总览面板用。
//   1. GitHub 公开 REST API —— stars / forks / watchers / open issues；
//   2. npm 公开下载量 API —— 周下载数（能反映真实装机量，不只是点星星）；
//   3. 自建计数端点（Cloudflare Worker + KV）—— PV / UV / 今日访问。
//
// 设计红线：
//   - 任何一路失败都不抛异常，只标记 degraded，其余数据照常显示；
//   - 10 分钟 TTL + 单飞，HUD 每秒轮询总览也不会把公开 API 打到限流；
//   - 端点未部署（404/NXDOMAIN）时明确说「未部署」，绝不用假数字或不相关数字顶替；
//   - 复用 MAGPIE_HUD_OFFLINE=1 全局离线开关，离线时 0 请求。

export const GITHUB_REPO = "hongmaple0820/magpie-plugin-pack";
export const NPM_PACKAGE = "magpie-plugin-pack";
/** 计数端点默认地址；可用 MAGPIE_SITE_STATS_ENDPOINT 覆盖（自建/自测时指向本地服务）。 */
export const DEFAULT_STATS_ENDPOINT = "https://magpie-stats.hongmaple.top";
export const SITE_STATS_TTL_MS = 10 * 60_000;
export const SITE_STATS_TIMEOUT_MS = 4_000;

const REASON = {
  offline: "离线模式（MAGPIE_HUD_OFFLINE=1），已跳过请求",
  timeout: "请求超时",
  unsupported: "当前运行时没有 fetch",
};

export function statsEndpoint(env = process.env) {
  const raw = typeof env?.MAGPIE_SITE_STATS_ENDPOINT === "string" ? env.MAGPIE_SITE_STATS_ENDPOINT.trim() : "";
  const base = raw || DEFAULT_STATS_ENDPOINT;
  return String(base).replace(/\/+$/, "");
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

/** npm 下载量对象 → 周下载数。 */
export function normalizeNpm(json) {
  if (!json || typeof json !== "object") return null;
  const weekly = typeof json.downloads === "number" && Number.isFinite(json.downloads) ? json.downloads : null;
  if (weekly == null) return null;
  return {
    weekly,
    package: typeof json.package === "string" ? json.package : NPM_PACKAGE,
    range: typeof json.start === "string" && typeof json.end === "string" ? `${json.start} → ${json.end}` : null,
  };
}

/** 计数端点响应 → PV / UV。pv 必须是数字，否则视为未部署 / 无效。 */
export function normalizeSite(json) {
  if (!json || typeof json !== "object") return null;
  const pv = typeof json.pv === "number" && Number.isFinite(json.pv) ? json.pv : null;
  if (pv == null) return null;
  const numOrNull = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  return {
    pv,
    uv: numOrNull(json.uv),
    todayPv: numOrNull(json.todayPv),
    todayUv: numOrNull(json.todayUv),
    updatedAt: typeof json.updatedAt === "string" ? json.updatedAt : null,
  };
}

/** 把一次抓取结果折成 { data, ok, error }，不抛。 */
async function attempt(id, run, fail) {
  try {
    const out = await run();
    if (out != null) return { id, ok: true, data: out, error: null };
    return { id, ok: false, data: null, error: fail || "响应格式不符合预期" };
  } catch (err) {
    return { id, ok: false, data: null, error: String(err?.message ?? err) };
  }
}

function httpReason(status, label) {
  if (status === 404) return label === "site" ? "计数端点未部署（HTTP 404）" : `${label} 不存在（HTTP 404）`;
  if (status === 403 || status === 429) return `${label} 触发限流（HTTP ${status}）`;
  return `${label} 返回 HTTP ${status}`;
}

/**
 * 创建一个带 TTL 缓存与单飞的站点数据读取器。
 * @param {{ fetchImpl?: typeof fetch, env?: NodeJS.ProcessEnv, now?: () => number, ttlMs?: number, timeoutMs?: number }} [opts]
 */
export function createSiteStats(opts = {}) {
  const fetchImpl = opts.fetchImpl ?? globalThis.fetch;
  const env = opts.env ?? process.env;
  const now = opts.now ?? (() => Date.now());
  const ttlMs = Number.isFinite(opts.ttlMs) ? opts.ttlMs : SITE_STATS_TTL_MS;
  const timeoutMs = Number.isFinite(opts.timeoutMs) ? opts.timeoutMs : SITE_STATS_TIMEOUT_MS;

  let cache = null;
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

  async function collect() {
    const endpoint = statsEndpoint(env);
    const at = now();

    if (isOffline() || typeof fetchImpl !== "function") {
      const why = typeof fetchImpl !== "function" ? REASON.unsupported : REASON.offline;
      return {
        at,
        endpoint,
        cached: false,
        github: null,
        npm: null,
        site: null,
        degraded: [
          { id: "github", error: why },
          { id: "npm", error: why },
          { id: "site", error: why },
        ],
      };
    }

    const githubToken = typeof env?.GITHUB_TOKEN === "string" ? env.GITHUB_TOKEN.trim() : "";
    const [github, npm, site] = await Promise.all([
      attempt(
        "github",
        async () => normalizeGithub(await getJSON(`https://api.github.com/repos/${GITHUB_REPO}`, "github:repo", githubToken ? { Authorization: `Bearer ${githubToken}` } : {})),
        "github 响应缺少 stargazers_count",
      ),
      attempt("npm", async () => normalizeNpm(await getJSON(`https://api.npmjs.org/downloads/point/last-week/${NPM_PACKAGE}`, "npm:downloads")), "npm 响应缺少 downloads"),
      attempt("site", async () => normalizeSite(await getJSON(`${endpoint}/`, "site")), "计数端点响应缺少 pv"),
    ]);

    const degraded = [github, npm, site].filter((r) => !r.ok).map((r) => ({ id: r.id, error: r.error }));
    return {
      at,
      endpoint,
      cached: false,
      github: github.data,
      npm: npm.data,
      site: site.data,
      degraded,
    };
  }

  return {
    /** 读快照：默认走 10 分钟缓存，refresh=true 强制重新抓取（仍受单飞保护）。 */
    async read({ refresh = false } = {}) {
      const at = now();
      if (!refresh && cache && at - cache.at < ttlMs) return { ...cache, cached: true };
      if (inflight) return inflight;
      inflight = (async () => {
        try {
          const snap = await collect();
          cache = snap;
          return snap;
        } finally {
          inflight = null;
        }
      })();
      return inflight;
    },
    /** 测试与手动清理用。 */
    reset() {
      cache = null;
      inflight = null;
    },
    get cached() {
      return cache;
    },
  };
}
