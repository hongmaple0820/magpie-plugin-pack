// 鹊楼 (magpie-hud) 跨设备一键迁移引擎：
//   - 统一打包/恢复 HUD 配置（hud-settings.json）、Markdown 便签（pet-notes.json）、
//     待办清单（todos.json）与自定义声明式宠物皮肤包（pet-packs/*/pack.json）；
//   - 默认脱敏敏感凭据（如 pet.sttApiKey）并清零机台专属显示器 ID（screen）；
//   - 带确定性 SHA-256 完整性校验、语义化版本兼容提示、导入前自动快照备份、
//     合并/覆盖双模式以及皮肤包 SVG 白名单二次安全净化（100% 拒绝 XSS 载荷）。
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { agentsRoot, atomicWriteJson } from "./delivery/claude.mjs";
import { pluginVersion } from "./desktop.mjs";
import { listNotes, notesPath, resetNotesCache } from "./notes.mjs";
import { installPetPack, listPetPacks, resetPetPacksCache, sanitizePackSvg } from "./pet-packs.mjs";
import { DEFAULTS, mergeSettingsPatch, readSettings, resetSettingsCache } from "./settings.mjs";
import { listTodos, resetTodosCache, todosPath } from "./todos.mjs";
import { sha256Buffer, stableStringify } from "./updater-verify.mjs";

export const MIGRATION_FORMAT = "magpie-hud-migration";
export const MIGRATION_SCHEMA_VERSION = 1;
const MAX_NOTES = 200;
const MAX_TODOS = 200;
const MAX_PACKS = 32;

function resolveSettingsFile(env = process.env) {
  if (env?.MAGPIE_HUD_SETTINGS) return env.MAGPIE_HUD_SETTINGS;
  return join(agentsRoot(env), "hud-settings.json");
}

function readSettingsForEnv(env = process.env) {
  if (env === process.env) return readSettings();
  const path = resolveSettingsFile(env);
  if (!existsSync(path)) return mergeSettingsPatch(DEFAULTS, {});
  try {
    const raw = JSON.parse(readFileSync(path, "utf8"));
    return mergeSettingsPatch(DEFAULTS, raw);
  } catch {
    return mergeSettingsPatch(DEFAULTS, {});
  }
}

function writeSettingsForEnv(nextSettings, env = process.env) {
  const path = resolveSettingsFile(env);
  const clean = mergeSettingsPatch(DEFAULTS, nextSettings);
  atomicWriteJson(path, clean);
  resetSettingsCache();
  return clean;
}

function parseSemver(ver) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)/.exec(String(ver || "").trim());
  if (!m) return null;
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]) };
}

export function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return 0;
  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;
  return 0;
}

function computePayloadChecksum(payload) {
  return sha256Buffer(Buffer.from(stableStringify(payload), "utf8"));
}

function redactSettingsForExport(settings, { includeSecrets = false } = {}) {
  const cloned = JSON.parse(JSON.stringify(settings || {}));
  const redactedFields = [];
  if (!includeSecrets && cloned?.pet?.sttApiKey) {
    cloned.pet.sttApiKey = "";
    redactedFields.push("pet.sttApiKey");
  }
  // 跨机迁移时显示器硬件 ID 往往不同，清零 screen 让目标机自动落位主屏
  if (typeof cloned.screen === "string" && cloned.screen) {
    cloned.screen = "";
  }
  return { settings: cloned, redactedFields };
}

/**
 * 导出跨机迁移包（含设置、便签、待办、自定义皮肤包及 SHA-256 校验值）。
 */
