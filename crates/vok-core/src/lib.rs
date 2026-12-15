//! Shared types for all VOK.AI crates.

use serde::{Deserialize, Serialize};
use std::fmt;
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum VokError {
    InvalidInput(String),
    NotFound(String),
    PermissionDenied(String),
    Limit(String),
    Backend(String),
    Cancelled,
    Timeout,
}

impl fmt::Display for VokError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            VokError::InvalidInput(m) => write!(f, "invalid input: {m}"),
            VokError::NotFound(m) => write!(f, "not found: {m}"),
            VokError::PermissionDenied(m) => write!(f, "permission denied: {m}"),
            VokError::Limit(m) => write!(f, "limit reached: {m}"),
            VokError::Backend(m) => write!(f, "backend error: {m}"),
            VokError::Cancelled => write!(f, "cancelled"),
            VokError::Timeout => write!(f, "timed out"),
        }
    }
}

impl std::error::Error for VokError {}

pub type Result<T> = std::result::Result<T, VokError>;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Role {
    System,
    User,
    Assistant,
    Tool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Message {
    pub role: Role,
    pub content: String,
}

impl Message {
    pub fn new(role: Role, content: impl Into<String>) -> Self {
        Self { role, content: content.into() }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ToolSpec {
    pub name: String,
    pub description: String,
    pub parameters: serde_json::Value,
    pub requires_approval: bool,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum TaskStatus {
    Pending,
    Running,
    AwaitingApproval,
    Done,
    Failed,
    Cancelled,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Severity {
    Low,
    Medium,
    High,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Finding {
    pub rule: String,
    pub severity: Severity,
    pub message: String,
    pub location: Option<String>,
}

impl Finding {
    pub fn new(rule: &str, severity: Severity, message: impl Into<String>, location: Option<String>) -> Self {
        Self { rule: rule.into(), severity, message: message.into(), location }
    }
}

/// Executes a named tool with JSON arguments. Implementations decide permissions and sandboxing.
pub trait ToolExecutor {
    fn execute(&self, name: &str, args: &serde_json::Value) -> Result<String>;
}

pub fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

/// Truncate to at most `max_chars` characters without splitting UTF-8.
pub fn truncate_chars(s: &str, max_chars: usize) -> String {
    if s.chars().count() <= max_chars {
        return s.to_string();
    }
    let mut out: String = s.chars().take(max_chars).collect();
    out.push('…');
    out
}

pub fn validate_username(u: &str) -> Result<String> {
    let u = u.trim().to_ascii_lowercase();
    let ok = (3..=24).contains(&u.len())
        && u.chars().next().map(|c| c.is_ascii_alphabetic()).unwrap_or(false)
        && u.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_');
    if ok { Ok(u) } else { Err(VokError::InvalidInput("username must be 3-24 chars: start with a letter, then letters, digits or underscore".into())) }
}

pub fn validate_password_strength(p: &str) -> Result<()> {
    if p.len() < 8 {
        return Err(VokError::InvalidInput("password must be at least 8 characters".into()));
    }
    if p.len() > 200 {
        return Err(VokError::InvalidInput("password is too long".into()));
    }
    Ok(())
}

/// Stable FNV-1a hash used for deduplication keys (not for security).
pub fn content_hash(s: &str) -> String {
    let mut h: u64 = 0xcbf29ce484222325;
    for b in s.as_bytes() {
        h ^= *b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    format!("{h:016x}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn username_rules() {
        assert_eq!(validate_username(" Azan_1 ").unwrap(), "azan_1");
        assert!(validate_username("1abc").is_err());
        assert!(validate_username("ab").is_err());
        assert!(validate_username("bad name").is_err());
    }

    #[test]
    fn password_rules() {
        assert!(validate_password_strength("longenough").is_ok());
        assert!(validate_password_strength("short").is_err());
    }

    #[test]
    fn hash_is_stable() {
        assert_eq!(content_hash("hello"), content_hash("hello"));
        assert_ne!(content_hash("hello"), content_hash("world"));
    }

    #[test]
    fn truncation_keeps_utf8() {
        let s = truncate_chars("héllo wörld", 5);
        assert!(s.starts_with("héllo"));
    }
}
