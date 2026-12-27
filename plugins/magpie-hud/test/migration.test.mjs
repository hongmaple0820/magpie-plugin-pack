import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Writable } from "node:stream";
import {
  MIGRATION_FORMAT,
  exportMigrationBundle,
  importMigrationBundle,
  inspectMigrationBundle,
} from "../lib/migration.mjs";
import { addNote, listNotes, resetNotesCache } from "../lib/notes.mjs";
import { installPetPack, listPetPacks, resetPetPacksCache } from "../lib/pet-packs.mjs";
import { resetSettingsCache, writeSettings } from "../lib/settings.mjs";
import { addTodo, listTodos, resetTodosCache } from "../lib/todos.mjs";
import { createPageService } from "../lib/pageservice.mjs";
import { runStandaloneCli } from "../lib/standalone.mjs";

const CLEAN_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><circle cx="64" cy="64" r="44" fill="#32d583"/></svg>`;
const EVIL_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><script>alert(1)</script><circle cx="64" cy="64" r="44" fill="#f00"/></svg>`;

function makeEnv(homeDir) {
  return {
    ...process.env,
    HOME: homeDir,
    USERPROFILE: homeDir,
    MAGPIE_AGENTS_HOME: homeDir,
    MAGPIE_HUD_SETTINGS: join(homeDir, "hud-settings.json"),
    MAGPIE_HUD_NOTES: join(homeDir, "pet-notes.json"),
    MAGPIE_HUD_TODOS: join(homeDir, "todos.json"),
    MAGPIE_HUD_PET_PACKS: join(homeDir, "pet-packs"),
    MAGPIE_HUD_OFFLINE: "1",
  };
}

function captureStream() {
  let buf = "";
  const stream = new Writable({
    write(chunk, _enc, cb) {
      buf += String(chunk);
      cb();
    },
  });
  return { stream, text: () => buf };
}

