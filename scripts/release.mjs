/**
 * 鹊巢 / 鹊楼 统一打包、跨平台 Rust 处理与 npm 发版脚本。
 *
 * 用法:
 *   node scripts/release.mjs [选项]
 *
 * 模式 (--mode):
 *   ci     (默认) 本机编验 Windows Rust + 跑全测 → push main & 打推 hud-v<ver> 标签 →
 *          等待 GitHub Actions 编完 4 平台 Rust 二进制并产出完整 .tgz → 交互式授权登录 npm → 发布
 *   local  本机编 Windows Rust + 跑全测 + 本机打包到 dist/ + 交互式授权登录 npm → 发布（仅含本机 OS 的 Rust 二进制）
 *   pack   仅校验、打包到 dist/ 并输出清单，不推送 Git、不发 npm
 *
 * 其他常用选项:
 *   --target all|hud|nest   发布范围（默认 all）
 *   --version <x.y.z>       同步所有 package.json / Cargo.toml 版本号并刷新 lockfile
 *   --dry-run               全流程演练（不执行 git push / git tag / npm publish）
 *   --skip-rust             跳过本机 Rust 重编
 *   --skip-tests            跳过 npm test / check / smoke
 *   --skip-git              ci 模式下跳过 git push / 打标，直接拉取已有 GitHub Release 产物发 npm
 *   --allow-dirty           允许未提交改动时执行 ci/local
 *   --otp <code6>           传递 npm 2FA 一次性验证码
 *   --registry <url>        发布仓库（默认强制 https://registry.npmjs.org/，绕开只读国内镜像）
 */
import { execFileSync, spawnSync } from "node:child_process";
import { createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { Readable } from "node:stream";
import { finished } from "node:stream/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(HERE, "..");
export const DEFAULT_REGISTRY = "https://registry.npmjs.org/";
export const GITHUB_REPO = "hongmaple0820/magpie-plugin-pack";

export const HUD_REQUIRED_TAR_ENTRIES = [
  "package/desktop-rust/WebView2Loader.dll",
  "package/desktop-rust/magpie-hud-native.exe",
  "package/desktop-rust/magpie-hud-native-darwin-arm64",
  "package/desktop-rust/magpie-hud-native-darwin-x64",
  "package/desktop-rust/magpie-hud-native-linux-x64",
];

export function parseArgs(argv = []) {
  const opts = {
    mode: "ci",
    target: "all",
    version: "",
    dryRun: false,
    skipRust: false,
    skipTests: false,
    skipGit: false,
    allowDirty: false,
    otp: "",
    registry: DEFAULT_REGISTRY,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const nextVal = () => {
      if (i + 1 >= argv.length) throw new Error(`参数 ${a} 缺少取值`);
      return argv[++i];
    };
    if (a === "-h" || a === "--help") opts.help = true;
    else if (a === "--mode") opts.mode = nextVal();
    else if (a.startsWith("--mode=")) opts.mode = a.slice(7);
    else if (a === "--target") opts.target = nextVal();
    else if (a.startsWith("--target=")) opts.target = a.slice(9);
    else if (a === "--version") opts.version = nextVal();
    else if (a.startsWith("--version=")) opts.version = a.slice(10);
    else if (a === "--dry-run") opts.dryRun = true;
    else if (a === "--skip-rust") opts.skipRust = true;
    else if (a === "--skip-tests") opts.skipTests = true;
    else if (a === "--skip-git") opts.skipGit = true;
    else if (a === "--allow-dirty") opts.allowDirty = true;
    else if (a === "--otp") opts.otp = nextVal();
    else if (a.startsWith("--otp=")) opts.otp = a.slice(6);
    else if (a === "--registry") opts.registry = nextVal();
    else if (a.startsWith("--registry=")) opts.registry = a.slice(11);
    else throw new Error(`未知参数: ${a}`);
  }

  if (!["ci", "local", "pack"].includes(opts.mode)) {
    throw new Error(`--mode 仅支持 ci | local | pack，收到: ${opts.mode}`);
  }
  if (!["all", "hud", "nest"].includes(opts.target)) {
    throw new Error(`--target 仅支持 all | hud | nest，收到: ${opts.target}`);
  }
  if (opts.version && !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(opts.version.replace(/^v/i, ""))) {
    throw new Error(`版本号不合法（需 semver 如 0.3.1）: ${opts.version}`);
  }
  opts.version = opts.version.replace(/^v/i, "");
  return opts;
}

export function readRepoVersions(root = REPO_ROOT) {
  const readJson = (rel) => JSON.parse(readFileSync(join(root, rel), "utf8"));
  const rootPkg = readJson("package.json");
  const hudPkg = readJson("plugins/magpie-hud/package.json");
  const nestPkg = readJson("plugins/magpie-nest/package.json");
  const cargoToml = readFileSync(join(root, "plugins/magpie-hud/desktop-rust/Cargo.toml"), "utf8");
  const m = /^version\s*=\s*"([^"]+)"/m.exec(cargoToml);
  return {
    root: rootPkg.version,
    hud: hudPkg.version,
    nest: nestPkg.version,
    rust: m ? m[1] : null,
  };
}

