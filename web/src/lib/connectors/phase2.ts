import type { Connector, ConnectorResult } from "./types";
import { fetchRss } from "./rss";

async function safeJson(url: string, headers: Record<string,string> = {}): Promise<any> {
  const res = await fetch(url, { signal: AbortSignal.timeout(12000), headers: { "User-Agent": "VOK.AI/1.0", ...headers } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
function trunc(s: any, n = 240): string {
  const t = (s ?? "").toString().replace(/\s+/g, " ").trim();
  return t.length > n ? t.slice(0, n) + "…" : t;
}

export const connectors: Record<string, Connector> = {};
function reg(id: string, label: string, category: string, homepage: string, search: (q: string, limit: number) => Promise<ConnectorResult[]>, requiresAuth = false) {
  connectors[id] = { meta: { id, label, category, homepage, phase: 2, implemented: true, requiresAuth, free: true }, search };
}

reg("europepmc", "Europe PMC", "Scientific research", "https://europepmc.org", async (q, limit) => {
  const data = await safeJson(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(q)}&format=json&pageSize=${limit}`);
  return (data?.resultList?.result || []).map((r: any) => ({
    source: "europepmc", sourceLabel: "Europe PMC", title: r.title,
    url: r.doi ? `https://doi.org/${r.doi}` : (r.pmid ? `https://pubmed.ncbi.nlm.nih.gov/${r.pmid}/` : "https://europepmc.org"),
    snippet: trunc(r.abstractText), publishedAt: r.pubYear,
    authors: r.authorString ? [r.authorString] : undefined,
  }));
});

reg("core", "CORE", "Scientific research", "https://core.ac.uk", async (q, limit) => {
  const key = process.env.CORE_API_KEY || "";
  if (!key) return [];
  const data = await safeJson(`https://api.core.ac.uk/v3/search/works?q=${encodeURIComponent(q)}&limit=${limit}`, { Authorization: `Bearer ${key}` });
  return (data?.results || []).map((r: any) => ({
    source: "core", sourceLabel: "CORE", title: r.title, url: r.downloadUrl || r.sourceFulltextUrls?.[0] || "https://core.ac.uk",
    snippet: trunc(r.abstract), publishedAt: r.publishedDate,
  }));
}, true);

reg("paperswithcode", "Papers with Code", "AI and machine learning", "https://paperswithcode.com", async (q, limit) => {
  const data = await safeJson(`https://paperswithcode.com/api/v1/papers/?q=${encodeURIComponent(q)}&page=1&items_per_page=${limit}`);
  return (data?.results || []).map((r: any) => ({
    source: "paperswithcode", sourceLabel: "Papers with Code", title: r.title,
    url: r.url_pdf || r.arxiv_id ? `https://arxiv.org/abs/${r.arxiv_id}` : "https://paperswithcode.com",
    snippet: trunc(r.abstract), publishedAt: r.published,
  }));
});

reg("gitlab", "GitLab", "Programming", "https://gitlab.com", async (q, limit) => {
  const data = await safeJson(`https://gitlab.com/api/v4/projects?search=${encodeURIComponent(q)}&per_page=${limit}&order_by=star_count`);
  return (Array.isArray(data) ? data : []).map((r: any) => ({
    source: "gitlab", sourceLabel: "GitLab", title: r.path_with_namespace, url: r.web_url,
    snippet: trunc(r.description),
  }));
});

reg("biorxiv", "bioRxiv", "Scientific research", "https://www.biorxiv.org", async (q, limit) => {
  const data = await safeJson(`https://api.biorxiv.org/details/biorxiv/2024-01-01/2025-12-31/0/${limit}`);
  const coll = data?.collection || [];
  return coll.filter((r: any) => (r.title || "").toLowerCase().includes(q.toLowerCase()) || (r.abstract || "").toLowerCase().includes(q.toLowerCase())).slice(0, limit).map((r: any) => ({
    source: "biorxiv", sourceLabel: "bioRxiv", title: r.title,
    url: `https://doi.org/${r.doi}`, snippet: trunc(r.abstract), publishedAt: r.date,
  }));
});

reg("medrxiv", "medRxiv", "Scientific research", "https://www.medrxiv.org", async (q, limit) => {
  const data = await safeJson(`https://api.medrxiv.org/details/medrxiv/2024-01-01/2025-12-31/0/${limit}`);
  const coll = data?.collection || [];
  return coll.filter((r: any) => (r.title || "").toLowerCase().includes(q.toLowerCase()) || (r.abstract || "").toLowerCase().includes(q.toLowerCase())).slice(0, limit).map((r: any) => ({
    source: "medrxiv", sourceLabel: "medRxiv", title: r.title,
    url: `https://doi.org/${r.doi}`, snippet: trunc(r.abstract), publishedAt: r.date,
  }));
});

reg("owid", "Our World in Data", "Government and statistics", "https://ourworldindata.org", async (q, limit) => {
  const data = await safeJson(`https://ourworldindata.org/search.json?q=${encodeURIComponent(q)}`);
  const items = Array.isArray(data) ? data : (data?.results || data?.items || []);
  return items.slice(0, limit).map((r: any) => ({
    source: "owid", sourceLabel: "Our World in Data", title: r.title || r.name,
    url: r.url || r.slug ? `https://ourworldindata.org/${r.slug}` : "https://ourworldindata.org",
    snippet: trunc(r.description || r.subtitle),
  }));
});

reg("microsoftlearn", "Microsoft Learn", "Programming", "https://learn.microsoft.com", async (q, limit) => {
  const data = await safeJson(`https://learn.microsoft.com/api/search?search=${encodeURIComponent(q)}&locale=en-us&%24top=${limit}`);
  const items = data?.results || data?.value || [];
  return items.slice(0, limit).map((r: any) => ({
    source: "microsoftlearn", sourceLabel: "Microsoft Learn", title: r.title,
    url: r.url, snippet: trunc(r.description || r.summary),
  }));
});

reg("googlebooks", "Google Books", "Books and libraries", "https://books.google.com", async (q, limit) => {
  const key = process.env.GOOGLE_BOOKS_API_KEY || "";
  const url = `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&maxResults=${limit}${key ? `&key=${key}` : ""}`;
  const data = await safeJson(url);
  return (data?.items || []).map((r: any) => ({
    source: "googlebooks", sourceLabel: "Google Books", title: r.volumeInfo?.title,
    url: r.volumeInfo?.infoLink, snippet: trunc(r.volumeInfo?.description),
    authors: r.volumeInfo?.authors, publishedAt: r.volumeInfo?.publishedDate,
  }));
}, true);
