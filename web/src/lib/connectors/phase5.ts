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
  connectors[id] = { meta: { id, label, category, homepage, phase: 5, implemented: true, requiresAuth, free: true }, search };
}

reg("wikisource", "Wikisource", "Books and libraries", "https://wikisource.org", async (q, limit) => {
  const data = await safeJson(`https://wikisource.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(q)}&srlimit=${limit}&format=json&origin=*`);
  return (data?.query?.search || []).map((r: any) => ({
    source: "wikisource", sourceLabel: "Wikisource", title: r.title,
    url: `https://wikisource.org/wiki/${encodeURIComponent(r.title.replace(/ /g, "_"))}`,
    snippet: trunc(r.snippet?.replace(/<[^>]+>/g, "")),
  }));
});

reg("nasaads", "NASA ADS", "Scientific research", "https://ui.adsabs.harvard.edu", async (q, limit) => {
  const key = process.env.NASA_ADS_API_KEY || "";
  if (!key) return [];
  const data = await safeJson(`https://api.adsabs.harvard.edu/v1/search/query?q=${encodeURIComponent(q)}&rows=${limit}`, { Authorization: `Bearer ${key}` });
  return (data?.response?.docs || []).map((r: any) => ({
    source: "nasaads", sourceLabel: "NASA ADS", title: r.title?.[0], url: `https://ui.adsabs.harvard.edu/abs/${r.bibcode}`,
    snippet: trunc(r.abstract), publishedAt: r.pubdate,
  }));
}, true);

reg("hathitrust", "HathiTrust", "Books and libraries", "https://www.hathitrust.org", async (q, limit) => {
  const data = await safeJson(`https://catalog.hathitrust.org/api/volumes/full/json/${encodeURIComponent(q)}?a=srchls&lmt=${limit}`);
  const items = data?.items || data?.records || [];
  return (Array.isArray(items) ? items : []).slice(0, limit).map((r: any) => ({
    source: "hathitrust", sourceLabel: "HathiTrust", title: r.title || r.recordURL,
    url: r.recordURL || "https://catalog.hathitrust.org", snippet: trunc(r.author || r.publisher),
  }));
});

reg("standardebooks", "Standard Ebooks", "Books and libraries", "https://standardebooks.org", async (q, limit) => {
  const data = await safeJson("https://standardebooks.org/ebooks");
  const items = Array.isArray(data) ? data : (data?.ebooks || []);
  const ql = q.toLowerCase();
  return items.filter((r: any) => (r.title || "").toLowerCase().includes(ql) || (r.author || "").toLowerCase().includes(ql)).slice(0, limit).map((r: any) => ({
    source: "standardebooks", sourceLabel: "Standard Ebooks", title: r.title,
    url: r.url || `https://standardebooks.org/ebooks/${r.slug || ""}`, snippet: trunc(r.author),
  }));
});

reg("mitrecve", "MITRE CVE", "Cybersecurity", "https://cve.mitre.org", async (q, limit) => {
  const data = await safeJson(`https://services.nvd.nist.gov/rest/json/cves/2.0?keywordSearch=${encodeURIComponent(q)}&resultsPerPage=${limit}`);
  return (data?.vulnerabilities || []).map((v: any) => {
    const cve = v.cve;
    return { source: "mitrecve", sourceLabel: "MITRE CVE", title: cve?.id, url: `https://cve.mitre.org/cgi-bin/cvename.cgi?name=${cve?.id}`,
      snippet: trunc(cve?.descriptions?.[0]?.value), publishedAt: cve?.published };
  });
});

reg("projectzero", "Google Project Zero", "Cybersecurity", "https://googleprojectzero.blogspot.com", async (q, limit) => {
  const items = await fetchRss("https://googleprojectzero.blogspot.com/feeds/posts/default", 20);
  const ql = q.toLowerCase();
  return items.filter((it) => (it.title + " " + it.snippet).toLowerCase().includes(ql)).slice(0, limit).map((it) => ({
    source: "projectzero", sourceLabel: "Google Project Zero", title: it.title, url: it.url, snippet: it.snippet, publishedAt: it.publishedAt,
  }));
});
