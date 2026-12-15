//! Model abstraction layer.
//! - `LlamaCppBackend` streams from a local llama.cpp server (GGUF open-weight models).
//! - `OfflineBackend` is an honest rule-based fallback when no model is loaded. It is not an LLM.
//! The application only depends on the `ModelBackend` trait, so other runtimes (candle, mistral.rs) can be added.

use serde::{Deserialize, Serialize};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpStream;
use std::time::{Duration, Instant};
use vok_core::{Message, Result, VokError};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModelInfo {
    pub id: String,
    pub name: String,
    pub license: String,
    pub params_b: f32,
    pub quant: String,
    pub weights_size: String,
    pub context_tokens: usize,
    pub runtime: String,
    pub fits_5gb_budget: bool,
    pub source_url: String,
    pub notes: String,
}

/// Curated open-weight registry. Sizes are from public model tags/pages (Dec 2026); check the source before download.
/// RAM figures must be measured on the target machine with `vokd bench`; they are not claimed here.
pub fn registry() -> Vec<ModelInfo> {
    vec![
        ModelInfo {
            id: "qwen3.5-4b".into(),
            name: "Qwen3.5-4B-Instruct".into(),
            license: "Apache-2.0".into(),
            params_b: 4.0,
            quant: "Q4_K_M".into(),
            weights_size: "~3.3 GB (Ollama qwen3.5:4b tag)".into(),
            context_tokens: 262144,
            runtime: "llama.cpp".into(),
            fits_5gb_budget: true,
            source_url: "https://huggingface.co/Qwen/Qwen3.5-4B".into(),
            notes: "Default pick for the <5 GB target. Tool calling and reasoning mode. Verify RAM with real context length.".into(),
        },
        ModelInfo {
            id: "qwen2.5-coder-1.5b".into(),
            name: "Qwen2.5-Coder-1.5B-Instruct".into(),
            license: "Apache-2.0".into(),
            params_b: 1.5,
            quant: "Q4_K_M".into(),
            weights_size: "~1.0 GB (Ollama qwen2.5-coder:1.5b)".into(),
            context_tokens: 32768,
            runtime: "llama.cpp".into(),
            fits_5gb_budget: true,
            source_url: "https://huggingface.co/Qwen/Qwen2.5-Coder-1.5B-Instruct".into(),
            notes: "Lowest RAM, fastest CPU option. Good for code completion and short Q&A; weak agentic coding.".into(),
        },
        ModelInfo {
            id: "qwen2.5-coder-7b".into(),
            name: "Qwen2.5-Coder-7B-Instruct".into(),
            license: "Apache-2.0".into(),
            params_b: 7.6,
            quant: "Q4_K_M".into(),
            weights_size: "~4.7 GB (Ollama qwen2.5-coder:7b)".into(),
            context_tokens: 32768,
            runtime: "llama.cpp".into(),
            fits_5gb_budget: false,
            source_url: "https://huggingface.co/Qwen/Qwen2.5-Coder-7B-Instruct".into(),
            notes: "Better coding quality, but the file alone is near 5 GB; needs ~6+ GB RAM with context. Exceeds the strict budget.".into(),
        },
        ModelInfo {
            id: "qwen2.5-coder-3b".into(),
            name: "Qwen2.5-Coder-3B-Instruct".into(),
            license: "Qwen Research License (non-commercial restrictions)".into(),
            params_b: 3.1,
            quant: "Q4_K_M".into(),
            weights_size: "~1.9 GB (Ollama qwen2.5-coder:3b)".into(),
            context_tokens: 32768,
            runtime: "llama.cpp".into(),
            fits_5gb_budget: true,
            source_url: "https://huggingface.co/Qwen/Qwen2.5-Coder-3B-Instruct".into(),
            notes: "Fits the budget but has a research licence. Check commercial-use terms before production use.".into(),
        },
    ]
}

