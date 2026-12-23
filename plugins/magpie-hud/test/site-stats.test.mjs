// 站点数据聚合（lib/site-stats.mjs）：口径归一、site 校验、分级 TTL、单飞、超时、逐路降级、离线零请求。
// 全部用注入的假 fetch，不打真实网络，保证 CI 稳定。
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DEFAULT_STATS_ENDPOINT,
  NPM_PACKAGES,
  TELEMETRY_SITE,
  TELEMETRY_TTL_MS,
  createSiteStats,
  normalizeGithub,
  normalizeNpm,
  normalizeSite,
  statsEndpoint,
  summarizeNpm,
} from "../lib/site-stats.mjs";

const GITHUB_OK = {
  stargazers_count: 10,
  forks_count: 2,
  subscribers_count: 3,
  open_issues_count: 1,
  pushed_at: "2026-12-20T10:00:00Z",
};
// 真实 npm 包是两个插件（magpie-hud + magpie-nest），根包 private:true 不在 npm 上
const NPM_HUD_OK = { downloads: 539, package: "magpie-hud", start: "2026-12-15", end: "2026-12-21" };
const NPM_NEST_OK = { downloads: 600, package: "magpie-nest", start: "2026-12-15", end: "2026-12-21" };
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
  day: "2026-12-23",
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
    "last-week/magpie-hud": jsonResponse(NPM_HUD_OK),
    "last-week/magpie-nest": jsonResponse(NPM_NEST_OK),
    [DEFAULT_STATS_ENDPOINT]: jsonResponse(SITE_OK),
  };
}

test("normalizeGithub / normalizeNpm / normalizeSite 只接受结构合法的响应", () => {
  assert.deepEqual(normalizeGithub(GITHUB_OK), {
    stars: 10,
    forks: 2,
    watchers: 3,
    issues: 1,
    pushedAt: "2026-12-20T10:00:00Z",
  });
  assert.equal(normalizeGithub(null), null);
  assert.equal(normalizeGithub({ message: "Not Found" }), null, "缺 stargazers_count 应视为无效");

  assert.deepEqual(NPM_PACKAGES, ["magpie-hud", "magpie-nest"], "npm 统计必须覆盖两个 publishable 插件包");
  assert.deepEqual(normalizeNpm(NPM_HUD_OK, "magpie-hud"), {
    weekly: 539,
    package: "magpie-hud",
    range: "2026-12-15 → 2026-12-21",
  });
  assert.equal(normalizeNpm({ downloads: "1234" }, "magpie-hud"), null, "字符串下载量不算有效数字");
  assert.equal(normalizeNpm({ downloads: 5 }, ""), null, "既无请求包名也无 package 字段时判无效");
  assert.deepEqual(
    summarizeNpm([normalizeNpm(NPM_HUD_OK, "magpie-hud"), normalizeNpm(NPM_NEST_OK, "magpie-nest")]),
    {
      weekly: 1139,
      packages: [
        { package: "magpie-hud", weekly: 539 },
        { package: "magpie-nest", weekly: 600 },
      ],
      range: "2026-12-15 → 2026-12-21",
    },
    "双插件周下载按合计 + 分项明细汇总",
  );
  assert.equal(summarizeNpm([]), null);

  assert.deepEqual(normalizeSite(SITE_OK), {
    pv: 120,
    uv: 30,
    todayPv: 8,
    todayUv: 5,
    online: 3,
    onlineCapped: false,
    heartbeat: 60,
    day: "2026-12-23",
    ts: 1_797_999_999_000,
  });
  assert.equal(normalizeSite({ ...SITE_OK, site: "aigv" }), null, "site 不匹配必须判失败，绝不把别人的数字画到自己页面");
  assert.equal(normalizeSite({ ...SITE_OK, ok: false }), null, "ok !== true 判失败");
  assert.equal(normalizeSite({ ok: true, site: "magpie-plugin-pack", message: "hello" }), null, "缺 pv 视为无效，绝不编造 0");
  assert.equal(normalizeSite({ ...SITE_OK, pv: "3" }), null, "字符串 pv 同样拒绝，避免把文案当数字算");
  assert.equal(normalizeSite({ ...SITE_OK, pv: 0 }).pv, 0, "真实为 0 的 pv 必须保留（新站点第一天就是 0）");
  assert.equal(normalizeSite({ ...SITE_OK, onlineCapped: true }).onlineCapped, true, "封顶标记必须保留给前端显示 1000+");
});

