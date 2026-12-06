// 回归（2026-12-05 用户现场）：页面点「下载并启用桌面 HUD」后只看到
// 「桌面 HUD 引擎获取失败 / Failed to fetch」。
//
// 根因：/api/desktop 的 download 动作把整个下载压在同一个 HTTP 请求里。
// 单文件 fetch 超时 45 秒，Windows 还要多下一个 WebView2Loader.dll，
// Magpie 的反代（和浏览器自身）早就先断开了 —— 页面拿到的只有一句
// "Failed to fetch"，既没有进度也没有原因。
//
// 现在服务端必须立刻回 202 + accepted，把下载丢到后台，进度由
// GET /api/desktop 的 download.state 暴露给页面轮询。
import { test } from "node:test";
import assert from "node:assert/strict";
import { createPageService } from "../lib/pageservice.mjs";

function fakeEngine() {
  return {
    listSessions: async () => ({ sessions: [] }),
    journal: () => ({ messages: [] }),
    listQuotas: async () => ({ clients: [] }),
  };
}

test("POST /api/desktop {action:download} answers 202 immediately instead of blocking on the download", async () => {
  const prev = process.env.MAGPIE_HUD_PAGE_PORT;
  delete process.env.MAGPIE_HUD_PAGE_PORT;
  const service = createPageService({ port: 0, engine: fakeEngine() });
  const port = await service.start();
  try {
    const t0 = Date.now();
    const res = await fetch(`http://127.0.0.1:${port}/api/desktop`, {
      method: "POST",
      headers: { origin: "null", "content-type": "application/json" },
      body: JSON.stringify({ action: "download" }),
      // 真下载要几十秒；这条断言就是「绝不能等到下载完成才回」
      signal: AbortSignal.timeout(5000),
    });
    const elapsed = Date.now() - t0;
    const body = await res.json();

    assert.ok(
      res.status === 202 || res.status === 200,
      `应立即受理（202/200），实际 ${res.status}`,
    );
    assert.equal(body.accepted, true, "响应必须显式说明「已受理」");
    assert.ok(elapsed < 4000, `必须秒级返回（实测 ${elapsed}ms）；等下载完成就会再次触发 Failed to fetch`);
    assert.ok(body.download !== undefined, "响应要带上当前 download 状态，页面才知道从哪继续轮询");
    assert.ok(body.status !== undefined, "响应要带上 desktopStatus 快照");
  } finally {
    await service.stop();
    if (prev != null) process.env.MAGPIE_HUD_PAGE_PORT = prev;
  }
});

test("GET /api/desktop exposes download.state so the page can poll progress", async () => {
  const prev = process.env.MAGPIE_HUD_PAGE_PORT;
  delete process.env.MAGPIE_HUD_PAGE_PORT;
  const service = createPageService({ port: 0, engine: fakeEngine() });
  const port = await service.start();
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/desktop`, { headers: { origin: "null" } });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok("download" in body, "GET 必须给出 download 字段供轮询");
    assert.ok(
      ["idle", "downloading", "ready", "error", "offline", "unsupported"].includes(body.download.state),
      `download.state 必须是已知状态，实际 ${body.download?.state}`,
    );
    assert.ok("binary" in body, "GET 要给出 binary，页面据此决定显示「下载」还是「重启」");
    assert.ok("alive" in body);
  } finally {
    await service.stop();
    if (prev != null) process.env.MAGPIE_HUD_PAGE_PORT = prev;
  }
});
