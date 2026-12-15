//! vokd: VOK.AI inference daemon + CLI.
//! Commands:
//!   vokd info
//!   vokd chat   --prompt "..." [--llama http://127.0.0.1:8080] [--model qwen3.5-4b] [--max-tokens 256]
//!   vokd bench  [--llama http://127.0.0.1:8080] [--model qwen3.5-4b]
//!   vokd analyze --root ./some/repo
//!   vokd agent  --task "..." --specialist coding --root ./some/repo [--llama ...]
//!   vokd serve  --port 8787 --token $VOK_ENGINE_TOKEN [--llama http://127.0.0.1:8080] [--model qwen3.5-4b]

use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use vok_agent::{run_agent, AgentConfig, ApprovalDecision, Specialist};
use vok_core::{Message, Role, VokError};
use vok_evaluation::{memory_bench, report_to_markdown, run_backend, suite};
use vok_inference::{registry, GenerateRequest, LlamaCppBackend, LlamaCppConfig, ModelBackend, OfflineBackend};
use vok_security::validate_user_input;
use vok_tools::Toolbox;

const MAX_BODY_BYTES: usize = 256 * 1024;
const RATE_LIMIT_PER_MIN: u32 = 60;

struct Args {
    cmd: String,
    flags: HashMap<String, String>,
}

fn parse_args() -> Args {
    let mut it = std::env::args().skip(1);
    let cmd = it.next().unwrap_or_else(|| "info".into());
    let mut flags = HashMap::new();
    while let Some(a) = it.next() {
        if let Some(key) = a.strip_prefix("--") {
            let (k, v) = match key.split_once('=') {
                Some((k, v)) => (k.to_string(), v.to_string()),
                None => (key.to_string(), it.next().unwrap_or_else(|| "true".into())),
            };
            flags.insert(k, v);
        }
    }
    Args { cmd, flags }
}

impl Args {
    fn get(&self, k: &str) -> Option<&str> {
        self.flags.get(k).map(|s| s.as_str())
    }
    fn get_or(&self, k: &str, default: &str) -> String {
        self.get(k).unwrap_or(default).to_string()
    }
}

fn make_backend(args: &Args) -> Box<dyn ModelBackend + Send> {
    match args.get("llama") {
        Some(url) => {
            let cfg = LlamaCppConfig { base_url: url.to_string(), api_key: std::env::var("LLAMA_API_KEY").ok(), timeout_ms: 180_000, max_retries: 1, model_id: args.get_or("model", "qwen3.5-4b") };
            match LlamaCppBackend::new(cfg) {
                Ok(b) => Box::new(b),
                Err(e) => {
                    eprintln!("warning: invalid llama URL ({e}); using offline helper");
                    Box::new(OfflineBackend)
                }
            }
        }
        None => Box::new(OfflineBackend),
    }
}

fn rss_kb() -> Option<u64> {
    let status = std::fs::read_to_string("/proc/self/status").ok()?;
    for line in status.lines() {
        if let Some(rest) = line.strip_prefix("VmRSS:") {
            return rest.split_whitespace().next().and_then(|v| v.parse().ok());
        }
    }
    None
}

fn health_json(backend: &dyn ModelBackend) -> Value {
    let info = backend.info();
    json!({ "status": "ok", "backend": info.runtime, "model": info.name, "model_healthy": backend.health(), "models": registry(), "rss_kb": rss_kb() })
}

fn cmd_info(args: &Args) {
    let mut backend = make_backend(args);
    let info = backend.info();
    if args.get("json") == Some("true") {
        println!("{}", serde_json::to_string_pretty(&health_json(backend.as_ref())).unwrap_or_default());
        return;
    }
    println!("vokd {} — active backend: {} ({})", env!("CARGO_PKG_VERSION"), info.runtime, info.name);
    println!("llama.cpp reachable: {}", backend.health());
    println!("\nOpen-weight registry:");
    for m in registry() {
        println!("- {} | {} | {} | {} | ctx {} | fits <5GB: {} | {}", m.id, m.name, m.license, m.weights_size, m.context_tokens, m.fits_5gb_budget, m.source_url);
    }
    if let Some(kb) = rss_kb() {
        println!("\nvokd process RSS: {} MB", kb / 1024);
    }
    let _ = &mut backend;
}

