// Byte-level tokenizer. Each byte is a token; special tokens at end.
pub const VOCAB: usize = 259;
pub const BOS: u32 = 256;
pub const EOS: u32 = 257;
pub const PAD: u32 = 258;

pub fn encode(s: &str) -> Vec<u32> {
    let mut out = Vec::with_capacity(s.len() + 2);
    out.push(BOS);
    for b in s.bytes() {
        out.push(b as u32);
    }
    out.push(EOS);
    out
}

pub fn decode(tokens: &[u32]) -> String {
    let mut bytes = Vec::new();
    for &t in tokens {
        if t < 256 {
            bytes.push(t as u8);
        }
        // skip specials
    }
    String::from_utf8_lossy(&bytes).to_string()
}
