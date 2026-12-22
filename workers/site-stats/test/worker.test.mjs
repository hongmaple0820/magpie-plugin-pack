// 官网计数端点（workers/site-stats）：自然日口径、访客哈希、KV 计数与 CORS 边界。
// 用内存假 KV，不打网络；重点验证「同一访客当天只算一次 UV」和「写上界」。
import assert from "node:assert/strict";
import { test } from "node:test";

import worker, { DEFAULT_ORIGINS, isoDay, normalizeAgg, publicShape, visitorHash } from "../src/index.mjs";

/** 内存版 KV：记录 put 次数，用来验证写上界。 */
function fakeKV(seed = {}) {
  const store = new Map(Object.entries(seed));
  const writes = [];
  return {
    store,
    writes,
    async get(key) {
      return store.has(key) ? store.get(key) : null;
    },
    async put(key, value) {
      writes.push(key);
      store.set(key, value);
    },
  };
}

function hit(env, headers = {}) {
  return worker.fetch(
    new Request("https://magpie-stats.hongmaple.top/hit", {
      method: "POST",
      headers: { Origin: DEFAULT_ORIGINS[1], "CF-Connecting-IP": "1.1.1.1", ...headers },
    }),
    env,
  );
}

test("isoDay 按 UTC+8 切自然日，不是 UTC", () => {
  assert.equal(isoDay(Date.parse("2026-12-22T15:59:59Z")), "2026-12-22");
  assert.equal(isoDay(Date.parse("2026-12-22T16:00:00Z")), "2026-12-23", "北京时间 0 点应进入新的一天");
  assert.equal(isoDay(Date.parse("2026-12-22T00:00:01Z")), "2026-12-22");
});

test("normalizeAgg 对脏数据、跨天与缺字段都收敛成安全结构", () => {
  assert.deepEqual(normalizeAgg(null, "2026-12-22"), { pv: 0, uv: 0, day: "2026-12-22", dayPv: 0, dayUv: 0, updatedAt: null });
  assert.deepEqual(normalizeAgg("not json", "2026-12-22").pv, 0);

  const crossDay = normalizeAgg(JSON.stringify({ pv: 9, uv: 4, day: "2026-12-21", dayPv: 7, dayUv: 3 }), "2026-12-22");
  assert.equal(crossDay.pv, 9, "累计 PV 跨天不清零");
  assert.equal(crossDay.uv, 4, "累计 UV 跨天不清零");
  assert.equal(crossDay.dayPv, 0, "今日 PV 跨天必须清零");
  assert.equal(crossDay.dayUv, 0, "今日 UV 跨天必须清零");
  assert.equal(crossDay.day, "2026-12-22");

  const dirty = normalizeAgg(JSON.stringify({ pv: -5, uv: "x", dayPv: 1.7 }), "2026-12-22");
  assert.equal(dirty.pv, 0, "负数视为脏数据");
  assert.equal(dirty.uv, 0);
  assert.equal(dirty.dayPv, 1, "小数向下取整");
});

test("publicShape 输出字段与鹊楼 normalizeSite 对齐", () => {
  const shape = publicShape({ pv: 10, uv: 3, day: "2026-12-22", dayPv: 2, dayUv: 1, updatedAt: "2026-12-22T01:00:00.000Z" });
  assert.deepEqual(shape, { pv: 10, uv: 3, todayPv: 2, todayUv: 1, day: "2026-12-22", updatedAt: "2026-12-22T01:00:00.000Z" });
});

test("visitorHash 稳定、加盐改变结果、拿不到 IP 返回 null", async () => {
  const a = await visitorHash("203.0.113.7", "salt-a");
  const b = await visitorHash("203.0.113.7", "salt-a");
  const c = await visitorHash("203.0.113.7", "salt-b");
  const d = await visitorHash("203.0.113.8", "salt-a");
  assert.equal(a, b, "同一 IP + 同一盐必须稳定");
  assert.notEqual(a, c, "不同盐必须得到不同哈希（否则盐形同虚设）");
  assert.notEqual(a, d, "不同 IP 必须不同");
  assert.match(a, /^[0-9a-f]{16}$/, "输出应为 16 位十六进制截断哈希");
  assert.equal(await visitorHash("", "salt-a"), null);
  assert.equal(await visitorHash(undefined, "salt-a"), null);
  assert.ok(!a.includes("203"), "哈希里不得残留原始 IP");
});

test("首次访问计 PV+UV，同日再访只加 PV，换 IP 才加 UV", async () => {
  const kv = fakeKV();
  const env = { SITE_STATS: kv, UV_SALT: "test-salt" };

  const first = await (await hit(env)).json();
  assert.deepEqual(
    { pv: first.pv, uv: first.uv, todayPv: first.todayPv, todayUv: first.todayUv },
    { pv: 1, uv: 1, todayPv: 1, todayUv: 1 },
  );

  const kv2 = fakeKV();
  const env2 = { SITE_STATS: kv2, UV_SALT: "test-salt" };
  await hit(env2);
  kv2.writes.length = 0;
  const sameDay = await (await hit(env2)).json();
  assert.equal(sameDay.pv, 2);
  assert.equal(sameDay.uv, 1, "同一访客不得重复计入 UV");
  assert.equal(sameDay.todayUv, 1);
  assert.deepEqual(kv2.writes, ["agg"], "老访客当天重复访问只写聚合键一次（KV 免费额度）");

  const otherVisitor = await (await hit(env, { "CF-Connecting-IP": "2.2.2.2" })).json();
  assert.equal(otherVisitor.uv, 2);
  assert.equal(otherVisitor.todayUv, 2);
});

