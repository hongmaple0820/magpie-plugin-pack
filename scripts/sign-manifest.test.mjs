import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { runSignManifestCli } from "./sign-manifest.mjs";
import { packOfflineBundles } from "./pack-offline.mjs";
import { writeSignedReleaseManifest } from "./build-standalone.mjs";
import { REQUIRED_RELEASE_ASSETS, verifyGithubReleaseAssets } from "./release.mjs";
import {
  buildReleaseManifest,
  generateEd25519KeyPair,
  signManifest,
  verifyManifestSignature,
  verifyReleaseManifestFiles,
} from "../plugins/magpie-hud/lib/updater-verify.mjs";

test("sign-manifest CLI: keygen -> sign -> verify -> tamper rejection", () => {
  const work = mkdtempSync(join(tmpdir(), "magpie-sign-cli-"));
  const distDir = join(work, "dist");
  const privFile = join(work, "release.key");
  const pubFile = join(work, "release.pub");
  try {
    mkdirSync(distDir, { recursive: true });
    writeFileSync(join(distDir, "magpie-hud-native.exe"), "MZ-binary-payload-1234567890");
    writeFileSync(join(distDir, "WebView2Loader.dll"), "MZ-dll-payload-0987654321");

    const kg = runSignManifestCli(["keygen", "--out-private", privFile, "--out-public", pubFile, "--json"]);
    assert.equal(kg.exitCode, 0);
    assert.ok(existsSync(privFile));
    assert.ok(existsSync(pubFile));
    assert.ok(kg.result.fingerprint.length === 16);

    // 签名失败门禁：不传私钥且不传 --allow-unsigned 必须抛错
    assert.throws(
      () => runSignManifestCli(["sign", "--dir", distDir, "--version", "0.5.2"], {}),
      /未提供 Ed25519 私钥/,
    );

    // 使用私钥文件签名
    const signed = runSignManifestCli([
      "sign",
      "--dir", distDir,
      "--version", "0.5.2",
      "--key-file", privFile,
      "--json",
    ]);
    assert.equal(signed.exitCode, 0);
    assert.equal(signed.result.signed, true);
    assert.equal(signed.result.fileCount, 2);

    const manifestPath = signed.result.path;
    assert.ok(existsSync(manifestPath));

    // 使用公钥文件校验通过
    const okVerify = runSignManifestCli([
      "verify",
      "--manifest", manifestPath,
      "--dir", distDir,
      "--pubkey-file", pubFile,
      "--require-signature",
      "--json",
    ]);
    assert.equal(okVerify.exitCode, 0);
    assert.equal(okVerify.result.ok, true);
    assert.equal(okVerify.result.signatureOk, true);
    assert.equal(okVerify.result.checkedFiles, 2);

    // 篡改任一文件 -> 校验失败
    writeFileSync(join(distDir, "WebView2Loader.dll"), "TAMPERED-DLL-BYTES");
    const badFile = runSignManifestCli([
      "verify",
      "--manifest", manifestPath,
      "--dir", distDir,
      "--pubkey-file", pubFile,
      "--require-signature",
      "--json",
    ]);
    assert.equal(badFile.exitCode, 1);
    assert.equal(badFile.result.ok, false);
    assert.equal(badFile.result.mismatched[0].reason, "sha256-mismatch");

    // 换一把错误公钥 -> 验签失败
    const wrongKp = generateEd25519KeyPair();
    const wrongKey = runSignManifestCli([
      "verify",
      "--manifest", manifestPath,
      "--dir", distDir,
      "--pubkey", wrongKp.publicKeyBase64,
      "--require-signature",
      "--json",
    ]);
    assert.equal(wrongKey.exitCode, 1);
    assert.equal(wrongKey.result.signatureOk, false);
    assert.equal(wrongKey.result.reason, "signature-mismatch");
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("packOfflineBundles embeds signed OFFLINE-MANIFEST.json and emits signed release-manifest.json", async () => {
  const work = mkdtempSync(join(tmpdir(), "magpie-offline-ed25519-"));
  const binDir = join(work, "bins");
  const outDir = join(work, "out");
  const kp = generateEd25519KeyPair();
  try {
    mkdirSync(binDir, { recursive: true });
    writeFileSync(join(binDir, "magpie-hud-native-linux-x64"), "\x7fELF-mock-linux-x64-payload");

    const res = await packOfflineBundles({
      binariesDir: binDir,
      outDir,
      platforms: ["linux-x64"],
      keepTarballs: true,
      signingKey: kp.privateKeyPem,
    });
    assert.equal(res.ok, true);
    assert.equal(res.manifest.signed, true);
    assert.equal(res.manifest.keyFingerprint, kp.fingerprint);
    assert.ok(existsSync(res.manifest.path));

    const parsed = JSON.parse(readFileSync(res.manifest.path, "utf8"));
    const check = verifyReleaseManifestFiles({
      manifest: parsed,
      dir: outDir,
      pinnedPublicKeys: [kp.publicKeyBase64],
      requireSignature: true,
    });
    assert.equal(check.ok, true);
    assert.equal(check.signatureOk, true);
    assert.ok(check.checkedFiles >= 3, "manifest should cover bundle + nest/hud tarballs");

    const sumsText = readFileSync(res.sums.path, "utf8");
    assert.ok(!sumsText.includes("release-manifest.json"), "SHA256SUMS.txt should exclude release-manifest*.json");

    // 验证离线包内嵌 OFFLINE-MANIFEST.json 且签名合法
    const tgzPath = res.bundles[0].path;
    const extractDir = join(work, "extracted");
    mkdirSync(extractDir, { recursive: true });
    execFileSync("tar", ["-xzf", basename(tgzPath), "-C", extractDir], {
      cwd: dirname(tgzPath),
      shell: process.platform === "win32",
    });
    const innerRoot = join(extractDir, `magpie-plugin-pack-v${res.version}-linux-x64`);
    const innerManifestPath = join(innerRoot, "OFFLINE-MANIFEST.json");
    assert.ok(existsSync(innerManifestPath), "OFFLINE-MANIFEST.json must be inside bundle");
    const innerManifest = JSON.parse(readFileSync(innerManifestPath, "utf8"));
    const innerCheck = verifyReleaseManifestFiles({
      manifest: innerManifest,
      dir: innerRoot,
      pinnedPublicKeys: [kp.publicKeyBase64],
      requireSignature: true,
    });
    assert.equal(innerCheck.ok, true);
    assert.equal(innerCheck.signatureOk, true);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("writeSignedReleaseManifest & verifyGithubReleaseAssets enforce Ed25519 signature when pinned keys provided", async () => {
  const work = mkdtempSync(join(tmpdir(), "magpie-standalone-sign-"));
  const kp1 = generateEd25519KeyPair();
  const kp2 = generateEd25519KeyPair();
  try {
    const f1 = join(work, "MagpieHUD-0.5.2-win32-x64.zip");
    writeFileSync(f1, "PK-mock-standalone-zip");
    const standalone = writeSignedReleaseManifest(work, [f1], {
      version: "0.5.2",
      privateKey: kp2.privateKeyPem,
    });
    assert.equal(standalone.signed, true);
    assert.equal(standalone.count, 1);
    const parsedStandalone = JSON.parse(readFileSync(standalone.manifestPath, "utf8"));
    const rotated = verifyManifestSignature(parsedStandalone, [kp1.publicKeyBase64, kp2.publicKeyBase64]);
    assert.equal(rotated.ok, true);
    assert.equal(rotated.keyIndex, 1);

    // 模拟 GitHub Release 核验（带 Ed25519 签名清单）
    const hash = "b".repeat(64);
    const fullSums = REQUIRED_RELEASE_ASSETS.map((name) => `${hash}  ${name}`).join("\n") + "\n";
    const baseManifest = {
      schemaVersion: 1,
      version: "0.5.2",
      base: "https://example.invalid/hud-v0.5.2",
      publishedAt: "2026-12-27T00:00:00Z",
      notes: "signed release",
      minSupported: "0.4.0",
      files: REQUIRED_RELEASE_ASSETS.map((name) => ({ name, size: 128, sha256: hash })),
    };
    const signedManifest = signManifest(baseManifest, kp2.privateKeyPem);

    const okRes = await verifyGithubReleaseAssets("hud-v0.5.2", {
      pinnedPublicKeys: [kp1.publicKeyBase64, kp2.publicKeyBase64],
      fetchFn: async (url) => {
        if (String(url).endsWith("SHA256SUMS.txt")) return { ok: true, status: 200, text: async () => fullSums };
        if (String(url).endsWith("release-manifest.json")) return { ok: true, status: 200, text: async () => JSON.stringify(signedManifest) };
        return { ok: false, status: 404 };
      },
    });
    assert.equal(okRes.ok, true);
    assert.equal(okRes.signatureChecked, true);
    assert.equal(okRes.signatureOk, true);

    // 清单被篡改 -> 必须阻止发版
    const tampered = { ...signedManifest, notes: "hijacked" };
    const badRes = await verifyGithubReleaseAssets("hud-v0.5.2", {
      pinnedPublicKeys: [kp1.publicKeyBase64, kp2.publicKeyBase64],
      fetchFn: async (url) => {
        if (String(url).endsWith("SHA256SUMS.txt")) return { ok: true, status: 200, text: async () => fullSums };
        if (String(url).endsWith("release-manifest.json")) return { ok: true, status: 200, text: async () => JSON.stringify(tampered) };
        return { ok: false, status: 404 };
      },
    });
    assert.equal(badRes.ok, false);
    assert.equal(badRes.signatureOk, false);
    assert.match(badRes.error, /Ed25519/);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("buildReleaseManifest excludes meta checksum/manifest files deterministically", () => {
  const work = mkdtempSync(join(tmpdir(), "magpie-manifest-meta-"));
  try {
    writeFileSync(join(work, "b.bin"), "bbb");
    writeFileSync(join(work, "a.bin"), "aaa");
    writeFileSync(join(work, "SHA256SUMS.txt"), "ignore");
    writeFileSync(join(work, "SHA256SUMS-standalone.txt"), "ignore");
    writeFileSync(join(work, "release-manifest.json"), "{}");
    const m = buildReleaseManifest({ dir: work, version: "0.5.2" });
    assert.deepEqual(m.files.map((f) => f.name), ["a.bin", "b.bin"]);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});
