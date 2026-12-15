//! Tool implementations for the agent. File tools are confined to a sandbox root.

use serde_json::{json, Value};
use std::path::PathBuf;
use vok_code::{analyze_repo, RepoFile};
use vok_core::{Result, ToolExecutor, ToolSpec, VokError};
use vok_security::safe_join;

pub const MAX_READ_BYTES: usize = 64 * 1024;
pub const MAX_LIST_FILES: usize = 200;
pub const MAX_EXPR_LEN: usize = 256;

pub struct Toolbox {
    pub root: PathBuf,
    pub allow_shell: bool,
}

impl Toolbox {
    pub fn new(root: impl Into<PathBuf>) -> Self {
        Self { root: root.into(), allow_shell: false }
    }

    pub fn specs(&self) -> Vec<ToolSpec> {
        vec![
            ToolSpec { name: "calc".into(), description: "Evaluate an arithmetic expression (+ - * / % parentheses).".into(), parameters: json!({"expression": "string"}), requires_approval: false },
            ToolSpec { name: "list_files".into(), description: "List files in the sandbox (relative paths, bounded).".into(), parameters: json!({"path": "string, optional"}), requires_approval: false },
            ToolSpec { name: "read_file".into(), description: "Read a UTF-8 text file from the sandbox (max 64 KB).".into(), parameters: json!({"path": "string"}), requires_approval: false },
            ToolSpec { name: "analyze_code".into(), description: "Static analysis of code text: lines, functions, issues.".into(), parameters: json!({"code": "string"}), requires_approval: false },
            ToolSpec { name: "repo_report".into(), description: "Walk the sandbox root and summarize layout, languages, symbols and risks.".into(), parameters: json!({}), requires_approval: false },
            ToolSpec { name: "design_critique".into(), description: "Check a design brief for missing accessibility, responsiveness, hierarchy.".into(), parameters: json!({"brief": "string"}), requires_approval: false },
        ]
    }

    fn list_files(&self, rel: &str) -> Result<String> {
        let base = if rel.trim().is_empty() { self.root.clone() } else { safe_join(&self.root, rel)? };
        let mut out = Vec::new();
        let mut stack = vec![base];
        while let Some(dir) = stack.pop() {
            if out.len() >= MAX_LIST_FILES {
                break;
            }
            let entries = std::fs::read_dir(&dir).map_err(|e| VokError::Backend(e.to_string()))?;
            for entry in entries.flatten() {
                let path = entry.path();
                let name = entry.file_name().to_string_lossy().to_string();
                if name == ".git" || name == "node_modules" || name == "target" || name == ".next" {
                    continue;
                }
                if path.is_dir() {
                    stack.push(path);
                } else {
                    out.push(path.strip_prefix(&self.root).unwrap_or(&path).to_string_lossy().to_string());
                }
                if out.len() >= MAX_LIST_FILES {
                    break;
                }
            }
        }
        out.sort();
        Ok(out.join("\n"))
    }
}

impl ToolExecutor for Toolbox {
    fn execute(&self, name: &str, args: &Value) -> Result<String> {
        match name {
            "calc" => {
                let expr = args.get("expression").and_then(|v| v.as_str()).ok_or_else(|| VokError::InvalidInput("expression is required".into()))?;
                eval_expr(expr)
            }
            "list_files" => self.list_files(args.get("path").and_then(|v| v.as_str()).unwrap_or("")),
            "read_file" => {
                let rel = args.get("path").and_then(|v| v.as_str()).ok_or_else(|| VokError::InvalidInput("path is required".into()))?;
                let path = safe_join(&self.root, rel)?;
                let meta = std::fs::metadata(&path).map_err(|e| VokError::NotFound(e.to_string()))?;
                if meta.len() as usize > MAX_READ_BYTES {
                    return Err(VokError::Limit(format!("file exceeds {MAX_READ_BYTES} bytes")));
                }
                std::fs::read_to_string(&path).map_err(|e| VokError::Backend(e.to_string()))
            }
            "analyze_code" => {
                let code = args.get("code").and_then(|v| v.as_str()).unwrap_or("");
                let report = analyze_repo(&[RepoFile { path: "snippet.txt".into(), content: code.to_string() }]);
                Ok(summarize_report(&report))
            }
            "repo_report" => {
                let report = self.analyze_dir()?;
                Ok(summarize_report(&report))
            }
            "design_critique" => {
                let brief = args.get("brief").and_then(|v| v.as_str()).unwrap_or("").to_ascii_lowercase();
                Ok(design_critique(&brief))
            }
            "shell_exec" => Err(VokError::PermissionDenied("shell_exec is disabled in this toolbox".into())),
            other => Err(VokError::NotFound(format!("unknown tool {other}"))),
        }
    }
}

