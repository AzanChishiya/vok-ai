# VOK.AI Rust engine

## Crates

`cargo test --workspace` builds and tests all crates: `vok-core`, `vok-security`, `vok-memory`, `vok-code`, `vok-learn`, `vok-research`, `vok-tools`, `vok-agent`, `vok-inference`, `vok-evaluation`, and the `vokd` binary.

`rust-core/` is a separate crate (own `[workspace]`) that compiles to WASM for the browser.

## `vokd` commands

```bash
vokd info [--llama http://127.0.0.1:8080] [--model qwen3.5-4b] [--json]
vokd chat --prompt "..." [--llama ...] [--model ...] [--max-tokens 256]
vokd bench [--llama ...] [--model ...]
vokd analyze --root ./path/to/repo [--json]
vokd agent --task "..." --specialist coding --root ./repo [--json]
vokd serve --port 8787 --token "$VOK_ENGINE_TOKEN" [--llama http://127.0.0.1:8080] [--model qwen3.5-4b]
```

`serve` endpoints:
- `GET /health` — backend, model name, model health, registry, process RSS. No secrets.
- `POST /v1/chat` — requires `Authorization: Bearer <token>`. Body: `{"messages":[{"role","content"}],"max_tokens":512,"temperature":0.6,"stream":true}`. Streams `data: {"delta":"..."}` events and ends with `data: [DONE]`. Rate limit: 60 requests/minute per process.
- Refuses to start without a token of 16+ characters. Constant-time token comparison.
- Request body limit 256 KB; message limit 64 KB; roles restricted to user/assistant/system.

## llama.cpp setup

### Option A — official llama-server (recommended)
```bash
git clone https://github.com/ggml-org/llama.cpp && cd llama.cpp
cmake -B build && cmake --build build --config Release -j
./build/bin/llama-server -m /models/Qwen3.5-4B-Q4_K_M.gguf --host 127.0.0.1 --port 8080 --ctx-size 8192
```
Then `vokd serve --llama http://127.0.0.1:8080 --model qwen3.5-4b --token "$VOK_ENGINE_TOKEN"`.

`vokd` accepts `/health` (llama-server) or `/v1/models` (llama-cpp-python) as the health check.

### Option B — llama-cpp-python (used for the measured run in this session)
```bash
pip install 'llama-cpp-python[server]'
python3 -m llama_cpp.server --model /models/qwen2.5-coder-0.5b-instruct-q4_k_m.gguf \
  --host 127.0.0.1 --port 8080 --n_ctx 2048
```
The example requires `uvicorn`, `fastapi`, `sse-starlette`, `starlette-context`, `pydantic-settings`.

### Resource measurement
- `vokd info` and `vokd bench` print the `vokd` process RSS from `/proc/self/status`.
- llama.cpp runs in a separate process. Measure it with:
```bash
/usr/bin/time -v llama-server -m model.gguf ... 2> llama-time.txt
# or
awk '/VmRSS/' /proc/$(pgrep -f llama)/status
```
Only count the model process + KV cache + `vokd` when you compare with the 5 GB budget.

## Model registry (`vok-inference::registry`)

| id | Model | Licence | Weights | Context | Fits <5 GB? |
|---|---|---|---|---|---|
| `qwen3.5-4b` | Qwen3.5-4B-Instruct | Apache-2.0 | ~3.3 GB (Ollama `qwen3.5:4b`) | 262k | Default pick; verify RAM |
| `qwen2.5-coder-1.5b` | Qwen2.5-Coder-1.5B-Instruct | Apache-2.0 | ~1.0 GB | 32k | Yes |
| `qwen2.5-coder-7b` | Qwen2.5-Coder-7B-Instruct | Apache-2.0 | ~4.7 GB | 32k | No — needs ~6+ GB RAM with context |
| `qwen2.5-coder-3b` | Qwen2.5-Coder-3B-Instruct | Qwen Research licence | ~1.9 GB | 32k | Yes, but check commercial terms |

Other maintained Rust-compatible runtimes exist (candle, mistral.rs). `llama.cpp` is used because GGUF quantisation and CPU performance are mature and it exposes an OpenAI-compatible streaming endpoint.

## Measured results for this session (2026-12-15 UTC)

Environment: sandbox CPU, no GPU, 2 cores. Model: **Qwen2.5-Coder-0.5B-Instruct Q4_K_M** (491,400,064 bytes, Apache-2.0) served by llama-cpp-python 0.3.38 (llama.cpp backend), `--n_ctx 2048`, model id `qwen2.5-coder-0.5b`.

| Metric | Measured |
|---|---|
| llama server RSS after requests | 985,920 kB (~963 MB) |
| `vokd` process RSS | ~4 MB |
| Micro-suite (6 cases) | 3/6 = 50% — code yes, reasoning no, math no, instruction yes, research no, tool JSON yes |
| Suite latency | 18,240 ms total (CPU) |
| Memory retrieval hit@1 / hit@3 | 88% / 100% (8 cases) |
| Knowledge retrieval hit@1 | 100% (6 cases) |
| Streaming end-to-end via `vokd serve` | Verified: 401 without bearer token; SSE `data: {"delta":"OK"}` then `[DONE]` |
| Browser WASM module | 148,228 bytes, 2 layers, d_model 64, 139,907 parameters |

The 0.5B model was used because it was the only model small enough to download and run inside this sandbox. The pass rate shows the pipeline works; it does not say anything about 4B/7B quality. Run `vokd bench` with your chosen model for real numbers.

The offline fallback (`vokd bench` without `--llama`) scores **0/6** on purpose: the harness rejects replies that just repeat the prompt.
