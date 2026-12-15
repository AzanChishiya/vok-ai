# VOK.AI — independent AI platform

Built by **Azan Hussain**.

VOK.AI is an independent AI workspace for code, research and design:

- **Rust engine**: a modular Rust workspace (`crates/vok-*`, `services/inference`) plus a small Rust/WASM model that runs in the browser.
- **Native inference service (`vokd`)**: authenticated HTTP + SSE service that streams from open-weight GGUF models through llama.cpp.
- **Web app**: Next.js 16 + React 19 + TypeScript, premium light/dark interface, ten workspaces, deployed on Vercel.
- **Supabase**: Auth (username maps to `username@vok.ai`) and PostgreSQL schema with strict row level security.
- **Cloudflare**: Worker API gateway, R2 uploads, KV rate limiting and Queues consumer source (deploy needs your Cloudflare account).

Live frontend: https://vok-ai-tau.vercel.app · Source: https://github.com/AzanChishiya/vok-ai

## Honest status

| Area | Status |
|---|---|
| Web app + Vercel deploy | Deployed. Landing, auth, chat, code, research, projects, memory, agent, models, usage, settings, security. |
| Rust crates + tests | Implemented. 47 unit tests pass (`cargo test --workspace`). |
| Native engine with a real model | Tested with `Qwen2.5-Coder-0.5B-Instruct` Q4_K_M via llama-cpp-python. Streaming, bearer auth and benchmarks verified. |
| Browser WASM engine | Works. Tiny experimental transformer (139,907 params) plus deterministic tools, not a frontier model. |
| Supabase cloud auth + sync | Needs your Supabase project. Current account is at the free-tier project limit (2 active); the app runs in clearly-labelled local device mode until env vars are set. |
| Cloudflare Workers/R2/KV/Queues | Source included, **not deployed** (no Cloudflare account connected). |
| Frontier-model quality | **Not claimed.** The default native suggestion is `Qwen3.5-4B-Instruct` (Apache-2.0) for the <5 GB budget; measure on your hardware. |

See [docs/REPORT.md](docs/REPORT.md) for the full engineering report with measured numbers.

## Repository layout

```
vok-ai/
  Cargo.toml                 Rust workspace
  crates/
    vok-core/                shared types, errors, ToolExecutor
    vok-security/            input validation, secret redaction, injection guard, URL/path checks
    vok-memory/              typed memory, hash embeddings, dedupe, retrieval
    vok-code/                repo analysis, symbols, security scan, diff, test skeletons
    vok-learn/               provenance, licence checks, dedupe, versioned collections, eval gate
    vok-research/            question decomposition, source ranking, cited briefs
    vok-tools/               sandboxed file tools, calculator, code/design tools
    vok-agent/               specialist roles, plans, approvals, retries, limits
    vok-inference/           ModelBackend trait, llama.cpp backend, offline fallback, registry
    vok-evaluation/          micro-suite + memory/knowledge benchmarks
  services/inference/        `vokd` binary (CLI + HTTP service)
  rust-core/                 browser WASM crate (tiny transformer + tools)
  web/                       Next.js app (Vercel root)
  supabase/migrations/       0001_vok.sql (schema + RLS)
  cloudflare/                api-gateway + queue-consumer Workers (source)
  benchmarks/results.json    measured results from this build session
  docs/                      architecture, engine, Supabase, Cloudflare, security, report
```

## Quickstart

### Web app
```bash
cd web
npm install
npm run dev            # http://localhost:3000
```
Without Supabase env vars the app uses **local device mode**: PBKDF2-SHA256 (210k iterations) credentials and localStorage data scoped to the account.

### Rust workspace (tests + engine)
```bash
cargo test --workspace
cargo build --release -p vokd
./target/release/vokd info
./target/release/vokd bench
```

### Native engine with a real open-weight model
```bash
# Option A: llama.cpp server (recommended)
llama-server -m Qwen3.5-4B-Q4_K_M.gguf --host 127.0.0.1 --port 8080 --ctx-size 8192

./target/release/vokd serve --port 8787 --token "$VOK_ENGINE_TOKEN" \
  --llama http://127.0.0.1:8080 --model qwen3.5-4b
```
`vokd serve` refuses to start without a token of at least 16 characters. See [docs/ENGINE.md](docs/ENGINE.md) for llama-cpp-python, RAM measurement and flags.

### Browser WASM build
```bash
cd rust-core
wasm-pack build --target web --release -d /tmp/vok_pkg
cp -f /tmp/vok_pkg/* ../web/public/wasm/
```

## Environment variables

Vercel (server-side, never exposed to the browser):
```
VOK_INFERENCE_URL=http://your-engine-host:8787
VOK_INFERENCE_TOKEN=<same token as vokd --token>
```
Vercel (public):
```
NEXT_PUBLIC_SUPABASE_URL=https://<ref>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon key>
```
Never put `SUPABASE_SERVICE_ROLE_KEY` in the web app or in any `NEXT_PUBLIC_*` variable.

## Docs
- [Architecture](docs/ARCHITECTURE.md)
- [Engine + models + measured results](docs/ENGINE.md)
- [Supabase setup + RLS](docs/SUPABASE.md)
- [Cloudflare setup](docs/CLOUDFLARE.md)
- [Security](docs/SECURITY.md)
- [Final engineering report](docs/REPORT.md)

## Credits
Built by Azan Hussain · VOK.AI · 2026.
