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
  connectors[id] = { meta: { id, label, category, homepage, phase: 4, implemented: true, requiresAuth, free: true }, search };
}

reg("nvd", "NIST National Vulnerability Database", "Cybersecurity", "https://nvd.nist.gov", async (q, limit) => {
  const data = await safeJson(`https://services.nvd.nist.gov/rest/json/cves/2.0?keywordSearch=${encodeURIComponent(q)}&resultsPerPage=${limit}`);
  return (data?.vulnerabilities || []).map((v: any) => {
    const cve = v.cve;
    return { source: "nvd", sourceLabel: "NVD", title: cve?.id, url: `https://nvd.nist.gov/vuln/detail/${cve?.id}`,
      snippet: trunc(cve?.descriptions?.[0]?.value), publishedAt: cve?.published };
  });
});

reg("sansisc", "SANS Internet Storm Center", "Cybersecurity", "https://isc.sans.edu", async (q, limit) => {
  try {
    const data = await safeJson(`https://isc.sans.edu/api/search/${encodeURIComponent(q)}/?json`);
    const items = Array.isArray(data) ? data : (data?.items || []);
    return items.slice(0, limit).map((r: any) => ({
      source: "sansisc", sourceLabel: "SANS ISC", title: r.title || r.name, url: r.url || "https://isc.sans.edu",
      snippet: trunc(r.description || r.summary),
    }));
  } catch {
    return [];
  }
});

reg("commoncrawl", "Common Crawl", "Standards and open knowledge", "https://commoncrawl.org", async (q, limit) => {
  try {
    const data = await safeJson(`https://index.commoncrawl.org/CC-MAIN-2024-10-index?url=*${encodeURIComponent(q)}*&output=json&limit=${limit}`);
    const items = Array.isArray(data) ? data : [];
    return items.slice(0, limit).map((r: any) => ({
      source: "commoncrawl", sourceLabel: "Common Crawl", title: r.url, url: r.url,
      snippet: trunc(`Indexed in Common Crawl (${r.filename})`),
    }));
  } catch {
    return [];
  }
});

reg("ietf", "IETF RFC Editor", "Standards and open knowledge", "https://www.rfc-editor.org", async (q, limit) => {
  try {
    const data = await safeJson(`https://www.rfc-editor.org/search/rfc_search_detail.php?title=${encodeURIComponent(q)}&pubstatus[]=Any&sortkey=Number&descending=1&count=${limit}&format=json`);
    const items = data?.docs || data?.results || (Array.isArray(data) ? data : []);
    return items.slice(0, limit).map((r: any) => ({
      source: "ietf", sourceLabel: "IETF RFC", title: r.title || r.name,
      url: r.url || (r.number ? `https://www.rfc-editor.org/rfc/rfc${r.number}.txt` : "https://www.rfc-editor.org"),
      snippet: trunc(r.abstract || r.summary),
    }));
  } catch {
    return [];
  }
});

const newsFeeds: Record<string, { label: string; url: string }> = {
  reuters: { label: "Reuters", url: "https://www.reuters.com/rssFeed/topNews" },
  apnews: { label: "Associated Press", url: "https://apnews.com/rss" },
  bbc: { label: "BBC News", url: "http://feeds.bbci.co.uk/news/rss.xml" },
  npr: { label: "NPR", url: "https://feeds.npr.org/1001/rss.xml" },
  guardian: { label: "The Guardian", url: "https://www.theguardian.com/world/rss" },
  aljazeera: { label: "Al Jazeera", url: "https://www.aljazeera.com/xml/rss/all.xml" },
  dw: { label: "Deutsche Welle", url: "https://rss.dw.com/rdf/rss-en-all" },
  france24: { label: "France 24", url: "https://www.france24.com/en/rss" },
  pbs: { label: "PBS NewsHour", url: "https://www.pbs.org/newshour/feeds/rss/headlines" },
  theconversation: { label: "The Conversation", url: "https://theconversation.com/articles.atom" },
};

for (const [id, info] of Object.entries(newsFeeds)) {
  reg(id, info.label, "News", info.url.replace(/\/rss.*/, ""), async (q, limit) => {
    const items = await fetchRss(info.url, 20);
    const ql = q.toLowerCase();
    return items.filter((it) => (it.title + " " + it.snippet).toLowerCase().includes(ql)).slice(0, limit).map((it) => ({
      source: id, sourceLabel: info.label, title: it.title, url: it.url, snippet: it.snippet, publishedAt: it.publishedAt,
    }));
  });
}

const w3cFeed = "https://www.w3.org/blog/feed/";
reg("w3c", "W3C", "Standards and open knowledge", "https://www.w3.org", async (q, limit) => {
  const items = await fetchRss(w3cFeed, 20);
  const ql = q.toLowerCase();
  return items.filter((it) => (it.title + " " + it.snippet).toLowerCase().includes(ql)).slice(0, limit).map((it) => ({
    source: "w3c", sourceLabel: "W3C", title: it.title, url: it.url, snippet: it.snippet, publishedAt: it.publishedAt,
  }));
});

const whatwgFeed = "https://blog.whatwg.org/feed";
reg("whatwg", "WHATWG", "Standards and open knowledge", "https://whatwg.org", async (q, limit) => {
  const items = await fetchRss(whatwgFeed, 20);
  const ql = q.toLowerCase();
  return items.filter((it) => (it.title + " " + it.snippet).toLowerCase().includes(ql)).slice(0, limit).map((it) => ({
    source: "whatwg", sourceLabel: "WHATWG", title: it.title, url: it.url, snippet: it.snippet, publishedAt: it.publishedAt,
  }));
});