test("migration export/inspect/import transfers settings, notes, todos, and pet packs across machines safely", () => {
  const srcHome = mkdtempSync(join(tmpdir(), "mh-mig-src-"));
  const dstHome = mkdtempSync(join(tmpdir(), "mh-mig-dst-"));
  const srcEnv = makeEnv(srcHome);
  const dstEnv = makeEnv(dstHome);
  const prevSettings = process.env.MAGPIE_HUD_SETTINGS;

  try {
    // 1. 源机器写入设置（含敏感 sttApiKey 和硬件 screen）、便签、待办和自定义皮肤包
    process.env.MAGPIE_HUD_SETTINGS = srcEnv.MAGPIE_HUD_SETTINGS;
    resetSettingsCache();
    writeSettings({
      theme: "light",
      currency: "CNY",
      screen: "DISPLAY_SRC_ONLY",
      pet: { skin: "pack:jade-bird", sttApiKey: "sk-secret-src-key" },
    });
    addNote({ title: "部署清单", body: "检查 Ed25519 公钥", category: "ops", pinned: true }, srcEnv);
    addTodo({ text: "给新电脑同步鹊楼", priority: "high" }, srcEnv);
    const packRes = installPetPack({ id: "jade-bird", name: "翠羽鹊", desc: "社区测试皮肤", svg: CLEAN_SVG }, srcEnv);
    assert.equal(packRes.ok, true);

    // 2. 默认脱敏导出
    const bundle = exportMigrationBundle({ env: srcEnv });
    assert.equal(bundle.format, MIGRATION_FORMAT);
    assert.equal(bundle.counts.notes, 1);
    assert.equal(bundle.counts.todos, 1);
    assert.equal(bundle.counts.petPacks, 1);
    assert.equal(bundle.payload.settings.pet.sttApiKey, "", "默认导出必须脱敏 sttApiKey");
    assert.equal(bundle.payload.settings.screen, "", "跨机导出应清空硬件 screen ID");
    assert.deepEqual(bundle.redactedFields, ["pet.sttApiKey"]);

    // 3. 篡改校验和应被 inspect & import 拦截
    const tampered = JSON.parse(JSON.stringify(bundle));
    tampered.payload.notes[0].title = "被篡改";
    const badInspect = inspectMigrationBundle(tampered);
    assert.equal(badInspect.ok, false);
    assert.match(badInspect.errors.join(";"), /SHA-256/);

    // 4. 版本兼容性提示（模拟来自高版本 9.0.0）
    const futureBundle = JSON.parse(JSON.stringify(bundle));
    futureBundle.appVersion = "9.0.0";
    const futureInspect = inspectMigrationBundle(futureBundle, { currentVersion: "0.5.1" });
    assert.equal(futureInspect.ok, true);
    assert.equal(futureInspect.compatibility.status, "newer-major");
    assert.ok(futureInspect.warnings.length >= 1);

    // 5. 目标机器已有本地密钥与一条便签，以 merge 模式导入
    process.env.MAGPIE_HUD_SETTINGS = dstEnv.MAGPIE_HUD_SETTINGS;
    resetSettingsCache();
    writeSettings({ theme: "dark", pet: { sttApiKey: "sk-keep-dst-local-key" } });
    addNote({ title: "本机原有便签", body: "保留我" }, dstEnv);

    // dryRun 不落盘
    const dry = importMigrationBundle(bundle, { mode: "merge", dryRun: true, env: dstEnv });
    assert.equal(dry.ok, true);
    assert.equal(dry.dryRun, true);
    assert.equal(listNotes({}, dstEnv).items.length, 1);

    // 正式 merge 导入
    const imported = importMigrationBundle(bundle, { mode: "merge", env: dstEnv });
    assert.equal(imported.ok, true);
    assert.ok(imported.backupPath && existsSync(imported.backupPath), "导入前必须生成自动快照备份");
    assert.equal(imported.summary.settingsApplied, true);
    assert.equal(imported.summary.notesAdded, 1);
    assert.equal(imported.summary.todosAdded, 1);
    assert.equal(imported.summary.packsInstalled, 1);

    // 验证合并结果：主题更新为 light、本机 sttApiKey 保留、两条便签都在、皮肤包已安装
    const dstSettings = JSON.parse(readFileSync(dstEnv.MAGPIE_HUD_SETTINGS, "utf8"));
    assert.equal(dstSettings.theme, "light");
    assert.equal(dstSettings.currency, "CNY");
    assert.equal(dstSettings.pet.sttApiKey, "sk-keep-dst-local-key", "merge 模式下导入脱敏字段不得抹掉本机密钥");
    assert.equal(listNotes({}, dstEnv).items.length, 2);
    assert.equal(listTodos(dstEnv).items.length, 1);
    assert.equal(listPetPacks(dstEnv).packs.some((p) => p.id === "jade-bird"), true);

    // 6. 含恶意 XSS SVG 皮肤包的迁移包：合法部分可导入，恶意皮肤包 100% 拦截
    const evilBundle = exportMigrationBundle({ env: srcEnv });
    evilBundle.payload.petPacks.push({ id: "xss-pack", name: "Evil", svg: EVIL_SVG });
    delete evilBundle.checksum;
    const evilRes = importMigrationBundle(evilBundle, { mode: "merge", createBackup: false, env: dstEnv });
    assert.equal(evilRes.ok, true);
    assert.equal(evilRes.summary.packsRejected.length, 1);
    assert.equal(evilRes.summary.packsRejected[0].id, "xss-pack");
    assert.equal(listPetPacks(dstEnv).packs.some((p) => p.id === "xss-pack"), false);

    // 7. replace 模式覆盖便签列表
    const replaced = importMigrationBundle(bundle, { mode: "replace", createBackup: false, env: dstEnv });
    assert.equal(replaced.ok, true);
    assert.equal(listNotes({}, dstEnv).items.length, 1);
    assert.equal(listNotes({}, dstEnv).items[0].title, "部署清单");
  } finally {
    if (prevSettings === undefined) delete process.env.MAGPIE_HUD_SETTINGS;
    else process.env.MAGPIE_HUD_SETTINGS = prevSettings;
    resetSettingsCache();
    resetNotesCache();
    resetTodosCache();
    resetPetPacksCache();
    rmSync(srcHome, { recursive: true, force: true });
    rmSync(dstHome, { recursive: true, force: true });
  }
});

