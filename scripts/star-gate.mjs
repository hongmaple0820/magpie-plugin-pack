/**
 * §8 Star 引导门禁（零依赖）：把「求 Star 要醒目」固化成可离线校验的契约。
 *
 * 约定（纯前端、零依赖）：
 *   1. 官网顶栏 / 首屏主按钮 / 首屏求助条 / 社区章节 / 页脚都有直达 `.../stargazers` 的高对比 Star 入口；
 *   2. 真实 Star 数只读 GitHub 公开 API（无 Token、10 分钟本地缓存），失败隐藏数字，绝不编造；
 *   3. 样式覆盖按钮 / 求助条 / 社区面板 / 页脚，并在窄屏与打印时正确收纳；
 *   4. 四份 README 顶部徽章区与文末 Star History 都有醒目 Star 徽章与号召链接，
 *      并写明「为什么值得 Star」三条理由与「Star 之后顺手三件事」（Releases only / good first issue / 分享）；
 *   5. 两个插件 README 顶部也有 Star 徽章、三条理由与三件事；
 *   6. 双语展示文档（catalog/LISTING.md、LISTING.en.md）结尾同样带理由块与 Star 链接；
 *   7. 开源规范 §8 写明该要求（v2.14）。
 *
 * 供 scripts/site-check.mjs 调用，并由 scripts/star-gate.test.mjs 做负向验证。
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const REPO_STARBURST_SUFFIX = "/stargazers";
export const REQUIRED_README_FILES = Object.freeze([
  "README.md",
  "README.en.md",
  ".github/README.md",
  ".github/README.zh-CN.md",
]);
export const REQUIRED_PLUGIN_READMES = Object.freeze([
  "plugins/magpie-hud/README.md",
  "plugins/magpie-nest/README.md",
]);
export const REQUIRED_LISTINGS = Object.freeze([
  "catalog/LISTING.md",
  "catalog/LISTING.en.md",
]);

const REQUIRED_HTML_IDS = ["headerStar", "heroStar", "starCallout", "starCommunity"];
const REQUIRED_I18N_KEYS = [
  "starHeaderCta",
  "starHeroCta",
  "starCalloutTag",
  "starCalloutTitle",
  "starCalloutText",
  "starCalloutCta",
  "starCountLabel",
  "starCommunityTitle",
  "starCommunityText",
  "starCommunityCta",
  "footerStarCta",
];
const REQUIRED_CSS = [
  ".btn-star",
  ".icon-btn-star",
  ".star-callout",
  ".star-callout-actions",
  ".star-panel",
  ".star-panel-actions",
  ".star-count",
  ".star-count[hidden]",
  ".footer-star",
];
const REQUIRED_JS = [
  "STARS_CACHE_KEY",
  "stargazers_count",
  "renderStarCount",
  "initStars",
  "void initStars()",
  "data-star-count",
  "Number.isFinite(stars)",
];

function headOf(text, lines) {
  return String(text || "").split(/\r?\n/).slice(0, lines).join("\n");
}

function tailOf(text, lines) {
  const all = String(text || "").split(/\r?\n/);
  return all.slice(Math.max(0, all.length - lines)).join("\n");
}

/**
 * 纯函数校验，便于负向测试任意删改片段。
 * @param {{ html:string, siteCss:string, siteJs:string, readmes:Record<string,string>, pluginReadmes:Record<string,string>, listings?:Record<string,string>, guidelines:string }} texts
 * @returns {string[]} 问题列表（空数组表示通过）
 */
