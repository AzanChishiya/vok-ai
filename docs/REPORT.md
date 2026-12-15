# VOK.AI — final engineering report

Date: 2026-12-15 · Built by Azan Hussain.

## 1. What was actually built

- **Rust workspace** (`crates/vok-*`, `services/inference`): 10 library crates and a `vokd` binary implementing shared types, security checks, memory, code analysis, controlled learning, research, sandboxed tools, agent orchestration, model abstraction (llama.cpp + offline fallback), benchmarks and an authenticated streaming HTTP service. **47 unit tests pass.**
- **Browser Rust/WASM core** (`rust-core`): tiny transformer (2 layers, d_model 64, 139,907 params), online training, tools (`analyze_code`, `design_review`, `plan_task`, `github_summary`) and `model_info`. Rebuilt to ~148 KB WASM and loaded by the web app.
- **Web application** (`web/`): landing page, signup, login, and 10 workspaces — Chat, Code, Research, Projects, Memory, Agent, Models, Usage, Settings, Security. Warm-paper editorial design with light/dark themes, responsive layout, reduced-motion support.
- **API routes**: `/api/health`, `/api/engine/health`, `/api/engine/chat` (server-side streaming proxy with token kept on the server), `/api/research/fetch` (SSRF-protected text fetch).
- **Supabase migration** (`supabase/migrations/0001_vok.sql`): 11 tables, foreign keys, indexes, checks, RLS owner policies, `anon` revoked.
- **Cloudflare Workers source** (`cloudflare/api-gateway`, `cloudflare/queue-consumer`) and wrangler configs. **Not deployed.**
- **Docs**: README, architecture, engine, Supabase, Cloudflare, security, this report, and `benchmarks/results.json`.

## 2. Architecture and technology choices
Next.js 16 + React 19 + TypeScript on Vercel. Rust engine: browser WASM + native `vokd` (llama.cpp/GGUF). Supabase Auth + PostgreSQL as the single source of truth with RLS. Cloudflare Workers/KV/R2/Queues for edge and background jobs (D1 not used). Request flows and ownership are detailed in `docs/ARCHITECTURE.md`.

## 3. Model and licence
- Measured run: **Qwen2.5-Coder-0.5B-Instruct, Q4_K_M, Apache-2.0** (491,400,064 bytes) via llama-cpp-python 0.3.38.
- Default suggestion for the <5 GB target: **Qwen3.5-4B-Instruct, Apache-2.0** (~3.3 GB download). Not benchmarked here (not downloaded).
- Alternatives listed in Models: Qwen2.5-Coder-1.5B (Apache-2.0, ~1.0 GB), Qwen2.5-Coder-7B (Apache-2.0, ~4.7 GB, exceeds strict budget), Qwen2.5-Coder-3B (Qwen Research licence, check terms).
- Browser model: original compact transformer, MIT-licensed code in this repo.

