// 零外部依赖 Ed25519 清单签名/验签与事务型原子落盘引擎（借鉴 dsh-our-free-model/src/updater.js）：
//   1. stableStringify(value)：键名升序规范化 JSON，消除属性顺序差异；
//   2. generateEd25519KeyPair / signManifest / verifyManifestSignature：纯内置 node:crypto Ed25519 SPKI/PKCS8，
//      校验 ['version', 'base', 'publishedAt', 'notes', 'files', 'minSupported'] 并支持多公钥平滑轮换；
//   3. buildReleaseManifest / verifyReleaseManifestFiles：离线整包、独立包与 GitHub Release 资产清单签验；
//   4. applyAtomicFilesTransaction：stage -> sha256 check -> backup -> <file>.mh-new + rename (EPERM retry)
//      -> readback verify -> rollback on failure。
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign as cryptoSign,
  verify as cryptoVerify,
} from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

export const RELEASE_MANIFEST_FILENAME = "release-manifest.json";
export const STANDALONE_MANIFEST_FILENAME = "release-manifest-standalone.json";

export const MANIFEST_SIGNED_FIELDS = Object.freeze([
  "version",
  "base",
  "publishedAt",
  "notes",
  "files",
  "minSupported",
]);

/**
 * 官方固定发布公钥列表（SPKI base64 或 PEM，支持多把公钥平滑轮换）。
 * 亦可通过环境变量 MAGPIE_HUD_RELEASE_PUBKEYS / MAGPIE_HUD_RELEASE_PUBKEY_FILE 追加或覆写。
 */
export const DEFAULT_RELEASE_PUBLIC_KEYS = Object.freeze([
  // Official Magpie release Ed25519 SPKI public key #1 (fp=ff9f67051563a01f, 2026-12-27)
  "MCowBQYDK2VwAyEABHQbbUY/RO2lKWfaoIFVUGxGIAmT7MGqd0xUNCADrIA=",
]);

/**
 * 确定性键名升序 JSON 序列化（支持嵌套对象与数组，跳过 undefined 对象字段）。
 */
export function stableStringify(value) {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return "[" + value.map((item) => (item === undefined ? "null" : stableStringify(item))).join(",") + "]";
  }
  const keys = Object.keys(value)
    .filter((k) => value[k] !== undefined)
    .sort();
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + stableStringify(value[k])).join(",") + "}";
}

export function sha256Buffer(buf) {
  return createHash("sha256").update(buf).digest("hex").toLowerCase();
}

export function sha256File(filePath) {
  return sha256Buffer(readFileSync(filePath));
}

export function buildManifestSigningPayload(manifest, fields = MANIFEST_SIGNED_FIELDS) {
  const picked = {};
  for (const f of fields) {
    if (manifest && Object.prototype.hasOwnProperty.call(manifest, f) && manifest[f] !== undefined) {
      picked[f] = manifest[f];
    }
  }
  return Buffer.from(stableStringify(picked), "utf8");
}

function normalizePemText(raw) {
  return String(raw ?? "").trim().replace(/\\n/g, "\n");
}

function toEd25519KeyObject(keyInput) {
  if (!keyInput) return null;
  if (typeof keyInput === "object" && keyInput.type === "public") return keyInput;
  const raw = normalizePemText(keyInput);
  if (!raw) return null;
  if (raw.includes("BEGIN PUBLIC KEY")) {
    return createPublicKey({ key: raw, format: "pem" });
  }
  const der = Buffer.from(raw, "base64");
  return createPublicKey({ key: der, format: "der", type: "spki" });
}

function toEd25519PrivateKeyObject(keyInput) {
  if (!keyInput) return null;
  if (typeof keyInput === "object" && keyInput.type === "private") return keyInput;
  const raw = normalizePemText(keyInput);
  if (!raw) return null;
  if (raw.includes("BEGIN PRIVATE KEY")) {
    return createPrivateKey({ key: raw, format: "pem" });
  }
  const der = Buffer.from(raw, "base64");
  return createPrivateKey({ key: der, format: "der", type: "pkcs8" });
}

