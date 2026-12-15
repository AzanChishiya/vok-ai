import type { Connector, ConnectorResult } from "./types";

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
  connectors[id] = { meta: { id, label, category, homepage, phase: 3, implemented: true, requiresAuth, free: true }, search };
}

reg("worldbank", "World Bank Open Data", "Government and statistics", "https://data.worldbank.org", async (q, limit) => {
  const data = await safeJson(`https://search.worldbank.org/api/v2/wds?format=json&qterm=${encodeURIComponent(q)}&rows=${limit}`);
  const docs = data?.documents || {};
  return Object.values(docs).slice(0, limit).map((r: any) => ({
    source: "worldbank", sourceLabel: "World Bank", title: r.display_title || r.title,
    url: r.url, snippet: trunc(r.abstracts || r.abstract), publishedAt: r.docdt,
  }));
});

reg("datagov", "data.gov", "Government and statistics", "https://data.gov", async (q, limit) => {
  const data = await safeJson(`https://catalog.data.gov/api/3/action/package_search?q=${encodeURIComponent(q)}&rows=${limit}`);
  return (data?.result?.results || []).map((r: any) => ({
    source: "datagov", sourceLabel: "data.gov", title: r.title, url: `https://catalog.data.gov/dataset/${r.name}`,
    snippet: trunc(r.notes),
  }));
});

reg("datagovuk", "Data.gov.uk", "Government and statistics", "https://data.gov.uk", async (q, limit) => {
  const data = await safeJson(`https://data.gov.uk/api/3/action/package_search?q=${encodeURIComponent(q)}&rows=${limit}`);
  return (data?.result?.results || []).map((r: any) => ({
    source: "datagovuk", sourceLabel: "Data.gov.uk", title: r.title, url: `https://data.gov.uk/dataset/${r.name}`,
    snippet: trunc(r.notes),
  }));
});

reg("whodata", "WHO Data", "Government and statistics", "https://data.who.int", async (q, limit) => {
  const data = await safeJson(`https://ghoapi.azureedge.net/api/Indicator?$filter=contains(IndicatorName,'${q.replace(/'/g, "")}')&$top=${limit}`);
  return (data?.value || []).map((r: any) => ({
    source: "whodata", sourceLabel: "WHO", title: r.IndicatorName, url: `https://data.who.int/indicators/${r.IndicatorCode}`,
    snippet: trunc(r.IndicatorName),
  }));
});

reg("oecd", "OECD Data", "Government and statistics", "https://data.oecd.org", async (q, limit) => {
  return [];
});

reg("eurostat", "Eurostat", "Government and statistics", "https://ec.europa.eu/eurostat", async (q, limit) => {
  const data = await safeJson(`https://ec.europa.eu/eurostat/api/dissemination/search?query=${encodeURIComponent(q)}&lang=en&limit=${limit}`);
  const items = data?.items || data?.results || [];
  return items.slice(0, limit).map((r: any) => ({
    source: "eurostat", sourceLabel: "Eurostat", title: r.title || r.label,
    url: r.link || r.href || "https://ec.europa.eu/eurostat", snippet: trunc(r.description),
  }));
});

reg("loc", "Library of Congress", "Books and libraries", "https://www.loc.gov", async (q, limit) => {
  const data = await safeJson(`https://www.loc.gov/search/?q=${encodeURIComponent(q)}&fo=json&c=${limit}`);
  return (data?.results || []).map((r: any) => ({
    source: "loc", sourceLabel: "Library of Congress", title: r.title,
    url: r.url || r.id, snippet: trunc(r.description || r.subject),
  }));
});

reg("metmuseum", "The Metropolitan Museum of Art Open Access", "History and culture", "https://www.metmuseum.org", async (q, limit) => {
  const search = await safeJson(`https://collectionapi.metmuseum.org/public/collection/v1/search?q=${encodeURIComponent(q)}`);
  const ids = (search?.objectIDs || []).slice(0, limit);
  const out: ConnectorResult[] = [];
  for (const id of ids) {
    try {
      const obj = await safeJson(`https://collectionapi.metmuseum.org/public/collection/v1/objects/${id}`);
      out.push({ source: "metmuseum", sourceLabel: "Met Museum", title: obj.title, url: obj.objectURL,
        snippet: trunc(`${obj.medium || ""} ${obj.department || ""} ${obj.objectDate || ""}`) });
    } catch {}
  }
  return out;
});

