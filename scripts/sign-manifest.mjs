#!/usr/bin/env node
/**
 * Ed25519 发布清单签名与校验 CLI（零外部依赖，复用 plugins/magpie-hud/lib/updater-verify.mjs）。
 *
 * 子命令：
 *   keygen  生成 Ed25519 公私钥对（PKCS8 私钥 + SPKI 公钥）
 *   sign    扫描产物目录生成 release-manifest.json 并使用私钥签名（未提供私钥且带 --allow-unsigned 时写未签名清单）
 *   verify  校验清单的 Ed25519 签名（若提供公钥或 --require-signature）及目录下全部文件 SHA-256 / 尺寸
 *
 * 示例：
 *   node scripts/sign-manifest.mjs keygen --out-private ./release.key --out-public ./release.pub
 *   node scripts/sign-manifest.mjs sign --dir ./release-assets --version 0.5.1 --key-env MAGPIE_RELEASE_ED25519_PRIVATE_KEY
 *   node scripts/sign-manifest.mjs verify --manifest ./release-assets/release-manifest.json --dir ./release-assets --pubkey-env MAGPIE_RELEASE_ED25519_PUBLIC_KEY
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  RELEASE_MANIFEST_FILENAME,
  buildReleaseManifest,
  generateEd25519KeyPair,
  resolvePinnedReleasePublicKeys,
  signManifest,
  verifyReleaseManifestFiles,
} from "../plugins/magpie-hud/lib/updater-verify.mjs";

export function parseSignManifestArgs(argv = []) {
  const args = Array.isArray(argv) ? argv.map(String) : [];
  const opts = {
    command: "",
    dir: "",
    out: "",
    manifest: "",
    version: "",
    base: "",
    notes: "",
    minSupported: "0.4.0",
    key: "",
    keyFile: "",
    keyEnv: "MAGPIE_RELEASE_ED25519_PRIVATE_KEY",
    pubkey: "",
    pubkeyFile: "",
    pubkeyEnv: "MAGPIE_RELEASE_ED25519_PUBLIC_KEY",
    outPrivate: "",
    outPublic: "",
    exclude: [],
    allowUnsigned: false,
    requireSignature: false,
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
    else if (tok === "--allow-unsigned") opts.allowUnsigned = true;
    else if (tok === "--require-signature") opts.requireSignature = true;
    else if (tok === "--dir" || tok.startsWith("--dir=")) opts.dir = tok.startsWith("--dir=") ? tok.slice(6) : nextVal();
    else if (tok === "--out" || tok.startsWith("--out=")) opts.out = tok.startsWith("--out=") ? tok.slice(6) : nextVal();
    else if (tok === "--manifest" || tok.startsWith("--manifest=")) opts.manifest = tok.startsWith("--manifest=") ? tok.slice(11) : nextVal();
    else if (tok === "--version" || tok.startsWith("--version=")) opts.version = (tok.startsWith("--version=") ? tok.slice(10) : nextVal()).replace(/^v/i, "");
    else if (tok === "--base" || tok.startsWith("--base=")) opts.base = tok.startsWith("--base=") ? tok.slice(7) : nextVal();
    else if (tok === "--notes" || tok.startsWith("--notes=")) opts.notes = tok.startsWith("--notes=") ? tok.slice(8) : nextVal();
    else if (tok === "--min-supported" || tok.startsWith("--min-supported=")) opts.minSupported = tok.startsWith("--min-supported=") ? tok.slice(16) : nextVal();
    else if (tok === "--key" || tok.startsWith("--key=")) opts.key = tok.startsWith("--key=") ? tok.slice(6) : nextVal();
    else if (tok === "--key-file" || tok.startsWith("--key-file=")) opts.keyFile = tok.startsWith("--key-file=") ? tok.slice(11) : nextVal();
    else if (tok === "--key-env" || tok.startsWith("--key-env=")) opts.keyEnv = tok.startsWith("--key-env=") ? tok.slice(10) : nextVal();
    else if (tok === "--pubkey" || tok.startsWith("--pubkey=")) opts.pubkey = tok.startsWith("--pubkey=") ? tok.slice(9) : nextVal();
    else if (tok === "--pubkey-file" || tok.startsWith("--pubkey-file=")) opts.pubkeyFile = tok.startsWith("--pubkey-file=") ? tok.slice(14) : nextVal();
    else if (tok === "--pubkey-env" || tok.startsWith("--pubkey-env=")) opts.pubkeyEnv = tok.startsWith("--pubkey-env=") ? tok.slice(13) : nextVal();
    else if (tok === "--out-private" || tok.startsWith("--out-private=")) opts.outPrivate = tok.startsWith("--out-private=") ? tok.slice(14) : nextVal();
    else if (tok === "--out-public" || tok.startsWith("--out-public=")) opts.outPublic = tok.startsWith("--out-public=") ? tok.slice(13) : nextVal();
    else if (tok === "--exclude" || tok.startsWith("--exclude=")) {
      const raw = tok.startsWith("--exclude=") ? tok.slice(10) : nextVal();
      opts.exclude.push(...raw.split(",").map((s) => s.trim()).filter(Boolean));
    } else if (!tok.startsWith("-") && !opts.command) {
      opts.command = tok;
    } else {
      throw new Error(`未知参数: ${tok}`);
    }
  }
  return opts;
}

export function resolvePrivateKeyInput({ key = "", keyFile = "", keyEnv = "MAGPIE_RELEASE_ED25519_PRIVATE_KEY", env = process.env } = {}) {
  if (key && String(key).trim()) return String(key).trim();
  if (keyFile) {
    const abs = resolve(keyFile);
    if (!existsSync(abs)) throw new Error(`找不到私钥文件: ${abs}`);
    return readFileSync(abs, "utf8").trim();
  }
  if (keyEnv && env?.[keyEnv] && String(env[keyEnv]).trim()) {
    return String(env[keyEnv]).trim();
  }
  return "";
}

export function generateAndSignDirectoryManifest({
  dir,
  version,
  outPath = "",
  base = "",
  notes = "",
  minSupported = "0.4.0",
  privateKey = "",
  exclude = [],
  allowUnsigned = false,
} = {}) {
  if (!dir) throw new Error("缺少 --dir 产物目录");
  const absDir = resolve(dir);
  const manifest = buildReleaseManifest({
    dir: absDir,
    version: version || "0.0.0",
    base,
    notes,
    minSupported,
    exclude,
  });
  if (manifest.files.length === 0) {
    throw new Error(`目录 ${absDir} 中未找到任何可签名的发行资产`);
  }

  let finalManifest = manifest;
  let signed = false;
  if (privateKey) {
    finalManifest = signManifest(manifest, privateKey);
    signed = true;
  } else if (!allowUnsigned) {
    throw new Error("未提供 Ed25519 私钥（可传 --key / --key-file / 环境变量 MAGPIE_RELEASE_ED25519_PRIVATE_KEY，或显式传 --allow-unsigned）");
  }

  const targetOut = resolve(outPath || join(absDir, RELEASE_MANIFEST_FILENAME));
  mkdirSync(dirname(targetOut), { recursive: true });
  writeFileSync(targetOut, JSON.stringify(finalManifest, null, 2) + "\n", "utf8");
  return {
    ok: true,
    signed,
    path: targetOut,
    fileCount: finalManifest.files.length,
    keyFingerprint: finalManifest.keyFingerprint ?? null,
    manifest: finalManifest,
  };
}

export function verifyManifestCommand({
  manifestPath,
  dir = "",
  pubkey = "",
  pubkeyFile = "",
  pubkeyEnv = "MAGPIE_RELEASE_ED25519_PUBLIC_KEY",
  requireSignature = false,
  env = process.env,
} = {}) {
  if (!manifestPath) throw new Error("缺少 --manifest 清单路径");
  const absManifest = resolve(manifestPath);
  if (!existsSync(absManifest)) {
    return { ok: false, reason: "manifest-not-found", path: absManifest };
  }
  const parsed = JSON.parse(readFileSync(absManifest, "utf8"));
  const extraKeys = [];
  if (pubkey) extraKeys.push(pubkey);
  if (pubkeyFile) {
    const absPub = resolve(pubkeyFile);
    if (!existsSync(absPub)) throw new Error(`找不到公钥文件: ${absPub}`);
    extraKeys.push(readFileSync(absPub, "utf8"));
  }
  if (pubkeyEnv && env?.[pubkeyEnv]) {
    extraKeys.push(env[pubkeyEnv]);
  }
  const hasExplicitKey = Boolean(extraKeys.length > 0 || env?.MAGPIE_HUD_RELEASE_PUBKEYS || env?.MAGPIE_HUD_RELEASE_PUBKEY_FILE);
  const hasManifestSig = typeof parsed?.signature === "string" && parsed.signature.trim().length > 0;
  const pinnedKeys = (requireSignature || hasExplicitKey || hasManifestSig)
    ? resolvePinnedReleasePublicKeys(env, extraKeys)
    : [];
  const res = verifyReleaseManifestFiles({
    manifest: parsed,
    dir: dir ? resolve(dir) : dirname(absManifest),
    pinnedPublicKeys: pinnedKeys,
    requireSignature,
  });
  return { ...res, path: absManifest, version: parsed?.version ?? null };
}

export function runSignManifestCli(argv = process.argv.slice(2), env = process.env) {
  const opts = parseSignManifestArgs(argv);
  if (opts.help || !opts.command) {
    const helpText = [
      "Ed25519 发布清单签验工具 (magpie-plugin-pack)",
      "",
      "用法:",
      "  node scripts/sign-manifest.mjs keygen [--out-private <file>] [--out-public <file>] [--json]",
      "  node scripts/sign-manifest.mjs sign --dir <dir> --version <ver> [--out <file>] [--key-env <ENV>] [--allow-unsigned]",
      "  node scripts/sign-manifest.mjs verify --manifest <file> [--dir <dir>] [--pubkey-env <ENV>] [--require-signature]",
    ].join("\n");
    return { exitCode: 0, output: helpText };
  }

  if (opts.command === "keygen") {
    const kp = generateEd25519KeyPair();
    if (opts.outPrivate) {
      const p = resolve(opts.outPrivate);
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, kp.privateKeyPem, { encoding: "utf8", mode: 0o600 });
    }
    if (opts.outPublic) {
      const p = resolve(opts.outPublic);
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, kp.publicKeyPem, "utf8");
    }
    const summary = {
      ok: true,
      algorithm: kp.algorithm,
      fingerprint: kp.fingerprint,
      publicKeyBase64: kp.publicKeyBase64,
      ...(opts.outPrivate ? { privateKeyPath: resolve(opts.outPrivate) } : { privateKeyPem: kp.privateKeyPem }),
      ...(opts.outPublic ? { publicKeyPath: resolve(opts.outPublic) } : { publicKeyPem: kp.publicKeyPem }),
    };
    return {
      exitCode: 0,
      result: summary,
      output: opts.json
        ? JSON.stringify(summary, null, 2)
        : `✓ 已生成 Ed25519 密钥对 (fingerprint=${kp.fingerprint})\nSPKI Base64: ${kp.publicKeyBase64}`,
    };
  }

  if (opts.command === "sign") {
    const priv = resolvePrivateKeyInput({
      key: opts.key,
      keyFile: opts.keyFile,
      keyEnv: opts.keyEnv,
      env,
    });
    const res = generateAndSignDirectoryManifest({
      dir: opts.dir,
      version: opts.version,
      outPath: opts.out,
      base: opts.base,
      notes: opts.notes,
      minSupported: opts.minSupported,
      privateKey: priv,
      exclude: opts.exclude,
      allowUnsigned: opts.allowUnsigned,
    });
    return {
      exitCode: 0,
      result: res,
      output: opts.json
        ? JSON.stringify({ ok: res.ok, signed: res.signed, path: res.path, fileCount: res.fileCount, keyFingerprint: res.keyFingerprint }, null, 2)
        : `✓ [Manifest] ${res.path} (${res.fileCount} files, signed=${res.signed}${res.keyFingerprint ? `, fp=${res.keyFingerprint}` : ""})`,
    };
  }

  if (opts.command === "verify") {
    const res = verifyManifestCommand({
      manifestPath: opts.manifest,
      dir: opts.dir,
      pubkey: opts.pubkey,
      pubkeyFile: opts.pubkeyFile,
      pubkeyEnv: opts.pubkeyEnv,
      requireSignature: opts.requireSignature,
      env,
    });
    return {
      exitCode: res.ok ? 0 : 1,
      result: res,
      output: opts.json
        ? JSON.stringify(res, null, 2)
        : res.ok
          ? `✓ [Verify] ${res.path} 校验通过 (${res.checkedFiles} files, signatureChecked=${res.signatureChecked}, signatureOk=${res.signatureOk})`
          : `✗ [Verify] ${res.path} 校验失败 (${res.reason})`,
    };
  }

  throw new Error(`未知子命令: ${opts.command}（支持 keygen | sign | verify）`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const res = runSignManifestCli(process.argv.slice(2), process.env);
    if (res.output) console.log(res.output);
    if (res.exitCode) process.exit(res.exitCode);
  } catch (err) {
    console.error("✗ sign-manifest 失败:", err?.message || err);
    process.exit(1);
  }
}