export function publicKeyFingerprint(publicKeyInput) {
  const pub = toEd25519KeyObject(publicKeyInput);
  if (!pub) return null;
  const spki = pub.export({ type: "spki", format: "der" });
  return sha256Buffer(spki).slice(0, 16);
}

/**
 * 生成一组新的 Ed25519 发布签名密钥对（PKCS8 私钥 + SPKI 公钥）。
 */
export function generateEd25519KeyPair() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const publicKeyPem = publicKey.export({ type: "spki", format: "pem" }).toString();
  const privateKeyPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const publicKeyBase64 = publicKey.export({ type: "spki", format: "der" }).toString("base64");
  const privateKeyBase64 = privateKey.export({ type: "pkcs8", format: "der" }).toString("base64");
  const fingerprint = publicKeyFingerprint(publicKey);
  return {
    algorithm: "ed25519",
    publicKeyPem,
    privateKeyPem,
    publicKeyBase64,
    privateKeyBase64,
    fingerprint,
  };
}

/**
 * 解析当前生效的 Ed25519 固定公钥列表（环境变量 + 公钥文件 + 内置默认）。
 */
export function resolvePinnedReleasePublicKeys(env = process.env, extraKeys = []) {
  const keys = [];
  const pushRaw = (rawText) => {
    const text = normalizePemText(rawText);
    if (!text) return;
    if (text.includes("BEGIN PUBLIC KEY")) {
      const blocks = text.match(/-----BEGIN PUBLIC KEY-----[\s\S]*?-----END PUBLIC KEY-----/g) || [];
      for (const blk of blocks) keys.push(blk.trim());
      return;
    }
    for (const part of text.split(/[\r\n,;]+/)) {
      const trimmed = part.trim();
      if (trimmed) keys.push(trimmed);
    }
  };

  if (Array.isArray(extraKeys)) {
    for (const k of extraKeys) {
      if (typeof k === "string") pushRaw(k);
      else if (k && typeof k === "object" && k.type === "public") keys.push(k);
    }
  }
  if (env?.MAGPIE_HUD_RELEASE_PUBKEYS) {
    pushRaw(env.MAGPIE_HUD_RELEASE_PUBKEYS);
  }
  if (env?.MAGPIE_HUD_RELEASE_PUBKEY_FILE && existsSync(env.MAGPIE_HUD_RELEASE_PUBKEY_FILE)) {
    try {
      pushRaw(readFileSync(env.MAGPIE_HUD_RELEASE_PUBKEY_FILE, "utf8"));
    } catch { /* ignore unreadable key file */ }
  }
  for (const k of DEFAULT_RELEASE_PUBLIC_KEYS) {
    pushRaw(k);
  }
  return [...new Set(keys)];
}

/**
 * 使用 Ed25519 私钥对清单规范化负载签名，返回带 signature / keyFingerprint 的新清单对象。
 */
export function signManifest(manifest, privateKeyInput, { fields = MANIFEST_SIGNED_FIELDS } = {}) {
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
    throw new Error("invalid-manifest");
  }
  const priv = toEd25519PrivateKeyObject(privateKeyInput);
  if (!priv) {
    throw new Error("invalid-private-key");
  }
  const pub = createPublicKey(priv);
  const payload = buildManifestSigningPayload(manifest, fields);
  const sig = cryptoSign(null, payload, priv).toString("base64");
  return {
    ...manifest,
    algorithm: "ed25519",
    keyFingerprint: publicKeyFingerprint(pub),
    signature: sig,
  };
}

/**
 * 使用固定 Ed25519 SPKI 公钥（或密钥轮换数组）校验升级清单签名。
 */
