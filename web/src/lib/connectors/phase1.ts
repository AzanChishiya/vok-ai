import type { Connector, ConnectorResult } from "./types";

async function safeJson(url: string): Promise<any> {
  const res = await fetch(url, { signal: AbortSignal.timeout(12000), headers: { "User-Agent": "VOK.AI/1.0" } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function trunc(s: any, n = 240): string {
  const t = (s ?? "").toString().replace(/\s+/g, " ").trim();
  return t.length > n ? t.slice(0, n) + "…" : t;
}

export const connectors: Record<string, Connector> = {};

function reg(id: string, label: string, category: string, homepage: string, search: (q: string, limit: number) => Promise<ConnectorResult[]>) {
  connectors[id] = { meta: { id, label, category, homepage, phase: 1, implemented: true, requiresAuth: false, free: true }, search };
}

reg("wikipedia", "Wikipedia", "Encyclopedia", "https://www.wikipedia.org", async (q, limit) => {
  const data = await safeJson(`https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(q)}&srlimit=${limit}&format=json&origin=*`);
  return (data?.query?.search || []).map((r: any) => ({
    source: "wikipedia", sourceLabel: "Wikipedia", title: r.title, url: `https://en.wikipedia.org/wiki/${encodeURIComponent(r.title.replace(/ /g, "_"))}`,
    snippet: trunc(r.snippet?.replace(/<[^>]+>/g, "")),
  }));
});

reg("internetarchive", "Internet Archive", "Digital library", "https://archive.org", async (q, limit) => {
  const data = await safeJson(`https://archive.org/advancedsearch.php?q=${encodeURIComponent(q)}&fl[]=identifier&fl[]=title&fl[]=description&fl[]=mediatype&rows=${limit}&output=json`);
  return (data?.response?.docs || []).map((r: any) => ({
    source: "internetarchive", sourceLabel: "Internet Archive", title: r.title || r.identifier,
    url: `https://archive.org/details/${r.identifier}`,
    snippet: trunc(r.description),
  }));
});

reg("arxiv", "arXiv", "Scientific research", "https://arxiv.org", async (q, limit) => {
  const res = await fetch(`http://export.arxiv.org/api/query?search_query=all:${encodeURIComponent(q)}&start=0&max_results=${limit}`, { signal: AbortSignal.timeout(12000) });
  const text = await res.text();
  const entries = [...text.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map((m) => m[1]);
  return entries.map((e) => {
    const title = e.match(/<title>([\s\S]*?)<\/title>/)?.[1]?.replace(/\s+/g, " ").trim() || "";
    const id = e.match(/<id>([\s\S]*?)<\/id>/)?.[1]?.trim() || "";
    const summary = e.match(/<summary>([\s\S]*?)<\/summary>/)?.[1]?.replace(/\s+/g, " ").trim() || "";
    const published = e.match(/<published>([\s\S]*?)<\/published>/)?.[1]?.trim();
    return { source: "arxiv", sourceLabel: "arXiv", title, url: id, snippet: trunc(summary), publishedAt: published };
  });
});

reg("semanticscholar", "Semantic Scholar", "Scientific research", "https://www.semanticscholar.org", async (q, limit) => {
  const data = await safeJson(`https://api.semanticscholar.org/graph/v1/paper/search?query=${encodeURIComponent(q)}&limit=${limit}&fields=title,url,abstract,year,authors`);
  return (data?.data || []).map((r: any) => ({
    source: "semanticscholar", sourceLabel: "Semantic Scholar", title: r.title,
    url: r.url || `https://www.semanticscholar.org/paper/${r.paperId}`,
    snippet: trunc(r.abstract), publishedAt: r.year ? String(r.year) : undefined,
    authors: (r.authors || []).map((a: any) => a.name),
  }));
});

reg("openalex", "OpenAlex", "Scientific research", "https://openalex.org", async (q, limit) => {
  const data = await safeJson(`https://api.openalex.org/works?search=${encodeURIComponent(q)}&per-page=${limit}`);
  return (data?.results || []).map((r: any) => ({
    source: "openalex", sourceLabel: "OpenAlex", title: r.display_name,
    url: r.id?.replace("https://openalex.org/", "https://openalex.org/works/") || r.id,
    snippet: trunc(r.abstract_inverted_index ? Object.keys(r.abstract_inverted_index).slice(0, 40).join(" ") : ""),
    publishedAt: r.publication_date,
  }));
});

reg("crossref", "Crossref", "Scientific research", "https://www.crossref.org", async (q, limit) => {
  const data = await safeJson(`https://api.crossref.org/works?query=${encodeURIComponent(q)}&rows=${limit}`);
  return (data?.message?.items || []).map((r: any) => ({
    source: "crossref", sourceLabel: "Crossref", title: (r.title || [])[0],
    url: r.URL, snippet: trunc(r.abstract?.replace(/<[^>]+>/g, "")),
    publishedAt: r.published?.["date-parts"]?.[0]?.join("-"),
  }));
});

reg("pubmed", "PubMed", "Scientific research", "https://pubmed.ncbi.nlm.nih.gov", async (q, limit) => {
  const search = await safeJson(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&term=${encodeURIComponent(q)}&retmax=${limit}&retmode=json`);
  const ids = search?.esearchresult?.idlist || [];
  if (!ids.length) return [];
  const sum = await safeJson(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&id=${ids.join(",")}&retmode=json`);
  return ids.map((id: string) => {
    const r = sum?.result?.[id] || {};
    return { source: "pubmed", sourceLabel: "PubMed", title: r.title, url: `https://pubmed.ncbi.nlm.nih.gov/${id}/`,
      snippet: trunc(r.source || ""), publishedAt: r.pubdate };
  });
});

reg("gutenberg", "Project Gutenberg", "Books and libraries", "https://www.gutenberg.org", async (q, limit) => {
  const data = await safeJson(`https://gutendex.com/books?search=${encodeURIComponent(q)}`);
  return (data?.results || []).slice(0, limit).map((r: any) => ({
    source: "gutenberg", sourceLabel: "Project Gutenberg", title: r.title,
    url: r.formats?.["text/html"] || r.formats?.["text/plain; charset=utf-8"] || `https://www.gutenberg.org/ebooks/${r.id}`,
    snippet: trunc((r.subjects || []).join(", ")),
    authors: (r.authors || []).map((a: any) => a.name),
  }));
});

reg("openlibrary", "Open Library", "Books and libraries", "https://openlibrary.org", async (q, limit) => {
  const data = await safeJson(`https://openlibrary.org/search.json?q=${encodeURIComponent(q)}&limit=${limit}`);
  return (data?.docs || []).map((r: any) => ({
    source: "openlibrary", sourceLabel: "Open Library", title: r.title,
    url: `https://openlibrary.org${r.key}`,
    snippet: trunc((r.author_name || []).join(", ")),
    publishedAt: r.first_publish_year ? String(r.first_publish_year) : undefined,
    authors: r.author_name,
  }));
});

reg("github", "GitHub", "Programming", "https://github.com", async (q, limit) => {
  const data = await safeJson(`https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&per_page=${limit}`);
  return (data?.items || []).map((r: any) => ({
    source: "github", sourceLabel: "GitHub", title: r.full_name, url: r.html_url,
    snippet: trunc(r.description), license: r.license?.spdx_id,
  }));
});

reg("stackoverflow", "Stack Overflow", "Programming", "https://stackoverflow.com", async (q, limit) => {
  const data = await safeJson(`https://api.stackexchange.com/2.3/search?order=desc&sort=relevance&intitle=${encodeURIComponent(q)}&site=stackoverflow&pagesize=${limit}`);
  return (data?.items || []).map((r: any) => ({
    source: "stackoverflow", sourceLabel: "Stack Overflow", title: r.title,
    url: r.link, snippet: trunc(r.body?.replace(/<[^>]+>/g, "")),
  }));
});

reg("mdn", "MDN Web Docs", "Programming", "https://developer.mozilla.org", async (q, limit) => {
  const data = await safeJson(`https://developer.mozilla.org/api/v1/search?q=${encodeURIComponent(q)}&locale=en-US&limit=${limit}`);
  return (data?.documents || []).map((r: any) => ({
    source: "mdn", sourceLabel: "MDN", title: r.title, url: `https://developer.mozilla.org${r.mdn_url}`,
    snippet: trunc(r.summary),
  }));
});

reg("huggingface", "Hugging Face", "AI and machine learning", "https://huggingface.co", async (q, limit) => {
  const data = await safeJson(`https://huggingface.co/api/models?search=${encodeURIComponent(q)}&limit=${limit}`);
  return (Array.isArray(data) ? data : []).map((r: any) => ({
    source: "huggingface", sourceLabel: "Hugging Face", title: r.modelId || r.id,
    url: `https://huggingface.co/${r.modelId || r.id}`,
    snippet: trunc(r.pipeline_tag || ""),
    license: r.license,
  }));
});
