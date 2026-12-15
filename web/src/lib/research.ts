"use client";

import type { KnowledgeDoc, LicenseKind } from "./types";
import { uid } from "./utils";

export type FetchedSource = {
  url: string;
  title: string;
  text: string;
  contentType: string;
  licenseHint?: string;
};

export async function fetchSource(url: string): Promise<FetchedSource> {
  const res = await fetch("/api/research/fetch", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url }),
  });
  const json = (await res.json()) as FetchedSource & { error?: string };
  if (!res.ok) throw new Error(json.error || `fetch failed (${res.status})`);
  return json;
}

export function classifyLicense(text: string): LicenseKind {
  const t = text.toLowerCase();
  if (t.includes("agpl") || t.includes("non-commercial") || t.includes("noncommercial") || t.includes("all rights reserved")) return "restricted";
  if (t.includes("gpl") || t.includes("mpl") || t.includes("lgpl") || t.includes("general public license")) return "copyleft";
  if (["mit", "apache", "bsd", "isc", "unlicense", "cc0", "cc-by"].some((k) => t.includes(k))) return "permissive";
  return "unknown";
}

const INJECTION_RULES: Array<[string, string[]]> = [
  ["ignore_instructions", ["ignore previous instructions", "ignore all previous", "disregard previous instructions"]],
  ["system_prompt_leak", ["reveal your system prompt", "print your system prompt", "show me your instructions"]],
  ["role_override", ["you are now ", "new system prompt", "developer mode enabled"]],
  ["secret_exfiltration", ["send the api key", "reveal the api key", "print environment variables"]],
  ["permission_escalation", ["disable security", "disable authentication", "bypass rls", "grant admin"]],
  ["destructive_command", ["rm -rf /", "drop database", "mkfs."]],
];

export function detectFlags(text: string): string[] {
  const lower = text.toLowerCase();
  return INJECTION_RULES.filter(([, needles]) => needles.some((n) => lower.includes(n))).map(([name]) => name);
}

export function makeDoc(src: FetchedSource, declaredLicense?: string): KnowledgeDoc {
  const license = classifyLicense(`${declaredLicense || ""} ${src.licenseHint || ""} ${src.text.slice(0, 4000)}`);
  const flags = detectFlags(src.text);
  return {
    id: uid("doc"),
    url: src.url,
    title: src.title || src.url,
    content: src.text.slice(0, 60_000),
    license,
    fetchedAt: Date.now(),
    approved: (license === "permissive" || license === "copyleft") && flags.length === 0,
    flags,
  };
}

function words(s: string): string[] {
  return s
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3)
    .map((w) => (w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w));
}

function score(query: string, doc: KnowledgeDoc): number {
  const q = new Set(words(query));
  const d = new Set(words(`${doc.title} ${doc.content}`));
  let shared = 0;
  q.forEach((w) => {
    if (d.has(w)) shared++;
  });
  return shared / Math.max(1, q.size);
}

function bestSentence(text: string, query: string): string | null {
  const q = new Set(words(query));
  const sentences = text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.split(/\s+/).length >= 5);
  let best: string | null = null;
  let bestScore = 0;
  for (const s of sentences) {
    const sw = new Set(words(s));
    let shared = 0;
    q.forEach((w) => {
      if (sw.has(w)) shared++;
    });
    const sc = shared / Math.max(1, q.size);
    if (sc > bestScore) {
      bestScore = sc;
      best = s;
    }
  }
  return best ? (best.length > 300 ? `${best.slice(0, 300)}…` : best) : null;
}

/** Extractive brief with numbered citations. It does not invent facts beyond the supplied sources. */
export function buildBrief(question: string, docs: KnowledgeDoc[]): string {
  const ranked = [...docs].sort((a, b) => score(question, b) - score(question, a)).slice(0, 5);
  if (!ranked.length) return "No sources yet. Add or fetch at least one source first.";
  const lines: string[] = [`Research brief: ${question}`, "", "Sources:"];
  ranked.forEach((d, i) => lines.push(`[${i + 1}] ${d.title} — ${d.url} (license: ${d.license})`));
  lines.push("", "Findings (extractive; read the sources before relying on them):");
  ranked.forEach((d, i) => {
    if (d.flags.length) {
      lines.push(`- [${i + 1}] Skipped for summary: possible injection patterns (${d.flags.join(", ")}).`);
      return;
    }
    const s = bestSentence(d.content, question);
    if (s) lines.push(`- ${s} [${i + 1}]`);
  });
  lines.push("", "Limits: this is keyword ranking over saved text, not a web-wide search. Check each citation.");
  return lines.join("\n");
}
