// 站点数据聚合（lib/site-stats.mjs）：Vercount（PV/UV）+ 自建 Worker（在线/今日）+ GitHub（仓库热度）。
// 口径归一、site/status 校验、分级 TTL、单飞、超时、逐路降级、离线零请求。
// 全部用注入的假 fetch，不打真实网络，保证 CI 稳定。
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DEFAULT_STATS_ENDPOINT,
  DEFAULT_VERCOUNT_ENDPOINT,
  DEFAULT_VERCOUNT_URL,
  TELEMETRY_SITE,
  TELEMETRY_TTL_MS,
  createSiteStats,
  normalizeGithub,
  normalizeSite,
  normalizeVercount,
  statsEndpoint,
  vercountEndpoint,
  vercountSiteUrl,
} from "../lib/site-stats.mjs";

const GITHUB_OK = {
  stargazers_count: 10,
  forks_count: 2,
  subscribers_count: 3,
  open_issues_count: 1,
  pushed_at: "2026-12-20T10:00:00Z",
};
const VERCOUNT_OK = {
  status: "success",
  message: "Data retrieved successfully",
  data: { site_pv: 1680, site_uv: 420, page_pv: 910 },
};
const SITE_OK = {
  ok: true,
  site: "magpie-plugin-pack",
  pv: 120,
  uv: 30,
  todayPv: 8,
  todayUv: 5,
  online: 3,
  onlineCapped: false,
  heartbeat: 60,
  day: "2026-12-24",
  ts: 1_797_999_999_000,
};

