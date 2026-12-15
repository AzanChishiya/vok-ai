/**
 * VOK.AI queue consumer — Cloudflare Worker.
 * Processes background jobs: document indexing, repository reindexing, maintenance.
 * - Bounded work per message; retries are handled by Cloudflare Queues (max_retries configured).
 * - A dead-letter queue receives messages that fail all retries.
 * - Idempotent: repeated delivery of the same job key rewrites the same result object.
 */
export interface Env {
  FILES: R2Bucket;
  JOBS_DLQ?: Queue;
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
}

type Job = { kind: "index_document" | "reindex_repo" | "embed"; userId: string; key: string; createdAt: string };

const MAX_TEXT_CHARS = 200_000;

function text(bytes: ArrayBuffer, contentType: string): string {
  if (contentType.startsWith("text/") || contentType === "application/json") {
    return new TextDecoder().decode(bytes).slice(0, MAX_TEXT_CHARS);
  }
  // Binary documents (PDF/images) need an extractor; record metadata only for now.
  return "";
}

export default {
  async queue(batch: MessageBatch<Job>, env: Env): Promise<void> {
    for (const msg of batch.messages) {
      try {
        const job = msg.body;
        if (!job || typeof job.userId !== "string" || typeof job.key !== "string" || !job.key.startsWith(`u/${job.userId}/`)) {
          // Invalid message can never succeed: retrying is pointless.
          msg.ack();
          continue;
        }
        const obj = await env.FILES.get(job.key);
        if (!obj) {
          msg.ack();
          continue;
        }
        const contentType = obj.httpMetadata?.contentType || "application/octet-stream";
        const raw = await obj.arrayBuffer();
        const content = text(raw, contentType);
        const words = content ? content.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3) : [];
        const counts = new Map<string, number>();
        for (const w of words.slice(0, 50_000)) counts.set(w, (counts.get(w) || 0) + 1);
        const keywords = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20).map(([w]) => w);
        const result = {
          job,
          processedAt: new Date().toISOString(),
          contentType,
          bytes: raw.byteLength,
          extractable: content.length > 0,
          keywordPreview: keywords,
          note: "Index metadata only. Full text stays in R2; production embeddings are a separate approved step.",
        };
        // Idempotent output key: one result per job key.
        await env.FILES.put(`u/${job.userId}/index/${job.key.split("/").pop()}.json`, JSON.stringify(result), {
          httpMetadata: { contentType: "application/json" },
        });
        msg.ack();
      } catch (err) {
        // Let Cloudflare Queues retry; after max_retries the message goes to the dead-letter queue.
        msg.retry({ delaySeconds: 30 });
        console.error("vok queue job failed", err instanceof Error ? err.message : err);
      }
    }
  },
} satisfies ExportedHandler<Env>;