impl Toolbox {
    pub fn analyze_dir(&self) -> Result<vok_code::RepoReport> {
        let listing = self.list_files("")?;
        let mut files = Vec::new();
        for rel in listing.lines().take(500) {
            let path = safe_join(&self.root, rel)?;
            let Ok(meta) = std::fs::metadata(&path) else { continue };
            if meta.len() as usize > 256 * 1024 || !is_text_path(rel) {
                continue;
            }
            if let Ok(content) = std::fs::read_to_string(&path) {
                files.push(RepoFile { path: rel.to_string(), content });
            }
        }
        Ok(analyze_repo(&files))
    }
}

fn is_text_path(rel: &str) -> bool {
    ["rs", "ts", "tsx", "js", "jsx", "py", "go", "java", "c", "h", "cpp", "toml", "json", "md", "css", "html", "sql", "yml", "yaml", "txt"]
        .iter()
        .any(|ext| rel.to_ascii_lowercase().ends_with(&format!(".{ext}")))
}

pub fn summarize_report(r: &vok_code::RepoReport) -> String {
    let mut out = format!(
        "{} files, {} lines. Languages: {}. Symbols: {}. Dependencies: {}.",
        r.files.len(),
        r.total_lines,
        r.languages.iter().map(|(k, v)| format!("{k} {v}")).collect::<Vec<_>>().join(", "),
        r.symbols.len(),
        if r.dependencies.is_empty() { "none found".to_string() } else { r.dependencies.iter().take(12).cloned().collect::<Vec<_>>().join(", ") }
    );
    let high = r.findings.iter().filter(|f| f.severity == vok_core::Severity::High).count();
    let medium = r.findings.iter().filter(|f| f.severity == vok_core::Severity::Medium).count();
    let low = r.findings.iter().filter(|f| f.severity == vok_core::Severity::Low).count();
    out.push_str(&format!("\nFindings: {high} high, {medium} medium, {low} low."));
    for f in r.findings.iter().take(12) {
        out.push_str(&format!("\n- [{:?}] {} {} ({})", f.severity, f.rule, f.message, f.location.clone().unwrap_or_default()));
    }
    if !r.has_tests {
        out.push_str("\nNo tests detected in this snapshot.");
    }
    out
}

pub fn design_critique(brief_lower: &str) -> String {
    let mut checks = Vec::new();
    let rules: [(&str, &str); 6] = [
        ("responsive", "Add responsive layouts for mobile, tablet and desktop."),
        ("accessib", "Define keyboard focus, contrast and labels."),
        ("contrast", "Check color contrast (WCAG AA)."),
        ("perf", "Set performance budget: images, fonts, JS size."),
        ("hierarch", "Use a clear heading hierarchy and spacing scale."),
        ("state", "Cover loading, empty and error states."),
    ];
    for (needle, tip) in rules {
        if !brief_lower.contains(needle) {
            checks.push(tip);
        }
    }
    if checks.is_empty() {
        "The brief covers the core design checks. Next: verify with real screenshots at mobile and desktop widths.".to_string()
    } else {
        format!("Design review gaps:\n- {}", checks.join("\n- "))
    }
}

/// Recursive descent arithmetic evaluator. No code execution.
pub fn eval_expr(expr: &str) -> Result<String> {
    if expr.len() > MAX_EXPR_LEN {
        return Err(VokError::Limit("expression is too long".into()));
    }
    let tokens: Vec<char> = expr.chars().filter(|c| !c.is_whitespace()).collect();
    if tokens.is_empty() {
        return Err(VokError::InvalidInput("empty expression".into()));
    }
    let mut pos = 0usize;
    let value = parse_sum(&tokens, &mut pos)?;
    if pos != tokens.len() {
        return Err(VokError::InvalidInput("unexpected trailing input".into()));
    }
    if !value.is_finite() {
        return Err(VokError::InvalidInput("result is not finite".into()));
    }
    Ok(if value.fract() == 0.0 { format!("{}", value as i64) } else { format!("{value:.6}").trim_end_matches('0').trim_end_matches('.').to_string() })
}

