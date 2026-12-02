import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  DEFAULT_REGISTRY,
  inspectLightweightHudTarball,
  parseArgs,
  readRepoVersions,
  syncRepoVersions,
  validateVersionSync,
} from "./release.mjs";

test("parseArgs parses split-track release flags, aliases and rejects invalid values", () => {
  const def = parseArgs([]);
  assert.equal(def.mode, "split");
  assert.equal(def.target, "all");
  assert.equal(def.registry, DEFAULT_REGISTRY);

  assert.equal(parseArgs(["--mode=ci"]).mode, "split");
  assert.equal(parseArgs(["--mode", "local"]).mode, "npm-only");
  assert.equal(parseArgs(["--mode=rust-only"]).mode, "rust-only");

  const custom = parseArgs(["--mode=npm-only", "--target", "hud", "--version", "v0.3.2", "--dry-run", "--build-rust", "--wait-ci", "--otp=123456"]);
  assert.equal(custom.mode, "npm-only");
  assert.equal(custom.target, "hud");
  assert.equal(custom.version, "0.3.2");
  assert.equal(custom.dryRun, true);
  assert.equal(custom.buildRust, true);
  assert.equal(custom.waitCi, true);
  assert.equal(custom.otp, "123456");

  assert.throws(() => parseArgs(["--mode", "nope"]));
  assert.throws(() => parseArgs(["--target", "other"]));
  assert.throws(() => parseArgs(["--version", "bad"]));
});

test("readRepoVersions, validateVersionSync and syncRepoVersions operate cleanly on temp workspace", () => {
  const dir = mkdtempSync(join(tmpdir(), "magpie-rel-"));
  try {
    mkdirSync(join(dir, "plugins", "magpie-hud", "desktop-rust"), { recursive: true });
    mkdirSync(join(dir, "plugins", "magpie-nest"), { recursive: true });
    writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "magpie-plugin-pack", version: "0.3.1" }));
    writeFileSync(join(dir, "plugins", "magpie-hud", "package.json"), JSON.stringify({ name: "magpie-hud", version: "0.3.1" }));
    writeFileSync(join(dir, "plugins", "magpie-nest", "package.json"), JSON.stringify({ name: "magpie-nest", version: "0.3.0" }));
    writeFileSync(join(dir, "plugins", "magpie-hud", "desktop-rust", "Cargo.toml"), '[package]\nname = "magpie-hud-native"\nversion = "0.3.1"\n');

    const vBefore = readRepoVersions(dir);
    assert.equal(validateVersionSync(vBefore, "hud").ok, true);
    assert.equal(validateVersionSync(vBefore, "all").ok, false);

    const vAfter = syncRepoVersions("0.3.2", dir);
    assert.deepEqual(vAfter, { root: "0.3.2", hud: "0.3.2", nest: "0.3.2", rust: "0.3.2" });
    assert.equal(validateVersionSync(vAfter, "all").ok, true);
    assert.match(readFileSync(join(dir, "plugins", "magpie-hud", "desktop-rust", "Cargo.toml"), "utf8"), /version = "0\.3\.2"/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("inspectLightweightHudTarball enforces small npm package without prebuilt binaries", () => {
  const light = inspectLightweightHudTarball(
    ["package/index.mjs", "package/lib/desktop.mjs", "package/desktop-rust/src/main.rs"],
    260 * 1024,
  );
  assert.equal(light.ok, true);
  assert.deepEqual(light.heavy, []);

  const heavy = inspectLightweightHudTarball(
    ["package/index.mjs", "package/lib/desktop.mjs", "package/desktop-rust/magpie-hud-native.exe"],
    3400 * 1024,
  );
  assert.equal(heavy.ok, false);
  assert.equal(heavy.heavy.length, 1);
  assert.equal(heavy.sizeOk, false);
});
