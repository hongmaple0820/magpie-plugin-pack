#!/usr/bin/env node
/**
 * 鹊巢 / 鹊楼 社区脚手架与安全校验 CLI（零外部依赖）：
 *   - 支持生成三类标准社区扩展模板：
 *     1) pet-pack  : 声明式安全宠物皮肤包（pack.json + README.md，通过白名单 SVG 净化）
 *     2) channel   : magpie-nest 渠道适配器骨架（index.mjs + test.mjs + README.md）
 *     3) hud-panel : magpie-hud 扩展面板模板（manifest.json + panel.html + panel.mjs + README.md，零内联脚本/严格 CSP）
 *   - 支持 verify 子命令对任意模板/社区产物执行安全与契约校验。
 *
 * 用法：
 *   node scripts/scaffold.mjs create --type pet-pack|channel|hud-panel --id <slug> [--name <label>] [--author <name>] [--out-dir <dir>] [--json]
 *   node scripts/scaffold.mjs verify --type pet-pack|channel|hud-panel --dir <targetDir> [--json]
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { sanitizePackSvg } from "../plugins/magpie-hud/lib/pet-packs.mjs";

export const SCAFFOLD_TYPES = Object.freeze(["pet-pack", "channel", "hud-panel"]);
const ID_RE = /^[a-z][a-z0-9_-]{1,31}$/;

const FORBIDDEN_CODE_PATTERNS = Object.freeze([
  { id: "eval-call", re: /\beval\s*\(/ },
  { id: "new-function", re: /\bnew\s+Function\s*\(/ },
  { id: "child-process-exec", re: /\bchild_process\b/ },
  { id: "hardcoded-sk-secret", re: /['"]sk-[A-Za-z0-9_-]{20,}['"]/ },
]);

const FORBIDDEN_PANEL_HTML_PATTERNS = Object.freeze([
  { id: "inline-script", re: /<script(?![^>]*\bsrc\s*=)[^>]*>[\s\S]*?<\/script>/i },
  { id: "inline-event-handler", re: /\son[a-z]+\s*=/i },
  { id: "javascript-uri", re: /\bjavascript\s*:/i },
  { id: "remote-script-src", re: /<script[^>]*\bsrc\s*=\s*["'](?:https?:)?\/\//i },
]);

const FORBIDDEN_PANEL_JS_PATTERNS = Object.freeze([
  ...FORBIDDEN_CODE_PATTERNS,
  { id: "unsafe-innerhtml", re: /\.innerHTML\s*=/ },
  { id: "document-write", re: /\bdocument\.write\s*\(/ },
]);

export function toPascalCase(slug) {
  return String(slug || "")
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1).toLowerCase())
    .join("");
}

export function parseScaffoldArgs(argv = []) {
  const args = Array.isArray(argv) ? argv.map(String) : [];
  const opts = {
    command: "",
    type: "",
    id: "",
    name: "",
    desc: "",
    author: "community",
    outDir: "",
    dir: "",
    force: false,
    json: false,
    help: false,
  };

  for (let i = 0; i < args.length; i++) {
    const tok = args[i];
    const nextVal = () => {
      if (i + 1 >= args.length) throw new Error(`参数 ${tok} 缺少取值`);
      return args[++i];
    };
    if (tok === "-h" || tok === "--help") opts.help = true;
    else if (tok === "--json") opts.json = true;
    else if (tok === "--force") opts.force = true;
    else if (tok === "--type" || tok.startsWith("--type=")) opts.type = tok.startsWith("--type=") ? tok.slice(7) : nextVal();
    else if (tok === "--id" || tok.startsWith("--id=")) opts.id = tok.startsWith("--id=") ? tok.slice(5) : nextVal();
    else if (tok === "--name" || tok.startsWith("--name=")) opts.name = tok.startsWith("--name=") ? tok.slice(7) : nextVal();
    else if (tok === "--desc" || tok.startsWith("--desc=")) opts.desc = tok.startsWith("--desc=") ? tok.slice(7) : nextVal();
    else if (tok === "--author" || tok.startsWith("--author=")) opts.author = tok.startsWith("--author=") ? tok.slice(9) : nextVal();
    else if (tok === "--out-dir" || tok.startsWith("--out-dir=")) opts.outDir = tok.startsWith("--out-dir=") ? tok.slice(10) : nextVal();
    else if (tok === "--dir" || tok.startsWith("--dir=")) opts.dir = tok.startsWith("--dir=") ? tok.slice(6) : nextVal();
    else if (!tok.startsWith("-") && !opts.command) opts.command = tok;
    else throw new Error(`未知参数: ${tok}`);
  }
  return opts;
}

function renderPetPackFiles({ id, name, desc, author }) {
  const displayName = name || toPascalCase(id);
  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">',
    '  <defs>',
    '    <linearGradient id="bodyGrad" x1="0%" y1="0%" x2="100%" y2="100%">',
    '      <stop offset="0%" stop-color="#32d583"/>',
    '      <stop offset="100%" stop-color="#0ea5e9"/>',
    '    </linearGradient>',
    '  </defs>',
    '  <g id="magpie-body">',
    '    <ellipse cx="64" cy="72" rx="34" ry="30" fill="url(#bodyGrad)"/>',
    '    <circle cx="52" cy="62" r="5" fill="#0f172a"/>',
    '    <circle cx="76" cy="62" r="5" fill="#0f172a"/>',
    '    <polygon points="64,68 58,76 70,76" fill="#f59e0b"/>',
    '  </g>',
    '</svg>',
  ].join("\n");

  const packJson = {
    id,
    name: displayName,
    desc: desc || `${displayName} 社区声明式宠物皮肤包`,
    author: author || "community",
    version: "1.0.0",
    svg,
  };

  const readme = [
    `# ${displayName} (\`${id}\`)`,
    "",
    "鹊楼（Magpie HUD）零脚本声明式宠物皮肤包。",
    "",
    "## 本地安装",
    "",
    `将本目录复制到 \`~/.magpie-agents/pet-packs/${id}/\`，然后在鹊楼设置页的「小鹊皮肤」中选择即可。`,
    "",
    "## 安全校验",
    "",
    "```bash",
    `node scripts/scaffold.mjs verify --type pet-pack --dir ./${id}`,
    "```",
    "",
  ].join("\n");

  return {
    "pack.json": JSON.stringify(packJson, null, 2) + "\n",
    "README.md": readme,
  };
}

function renderChannelFiles({ id, name, desc, author }) {
  const providerId = id.startsWith("nest-") ? id : `nest-${id}`;
  const exportName = `${toPascalCase(id.replace(/^nest-/, ""))}Plugin`;
  const displayName = name || toPascalCase(id.replace(/^nest-/, ""));

  const indexMjs = `// ${displayName} 渠道适配器模板（magpie-nest 契约，零运行时依赖）
// 作者：${author || "community"}

export const PROVIDER_ID = ${JSON.stringify(providerId)};

export const MODELS = Object.freeze({
  "${id}-default": {
    name: "${displayName} Default",
    limit: { context: 128000, output: 8192 },
  },
});

export async function ${exportName}() {
  return {
    async config(cfg) {
      cfg.provider = cfg.provider || {};
      cfg.provider[PROVIDER_ID] = {
        name: ${JSON.stringify(displayName)},
        api: "https://api.example.invalid/v1",
        models: MODELS,
      };
    },
    auth: {
      provider: PROVIDER_ID,
      methods: [
        { type: "api", label: "Paste session token or API key" },
      ],
      async loader(getAuth, providerCfg) {
        const cred = typeof getAuth === "function" ? await getAuth() : null;
        if (!cred || !cred.access) {
          throw new Error(\`\${PROVIDER_ID}: missing credential (sign in first)\`);
        }
        return {
          baseURL: providerCfg?.api || "https://api.example.invalid/v1",
          async fetch(url, init = {}) {
            const headers = new Headers(init.headers || {});
            headers.set("authorization", \`Bearer \${cred.access}\`);
            return fetch(url, { ...init, headers });
          },
        };
      },
    },
  };
}
`;

  const testMjs = `import test from "node:test";
import assert from "node:assert/strict";
import { PROVIDER_ID, ${exportName} } from "./index.mjs";

test("${providerId} channel adapter satisfies magpie-nest contract", async () => {
  const plugin = await ${exportName}({});
  const cfg = { provider: {} };
  await plugin.config(cfg);

  assert.equal(plugin.auth.provider, PROVIDER_ID);
  assert.ok(Object.keys(cfg.provider[PROVIDER_ID].models).length > 0);
  assert.equal(typeof plugin.auth.loader, "function");

  const loaded = await plugin.auth.loader(async () => ({ access: "mock-token" }), cfg.provider[PROVIDER_ID]);
  assert.equal(typeof loaded.fetch, "function");
});
`;

  const readme = [
    `# ${displayName} Channel Adapter (\`${providerId}\`)`,
    "",
    desc || `magpie-nest 社区渠道适配器模板：导出 \`${exportName}\`。`,
    "",
    "## 运行测试与安全校验",
    "",
    "```bash",
    "node --test ./test.mjs",
    `node scripts/scaffold.mjs verify --type channel --dir ./${id}`,
    "```",
    "",
  ].join("\n");

  return {
    "index.mjs": indexMjs,
    "test.mjs": testMjs,
    "README.md": readme,
  };
}

function renderHudPanelFiles({ id, name, desc, author }) {
  const displayName = name || toPascalCase(id);
  const manifest = {
    schemaVersion: 1,
    id,
    name: displayName,
    desc: desc || `${displayName} 鹊楼扩展面板`,
    author: author || "community",
    version: "1.0.0",
    entry: "panel.html",
    script: "panel.mjs",
    permissions: ["read:state", "read:quotas"],
  };

  const panelHtml = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self'; connect-src http://127.0.0.1:*;" />
  <title>${displayName} · Magpie HUD Panel</title>
</head>
<body>
  <main id="app" data-panel-id="${id}">
    <h1 id="panelTitle">${displayName}</h1>
    <pre id="panelStatus">Loading...</pre>
  </main>
  <script type="module" src="./panel.mjs"></script>
</body>
</html>
`;

  const panelMjs = `// ${displayName} 扩展面板逻辑（仅使用 textContent 安全渲染，禁止 innerHTML 与 eval）
export async function mountPanel(root = document.getElementById("app"), apiBase = "") {
  if (!root) return { ok: false, reason: "missing-root" };
  const statusEl = root.querySelector("#panelStatus");
  if (!statusEl) return { ok: false, reason: "missing-status" };
  try {
    const res = await fetch(\`\${apiBase}/api/state\`);
    if (!res.ok) throw new Error(\`HTTP \${res.status}\`);
    const data = await res.json();
    const count = Array.isArray(data?.sessions) ? data.sessions.length : 0;
    statusEl.textContent = \`Connected · \${count} sessions\`;
    return { ok: true, count };
  } catch (err) {
    statusEl.textContent = \`Offline: \${String(err?.message ?? err)}\`;
    return { ok: false, error: String(err?.message ?? err) };
  }
}

if (typeof document !== "undefined") {
  mountPanel();
}
`;

  const readme = [
    `# ${displayName} HUD Panel (\`${id}\`)`,
    "",
    desc || "鹊楼（Magpie HUD）扩展面板模板，内置严格 CSP 与纯 DOM textContent 渲染约束。",
    "",
    "## 安全校验",
    "",
    "```bash",
    `node scripts/scaffold.mjs verify --type hud-panel --dir ./${id}`,
    "```",
    "",
  ].join("\n");

  return {
    "manifest.json": JSON.stringify(manifest, null, 2) + "\n",
    "panel.html": panelHtml,
    "panel.mjs": panelMjs,
    "README.md": readme,
  };
}

/**
 * 生成指定类型的社区模板。
 */