fn cmd_chat(args: &Args) {
    let prompt = match args.get("prompt") {
        Some(p) => match validate_user_input(p) {
            Ok(p) => p,
            Err(e) => {
                eprintln!("error: {e}");
                std::process::exit(2);
            }
        },
        None => {
            eprintln!("--prompt is required");
            std::process::exit(2);
        }
    };
    let max_tokens: usize = args.get("max-tokens").and_then(|v| v.parse().ok()).unwrap_or(256);
    let mut backend = make_backend(args);
    let req = GenerateRequest { messages: vec![Message::new(Role::User, prompt)], max_tokens, temperature: 0.6 };
    let out = std::io::stdout();
    let mut lock = out.lock();
    let res = backend.generate(&req, &mut |tok| {
        let _ = lock.write_all(tok.as_bytes());
        let _ = lock.flush();
    }, &|| false);
    println!();
    match res {
        Ok(stats) => eprintln!("[{} | {} | {} chunks | {} ms]", stats.backend, stats.model, stats.chunks, stats.latency_ms),
        Err(e) => {
            eprintln!("error: {e}");
            std::process::exit(1);
        }
    }
}

fn cmd_bench(args: &Args) {
    let mut backend = make_backend(args);
    let report = run_backend(backend.as_mut(), &suite());
    let mem = memory_bench();
    println!("{}", report_to_markdown(&report));
    println!("\n## Component benchmark (no model involved)\n");
    println!("- Memory retrieval hit@1: {:.0}% ({} cases), hit@3: {:.0}%", mem.hit_at_1 * 100.0, mem.memory_cases, mem.hit_at_3 * 100.0);
    println!("- Knowledge retrieval hit@1: {:.0}% ({} cases), dedup merges: {}", mem.knowledge_hit_at_1 * 100.0, mem.knowledge_cases, mem.dedup_removed);
    println!("- Component benchmark time: {} ms", mem.pub_latency_ms);
    if let Some(kb) = rss_kb() {
        println!("- vokd process RSS (does not include llama.cpp): {} MB", kb / 1024);
    }
    println!("\nNote: LLM pass rates cover this 6-case micro-suite only. They are not a general capability claim.");
    println!("For model memory: measure llama-server RSS separately (e.g. `/usr/bin/time -v llama-server ...`).");
}

fn cmd_analyze(args: &Args) {
    let root = PathBuf::from(args.get_or("root", "."));
    let tb = Toolbox::new(&root);
    match tb.analyze_dir() {
        Ok(report) => {
            if args.get("json") == Some("true") {
                println!("{}", serde_json::to_string_pretty(&report).unwrap_or_default());
            } else {
                println!("{}", vok_tools::summarize_report(&report));
                println!("\nSymbols:");
                for s in report.symbols.iter().take(40) {
                    println!("- {} {} ({}:{})", s.kind, s.name, s.file, s.line);
                }
            }
        }
        Err(e) => {
            eprintln!("error: {e}");
            std::process::exit(1);
        }
    }
}

