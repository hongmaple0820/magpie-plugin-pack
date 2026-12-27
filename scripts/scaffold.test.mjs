import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createScaffold, runScaffoldCli, verifyScaffold } from "./scaffold.mjs";

test("scaffold creates and verifies pet-pack, channel, and hud-panel templates", async () => {
  const work = mkdtempSync(join(tmpdir(), "magpie-scaffold-"));
  try {
    // 1. pet-pack
    const petRes = createScaffold({
      type: "pet-pack",
      id: "starlight-bird",
      name: "星光鹊",
      author: "tester",
      outDir: work,
    });
    assert.equal(petRes.ok, true);
    assert.ok(existsSync(join(petRes.dir, "pack.json")));
    const petCheck = await verifyScaffold({ type: "pet-pack", dir: petRes.dir });
    assert.equal(petCheck.ok, true, `pet-pack 应通过校验: ${petCheck.issues.join("; ")}`);

    // 2. channel
    const chRes = createScaffold({
      type: "channel",
      id: "demo-llm",
      name: "Demo LLM",
      author: "tester",
      outDir: work,
    });
    assert.equal(chRes.ok, true);
    assert.ok(existsSync(join(chRes.dir, "index.mjs")));
    assert.ok(existsSync(join(chRes.dir, "test.mjs")));
    const chCheck = await verifyScaffold({ type: "channel", dir: chRes.dir });
    assert.equal(chCheck.ok, true, `channel 应通过校验: ${chCheck.issues.join("; ")}`);

    // 3. hud-panel
    const panelRes = createScaffold({
      type: "hud-panel",
      id: "quota-mini",
      name: "额度小窗",
      author: "tester",
      outDir: work,
    });
    assert.equal(panelRes.ok, true);
    assert.ok(existsSync(join(panelRes.dir, "manifest.json")));
    assert.ok(existsSync(join(panelRes.dir, "panel.html")));
    assert.ok(existsSync(join(panelRes.dir, "panel.mjs")));
    const panelCheck = await verifyScaffold({ type: "hud-panel", dir: panelRes.dir });
    assert.equal(panelCheck.ok, true, `hud-panel 应通过校验: ${panelCheck.issues.join("; ")}`);

    // CLI create + verify JSON mode
    const cliCreate = await runScaffoldCli([
      "create",
      "--type", "pet-pack",
      "--id", "cli-bird",
      "--out-dir", work,
      "--json",
    ]);
    assert.equal(cliCreate.exitCode, 0);
    const cliVerify = await runScaffoldCli([
      "verify",
      "--type", "pet-pack",
      "--dir", join(work, "cli-bird"),
      "--json",
    ]);
    assert.equal(cliVerify.exitCode, 0);
    assert.equal(cliVerify.result.ok, true);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("scaffold safety verifier blocks XSS pet-pack, unsafe channel code, and inline-script HUD panels", async () => {
  const work = mkdtempSync(join(tmpdir(), "magpie-scaffold-neg-"));
  try {
    // 1. 恶意 SVG 皮肤包必须被拦截
    const pet = createScaffold({ type: "pet-pack", id: "bad-pack", outDir: work });
    const packObj = JSON.parse(readFileSync(join(pet.dir, "pack.json"), "utf8"));
    packObj.svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><circle cx="64" cy="64" r="30" onclick="alert(1)"/></svg>';
    writeFileSync(join(pet.dir, "pack.json"), JSON.stringify(packObj, null, 2));
    const petBad = await verifyScaffold({ type: "pet-pack", dir: pet.dir });
    assert.equal(petBad.ok, false);
    assert.match(petBad.issues.join(";"), /SVG 安全校验未通过/);

    // 2. 渠道包含 eval 或缺少 auth.loader 必须被拦截
    const ch = createScaffold({ type: "channel", id: "bad-chan", outDir: work });
    writeFileSync(
      join(ch.dir, "index.mjs"),
      'export async function BadPlugin() { eval("1+1"); return { async config() {}, auth: { provider: "bad" } }; }\n',
    );
    const chBad = await verifyScaffold({ type: "channel", dir: ch.dir });
    assert.equal(chBad.ok, false);
    assert.match(chBad.issues.join(";"), /eval-call/);
    assert.match(chBad.issues.join(";"), /auth\.loader/);

    // 3. 面板含内联脚本或 innerHTML 必须被拦截
    const panel = createScaffold({ type: "hud-panel", id: "bad-panel", outDir: work });
    writeFileSync(
      join(panel.dir, "panel.html"),
      '<!doctype html><html><body><script>alert(1)</script></body></html>',
    );
    writeFileSync(
      join(panel.dir, "panel.mjs"),
      'export function x(el) { el.innerHTML = "<b>xss</b>"; }\n',
    );
    const panelBad = await verifyScaffold({ type: "hud-panel", dir: panel.dir });
    assert.equal(panelBad.ok, false);
    assert.match(panelBad.issues.join(";"), /Content-Security-Policy/);
    assert.match(panelBad.issues.join(";"), /inline-script/);
    assert.match(panelBad.issues.join(";"), /unsafe-innerhtml/);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});
