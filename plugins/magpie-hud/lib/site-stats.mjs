// 站点数据聚合（零依赖）：把「官网访问统计 + 仓库热度」收成一份快照给鹊楼总览面板用。
//   1. 自建多站点共享计数 Worker（Cloudflare Worker + KV，独立部署）——
//      GET /api/stats?site=magpie-plugin-pack 纯读，返回 PV / UV / 今日 / 在线人数；
//   2. GitHub 公开 REST API —— stars / forks / watchers / open issues；
//   3. npm 公开下载量 API —— 双插件（magpie-hud + magpie-nest）周下载数汇总与分项
//      （两处 publishable 包才是真实 npm 包，根包 magpie-plugin-pack 是 private:true）。
//
// 设计红线：
//   - 只读不写：HUD 服务端永远只发 GET 读快照，绝不给自己刷访问量；
//   - 必须校验 r.ok、j.ok === true、j.site === TELEMETRY_SITE，不符按失败显示 —；
//   - 任何一路失败都不抛异常，只标记 degraded，其余数据照常显示；
//   - 访问统计 60s TTL（在线人数按分钟缓存，与 Worker 对齐），仓库 / npm 10 分钟 TTL，
//     单飞合并并发读；超时 12s；
//   - 复用 MAGPIE_HUD_OFFLINE=1 全局离线开关，离线时 0 请求。

export const GITHUB_REPO = "hongmaple0820/magpie-plugin-pack";
/** 本仓库有两个 publishable 插件包；根包 magpie-plugin-pack 是 private:true，不在 npm 上。 */
export const NPM_PACKAGES = Object.freeze(["magpie-hud", "magpie-nest"]);
/** 自建多站点共享计数 Worker 的站点 id（必须在 Worker 的 SITES 白名单里）。 */
export const TELEMETRY_SITE = "magpie-plugin-pack";
/** 计数服务默认地址；可用 MAGPIE_SITE_STATS_ENDPOINT 覆盖（自测 / 本地服务）。 */
export const DEFAULT_STATS_ENDPOINT = "https://stats.hongmaple.top";
/** 仓库 / npm 数据缓存 TTL。 */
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

/** 单个 npm 包的周下载响应 → 归一化条目（package 以请求的包名为准）。 */
export function normalizeNpm(json, pkg = "") {
  if (!json || typeof json !== "object") return null;
  const weekly = typeof json.downloads === "number" && Number.isFinite(json.downloads) ? json.downloads : null;
  if (weekly == null) return null;
  const name = typeof pkg === "string" && pkg ? pkg : typeof json.package === "string" ? json.package : "";
  if (!name) return null;
  return {
    weekly,
    package: name,
    range: typeof json.start === "string" && typeof json.end === "string" ? `${json.start} → ${json.end}` : null,
  };
}

/** 把两个插件的周下载条目汇总为「总周下载 + 分项明细」，用于卡片总数与悬停拆分。 */
export function summarizeNpm(entries) {
  const list = (Array.isArray(entries) ? entries : []).filter(Boolean);
  if (!list.length) return null;
  return {
    weekly: list.reduce((sum, item) => sum + item.weekly, 0),
    packages: list.map((item) => ({ package: item.package, weekly: item.weekly })),
    range: list.find((item) => item.range)?.range ?? null,
  };
}