reg("nasaimages", "NASA Image and Video Library", "History and culture", "https://images.nasa.gov", async (q, limit) => {
  const data = await safeJson(`https://images-api.nasa.gov/search?q=${encodeURIComponent(q)}&media_type=image&page_size=${limit}`);
  return (data?.collection?.items || []).map((r: any) => ({
    source: "nasaimages", sourceLabel: "NASA Images", title: r.data?.[0]?.title,
    url: r.links?.[0]?.href || `https://images.nasa.gov/details/${r.data?.[0]?.nasa_id}`,
    snippet: trunc(r.data?.[0]?.description), publishedAt: r.data?.[0]?.date_created,
  }));
});

reg("europeana", "Europeana", "History and culture", "https://www.europeana.eu", async (q, limit) => {
  const key = process.env.EUROPEANA_API_KEY || "";
  if (!key) return [];
  const data = await safeJson(`https://api.europeana.eu/record/v2/search.json?wskey=${key}&query=${encodeURIComponent(q)}&rows=${limit}`);
  return (data?.items || []).map((r: any) => ({
    source: "europeana", sourceLabel: "Europeana", title: r.title?.[0], url: r.guid,
    snippet: trunc(r.dcDescription?.[0]),
  }));
}, true);

reg("smithsonian", "Smithsonian Open Access", "History and culture", "https://www.si.edu/openaccess", async (q, limit) => {
  const key = process.env.SMITHSONIAN_API_KEY || "";
  if (!key) return [];
  const data = await safeJson(`https://api.si.edu/openaccess/api/v1.0/search?q=${encodeURIComponent(q)}&rows=${limit}&api_key=${key}`);
  return (data?.response?.rows || []).map((r: any) => ({
    source: "smithsonian", sourceLabel: "Smithsonian", title: r.title, url: r.url || "https://collections.si.edu",
    snippet: trunc(r.content?.description?.[0]),
  }));
}, true);

reg("dppla", "Digital Public Library of America", "Books and libraries", "https://dp.la", async (q, limit) => {
  const key = process.env.DPLA_API_KEY || "";
  if (!key) return [];
  const data = await safeJson(`https://api.dp.la/v2/items?q=${encodeURIComponent(q)}&page_size=${limit}&api_key=${key}`);
  return (data?.docs || []).map((r: any) => ({
    source: "dppla", sourceLabel: "DPLA", title: r.sourceResource?.title?.[0], url: r.isShownAt,
    snippet: trunc(r.sourceResource?.description?.[0]),
  }));
}, true);

reg("doab", "Directory of Open Access Books", "Books and libraries", "https://www.doabooks.org", async (q, limit) => {
  const data = await safeJson(`https://directory.doabooks.org/rest/search?query=${encodeURIComponent(q)}&expand=metadata`);
  const items = Array.isArray(data) ? data : (data?.docs || data?.results || []);
  return items.slice(0, limit).map((r: any) => ({
    source: "doab", sourceLabel: "DOAB", title: r.title || r["dc.title"]?.[0],
    url: r.handle || r.uri || "https://www.doabooks.org", snippet: trunc(r.abstract || r["dc.description.abstract"]?.[0]),
  }));
});

reg("rijksmuseum", "Rijksmuseum", "History and culture", "https://www.rijksmuseum.nl", async (q, limit) => {
  const key = process.env.RIJKSMUSEUM_API_KEY || "";
  if (!key) return [];
  const data = await safeJson(`https://www.rijksmuseum.nl/api/en/collection?key=${key}&q=${encodeURIComponent(q)}&ps=${limit}`);
  return (data?.artObjects || []).map((r: any) => ({
    source: "rijksmuseum", sourceLabel: "Rijksmuseum", title: r.title, url: r.links?.web,
    snippet: trunc(r.longTitle), publishedAt: r.dating?.presentingDate,
  }));
}, true);

reg("usgs", "USGS", "Mathematics and science", "https://www.usgs.gov", async (q, limit) => {
  const data = await safeJson(`https://www.sciencebase.gov/catalog/items?q=${encodeURIComponent(q)}&max=${limit}&format=json`);
  return (data?.items || []).map((r: any) => ({
    source: "usgs", sourceLabel: "USGS", title: r.title, url: r.link?.url || `https://www.sciencebase.gov/catalog/item/${r.id}`,
    snippet: trunc(r.summary || r.description),
  }));
});

reg("noaa", "NOAA", "Mathematics and science", "https://www.noaa.gov", async (q, limit) => {
  const data = await safeJson(`https://www.ncdc.noaa.gov/cdo-web/api/v2/datasets?limit=${limit}`);
  const items = (data?.results || []).filter((r: any) => (r.name || "").toLowerCase().includes(q.toLowerCase()));
  return items.slice(0, limit).map((r: any) => ({
    source: "noaa", sourceLabel: "NOAA", title: r.name, url: "https://www.ncdc.noaa.gov/cdo-web",
    snippet: trunc(r.mindate ? `Available ${r.mindate} to ${r.maxdate}` : ""),
  }));
});
