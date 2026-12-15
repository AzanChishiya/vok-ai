use crate::tokenizer::{VOCAB, BOS as _};
use serde::{Deserialize, Serialize};

pub const D_MODEL: usize = 64;
pub const N_HEADS: usize = 4;
pub const HEAD_DIM: usize = D_MODEL / N_HEADS; // 16
pub const N_LAYERS: usize = 2;
pub const D_FF: usize = 256;
pub const MAX_SEQ: usize = 128;

#[derive(Clone, Serialize, Deserialize)]
pub struct Model {
    // token + pos embeddings
    pub tok_emb: Vec<f32>, // [VOCAB, D_MODEL]
    pub pos_emb: Vec<f32>, // [MAX_SEQ, D_MODEL]
    // layers
    pub wq: Vec<Vec<f32>>, // [N_LAYERS][D_MODEL*D_MODEL]
    pub wk: Vec<Vec<f32>>,
    pub wv: Vec<Vec<f32>>,
    pub wo: Vec<Vec<f32>>,
    pub w1: Vec<Vec<f32>>, // [N_LAYERS][D_MODEL*D_FF]
    pub w2: Vec<Vec<f32>>, // [N_LAYERS][D_FF*D_MODEL]
    pub ln1_g: Vec<Vec<f32>>, // [N_LAYERS][D_MODEL]
    pub ln1_b: Vec<Vec<f32>>,
    pub ln2_g: Vec<Vec<f32>>,
    pub ln2_b: Vec<Vec<f32>>,
    pub lnf_g: Vec<f32>,
    pub lnf_b: Vec<f32>,
    // output head (tied-ish, separate)
    pub wout: Vec<f32>, // [D_MODEL, VOCAB]
    pub bout: Vec<f32>, // [VOCAB]
}

impl Model {
    pub fn new(seed: u64) -> Self {
        let mut rng = SimpleRng::new(seed);
        let scale = 0.02f32;
        let mut m = Self {
            tok_emb: rand_vec(&mut rng, VOCAB * D_MODEL, scale),
            pos_emb: rand_vec(&mut rng, MAX_SEQ * D_MODEL, scale),
            wq: vec![rand_vec(&mut rng, D_MODEL * D_MODEL, scale); N_LAYERS],
            wk: vec![rand_vec(&mut rng, D_MODEL * D_MODEL, scale); N_LAYERS],
            wv: vec![rand_vec(&mut rng, D_MODEL * D_MODEL, scale); N_LAYERS],
            wo: vec![rand_vec(&mut rng, D_MODEL * D_MODEL, scale); N_LAYERS],
            w1: vec![rand_vec(&mut rng, D_MODEL * D_FF, scale); N_LAYERS],
            w2: vec![rand_vec(&mut rng, D_FF * D_MODEL, scale); N_LAYERS],
            ln1_g: vec![vec![1.0f32; D_MODEL]; N_LAYERS],
            ln1_b: vec![vec![0.0f32; D_MODEL]; N_LAYERS],
            ln2_g: vec![vec![1.0f32; D_MODEL]; N_LAYERS],
            ln2_b: vec![vec![0.0f32; D_MODEL]; N_LAYERS],
            lnf_g: vec![1.0f32; D_MODEL],
            lnf_b: vec![0.0f32; D_MODEL],
            wout: rand_vec(&mut rng, D_MODEL * VOCAB, scale),
            bout: vec![0.0f32; VOCAB],
        };
        m
    }

    // forward: returns hidden states per position [seq][D_MODEL] and logits [seq][VOCAB]
    pub fn forward(&self, tokens: &[u32]) -> (Vec<Vec<f32>>, Vec<Vec<f32>>) {
        let seq = tokens.len().min(MAX_SEQ);
        let toks = &tokens[..seq];
        // embeddings
        let mut h: Vec<Vec<f32>> = vec![vec![0.0; D_MODEL]; seq];
        for (i, &t) in toks.iter().enumerate() {
            let ti = (t as usize).min(VOCAB - 1);
            for d in 0..D_MODEL {
                h[i][d] = self.tok_emb[ti * D_MODEL + d] + self.pos_emb[i * D_MODEL + d];
            }
        }
        // layers
        for l in 0..N_LAYERS {
            // ln1
            let mut x = vec![vec![0.0f32; D_MODEL]; seq];
            for i in 0..seq {
                x[i] = layer_norm(&h[i], &self.ln1_g[l], &self.ln1_b[l]);
            }
            // attention
            let attn_out = self.attention(l, &x);
            for i in 0..seq {
                for d in 0..D_MODEL {
                    h[i][d] += attn_out[i][d];
                }
            }
            // ln2
            let mut x2 = vec![vec![0.0f32; D_MODEL]; seq];
            for i in 0..seq {
                x2[i] = layer_norm(&h[i], &self.ln2_g[l], &self.ln2_b[l]);
            }
            // ffn
            let ffn_out = self.ffn(l, &x2);
            for i in 0..seq {
                for d in 0..D_MODEL {
                    h[i][d] += ffn_out[i][d];
                }
            }
        }
        // final ln
        let mut hf = vec![vec![0.0f32; D_MODEL]; seq];
        for i in 0..seq {
            hf[i] = layer_norm(&h[i], &self.lnf_g, &self.lnf_b);
        }
        // logits
        let mut logits = vec![vec![0.0f32; VOCAB]; seq];
        for i in 0..seq {
            for v in 0..VOCAB {
                let mut s = self.bout[v];
                for d in 0..D_MODEL {
                    s += hf[i][d] * self.wout[d * VOCAB + v];
                }
                logits[i][v] = s;
            }
        }
        (hf, logits)
    }