export function exportMigrationBundle({
  includeSettings = true,
  includeNotes = true,
  includeTodos = true,
  includePetPacks = true,
  includeSecrets = false,
  env = process.env,
  pluginDir,
} = {}) {
  const appVersion = pluginDir ? pluginVersion(pluginDir) : pluginVersion();
  const redactedFields = [];
  const payload = {};

  if (includeSettings) {
    const rawSettings = readSettingsForEnv(env);
    const { settings, redactedFields: rf } = redactSettingsForExport(rawSettings, { includeSecrets });
    payload.settings = settings;
    redactedFields.push(...rf);
  }
  if (includeNotes) {
    const active = listNotes({ archived: false }, env).items;
    const archived = listNotes({ archived: true }, env).items;
    payload.notes = [...active, ...archived].slice(0, MAX_NOTES);
  }
  if (includeTodos) {
    payload.todos = listTodos(env).items.slice(0, MAX_TODOS);
  }
  if (includePetPacks) {
    const { packs } = listPetPacks(env);
    payload.petPacks = packs.slice(0, MAX_PACKS).map((p) => ({
      id: p.id,
      name: p.name,
      desc: p.desc,
      author: p.author,
      version: p.version,
      svg: p.svg,
    }));
  }

  const checksum = computePayloadChecksum(payload);
  return {
    format: MIGRATION_FORMAT,
    schemaVersion: MIGRATION_SCHEMA_VERSION,
    appVersion,
    exportedAt: new Date().toISOString(),
    redactedFields,
    counts: {
      settings: payload.settings ? 1 : 0,
      notes: Array.isArray(payload.notes) ? payload.notes.length : 0,
      todos: Array.isArray(payload.todos) ? payload.todos.length : 0,
      petPacks: Array.isArray(payload.petPacks) ? payload.petPacks.length : 0,
    },
    checksum,
    payload,
  };
}

/**
 * 导入前预检：校验格式、schemaVersion、SHA-256 完整性、版本兼容性与皮肤包 SVG 安全性。
 */
export function inspectMigrationBundle(rawBundle, { currentVersion = pluginVersion() } = {}) {
  const errors = [];
  const warnings = [];

  if (!rawBundle || typeof rawBundle !== "object" || Array.isArray(rawBundle)) {
    return {
      ok: false,
      errors: ["迁移包不是合法的 JSON 对象。"],
      warnings,
      compatibility: { status: "incompatible", sourceVersion: null, targetVersion: currentVersion, message: "无效迁移包" },
      counts: { settings: 0, notes: 0, todos: 0, petPacks: 0 },
      packAudit: { valid: 0, rejected: [] },
    };
  }

  // 兼容旧版「仅导出了 settings」的备份文件
  const isLegacySettingsDump = !rawBundle.format && rawBundle.settings && typeof rawBundle.settings === "object";
  const format = isLegacySettingsDump ? MIGRATION_FORMAT : rawBundle.format;
  const schemaVersion = isLegacySettingsDump ? 1 : Number(rawBundle.schemaVersion);
  const sourceVersion = String(rawBundle.appVersion || rawBundle.version || "0.0.0").replace(/^v/i, "");
  const payload = isLegacySettingsDump
    ? { settings: rawBundle.settings }
    : (rawBundle.payload && typeof rawBundle.payload === "object" && !Array.isArray(rawBundle.payload) ? rawBundle.payload : null);

  if (format !== MIGRATION_FORMAT) {
    errors.push(`不支持的迁移包格式：${String(rawBundle.format || "(缺失)")}`);
  }
  if (!Number.isInteger(schemaVersion) || schemaVersion < 1 || schemaVersion > MIGRATION_SCHEMA_VERSION) {
    errors.push(`不兼容的迁移包结构版本 schemaVersion=${String(rawBundle.schemaVersion)}（当前支持 <= ${MIGRATION_SCHEMA_VERSION}）`);
  }
  if (!payload) {
    errors.push("迁移包缺少 payload 数据段。");
  }

  if (payload && rawBundle.checksum) {
    const actual = computePayloadChecksum(payload);
    if (actual !== String(rawBundle.checksum).trim().toLowerCase()) {
      errors.push("迁移包 SHA-256 完整性校验失败（文件可能已损坏或被修改）。");
    }
  } else if (payload && !isLegacySettingsDump) {
    warnings.push("迁移包未附带 checksum 校验值，已跳过完整性哈希比对。");
  }

  // 版本兼容提示
  let compatStatus = "compatible";
  let compatMessage = `版本一致（v${sourceVersion} -> v${currentVersion}），可直接迁移。`;
  const cmp = compareSemver(sourceVersion, currentVersion);
  if (isLegacySettingsDump) {
    compatStatus = "legacy";
    compatMessage = `检测到旧版单设置备份（v${sourceVersion}），将按兼容模式仅恢复设置项。`;
    warnings.push(compatMessage);
  } else if (cmp > 0) {
    const sv = parseSemver(sourceVersion);
    const cv = parseSemver(currentVersion);
    if (sv && cv && sv.major > cv.major) {
      compatStatus = "newer-major";
      compatMessage = `迁移包来自更高主版本 v${sourceVersion}（当前 v${currentVersion}），部分新增配置字段可能被忽略。`;
    } else {
      compatStatus = "newer-minor";
      compatMessage = `迁移包来自较新版本 v${sourceVersion}（当前 v${currentVersion}），未知字段将自动按安全白名单收敛。`;
    }
    warnings.push(compatMessage);
  } else if (cmp < 0) {
    compatStatus = "older";
    compatMessage = `迁移包来自旧版本 v${sourceVersion}（当前 v${currentVersion}），缺失字段将自动补齐当前默认值。`;
    warnings.push(compatMessage);
  }

  if (Array.isArray(rawBundle.redactedFields) && rawBundle.redactedFields.length > 0) {
    warnings.push(`导出时已脱敏字段：${rawBundle.redactedFields.join(", ")}（合并模式下保留本机现有值）。`);
  }

  // 预审计所有皮肤包 SVG 安全性
  const rejectedPacks = [];
  let validPacks = 0;
  if (payload && Array.isArray(payload.petPacks)) {
    for (const pack of payload.petPacks.slice(0, MAX_PACKS)) {
      const id = String(pack?.id || "(unnamed)");
      const check = sanitizePackSvg(pack?.svg);
      if (check.ok) {
        validPacks += 1;
      } else {
        rejectedPacks.push({ id, reasons: check.blocked });
      }
    }
    if (rejectedPacks.length > 0) {
      warnings.push(`检测到 ${rejectedPacks.length} 个未通过 SVG 安全白名单校验的皮肤包，导入时将自动拒载。`);
    }
  }

  return {
    ok: errors.length === 0,
    legacy: isLegacySettingsDump,
    errors,
    warnings,
    compatibility: {
      status: compatStatus,
      sourceVersion,
      targetVersion: currentVersion,
      message: compatMessage,
    },
    counts: {
      settings: payload?.settings && typeof payload.settings === "object" ? 1 : 0,
      notes: Array.isArray(payload?.notes) ? payload.notes.length : 0,
      todos: Array.isArray(payload?.todos) ? payload.todos.length : 0,
      petPacks: Array.isArray(payload?.petPacks) ? payload.petPacks.length : 0,
    },
    packAudit: { valid: validPacks, rejected: rejectedPacks },
  };
}

