// OpenRouter 公开模型目录适配器：实时扫描 `:free` 零元大模型与免费算力羊毛。

const OPENROUTER_MODELS_URL = "https://openrouter.ai/api/v1/models";
const DEFAULT_TIMEOUT_MS = 6500;

/**
 * 从 OpenRouter `/api/v1/models` 响应中提取并按上线时间/上下文排序免费模型。
 */
export function parseOpenRouterFreeModels(json) {
  const all = Array.isArray(json?.data) ? json.data : [];
  const freeModels = [];
  for (const m of all) {
    if (!m?.id) continue;
    const promptZero = m.pricing?.prompt === "0" || Number(m.pricing?.prompt) === 0;
    const completionZero = m.pricing?.completion === "0" || Number(m.pricing?.completion) === 0;
    const isFree = m.id.endsWith(":free") || (promptZero && completionZero);
    if (!isFree || m.id === "openrouter/auto") continue;

    const vendor = m.id.includes("/") ? m.id.split("/")[0] : "openrouter";
    freeModels.push({
      id: m.id,
      name: m.name || m.id,
      vendor,
      contextLength: Number.isFinite(m.context_length) ? m.context_length : null,
      createdAt: Number.isFinite(m.created) ? new Date(m.created * 1000).toISOString() : null,
      createdTs: Number.isFinite(m.created) ? m.created : 0,
      description: typeof m.description === "string" ? m.description.slice(0, 180) : "",
      url: `https://openrouter.ai/${m.id.replace(/:free$/, "")}`,
      isFree: true,
      sourceId: "openrouter",
    });
  }
  freeModels.sort((a, b) => (b.createdTs - a.createdTs) || ((b.contextLength || 0) - (a.contextLength || 0)));
  return {
    totalModels: all.length,
    freeCount: freeModels.length,
    freeModels,
    sourceId: "openrouter",
  };
}

export async function fetchOpenRouterDeals({ fetchImpl = fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetchImpl(OPENROUTER_MODELS_URL, { signal: ac.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    return parseOpenRouterFreeModels(json);
  } finally {
    clearTimeout(timer);
  }
}