    fn attention(&self, l: usize, x: &[Vec<f32>]) -> Vec<Vec<f32>> {
        let seq = x.len();
        // compute Q,K,V
        let mut q = vec![vec![0.0f32; D_MODEL]; seq];
        let mut k = vec![vec![0.0f32; D_MODEL]; seq];
        let mut v = vec![vec![0.0f32; D_MODEL]; seq];
        for i in 0..seq {
            for d in 0..D_MODEL {
                let mut sq = 0.0; let mut sk = 0.0; let mut sv = 0.0;
                for dd in 0..D_MODEL {
                    sq += x[i][dd] * self.wq[l][dd * D_MODEL + d];
                    sk += x[i][dd] * self.wk[l][dd * D_MODEL + d];
                    sv += x[i][dd] * self.wv[l][dd * D_MODEL + d];
                }
                q[i][d] = sq; k[i][d] = sk; v[i][d] = sv;
            }
        }
        // per head
        let mut out = vec![vec![0.0f32; D_MODEL]; seq];
        let scale = 1.0 / (HEAD_DIM as f32).sqrt();
        for hd in 0..N_HEADS {
            let off = hd * HEAD_DIM;
            // scores
            let mut scores = vec![vec![0.0f32; seq]; seq];
            for i in 0..seq {
                for j in 0..=i {
                    let mut s = 0.0;
                    for d in 0..HEAD_DIM {
                        s += q[i][off + d] * k[j][off + d];
                    }
                    scores[i][j] = s * scale;
                }
                // mask future
                for j in (i + 1)..seq {
                    scores[i][j] = f32::NEG_INFINITY;
                }
            }
            // softmax
            for i in 0..seq {
                let mut mx = f32::NEG_INFINITY;
                for j in 0..=i {
                    if scores[i][j] > mx { mx = scores[i][j]; }
                }
                let mut sum = 0.0;
                for j in 0..=i {
                    scores[i][j] = (scores[i][j] - mx).exp();
                    sum += scores[i][j];
                }
                for j in 0..=i {
                    scores[i][j] /= sum;
                }
            }
            // weighted sum of v
            for i in 0..seq {
                for d in 0..HEAD_DIM {
                    let mut s = 0.0;
                    for j in 0..=i {
                        s += scores[i][j] * v[j][off + d];
                    }
                    out[i][off + d] = s;
                }
            }
        }
        // output projection
        let mut result = vec![vec![0.0f32; D_MODEL]; seq];
        for i in 0..seq {
            for d in 0..D_MODEL {
                let mut s = 0.0;
                for dd in 0..D_MODEL {
                    s += out[i][dd] * self.wo[l][dd * D_MODEL + d];
                }
                result[i][d] = s;
            }
        }
        result
    }

    fn ffn(&self, l: usize, x: &[Vec<f32>]) -> Vec<Vec<f32>> {
        let seq = x.len();
        let mut out = vec![vec![0.0f32; D_MODEL]; seq];
        for i in 0..seq {
            // w1: [D_MODEL, D_FF]
            let mut hidden = vec![0.0f32; D_FF];
            for ff in 0..D_FF {
                let mut s = 0.0;
                for d in 0..D_MODEL {
                    s += x[i][d] * self.w1[l][d * D_FF + ff];
                }
                // gelu
                hidden[ff] = 0.5 * s * (1.0 + (0.79788456 * (s + 0.044715 * s * s * s)).tanh());
            }
            // w2: [D_FF, D_MODEL]
            for d in 0..D_MODEL {
                let mut s = 0.0;
                for ff in 0..D_FF {
                    s += hidden[ff] * self.w2[l][ff * D_MODEL + d];
                }
                out[i][d] = s;
            }
        }
        out
    }