export function createScaffold({ type, id, name = "", desc = "", author = "community", outDir, force = false } = {}) {
  if (!SCAFFOLD_TYPES.includes(type)) {
    throw new Error(`不支持的模板类型 ${type}（可选: ${SCAFFOLD_TYPES.join(", ")}）`);
  }
  const cleanId = String(id || "").trim().toLowerCase();
  if (!ID_RE.test(cleanId)) {
    throw new Error(`--id 不合法（需小写字母开头，2–32 位字母/数字/连字符/下划线）：${id}`);
  }
  if (!outDir) {
    throw new Error("缺少 --out-dir 输出父目录");
  }
  const targetDir = resolve(outDir, cleanId);
  if (existsSync(targetDir) && !force) {
    throw new Error(`目标目录已存在：${targetDir}（如确认覆写请加 --force）`);
  }

  const files =
    type === "pet-pack"
      ? renderPetPackFiles({ id: cleanId, name, desc, author })
      : type === "channel"
        ? renderChannelFiles({ id: cleanId, name, desc, author })
        : renderHudPanelFiles({ id: cleanId, name, desc, author });

  mkdirSync(targetDir, { recursive: true });
  const written = [];
  for (const [rel, content] of Object.entries(files)) {
    const abs = join(targetDir, rel);
    writeFileSync(abs, content, "utf8");
    written.push(abs);
  }
  return { ok: true, type, id: cleanId, dir: targetDir, files: written };
}

