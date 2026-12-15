use wasm_bindgen::prelude::*;
use std::cell::RefCell;

const CORPUS: &[&str] = &[
    "VOK.AI is an independent AI workspace.\n",
    "A Rust engine can run in a browser.\n",
    "A native service streams open-weight models.\n",
    "Write a short note about a Rust engine in a browser.\n",
    "Memory keeps the context of a project.\n",
    "Code analysis finds functions, tests and risks.\n",
    "Research keeps the source, title and licence.\n",
    "Agents plan, run tools, check results and stop.\n",
    "Security checks input, secrets and permissions.\n",
    "Files are stored per user with row level security.\n",
    "The model is small and experimental.\n",
    "Measure memory before you claim a result.\n",
    "Show what the tool actually did.\n",
    "Rust is fast, safe and portable.\n",
    "The engine trains one step after each run.\n",
    "A conversation is saved on this device.\n",
    "Describe the bug, then write a test.\n",
    "Check the diff before you push a branch.\n",
    "Free services have real limits.\n",
    "Build, test, inspect and report.\n",
];

#[wasm_bindgen]
pub fn pretrain(steps: u32, lr: f32) -> f32 {
    let mut windows: Vec<(Vec<u32>, u32)> = Vec::new();
    for line in CORPUS {
        let toks = tk_encode(line);
        let ctx_len = 16usize.min(toks.len().saturating_sub(1));
        for i in ctx_len..toks.len() {
            windows.push((toks[i - ctx_len..i].to_vec(), toks[i]));
        }
    }
    if windows.is_empty() { return 0.0; }
    with_model(|m| {
        let mut loss = 0.0;
        for s in 0..steps {
            let start = (s as usize * 29) % windows.len();
            let mut batch: Vec<(Vec<u32>, u32)> = Vec::with_capacity(64);
            for k in 0..64 {
                batch.push(windows[(start + k) % windows.len()].clone());
            }
            loss = m.train_step(&batch, lr);
        }
        loss
    })
}

mod tokenizer;
mod model;
mod agent;

use model::Model;
use tokenizer::encode as tk_encode;

thread_local! {
    static MODEL: RefCell<Option<Model>> = RefCell::new(None);
    static MEMORY: RefCell<Vec<String>> = RefCell::new(Vec::new());
}

fn with_model<F, R>(f: F) -> R
where F: FnOnce(&mut Model) -> R {
    MODEL.with(|m| {
        let mut b = m.borrow_mut();
        if b.is_none() { *b = Some(Model::new(42)); }
        f(b.as_mut().unwrap())
    })
}

#[wasm_bindgen]
pub fn init(seed: u64) {
    MODEL.with(|m| { *m.borrow_mut() = Some(Model::new(seed)); });
}

#[wasm_bindgen]
pub fn generate(prompt: &str, max_tokens: usize, temperature: f32) -> String {
    with_model(|m| m.generate(prompt, max_tokens, temperature))
}

#[wasm_bindgen]
pub fn train(text: &str, lr: f32) -> f32 {
    // Build examples: sliding window of tokens, predict next
    let toks = tk_encode(text);
    if toks.len() < 3 { return 0.0; }
    let mut examples: Vec<(Vec<u32>, u32)> = Vec::new();
    let ctx_len = 16usize.min(toks.len().saturating_sub(1));
    for i in ctx_len..toks.len() {
        let ctx = toks[i.saturating_sub(ctx_len)..i].to_vec();
        let target = toks[i];
        examples.push((ctx, target));
        if examples.len() >= 64 { break; }
    }
    let loss = with_model(|m| m.train_step(&examples, lr));
    // store in memory
    MEMORY.with(|mem| {
        let mut v = mem.borrow_mut();
        v.push(text.chars().take(200).collect());
        if v.len() > 1000 { v.drain(0..500); }
    });
    loss
}

#[wasm_bindgen]
pub fn save_weights() -> Vec<u8> {
    with_model(|m| m.to_bytes())
}

#[wasm_bindgen]
pub fn load_weights(bytes: &[u8]) -> bool {
    if let Some(m) = Model::from_bytes(bytes) {
        MODEL.with(|mm| { *mm.borrow_mut() = Some(m); });
        true
    } else { false }
}

#[wasm_bindgen]
pub fn memory_size() -> usize {
    MEMORY.with(|m| m.borrow().len())
}

#[wasm_bindgen]
pub fn analyze_code(code: &str) -> String { agent::analyze_code(code) }

#[wasm_bindgen]
pub fn github_summary(text: &str) -> String { agent::github_summary(text) }

#[wasm_bindgen]
pub fn design_review(desc: &str) -> String { agent::design_review(desc) }

#[wasm_bindgen]
pub fn plan_task(specialist: &str, task: &str) -> String { agent::plan_task(specialist, task) }

#[wasm_bindgen]
pub fn model_info() -> String {
    with_model(|m| {
        let params = m.tok_emb.len() + m.pos_emb.len() + m.wout.len() + m.bout.len()
            + m.wq.iter().chain(m.wk.iter()).chain(m.wv.iter()).chain(m.wo.iter()).map(|v| v.len()).sum::<usize>()
            + m.w1.iter().chain(m.w2.iter()).map(|v| v.len()).sum::<usize>();
        format!(
            "{{\"params\":{params},\"d_model\":{},\"layers\":{},\"vocab\":{},\"max_seq\":{},\"runtime\":\"rust-wasm\"}}",
            model::D_MODEL, model::N_LAYERS, tokenizer::VOCAB, model::MAX_SEQ
        )
    })
}

#[wasm_bindgen]
pub fn ingest_github(text: &str) -> f32 { train(text, 0.001) }

#[wasm_bindgen]
pub fn ingest_google(text: &str) -> f32 { train(text, 0.001) }

#[wasm_bindgen]
pub fn version() -> String { "vok-ai 0.1.0".to_string() }
