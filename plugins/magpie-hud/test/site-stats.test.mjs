// 站点数据聚合（lib/site-stats.mjs）：口径归一、TTL 缓存、单飞、超时、逐路降级、离线零请求。
// 全部用注入的假 fetch，不打真实网络，保证 CI 稳定。
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DEFAULT_STATS_ENDPOINT,
  createSiteStats,
  normalizeGithub,
  normalizeNpm,
  normalizeSite,
  statsEndpoint,
} from "../lib/site-stats.mjs";

const GITHUB_OK = {
  stargazers_count: 10,
  forks_count: 2,
  subscribers_count: 3,
  open_issues_count: 1,
  pushed_at: "2026-12-20T10:00:00Z",
};
const NPM_OK = { downloads: 1234, package: "magpie-plugin-pack", start: "2026-12-14", end: "2026-12-20" };
const SITE_OK = { ok: true, pv: 120, uv: 30, todayPv: 8, todayUv: 5, updatedAt: "2026-12-22T08:00:00.000Z" };

function jsonResponse(body, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

/** 按 URL 路由的假 fetch，并记录调用次数。 */
function makeFetch(routes) {
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push(String(url));
    const key = Object.keys(routes).find((k) => String(url).includes(k));
    if (!key) throw new Error(`unexpected url ${url}`);
    const handler = routes[key];
    return typeof handler === "function" ? handler(url, opts) : handler;
  };
  return { fetchImpl, calls };
}

function healthyRoutes() {
  return {
    "api.github.com": jsonResponse(GITHUB_OK),
    "api.npmjs.org": jsonResponse(NPM_OK),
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

  assert.deepEqual(normalizeNpm(NPM_OK), {
    weekly: 1234,
    package: "magpie-plugin-pack",
    range: "2026-12-14 → 2026-12-20",
  });
  assert.equal(normalizeNpm({ downloads: "1234" }), null, "字符串下载量不算有效数字");

  assert.deepEqual(normalizeSite(SITE_OK), {
    pv: 120,
    uv: 30,
    todayPv: 8,
    todayUv: 5,
    updatedAt: "2026-12-22T08:00:00.000Z",
  });
  assert.equal(normalizeSite({ ok: true, message: "hello" }), null, "缺 pv 视为端点未就绪，绝不编造 0");
  assert.equal(normalizeSite({ pv: "3" }), null, "字符串 pv 同样拒绝，避免把文案当数字算");
  assert.equal(normalizeSite({ pv: 0 }).pv, 0, "真实为 0 的 pv 必须保留（新部署站点第一天就是 0）");
});

test("三路全通时返回完整快照且没有 degraded", async () => {
  const { fetchImpl, calls } = makeFetch(healthyRoutes());
  const stats = createSiteStats({ fetchImpl, env: {}, now: () => 1_000 });

  const snap = await stats.read();
  assert.equal(snap.cached, false);
  assert.equal(snap.at, 1_000);
  assert.equal(snap.github.stars, 10);
  assert.equal(snap.npm.weekly, 1234);
  assert.equal(snap.site.pv, 120);
  assert.deepEqual(snap.degraded, []);
  assert.equal(calls.length, 3, "三路应并行各打一次");
  assert.ok(
    calls.some((u) => u.startsWith("https://api.github.com/repos/")),
    "GitHub 走公开 REST API",
  );
  assert.ok(calls.some((u) => u.includes("/last-week/magpie-plugin-pack")), "npm 走周下载量端点");
});

test("TTL 内复用缓存，refresh 强制重抓", async () => {
  let clock = 5_000;
  const { fetchImpl, calls } = makeFetch(healthyRoutes());
  const stats = createSiteStats({ fetchImpl, env: {}, now: () => clock, ttlMs: 10 * 60_000 });

  await stats.read();
  assert.equal(calls.length, 3);

  clock += 60_000;
  const second = await stats.read();
  assert.equal(second.cached, true, "TTL 内必须命中缓存");
  assert.equal(calls.length, 3, "命中缓存不该再发请求");

  clock += 20 * 60_000;
  const third = await stats.read();
  assert.equal(third.cached, false, "超过 TTL 必须重新抓取");
  assert.equal(calls.length, 6);

  await stats.read({ refresh: true });
  assert.equal(calls.length, 9, "refresh=1 无条件重抓");
});

test("并发读只触发一次采集（单飞）", async () => {
  const { fetchImpl, calls } = makeFetch(healthyRoutes());
  const stats = createSiteStats({ fetchImpl, env: {}, now: () => 1_000 });

  const [a, b, c] = await Promise.all([stats.read(), stats.read({ refresh: true }), stats.read()]);
  assert.equal(calls.length, 3, "三次并发读应合并成一轮采集");
  assert.equal(a.site.pv, b.site.pv);
  assert.equal(b.site.pv, c.site.pv);
});

test("计数端点 404 时只降级该路，其余数据照常返回", async () => {
  const routes = healthyRoutes();
  routes[DEFAULT_STATS_ENDPOINT] = jsonResponse({ ok: false, error: "not found" }, 404);
  const { fetchImpl } = makeFetch(routes);
  const stats = createSiteStats({ fetchImpl, env: {}, now: () => 1_000 });

  const snap = await stats.read();
  assert.equal(snap.site, null, "端点未部署不能编造数字");
  assert.equal(snap.github.stars, 10, "GitHub 数据不受影响");
  assert.equal(snap.npm.weekly, 1234);
  assert.deepEqual(snap.degraded, [{ id: "site", error: "计数端点未部署（HTTP 404）" }]);
});

test("单路抛异常不影响其它两路，异常信息进 degraded", async () => {
  const routes = healthyRoutes();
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

test("覆盖端点后请求打到新地址，且 reset 清空缓存", async () => {
  const custom = "https://stats.example.com";
  const routes = healthyRoutes();
  routes[custom] = jsonResponse(SITE_OK);
  delete routes[DEFAULT_STATS_ENDPOINT];
  const { fetchImpl, calls } = makeFetch(routes);
  const stats = createSiteStats({ fetchImpl, env: { MAGPIE_SITE_STATS_ENDPOINT: custom }, now: () => 1_000 });

  const snap = await stats.read();
  assert.equal(snap.endpoint, custom);
  assert.equal(snap.site.pv, 120);
  assert.ok(calls.includes(`${custom}/`), "读接口路径为根路径");

  stats.reset();
  assert.equal(stats.cached, null);
  await stats.read();
  assert.equal(calls.length, 6, "reset 后重新采集一轮");
});