pub fn find_model(id: &str) -> Option<ModelInfo> {
    registry().into_iter().find(|m| m.id == id || m.name.eq_ignore_ascii_case(id))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GenerateRequest {
    pub messages: Vec<Message>,
    pub max_tokens: usize,
    pub temperature: f32,
}

impl GenerateRequest {
    pub fn new(prompt: &str) -> Self {
        Self { messages: vec![Message::new(vok_core::Role::User, prompt)], max_tokens: 256, temperature: 0.6 }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GenerationStats {
    pub text: String,
    pub chunks: usize,
    pub latency_ms: u64,
    pub backend: String,
    pub model: String,
}

pub trait ModelBackend {
    fn info(&self) -> ModelInfo;
    fn health(&self) -> bool;
    fn generate(
        &mut self,
        req: &GenerateRequest,
        on_token: &mut dyn FnMut(&str),
        cancelled: &dyn Fn() -> bool,
    ) -> Result<GenerationStats>;
}

/// Offline rule-based fallback. Clearly not an LLM; it never pretends to generate from weights.
pub struct OfflineBackend;

impl ModelBackend for OfflineBackend {
    fn info(&self) -> ModelInfo {
        ModelInfo {
            id: "vok-offline".into(),
            name: "VOK Offline Responder (no model loaded)".into(),
            license: "MIT".into(),
            params_b: 0.0,
            quant: "none".into(),
            weights_size: "0".into(),
            context_tokens: 0,
            runtime: "built-in".into(),
            fits_5gb_budget: true,
            source_url: "https://github.com/AzanChishiya/vok-ai".into(),
            notes: "Deterministic helper. Start vokd with --llama http://127.0.0.1:8080 to use a real open-weight model.".into(),
        }
    }

    fn health(&self) -> bool {
        true
    }

    fn generate(
        &mut self,
        req: &GenerateRequest,
        on_token: &mut dyn FnMut(&str),
        cancelled: &dyn Fn() -> bool,
    ) -> Result<GenerationStats> {
        let start = Instant::now();
        let last = req.messages.last().map(|m| m.content.as_str()).unwrap_or("");
        let answer = format!(
            "No open-weight model is loaded, so this is the offline helper, not a language model.\n\
             It echoes your request: \"{}\"\n\
             To get real answers, start `vokd serve --llama http://127.0.0.1:8080` with a GGUF model \
             (default suggestion: Qwen3.5-4B-Instruct, Apache-2.0) and point VOK_INFERENCE_URL at it. \
             The browser also has a separate tiny Rust/WASM model for local experimentation.",
            vok_core::truncate_chars(last.trim(), 200)
        );
        let mut chunks = 0;
        for piece in answer.split_inclusive(' ') {
            if cancelled() {
                return Err(VokError::Cancelled);
            }
            on_token(piece);
            chunks += 1;
        }
        Ok(GenerationStats { text: answer, chunks, latency_ms: start.elapsed().as_millis() as u64, backend: "offline".into(), model: "vok-offline".into() })
    }
}

fn parse_http_endpoint(base_url: &str) -> Result<(String, u16)> {
    let rest = base_url.trim().trim_end_matches('/');
    let rest = rest.strip_prefix("http://").ok_or_else(|| VokError::InvalidInput("llama.cpp URL must start with http://".into()))?;
    let authority = rest.split('/').next().unwrap_or(rest);
    let (host, port) = match authority.rsplit_once(':') {
        Some((h, p)) => (h.to_string(), p.parse::<u16>().map_err(|_| VokError::InvalidInput("invalid port".into()))?),
        None => (authority.to_string(), 80),
    };
    if host.is_empty() || host.contains('@') {
        return Err(VokError::InvalidInput("invalid llama.cpp host".into()));
    }
    Ok((host, port))
}

#[derive(Debug, Clone)]
pub struct LlamaCppConfig {
    pub base_url: String,
    pub api_key: Option<String>,
    pub timeout_ms: u64,
    pub max_retries: u32,
    pub model_id: String,
}

impl LlamaCppConfig {
    pub fn local(model_id: &str) -> Self {
        Self { base_url: "http://127.0.0.1:8080".into(), api_key: None, timeout_ms: 120_000, max_retries: 1, model_id: model_id.into() }
    }
}

pub struct LlamaCppBackend {
    cfg: LlamaCppConfig,
    model: ModelInfo,
}

impl LlamaCppBackend {
    pub fn new(cfg: LlamaCppConfig) -> Result<Self> {
        parse_http_endpoint(&cfg.base_url)?;
        let mut model = find_model(&cfg.model_id).unwrap_or_else(|| ModelInfo {
            id: cfg.model_id.clone(),
            name: format!("llama.cpp model ({})", cfg.model_id),
            license: "check the model card".into(),
            params_b: 0.0,
            quant: "GGUF".into(),
            weights_size: "local file".into(),
            context_tokens: 0,
            runtime: "llama.cpp".into(),
            fits_5gb_budget: true,
            source_url: "https://github.com/ggml-org/llama.cpp".into(),
            notes: "Custom model id. Confirm licence and RAM on your machine.".into(),
        });
        model.runtime = "llama.cpp".into();
        Ok(Self { cfg, model })
    }

    fn connect(&self) -> Result<TcpStream> {
        let (host, port) = parse_http_endpoint(&self.cfg.base_url)?;
        let addr = format!("{host}:{port}");
        let stream = TcpStream::connect(&addr).map_err(|e| VokError::Backend(format!("cannot reach llama.cpp at {addr}: {e}")))?;
        let timeout = Duration::from_millis(self.cfg.timeout_ms);
        stream.set_read_timeout(Some(timeout)).ok();
        stream.set_write_timeout(Some(timeout)).ok();
        Ok(stream)
    }
}

impl ModelBackend for LlamaCppBackend {
    fn info(&self) -> ModelInfo {
        self.model.clone()
    }

    fn health(&self) -> bool {
        // llama.cpp's llama-server exposes /health; llama-cpp-python exposes /v1/models instead.
        for path in ["/health", "/v1/models"] {
            let Ok(mut stream) = self.connect() else { return false };
            let req = format!("GET {path} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n");
            if stream.write_all(req.as_bytes()).is_err() {
                continue;
            }
            let mut buf = String::new();
            let _ = stream.read_to_string(&mut buf);
            if buf.lines().next().unwrap_or("").contains("200") {
                return true;
            }
        }
        false
    }

    fn generate(
        &mut self,
        req: &GenerateRequest,
        on_token: &mut dyn FnMut(&str),
        cancelled: &dyn Fn() -> bool,
    ) -> Result<GenerationStats> {
        let start = Instant::now();
        let body = serde_json::json!({
            "model": self.cfg.model_id,
            "messages": req.messages.iter().map(|m| serde_json::json!({
                "role": match m.role { vok_core::Role::System => "system", vok_core::Role::User => "user", vok_core::Role::Assistant => "assistant", vok_core::Role::Tool => "tool" },
                "content": m.content
            })).collect::<Vec<_>>(),
            "max_tokens": req.max_tokens.clamp(1, 8192),
            "temperature": req.temperature.clamp(0.0, 2.0),
            "stream": true
        });
        let body = serde_json::to_string(&body).map_err(|e| VokError::Backend(e.to_string()))?;
        let (host, port) = parse_http_endpoint(&self.cfg.base_url)?;

        let mut attempt = 0;
        loop {
            if cancelled() {
                return Err(VokError::Cancelled);
            }
            match self.stream_once(&host, port, &body, on_token, cancelled, start) {
                Ok(stats) => return Ok(stats),
                Err(VokError::Cancelled) => return Err(VokError::Cancelled),
                Err(e) if attempt < self.cfg.max_retries => {
                    attempt += 1;
                    let _ = e;
                    continue;
                }
                Err(e) => return Err(e),
            }
        }
    }
}

impl LlamaCppBackend {
    fn stream_once(
        &self,
        host: &str,
        port: u16,
        body: &str,
        on_token: &mut dyn FnMut(&str),
        cancelled: &dyn Fn() -> bool,
        start: Instant,
    ) -> Result<GenerationStats> {
        let mut stream = self.connect()?;
        let mut headers = format!(
            "POST /v1/chat/completions HTTP/1.1\r\nHost: {host}:{port}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nAccept: text/event-stream\r\nConnection: close\r\n",
            body.len()
        );
        if let Some(key) = &self.cfg.api_key {
            headers.push_str(&format!("Authorization: Bearer {key}\r\n"));
        }
        headers.push_str("\r\n");
        stream.write_all(headers.as_bytes()).map_err(|e| VokError::Backend(format!("write failed: {e}")))?;
        stream.write_all(body.as_bytes()).map_err(|e| VokError::Backend(format!("write failed: {e}")))?;
        stream.flush().ok();

        let mut reader = BufReader::new(stream);
        let mut status_line = String::new();
        reader.read_line(&mut status_line).map_err(|e| VokError::Backend(format!("read failed: {e}")))?;
        if !status_line.contains(" 200") {
            return Err(VokError::Backend(format!("llama.cpp returned: {}", status_line.trim())));
        }
        // Skip response headers.
        loop {
            let mut line = String::new();
            let n = reader.read_line(&mut line).map_err(|e| VokError::Backend(e.to_string()))?;
            if n == 0 || line == "\r\n" || line == "\n" {
                break;
            }
        }
        let mut text = String::new();
        let mut chunks = 0usize;
        loop {
            if cancelled() {
                return Err(VokError::Cancelled);
            }
            let mut line = String::new();
            let n = reader.read_line(&mut line).map_err(|e| VokError::Backend(e.to_string()))?;
            if n == 0 {
                break;
            }
            let line = line.trim();
            let Some(data) = line.strip_prefix("data:") else { continue };
            let data = data.trim();
            if data == "[DONE]" {
                break;
            }
            let Ok(v) = serde_json::from_str::<serde_json::Value>(data) else { continue };
            if let Some(tok) = v["choices"][0]["delta"]["content"].as_str() {
                if !tok.is_empty() {
                    on_token(tok);
                    text.push_str(tok);
                    chunks += 1;
                }
            }
        }
        Ok(GenerationStats { text, chunks, latency_ms: start.elapsed().as_millis() as u64, backend: "llama.cpp".into(), model: self.cfg.model_id.clone() })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;

    fn mock_llama(chunks: Vec<&'static str>) -> (String, std::thread::JoinHandle<()>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let handle = std::thread::spawn(move || {
            let (stream, _) = listener.accept().unwrap();
            let mut reader = BufReader::new(stream.try_clone().unwrap());
            let mut content_len = 0usize;
            loop {
                let mut line = String::new();
                if reader.read_line(&mut line).unwrap_or(0) == 0 || line == "\r\n" {
                    break;
                }
                if let Some(v) = line.to_ascii_lowercase().strip_prefix("content-length:") {
                    content_len = v.trim().parse().unwrap_or(0);
                }
            }
            let mut body = vec![0u8; content_len];
            let _ = reader.read_exact(&mut body);
            let mut out = stream;
            write!(out, "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\n").unwrap();
            for c in chunks {
                let payload = serde_json::json!({"choices":[{"delta":{"content": c}}]});
                write!(out, "data: {payload}\n\n").unwrap();
            }
            write!(out, "data: [DONE]\n\n").unwrap();
        });
        (format!("http://{addr}"), handle)
    }

    #[test]
    fn offline_backend_streams_and_reports_honestly() {
        let mut b = OfflineBackend;
        let mut out = String::new();
        let stats = b.generate(&GenerateRequest::new("hello"), &mut |t| out.push_str(t), &|| false).unwrap();
        assert!(stats.text.contains("offline helper"));
        assert_eq!(out, stats.text);
        assert!(stats.chunks > 5);
        assert!(b.info().params_b == 0.0);
    }

    #[test]
    fn offline_backend_honours_cancel() {
        let mut b = OfflineBackend;
        let r = b.generate(&GenerateRequest::new("hello"), &mut |_| {}, &|| true);
        assert_eq!(r.unwrap_err(), VokError::Cancelled);
    }

    #[test]
    fn llama_backend_streams_sse() {
        let (url, h) = mock_llama(vec!["Hello", ", ", "world"]);
        let cfg = LlamaCppConfig { base_url: url, api_key: None, timeout_ms: 5000, max_retries: 0, model_id: "qwen3.5-4b".into() };
        let mut b = LlamaCppBackend::new(cfg).unwrap();
        let mut saw = Vec::new();
        let stats = b.generate(&GenerateRequest::new("hi"), &mut |t| saw.push(t.to_string()), &|| false).unwrap();
        assert_eq!(stats.text, "Hello, world");
        assert_eq!(saw.len(), 3);
        assert_eq!(stats.backend, "llama.cpp");
        h.join().unwrap();
    }

    #[test]
    fn llama_backend_errors_when_unreachable() {
        let cfg = LlamaCppConfig { base_url: "http://127.0.0.1:1".into(), api_key: None, timeout_ms: 300, max_retries: 0, model_id: "x".into() };
        let mut b = LlamaCppBackend::new(cfg).unwrap();
        assert!(b.generate(&GenerateRequest::new("hi"), &mut |_| {}, &|| false).is_err());
        assert!(!b.health());
    }

    #[test]
    fn registry_has_budget_default() {
        let reg = registry();
        let default = find_model("qwen3.5-4b").unwrap();
        assert_eq!(default.license, "Apache-2.0");
        assert!(default.fits_5gb_budget);
        assert!(reg.iter().any(|m| !m.fits_5gb_budget));
        assert!(LlamaCppBackend::new(LlamaCppConfig { base_url: "https://example.com".into(), ..LlamaCppConfig::local("x") }).is_err());
    }
}
