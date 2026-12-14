use wasm_bindgen::prelude::*;
use std::cell::RefCell;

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
    MEMORY.with(|mem| {
        let mut v = mem.borrow_mut();
        v.push(text.chars().take(200).collect());
        if v.len() > 1000 { v.drain(0..500); }
    });
    loss
}

#[wasm_bindgen]
pub fn save_weights() -> Vec<u8> { with_model(|m| m.to_bytes()) }

#[wasm_bindgen]
pub fn load_weights(bytes: &[u8]) -> bool {
    if let Some(m) = Model::from_bytes(bytes) {
        MODEL.with(|mm| { *mm.borrow_mut() = Some(m); });
        true
    } else { false }
}

#[wasm_bindgen]
pub fn memory_size() -> usize { MEMORY.with(|m| m.borrow().len()) }

#[wasm_bindgen]
pub fn analyze_code(code: &str) -> String { agent::analyze_code(code) }

#[wasm_bindgen]
pub fn github_summary(text: &str) -> String { agent::github_summary(text) }

#[wasm_bindgen]
pub fn design_review(desc: &str) -> String { agent::design_review(desc) }

#[wasm_bindgen]
pub fn ingest_github(text: &str) -> f32 { train(text, 0.001) }

#[wasm_bindgen]
pub fn ingest_google(text: &str) -> f32 { train(text, 0.001) }

#[wasm_bindgen]
pub fn version() -> String { "vok-ai 0.1.0".to_string() }