    // Train output head on a batch of (context tokens -> target token). Returns avg loss.
    pub fn train_step(&mut self, examples: &[(Vec<u32>, u32)], lr: f32) -> f32 {
        if examples.is_empty() { return 0.0; }
        let mut total_loss = 0.0;
        let n = examples.len() as f32;
        // accumulate grads
        let mut gwout = vec![0.0f32; D_MODEL * VOCAB];
        let mut gbout = vec![0.0f32; VOCAB];
        for (ctx, target) in examples {
            let (_, logits) = self.forward(ctx);
            if logits.is_empty() { continue; }
            let last = logits.len() - 1;
            let lg = &logits[last];
            // softmax
            let mut mx = f32::NEG_INFINITY;
            for &x in lg { if x > mx { mx = x; } }
            let mut probs = vec![0.0f32; VOCAB];
            let mut sum = 0.0;
            for v in 0..VOCAB {
                probs[v] = (lg[v] - mx).exp();
                sum += probs[v];
            }
            for v in 0..VOCAB { probs[v] /= sum; }
            let t = (*target as usize).min(VOCAB - 1);
            let loss = -probs[t].max(1e-12).ln();
            total_loss += loss;
            // grad dlogit = probs - onehot
            // hidden state at last position (need hf). recompute hf
            let (hf, _) = self.forward(ctx);
            let h = &hf[last];
            for v in 0..VOCAB {
                let g = probs[v] - if v == t { 1.0 } else { 0.0 };
                gbout[v] += g;
                for d in 0..D_MODEL {
                    gwout[d * VOCAB + v] += h[d] * g;
                }
            }
        }
        // update
        for i in 0..gwout.len() {
            self.wout[i] -= lr * (gwout[i] / n);
        }
        for i in 0..gbout.len() {
            self.bout[i] -= lr * (gbout[i] / n);
        }
        total_loss / n
    }

    pub fn generate(&self, prompt: &str, max_tokens: usize, temperature: f32) -> String {
        let mut tokens: Vec<u32> = crate::tokenizer::encode(prompt);
        if tokens.last() == Some(&crate::tokenizer::EOS) { tokens.pop(); }
        let start = tokens.len();
        let mut rng = SimpleRng::new(12345);
        for _ in 0..max_tokens {
            let ctx: Vec<u32> = if tokens.len() > MAX_SEQ { tokens[tokens.len()-MAX_SEQ..].to_vec() } else { tokens.clone() };
            let (_, logits) = self.forward(&ctx);
            if logits.is_empty() { break; }
            let last = logits.len() - 1;
            let lg = &logits[last];
            let t = temperature.max(0.01);
            let mut scaled = vec![0.0f32; VOCAB];
            for v in 0..VOCAB { scaled[v] = lg[v] / t; }
            let mut mx = f32::NEG_INFINITY;
            for &x in &scaled { if x > mx { mx = x; } }
            let mut probs = vec![0.0f32; VOCAB];
            let mut sum = 0.0;
            for v in 0..VOCAB { probs[v] = (scaled[v]-mx).exp(); sum += probs[v]; }
            for v in 0..VOCAB { probs[v] /= sum; }
            let mut order: Vec<usize> = (0..VOCAB).collect();
            order.sort_by(|&a, &b| probs[b].partial_cmp(&probs[a]).unwrap());
            let k = 40.min(VOCAB);
            let mut cum = 0.0;
            let mut chosen = order[0];
            let r: f32 = rng.next_f32();
            for &idx in order.iter().take(k) {
                cum += probs[idx];
                if r <= cum { chosen = idx; break; }
            }
            if chosen == crate::tokenizer::EOS as usize { break; }
            if chosen >= 256 { continue; }
            tokens.push(chosen as u32);
        }
        crate::tokenizer::decode(&tokens[start..])
    }

    pub fn to_bytes(&self) -> Vec<u8> {
        serde_json::to_vec(self).unwrap_or_default()
    }
    pub fn from_bytes(b: &[u8]) -> Option<Self> {
        serde_json::from_slice(b).ok()
    }
}

fn layer_norm(x: &[f32], g: &[f32], b: &[f32]) -> Vec<f32> {
    let n = x.len() as f32;
    let mean: f32 = x.iter().sum::<f32>() / n;
    let var: f32 = x.iter().map(|&v| (v-mean)*(v-mean)).sum::<f32>() / n;
    let std = (var + 1e-5).sqrt();
    (0..x.len()).map(|i| (x[i]-mean)/std * g[i] + b[i]).collect()
}

fn rand_vec(rng: &mut SimpleRng, n: usize, scale: f32) -> Vec<f32> {
    (0..n).map(|_| (rng.next_f32() * 2.0 - 1.0) * scale).collect()
}

pub struct SimpleRng { state: u64 }
impl SimpleRng {
    pub fn new(seed: u64) -> Self { Self { state: seed.max(1) } }
    pub fn next_u64(&mut self) -> u64 {
        self.state ^= self.state << 13;
        self.state ^= self.state >> 7;
        self.state ^= self.state << 17;
        self.state
    }
    pub fn next_f32(&mut self) -> f32 {
        (self.next_u64() as f32) / (u64::MAX as f32)
    }
}
