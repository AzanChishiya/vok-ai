import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const MAX_MESSAGES = 30;
const MAX_CHARS = 100_000;

function invalid(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

/**
 * Server-side proxy to the Rust inference service (vokd).
 * Keeps the bearer token on the server and validates the request before forwarding.
 */
export async function POST(req: NextRequest) {
  const url = process.env.VOK_INFERENCE_URL;
  const token = process.env.VOK_INFERENCE_TOKEN;
  if (!url || !token) {
    return invalid("Inference service is not configured. Start vokd and set VOK_INFERENCE_URL and VOK_INFERENCE_TOKEN.", 503);
  }
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return invalid("Invalid JSON body");
  }
  const data = body as { messages?: unknown; max_tokens?: unknown; temperature?: unknown };
  if (!Array.isArray(data.messages) || data.messages.length === 0 || data.messages.length > MAX_MESSAGES) {
    return invalid(`messages must be an array with 1-${MAX_MESSAGES} items`);
  }
  let total = 0;
  const messages: Array<{ role: string; content: string }> = [];
  for (const raw of data.messages) {
    const m = raw as { role?: unknown; content?: unknown };
    if (typeof m?.content !== "string" || !["user", "assistant", "system"].includes(String(m.role))) {
      return invalid("Each message needs role (user, assistant, system) and string content");
    }
    total += m.content.length;
    if (total > MAX_CHARS) return invalid("Conversation is too large", 413);
    messages.push({ role: String(m.role), content: m.content });
  }
  const maxTokens = typeof data.max_tokens === "number" ? Math.min(Math.max(Math.round(data.max_tokens), 1), 2048) : 512;
  const temperature = typeof data.temperature === "number" ? Math.min(Math.max(data.temperature, 0), 2) : 0.6;

  try {
    const upstream = await fetch(`${url.replace(/\/$/, "")}/v1/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        Accept: "text/event-stream",
      },
      body: JSON.stringify({ messages, max_tokens: maxTokens, temperature, stream: true }),
      signal: AbortSignal.timeout(180_000),
    });
    if (!upstream.ok || !upstream.body) {
      const detail = await upstream.text().catch(() => "");
      const message = upstream.status === 401 ? "Inference token was rejected." : upstream.status === 429 ? "Inference rate limit reached. Wait a minute." : "Inference service error.";
      return invalid(`${message} ${detail.slice(0, 200)}`, upstream.status === 429 ? 429 : 502);
    }
    return new Response(upstream.body, {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    return invalid(e instanceof Error ? `Could not reach the inference service: ${e.message}` : "Could not reach the inference service.", 502);
  }
}