/**
 * 共享计数 Worker 响应 → PV / UV / 今日 / 在线。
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

  let sitePart = null; // { data, error, at }
  let repoPart = null; // { github, npm, githubError, npmError, at }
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

  async function collectRepo() {
    const githubToken = typeof env?.GITHUB_TOKEN === "string" ? env.GITHUB_TOKEN.trim() : "";
    const [github, npm] = await Promise.all([
      (async () => {
        try {
          const out = normalizeGithub(
            await getJSON(
              `https://api.github.com/repos/${GITHUB_REPO}`,
              "github:repo",
              githubToken ? { Authorization: `Bearer ${githubToken}` } : {},
            ),
          );
          return out ? { data: out, error: null } : { data: null, error: "github 响应缺少 stargazers_count" };
        } catch (err) {
          return { data: null, error: String(err?.message ?? err) };
        }
      })(),
      (async () => {
        try {
          // 双插件各自取 last-week，全部成功才汇总；任一失败按整路失败降级，绝不拿半份总数冒充总量
          const results = await Promise.all(
            NPM_PACKAGES.map(async (pkg) => {
              try {
                const out = normalizeNpm(
                  await getJSON(`https://api.npmjs.org/downloads/point/last-week/${pkg}`, `npm:${pkg}`),
                  pkg,
                );
                return out ? { data: out, error: null } : { data: null, error: `npm 响应缺少 downloads（${pkg}）` };
              } catch (err) {
                return { data: null, error: String(err?.message ?? err) };
              }
            }),
          );
          const failed = results.find((r) => !r.data);
          if (failed) return { data: null, error: failed.error || "npm 响应缺少 downloads" };
          return { data: summarizeNpm(results.map((r) => r.data)), error: null };
        } catch (err) {
          return { data: null, error: String(err?.message ?? err) };
        }
      })(),
    ]);
    return { github: github.data, npm: npm.data, githubError: github.error, npmError: npm.error, at: now() };
  }

  function build(at, cached) {
    const degraded = [];
    if (!repoPart?.github) degraded.push({ id: "github", error: repoPart?.githubError || "尚未采集" });
    if (!repoPart?.npm) degraded.push({ id: "npm", error: repoPart?.npmError || "尚未采集" });
    if (!sitePart?.data) degraded.push({ id: "site", error: sitePart?.error || "尚未采集" });
    return {
      at,
      endpoint: statsEndpoint(env),
      cached,
      github: repoPart?.github ?? null,
      npm: repoPart?.npm ?? null,
      site: sitePart?.data ?? null,
      degraded,
    };
  }

  function offlineSnapshot(reason) {
    return {
      at: now(),
      endpoint: statsEndpoint(env),
      cached: false,
      github: null,
      npm: null,
      site: null,
      degraded: [
        { id: "github", error: reason },
        { id: "npm", error: reason },
        { id: "site", error: reason },
      ],
    };
  }

  return {
    /** 读快照：访问统计 60s TTL，仓库 / npm 10 分钟 TTL；refresh=true 无条件重抓（仍受单飞保护）。 */
    async read({ refresh = false } = {}) {
      const at = now();
      if (isOffline() || typeof fetchImpl !== "function") {
        return offlineSnapshot(typeof fetchImpl !== "function" ? REASON.unsupported : REASON.offline);
      }
      const siteFresh = Boolean(sitePart && at - sitePart.at < telemetryTtlMs);
      // 仓库 / npm 任一路失败时不锁 10 分钟：降级成 60s 后重试，避免一次瞬时限流把 Stars 钉成 — 十分钟
      const repoAllOk = Boolean(repoPart?.github && repoPart?.npm);
      const repoFresh = Boolean(repoPart && at - repoPart.at < (repoAllOk ? ttlMs : telemetryTtlMs));
      if (!refresh && siteFresh && repoFresh) return build(at, true);
      if (inflight) return inflight;
      inflight = (async () => {
        try {
          const needSite = refresh || !siteFresh;
          const needRepo = refresh || !repoFresh;
          const endpoint = statsEndpoint(env);
          const [nextSite, nextRepo] = await Promise.all([
            needSite ? collectSite(endpoint) : Promise.resolve(sitePart),
            needRepo ? collectRepo() : Promise.resolve(repoPart),
          ]);
          if (needSite) sitePart = nextSite;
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
      repoPart = null;
      inflight = null;
    },
    get cached() {
      if (!sitePart && !repoPart) return null;
      return build(now(), true);
    },
  };
}