export function verifyManifestSignature(manifest, pinnedPublicKeys, { fields = MANIFEST_SIGNED_FIELDS } = {}) {
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
    return { ok: false, reason: "invalid-manifest" };
  }
  const sigB64 = typeof manifest.signature === "string" ? manifest.signature.trim() : "";
  if (!sigB64) {
    return { ok: false, reason: "missing-signature" };
  }
  let sigBuf;
  try {
    sigBuf = Buffer.from(sigB64, "base64");
    if (sigBuf.length !== 64) {
      return { ok: false, reason: "invalid-signature-length" };
    }
  } catch {
    return { ok: false, reason: "invalid-signature-encoding" };
  }

  const keyList = Array.isArray(pinnedPublicKeys) ? pinnedPublicKeys : [pinnedPublicKeys];
  const validKeys = [];
  for (let i = 0; i < keyList.length; i++) {
    try {
      const k = toEd25519KeyObject(keyList[i]);
      if (k) validKeys.push({ index: i, key: k });
    } catch { /* ignore bad key candidate */ }
  }
  if (!validKeys.length) {
    return { ok: false, reason: "no-valid-public-key" };
  }

  const payload = buildManifestSigningPayload(manifest, fields);
  for (const cand of validKeys) {
    try {
      if (cryptoVerify(null, payload, cand.key, sigBuf)) {
        return {
          ok: true,
          keyIndex: cand.index,
          keyFingerprint: publicKeyFingerprint(cand.key),
          reason: null,
        };
      }
    } catch { /* try next key */ }
  }
  return { ok: false, reason: "signature-mismatch" };
}

function isMetaArtifactName(name) {
  return (
    /^SHA256SUMS(?:-[A-Za-z0-9._-]+)?\.txt$/.test(name) ||
    /^release-manifest(?:-[A-Za-z0-9._-]+)?\.json$/.test(name) ||
    name === "OFFLINE-MANIFEST.json"
  );
}

/**
 * 根据产物目录或文件列表生成确定性 Release 清单（未签名态；可继续传入 signManifest）。
 */
export function buildReleaseManifest({
  version,
  base = "",
  publishedAt = new Date().toISOString(),
  notes = "",
  minSupported = "0.4.0",
  dir = "",
  filePaths = null,
  exclude = [],
} = {}) {
  const skip = new Set(exclude.map((n) => basename(String(n))));
  const rootDir = dir ? resolve(dir) : "";
  const rawPaths = Array.isArray(filePaths)
    ? filePaths.map((p) => (rootDir && !resolve(p).startsWith(rootDir) ? resolve(rootDir, p) : resolve(p)))
    : rootDir
      ? readdirSync(rootDir).map((name) => join(rootDir, name))
      : [];

  const files = [];
  for (const fullPath of rawPaths) {
    if (!existsSync(fullPath)) continue;
    const st = statSync(fullPath);
    if (!st.isFile()) continue;
    const name = rootDir && fullPath.startsWith(rootDir)
      ? fullPath.slice(rootDir.length).replace(/^[/\\]+/, "").replace(/\\/g, "/")
      : basename(fullPath);
    if (!name || skip.has(basename(name)) || isMetaArtifactName(basename(name))) continue;
    files.push({
      name,
      size: st.size,
      sha256: sha256File(fullPath),
    });
  }
  files.sort((a, b) => a.name.localeCompare(b.name));

  return {
    schemaVersion: 1,
    version: String(version || "0.0.0").replace(/^v/i, ""),
    base: String(base || ""),
    publishedAt: String(publishedAt || new Date().toISOString()),
    notes: String(notes || ""),
    minSupported: String(minSupported || "0.4.0"),
    files,
  };
}

/**
 * 校验 Release 清单的 Ed25519 签名与目录下全部文件 SHA-256 / 尺寸一致性。
 */
