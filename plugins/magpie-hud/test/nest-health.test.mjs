import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { readNestHealth } from "../lib/nest-health.mjs";
import { listQuotas } from "../lib/usage/index.mjs";

test("readNestHealth returns empty when absent and filters expired cooldowns", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hud-nest-health-"));
  const file = path.join(tmp, "nest-health.json");
  const prev = process.env.MAGPIE_NEST_HEALTH_FILE;
  process.env.MAGPIE_NEST_HEALTH_FILE = file;
  try {
    assert.deepEqual(readNestHealth(1000).cooldowns, []);

    fs.writeFileSync(
      file,
      JSON.stringify({
        version: 1,
        updatedAt: 1000,
        cooldowns: [
          { provider: "doubao", label: "豆包", until: 61_000, strikes: 1, reason: "710022004" },
          { provider: "glm", label: "GLM", until: 500, strikes: 1, reason: "expired" },
        ],
      }),
    );
    const snap = readNestHealth(1000);
    assert.equal(snap.cooldowns.length, 1);
    assert.equal(snap.cooldowns[0].provider, "doubao");
    assert.equal(snap.cooldowns[0].remainingSec, 60);
  } finally {
    if (prev === undefined) delete process.env.MAGPIE_NEST_HEALTH_FILE;
    else process.env.MAGPIE_NEST_HEALTH_FILE = prev;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("listQuotas includes magpie provider quotas alongside client quotas", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hud-list-quotas-"));
  const qFile = path.join(tmp, "quotas.json");
  fs.writeFileSync(
    qFile,
    JSON.stringify({
      "inkstone/ada": {
        quota: {
          provider: "inkstone",
          name: "书生·端砚",
          plan: "Pro",
          user: "ada",
          windows: [{ name: "5 小时", amount: 20, limit: 100 }],
        },
      },
    }),
  );
  const prevQ = process.env.MAGPIE_QUOTAS_JSON;
  const prevH = process.env.MAGPIE_AGENTS_HOME;
  process.env.MAGPIE_QUOTAS_JSON = qFile;
  process.env.MAGPIE_AGENTS_HOME = tmp;
  try {
    const out = await listQuotas();
    assert.ok(Array.isArray(out.clients));
    assert.ok(Array.isArray(out.providers));
    assert.equal(out.providers.length, 1);
    assert.equal(out.providers[0].provider, "inkstone");
  } finally {
    if (prevQ === undefined) delete process.env.MAGPIE_QUOTAS_JSON;
    else process.env.MAGPIE_QUOTAS_JSON = prevQ;
    if (prevH === undefined) delete process.env.MAGPIE_AGENTS_HOME;
    else process.env.MAGPIE_AGENTS_HOME = prevH;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