function jsonResponse(body, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

/** 按 URL 路由的假 fetch，并记录调用次数与请求参数。 */
function makeFetch(routes) {
  const calls = [];
  const requests = [];
  const fetchImpl = async (url, opts) => {
    calls.push(String(url));
    requests.push({ url: String(url), opts: opts || {} });
    const key = Object.keys(routes).find((k) => String(url).includes(k));
    if (!key) throw new Error(`unexpected url ${url}`);
    const handler = routes[key];
    return typeof handler === "function" ? handler(url, opts) : handler;
  };
  return { fetchImpl, calls, requests };
}

function healthyRoutes() {
  return {
    "api.github.com": jsonResponse(GITHUB_OK),
    "events.vercount.one": jsonResponse(VERCOUNT_OK),
    [DEFAULT_STATS_ENDPOINT]: jsonResponse(SITE_OK),
  };
}

test("normalizeGithub / normalizeVercount / normalizeSite 只接受结构合法的响应", () => {
  assert.deepEqual(normalizeGithub(GITHUB_OK), {
    stars: 10,
    forks: 2,
    watchers: 3,
    issues: 1,
    pushedAt: "2026-12-20T10:00:00Z",
  });
  assert.equal(normalizeGithub(null), null);
  assert.equal(normalizeGithub({ message: "Not Found" }), null, "缺 stargazers_count 应视为无效");

  assert.deepEqual(normalizeVercount(VERCOUNT_OK), { pv: 1680, uv: 420, pagePv: 910 });
  assert.deepEqual(normalizeVercount({ site_pv: 10, site_uv: 3, page_pv: 2 }), { pv: 10, uv: 3, pagePv: 2 }, "兼容 v1 直接字段");
  assert.deepEqual(normalizeVercount({ status: "success", data: { site_pv: 0, site_uv: 0 } }), { pv: 0, uv: 0, pagePv: null }, "真实为 0 的计数必须保留");
  assert.equal(normalizeVercount({ status: "error", message: "Rate limit exceeded" }), null, "status 非 success 判失败");
  assert.equal(normalizeVercount({ status: "success", data: { site_pv: "10", site_uv: 3 } }), null, "字符串计数不算有效数字");
  assert.equal(normalizeVercount({ status: "success", data: { site_pv: 10 } }), null, "缺 site_uv 判失败，绝不编造");
  assert.equal(normalizeVercount({ status: "success", data: { site_pv: -1, site_uv: 3 } }), null, "负数判失败");

  assert.deepEqual(normalizeSite(SITE_OK), {
    pv: 120,
    uv: 30,
    todayPv: 8,
    todayUv: 5,
    online: 3,
    onlineCapped: false,
    heartbeat: 60,
    day: "2026-12-24",
    ts: 1_797_999_999_000,
  });
  assert.equal(normalizeSite({ ...SITE_OK, site: "aigv" }), null, "site 不匹配必须判失败，绝不把别人的数字画到自己页面");
  assert.equal(normalizeSite({ ...SITE_OK, ok: false }), null, "ok !== true 判失败");
  assert.equal(normalizeSite({ ok: true, site: "magpie-plugin-pack", message: "hello" }), null, "缺 pv 视为无效，绝不编造 0");
  assert.equal(normalizeSite({ ...SITE_OK, pv: "3" }), null, "字符串 pv 同样拒绝，避免把文案当数字算");
  assert.equal(normalizeSite({ ...SITE_OK, pv: 0 }).pv, 0, "真实为 0 的 pv 必须保留（新站点第一天就是 0）");
  assert.equal(normalizeSite({ ...SITE_OK, onlineCapped: true }).onlineCapped, true, "封顶标记必须保留给前端显示 1000+");
});

test("三路全通：PV/UV 来自 Vercount，在线/今日来自 Worker，仓库热度来自 GitHub，无 degraded", async () => {
  const { fetchImpl, calls, requests } = makeFetch(healthyRoutes());
  const stats = createSiteStats({ fetchImpl, env: {}, now: () => 1_000 });

  const snap = await stats.read();
  assert.equal(snap.cached, false);
  assert.equal(snap.at, 1_000);
  assert.deepEqual(snap.vercount, { pv: 1680, uv: 420, pagePv: 910 }, "PV / UV 取 Vercount");
  assert.equal(snap.site.online, 3, "在线取自建 Worker");
  assert.equal(snap.site.todayUv, 5, "今日取自建 Worker");
  assert.equal(snap.github.stars, 10, "仓库热度取 GitHub");
  assert.deepEqual(snap.degraded, []);
  assert.equal(calls.length, 3, "Vercount 1 + Worker 1 + GitHub 1，三路并行各打一次");
  const vcCall = requests.find((r) => r.url.includes("/api/v2/log"));
  assert.ok(vcCall, "Vercount 走 api/v2/log 只读端点");
  assert.equal(vcCall.url, `${DEFAULT_VERCOUNT_ENDPOINT}?url=${encodeURIComponent(DEFAULT_VERCOUNT_URL)}`, "Vercount 按主站 URL 读取且只读");
  assert.equal(vcCall.opts.method, undefined, "Vercount 只读，绝不 POST 刷量");
  const siteCall = requests.find((r) => r.url.includes("/api/stats"));
  assert.ok(siteCall, "访问统计请求打到 /api/stats");
  assert.equal(siteCall.url, `${DEFAULT_STATS_ENDPOINT}/api/stats?site=${TELEMETRY_SITE}`, "必须带上本站 site id");
  assert.equal(siteCall.opts.method, undefined, "HUD 服务端只能纯读，绝不发 POST /api/hit 给自己刷 PV");
  assert.ok(!calls.some((u) => u.includes("/api/hit")), "不允许任何 /api/hit 调用");
  assert.ok(!calls.some((u) => u.includes("api.npmjs.org")), "不再请求 npm 下载量 API");
});

test("分级 TTL：Worker 60s 刷新，Vercount / GitHub 10 分钟内复用缓存，refresh 强制重抓", async () => {
  let clock = 5_000;
  const { fetchImpl, calls } = makeFetch(healthyRoutes());
  const stats = createSiteStats({ fetchImpl, env: {}, now: () => clock, ttlMs: 10 * 60_000 });

  await stats.read();
  assert.equal(calls.length, 3);

  clock += 30_000;
  const second = await stats.read();
  assert.equal(second.cached, true, "60s 内三路都在 TTL 内，必须命中缓存");
  assert.equal(calls.length, 3, "命中缓存不该再发请求");

  clock += TELEMETRY_TTL_MS;
  const third = await stats.read();
  assert.equal(third.cached, false, "超过 60s 访问统计必须重新抓取");
  assert.equal(calls.length, 4, "只重抓 Worker 这一路，Vercount / GitHub 仍走 10 分钟缓存");
  assert.ok(calls.at(-1).includes("/api/stats?site="), "重抓的是 Worker 访问统计端点");

  clock += 20 * 60_000;
  const fourth = await stats.read();
  assert.equal(fourth.cached, false, "超过 10 分钟三路全部重抓");
  assert.equal(calls.length, 7);

  await stats.read({ refresh: true });
  assert.equal(calls.length, 10, "refresh=1 无条件重抓三路");
});

test("并发读只触发一次采集（单飞）", async () => {
  const { fetchImpl, calls } = makeFetch(healthyRoutes());
  const stats = createSiteStats({ fetchImpl, env: {}, now: () => 1_000 });

  const [a, b, c] = await Promise.all([stats.read(), stats.read({ refresh: true }), stats.read()]);
  assert.equal(calls.length, 3, "三次并发读应合并成一轮采集");
  assert.equal(a.vercount.pv, b.vercount.pv);
  assert.equal(b.site.online, c.site.online);
});

test("Vercount 失败时只降级 PV/UV 两格，在线/今日与 GitHub 照常显示", async () => {
  const routes = healthyRoutes();
  routes["events.vercount.one"] = jsonResponse({ status: "error", message: "Rate limit exceeded" }, 429);
  const { fetchImpl } = makeFetch(routes);
  const stats = createSiteStats({ fetchImpl, env: {}, now: () => 1_000 });

  const snap = await stats.read();
  assert.equal(snap.vercount, null, "Vercount 失败不能编造 PV / UV，前端显示 —");
  assert.equal(snap.site.online, 3, "在线不受影响");
  assert.equal(snap.site.todayUv, 5, "今日不受影响");
  assert.equal(snap.github.stars, 10, "GitHub 不受影响");
  assert.equal(snap.degraded.length, 1);
  assert.equal(snap.degraded[0].id, "vercount");
  assert.match(snap.degraded[0].error, /限流/);
  assert.match(snap.degraded[0].error, /HTTP 429/);
});

test("Worker 404 时只降级在线/今日两格，Vercount 与 GitHub 照常显示", async () => {
  const routes = healthyRoutes();
  routes[DEFAULT_STATS_ENDPOINT] = jsonResponse({ ok: false, error: "not found" }, 404);
  const { fetchImpl } = makeFetch(routes);
  const stats = createSiteStats({ fetchImpl, env: {}, now: () => 1_000 });

  const snap = await stats.read();
  assert.equal(snap.site, null, "端点不可达不能编造数字，前端显示 —");
  assert.equal(snap.vercount.pv, 1680, "Vercount PV 不受影响");
  assert.equal(snap.github.stars, 10, "GitHub 数据不受影响");
  assert.deepEqual(snap.degraded, [{ id: "site", error: "计数服务未部署（HTTP 404）" }]);
});

test("GitHub 被限流时只降级 github 路，其余数据照常返回", async () => {
  const routes = healthyRoutes();
  routes["api.github.com"] = jsonResponse({ message: "API rate limit exceeded" }, 403);
  const { fetchImpl } = makeFetch(routes);
  const stats = createSiteStats({ fetchImpl, env: {}, now: () => 1_000 });

  const snap = await stats.read();
  assert.equal(snap.github, null, "GitHub 失败时不能编造 Stars");
  assert.equal(snap.vercount.uv, 420, "Vercount UV 不受影响");
  assert.equal(snap.site.online, 3, "在线不受影响");
  assert.equal(snap.degraded.length, 1);
  assert.equal(snap.degraded[0].id, "github");
  assert.match(snap.degraded[0].error, /限流/);
  assert.match(snap.degraded[0].error, /HTTP 403/);
});

test("Worker 回包 site 不匹配（白名单配错）按失败处理，显示 —", async () => {
  const routes = healthyRoutes();
  routes[DEFAULT_STATS_ENDPOINT] = jsonResponse({ ...SITE_OK, site: "aigv" });
  const { fetchImpl } = makeFetch(routes);
  const stats = createSiteStats({ fetchImpl, env: {}, now: () => 1_000 });

  const snap = await stats.read();
  assert.equal(snap.site, null);
  assert.equal(snap.degraded.length, 1);
  assert.equal(snap.degraded[0].id, "site");
});

test("单路抛异常不影响其它路，异常信息进 degraded", async () => {
  const routes = healthyRoutes();
  routes["events.vercount.one"] = () => {
    throw new Error("ECONNRESET");
  };
  const { fetchImpl } = makeFetch(routes);
  const stats = createSiteStats({ fetchImpl, env: {}, now: () => 1_000 });

  const snap = await stats.read();
  assert.equal(snap.vercount, null);
  assert.equal(snap.site.online, 3);
  assert.equal(snap.github.stars, 10);
  assert.equal(snap.degraded.length, 1);
  assert.equal(snap.degraded[0].id, "vercount");
  assert.match(snap.degraded[0].error, /ECONNRESET/);
});

test("请求超时会中止并落为 degraded，而不是挂住 HUD", async () => {
  // 聚合模块会把超时定时器 unref（守护进程里不该被它拖住退出），
  // 测试里必须自己持一个活动句柄，否则事件循环提前收尾、abort 永远不触发。
  const keepAlive = setInterval(() => {}, 5);
  const hanging = (_url, opts) =>
    new Promise((_resolve, reject) => {
      const signal = opts?.signal;
      if (!signal) return;
      signal.addEventListener("abort", () => {
        const err = new Error("The operation was aborted");
        err.name = "AbortError";
        reject(err);
      });
    });
  const { fetchImpl } = makeFetch({
    "api.github.com": hanging,
    "events.vercount.one": hanging,
    [DEFAULT_STATS_ENDPOINT]: hanging,
  });
  const stats = createSiteStats({ fetchImpl, env: {}, now: () => 1_000, timeoutMs: 30 });

  try {
    const snap = await stats.read();
    assert.equal(snap.github, null);
    assert.equal(snap.vercount, null);
    assert.equal(snap.site, null);
    assert.equal(snap.degraded.length, 3);
    for (const item of snap.degraded) assert.match(item.error, /超时/);
  } finally {
    clearInterval(keepAlive);
  }
});

test("MAGPIE_HUD_OFFLINE=1 时零请求，三路全部标离线", async () => {
  const { fetchImpl, calls } = makeFetch(healthyRoutes());
  const stats = createSiteStats({ fetchImpl, env: { MAGPIE_HUD_OFFLINE: "1" }, now: () => 1_000 });

  const snap = await stats.read();
  assert.equal(calls.length, 0, "离线模式必须一个请求都不发");
  assert.equal(snap.github, null);
  assert.equal(snap.vercount, null);
  assert.deepEqual(
    snap.degraded.map((d) => d.id),
    ["github", "vercount", "site"],
  );
  for (const item of snap.degraded) assert.match(item.error, /离线模式/);
});

test("运行时没有 fetch 时降级说明「没有 fetch」而不是报错", async () => {
  // createSiteStats 用 `opts.fetchImpl ?? globalThis.fetch`，传 undefined 会回落到全局 fetch，
  // 所以要真的模拟「老运行时没有 fetch」，只能临时把全局的摘掉。
  const original = globalThis.fetch;
  delete globalThis.fetch;
  try {
    const stats = createSiteStats({ env: {}, now: () => 1_000 });
    const snap = await stats.read();
    assert.equal(snap.degraded.length, 3);
    for (const item of snap.degraded) assert.match(item.error, /fetch/);
  } finally {
    globalThis.fetch = original;
  }
});

test("statsEndpoint / vercountEndpoint / vercountSiteUrl 支持环境变量覆盖并去掉尾部斜杠", () => {
  assert.equal(statsEndpoint({}), DEFAULT_STATS_ENDPOINT);
  assert.equal(statsEndpoint({ MAGPIE_SITE_STATS_ENDPOINT: "  " }), DEFAULT_STATS_ENDPOINT);
  assert.equal(statsEndpoint({ MAGPIE_SITE_STATS_ENDPOINT: "https://stats.example.com/" }), "https://stats.example.com");
  assert.equal(vercountEndpoint({}), DEFAULT_VERCOUNT_ENDPOINT);
  assert.equal(vercountEndpoint({ MAGPIE_VERCOUNT_ENDPOINT: "https://vc.example.com/api/v2/log" }), "https://vc.example.com/api/v2/log");
  assert.equal(vercountSiteUrl({}), DEFAULT_VERCOUNT_URL);
  assert.equal(vercountSiteUrl({ MAGPIE_VERCOUNT_URL: "https://mirror.example.com/" }), "https://mirror.example.com/");
});

test("覆盖端点后请求打到新地址且带 ?url= 与 ?site=，reset 清空缓存", async () => {
  const customStats = "https://stats.example.com";
  const customVc = "https://vc.example.com/api/v2/log";
  const customUrl = "https://mirror.example.com/";
  const routes = healthyRoutes();
  routes[customStats] = jsonResponse(SITE_OK);
  routes[customVc] = jsonResponse(VERCOUNT_OK);
  delete routes[DEFAULT_STATS_ENDPOINT];
  delete routes["events.vercount.one"];
  const { fetchImpl, calls } = makeFetch(routes);
  const stats = createSiteStats({
    fetchImpl,
    env: {
      MAGPIE_SITE_STATS_ENDPOINT: customStats,
      MAGPIE_VERCOUNT_ENDPOINT: customVc,
      MAGPIE_VERCOUNT_URL: customUrl,
    },
    now: () => 1_000,
  });

  const snap = await stats.read();
  assert.equal(snap.endpoint, customStats);
  assert.equal(snap.vercountEndpoint, customVc);
  assert.equal(snap.vercountUrl, customUrl);
  assert.equal(snap.site.pv, 120);
  assert.equal(snap.vercount.pv, 1680);
  assert.ok(calls.includes(`${customStats}/api/stats?site=${TELEMETRY_SITE}`), "读接口路径带 ?site=");
  assert.ok(calls.includes(`${customVc}?url=${encodeURIComponent(customUrl)}`), "Vercount 路径带 ?url=");

  stats.reset();
  assert.equal(stats.cached, null);
  await stats.read();
  assert.equal(calls.length, 6, "reset 后重新采集一轮（Vercount 1 + Worker 1 + GitHub 1）");
});