/**
 * 对社区皮肤包、渠道适配器或 HUD 面板执行契约与安全校验。
 */
export async function verifyScaffold({ type, dir } = {}) {
  if (!SCAFFOLD_TYPES.includes(type)) {
    return { ok: false, type, dir, issues: [`不支持的校验类型: ${type}`] };
  }
  if (!dir) {
    return { ok: false, type, dir, issues: ["缺少 --dir 目标目录"] };
  }
  const absDir = resolve(dir);
  const issues = [];
  if (!existsSync(absDir)) {
    return { ok: false, type, dir: absDir, issues: [`目录不存在: ${absDir}`] };
  }

  if (type === "pet-pack") {
    const packFile = join(absDir, "pack.json");
    if (!existsSync(packFile)) {
      issues.push("缺少 pack.json");
    } else {
      try {
        const raw = JSON.parse(readFileSync(packFile, "utf8"));
        if (!ID_RE.test(String(raw?.id || ""))) issues.push("pack.json 的 id 不合法");
        if (!raw?.name || typeof raw.name !== "string") issues.push("pack.json 缺少 name");
        const svgCheck = sanitizePackSvg(raw?.svg);
        if (!svgCheck.ok) {
          issues.push(`SVG 安全校验未通过: ${svgCheck.blocked.join(", ")}`);
        }
      } catch (err) {
        issues.push(`pack.json 解析失败: ${err?.message ?? err}`);
      }
    }
    return { ok: issues.length === 0, type, dir: absDir, issues };
  }

  if (type === "channel") {
    const entryFile = join(absDir, "index.mjs");
    if (!existsSync(entryFile)) {
      issues.push("缺少 index.mjs");
      return { ok: false, type, dir: absDir, issues };
    }
    const src = readFileSync(entryFile, "utf8");
    for (const rule of FORBIDDEN_CODE_PATTERNS) {
      if (rule.re.test(src)) issues.push(`静态安全扫描拦截 (${rule.id})`);
    }
    try {
      const mod = await import(`${pathToFileURL(entryFile).href}?t=${Date.now()}`);
      const factories = Object.entries(mod).filter(([, v]) => typeof v === "function");
      if (factories.length === 0) {
        issues.push("index.mjs 未导出任何渠道插件工厂函数");
      } else {
        const [, factory] = factories[0];
        const plugin = await factory({});
        const cfg = { provider: {} };
        if (typeof plugin?.config !== "function") {
          issues.push("插件对象缺少 config(cfg) 方法");
        } else {
          await plugin.config(cfg);
        }
        const pid = plugin?.auth?.provider || Object.keys(cfg.provider)[0];
        if (!pid) issues.push("缺少 auth.provider 或 cfg.provider 注册");
        const models = Object.keys(cfg.provider?.[pid]?.models || {});
        if (models.length === 0) issues.push("渠道未声明任何静态模型");
        if (typeof plugin?.auth?.loader !== "function") issues.push("缺少 auth.loader 函数");
        if (!Array.isArray(plugin?.auth?.methods) || plugin.auth.methods.length === 0) {
          issues.push("缺少 auth.methods 登录方式声明");
        }
      }
    } catch (err) {
      issues.push(`渠道模块加载或契约执行失败: ${err?.message ?? err}`);
    }
    return { ok: issues.length === 0, type, dir: absDir, issues };
  }

  // hud-panel
  const manifestFile = join(absDir, "manifest.json");
  const htmlFile = join(absDir, "panel.html");
  const jsFile = join(absDir, "panel.mjs");
  if (!existsSync(manifestFile)) issues.push("缺少 manifest.json");
  if (!existsSync(htmlFile)) issues.push("缺少 panel.html");
  if (!existsSync(jsFile)) issues.push("缺少 panel.mjs");

  if (existsSync(manifestFile)) {
    try {
      const mf = JSON.parse(readFileSync(manifestFile, "utf8"));
      if (!ID_RE.test(String(mf?.id || ""))) issues.push("manifest.json 的 id 不合法");
      if (!mf?.name) issues.push("manifest.json 缺少 name");
      if (!mf?.entry) issues.push("manifest.json 缺少 entry");
    } catch (err) {
      issues.push(`manifest.json 解析失败: ${err?.message ?? err}`);
    }
  }
  if (existsSync(htmlFile)) {
    const html = readFileSync(htmlFile, "utf8");
    if (!/Content-Security-Policy/i.test(html)) {
      issues.push("panel.html 缺少 Content-Security-Policy 安全头");
    }
    for (const rule of FORBIDDEN_PANEL_HTML_PATTERNS) {
      if (rule.re.test(html)) issues.push(`panel.html 安全扫描拦截 (${rule.id})`);
    }
  }
  if (existsSync(jsFile)) {
    const js = readFileSync(jsFile, "utf8");
    for (const rule of FORBIDDEN_PANEL_JS_PATTERNS) {
      if (rule.re.test(js)) issues.push(`panel.mjs 安全扫描拦截 (${rule.id})`);
    }
  }
  return { ok: issues.length === 0, type, dir: absDir, issues };
}