test("三路全通时返回完整快照且没有 degraded，访问统计走共享 Worker 只读 /api/stats?site=", async () => {
  const { fetchImpl, calls, requests } = makeFetch(healthyRoutes());
  const stats = createSiteStats({ fetchImpl, env: {}, now: () => 1_000 });

  const snap = await stats.read();
  assert.equal(snap.cached, false);
  assert.equal(snap.at, 1_000);
  assert.equal(snap.github.stars, 10);
  assert.equal(snap.npm.weekly, 1139, "npm 周下载为 magpie-hud 539 + magpie-nest 600 的合计");
  assert.deepEqual(snap.npm.packages, [
    { package: "magpie-hud", weekly: 539 },
    { package: "magpie-nest", weekly: 600 },
  ]);
  assert.equal(snap.site.pv, 120);
  assert.equal(snap.site.online, 3);
  assert.equal(snap.site.todayUv, 5);
  assert.deepEqual(snap.degraded, []);
  assert.equal(calls.length, 4, "GitHub 1 + npm 双包 2 + 访问统计 1，四路并行各打一次");
  assert.ok(
    calls.some((u) => u.startsWith("https://api.github.com/repos/")),
    "GitHub 走公开 REST API",
  );
  assert.ok(calls.some((u) => u.includes("/last-week/magpie-hud")), "npm 走 magpie-hud 周下载量端点");
  assert.ok(calls.some((u) => u.includes("/last-week/magpie-nest")), "npm 走 magpie-nest 周下载量端点");
  assert.ok(!calls.some((u) => u.includes("/last-week/magpie-plugin-pack")), "根包 private:true，不该去查它");
  const siteCall = requests.find((r) => r.url.includes("/api/stats"));
  assert.ok(siteCall, "访问统计请求打到 /api/stats");
  assert.equal(siteCall.url, `${DEFAULT_STATS_ENDPOINT}/api/stats?site=${TELEMETRY_SITE}`, "必须带上本站 site id");
  assert.equal(siteCall.opts.method, undefined, "HUD 服务端只能纯读，绝不发 POST /api/hit 给自己刷 PV");
  assert.ok(!calls.some((u) => u.includes("/api/hit")), "不允许任何 /api/hit 调用");
});

test("分级 TTL：访问统计 60s 刷新，GitHub / npm 10 分钟内复用缓存，refresh 强制重抓", async () => {
  let clock = 5_000;
  const { fetchImpl, calls } = makeFetch(healthyRoutes());
  const stats = createSiteStats({ fetchImpl, env: {}, now: () => clock, ttlMs: 10 * 60_000 });

  await stats.read();
  assert.equal(calls.length, 4);

  clock += 30_000;
  const second = await stats.read();
  assert.equal(second.cached, true, "60s 内访问统计与仓库都在 TTL 内，必须命中缓存");
  assert.equal(calls.length, 4, "命中缓存不该再发请求");

  clock += TELEMETRY_TTL_MS;
  const third = await stats.read();
  assert.equal(third.cached, false, "超过 60s 访问统计必须重新抓取");
  assert.equal(calls.length, 5, "只重抓访问统计这一路，仓库 / npm 仍走 10 分钟缓存");
  assert.ok(calls.at(-1).includes("/api/stats?site="), "重抓的是访问统计端点");

  clock += 20 * 60_000;
  const fourth = await stats.read();
  assert.equal(fourth.cached, false, "超过 10 分钟四路全部重抓");
  assert.equal(calls.length, 9);

  await stats.read({ refresh: true });
  assert.equal(calls.length, 13, "refresh=1 无条件重抓四路");
});

test("并发读只触发一次采集（单飞）", async () => {
  const { fetchImpl, calls } = makeFetch(healthyRoutes());
  const stats = createSiteStats({ fetchImpl, env: {}, now: () => 1_000 });

  const [a, b, c] = await Promise.all([stats.read(), stats.read({ refresh: true }), stats.read()]);
  assert.equal(calls.length, 4, "三次并发读应合并成一轮采集");
  assert.equal(a.site.pv, b.site.pv);
  assert.equal(b.site.pv, c.site.pv);
});

