// 社区国际情报兜底适配器：Hacker News AI 热帖（Algolia）与 Hugging Face 每日热门论文。

const DEFAULT_TIMEOUT_MS = 5500;

export function parseHnHits(json) {
  const hits = Array.isArray(json?.hits) ? json.hits : [];
  return hits
    .filter((h) => h?.objectID && h?.title)
    .map((h) => ({
      id: String(h.objectID),
      title: String(h.title),
      url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`,
      hnUrl: `https://news.ycombinator.com/item?id=${h.objectID}`,
      points: Number.isFinite(h.points) ? h.points : 0,
      comments: Number.isFinite(h.num_comments) ? h.num_comments : 0,
      author: h.author || "",
      createdAt: h.created_at || null,
      sourceId: "hn",
    }));
}

export function parseHfPapers(json) {
  const rows = Array.isArray(json) ? json : [];
  return rows
    .filter((r) => r?.paper?.id || r?.title)
    .map((r) => {
      const p = r.paper || {};
      const id = String(p.id || "");
      return {
        id,
        title: String(r.title || p.title || id),
        url: id ? `https://huggingface.co/papers/${id}` : "https://huggingface.co/papers",
        upvotes: Number.isFinite(p.upvotes) ? p.upvotes : 0,
        summary: String(p.ai_summary || r.summary || "").slice(0, 220),
        publishedAt: r.publishedAt || p.publishedAt || null,
        sourceId: "hf",
      };
    });
}

export async function fetchHnAi({ fetchImpl = fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const since = Math.floor((Date.now() - 7 * 86_400_000) / 1000);
  const url = `https://hn.algolia.com/api/v1/search?query=AI&tags=story&numericFilters=points>50,created_at_i>${since}&hitsPerPage=12`;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { signal: ac.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    return parseHnHits(json);
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchHfPapers({ fetchImpl = fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const url = "https://huggingface.co/api/daily_papers?limit=12";
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { signal: ac.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    return parseHfPapers(json);
  } finally {
    clearTimeout(timer);
  }
}