fn cmd_agent(args: &Args) {
    let task = args.get_or("task", "inspect the project");
    let specialist = Specialist::from_str(&args.get_or("specialist", "coding"));
    let root = PathBuf::from(args.get_or("root", "."));
    let tb = Toolbox::new(root);
    let mut approve = |step: &vok_agent::PlanStep| {
        eprintln!("Approval required for: {} (tool {:?}). Denied in non-interactive mode.", step.title, step.tool);
        ApprovalDecision::Rejected
    };
    let run = run_agent(&tb, specialist, &task, &AgentConfig::default(), &mut approve, &|| false);
    if args.get("json") == Some("true") {
        println!("{}", serde_json::to_string_pretty(&run).unwrap_or_default());
        return;
    }
    println!("Task: {} [{}] -> {:?}", run.task, run.specialist.label(), run.status);
    for s in &run.steps {
        println!("{}. [{}] {} (tool: {}, attempts: {})", s.index + 1, format!("{:?}", s.status).to_lowercase(), s.title, s.tool.clone().unwrap_or_else(|| "-".into()), s.attempts);
        if let Some(err) = &s.error {
            if s.status != vok_agent::StepStatus::Done {
                println!("     note: {err}");
            }
        }
        if let Some(out) = &s.output {
            if s.tool.is_some() {
                for line in out.lines().take(8) {
                    println!("     {line}");
                }
            }
        }
    }
    println!("{}", run.summary);
}

// ---------- HTTP server ----------

struct ServerState {
    token: String,
    backend: Mutex<Box<dyn ModelBackend + Send>>,
    rate: Mutex<RateState>,
}

struct RateState {
    window_start: Instant,
    count: u32,
}

pub fn is_authorized(header: Option<&str>, token: &str) -> bool {
    let Some(h) = header else { return false };
    let Some(given) = h.strip_prefix("Bearer ") else { return false };
    // Constant-time compare to avoid leaking the token by timing.
    let a = given.as_bytes();
    let b = token.as_bytes();
    if a.len() != b.len() || b.is_empty() {
        return false;
    }
    a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

pub fn check_rate(rate: &mut RateState, now: Instant) -> bool {
    if now.duration_since(rate.window_start) >= Duration::from_secs(60) {
        rate.window_start = now;
        rate.count = 0;
    }
    if rate.count >= RATE_LIMIT_PER_MIN {
        return false;
    }
    rate.count += 1;
    true
}

fn find_header<'a>(headers: &'a [(String, String)], name: &str) -> Option<&'a str> {
    headers.iter().find(|(k, _)| k.eq_ignore_ascii_case(name)).map(|(_, v)| v.as_str())
}

fn write_json(stream: &mut TcpStream, status: &str, body: &Value) {
    let body = body.to_string();
    let resp = format!("HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\nX-Content-Type-Options: nosniff\r\nCache-Control: no-store\r\n\r\n{}", body.len(), body);
    let _ = stream.write_all(resp.as_bytes());
}

fn parse_messages(v: &Value) -> Result<Vec<Message>, String> {
    let arr = v.get("messages").and_then(|m| m.as_array()).ok_or("messages array is required")?;
    if arr.is_empty() || arr.len() > 50 {
        return Err("messages must have 1-50 entries".into());
    }
    let mut out = Vec::new();
    for m in arr {
        let role = match m.get("role").and_then(|r| r.as_str()).unwrap_or("user") {
            "system" => Role::System,
            "assistant" => Role::Assistant,
            "user" => Role::User,
            other => return Err(format!("unsupported role: {other}")),
        };
        let content = m.get("content").and_then(|c| c.as_str()).ok_or("message content must be a string")?;
        if content.len() > vok_security::MAX_INPUT_BYTES {
            return Err("message too large".into());
        }
        out.push(Message::new(role, content));
    }
    Ok(out)
}