export function validateVersionSync(versions, target = "all") {
  const vals = new Set([versions.root]);
  if (target === "all" || target === "hud") {
    vals.add(versions.hud);
    if (versions.rust) vals.add(versions.rust);
  }
  if (target === "all" || target === "nest") {
    vals.add(versions.nest);
  }
  return { ok: vals.size === 1, versions };
}

export function syncRepoVersions(newVersion, root = REPO_ROOT) {
  for (const rel of ["package.json", "plugins/magpie-hud/package.json", "plugins/magpie-nest/package.json"]) {
    const file = join(root, rel);
    const data = JSON.parse(readFileSync(file, "utf8"));
    data.version = newVersion;
    writeFileSync(file, JSON.stringify(data, null, 2) + "\n", "utf8");
  }
  const cargoPath = join(root, "plugins/magpie-hud/desktop-rust/Cargo.toml");
  const cargo = readFileSync(cargoPath, "utf8");
  const nextCargo = cargo.replace(/^(version\s*=\s*)"[^"]+"/m, `$1"${newVersion}"`);
  writeFileSync(cargoPath, nextCargo, "utf8");
  return readRepoVersions(root);
}

export function inspectHudTarballEntries(entries = []) {
  const set = new Set(entries.map((s) => s.trim()).filter(Boolean));
  const present = [];
  const missing = [];
  for (const req of HUD_REQUIRED_TAR_ENTRIES) {
    if (set.has(req)) present.push(req);
    else missing.push(req);
  }
  return {
    okAllPlatforms: missing.length === 0,
    present,
    missing,
  };
}

function listTarEntries(tgzPath) {
  const dir = dirname(tgzPath);
  const name = basename(tgzPath);
  const raw = execFileSync("tar", ["-tzf", name], {
    cwd: dir,
    encoding: "utf8",
    shell: process.platform === "win32",
  });
  return raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
}

function runCmd(cmd, args, { cwd = REPO_ROOT, env = process.env, inherit = true, shell = false, allowFail = false } = {}) {
  const res = spawnSync(cmd, args, {
    cwd,
    env,
    stdio: inherit ? "inherit" : "pipe",
    encoding: "utf8",
    shell,
    windowsHide: !inherit,
  });
  if (res.status !== 0 && !allowFail) {
    const detail = res.stderr ? `\n${String(res.stderr).trim()}` : "";
    throw new Error(`命令执行失败: ${cmd} ${args.join(" ")} (exit=${res.status})${detail}`);
  }
  return res;
}

function npmCmd(args, opts = {}) {
  return runCmd("npm", args, { ...opts, shell: process.platform === "win32" });
}

