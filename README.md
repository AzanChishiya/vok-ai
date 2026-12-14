# vok.ai — Autonomous AI Agent (Rust)

A small autonomous AI agent that runs on Rust (compiled to WebAssembly). It learns continuously from conversations, code, and external sources. No external AI provider API is used; training happens locally in the browser.

Built by **Azan Hussain**.

## Features
- Rust core (WASM): compact transformer, generation, online training, agent tools.
- Chat UI on Next.js, deployable to Vercel.
- Auth: username + password (Supabase or local fallback).
- Continuous learning: every exchange trains the model; ingest URLs and GitHub repos.
- Tools: `/analyze <code>`, `/design <desc>`, Learn URL, Learn GitHub.
- Memory-efficient: ~137KB WASM core; runs well under 5GB.

## Project layout
- `rust-core/` — Rust crate (WASM).
- `web/` — Next.js app (Vercel).
- `supabase/migrations/` — DB schema + RLS.

## Build Rust core
```bash
cd rust-core
cargo install wasm-pack  # if needed
rustup target add wasm32-unknown-unknown
wasm-pack build --target web --release
cp -r pkg ../web/public/wasm/
```

## Run web
```bash
cd web
npm install
npm run dev
```

## Environment variables (Vercel / .env.local)
```
NEXT_PUBLIC_SUPABASE_URL=...
NEXT_PUBLIC_SUPABASE_ANON_KEY=...
```
If not set, auth falls back to local storage.

## Supabase setup
1. Create a Supabase project (free tier).
2. Run `supabase/migrations/0001_vok.sql` in the SQL editor.
3. Copy URL + anon key to env vars.

Note: free tier limits active projects to 2. Pause an unused project or upgrade if needed.

## Deploy to Vercel
Push to GitHub; import the `web/` folder in Vercel. Build command: `npm run build`. Output: Next.js default.

## Credits
Created by Azan Hussain. vok.ai.