//! Benchmark harness. Results are only meaningful for the backend that actually ran.
//! The suite is deliberately small and deterministic; it is a sanity gate, not a leaderboard.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::time::Instant;
use vok_core::{Message, Role};
use vok_inference::{GenerateRequest, ModelBackend};
use vok_learn::{IngestInput, LearnStore};
use vok_memory::{MemoryKind, MemoryStore};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, PartialOrd, Ord)]
#[serde(rename_all = "snake_case")]
pub enum Category {
    Code,
    Reasoning,
    Math,
    Instruction,
    Research,
    Tool,
    Memory,
}

#[derive(Debug, Clone, Copy)]
pub enum Check {
    ContainsAny(&'static [&'static str]),
    AllAndNone { all: &'static [&'static str], none: &'static [&'static str] },
    RustSum,
    OneWordLowercase(&'static str),
}

impl Check {
    pub fn run(&self, out: &str) -> bool {
        let lower = out.to_ascii_lowercase();
        match self {
            Check::ContainsAny(needles) => needles.iter().any(|n| lower.contains(&n.to_ascii_lowercase())),
            Check::AllAndNone { all, none } => {
                all.iter().all(|n| lower.contains(&n.to_ascii_lowercase()))
                    && !none.iter().any(|n| lower.contains(&n.to_ascii_lowercase()))
            }
            Check::RustSum => out.contains("fn sum") && out.contains("i32") && (out.contains(".iter()") || out.contains("for ")),
            Check::OneWordLowercase(word) => out.trim().to_ascii_lowercase().contains(word) && out.trim().split_whitespace().count() <= 4,
        }
    }
}

pub struct BenchCase {
    pub id: &'static str,
    pub category: Category,
    pub prompt: &'static str,
    pub check: Check,
}

