//! Memory store with deterministic hashed-embedding retrieval.
//! Embeddings are a dependency-free feature hashing of tokens and character trigrams.
//! They are good for deduplication and keyword-ish semantic search; they are not a neural embedding model.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use vok_core::{content_hash, Result, VokError};

pub const EMBED_DIM: usize = 256;
pub const MAX_MEMORY_ITEMS: usize = 2000;
pub const DEDUP_THRESHOLD: f32 = 0.94;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, PartialOrd, Ord)]
#[serde(rename_all = "lowercase")]
pub enum MemoryKind {
    Preference,
    Project,
    Fact,
    Task,
    Document,
    Conversation,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct MemoryItem {
    pub id: String,
    pub kind: MemoryKind,
    pub text: String,
    pub tags: Vec<String>,
    /// 1..=5. Higher importance survives pruning longer.
    pub importance: u8,
    pub source: Option<String>,
    pub created_at: u64,
    pub updated_at: u64,
    pub pinned: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct MemoryStore {
    pub items: Vec<MemoryItem>,
    pub max_items: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchHit {
    pub item: MemoryItem,
    pub score: f32,
}

/// Tokens: lowercase alphanumeric words plus character trigrams for fuzzy matching.
fn tokenize(text: &str) -> Vec<String> {
    let lower = text.to_ascii_lowercase();
    let mut out = Vec::new();
    for word in lower.split(|c: char| !c.is_alphanumeric()) {
        if word.is_empty() {
            continue;
        }
        out.push(word.to_string());
        if word.len() >= 4 && word.is_ascii() {
            for w in word.as_bytes().windows(3) {
                out.push(format!("~{}", String::from_utf8_lossy(w)));
            }
        }
    }
    out
}

fn hash_bucket(token: &str) -> (usize, f32) {
    let h = content_hash(token);
    let n = u64::from_str_radix(&h[8..], 16).unwrap_or(0);
    let bucket = (n as usize) % EMBED_DIM;
    let sign = if (n >> 63) & 1 == 0 { 1.0 } else { -1.0 };
    (bucket, sign)
}

/// L2-normalized hashed embedding. Pure function, so it can be recomputed on demand.
pub fn embed(text: &str) -> Vec<f32> {
    let mut v = vec![0.0f32; EMBED_DIM];
    for tok in tokenize(text) {
        let (b, sign) = hash_bucket(&tok);
        v[b] += sign;
    }
    let norm = v.iter().map(|x| x * x).sum::<f32>().sqrt();
    if norm > 0.0 {
        for x in &mut v {
            *x /= norm;
        }
    }
    v
}

fn words(text: &str) -> Vec<String> {
    text.to_ascii_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| w.len() >= 3)
        .map(|w| {
            let w = w.to_string();
            if w.len() > 3 && w.ends_with('s') { w[..w.len() - 1].to_string() } else { w }
        })
        .collect()
}

pub fn cosine(a: &[f32], b: &[f32]) -> f32 {
    a.iter().zip(b).map(|(x, y)| x * y).sum()
}

pub fn similarity(a: &str, b: &str) -> f32 {
    cosine(&embed(a), &embed(b))
}

impl MemoryStore {
    pub fn new() -> Self {
        Self { items: Vec::new(), max_items: MAX_MEMORY_ITEMS }
    }

    pub fn len(&self) -> usize {
        self.items.len()
    }

    pub fn is_empty(&self) -> bool {
        self.items.is_empty()
    }

    /// Add a memory. Near-duplicates (same content or cosine > threshold) are merged, not duplicated.
    pub fn add(
        &mut self,
        kind: MemoryKind,
        text: &str,
        tags: Vec<String>,
        importance: u8,
        source: Option<String>,
        now: u64,
    ) -> Result<String> {
        let text = text.trim();
        if text.is_empty() {
            return Err(VokError::InvalidInput("memory text is empty".into()));
        }
        if text.len() > 16 * 1024 {
            return Err(VokError::Limit("memory text exceeds 16 KB".into()));
        }
        let importance = importance.clamp(1, 5);
        let emb = embed(text);
        if let Some(existing) = self.items.iter_mut().find(|it| cosine(&emb, &embed(&it.text)) >= DEDUP_THRESHOLD) {
            if text.len() > existing.text.len() {
                existing.text = text.to_string();
            }
            for t in tags {
                if !existing.tags.contains(&t) {
                    existing.tags.push(t);
                }
            }
            existing.importance = existing.importance.max(importance);
            existing.updated_at = now;
            return Ok(existing.id.clone());
        }
        let limit = if self.max_items == 0 { MAX_MEMORY_ITEMS } else { self.max_items };
        if self.items.len() >= limit {
            self.prune_one();
        }
        let id = format!("mem_{}", content_hash(&format!("{text}:{now}:{}", self.items.len())));
        self.items.push(MemoryItem {
            id: id.clone(),
            kind,
            text: text.to_string(),
            tags,
            importance,
            source,
            created_at: now,
            updated_at: now,
            pinned: false,
        });
        Ok(id)
    }

    fn prune_one(&mut self) {
        if let Some(idx) = self
            .items
            .iter()
            .enumerate()
            .filter(|(_, it)| !it.pinned)
            .min_by_key(|(_, it)| (it.importance, it.updated_at))
            .map(|(i, _)| i)
        {
            self.items.remove(idx);
        }
    }

    pub fn search(&self, query: &str, k: usize) -> Vec<SearchHit> {
        self.search_scored(query, k).into_iter().map(|(item, score)| SearchHit { item, score }).collect()
    }

    pub fn search_scored(&self, query: &str, k: usize) -> Vec<(MemoryItem, f32)> {
        let q = embed(query);
        let q_words = words(query);
        let mut scored: Vec<(MemoryItem, f32)> = self
            .items
            .iter()
            .map(|it| {
                let mut score = cosine(&q, &embed(&it.text));
                let item_words = words(&it.text);
                let shared = q_words
                    .iter()
                    .filter(|w| item_words.iter().any(|iw| iw == *w || (w.len() >= 5 && iw.len() >= 5 && (iw.starts_with(w.as_str()) || w.starts_with(iw.as_str())))))
                    .count();
                let lexical = shared as f32 / q_words.len().max(1) as f32;
                score += 0.2 * lexical;
                if it.text.to_ascii_lowercase().contains(&query.trim().to_ascii_lowercase()) && !query.trim().is_empty() {
                    score += 0.25;
                }
                score += 0.01 * it.importance as f32;
                (it.clone(), score, shared)
            })
            .filter(|(_, s, shared)| *shared > 0 || *s > 0.45)
            .map(|(it, s, _)| (it, s))
            .filter(|(_, s)| *s > 0.08)
            .collect();
        scored.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
        // Drop weak hashing collisions relative to the best hit.
        if let Some(top) = scored.first().map(|(_, s)| *s) {
            let cutoff = top * 0.45;
            scored.retain(|(_, s)| *s >= cutoff);
        }
        scored.truncate(k);
        scored
    }

    pub fn get(&self, id: &str) -> Option<&MemoryItem> {
        self.items.iter().find(|it| it.id == id)
    }

    pub fn update_text(&mut self, id: &str, text: &str, now: u64) -> Result<()> {
        let text = text.trim();
        if text.is_empty() {
            return Err(VokError::InvalidInput("memory text is empty".into()));
        }
        let item = self.items.iter_mut().find(|it| it.id == id).ok_or_else(|| VokError::NotFound(id.into()))?;
        item.text = text.to_string();
        item.updated_at = now;
        Ok(())
    }

    pub fn set_pinned(&mut self, id: &str, pinned: bool) -> Result<()> {
        let item = self.items.iter_mut().find(|it| it.id == id).ok_or_else(|| VokError::NotFound(id.into()))?;
        item.pinned = pinned;
        Ok(())
    }

    pub fn remove(&mut self, id: &str) -> bool {
        let before = self.items.len();
        self.items.retain(|it| it.id != id);
        self.items.len() != before
    }

    pub fn by_kind(&self) -> BTreeMap<String, usize> {
        let mut map = BTreeMap::new();
        for it in &self.items {
            let key = format!("{:?}", it.kind).to_ascii_lowercase();
            *map.entry(key).or_insert(0) += 1;
        }
        map
    }

    pub fn clear(&mut self) {
        self.items.clear();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn add_search_and_scores() {
        let mut s = MemoryStore::new();
        s.add(MemoryKind::Project, "VOK.AI uses Rust and Next.js with Supabase auth", vec!["stack".into()], 4, None, 1).unwrap();
        s.add(MemoryKind::Preference, "User prefers light interface with serif headings", vec![], 3, None, 2).unwrap();
        let hits = s.search("which database does vok use for auth", 3);
        assert_eq!(hits.len(), 1);
        assert!(hits[0].item.text.contains("Supabase"));
        assert!(hits[0].score > 0.1);
    }

    #[test]
    fn deduplicates_near_identical_memory() {
        let mut s = MemoryStore::new();
        let a = s.add(MemoryKind::Fact, "The project uses Postgres 15 for storage", vec![], 3, None, 1).unwrap();
        let b = s.add(MemoryKind::Fact, "The project uses Postgres 15 for storage.", vec!["db".into()], 5, None, 2).unwrap();
        assert_eq!(a, b);
        assert_eq!(s.len(), 1);
        assert_eq!(s.get(&a).unwrap().importance, 5);
    }

    #[test]
    fn edit_pin_delete() {
        let mut s = MemoryStore::new();
        let id = s.add(MemoryKind::Fact, "old text", vec![], 2, None, 1).unwrap();
        s.update_text(&id, "new text", 2).unwrap();
        assert_eq!(s.get(&id).unwrap().text, "new text");
        s.set_pinned(&id, true).unwrap();
        assert!(s.get(&id).unwrap().pinned);
        assert!(s.remove(&id));
        assert!(s.is_empty());
    }

    #[test]
    fn rejects_empty_and_prunes_unpinned() {
        let mut s = MemoryStore { items: vec![], max_items: 2 };
        assert!(s.add(MemoryKind::Fact, "   ", vec![], 1, None, 1).is_err());
        let a = s.add(MemoryKind::Fact, "alpha memory one", vec![], 1, None, 1).unwrap();
        s.set_pinned(&a, true).unwrap();
        s.add(MemoryKind::Fact, "beta memory two", vec![], 2, None, 2).unwrap();
        s.add(MemoryKind::Fact, "gamma memory three", vec![], 3, None, 3).unwrap();
        assert_eq!(s.len(), 2);
        assert!(s.get(&a).is_some(), "pinned item must survive pruning");
    }

    #[test]
    fn embedding_is_normalized() {
        let v = embed("hello world");
        let n: f32 = v.iter().map(|x| x * x).sum::<f32>().sqrt();
        assert!((n - 1.0).abs() < 1e-4);
        assert!(similarity("rust inference engine", "rust engine for inference") > similarity("rust inference engine", "banana smoothie"));
    }
}
