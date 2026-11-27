// 零耦合读取鹊巢（magpie-nest）的风控冷却快照：~/.magpie-agents/nest-health.json。
//
// 文件仅由 magpie-nest 的 RiskGuard 在账号命中风控冷却时原子写入，不含任何密钥或 token。
// 未安装 magpie-nest 或文件不存在时安静返回空数组，绝不报错、绝不影响鹊楼独立运行。
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export function nestHealthPath() {
  if (process.env.MAGPIE_NEST_HEALTH_FILE === "none") return null;
  if (process.env.MAGPIE_NEST_HEALTH_FILE) return process.env.MAGPIE_NEST_HEALTH_FILE;
  const home = process.env.MAGPIE_AGENTS_HOME || homedir();
  return join(home, ".magpie-agents", "nest-health.json");
}

export function readNestHealth(nowMs = Date.now()) {
  const file = nestHealthPath();
  if (!file || !existsSync(file)) return { cooldowns: [], updatedAt: null };
  try {
    const raw = JSON.parse(readFileSync(file, "utf8"));
    const rows = Array.isArray(raw?.cooldowns) ? raw.cooldowns : [];
    const active = [];
    for (const item of rows) {
      const until = Number(item?.until) || 0;
      const remMs = until - nowMs;
      if (remMs <= 0) continue;
      active.push({
        provider: String(item.provider || "unknown"),
        accountHash: String(item.accountHash || ""),
        label: String(item.label || item.provider || "渠道"),
        strikes: Number(item.strikes) || 1,
        until,
        remainingSec: Math.max(1, Math.ceil(remMs / 1000)),
        reason: String(item.reason || "风控冷却"),
      });
    }
    active.sort((a, b) => a.remainingSec - b.remainingSec);
    return {
      cooldowns: active,
      updatedAt: Number.isFinite(raw?.updatedAt) ? raw.updatedAt : null,
    };
  } catch {
    return { cooldowns: [], updatedAt: null };
  }
}