function mergeById(existing, incoming, { maxItems, timestampKey = "updatedAt" }) {
  const map = new Map();
  for (const item of existing) {
    if (item && typeof item.id === "string" && item.id) map.set(item.id, item);
  }
  let added = 0;
  let updated = 0;
  for (const item of incoming) {
    if (!item || typeof item !== "object" || typeof item.id !== "string" || !item.id.trim()) continue;
    const prev = map.get(item.id);
    if (!prev) {
      map.set(item.id, item);
      added += 1;
    } else {
      const prevTs = Number(prev[timestampKey] || prev.createdAt || 0);
      const nextTs = Number(item[timestampKey] || item.createdAt || 0);
      if (nextTs >= prevTs) {
        map.set(item.id, item);
        updated += 1;
      }
    }
  }
  return { items: [...map.values()].slice(0, maxItems), added, updated };
}

/**
 * 执行跨机迁移包导入（支持 merge / replace、导入前自动快照备份、dryRun 预览）。
 */
export function importMigrationBundle(
  rawBundle,
  {
    mode = "merge",
    includeSettings = true,
    includeNotes = true,
    includeTodos = true,
    includePetPacks = true,
    createBackup = true,
    dryRun = false,
    env = process.env,
    pluginDir,
  } = {},
) {
  const currentVersion = pluginDir ? pluginVersion(pluginDir) : pluginVersion();
  const inspection = inspectMigrationBundle(rawBundle, { currentVersion });
  if (!inspection.ok) {
    return {
      ok: false,
      mode,
      dryRun,
      errors: inspection.errors,
      warnings: inspection.warnings,
      compatibility: inspection.compatibility,
      error: inspection.errors[0] || "迁移包校验未通过。",
    };
  }

  const normalizedMode = mode === "replace" ? "replace" : "merge";
  const payload = inspection.legacy ? { settings: rawBundle.settings } : rawBundle.payload;

  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      mode: normalizedMode,
      compatibility: inspection.compatibility,
      warnings: inspection.warnings,
      counts: inspection.counts,
      packAudit: inspection.packAudit,
    };
  }

  // 1. 导入前自动备份当前状态，确保随时可回滚
  let backupPath = null;
  if (createBackup) {
    const backupDir = join(agentsRoot(env), "migration-backups");
    mkdirSync(backupDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    backupPath = join(backupDir, `pre-import-${stamp}.json`);
    const snapshot = exportMigrationBundle({ includeSecrets: true, env, pluginDir });
    atomicWriteJson(backupPath, snapshot);
  }

  const summary = {
    settingsApplied: false,
    notesAdded: 0,
    notesUpdated: 0,
    todosAdded: 0,
    todosUpdated: 0,
    packsInstalled: 0,
    packsRejected: [],
  };

  // 2. 恢复设置
  if (includeSettings && payload.settings && typeof payload.settings === "object") {
    const current = readSettingsForEnv(env);
    const incoming = JSON.parse(JSON.stringify(payload.settings));
    if (normalizedMode === "merge") {
      // 合并模式下，如果导入包的敏感字段为空（被脱敏），保留本机现有值
      if (incoming.pet && !incoming.pet.sttApiKey && current?.pet?.sttApiKey) {
        incoming.pet.sttApiKey = current.pet.sttApiKey;
      }
      writeSettingsForEnv(mergeSettingsPatch(current, incoming), env);
    } else {
      writeSettingsForEnv(mergeSettingsPatch(DEFAULTS, incoming), env);
    }
    summary.settingsApplied = true;
  }

  // 3. 恢复 Markdown 便签
  if (includeNotes && Array.isArray(payload.notes)) {
    const targetPath = notesPath(env);
    if (normalizedMode === "replace") {
      const next = payload.notes.slice(0, MAX_NOTES);
      atomicWriteJson(targetPath, { version: 1, updatedAt: Date.now(), items: next });
      resetNotesCache();
      summary.notesAdded = next.length;
    } else {
      const existing = [
        ...listNotes({ archived: false }, env).items,
        ...listNotes({ archived: true }, env).items,
      ];
      const merged = mergeById(existing, payload.notes, { maxItems: MAX_NOTES, timestampKey: "updatedAt" });
      atomicWriteJson(targetPath, { version: 1, updatedAt: Date.now(), items: merged.items });
      resetNotesCache();
      summary.notesAdded = merged.added;
      summary.notesUpdated = merged.updated;
    }
  }

  // 4. 恢复待办清单
  if (includeTodos && Array.isArray(payload.todos)) {
    const targetPath = todosPath(env);
    if (normalizedMode === "replace") {
      const next = payload.todos.slice(0, MAX_TODOS);
      atomicWriteJson(targetPath, { version: 1, updatedAt: Date.now(), items: next });
      resetTodosCache();
      summary.todosAdded = next.length;
    } else {
      const existing = listTodos(env).items;
      const merged = mergeById(existing, payload.todos, { maxItems: MAX_TODOS, timestampKey: "createdAt" });
      atomicWriteJson(targetPath, { version: 1, updatedAt: Date.now(), items: merged.items });
      resetTodosCache();
      summary.todosAdded = merged.added;
      summary.todosUpdated = merged.updated;
    }
  }

  // 5. 恢复自定义声明式皮肤包（强制走白名单 SVG 安全净化）
  if (includePetPacks && Array.isArray(payload.petPacks)) {
    for (const pack of payload.petPacks.slice(0, MAX_PACKS)) {
      const res = installPetPack(pack, env);
      if (res.ok) {
        summary.packsInstalled += 1;
      } else {
        summary.packsRejected.push({
          id: String(pack?.id || "(unnamed)"),
          error: res.error,
          blocked: res.blocked ?? [],
        });
      }
    }
    resetPetPacksCache();
  }

  return {
    ok: true,
    dryRun: false,
    mode: normalizedMode,
    backupPath,
    compatibility: inspection.compatibility,
    warnings: inspection.warnings,
    summary,
  };
}
