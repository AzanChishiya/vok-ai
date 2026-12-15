export type RssItem = { title: string; url: string; snippet: string; publishedAt?: string };

export async function fetchRss(url: string, limit = 8): Promise<RssItem[]> {
  const res = await fetch(url, { signal: AbortSignal.timeout(12000), headers: { "User-Agent": "VOK.AI/1.0" } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const xml = await res.text();
  const items: RssItem[] = [];
  const itemRegex = /<item[\s\S]*?<\/item>|<entry[\s\S]*?<\/entry>/gi;
  for (const m of xml.matchAll(itemRegex)) {
    const block = m[0];
    const title = block.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.replace(/<!\[CDATA\[|\]\]>/g, "").trim() || "";
    const link = block.match(/<link[^>]*href="([^"]+)"/i)?.[1] || block.match(/<link[^>]*>([\s\S]*?)<\/link>/i)?.[1]?.trim() || "";
    const desc = block.match(/<description[^>]*>([\s\S]*?)<\/description>/i)?.[1]?.replace(/<!\[CDATA\[|\]\]>/g, "").replace(/<[^>]+>/g, " ").trim() || "";
    const pub = block.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i)?.[1]?.trim() || block.match(/<published[^>]*>([\s\S]*?)<\/published>/i)?.[1]?.trim() || block.match(/<updated[^>]*>([\s\S]*?)<\/updated>/i)?.[1]?.trim();
    items.push({ title: title.replace(/\s+/g, " "), url: link, snippet: desc.replace(/\s+/g, " ").slice(0, 240), publishedAt: pub });
    if (items.length >= limit) break;
  }
  return items;
}
