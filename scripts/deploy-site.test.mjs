import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  CLOUDFLARE_PROJECT,
  PREFLIGHT_SCRIPTS,
  REPO_ROOT,
  WRANGLER_PACKAGE,
  buildDeployPlan,
  detectCloudflareTool,
  parseArgs,
  resolveCommandInvocation,
  runPreflight,
  verifyHttps200,
} from "./deploy-site.mjs";

test("deploy-site parses dual-host targets, flags and rejects invalid values", () => {
  const defaults = parseArgs([]);
  assert.equal(defaults.target, "github-pages");
  assert.equal(defaults.project, CLOUDFLARE_PROJECT);
  assert.equal(defaults.dryRun, false);
  assert.equal(defaults.json, false);

  const both = parseArgs([
    "--target",
    "both",
    "--domain",
    "docs.example.com",
    "--pages-domain",
    "mirror.example.com",
    "--dry-run",
    "--json",
  ]);
  assert.equal(both.target, "both");
  assert.equal(both.domain, "docs.example.com");
  assert.equal(both.pagesDomain, "mirror.example.com");
  assert.equal(both.dryRun, true);
  assert.equal(both.json, true);

  const equals = parseArgs(["--target=cloudflare", "--domain=docs.example.com"]);
  assert.equal(equals.target, "cloudflare");
  assert.equal(equals.domain, "docs.example.com");

  assert.throws(() => parseArgs(["--target", "vercel"]), /无效 --target/);
  assert.throws(() => parseArgs(["--unknown"]), /未知参数/);
  assert.throws(() => parseArgs(["--domain", "https://docs.example.com/path"]), /纯域名/);
  assert.throws(() => parseArgs(["--pages-domain", "bad domain"]), /纯域名/);
  assert.throws(
    () => parseArgs(["--target", "both", "--domain", "docs.example.com", "--pages-domain", "docs.example.com"]),
    /不能是同一个域名/,
  );
  assert.throws(() => parseArgs(["--project", "bad name"]), /无效 --project/);
  assert.throws(() => parseArgs(["--target"]), /缺少取值/);
});