export function verifyReleaseManifestFiles({
  manifest,
  dir = "",
  pinnedPublicKeys = [],
  requireSignature = false,
  fields = MANIFEST_SIGNED_FIELDS,
} = {}) {
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
    return {
      ok: false,
      signatureChecked: false,
      signatureOk: false,
      checkedFiles: 0,
      missing: [],
      mismatched: [],
      reason: "invalid-manifest",
    };
  }
  const files = Array.isArray(manifest.files) ? manifest.files : null;
  if (!files || files.length === 0) {
    return {
      ok: false,
      signatureChecked: false,
      signatureOk: false,
      checkedFiles: 0,
      missing: [],
      mismatched: [],
      reason: "empty-manifest-files",
    };
  }

  const keys = Array.isArray(pinnedPublicKeys) ? pinnedPublicKeys.filter(Boolean) : [pinnedPublicKeys].filter(Boolean);
  let signatureChecked = false;
  let signatureOk = false;
  let keyIndex = null;

  if (requireSignature || keys.length > 0) {
    signatureChecked = true;
    const sigRes = verifyManifestSignature(manifest, keys, { fields });
    if (!sigRes.ok) {
      return {
        ok: false,
        signatureChecked: true,
        signatureOk: false,
        keyIndex: null,
        checkedFiles: 0,
        missing: [],
        mismatched: [],
        reason: sigRes.reason || "signature-invalid",
      };
    }
    signatureOk = true;
    keyIndex = sigRes.keyIndex;
  }

  const missing = [];
  const mismatched = [];
  let checkedFiles = 0;

  if (dir) {
    const rootDir = resolve(dir);
    for (const entry of files) {
      const rel = String(entry?.name || "").replace(/^[/\\]+/, "");
      const expectedHash = String(entry?.sha256 || "").trim().toLowerCase();
      if (!rel || !/^[a-f0-9]{64}$/.test(expectedHash)) {
        mismatched.push({ name: rel || "(unnamed)", reason: "invalid-entry" });
        continue;
      }
      const target = resolve(rootDir, rel);
      if (target !== rootDir && !target.startsWith(rootDir + "/") && !target.startsWith(rootDir + "\\")) {
        mismatched.push({ name: rel, reason: "path-traversal" });
        continue;
      }
      if (!existsSync(target) || !statSync(target).isFile()) {
        missing.push(rel);
        continue;
      }
      const actualHash = sha256File(target);
      if (actualHash !== expectedHash) {
        mismatched.push({ name: rel, reason: "sha256-mismatch" });
        continue;
      }
      if (Number.isInteger(entry.size) && statSync(target).size !== entry.size) {
        mismatched.push({ name: rel, reason: "size-mismatch" });
        continue;
      }
      checkedFiles += 1;
    }
  } else {
    for (const entry of files) {
      const rel = String(entry?.name || "");
      const expectedHash = String(entry?.sha256 || "").trim().toLowerCase();
      if (!rel || !/^[a-f0-9]{64}$/.test(expectedHash)) {
        mismatched.push({ name: rel || "(unnamed)", reason: "invalid-entry" });
      } else {
        checkedFiles += 1;
      }
    }
  }

  const ok = missing.length === 0 && mismatched.length === 0;
  return {
    ok,
    signatureChecked,
    signatureOk,
    keyIndex,
    checkedFiles,
    missing,
    mismatched,
    reason: ok ? null : (missing.length ? "missing-files" : "file-verification-failed"),
  };
}

function sleepSync(ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) { /* short synchronous spin for Windows EPERM rename retry */ }
}

