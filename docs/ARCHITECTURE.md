# Architecture

## Components and ownership

| Layer | Technology | Owns |
|---|---|---|
| Frontend | Next.js 16, React 19, TypeScript, hand-written CSS design system | UI, local-first state, WASM engine, browser tools |
| Frontend hosting | Vercel | Static + server routes, `/api/engine/*` proxy, `/api/research/fetch` |
| Edge API | Cloudflare Workers (`cloudflare/api-gateway`) | Auth token check, rate limit, uploads to R2, inference proxy, queue producer |
| Jobs | Cloudflare Queues (`cloudflare/queue-consumer`) | Document indexing metadata, retries, dead-letter queue |
| Object storage | Cloudflare R2 | Uploaded documents, archives, generated artifacts |
| Cache | Cloudflare KV | Short-lived rate-limit counters and cache only |
| Identity | Supabase Auth | Users, sessions, password recovery |
| Primary database | Supabase PostgreSQL | All application records, single source of truth |
| Inference | Rust `vokd` + llama.cpp + GGUF | Streaming generation, tools, benchmarks |

**D1 is intentionally not used.** PostgreSQL is the single source of truth; adding D1 would duplicate records without a measured need.

The model never runs inside Vercel functions or Cloudflare Workers. `vokd` runs on a machine with enough RAM and is reached over an authenticated HTTP connection.

## Request flows

1. **Chat (local mode)**: browser → Rust/WASM tools or tiny model → localStorage/IndexedDB.
2. **Chat (remote mode)**: browser → Vercel `/api/engine/chat` (validates, adds bearer token server-side) → `vokd /v1/chat` (auth, rate limit) → llama.cpp `/v1/chat/completions` → SSE stream back to the browser. `vokd` sets the model; the browser never sees the token or URL.
3. **Edge variant**: browser → Cloudflare Worker `/v1/chat` (Supabase token verified with Auth API, KV rate limit) → `vokd` → stream.
4. **Research fetch**: browser → Vercel `/api/research/fetch` → URL validation, DNS check against private IPs, manual redirects re-validated, 256 KB limit → text extraction → provenance saved locally.
5. **Uploads (Cloudflare, when deployed)**: browser → Worker `POST /v1/files` → size/type checks → R2 key `u/{userId}/…` → queue message → consumer writes index metadata.

## Model abstraction

`vok-inference::ModelBackend` is the only interface the engine uses:

```rust
trait ModelBackend {
    fn info(&self) -> ModelInfo;
    fn health(&self) -> bool;
    fn generate(&mut self, req: &GenerateRequest,
                on_token: &mut dyn FnMut(&str),
                cancelled: &dyn Fn() -> bool) -> Result<GenerationStats>;
}
```

Implementations: `LlamaCppBackend` (streaming SSE, retry, timeout, cancellation, health check), `OfflineBackend` (honest rule-based fallback; scores zero on benchmarks). A candle or mistral.rs backend can be added without touching the agent or the UI.

## Agent design

- Ten specialist roles (`vok-agent::Specialist`) share one engine. Each role has instructions and an allow-list of tools.
- Plans are bounded: `max_steps = 8`, `max_retries = 2`, `max_total_ms = 120000`.
- Approval is enforced in code for sensitive tools (`deploy`, `git_push`, `publish`, `shell_exec`, …). A model cannot widen its permissions.
- Tools not in the role allow-list are rejected even if approved.
- Cancellation is checked between steps, retries and streaming chunks.
- Step statuses: `done`, `failed`, `rejected`, `skipped`, `cancelled`. The UI never shows a step as done without output.

In the browser build, `lib/agent.ts` runs the same flow for the tools available in WASM (`analyze_code`, `design_review`, `calc`) and records approvals for sensitive steps.

## Data ownership

- **Supabase**: profiles, conversations, messages, projects, memories, agent runs, knowledge docs, usage, settings, audit logs, attachment metadata. All owner-scoped with RLS.
- **Cloudflare KV / Queues**: transient only.
- **R2**: binary objects; metadata stays in Supabase.
- **Browser localStorage**: user-scoped JSON (`vok:data:{id}:v2`); **IndexedDB**: model weights per user.
- **Never** in the browser: service-role key, inference token, GitHub tokens, passwords.

## Known architecture limits in this build

- Cloud sync is wired for conversations and messages (plus profile upsert). Other workspaces are local-first; their tables exist in the migration and can be wired next.
- Cloudflare Worker and queue source has not been deployed or integration-tested against a live Cloudflare account.
- The browser WASM model is tiny and experimental (139,907 parameters).
- The native micro-benchmark suite has 6 cases; it is a sanity gate, not a capability ranking.

## Free-tier planning notes (verified December 2026)

- Supabase Free: 2 active projects, 500 MB database, 1 GB storage, 5 GB egress (+5 GB cached), 50k MAU. Pauses after 1 week of inactivity. No backups.
- Cloudflare Workers Free: 100k requests/day, 10 ms CPU/invocation, 128 MB memory.
- R2 Free: 10 GB-month, 1M Class A, 10M Class B, free egress.
- KV Free: 100k reads/day, 1k writes/day, 1 GB storage.
- Queues Free: 10,000 operations/day, 24 h retention.
Keep 15–20% headroom. The app shows local usage counters and the Quotas reference in **Usage**.