fn handle_conn(mut stream: TcpStream, state: Arc<ServerState>) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(10)));
    let Ok(clone) = stream.try_clone() else { return };
    let mut reader = BufReader::new(clone);
    let mut request_line = String::new();
    if reader.read_line(&mut request_line).unwrap_or(0) == 0 {
        return;
    }
    let parts: Vec<&str> = request_line.split_whitespace().collect();
    if parts.len() < 2 {
        return;
    }
    let (method, path) = (parts[0], parts[1]);

    let mut headers = Vec::new();
    let mut content_length = 0usize;
    loop {
        let mut line = String::new();
        match reader.read_line(&mut line) {
            Ok(0) | Err(_) => return,
            Ok(_) => {}
        }
        if line == "\r\n" || line == "\n" {
            break;
        }
        if let Some((k, v)) = line.split_once(':') {
            let (k, v) = (k.trim().to_string(), v.trim().to_string());
            if k.eq_ignore_ascii_case("content-length") {
                content_length = v.parse().unwrap_or(usize::MAX);
            }
            headers.push((k, v));
        }
        if headers.len() > 64 {
            return;
        }
    }

    if method == "GET" && path == "/health" {
        let backend = state.backend.lock().unwrap();
        write_json(&mut stream, "200 OK", &health_json(backend.as_ref()));
        return;
    }
    if !(method == "POST" && path == "/v1/chat") {
        write_json(&mut stream, "404 Not Found", &json!({"error": "not found"}));
        return;
    }
    if !is_authorized(find_header(&headers, "authorization"), &state.token) {
        write_json(&mut stream, "401 Unauthorized", &json!({"error": "invalid or missing bearer token"}));
        return;
    }
    if content_length > MAX_BODY_BYTES {
        write_json(&mut stream, "413 Payload Too Large", &json!({"error": "request body too large"}));
        return;
    }
    {
        let mut rate = state.rate.lock().unwrap();
        if !check_rate(&mut rate, Instant::now()) {
            write_json(&mut stream, "429 Too Many Requests", &json!({"error": "rate limit exceeded: 60 requests per minute"}));
            return;
        }
    }
    let mut body = vec![0u8; content_length];
    if reader.read_exact(&mut body).is_err() {
        write_json(&mut stream, "400 Bad Request", &json!({"error": "could not read body"}));
        return;
    }
    let Ok(v) = serde_json::from_slice::<Value>(&body) else {
        write_json(&mut stream, "400 Bad Request", &json!({"error": "invalid JSON"}));
        return;
    };
    let messages = match parse_messages(&v) {
        Ok(m) => m,
        Err(e) => {
            write_json(&mut stream, "400 Bad Request", &json!({"error": e}));
            return;
        }
    };
    let max_tokens = v.get("max_tokens").and_then(|x| x.as_u64()).unwrap_or(512).clamp(1, 4096) as usize;
    let temperature = v.get("temperature").and_then(|x| x.as_f64()).unwrap_or(0.6).clamp(0.0, 2.0) as f32;
    let stream_mode = v.get("stream").and_then(|x| x.as_bool()).unwrap_or(true);
    let req = GenerateRequest { messages, max_tokens, temperature };

    let mut backend = state.backend.lock().unwrap();
    if stream_mode {
        let head = "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-cache\r\nConnection: close\r\nX-Content-Type-Options: nosniff\r\n\r\n";
        if stream.write_all(head.as_bytes()).is_err() {
            return;
        }
        let disconnected = AtomicBool::new(false);
        let mut on_token = |tok: &str| {
            let payload = json!({"delta": tok});
            if write!(stream, "data: {payload}\n\n").is_err() || stream.flush().is_err() {
                disconnected.store(true, Ordering::SeqCst);
            }
        };
        let res = backend.generate(&req, &mut on_token, &|| disconnected.load(Ordering::SeqCst));
        match res {
            Ok(stats) => {
                let done = json!({"done": true, "chunks": stats.chunks, "latency_ms": stats.latency_ms, "backend": stats.backend, "model": stats.model});
                let _ = write!(stream, "data: {done}\n\ndata: [DONE]\n\n");
            }
            Err(e) => {
                let _ = write!(stream, "data: {}\n\ndata: [DONE]\n\n", json!({"error": e.to_string()}));
            }
        }
    } else {
        let mut text = String::new();
        match backend.generate(&req, &mut |t| text.push_str(t), &|| false) {
            Ok(stats) => write_json(&mut stream, "200 OK", &json!({"text": text, "chunks": stats.chunks, "latency_ms": stats.latency_ms, "backend": stats.backend, "model": stats.model})),
            Err(e) => write_json(&mut stream, "502 Bad Gateway", &json!({"error": e.to_string()})),
        }
    }
}