test("cloudflare tool red line: always pinned wrangler via npx, never cf CLI", () => {
  assert.equal(WRANGLER_PACKAGE, "wrangler@4.160.0", "wrangler 版本必须固定");
  assert.equal(detectCloudflareTool(REPO_ROOT), "wrangler");
  const work = mkdtempSync(join(tmpdir(), "magpie-cf-tool-"));
  try {
    // 即使没有 wrangler.toml 也不再回退 cf CLI（cf v0.15 没有 pages deploy 子命令）
    assert.equal(detectCloudflareTool(work), "wrangler");
    writeFileSync(join(work, "wrangler.toml"), 'name = "magpie-plugin-pack"\n');
    assert.equal(detectCloudflareTool(work), "wrangler");
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("deploy plan covers GitHub Pages mirror and Cloudflare custom domain", () => {
  const both = buildDeployPlan({
    target: "both",
    project: "magpie-plugin-pack",
    domain: "docs.example.com",
    pagesDomain: "mirror.example.com",
    dir: join(REPO_ROOT, "docs"),
    verifyUrl: "",
    dryRun: true,
    json: true,
    skipVerify: false,
  });
  assert.equal(both.tool, "wrangler+gh");
  assert.equal(both.domain, "docs.example.com");
  assert.equal(both.pagesDomain, "mirror.example.com");
  assert.deepEqual(
    both.commands.map((c) => c.cmd),
    ["npx", "gh"],
  );
  assert.deepEqual(both.commands[0].args, [
    "--yes",
    "wrangler@4.160.0",
    "pages",
    "deploy",
    "docs",
    "--project-name",
    "magpie-plugin-pack",
    "--branch",
    "main",
    "--commit-dirty=true",
  ]);
  assert.deepEqual(both.commands[1].args, ["workflow", "run", "pages.yml", "--repo", "hongmaple0820/magpie-plugin-pack"]);
  assert.match(both.steps.join("\n"), /REST API 幂等绑定/, "自定义域名走工作流 REST API，不伪造 wrangler pages domain add");
  assert.deepEqual(both.urls, ["https://docs.example.com/", "https://mirror.example.com/"]);
  assert.match(both.steps.join("\n"), /CNAME: mirror\.example\.com/);

  const bothDefault = buildDeployPlan({
    target: "both",
    project: "magpie-plugin-pack",
    domain: "docs.example.com",
    pagesDomain: "",
    dir: join(REPO_ROOT, "docs"),
    verifyUrl: "",
    dryRun: true,
    json: false,
    skipVerify: false,
  });
  assert.equal(bothDefault.pagesDomain, null);
  assert.deepEqual(bothDefault.urls, [
    "https://docs.example.com/",
    "https://hongmaple0820.github.io/magpie-plugin-pack/",
  ]);

  const pagesOnly = buildDeployPlan({
    target: "github-pages",
    project: "magpie-plugin-pack",
    domain: "docs.example.com",
    pagesDomain: "",
    dir: join(REPO_ROOT, "docs"),
    verifyUrl: "",
    dryRun: true,
    json: false,
    skipVerify: false,
  });
  assert.equal(pagesOnly.pagesDomain, "docs.example.com");
  assert.deepEqual(
    pagesOnly.commands.map((c) => c.cmd),
    ["gh"],
  );

  const cfOnly = buildDeployPlan({
    target: "cloudflare",
    project: "magpie-plugin-pack",
    domain: "",
    pagesDomain: "",
    dir: join(REPO_ROOT, "docs"),
    verifyUrl: "",
    dryRun: true,
    json: false,
    skipVerify: false,
  });
  assert.equal(cfOnly.tool, "wrangler");
  assert.deepEqual(cfOnly.urls, ["https://magpie-plugin-pack.pages.dev/"]);
  assert.equal(cfOnly.commands.length, 1);
  assert.equal(cfOnly.commands[0].cmd, "npx");
  assert.equal(cfOnly.commands[0].args[0], "--yes");
  assert.equal(cfOnly.commands[0].args[1], "wrangler@4.160.0");
});

test("deploy plan pins wrangler regardless of wrangler config, and binds domains through the workflow", () => {
  const work = mkdtempSync(join(tmpdir(), "magpie-cf-plan-"));
  try {
    mkdirSync(join(work, "docs"), { recursive: true });
    writeFileSync(join(work, "docs", "index.html"), "<!doctype html><title>t</title>");
    writeFileSync(join(work, "wrangler.jsonc"), "{}\n");
    const plan = buildDeployPlan(
      {
        target: "cloudflare",
        project: "magpie-plugin-pack",
        domain: "docs.example.com",
        pagesDomain: "",
        dir: join(work, "docs"),
        verifyUrl: "",
        dryRun: true,
        json: false,
        skipVerify: false,
      },
      work,
    );
    assert.equal(plan.tool, "wrangler");
    assert.equal(plan.commands.length, 1, "wrangler 没有 pages domain add 子命令，域名绑定只交给工作流 REST API");
    assert.deepEqual(plan.commands[0], {
      cmd: "npx",
      args: [
        "--yes",
        "wrangler@4.160.0",
        "pages",
        "deploy",
        "docs",
        "--project-name",
        "magpie-plugin-pack",
        "--branch",
        "main",
        "--commit-dirty=true",
      ],
    });
    assert.ok(!plan.commands.some((c) => c.args.includes("domain")), "脚本不得出现不存在的 pages domain add");
    assert.match(plan.steps.join("\n"), /docs\.example\.com 由 deploy-cloudflare-pages\.yml 经 Cloudflare Pages REST API/);
    assert.throws(
      () =>
        buildDeployPlan({
          target: "cloudflare",
          project: "magpie-plugin-pack",
          domain: "",
          pagesDomain: "",
          dir: join(work, "missing"),
          verifyUrl: "",
          dryRun: true,
          json: false,
          skipVerify: false,
        }),
      /缺少 index\.html/,
    );
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("verifyHttps200 retries until HTTP 200 and fails loudly on persistent errors", async () => {
  let calls = 0;
  const flaky = async () => {
    calls += 1;
    const status = calls === 2 ? 200 : 503;
    return { ok: status === 200, status };
  };
  const ok = await verifyHttps200("https://docs.example.com/", flaky, 3, 0);
  assert.deepEqual(ok, { url: "https://docs.example.com/", status: 200, attempt: 2 });

  await assert.rejects(
    () => verifyHttps200("https://docs.example.com/", async () => ({ ok: false, status: 503 }), 2, 0),
    /HTTP 503/,
  );
  await assert.rejects(
    () =>
      verifyHttps200(
        "https://docs.example.com/",
        async () => {
          throw new Error("fetch failed");
        },
        1,
        0,
      ),
    /fetch failed/,
  );
});

test("resolveCommandInvocation unwraps Windows npm .cmd shims (cf/npx) without shell:true", () => {
  const work = mkdtempSync(join(tmpdir(), "magpie-win-shim-"));
  try {
    const npmDir = join(work, "npm");
    const nodeDir = join(work, "nodejs");
    const binDir = join(work, "bin");
    mkdirSync(join(npmDir, "node_modules", "cf", "bin"), { recursive: true });
    mkdirSync(join(nodeDir, "node_modules", "npm", "bin"), { recursive: true });
    mkdirSync(binDir, { recursive: true });

    const cfEntry = join(npmDir, "node_modules", "cf", "bin", "cf");
    writeFileSync(cfEntry, "// cf cli\n");
    writeFileSync(
      join(npmDir, "cf.cmd"),
      '@ECHO off\n"%_prog%"  "%dp0%\\node_modules\\cf\\bin\\cf" %*\n',
    );

    const npxEntry = join(nodeDir, "node_modules", "npm", "bin", "npx-cli.js");
    writeFileSync(npxEntry, "// npx cli\n");
    writeFileSync(
      join(nodeDir, "npx.cmd"),
      '@ECHO OFF\nSET "NPX_CLI_JS=%~dp0\\node_modules\\npm\\bin\\npx-cli.js"\n"%NODE_EXE%" "%NPX_CLI_JS%" %*\n',
    );

    const ghExe = join(binDir, "gh.exe");
    writeFileSync(ghExe, "MZ");

    const plainBat = join(binDir, "custom.bat");
    writeFileSync(plainBat, "@echo off\r\necho ok\r\n");

    const env = {
      PATH: `${npmDir};${nodeDir};${binDir}`,
      PATHEXT: ".COM;.EXE;.CMD;.BAT",
      ComSpec: "C:\\Windows\\System32\\cmd.exe",
    };

    // 断言在 Linux / macOS runner 上也要能跑：path.win32 会把临时目录拼成
    // \tmp\... 形式，这里把两种分隔符统一成正斜杠再落到真实文件系统。
    const norm = (p) => String(p).replace(/\\/g, "/");
    const winExists = (p) => existsSync(norm(p));
    const winRead = (p, encoding) => readFileSync(norm(p), encoding);
    const win32Opts = (extra = {}) => ({
      platform: "win32",
      env,
      nodeExecPath: "C:\\node\\node.exe",
      existsSync: winExists,
      readFileSync: winRead,
      ...extra,
    });

    const cfInv = resolveCommandInvocation("cf", ["pages", "deploy", "docs"], win32Opts());
    assert.equal(cfInv.file, "C:\\node\\node.exe");
    assert.deepEqual(cfInv.args.map(norm), [norm(cfEntry), "pages", "deploy", "docs"]);

    const npxInv = resolveCommandInvocation("npx", ["wrangler", "pages", "deploy", "docs"], win32Opts());
    assert.equal(npxInv.file, "C:\\node\\node.exe");
    assert.deepEqual(npxInv.args.map(norm), [norm(npxEntry), "wrangler", "pages", "deploy", "docs"]);

    const ghInv = resolveCommandInvocation("gh", ["workflow", "run", "pages.yml"], win32Opts());
    assert.equal(norm(ghInv.file), norm(ghExe));
    assert.deepEqual(ghInv.args, ["workflow", "run", "pages.yml"]);

    const batInv = resolveCommandInvocation("custom", ["--flag", "ok"], win32Opts());
    assert.equal(batInv.file, "C:\\Windows\\System32\\cmd.exe");
    assert.deepEqual(batInv.args.map(norm), ["/d", "/s", "/c", norm(plainBat), "--flag", "ok"]);

    assert.throws(
      () => resolveCommandInvocation("custom", ["a&calc"], win32Opts()),
      /不安全字符/,
    );

    const posixInv = resolveCommandInvocation("cf", ["pages", "deploy", "docs"], {
      platform: "linux",
      env,
    });
    assert.deepEqual(posixInv, { file: "cf", args: ["pages", "deploy", "docs"] });
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("deploy preflight runs docs:sync + site:check in order and aborts the deploy on failure", () => {
  assert.deepEqual(PREFLIGHT_SCRIPTS, [
    "sync-docs.mjs",
    "sync-receipt.mjs",
    "sync-releases.mjs",
    "sync-marketplace.mjs",
    "site-check.mjs",
  ]);
  const calls = [];
  runPreflight("/repo", (file, args, opts) => {
    calls.push({ file, args, cwd: opts.cwd, shell: opts.shell });
  });
  assert.equal(calls.length, 5, "实发前必须先跑完 4 个同步脚本 + 门禁");
  assert.deepEqual(
    calls.map((c) => c.args[0].replace(/\\/g, "/").split("/").pop()),
    [...PREFLIGHT_SCRIPTS],
  );
  for (const c of calls) {
    assert.equal(c.file, process.execPath, "统一用当前 Node 执行，零外部命令依赖");
    assert.equal(c.cwd, "/repo");
    assert.equal(c.shell, false);
  }
  // 任一步失败必须立刻抛出，后续同步 / 门禁不再执行
  const seen = [];
  assert.throws(
    () =>
      runPreflight("/repo", (_file, args) => {
        const name = args[0].split(/[\\/]/).pop();
        seen.push(name);
        if (name === "sync-releases.mjs") throw new Error("sync failed");
      }),
    /sync failed/,
  );
  assert.deepEqual(seen, ["sync-docs.mjs", "sync-receipt.mjs", "sync-releases.mjs"]);
});
