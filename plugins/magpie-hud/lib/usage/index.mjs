// list_quotas 的数据源：合并本机客户端（Claude/Codex）与 magpie 收集的全部 provider 额度。
import { readClaudeQuota } from "./claude.mjs";
import { readCodexQuota } from "./codex.mjs";
import { providerQuotas } from "./provider-quotas.mjs";

export async function listQuotas({ client } = {}) {
  const wanted = client ? [client] : ["claude", "codex"];
  const jobs = [];
  if (wanted.includes("claude")) jobs.push(["claude", readClaudeQuota()]);
  if (wanted.includes("codex")) jobs.push(["codex", readCodexQuota()]);
  const settled = await Promise.all(
    jobs.map(async ([name, job]) => [
      name,
      await job.catch((error) => ({ client: name, status: "failed", notice: String(error?.message ?? error) })),
    ]),
  );
  const wide = client ? null : providerQuotas();
  return {
    clients: settled.map(([, value]) => value),
    ...(wide ? { providers: wide.providers, providerTotals: wide.totals } : {}),
  };
}
