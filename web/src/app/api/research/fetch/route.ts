import { NextRequest, NextResponse } from "next/server";
import dns from "node:dns/promises";
import net from "node:net";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_BYTES = 256 * 1024;
const TIMEOUT_MS = 10_000;

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const p = ip.split(".").map(Number);
    return (
      p[0] === 10 ||
      p[0] === 127 ||
      (p[0] === 172 && p[1] >= 16 && p[1] <= 31) ||
      (p[0] === 192 && p[1] === 168) ||
      (p[0] === 169 && p[1] === 254) ||
      p[0] === 0 ||
      p[0] >= 224
    );
  }
  const lower = ip.toLowerCase();
  return lower === "::1" || lower === "::" || lower.startsWith("fc") || lower.startsWith("fd") || lower.startsWith("fe80") || lower.startsWith("::ffff:127.");
}

async function validateUrl(raw: string): Promise<{ url: URL; host: string }> {
  if (raw.length > 2048) throw new Error("URL is too long");
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("Invalid URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("Only http and https URLs are allowed");
  if (url.username || url.password) throw new Error("URL credentials are not allowed");
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new Error("Local and private addresses are blocked");
  }
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw new Error("Private or reserved IP addresses are blocked");
  } else {
    let records: Array<{ address: string }> = [];
    try {
      records = await dns.lookup(host, { all: true });
    } catch {
      throw new Error("Could not resolve host");
    }
    if (!records.length || records.some((r) => isPrivateIp(r.address))) {
      throw new Error("Host resolves to a private or reserved address");
    }
  }
  return { url, host };
}

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'");
}

function extractText(html: string): { title: string; text: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeEntities(titleMatch[1].replace(/\s+/g, " ").trim()).slice(0, 200) : "";
  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<[^>]+>/g, " ");
  const text = decodeEntities(cleaned).replace(/\s+/g, " ").trim();
  return { title, text };
}

function licenseHint(text: string): string {
  const sample = text.slice(0, 4000).toLowerCase();
  if (sample.includes("agpl") || sample.includes("non-commercial") || sample.includes("all rights reserved")) return "restricted";
  if (sample.includes("general public license") || sample.includes("mpl")) return "copyleft";
  for (const lic of ["MIT", "Apache-2.0", "BSD", "ISC", "CC-BY", "CC0"]) {
    if (sample.includes(lic.toLowerCase())) return lic;
  }
  return "";
}

export async function POST(req: NextRequest) {
  let raw: unknown;
  try {
    raw = ((await req.json()) as { url?: unknown }).url;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  if (typeof raw !== "string" || !raw.trim()) {
    return NextResponse.json({ error: "url is required" }, { status: 400 });
  }

  try {
    let current = raw.trim();
    let res: Response | null = null;
    for (let hop = 0; hop < 3; hop++) {
      const { url } = await validateUrl(current);
      res = await fetch(url, {
        redirect: "manual",
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { "User-Agent": "VOK.AI research fetcher (+https://github.com/AzanChishiya/vok-ai)", Accept: "text/html,text/plain;q=0.9,*/*;q=0.1" },
      });
      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get("location");
        if (!location) break;
        current = new URL(location, url).toString();
        continue;
      }
      break;
    }
    if (!res) return NextResponse.json({ error: "No response" }, { status: 502 });
    if (res.status < 200 || res.status >= 300) {
      return NextResponse.json({ error: `Source returned ${res.status}` }, { status: 502 });
    }
    const contentType = (res.headers.get("content-type") || "text/plain").toLowerCase();
    if (!(contentType.includes("text/html") || contentType.includes("text/plain") || contentType.includes("application/xhtml") || contentType.includes("application/json") || contentType.includes("text/markdown"))) {
      return NextResponse.json({ error: "Unsupported content type. Only text and HTML pages can be fetched." }, { status: 415 });
    }
    const declared = Number(res.headers.get("content-length") || 0);
    if (declared > MAX_BYTES) return NextResponse.json({ error: "Source is larger than 256 KB" }, { status: 413 });
    const buf = await res.arrayBuffer();
    if (buf.byteLength > MAX_BYTES) return NextResponse.json({ error: "Source is larger than 256 KB" }, { status: 413 });
    const body = new TextDecoder().decode(buf);
    let title = "";
    let text = body;
    if (contentType.includes("html")) {
      const extracted = extractText(body);
      title = extracted.title;
      text = extracted.text;
    }
    if (!title) {
      try {
        title = new URL(current).hostname;
      } catch {
        title = "Source";
      }
    }
    return NextResponse.json({
      url: current,
      title,
      text: text.slice(0, 120_000),
      contentType,
      licenseHint: licenseHint(body),
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Fetch failed";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