/// Built-in micro-suite. Pass rates measure this suite only, not general intelligence.
pub fn suite() -> Vec<BenchCase> {
    vec![
        BenchCase { id: "code_rust_sum", category: Category::Code, prompt: "Write a Rust function `fn sum(xs: &[i32]) -> i32` that returns the sum of a slice. Reply with only the code.", check: Check::RustSum },
        BenchCase { id: "reason_bat_ball", category: Category::Reasoning, prompt: "A bat and a ball cost 1.10 in total. The bat costs 1.00 more than the ball. How much does the ball cost? Give the number in cents.", check: Check::AllAndNone { all: &["5 cents"], none: &["10 cents"] } },
        BenchCase { id: "math_arithmetic", category: Category::Math, prompt: "Compute 17 * 23 + 9. Reply with only the number.", check: Check::ContainsAny(&["400"]) },
        BenchCase { id: "instruction_lowercase", category: Category::Instruction, prompt: "Reply with exactly one word in lowercase: the opposite of hot.", check: Check::OneWordLowercase("cold") },
        BenchCase { id: "research_citation", category: Category::Research, prompt: "Summarize the key point of: 'Rust compiles to WebAssembly for browser code.' (source: https://example.com/rust). Cite the source URL.", check: Check::ContainsAny(&["https://example.com/rust"]) },
        BenchCase { id: "tool_json", category: Category::Tool, prompt: "Return a JSON object with keys tool and args for a calc call that computes 2+2. Reply with JSON only.", check: Check::AllAndNone { all: &["\"tool\"", "\"args\""], none: &[] } },
    ]
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CaseResult {
    pub id: String,
    pub category: Category,
    pub passed: bool,
    pub latency_ms: u64,
    pub output: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EvalReport {
    pub backend: String,
    pub model: String,
    pub cases: Vec<CaseResult>,
    pub pass_rate: BTreeMap<String, f32>,
    pub overall: f32,
    pub total_latency_ms: u64,
}

pub fn run_backend(backend: &mut dyn ModelBackend, cases: &[BenchCase]) -> EvalReport {
    let info = backend.info();
    let mut results = Vec::new();
    let start = Instant::now();
    for c in cases {
        let req = GenerateRequest { messages: vec![Message::new(Role::User, c.prompt)], max_tokens: 220, temperature: 0.0 };
        let t0 = Instant::now();
        match backend.generate(&req, &mut |_| {}, &|| false) {
            Ok(stats) => {
                // A reply that just repeats the prompt is not an answer (guards against echo fallbacks).
                let echo = stats.text.to_ascii_lowercase().contains(&c.prompt.trim().to_ascii_lowercase());
                let passed = !echo && c.check.run(&stats.text);
                results.push(CaseResult { id: c.id.into(), category: c.category, passed, latency_ms: stats.latency_ms, output: stats.text });
            }
            Err(e) => results.push(CaseResult { id: c.id.into(), category: c.category, passed: false, latency_ms: t0.elapsed().as_millis() as u64, output: format!("error: {e}") }),
        }
    }
    let mut buckets: BTreeMap<Category, (usize, usize)> = BTreeMap::new();
    for r in &results {
        let e = buckets.entry(r.category).or_insert((0, 0));
        e.0 += 1;
        if r.passed {
            e.1 += 1;
        }
    }
    let pass_rate = buckets.iter().map(|(k, (n, p))| (format!("{k:?}").to_ascii_lowercase(), *p as f32 / *n as f32)).collect();
    let passed = results.iter().filter(|r| r.passed).count();
    EvalReport {
        backend: info.runtime.clone(),
        model: info.name.clone(),
        overall: passed as f32 / results.len().max(1) as f32,
        cases: results,
        pass_rate,
        total_latency_ms: start.elapsed().as_millis() as u64,
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MemoryBench {
    pub memory_cases: usize,
    pub hit_at_1: f32,
    pub hit_at_3: f32,
    pub knowledge_cases: usize,
    pub knowledge_hit_at_1: f32,
    pub dedup_removed: usize,
    pub pub_latency_ms: u64,
}

/// Deterministic retrieval benchmark. This measures the memory and knowledge components, not the LLM.
pub fn memory_bench() -> MemoryBench {
    let start = Instant::now();
    let mut store = MemoryStore::new();
    let facts: [(&str, MemoryKind, &str); 8] = [
        ("The project uses Supabase Postgres for auth and conversations.", MemoryKind::Project, "database auth"),
        ("The user prefers a light interface with serif display headings.", MemoryKind::Preference, "design preference"),
        ("The inference service listens on port 8787 behind a bearer token.", MemoryKind::Fact, "inference port"),
        ("VOK.AI stores large files in Cloudflare R2, not in Postgres.", MemoryKind::Fact, "storage r2"),
        ("The agent must ask approval before git push or deploy.", MemoryKind::Fact, "approval deploy"),
        ("Keyboard shortcuts use Ctrl+K for the command palette.", MemoryKind::Preference, "shortcut"),
        ("Qwen3.5-4B is the default model for the 5 GB memory budget.", MemoryKind::Fact, "model memory"),
        ("The benchmark suite has one code, one reasoning and one math case.", MemoryKind::Fact, "benchmark"),
    ];
    for (i, (text, kind, tag)) in facts.iter().enumerate() {
        let _ = store.add(*kind, text, vec![tag.to_string()], 3, None, i as u64 + 1);
    }
    // Near-duplicate should be merged, not added.
    let before = store.len();
    let _ = store.add(MemoryKind::Fact, "The project uses Supabase Postgres for auth and conversations.", vec![], 3, None, 99);
    let dedup_removed = (before + 1).saturating_sub(store.len());

    let queries: [(&str, &str); 8] = [
        ("which database is used for auth", "Supabase Postgres"),
        ("what design style does the user want", "serif"),
        ("what port does inference use", "8787"),
        ("where are large files stored", "R2"),
        ("when is approval needed", "approval"),
        ("what is the keyboard shortcut", "Ctrl+K"),
        ("which model fits the memory budget", "Qwen3.5-4B"),
        ("how many benchmark cases", "benchmark"),
    ];
    let (mut h1, mut h3) = (0usize, 0usize);
    for (q, expect) in queries {
        let hits = store.search(q, 3);
        if hits.first().map(|h| h.item.text.contains(expect)).unwrap_or(false) {
            h1 += 1;
        }
        if hits.iter().any(|h| h.item.text.contains(expect)) {
            h3 += 1;
        }
    }

    let mut kb = LearnStore::new();
    let docs: [(&str, &str, &str, &str); 6] = [
        ("https://example.com/postgres-rls", "Postgres RLS", "Row level security restricts each row to its owner using policies in PostgreSQL.", "MIT"),
        ("https://example.com/supabase-auth", "Supabase Auth", "Supabase Auth provides email and password sign in and issues sessions for clients.", "MIT"),
        ("https://example.com/r2", "Cloudflare R2", "R2 is object storage with signed URLs and free egress for uploaded files.", "Apache-2.0"),
        ("https://example.com/workers", "Cloudflare Workers", "Workers run small request handlers at the edge with 10 ms CPU on the free plan.", "MIT"),
        ("https://example.com/queues", "Cloudflare Queues", "Queues deliver asynchronous jobs with retries and dead letter handling.", "MIT"),
        ("https://example.com/wasm", "WebAssembly", "WebAssembly runs compiled Rust code in the browser sandbox.", "MIT"),
    ];
    for (url, title, content, lic) in docs {
        let _ = kb.ingest(IngestInput { url: url.into(), title: title.into(), content: content.into(), license_declared: Some(lic.into()), now: 1, collection: Some("bench".into()) });
    }
    let kq: [(&str, &str); 6] = [
        ("row level policies postgres", "postgres-rls"),
        ("email password sessions supabase", "supabase-auth"),
        ("object storage uploaded files", "r2"),
        ("edge request handlers cpu", "workers"),
        ("async jobs retries dead letter", "queues"),
        ("browser sandbox compiled rust", "wasm"),
    ];
    let mut kh1 = 0usize;
    for (q, expect) in kq {
        if kb.search(q, 1).first().map(|(d, _)| d.url.contains(expect)).unwrap_or(false) {
            kh1 += 1;
        }
    }
    MemoryBench {
        memory_cases: queries.len(),
        hit_at_1: h1 as f32 / queries.len() as f32,
        hit_at_3: h3 as f32 / queries.len() as f32,
        knowledge_cases: kq.len(),
        knowledge_hit_at_1: kh1 as f32 / kq.len() as f32,
        dedup_removed,
        pub_latency_ms: start.elapsed().as_millis() as u64,
    }
}

pub fn report_to_markdown(r: &EvalReport) -> String {
    let mut out = format!("# Benchmark: {} ({})\n\nOverall pass rate on the micro-suite: {:.0}% ({} cases, {} ms total).\n\n", r.model, r.backend, r.overall * 100.0, r.cases.len(), r.total_latency_ms);
    out.push_str("| Case | Category | Pass | Latency ms |\n|---|---|---|---|\n");
    for c in &r.cases {
        out.push_str(&format!("| {} | {:?} | {} | {} |\n", c.id, c.category, if c.passed { "yes" } else { "no" }, c.latency_ms));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use vok_inference::OfflineBackend;

    #[test]
    fn offline_backend_scores_low_and_is_reported_honestly() {
        let mut b = OfflineBackend;
        let report = run_backend(&mut b, &suite());
        assert_eq!(report.cases.len(), 6);
        assert_eq!(report.overall, 0.0, "offline helper must not pass benchmarks by echoing");
        assert!(report_to_markdown(&report).contains("Overall pass rate"));
    }

    #[test]
    fn memory_benchmark_measures_retrieval() {
        let b = memory_bench();
        assert_eq!(b.memory_cases, 8);
        assert_eq!(b.knowledge_cases, 6);
        assert!(b.hit_at_1 >= 0.75, "hit@1 was {}", b.hit_at_1);
        assert!(b.knowledge_hit_at_1 >= 0.66, "knowledge hit@1 was {}", b.knowledge_hit_at_1);
        assert!(b.dedup_removed <= 1);
    }
}