test("计数服务 404 时只降级该路，其余数据照常返回", async () => {
  const routes = healthyRoutes();
  routes[DEFAULT_STATS_ENDPOINT] = jsonResponse({ ok: false, error: "not found" }, 404);
  const { fetchImpl } = makeFetch(routes);
  const stats = createSiteStats({ fetchImpl, env: {}, now: () => 1_000 });

  const snap = await stats.read();
  assert.equal(snap.site, null, "端点不可达不能编造数字，前端显示 —");
  assert.equal(snap.github.stars, 10, "GitHub 数据不受影响");
  assert.equal(snap.npm.weekly, 1139);
  assert.deepEqual(snap.degraded, [{ id: "site", error: "计数服务未部署（HTTP 404）" }]);
});

test("npm 双包任一失败时整路降级，绝不拿半份总数冒充总量", async () => {
  const routes = healthyRoutes();
  routes["last-week/magpie-nest"] = jsonResponse({ error: "Not found" }, 404);
  const { fetchImpl } = makeFetch(routes);
  const stats = createSiteStats({ fetchImpl, env: {}, now: () => 1_000 });

  const snap = await stats.read();
  assert.equal(snap.npm, null, "只剩一个包的下载量不能当合计展示");
  assert.equal(snap.github.stars, 10, "GitHub 数据不受影响");
  assert.equal(snap.site.pv, 120, "访问统计不受影响");
  assert.equal(snap.degraded.length, 1);
  assert.equal(snap.degraded[0].id, "npm");
  assert.match(snap.degraded[0].error, /magpie-nest/);
  assert.match(snap.degraded[0].error, /HTTP 404/);
});

test("回包 site 不匹配（白名单配错）按失败处理，显示 —", async () => {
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
  delete routes["last-week/magpie-hud"];
  delete routes["last-week/magpie-nest"];
  routes["api.npmjs.org"] = () => {
    throw new Error("ECONNRESET");
  };
  const { fetchImpl } = makeFetch(routes);
  const stats = createSiteStats({ fetchImpl, env: {}, now: () => 1_000 });

  const snap = await stats.read();
  assert.equal(snap.npm, null);
  assert.equal(snap.github.stars, 10);
  assert.equal(snap.degraded.length, 1);
  assert.equal(snap.degraded[0].id, "npm");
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
    "api.npmjs.org": hanging,
    [DEFAULT_STATS_ENDPOINT]: hanging,
  });
  const stats = createSiteStats({ fetchImpl, env: {}, now: () => 1_000, timeoutMs: 30 });

  try {
    const snap = await stats.read();
    assert.equal(snap.github, null);
    assert.equal(snap.npm, null);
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
  assert.deepEqual(
    snap.degraded.map((d) => d.id),
    ["github", "npm", "site"],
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

test("statsEndpoint 支持环境变量覆盖并去掉尾部斜杠", () => {
  assert.equal(statsEndpoint({}), DEFAULT_STATS_ENDPOINT);
  assert.equal(statsEndpoint({ MAGPIE_SITE_STATS_ENDPOINT: "  " }), DEFAULT_STATS_ENDPOINT);
  assert.equal(statsEndpoint({ MAGPIE_SITE_STATS_ENDPOINT: "https://stats.example.com/" }), "https://stats.example.com");
});

test("覆盖端点后请求打到新地址且带 ?site=，reset 清空缓存", async () => {
  const custom = "https://stats.example.com";
  const routes = healthyRoutes();
  routes[custom] = jsonResponse(SITE_OK);
  delete routes[DEFAULT_STATS_ENDPOINT];
  const { fetchImpl, calls } = makeFetch(routes);
  const stats = createSiteStats({ fetchImpl, env: { MAGPIE_SITE_STATS_ENDPOINT: custom }, now: () => 1_000 });

  const snap = await stats.read();
  assert.equal(snap.endpoint, custom);
  assert.equal(snap.site.pv, 120);
  assert.ok(calls.includes(`${custom}/api/stats?site=${TELEMETRY_SITE}`), "读接口路径带 ?site=");

  stats.reset();
  assert.equal(stats.cached, null);
  await stats.read();
  assert.equal(calls.length, 8, "reset 后重新采集一轮（GitHub 1 + npm 2 + 访问统计 1）");
});