export async function runScaffoldCli(argv = process.argv.slice(2)) {
  const opts = parseScaffoldArgs(argv);
  if (opts.help || !opts.command) {
    const text = [
      "鹊巢 / 鹊楼 社区扩展脚手架与安全校验工具 (magpie-plugin-pack)",
      "",
      "用法：",
      "  node scripts/scaffold.mjs create --type pet-pack|channel|hud-panel --id <slug> --out-dir <dir> [--name <label>] [--author <name>] [--json]",
      "  node scripts/scaffold.mjs verify --type pet-pack|channel|hud-panel --dir <targetDir> [--json]",
    ].join("\n");
    return { exitCode: 0, output: text };
  }

  if (opts.command === "create") {
    const res = createScaffold(opts);
    return {
      exitCode: 0,
      result: res,
      output: opts.json
        ? JSON.stringify(res, null, 2)
        : `✓ 已生成 ${res.type} 模板至 ${res.dir}（${res.files.length} 个文件）`,
    };
  }

  if (opts.command === "verify") {
    const res = await verifyScaffold({ type: opts.type, dir: opts.dir });
    return {
      exitCode: res.ok ? 0 : 1,
      result: res,
      output: opts.json
        ? JSON.stringify(res, null, 2)
        : res.ok
          ? `✓ [${res.type}] 安全与契约校验通过: ${res.dir}`
          : `✗ [${res.type}] 校验未通过:\n  - ${res.issues.join("\n  - ")}`,
    };
  }

  throw new Error(`未知子命令: ${opts.command}（支持 create | verify）`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runScaffoldCli(process.argv.slice(2))
    .then((res) => {
      if (res.output) console.log(res.output);
      if (res.exitCode) process.exit(res.exitCode);
    })
    .catch((err) => {
      console.error("✗ scaffold 失败:", err?.message || err);
      process.exit(1);
    });
}
