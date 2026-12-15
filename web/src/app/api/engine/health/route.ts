import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Reports whether the native Rust inference service is connected.
 * Server-only env vars: VOK_INFERENCE_URL and VOK_INFERENCE_TOKEN.
 * The URL and token are never returned to the browser.
 */
export async function GET() {
  const url = process.env.VOK_INFERENCE_URL;
  const token = process.env.VOK_INFERENCE_TOKEN;
  if (!url || !token) {
    return NextResponse.json({ configured: false, status: "not_configured" });
  }
  try {
    const res = await fetch(`${url.replace(/\/$/, "")}/health`, {
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      return NextResponse.json({ configured: true, status: "unhealthy", error: `engine returned ${res.status}` });
    }
    const data = (await res.json()) as { backend?: string; model?: string; model_healthy?: boolean; status?: string };
    return NextResponse.json({
      configured: true,
      status: data.status === "ok" ? "ok" : data.status || "ok",
      backend: data.backend,
      model: data.model,
      healthy: Boolean(data.model_healthy),
    });
  } catch (e) {
    return NextResponse.json({
      configured: true,
      status: "unreachable",
      error: e instanceof Error ? e.message : "engine unreachable",
    });
  }
}
