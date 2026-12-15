/**
 * VOK.AI API gateway — Cloudflare Worker.
 * - Verifies Supabase access tokens with Supabase Auth (no JWT secret needed in the Worker).
 * - Rate limits per user with KV (fixed window, 60 requests/minute).
 * - Proxies chat to the separately deployed Rust inference service with a server-side bearer token.
 * - Stores uploads in R2 under a per-user prefix with size and type checks.
 * - Enqueues background jobs for document processing.
 *
 * Deploy: see docs/CLOUDFLARE.md. This file is NOT deployed by this repository's build.
 */
export interface Env {
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  INFERENCE_URL: string;
  INFERENCE_TOKEN: string;
  ALLOWED_ORIGIN: string;
  RATE: KVNamespace;
  FILES: R2Bucket;
  JOBS: Queue<JobMessage>;
}

type JobMessage = { kind: "index_document" | "reindex_repo"; userId: string; key: string; createdAt: string };

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const RATE_LIMIT = 60;
const ALLOWED_TYPES = new Set(["text/plain", "text/markdown", "application/json", "application/pdf", "image/png", "image/jpeg", "image/webp"]);

function cors(env: Env): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": env.ALLOWED_ORIGIN,
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    Vary: "Origin",
  };
}

function json(body: unknown, status: number, env: Env): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "X-Content-Type-Options": "nosniff", ...cors(env) },
  });
}

async function verifyUser(req: Request, env: Env): Promise<{ id: string; email?: string } | null> {
  const auth = req.headers.get("Authorization");
  if (!auth?.startsWith("Bearer ")) return null;
  const token = auth.slice(7);
  const res = await fetch(`${env.SUPABASE_URL.replace(/\/$/, "")}/auth/v1/user`, {
    headers: { Authorization: `Bearer ${token}`, apikey: env.SUPABASE_ANON_KEY },
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) return null;
  const user = (await res.json()) as { id?: string; email?: string };
  return user?.id ? { id: user.id, email: user.email } : null;
}

async function rateLimited(env: Env, userId: string): Promise<boolean> {
  const bucket = Math.floor(Date.now() / 60000);
  const key = `rl:${userId}:${bucket}`;
  const current = Number((await env.RATE.get(key)) || "0");
  if (current >= RATE_LIMIT) return true;
  await env.RATE.put(key, String(current + 1), { expirationTtl: 120 });
  return false;
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(env) });

    if (url.pathname === "/health" && req.method === "GET") {
      return json({ ok: true, service: "vok-gateway" }, 200, env);
    }

    const user = await verifyUser(req, env);
    if (!user) return json({ error: "unauthorized" }, 401, env);

    if (await rateLimited(env, user.id)) {
      return json({ error: "rate limit exceeded: 60 requests/minute" }, 429, env);
    }

    if (url.pathname === "/v1/chat" && req.method === "POST") {
      const lengthHeader = Number(req.headers.get("content-length") || "0");
      if (lengthHeader > 256 * 1024) return json({ error: "request too large" }, 413, env);
      const body = await req.text();
      if (body.length > 256 * 1024) return json({ error: "request too large" }, 413, env);
      let parsed: { messages?: unknown };
      try {
        parsed = JSON.parse(body);
      } catch {
        return json({ error: "invalid JSON" }, 400, env);
      }
      if (!Array.isArray(parsed.messages) || parsed.messages.length === 0 || parsed.messages.length > 30) {
        return json({ error: "messages must contain 1-30 items" }, 400, env);
      }
      const upstream = await fetch(`${env.INFERENCE_URL.replace(/\/$/, "")}/v1/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.INFERENCE_TOKEN}`, Accept: "text/event-stream" },
        body,
      });
      if (!upstream.ok || !upstream.body) {
        return json({ error: upstream.status === 429 ? "inference rate limit" : "inference error" }, upstream.status === 429 ? 429 : 502, env);
      }
      return new Response(upstream.body, {
        status: 200,
        headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff", ...cors(env) },
      });
    }

    if (url.pathname === "/v1/files" && req.method === "POST") {
      const type = (req.headers.get("Content-Type") || "application/octet-stream").split(";")[0].trim().toLowerCase();
      if (!ALLOWED_TYPES.has(type)) return json({ error: "unsupported file type" }, 415, env);
      const declared = Number(req.headers.get("content-length") || "0");
      if (declared > MAX_UPLOAD_BYTES) return json({ error: "file larger than 5 MB" }, 413, env);
      const bytes = await req.arrayBuffer();
      if (bytes.byteLength === 0 || bytes.byteLength > MAX_UPLOAD_BYTES) return json({ error: "file must be 1 byte to 5 MB" }, 413, env);
      const safeName = (url.searchParams.get("name") || "file").replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 100);
      const key = `u/${user.id}/${crypto.randomUUID()}-${safeName}`;
      await env.FILES.put(key, bytes, { httpMetadata: { contentType: type }, customMetadata: { userId: user.id } });
      const message: JobMessage = { kind: "index_document", userId: user.id, key, createdAt: new Date().toISOString() };
      await env.JOBS.send(message);
      return json({ key, size: bytes.byteLength, type }, 201, env);
    }

    if (url.pathname.startsWith("/v1/files/") && req.method === "GET") {
      const key = decodeURIComponent(url.pathname.slice("/v1/files/".length));
      if (!key.startsWith(`u/${user.id}/`)) return json({ error: "not found" }, 404, env);
      const obj = await env.FILES.get(key);
      if (!obj) return json({ error: "not found" }, 404, env);
      return new Response(obj.body, {
        status: 200,
        headers: { "Content-Type": obj.httpMetadata?.contentType || "application/octet-stream", "Cache-Control": "private, max-age=60", "X-Content-Type-Options": "nosniff", ...cors(env) },
      });
    }

    if (url.pathname.startsWith("/v1/files/") && req.method === "DELETE") {
      const key = decodeURIComponent(url.pathname.slice("/v1/files/".length));
      if (!key.startsWith(`u/${user.id}/`)) return json({ error: "not found" }, 404, env);
      await env.FILES.delete(key);
      return json({ deleted: true }, 200, env);
    }

    return json({ error: "not found" }, 404, env);
  },
} satisfies ExportedHandler<Env>;