## 4. Actual RAM consumption
- llama-cpp-python server, 0.5B Q4_K_M, n_ctx 2048: **985,920 kB RSS (~963 MB)** after requests.
- `vokd` process: **~4 MB RSS** (model runs in llama.cpp's process).
- Browser WASM module: 148,228 bytes; weights stored in IndexedDB.
- 4B/7B RAM was **not measured** here. Estimate only from weights + KV cache, then measure with `/usr/bin/time -v` or `/proc/<pid>/status`.

## 5. Benchmark results
`vokd bench --llama http://127.0.0.1:8080 --model qwen2.5-coder-0.5b`:

| Case | Category | Pass | Latency |
|---|---|---|---|
| code_rust_sum | code | yes | 3,820 ms |
| reason_bat_ball | reasoning | no | 9,187 ms |
| math_arithmetic | math | no | 809 ms |
| instruction_lowercase | instruction | yes | 324 ms |
| research_citation | research | no | 2,876 ms |
| tool_json | tool | yes | 1,220 ms |

Overall **3/6 (50%)**, 18,240 ms total on CPU. This is a 6-case sanity gate, not a capability ranking. No claim of Sonnet/Opus parity is made.

Component benchmark (no model): memory retrieval hit@1 **87.5%**, hit@3 **100%** (8 cases); knowledge retrieval hit@1 **100%** (6 cases); 1 near-duplicate merged; 2 ms. Offline fallback: **0/6** (echo guard).

## 6. Working features (verified)
- Signup/login/logout in local device mode (PBKDF2-SHA256) — tested in browser automation.
- Chat: `/plan`, `/design`, `/analyze`, `/help` commands; local WASM generation; training step and weight save; conversation history; markdown/code rendering; attachments.
- Code workspace: Rust/WASM analysis, pre-flight checks, test skeletons — tested.
- Research workspace: pasted source, provenance fields, licence/injection classification, extractive cited brief — tested. URL fetch route implemented (not run against live external sites in this session).
- Agent workspace: Rust/WASM plan, bounded tool execution, sensitive step blocking, logs and history — tested.
- Memory, Projects, Models (local latency/heap measurement), Usage, Settings (export, delete), Security (password change, audit view) — pages tested.
- Native engine: `vokd` connects to llama.cpp, streams SSE with bearer auth and rate limiting — verified end-to-end against a real GGUF model.
- Rust unit tests: 47 pass. Next.js production build passes (18 routes).
- Vercel production deployment of the latest commit (see section 12).

## 7. Incomplete features
- Supabase cloud auth/sync is wired in code but not active: the free plan is at its 2-active-project limit. Run the migration and set env vars to enable.
- Cloudflare Workers, R2, KV and Queues source is not deployed or live-tested.
- Cloud sync covers conversations/messages/profile only; other workspaces are local-first.
- Password recovery does not work for synthetic `username@vok.ai` addresses.
- Sandboxed test execution (running generated code in an isolated container) is not built; the app does not execute generated code.
- GitHub OAuth/App integration (repo listing, branches, PRs) is not implemented; only repo-URL metadata and safe public research fetching exist. No GitHub token is used.
- Larger models (4B/7B) were not downloaded or benchmarked here.

## 8. Known limitations
- The browser engine is a tiny experimental transformer, not a useful general assistant.
- The default open-weight model is 4B class; it is not frontier-level.
- Free infrastructure does not include AI inference compute. `vokd` needs your CPU/GPU and RAM.
- The native benchmark suite is very small.
- No independent security audit or penetration test was performed.

## 9. Security test results
Rust tests cover: input validation, secret redaction, injection detection/wrapping, SSRF URL blocking, sandbox path traversal, approval rejection (tool never runs), role permission denial, retry limits, cancellation, bearer auth (401), rate limit window, message role/size validation. Web build sets security headers. RLS policies are authored but **not executed** against a live project. Details and gaps: `docs/SECURITY.md`.

## 10. Free-tier usage and constraints
- Supabase Free: 2 active projects (at limit), 500 MB DB, 1 GB storage, 5 GB egress, 50k MAU, pauses after 1 week idle, no backups.
- Cloudflare Workers Free: 100k req/day, 10 ms CPU, 128 MB memory. KV: 100k reads/day, 1k writes/day. R2: 10 GB-month, 1M/10M ops. Queues: 10k ops/day, 24 h retention.
- No paid plan was purchased or upgraded. No paid AI API is used.
- Vercel: Hobby plan (existing). Local usage counters and quota reference are in the Usage workspace.

## 11. GitHub repository
https://github.com/AzanChishiya/vok-ai

## 12. Vercel deployment URL
https://vok-ai-tau.vercel.app (project `vok-ai`, root `web`, builds Rust WASM during the Vercel build)

## 13. Backend deployment status
- The native `vokd` service is **not hosted publicly**. It was built and tested locally in this environment. Vercel serverless and Cloudflare Workers cannot host a multi-GB model.
- Vercel API routes (`/api/engine/health`, `/api/engine/chat`) are deployed but report `configured: false` until `VOK_INFERENCE_URL` and `VOK_INFERENCE_TOKEN` point at a running `vokd`.
- Cloudflare Workers: source only, not deployed.

## 14. Run the Rust inference engine
```bash
cargo build --release -p vokd

# Start llama.cpp (example: llama-server from llama.cpp repo, or llama-cpp-python server)
llama-server -m Qwen3.5-4B-Q4_K_M.gguf --host 127.0.0.1 --port 8080 --ctx-size 8192

# Start VOK.AI engine (token >= 16 chars; refuses otherwise)
export VOK_ENGINE_TOKEN="$(openssl rand -hex 24)"
./target/release/vokd serve --port 8787 --token "$VOK_ENGINE_TOKEN" \
  --llama http://127.0.0.1:8080 --model qwen3.5-4b

# In Vercel: VOK_INFERENCE_URL=http://<engine-host>:8787  VOK_INFERENCE_TOKEN=<same token>
# Test: curl -N -X POST http://127.0.0.1:8787/v1/chat \
#   -H "Authorization: Bearer $VOK_ENGINE_TOKEN" -H 'Content-Type: application/json' \
#   -d '{"messages":[{"role":"user","content":"hello"}],"stream":true}'
```
Full flags, model registry and measurement commands: `docs/ENGINE.md`.
