import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ensureDesktopBinary } from "../lib/desktop.mjs";
import {
  DEFAULT_RELEASE_PUBLIC_KEYS,
  generateEd25519KeyPair,
  publicKeyFingerprint,
  sha256Buffer,
  signManifest,
} from "../lib/updater-verify.mjs";

test("ensureDesktopBinary verifies Ed25519 signed release-manifest.json and fails closed on tampering", async () => {
  const work = mkdtempSync(join(tmpdir(), "mh-ed25519-dl-"));
  const emptyPluginDir = join(work, "plugin");
  const kp1 = generateEd25519KeyPair();
  const kp2 = generateEd25519KeyPair();
  const binBytes = Buffer.from("\x7fELF-magpie-hud-signed-binary-payload-0123456789");
  const binHash = sha256Buffer(binBytes);

  const manifest = signManifest(
    {
      schemaVersion: 1,
      version: "0.9.9",
      base: "https://example.invalid/hud-v0.9.9",
      publishedAt: "2026-12-27T00:00:00Z",
      notes: "ed25519 test",
      minSupported: "0.4.0",
      files: [{ name: "magpie-hud-native-linux-x64", size: binBytes.length, sha256: binHash }],
    },
    kp2.privateKeyPem,
  );

  const env = {
    MAGPIE_AGENTS_HOME: work,
    MAGPIE_HUD_RELEASE_PUBKEYS: `${kp1.publicKeyBase64},${kp2.publicKeyBase64}`,
  };

  try {
    // 1. 合法签名 + 匹配哈希 -> 下载落盘成功且 signatureVerified === true
    const okRes = await ensureDesktopBinary({
      version: "0.9.9",
      platform: "linux",
      arch: "x64",
      env,
      pluginDir: emptyPluginDir,
      force: true,
      fetchFn: async (url) => {
        const u = String(url);
        if (u.endsWith("SHA256SUMS.txt")) {
          return { ok: true, status: 200, text: async () => `${binHash}  magpie-hud-native-linux-x64\n` };
        }
        if (u.endsWith("release-manifest.json")) {
          return { ok: true, status: 200, text: async () => JSON.stringify(manifest) };
        }
        if (u.endsWith("magpie-hud-native-linux-x64")) {
          return { ok: true, status: 200, arrayBuffer: async () => binBytes };
        }
        return { ok: false, status: 404 };
      },
    });
    assert.equal(okRes.ok, true);
    assert.equal(okRes.verified, true);
    assert.equal(okRes.signatureVerified, true);
    assert.ok(existsSync(okRes.bin));
    assert.deepEqual(readFileSync(okRes.bin), binBytes);

    // 2. 签名被篡改 -> fail-closed 拒绝下载
    const badSig = await ensureDesktopBinary({
      version: "0.9.9",
      platform: "linux",
      arch: "x64",
      env,
      pluginDir: emptyPluginDir,
      force: true,
      fetchFn: async (url) => {
        const u = String(url);
        if (u.endsWith("SHA256SUMS.txt")) {
          return { ok: true, status: 200, text: async () => `${binHash}  magpie-hud-native-linux-x64\n` };
        }
        if (u.endsWith("release-manifest.json")) {
          return { ok: true, status: 200, text: async () => JSON.stringify({ ...manifest, version: "9.9.9" }) };
        }
        return { ok: true, status: 200, arrayBuffer: async () => binBytes };
      },
    });
    assert.equal(badSig.ok, false);
    assert.match(badSig.error, /Ed25519/);

    // 3. 配置了固定公钥但远端缺少 release-manifest.json -> fail-closed 拒绝
    const missingManifest = await ensureDesktopBinary({
      version: "0.9.9",
      platform: "linux",
      arch: "x64",
      env,
      pluginDir: emptyPluginDir,
      force: true,
      fetchFn: async (url) => {
        const u = String(url);
        if (u.endsWith("SHA256SUMS.txt")) {
          return { ok: true, status: 200, text: async () => `${binHash}  magpie-hud-native-linux-x64\n` };
        }
        if (u.endsWith("release-manifest.json")) {
          return { ok: false, status: 404 };
        }
        return { ok: true, status: 200, arrayBuffer: async () => binBytes };
      },
    });
    assert.equal(missingManifest.ok, false);
    assert.match(missingManifest.error, /缺少必需的签名清单/);

    // 4. 即使 SHA256SUMS.txt 被恶意改成了被篡改文件的哈希，只要签名清单有效仍会拦下
    const evilBytes = Buffer.from("\x7fELF-evil-binary-payload-9999999999999");
    const evilHash = sha256Buffer(evilBytes);
    const evilRes = await ensureDesktopBinary({
      version: "0.9.9",
      platform: "linux",
      arch: "x64",
      env,
      pluginDir: emptyPluginDir,
      force: true,
      fetchFn: async (url) => {
        const u = String(url);
        if (u.endsWith("SHA256SUMS.txt")) {
          return { ok: true, status: 200, text: async () => `${evilHash}  magpie-hud-native-linux-x64\n` };
        }
        if (u.endsWith("release-manifest.json")) {
          return { ok: true, status: 200, text: async () => JSON.stringify(manifest) };
        }
        if (u.endsWith("magpie-hud-native-linux-x64")) {
          return { ok: true, status: 200, arrayBuffer: async () => evilBytes };
        }
        return { ok: false, status: 404 };
      },
    });
    assert.equal(evilRes.ok, false);
    assert.match(evilRes.error, /SHA-256 校验失败/);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("DEFAULT_RELEASE_PUBLIC_KEYS pins the official Ed25519 key and rejects forged manifests without env overrides", async () => {
  assert.ok(DEFAULT_RELEASE_PUBLIC_KEYS.length >= 1, "DEFAULT_RELEASE_PUBLIC_KEYS must pin at least one official key");
  assert.equal(publicKeyFingerprint(DEFAULT_RELEASE_PUBLIC_KEYS[0]), "ff9f67051563a01f");

  const work = mkdtempSync(join(tmpdir(), "mh-ed25519-default-"));
  const emptyPluginDir = join(work, "plugin");
  const rogueKp = generateEd25519KeyPair();
  const binBytes = Buffer.from("\x7fELF-magpie-hud-rogue-binary-payload-0123456789");
  const binHash = sha256Buffer(binBytes);
  const forgedManifest = signManifest(
    {
      schemaVersion: 1,
      version: "0.9.9",
      base: "https://example.invalid/hud-v0.9.9",
      publishedAt: "2026-12-27T00:00:00Z",
      notes: "forged with rogue key",
      minSupported: "0.4.0",
      files: [{ name: "magpie-hud-native-linux-x64", size: binBytes.length, sha256: binHash }],
    },
    rogueKp.privateKeyPem,
  );

  try {
    const res = await ensureDesktopBinary({
      version: "0.9.9",
      platform: "linux",
      arch: "x64",
      env: { MAGPIE_AGENTS_HOME: work },
      pluginDir: emptyPluginDir,
      force: true,
      fetchFn: async (url) => {
        const u = String(url);
        if (u.endsWith("SHA256SUMS.txt")) {
          return { ok: true, status: 200, text: async () => `${binHash}  magpie-hud-native-linux-x64\n` };
        }
        if (u.endsWith("release-manifest.json")) {
          return { ok: true, status: 200, text: async () => JSON.stringify(forgedManifest) };
        }
        return { ok: true, status: 200, arrayBuffer: async () => binBytes };
      },
    });
    assert.equal(res.ok, false);
    assert.match(res.error, /Ed25519 清单验签失败/);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});