fn parse_sum(t: &[char], pos: &mut usize) -> Result<f64> {
    let mut v = parse_product(t, pos)?;
    while *pos < t.len() && (t[*pos] == '+' || t[*pos] == '-') {
        let op = t[*pos];
        *pos += 1;
        let r = parse_product(t, pos)?;
        v = if op == '+' { v + r } else { v - r };
    }
    Ok(v)
}

fn parse_product(t: &[char], pos: &mut usize) -> Result<f64> {
    let mut v = parse_atom(t, pos)?;
    while *pos < t.len() && (t[*pos] == '*' || t[*pos] == '/' || t[*pos] == '%') {
        let op = t[*pos];
        *pos += 1;
        let r = parse_atom(t, pos)?;
        if (op == '/' || op == '%') && r == 0.0 {
            return Err(VokError::InvalidInput("division by zero".into()));
        }
        v = match op { '*' => v * r, '/' => v / r, _ => v % r };
    }
    Ok(v)
}

fn parse_atom(t: &[char], pos: &mut usize) -> Result<f64> {
    if *pos >= t.len() {
        return Err(VokError::InvalidInput("unexpected end of expression".into()));
    }
    match t[*pos] {
        '(' => {
            *pos += 1;
            let v = parse_sum(t, pos)?;
            if *pos >= t.len() || t[*pos] != ')' {
                return Err(VokError::InvalidInput("missing closing parenthesis".into()));
            }
            *pos += 1;
            Ok(v)
        }
        '-' => {
            *pos += 1;
            Ok(-parse_atom(t, pos)?)
        }
        '+' => {
            *pos += 1;
            parse_atom(t, pos)
        }
        c if c.is_ascii_digit() || c == '.' => {
            let start = *pos;
            while *pos < t.len() && (t[*pos].is_ascii_digit() || t[*pos] == '.') {
                *pos += 1;
            }
            let s: String = t[start..*pos].iter().collect();
            s.parse::<f64>().map_err(|_| VokError::InvalidInput("invalid number".into()))
        }
        other => Err(VokError::InvalidInput(format!("unexpected character '{other}'"))),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_sandbox(tag: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!("vok-tools-{}-{tag}", std::process::id()));
        std::fs::create_dir_all(root.join("src")).unwrap();
        std::fs::write(root.join("src/lib.rs"), "pub fn add(a: i32, b: i32) -> i32 { a + b }\n").unwrap();
        root
    }

    #[test]
    fn calc_evaluates_safely() {
        assert_eq!(eval_expr("2 + 3 * 4").unwrap(), "14");
        assert_eq!(eval_expr("(2 + 3) * 4").unwrap(), "20");
        assert_eq!(eval_expr("-6 / 3").unwrap(), "-2");
        assert_eq!(eval_expr("7 % 4").unwrap(), "3");
        assert!(eval_expr("1 / 0").is_err());
        assert!(eval_expr("__import__('os')").is_err());
        assert!(eval_expr("1; rm -rf /").is_err());
    }

    #[test]
    fn sandboxed_file_tools() {
        let root = temp_sandbox("files");
        let tb = Toolbox::new(&root);
        let listing = tb.execute("list_files", &json!({})).unwrap();
        assert!(listing.contains("src/lib.rs"));
        assert!(tb.execute("read_file", &json!({"path": "src/lib.rs"})).unwrap().contains("pub fn add"));
        assert!(matches!(tb.execute("read_file", &json!({"path": "../Cargo.toml"})), Err(VokError::PermissionDenied(_))));
        assert!(matches!(tb.execute("read_file", &json!({"path": "/etc/passwd"})), Err(VokError::PermissionDenied(_))));
        assert!(matches!(tb.execute("shell_exec", &json!({"cmd": "ls"})), Err(VokError::PermissionDenied(_))));
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn analyze_and_design_tools() {
        let root = temp_sandbox("analysis");
        let tb = Toolbox::new(&root);
        let report = tb.execute("analyze_code", &json!({"code": "fn f() { let x = a.unwrap(); }"})).unwrap();
        assert!(report.contains("unwrap_panic"));
        let critique = tb.execute("design_critique", &json!({"brief": "A quick landing page"})).unwrap();
        assert!(critique.contains("responsive"));
        assert!(tb.execute("nope", &json!({})).is_err());
        std::fs::remove_dir_all(&root).ok();
    }
}