test("隔天回访：累计 UV 不增，今日 UV 增", async () => {
  const kv = fakeKV({
    agg: JSON.stringify({ pv: 5, uv: 1, day: "2026-12-20", dayPv: 4, dayUv: 1 }),
    ["s:" + (await visitorHash("9.9.9.9", "s"))]: "2026-12-20",
  });
  const env = { SITE_STATS: kv, UV_SALT: "s" };

  const res = await (await hit(env, { "CF-Connecting-IP": "9.9.9.9" })).json();
  assert.equal(res.pv, 6);
  assert.equal(res.uv, 1, "老访客不重复计入累计 UV");
  assert.equal(res.todayUv, 1, "新的一天要重新计入今日 UV");
  assert.equal(res.todayPv, 1, "跨天后今日 PV 从 1 开始");
  assert.ok(kv.store.get("s:" + (await visitorHash("9.9.9.9", "s"))) === res.day, "访客标记要刷新为当天");
});

test("拿不到边缘 IP 时按次计，不至于整站 UV 恒为 0", async () => {
  const kv = fakeKV();
  const env = { SITE_STATS: kv, UV_SALT: "s" };
  const req = () =>
    worker.fetch(new Request("https://magpie-stats.hongmaple.top/hit", { method: "POST", headers: { Origin: DEFAULT_ORIGINS[1] } }), env);

  const one = await (await req()).json();
  const two = await (await req()).json();
  assert.equal(one.todayUv, 1);
  assert.equal(two.todayUv, 2, "无 IP 时退化为按 PV 计");
  assert.equal(two.uv, 0, "累计 UV 仍保持 0，不伪造独立访客");
});

test("GET / 只读不计数，字段齐全", async () => {
  const kv = fakeKV({ agg: JSON.stringify({ pv: 7, uv: 3, day: isoDay(), dayPv: 2, dayUv: 1 }) });
  const env = { SITE_STATS: kv };
  const res = await worker.fetch(new Request("https://magpie-stats.hongmaple.top/"), env);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.pv, 7);
  assert.equal(body.uv, 3);
  assert.equal(body.todayPv, 2);
  assert.equal(body.todayUv, 1);
  assert.ok(body.day);
  assert.equal(body.counted, undefined, "读接口不该回显计数动作");
  assert.equal(kv.writes.length, 0, "读接口不得写 KV");
});

test("CORS：白名单来源放行、陌生来源 403、预检 204", async () => {
  const env = { SITE_STATS: fakeKV(), UV_SALT: "s" };

  const ok = await hit(env, { Origin: DEFAULT_ORIGINS[0] });
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("access-control-allow-origin"), DEFAULT_ORIGINS[0]);
  assert.equal(ok.headers.get("vary"), "Origin");

  const bad = await hit(env, { Origin: "https://evil.example" });
  assert.equal(bad.status, 403);
  assert.equal(bad.headers.get("access-control-allow-origin"), null, "陌生来源不得拿到 CORS 放行头");

  const preflight = await worker.fetch(
    new Request("https://magpie-stats.hongmaple.top/hit", { method: "OPTIONS", headers: { Origin: DEFAULT_ORIGINS[2] } }),
    env,
  );
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), DEFAULT_ORIGINS[2]);

  const localhost = await hit(env, { Origin: "http://localhost:5173" });
  assert.equal(localhost.status, 200, "本地预览端口不限，方便调试打点");
});

test("方法与前缀边界：/hit 只收 POST、未知路径 404、缺 KV 500", async () => {
  const env = { SITE_STATS: fakeKV(), UV_SALT: "s" };

  const wrongMethod = await worker.fetch(new Request("https://magpie-stats.hongmaple.top/hit"), env);
  assert.equal(wrongMethod.status, 405);

  const notFound = await worker.fetch(new Request("https://magpie-stats.hongmaple.top/nope"), env);
  assert.equal(notFound.status, 404);

  const health = await worker.fetch(new Request("https://magpie-stats.hongmaple.top/health"), env);
  assert.equal(health.status, 200);
  assert.equal((await health.json()).kv, true);

  const noKV = await hit({ UV_SALT: "s" });
  assert.equal(noKV.status, 500);
  const body = await noKV.json();
  assert.match(String(body.error), /SITE_STATS/, "缺绑定时要说清是 KV 绑定缺失");
});

test("响应禁止缓存，避免 HUD 与 CDN 读到过期数字", async () => {
  const env = { SITE_STATS: fakeKV(), UV_SALT: "s" };
  const res = await worker.fetch(new Request("https://magpie-stats.hongmaple.top/"), env);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.match(String(res.headers.get("content-type")), /application\/json/);
});
