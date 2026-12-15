"use client";

import type { EngineHealth, Msg } from "./types";

export async function checkEngine(): Promise<EngineHealth> {
  try {
    const res = await fetch("/api/engine/health", { cache: "no-store" });
    const json = (await res.json()) as EngineHealth;
    return json;
  } catch (e) {
    return { configured: false, status: "unreachable", error: e instanceof Error ? e.message : "network error" };
  }
}

export type StreamOptions = {
  maxTokens?: number;
  temperature?: number;
  signal?: AbortSignal;
};

/** Stream from the Rust inference service through the server-side proxy. */
export async function streamRemote(
  messages: Msg[],
  onToken: (t: string) => void,
  opts: StreamOptions = {},
): Promise<{ text: string; backend: string; model: string }> {
  const res = await fetch("/api/engine/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      messages: messages.map((m) => ({ role: m.role, content: m.text })),
      max_tokens: opts.maxTokens ?? 512,
      temperature: opts.temperature ?? 0.6,
      stream: true,
    }),
    signal: opts.signal,
  });
  if (!res.ok || !res.body) {
    const detail = await res.text().catch(() => "");
    throw new Error(detail || `engine returned ${res.status}`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let text = "";
  let backend = "vokd";
  let model = "open-weight";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      const data = trimmed.slice(5).trim();
      if (!data || data === "[DONE]") continue;
      try {
        const evt = JSON.parse(data) as { delta?: string; error?: string; backend?: string; model?: string };
        if (evt.error) throw new Error(evt.error);
        if (evt.delta) {
          text += evt.delta;
          onToken(evt.delta);
        }
        if (evt.backend) backend = evt.backend;
        if (evt.model) model = evt.model;
      } catch (e) {
        if (e instanceof Error && e.message && !e.message.includes("JSON")) throw e;
      }
    }
  }
  return { text, backend, model };
}
