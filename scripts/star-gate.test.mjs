import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { checkStarSurface, validateStarTexts } from "./star-gate.mjs";

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const read = (rel) => readFileSync(join(ROOT, rel), "utf8");

function baseTexts() {
  return {
    html: read("docs/index.html"),
    siteCss: read("docs/site.css"),
    siteJs: read("docs/site.js"),
    readmes: {
      "README.md": read("README.md"),
      "README.en.md": read("README.en.md"),
      ".github/README.md": read(".github/README.md"),
      ".github/README.zh-CN.md": read(".github/README.zh-CN.md"),
    },
    pluginReadmes: {
      "plugins/magpie-hud/README.md": read("plugins/magpie-hud/README.md"),
      "plugins/magpie-nest/README.md": read("plugins/magpie-nest/README.md"),
    },
    listings: {
      "catalog/LISTING.md": read("catalog/LISTING.md"),
      "catalog/LISTING.en.md": read("catalog/LISTING.en.md"),
    },
    guidelines: read("docs/OPEN_SOURCE_GUIDELINES.md"),
  };
}

const has = (issues, needle) => issues.some((i) => i.includes(needle));

test("star gate passes on current worktree", () => {
  assert.deepEqual(checkStarSurface(ROOT), []);
});

test("star gate rejects a hero without a Star primary button", () => {
  const base = baseTexts();
  assert.deepEqual(validateStarTexts(base), []);
  const patched = base.html.replace(/<a class="btn btn-star" id="heroStar"[\s\S]*?<\/a>/, "");
  assert.ok(has(validateStarTexts({ ...base, html: patched }), "heroStar"), "删掉首屏 Star 按钮必须失败");
});

test("star gate rejects a header without a highlighted Star button", () => {
  const base = baseTexts();
  const patched = base.html.replace(/<a class="icon-btn icon-btn-star header-star"[\s\S]*?<\/a>/, "");
  assert.ok(has(validateStarTexts({ ...base, html: patched }), "顶栏"), "删掉顶栏 Star 按钮必须失败");
});

test("star gate rejects too few stargazers links across the page", () => {
  const base = baseTexts();
  const patched = base.html.replaceAll("/stargazers", "/");
  assert.ok(has(validateStarTexts({ ...base, html: patched }), "stargazers"), "Star 入口不足必须失败");
});

test("star gate rejects falling back to a fabricated number", () => {
  const base = baseTexts();
  const siteJs = base.siteJs.replace("Number.isFinite(stars)", "false");
  assert.ok(has(validateStarTexts({ ...base, siteJs }), "Number.isFinite"), "去掉数字合法性校验必须失败");
  const noCount = base.siteJs.replaceAll("stargazers_count", "fake_stars");
  assert.ok(has(validateStarTexts({ ...base, siteJs: noCount }), "stargazers_count"), "不读真实 API 字段必须失败");
});

test("star gate rejects a README without a top Star CTA", () => {
  const base = baseTexts();
  const readmes = {
    ...base.readmes,
    "README.md": base.readmes["README.md"].replaceAll("img.shields.io/github/stars/", "img.shields.io/github/forks/"),
  };
  assert.ok(has(validateStarTexts({ ...base, readmes }), "README.md"), "README 顶部缺真实 Star 徽章必须失败");
});

test("star gate rejects a plugin README without Star guidance", () => {
  const base = baseTexts();
  const pluginReadmes = {
    ...base.pluginReadmes,
    "plugins/magpie-hud/README.md": base.pluginReadmes["plugins/magpie-hud/README.md"].replaceAll("/stargazers", "/"),
  };
  assert.ok(has(validateStarTexts({ ...base, pluginReadmes }), "magpie-hud/README.md"), "插件 README 缺 Star 引导必须失败");
});

test("star gate rejects a README without the why-star reasons", () => {
  const base = baseTexts();
  const readmes = {
    ...base.readmes,
    "README.md": base.readmes["README.md"].replaceAll("为什么值得 Star", "点个星"),
  };
  assert.ok(has(validateStarTexts({ ...base, readmes }), "为什么值得 Star"), "删掉理由块必须失败");
});

test("star gate rejects a README whose follow-up actions lost Releases only", () => {
  const base = baseTexts();
  const readmes = {
    ...base.readmes,
    "README.en.md": base.readmes["README.en.md"].replaceAll("Releases only", "notifications"),
  };
  assert.ok(has(validateStarTexts({ ...base, readmes }), "Releases only"), "删掉 Releases only 指引必须失败");
});

test("star gate rejects a plugin README without the Star badge or reasons", () => {
  const base = baseTexts();
  const pluginReadmes = {
    ...base.pluginReadmes,
    "plugins/magpie-nest/README.md": base.pluginReadmes["plugins/magpie-nest/README.md"].replaceAll(
      "img.shields.io/github/stars/",
      "img.shields.io/github/forks/"
    ),
  };
  assert.ok(has(validateStarTexts({ ...base, pluginReadmes }), "magpie-nest/README.md"), "插件 README 缺 Star 徽章必须失败");
  const noReasons = {
    ...base.pluginReadmes,
    "plugins/magpie-hud/README.md": base.pluginReadmes["plugins/magpie-hud/README.md"].replaceAll("为什么值得 Star", "点个星"),
  };
  assert.ok(has(validateStarTexts({ ...base, pluginReadmes: noReasons }), "为什么值得 Star"), "插件 README 缺理由块必须失败");
});

test("star gate rejects a listing without the why-star block", () => {
  const base = baseTexts();
  const listings = {
    ...base.listings,
    "catalog/LISTING.en.md": base.listings["catalog/LISTING.en.md"].replaceAll("Why it's worth a Star", "Star it"),
  };
  assert.ok(has(validateStarTexts({ ...base, listings }), "LISTING.en.md"), "LISTING 缺理由块必须失败");
  const zh = {
    ...base.listings,
    "catalog/LISTING.md": base.listings["catalog/LISTING.md"].replaceAll("good first issue", "first issue"),
  };
  assert.ok(has(validateStarTexts({ ...base, listings: zh }), "good first issue"), "LISTING 缺 good first issue 必须失败");
});

test("star gate rejects missing print/mobile CSS handling", () => {
  const base = baseTexts();
  const siteCss = base.siteCss.replaceAll(".star-callout,", ".unused-print-hide,");
  assert.ok(has(validateStarTexts({ ...base, siteCss }), "打印"), "打印未隐藏 Star 组件必须失败");
});

test("star gate rejects a guidelines doc without the v2.14 clause", () => {
  const base = baseTexts();
  const guidelines = base.guidelines.replaceAll("求 Star 引导必须醒目", "star section");
  assert.ok(has(validateStarTexts({ ...base, guidelines }), "§8"), "规范缺 v2.14 求 Star 条款必须失败");
});