function renameWithRetry(src, dest, { attempts = 5, baseDelayMs = 25, renameFn = renameSync } = {}) {
  let lastErr = null;
  for (let i = 0; i < attempts; i++) {
    try {
      renameFn(src, dest);
      return;
    } catch (err) {
      lastErr = err;
      const code = err?.code || "";
      if ((code === "EPERM" || code === "EBUSY" || code === "EACCES") && i + 1 < attempts) {
        sleepSync(baseDelayMs * (i + 1));
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

/**
 * 事务型多文件原子落盘与失败自动回滚：
 *   files: Array<{ relPath: string, content: Buffer|string, sha256: string }>
 */
export function applyAtomicFilesTransaction({
  files = [],
  targetDir,
  backupDir = null,
  renameFn = renameSync,
  afterWriteHook = null,
} = {}) {
  if (!targetDir || !Array.isArray(files) || files.length === 0) {
    return { ok: false, rolledBack: false, error: "empty-transaction" };
  }
  const root = resolve(targetDir);
  mkdirSync(root, { recursive: true });
  const bakRoot = backupDir ? resolve(backupDir) : join(root, `.mh-backup-${Date.now()}`);

  const staged = [];
  const backups = [];
  const committed = [];

  try {
    // 1. Stage & SHA-256 校验（全部先校验，绝不在哈希不匹配时碰目标文件）
    for (const item of files) {
      const rel = String(item?.relPath || "").replace(/^[/\\]+/, "");
      const dest = resolve(root, rel);
      if (!dest.startsWith(root)) {
        throw new Error(`path-traversal:${rel}`);
      }
      const buf = Buffer.isBuffer(item.content) ? item.content : Buffer.from(String(item.content ?? ""), "utf8");
      const actualHash = sha256Buffer(buf);
      const expectedHash = String(item.sha256 || "").trim().toLowerCase();
      if (!expectedHash || actualHash !== expectedHash) {
        throw new Error(`sha256-mismatch:${rel}`);
      }
      const tmpPath = `${dest}.mh-new`;
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(tmpPath, buf);
      staged.push({ rel, dest, tmpPath, expectedHash, existedBefore: existsSync(dest) });
    }

    // 2. Backup 现有文件
    mkdirSync(bakRoot, { recursive: true });
    for (const s of staged) {
      if (s.existedBefore) {
        const bakPath = join(bakRoot, s.rel);
        mkdirSync(dirname(bakPath), { recursive: true });
        copyFileSync(s.dest, bakPath);
        backups.push({ dest: s.dest, bakPath, existedBefore: true });
      } else {
        backups.push({ dest: s.dest, bakPath: null, existedBefore: false });
      }
    }

    // 3. Atomic rename (<file>.mh-new -> <file>) with EPERM retry
    for (const s of staged) {
      renameWithRetry(s.tmpPath, s.dest, { renameFn });
      committed.push(s);
    }

    if (typeof afterWriteHook === "function") {
      afterWriteHook(committed);
    }

    // 4. Readback SHA-256 校验
    for (const s of staged) {
      const verifyHash = sha256File(s.dest);
      if (verifyHash !== s.expectedHash) {
        throw new Error(`readback-mismatch:${s.rel}`);
      }
    }

    // 成功清理备份目录
    rmSync(bakRoot, { recursive: true, force: true });
    return {
      ok: true,
      rolledBack: false,
      files: staged.map((s) => ({ relPath: s.rel, sha256: s.expectedHash })),
    };
  } catch (err) {
    // 清理未重命名的 .mh-new 临时文件
    for (const s of staged) {
      try { if (existsSync(s.tmpPath)) rmSync(s.tmpPath, { force: true }); } catch { /* ignore */ }
    }
    // 100% 自动回滚已修改的目标文件
    let rolledBack = false;
    for (const b of backups) {
      try {
        if (b.existedBefore && b.bakPath && existsSync(b.bakPath)) {
          copyFileSync(b.bakPath, b.dest);
          rolledBack = true;
        } else if (!b.existedBefore && existsSync(b.dest)) {
          rmSync(b.dest, { force: true });
          rolledBack = true;
        }
      } catch { /* best effort rollback */ }
    }
    try { rmSync(bakRoot, { recursive: true, force: true }); } catch { /* ignore */ }
    return {
      ok: false,
      rolledBack,
      error: String(err?.message ?? err),
    };
  }
}
