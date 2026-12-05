// 回归：webapp 的静态资源与模块必须「真能加载」。
//
// 背景（2026-12-05 现场故障）：
//   1) app/view-settings.mjs 在同一函数作用域里用 const 声明了两次 modeSeg，
//      整个模块抛 SyntaxError: Identifier 'modeSeg' has already been declared，
//      /app.js 链条直接断掉 —— 面板一片空白、导航不渲染、状态永远「连接中…」。
//      之前的「named imports 对齐」测试只比 import/export 文本，抓不到这类语法错误。
//   2) app.html / hud.html / pet.html 里写的是根绝对路径（/app.css、/shared/tokens.css）。
//      直连 127.0.0.1:3477 时没事；但 magpie web 会把页面反代到
//      /_magpie/plugin/<token>/_magpie/service/ —— 那时 "/app.css" 会打到 magpie 自己的
//      GUI 上 404，样式与模块全部 404，表现同样是「页面加载不出来」。
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { pageBase, pageUrl } from "../webapp/shared/api.mjs";

const PLUGIN_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const WEBAPP = join(PLUGIN_ROOT, "webapp");

function walk(dir, out = []) {
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, ent.name);
    if (ent.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

test("every webapp script parses cleanly (no duplicate declarations)", () => {
  const scripts = walk(WEBAPP).filter((p) => p.endsWith(".mjs") || p.endsWith(".js"));
  assert.ok(scripts.length >= 20, "webapp 应包含全部前端模块");
  const broken = [];
  for (const file of scripts) {
    try {
      execFileSync(process.execPath, ["--check", file], { encoding: "utf8", stdio: "pipe" });
    } catch (error) {
      broken.push(`${file}: ${String(error.stderr || error.message).trim()}`);
    }
  }
  assert.deepEqual(broken, [], "webapp 模块存在语法错误，浏览器会整包加载失败");
});

test("HTML entry pages use relative asset paths so the magpie service proxy keeps working", () => {
  const pages = ["app.html", "hud.html", "pet.html"];
  for (const name of pages) {
    const html = readFileSync(join(WEBAPP, name), "utf8");
    const refs = [...html.matchAll(/(?:href|src)="([^"]+)"/g)].map((m) => m[1]);
    assert.ok(refs.length >= 3, `${name} 应至少引用 tokens.css、自身样式与入口脚本`);
    const absolute = refs.filter((r) => r.startsWith("/"));
    assert.deepEqual(
      absolute,
      [],
      `${name} 里不能用根绝对路径（反代到 /_magpie/plugin/<token>/_magpie/service/ 后会 404）：${absolute.join(", ")}`,
    );
    // 反向确认：直接以 "/" 开头的内联脚本/样式同样禁止
    assert.equal(/url\(\s*["']?\//.test(html), false, `${name} 的 CSS 引用也不该是根绝对路径`);
  }
});

test("pageUrl keeps the reverse-proxy prefix so in-page links open the right place", () => {
  const saved = globalThis.location;
  try {
    // 1) 直连服务：页面就在根目录
    globalThis.location = { origin: "http://127.0.0.1:3477", pathname: "/app.html" };
    assert.equal(pageBase(), "/");
    assert.equal(pageUrl("hud.html"), "http://127.0.0.1:3477/hud.html");
    assert.equal(pageUrl("?tab=intel"), "http://127.0.0.1:3477/?tab=intel");

    // 2) magpie web 反代：必须保留 /_magpie/plugin/<token>/_magpie/service/ 前缀，
    //    否则会打到 magpie 自己的 GUI 上 404
    const prefix = "/_magpie/plugin/abc123/_magpie/service/";
    globalThis.location = { origin: "http://127.0.0.1:3477", pathname: prefix };
    assert.equal(pageBase(), prefix);
    assert.equal(pageUrl("hud.html"), `http://127.0.0.1:3477${prefix}hud.html`);
    assert.equal(pageUrl("/pet.html"), `http://127.0.0.1:3477${prefix}pet.html`);
    // 反代根 "/" 页面本身
    globalThis.location = { origin: "http://127.0.0.1:3477", pathname: prefix };
    assert.equal(pageUrl(""), `http://127.0.0.1:3477${prefix}`);
  } finally {
    globalThis.location = saved;
  }
});