fn cmd_serve(args: &Args) {
    let token = match args.get("token").or_else(|| args.get("token-file").and_then(|p| std::fs::read_to_string(p).ok()).map(|s| Box::leak(s.trim().to_string().into_boxed_str()) as &str)) {
        Some(t) if t.len() >= 16 => t.to_string(),
        _ => {
            eprintln!("error: --token is required and must be at least 16 characters. Set VOK_ENGINE_TOKEN and pass --token.");
            std::process::exit(2);
        }
    };
    let port: u16 = args.get("port").and_then(|v| v.parse().ok()).unwrap_or(8787);
    let host = args.get_or("host", "127.0.0.1");
    let backend = make_backend(args);
    let backend_name = backend.info().name;
    let state = Arc::new(ServerState {
        token,
        backend: Mutex::new(backend),
        rate: Mutex::new(RateState { window_start: Instant::now(), count: 0 }),
    });
    let addr = format!("{host}:{port}");
    let listener = match TcpListener::bind(&addr) {
        Ok(l) => l,
        Err(e) => {
            eprintln!("error: cannot bind {addr}: {e}");
            std::process::exit(1);
        }
    };
    let requests = Arc::new(AtomicU32::new(0));
    println!("vokd listening on http://{addr} | backend: {backend_name} | auth: bearer token required | rate limit: {RATE_LIMIT_PER_MIN}/min");
    for conn in listener.incoming().flatten() {
        requests.fetch_add(1, Ordering::Relaxed);
        let state = Arc::clone(&state);
        std::thread::spawn(move || handle_conn(conn, state));
    }
}

fn main() {
    let args = parse_args();
    match args.cmd.as_str() {
        "info" => cmd_info(&args),
        "chat" => cmd_chat(&args),
        "bench" => cmd_bench(&args),
        "analyze" => cmd_analyze(&args),
        "agent" => cmd_agent(&args),
        "serve" => cmd_serve(&args),
        "help" | "--help" | "-h" => {
            println!("vokd {} — commands: info | chat | bench | analyze | agent | serve", env!("CARGO_PKG_VERSION"));
            println!("See docs/ENGINE.md for flags and llama.cpp setup.");
        }
        other => {
            eprintln!("unknown command: {other}");
            std::process::exit(2);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bearer_auth_is_checked() {
        assert!(is_authorized(Some("Bearer secret-token-123456"), "secret-token-123456"));
        assert!(!is_authorized(Some("Bearer wrong-token-1234567"), "secret-token-123456"));
        assert!(!is_authorized(Some("secret-token-123456"), "secret-token-123456"));
        assert!(!is_authorized(None, "secret-token-123456"));
        assert!(!is_authorized(Some("Bearer "), ""));
    }

    #[test]
    fn rate_limit_window() {
        let t0 = Instant::now();
        let mut rate = RateState { window_start: t0, count: 0 };
        for _ in 0..RATE_LIMIT_PER_MIN {
            assert!(check_rate(&mut rate, t0));
        }
        assert!(!check_rate(&mut rate, t0));
        assert!(check_rate(&mut rate, t0 + Duration::from_secs(61)));
    }

    #[test]
    fn message_parsing_validates() {
        let ok = parse_messages(&json!({"messages": [{"role": "user", "content": "hello"}]})).unwrap();
        assert_eq!(ok.len(), 1);
        assert!(parse_messages(&json!({"messages": []})).is_err());
        assert!(parse_messages(&json!({"messages": [{"role": "root", "content": "hi"}]})).is_err());
        assert!(parse_messages(&json!({"messages": [{"role": "user", "content": "x".repeat(vok_security::MAX_INPUT_BYTES + 1)}]})).is_err());
    }

    #[test]
    fn health_json_reports_backend() {
        let backend = OfflineBackend;
        let h = health_json(&backend);
        assert_eq!(h["status"], "ok");
        assert_eq!(h["backend"], "built-in");
        assert!(h["models"].as_array().unwrap().len() >= 3);
        let _ = VokError::Cancelled;
    }
}