function stopRepoHudProcess(root = REPO_ROOT) {
  if (process.platform !== "win32") return;
  const targets = [
    join(root, "plugins/magpie-hud/desktop-rust/magpie-hud-native.exe").toLowerCase().replace(/'/g, "''"),
    join(root, "plugins/magpie-hud/desktop-native/magpie-hud-native.exe").toLowerCase().replace(/'/g, "''"),
  ];
  const ps = [
    `$targets = @('${targets.join("','")}')`,
    `$procs = Get-CimInstance Win32_Process -Filter "Name LIKE 'magpie-hud-native%.exe'" -ErrorAction SilentlyContinue`,
    "foreach ($p in $procs) { $ep = [string]$p.ExecutablePath; if ($ep -and ($targets -contains $ep.ToLowerInvariant())) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue } }",
  ].join("; ");
  runCmd("powershell", ["-NoProfile", "-NonInteractive", "-Command", ps], { inherit: false, allowFail: true });
}

function rustEnvWithToolchain(baseEnv = process.env) {
  if (process.platform !== "win32") return baseEnv;
  const home = homedir();
  const extra = [
    join(home, ".cargo", "bin"),
    join(home, ".rustup", "toolchains", "stable-x86_64-pc-windows-gnu", "lib", "rustlib", "x86_64-pc-windows-gnu", "bin", "self-contained"),
  ].filter((p) => existsSync(p));
  if (!extra.length) return baseEnv;
  return { ...baseEnv, PATH: `${extra.join(";")};${baseEnv.PATH || baseEnv.Path || ""}` };
}

function buildWindowsRust(root = REPO_ROOT) {
  const rustDir = join(root, "plugins/magpie-hud/desktop-rust");
  const env = rustEnvWithToolchain(process.env);
  console.log("\n==> [Rust] 运行 cargo test & release 构建...");
  runCmd("cargo", ["test"], { cwd: rustDir, env });
  runCmd("cargo", ["build", "--release"], { cwd: rustDir, env });

  if (process.platform === "win32") {
    const built = join(rustDir, "target", "release", "magpie-hud-native.exe");
    const staged = join(rustDir, "magpie-hud-native.exe");
    stopRepoHudProcess(root);
    runCmd("powershell", ["-NoProfile", "-Command", `Start-Sleep -Milliseconds 250; Copy-Item -Force '${built.replace(/'/g, "''")}' '${staged.replace(/'/g, "''")}'`], { inherit: false });
    console.log("==> [Rust] 运行 --selftest-chrome 无边框自检...");
    runCmd(staged, ["--selftest-chrome"], { cwd: rustDir, env });
  }
}

function runTestSuites(root = REPO_ROOT, target = "all") {
  const env = { ...process.env, MAGPIE_HUD_INTEL_OFFLINE: "1", MAGPIE_HUD_OFFLINE: "1" };
  console.log("\n==> [Test] 运行插件全量单元测试...");
  npmCmd(["test"], { cwd: root, env });
  if (target === "all" || target === "nest") {
    console.log("\n==> [Smoke] 运行 magpie-nest 27 渠道离线巡检...");
    npmCmd(["run", "smoke:nest"], { cwd: root, env });
  }
  if (target === "all" || target === "hud") {
    console.log("\n==> [Check] 运行 magpie-hud 诚实性与独立解包检查...");
    npmCmd(["--workspace=plugins/magpie-hud", "run", "check"], { cwd: root, env });
  }
}

function packWorkspace(pluginSubdir, distDir) {
  mkdirSync(distDir, { recursive: true });
  const res = npmCmd(["pack", "--json", "--pack-destination", distDir], { cwd: pluginSubdir, inherit: false });
  const info = JSON.parse(res.stdout || "[]")[0];
  if (!info?.filename) throw new Error(`npm pack 未返回 tarball 文件名: ${pluginSubdir}`);
  return join(distDir, info.filename);
}

async function downloadFile(url, destPath) {
  const res = await fetch(url, {
    headers: { "user-agent": "magpie-release-script/1.0" },
    redirect: "follow",
  });
  if (!res.ok || !res.body) throw new Error(`下载失败 (${res.status}): ${url}`);
  const fileStream = createWriteStream(destPath);
  await finished(Readable.fromWeb(res.body).pipe(fileStream));
}

async function waitForCiReleaseTarball(tag, version, distDir) {
  const expectedAsset = `magpie-hud-${version}.tgz`;
  const destPath = join(distDir, expectedAsset);
  const ghCheck = runCmd("gh", ["--version"], { inherit: false, allowFail: true });
  if (ghCheck.status === 0) {
    console.log(`==> [CI] 监听标签 ${tag} 的 hud-native.yml 构建流程（可能需要数分钟编译三平台 Rust）...`);
    // 给 GitHub 2 秒创建 workflow run
    await new Promise((r) => setTimeout(r, 3000));
    const listRes = runCmd(
      "gh",
      ["run", "list", "--workflow=hud-native.yml", "--limit=5", "--json", "databaseId,headBranch,status,conclusion,url"],
      { inherit: false, allowFail: true },
    );
    if (listRes.status === 0 && listRes.stdout) {
      try {
        const runs = JSON.parse(listRes.stdout);
        const match = runs.find((r) => r.headBranch === tag) || runs[0];
        if (match?.databaseId) {
          console.log(`==> [CI] 跟踪 Workflow Run #${match.databaseId}: ${match.url}`);
          runCmd("gh", ["run", "watch", String(match.databaseId), "--exit-status"]);
        }
      } catch { /* fallback to polling release API */ }
    }
  }

  console.log(`==> [CI] 检查 GitHub Release ${tag} 产物 ${expectedAsset}...`);
  const deadline = Date.now() + 20 * 60_000;
  while (Date.now() < deadline) {
    const apiRes = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases/tags/${encodeURIComponent(tag)}`, {
      headers: { "accept": "application/vnd.github+json", "user-agent": "magpie-release-script/1.0" },
    });
    if (apiRes.ok) {
      const rel = await apiRes.json();
      const asset = (rel.assets || []).find((a) => a.name === expectedAsset);
      if (asset?.browser_download_url) {
        mkdirSync(distDir, { recursive: true });
        rmSync(destPath, { force: true });
        console.log(`==> [CI] 正在下载 ${asset.name} (${asset.size} 字节)...`);
        await downloadFile(asset.browser_download_url, destPath);
        return destPath;
      }
    }
    console.log("  等待 Release 产物就绪（15 秒后重试）...");
    await new Promise((r) => setTimeout(r, 15_000));
  }
  throw new Error(`等待 GitHub Release ${tag} 产物 ${expectedAsset} 超时。可稍后加 --skip-git 重跑完成 npm 发布。`);
}

function ensureNpmAuth(registry) {
  console.log(`\n==> [npm] 检查 ${registry} 登录态（强制绕开本地只读镜像）...`);
  const check = npmCmd(["whoami", `--registry=${registry}`], { inherit: false, allowFail: true });
  if (check.status === 0 && check.stdout?.trim()) {
    console.log(`✓ 已授权 npm 账号: ${check.stdout.trim()}`);
    return check.stdout.trim();
  }
  console.log("当前未登录 npmjs，请按提示完成授权登录（支持浏览器/Token）：");
  npmCmd(["login", `--registry=${registry}`], { inherit: true });
  const verify = npmCmd(["whoami", `--registry=${registry}`], { inherit: false });
  const user = String(verify.stdout || "").trim();
  console.log(`✓ npm 授权成功: ${user}`);
  return user;
}

async function isAlreadyOnNpm(pkgName, version, registry) {
  try {
    const base = registry.replace(/\/+$/, "");
    const res = await fetch(`${base}/${encodeURIComponent(pkgName)}/${encodeURIComponent(version)}`);
    return res.status === 200;
  } catch {
    return false;
  }
}

async function publishTarball(pkgName, version, tgzPath, opts) {
  if (await isAlreadyOnNpm(pkgName, version, opts.registry)) {
    console.log(`- 跳过 ${pkgName}@${version}：npmjs 上已存在该版本`);
    return { published: false, skipped: true };
  }
  const args = ["publish", tgzPath, "--access", "public", `--registry=${opts.registry}`];
  if (opts.otp) args.push(`--otp=${opts.otp}`);
  if (opts.dryRun) {
    console.log(`[dry-run] 将执行: npm ${args.join(" ")}`);
    return { published: false, dryRun: true };
  }
  console.log(`==> [npm] 发布 ${pkgName}@${version} (${basename(tgzPath)})...`);
  npmCmd(args, { inherit: true });
  console.log(`✓ 已发布 https://www.npmjs.com/package/${pkgName}`);
  return { published: true };
}

function printHelp() {
  console.log(`
鹊巢 / 鹊楼 统一打包与 npm 发版工具

用法:
  node scripts/release.mjs [选项]
  .\\release.ps1 [-Mode ci|local|pack] [-Target all|hud|nest] [-Version x.y.z] [-DryRun]

模式 (--mode):
  ci     (默认) 推送 main + hud-v<ver> 标签触发 GitHub Actions 编全平台 Rust → 拉回 4 平台 .tgz → 授权登录 npm → 发布
  local  本机编 Windows Rust + 打包 dist/*.tgz → 授权登录 npm → 发布（仅含本机 OS 的 Rust 二进制）
  pack   仅做版本/Rust/测试校验与打包到 dist/，不推送 Git、不发 npm

常用选项:
  --target all|hud|nest   发布范围 (默认 all)
  --version <x.y.z>       同步所有包与 Cargo.toml 版本并刷新 lockfile
  --dry-run               演练模式（不 push / 不打标 / 不 publish）
  --skip-rust             跳过本机 Rust 重编（直接用现有 exe）
  --skip-tests            跳过测试套件
  --skip-git              ci 模式跳过 push/打标，直接下载已有 Release 产物发 npm
  --allow-dirty           允许未提交改动
  --otp <code6>           npm 2FA 验证码
  --registry <url>        覆盖 registry (默认 ${DEFAULT_REGISTRY})
`.trim());
}

export async function runRelease(argv = process.argv.slice(2), root = REPO_ROOT) {
  const opts = parseArgs(argv);
  if (opts.help) {
    printHelp();
    return { ok: true, help: true };
  }

  let versions = readRepoVersions(root);
  if (opts.version) {
    console.log(`==> [Version] 同步版本至 ${opts.version}...`);
    versions = syncRepoVersions(opts.version, root);
    if (!opts.dryRun) {
      npmCmd(["install", "--package-lock-only", "--no-audit", "--no-fund"], { cwd: root });
    }
  }

  const syncCheck = validateVersionSync(versions, opts.target);
  if (!syncCheck.ok) {
    throw new Error(
      `版本号不一致：root=${versions.root}, hud=${versions.hud}, rust=${versions.rust}, nest=${versions.nest}。请先统一版本或传 --version <x.y.z>`,
    );
  }
  const version = opts.target === "nest" ? versions.nest : versions.hud;
  console.log(`=== 准备发版 [${opts.mode}] target=${opts.target} version=${version}${opts.dryRun ? " (DRY-RUN)" : ""} ===`);

  if (opts.mode !== "pack" && !opts.allowDirty && !opts.skipGit && !opts.dryRun) {
    const st = runCmd("git", ["status", "--porcelain"], { cwd: root, inherit: false });
    if (st.stdout.trim()) {
      throw new Error("当前工作区有未提交改动，请先 git commit（或传 --allow-dirty / 使用 --mode pack）");
    }
  }

  // 1. 本机 Rust 编验（Windows / 本机）
  if (!opts.skipRust && (opts.target === "all" || opts.target === "hud")) {
    buildWindowsRust(root);
  }

  // 2. 全量测试与打包契约检查
  if (!opts.skipTests) {
    runTestSuites(root, opts.target);
  }

  const distDir = join(root, "dist");
  mkdirSync(distDir, { recursive: true });
  const tarballs = {};

  // 3. 打包 magpie-nest（纯 JS + wasm，单平台即可全平台通用）
  if (opts.target === "all" || opts.target === "nest") {
    tarballs.nest = packWorkspace(join(root, "plugins/magpie-nest"), distDir);
    console.log(`✓ 已打包 magpie-nest -> ${tarballs.nest}`);
  }

  // 4. 处理 magpie-hud（含 Rust 原生二进制）
  if (opts.target === "all" || opts.target === "hud") {
    const hudTag = `hud-v${version}`;
    if (opts.mode === "ci") {
      if (!opts.skipGit) {
        const tagExists = runCmd("git", ["rev-parse", "--verify", "--quiet", `refs/tags/${hudTag}`], {
          cwd: root,
          inherit: false,
          allowFail: true,
        }).status === 0;
        if (opts.dryRun) {
          console.log(`[dry-run] 将执行 git push origin main${tagExists ? "" : ` && git tag ${hudTag}`} && git push origin ${hudTag}`);
          tarballs.hud = packWorkspace(join(root, "plugins/magpie-hud"), distDir);
        } else {
          console.log("\n==> [Git] 推送 main 分支与发布标签触发 CI 四平台 Rust 编译...");
          runCmd("git", ["push", "origin", "main"], { cwd: root });
          if (!tagExists) runCmd("git", ["tag", hudTag], { cwd: root });
          runCmd("git", ["push", "origin", hudTag], { cwd: root });
          tarballs.hud = await waitForCiReleaseTarball(hudTag, version, distDir);
        }
      } else {
        tarballs.hud = await waitForCiReleaseTarball(hudTag, version, distDir);
      }
    } else {
      tarballs.hud = packWorkspace(join(root, "plugins/magpie-hud"), distDir);
    }

    const binCheck = inspectHudTarballEntries(listTarEntries(tarballs.hud));
    console.log(`==> [Rust Tarball Check] ${basename(tarballs.hud)}: 含 ${binCheck.present.length}/${HUD_REQUIRED_TAR_ENTRIES.length} 项跨平台 Rust 资产`);
    if (binCheck.missing.length) {
      console.warn(`  ⚠️ 当前包缺少其他平台 Rust 二进制（预期，仅限本地/Windows 使用）：\n    - ${binCheck.missing.join("\n    - ")}`);
      if (opts.mode === "ci" && !opts.dryRun) {
        throw new Error("CI 产物未包含全部 4 平台 Rust 二进制，拒绝发布到 npm！");
      }
    } else {
      console.log("✓ 已包含 Windows / macOS (arm64+x64) / Linux 全部原生 Rust 二进制！");
    }
  }

  // 5. 发布到 npm（仅 ci / local 模式）
  if (opts.mode !== "pack") {
    if (!opts.dryRun) {
      ensureNpmAuth(opts.registry);
    } else {
      console.log(`\n[dry-run] 发布时将强制使用 ${opts.registry} 并校验 npm 登录授权`);
    }
    if (tarballs.nest) {
      await publishTarball("magpie-nest", versions.nest, tarballs.nest, opts);
    }
    if (tarballs.hud) {
      await publishTarball("magpie-hud", versions.hud, tarballs.hud, opts);
    }
  }

  console.log("\n=== 发版流程结束 ===");
  return { ok: true, mode: opts.mode, target: opts.target, version, tarballs };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runRelease().catch((err) => {
    console.error("\n✗ 发版中断:", err?.message || err);
    process.exit(1);
  });
}