export function validateStarTexts(texts) {
  const issues = [];
  const { html = "", siteCss = "", siteJs = "", readmes = {}, pluginReadmes = {}, listings = {}, guidelines = "" } = texts;

  // ── 官网：五处显眼入口，全部直达 stargazers ──
  for (const id of REQUIRED_HTML_IDS) {
    if (!new RegExp(`id="${id}"`).test(html)) issues.push(`index.html 缺少 Star 入口 id="${id}"`);
  }
  const starLinks = (html.match(/\/stargazers/g) || []).length;
  if (starLinks < 5) issues.push(`index.html 直达 stargazers 的 Star 链接只有 ${starLinks} 处，至少需要 5 处（顶栏 / 首屏按钮 / 求助条 / 社区 / 页脚）`);

  const headerBlock = (html.match(/<div class="header-actions">[\s\S]*?<\/div>/) || [])[0] || "";
  if (!headerBlock.includes("icon-btn-star") || !headerBlock.includes("stargazers")) {
    issues.push("顶栏 .header-actions 缺少高对比 Star 按钮（.icon-btn-star → stargazers）");
  }
  const heroCta = (html.match(/<div class="hero-cta">[\s\S]*?<\/div>/) || [])[0] || "";
  if (!heroCta.includes("btn-star") || !heroCta.includes("stargazers")) {
    issues.push("首屏 .hero-cta 缺少 Star 主按钮（.btn-star → stargazers）");
  }
  if (!/class="[^"]*star-callout/.test(html) || !/data-star-count/.test(html)) {
    issues.push("首屏缺少 .star-callout 求助条或真实 Star 数占位（data-star-count）");
  }
  if (!/class="[^"]*star-panel/.test(html)) issues.push("社区章节缺少 .star-panel 求 Star 面板");
  if (!/class="[^"]*footer-star/.test(html)) issues.push("页脚缺少 .footer-star 求 Star 入口");
  if (!/data-star-count-wrap/.test(html)) issues.push("首屏求助条缺少 Star 计数容器（data-star-count-wrap）");

  for (const key of REQUIRED_I18N_KEYS) {
    if (!html.includes(`data-i18n="${key}"`)) issues.push(`index.html 缺少求 Star 双语文案键 ${key}`);
  }

  // ── 脚本：公开 API 只读 + 缓存 + 失败隐藏，绝不编造 ──
  for (const token of REQUIRED_JS) {
    if (!siteJs.includes(token)) issues.push(`site.js 缺少真实 Star 数逻辑：${token}`);
  }
  if (!/api\.github\.com\/repos\/hongmaple0820\/magpie-plugin-pack/.test(siteJs)) {
    issues.push("site.js 未通过 GitHub 公开 API 读取 Star 数");
  }
  if (!/readCache\s*\(\s*STARS_CACHE_KEY\s*\)/.test(siteJs) || !/writeCache\s*\(\s*STARS_CACHE_KEY/.test(siteJs)) {
    issues.push("site.js 未对 Star 数做缓存（STARS_CACHE_KEY read/write）");
  }
  if (!/if\s*\(!res\s*\|\|\s*!res\.ok\)\s*return/.test(siteJs)) {
    issues.push("site.js 拉取 Star 数失败时必须静默返回（不得显示假数字）");
  }

  // ── 样式：高对比、可换行、窄屏与打印收纳 ──
  for (const selector of REQUIRED_CSS) {
    if (!siteCss.includes(selector)) issues.push(`site.css 缺少 ${selector} 样式`);
  }
  const calloutBlocks = siteCss.split(/\r?\n\s*\r?\n/).filter((block) => block.includes(".star-callout"));
  if (!calloutBlocks.some((block) => /flex-wrap/.test(block))) {
    issues.push("site.css .star-callout 缺少 flex-wrap（窄屏会溢出）");
  }
  const printBlock = (siteCss.match(/@media print\s*\{[\s\S]*?\n\}/) || [])[0] || "";
  for (const sel of [".star-callout", ".star-panel", ".footer-star"]) {
    if (!printBlock.includes(sel)) issues.push(`site.css 打印样式未隐藏 ${sel}`);
  }
  if (!/\.header-star\s+\.star-count\s*\{[^}]*display:\s*none/.test(siteCss)) {
    issues.push("site.css 窄屏未收纳顶栏 Star 计数（.header-star .star-count）");
  }

  // ── 四份 README：顶部徽章区 + 文末 Star History ──
  for (const file of REQUIRED_README_FILES) {
    const body = String(readmes[file] || "");
    if (!body) {
      issues.push(`缺少 ${file}`);
      continue;
    }
    const head = headOf(body, 64);
    if (!head.includes("/stargazers")) issues.push(`${file} 顶部徽章区缺少直达 stargazers 的 Star 引导`);
    if (!head.includes("img.shields.io/github/stars/")) issues.push(`${file} 顶部缺少真实 Star 徽章（img.shields.io/github/stars）`);
    const tail = tailOf(body, 40);
    if (!/## ⭐ Star History/.test(tail)) issues.push(`${file} 文末缺少 ## ⭐ Star History`);
    if (!tail.includes("/stargazers")) issues.push(`${file} 文末 Star History 缺少号召链接（stargazers）`);
    if (!/Star us on GitHub|Star magpie-plugin-pack on GitHub/.test(head)) {
      issues.push(`${file} 顶部缺少醒目的 Star 号召文案`);
    }
    if (!/为什么值得 Star|Why it's worth a Star/.test(head)) {
      issues.push(`${file} 顶部缺少「为什么值得 Star」理由块`);
    }
    if (!/Star 之后顺手三件事|Three things to do after starring/.test(head)) {
      issues.push(`${file} 顶部缺少「Star 之后顺手三件事」行动块`);
    }
    if (!head.includes("Releases only")) issues.push(`${file} 顶部三件事缺少订阅新版本（Watch → Custom → Releases only）`);
    if (!head.includes("good first issue")) issues.push(`${file} 顶部三件事缺少 good first issue 入口`);
    if (!/ROADMAP\.md|路线图|Roadmap/.test(head)) issues.push(`${file} 顶部理由块缺少路线图链接`);
    if (!head.includes("CHANGELOG.md")) issues.push(`${file} 顶部三件事缺少 CHANGELOG.md 链接`);
  }

  // ── 两个插件 README：顶部 Star 徽章 + 理由块与三件事 ──
  for (const file of REQUIRED_PLUGIN_READMES) {
    const body = String(pluginReadmes[file] || "");
    if (!body) {
      issues.push(`缺少 ${file}`);
      continue;
    }
    const head = headOf(body, 40);
    if (!head.includes("/stargazers")) issues.push(`${file} 顶部缺少去仓库点 Star 的引导链接`);
    if (!head.includes("img.shields.io/github/stars/")) issues.push(`${file} 顶部缺少真实 Star 徽章（img.shields.io/github/stars）`);
    if (!head.includes("为什么值得 Star")) issues.push(`${file} 顶部缺少「为什么值得 Star」理由块`);
    if (!head.includes("Star 之后顺手三件事")) issues.push(`${file} 顶部缺少「Star 之后顺手三件事」行动块`);
    if (!head.includes("Releases only")) issues.push(`${file} 顶部三件事缺少 Releases only 订阅指引`);
    if (!head.includes("good first issue")) issues.push(`${file} 顶部三件事缺少 good first issue 入口`);
  }

  // ── 双语展示文档：结尾理由块与 Star 链接 ──
  for (const file of REQUIRED_LISTINGS) {
    const body = String(listings[file] || "");
    if (!body) {
      issues.push(`缺少 ${file}`);
      continue;
    }
    const tail = tailOf(body, 30);
    if (!tail.includes("/stargazers")) issues.push(`${file} 结尾缺少直达 stargazers 的 Star 链接`);
    if (!/为什么值得 Star|Why it's worth a Star/.test(tail)) issues.push(`${file} 结尾缺少「为什么值得 Star」理由块`);
    if (!/Star 之后顺手三件事|Three things to do after starring/.test(tail)) issues.push(`${file} 结尾缺少「Star 之后顺手三件事」行动块`);
    if (!tail.includes("Releases only")) issues.push(`${file} 结尾三件事缺少 Releases only 订阅指引`);
    if (!tail.includes("good first issue")) issues.push(`${file} 结尾三件事缺少 good first issue 入口`);
  }

  // ── 开源规范 §8 与版本 ──
  if (!guidelines.includes("求 Star 引导必须醒目")) issues.push("OPEN_SOURCE_GUIDELINES.md §8 缺少醒目的求 Star 要求");
  if (!guidelines.includes("scripts/star-gate.mjs")) issues.push("OPEN_SOURCE_GUIDELINES.md 未登记 scripts/star-gate.mjs 门禁");
  if (!guidelines.includes("v2.14")) issues.push("OPEN_SOURCE_GUIDELINES.md 版本历史缺少 v2.14");

  return issues;
}

/** 读取仓库真实文件并校验。 */
export function checkStarSurface(root) {
  const read = (rel) => {
    const file = join(root, rel);
    if (!existsSync(file)) return "";
    return readFileSync(file, "utf8");
  };
  const readmes = {};
  for (const file of REQUIRED_README_FILES) readmes[file] = read(file);
  const pluginReadmes = {};
  for (const file of REQUIRED_PLUGIN_READMES) pluginReadmes[file] = read(file);
  const listings = {};
  for (const file of REQUIRED_LISTINGS) listings[file] = read(file);
  return validateStarTexts({
    html: read("docs/index.html"),
    siteCss: read("docs/site.css"),
    siteJs: read("docs/site.js"),
    readmes,
    pluginReadmes,
    listings,
    guidelines: read("docs/OPEN_SOURCE_GUIDELINES.md"),
  });
}
