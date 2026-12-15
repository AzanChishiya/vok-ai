# Cloudflare setup

**Status: source included, not deployed.** No Cloudflare account is connected to this workspace. The web app works without Cloudflare (Vercel hosts the frontend and the inference proxy). Deploy these Workers when you have a Cloudflare account; no paid plan is required for the free-tier usage described here.

## Components
- `cloudflare/api-gateway` — Worker: Supabase token verification, KV rate limit (60/min/user), `/v1/chat` proxy to `vokd`, `/v1/files` upload/list/get/delete on R2 with per-user keys, queue producer.
- `cloudflare/queue-consumer` — Worker: R2 document indexing metadata, idempotent output, retries and dead-letter queue.

## Deploy steps
```bash
npm install -g wrangler
wrangler login

# 1. KV namespace for rate limits
wrangler kv namespace create VOK_RATE
# copy the id into api-gateway/wrangler.toml

# 2. R2 bucket
wrangler r2 bucket create vok-files

# 3. Queues (main + dead letter)
wrangler queues create vok-jobs
wrangler queues create vok-jobs-dlq

# 4. Gateway secrets and vars
cd cloudflare/api-gateway
# edit wrangler.toml: ALLOWED_ORIGIN, SUPABASE_URL, KV id
wrangler secret put SUPABASE_ANON_KEY
wrangler secret put INFERENCE_URL        # e.g. https://engine.example.com (vokd behind TLS)
wrangler secret put INFERENCE_TOKEN      # same as vokd --token
wrangler deploy

# 5. Queue consumer
cd ../queue-consumer
# edit wrangler.toml: SUPABASE_URL, queue/DLQ names
wrangler secret put SUPABASE_SERVICE_ROLE_KEY
wrangler deploy
```

Point the frontend at the gateway by changing `/api/engine/*` or by calling `https://<gateway>/v1/chat` with the Supabase access token. The Worker checks the token with `GET {SUPABASE_URL}/auth/v1/user`; no JWT secret is stored in the Worker.

## Security properties
- Every route except `/health` requires a valid Supabase access token.
- KV rate limiting per user (fixed 1-minute window).
- Request body limit 256 KB on chat; upload limit 5 MB; upload MIME allow-list.
- R2 keys are prefixed `u/{userId}/`. GET/DELETE check the prefix, so one user cannot read another user's objects.
- `INFERENCE_TOKEN` and `SUPABASE_SERVICE_ROLE_KEY` are Worker secrets, never in client code.
- The queue consumer validates the job shape and key prefix before touching R2; invalid messages are acked, failures retried and sent to the DLQ after `max_retries = 3`.

## Free-tier limits (checked December 2026)
- Workers Free: 100,000 requests/day, 10 ms CPU per invocation, 128 MB memory, 50 subrequests/request.
- KV Free: 100,000 reads/day, 1,000 writes/day, 1,000 deletes/list/day, 1 GB stored.
- R2 Free: 10 GB-month storage, 1 million Class A operations/month, 10 million Class B/month, free egress.
- Queues Free: 10,000 operations/day, 24 h retention.

Keep 15–20% headroom. A KV write happens on every gateway request for rate limiting; at 1,000 writes/day the free KV limit is the first bottleneck. If you approach it, move the counter to Durable Objects (paid) or rate limit in `vokd` (already implemented: 60/min per process).

## Why no D1
Supabase PostgreSQL is the single source of truth. D1 would duplicate application data with no measured requirement. Add D1 only if a concrete latency or offline requirement is measured first.
