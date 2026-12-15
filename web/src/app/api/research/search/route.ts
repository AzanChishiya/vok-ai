import { NextRequest, NextResponse } from "next/server";
import { searchSources } from "@/lib/connectors";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const cache = new Map<string, { ts: number; data: any }>();
const TTL = 3 * 60 * 1000;

export async function POST(req: NextRequest) {
  let body: any = {};
  try { body = await req.json(); } catch {}
  const query = (body?.query || "").toString().trim();
  const sources: string[] = Array.isArray(body?.sources) ? body.sources : [];
  const limit = Math.min(10, Math.max(1, Number(body?.limit) || 5));
  if (!query) return NextResponse.json({ error: "query is required" }, { status: 400 });
  const key = JSON.stringify({ query, sources, limit });
  const cached = cache.get(key);
  if (cached && Date.now() - cached.ts < TTL) return NextResponse.json(cached.data);
  try {
    const results = await searchSources(query, sources, limit);
    const data = { query, count: results.length, results };
    cache.set(key, { ts: Date.now(), data });
    return NextResponse.json(data);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "search failed" }, { status: 500 });
  }
}