test("HTTP /api/migration/* and standalone CLI export/import work end-to-end", async () => {
  const work = mkdtempSync(join(tmpdir(), "mh-mig-http-"));
  const env = makeEnv(work);
  const prevEnv = {
    MAGPIE_AGENTS_HOME: process.env.MAGPIE_AGENTS_HOME,
    MAGPIE_HUD_SETTINGS: process.env.MAGPIE_HUD_SETTINGS,
    MAGPIE_HUD_NOTES: process.env.MAGPIE_HUD_NOTES,
    MAGPIE_HUD_TODOS: process.env.MAGPIE_HUD_TODOS,
    MAGPIE_HUD_PET_PACKS: process.env.MAGPIE_HUD_PET_PACKS,
  };
  Object.assign(process.env, {
    MAGPIE_AGENTS_HOME: env.MAGPIE_AGENTS_HOME,
    MAGPIE_HUD_SETTINGS: env.MAGPIE_HUD_SETTINGS,
    MAGPIE_HUD_NOTES: env.MAGPIE_HUD_NOTES,
    MAGPIE_HUD_TODOS: env.MAGPIE_HUD_TODOS,
    MAGPIE_HUD_PET_PACKS: env.MAGPIE_HUD_PET_PACKS,
  });
  resetSettingsCache();
  resetNotesCache();
  resetTodosCache();
  resetPetPacksCache();

  const svc = createPageService({ port: 0, engine: null });
  const port = await svc.start();
  try {
    addNote({ title: "HTTP 迁移测试", body: "hello migration" });
    const base = `http://127.0.0.1:${port}`;
    const expRes = await fetch(`${base}/api/migration/export`);
    assert.equal(expRes.status, 200);
    const bundle = await expRes.json();
    assert.equal(bundle.format, MIGRATION_FORMAT);
    assert.equal(bundle.counts.notes, 1);

    const insRes = await fetch(`${base}/api/migration/inspect`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ bundle }),
    });
    assert.equal(insRes.status, 200);
    const inspected = await insRes.json();
    assert.equal(inspected.ok, true);

    const impRes = await fetch(`${base}/api/migration/import`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ bundle, mode: "merge", dryRun: true }),
    });
    assert.equal(impRes.status, 200);
    const imported = await impRes.json();
    assert.equal(imported.ok, true);
    assert.equal(imported.dryRun, true);

    // 独立 CLI export & import --dry-run
    const outFile = join(work, "exported-cli.json");
    const out1 = captureStream();
    const err1 = captureStream();
    const cliExp = await runStandaloneCli(["export", "--out", outFile, "--json"], {
      env,
      stdout: out1.stream,
      stderr: err1.stream,
    });
    assert.equal(cliExp.exitCode, 0);
    assert.ok(existsSync(outFile));

    const out2 = captureStream();
    const err2 = captureStream();
    const cliImp = await runStandaloneCli(["import", "--file", outFile, "--dry-run", "--json"], {
      env,
      stdout: out2.stream,
      stderr: err2.stream,
    });
    assert.equal(cliImp.exitCode, 0);
    assert.equal(JSON.parse(out2.text()).ok, true);
  } finally {
    await svc.stop();
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    resetSettingsCache();
    resetNotesCache();
    resetTodosCache();
    resetPetPacksCache();
    rmSync(work, { recursive: true, force: true });
  }
});
