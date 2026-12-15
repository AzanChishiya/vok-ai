# Security

## Implemented and tested (Rust unit tests, `cargo test --workspace`)
- **Input validation**: empty, oversized (>64 KB) and NUL-containing messages rejected (`vok-security`).
- **Secret redaction**: `sk-`, `ghp_`, `AIza`, JWT and `password=` / `token=` patterns replaced before logs (`redact_secrets`, tested).
- **Prompt-injection detection**: untrusted text flagged for ignore-instructions, system-prompt leak, role override, secret exfiltration, permission escalation, destructive commands, approval bypass. Flagged content is wrapped as data; the Research brief skips flagged sources and Knowledge approval is denied (`detect_prompt_injection`, `wrap_untrusted`, tested).
- **SSRF protection**: `validate_url` allows only http/https, rejects URL credentials, localhost, `.local`/`.internal`, private, loopback, link-local, CGNAT, multicast and IPv4-mapped IPv6 addresses. The web `/api/research/fetch` route repeats these checks, adds DNS resolution checks for every redirect hop, limits to 3 redirects, 256 KB, 10 s timeout and text/HTML content types.
- **Path sandbox**: `safe_join` rejects absolute paths, `..`, and symlink escapes. `Toolbox` disables `shell_exec` (returns PermissionDenied). Tested for traversal and absolute paths.
- **Approval policy**: `deploy`, `git_push`, `publish`, `shell_exec`, `send_email`, `purchase`, `delete_data` require approval. Agent tests confirm a rejected tool never executes. Role allow-lists block tools outside a specialist's permission even when approved.
- **Agent guards**: max 8 steps, max 2 retries, 120 s total timeout, cancellation before steps/retries/stream chunks, no self-modification of permissions.
- **Inference service**: `vokd serve` refuses to start without a 16+ character token; constant-time bearer comparison (tested); 60 requests/minute rate limit (tested); body/message/role validation (tested); 404 by default.
- **Local auth**: passwords hashed with PBKDF2-SHA256, 210,000 iterations, random 16-byte salt, constant-time hash comparison; never stored plaintext. Cloud mode delegates to Supabase Auth. No homemade cryptography.
- **RLS**: Supabase migration enables RLS on all 11 tables, owner-only policies for select/insert/update/delete, conversation-owner check on message inserts, `anon` privileges revoked, cascade delete from `auth.users`.

## Web hardening (Vercel)
`next.config.ts` sets: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` (camera/mic/geolocation/payment off), HSTS, `poweredByHeader: false`.

## Secrets
- Server-only (Vercel): `VOK_INFERENCE_URL`, `VOK_INFERENCE_TOKEN`.
- Public (Vercel): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
- `SUPABASE_SERVICE_ROLE_KEY`: only for the Cloudflare queue consumer (server-side) and admin tasks. Never in the web app.
- `.env*` files are not committed.

## Known gaps (do not claim these as done)
- Cloudflare Worker gateway is not deployed; its auth/rate-limit code has not been integration-tested against live Cloudflare.
- RLS policies were written but not executed here because a VOK.AI Supabase project could not be created on the free plan.
- No CSRF token layer: the web app uses no cookie-based state-changing endpoints; API routes require JSON and do not use cookies today. If cookie auth is added, add CSRF protection.
- Email password recovery is not functional for synthetic `username@vok.ai` addresses.
- Generated code is not executed anywhere in production. Tests and builds must run in a separate isolated environment with CPU/memory/time limits, no network and no credentials; that runner is not part of this build.
- Dependency scanning and automated SAST are not configured in CI.
- `vokd` is designed for a trusted network segment behind a TLS reverse proxy (Caddy/Cloudflare Tunnel). TLS termination itself is not included.
