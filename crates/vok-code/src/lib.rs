//! Code understanding helpers that work without a neural model.
//! These are deterministic tools the agent calls; they do not pretend to "understand" semantics.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use vok_core::{Finding, Severity};

pub const MAX_FILE_BYTES: usize = 512 * 1024;
pub const MAX_FILES: usize = 2000;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RepoFile {
    pub path: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Symbol {
    pub name: String,
    pub kind: String,
    pub file: String,
    pub line: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FileInfo {
    pub path: String,
    pub language: String,
    pub lines: usize,
    pub bytes: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct RepoReport {
    pub files: Vec<FileInfo>,
    pub languages: BTreeMap<String, usize>,
    pub total_lines: usize,
    pub symbols: Vec<Symbol>,
    pub dependencies: Vec<String>,
    pub has_tests: bool,
    pub has_ci: bool,
    pub findings: Vec<Finding>,
}

pub fn detect_language(path: &str) -> &'static str {
    let ext = path.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
    match ext.as_str() {
        "rs" => "Rust",
        "ts" | "tsx" => "TypeScript",
        "js" | "jsx" | "mjs" | "cjs" => "JavaScript",
        "py" => "Python",
        "go" => "Go",
        "java" => "Java",
        "c" | "h" => "C",
        "cpp" | "cc" | "hpp" => "C++",
        "rb" => "Ruby",
        "php" => "PHP",
        "sql" => "SQL",
        "sh" | "bash" => "Shell",
        "css" => "CSS",
        "html" => "HTML",
        "md" | "mdx" => "Markdown",
        "toml" | "yaml" | "yml" | "json" => "Config",
        _ => "Other",
    }
}

/// Extract top-level-ish definitions. This is a line scanner, not a real parser.
pub fn extract_symbols(path: &str, content: &str) -> Vec<Symbol> {
    let mut out = Vec::new();
    let lang = detect_language(path);
    for (i, raw) in content.lines().enumerate() {
        let line = raw.trim_start();
        let line_no = i + 1;
        let push = |out: &mut Vec<Symbol>, kind: &str, rest: &str| {
            let name: String = rest
                .chars()
                .take_while(|c| c.is_alphanumeric() || *c == '_' || *c == '<' || *c == '>')
                .collect();
            if !name.is_empty() {
                out.push(Symbol { name, kind: kind.to_string(), file: path.to_string(), line: line_no });
            }
        };
        match lang {
            "Rust" => {
                if let Some(r) = line.strip_prefix("pub fn ").or_else(|| line.strip_prefix("fn ")) {
                    push(&mut out, "function", r);
                } else if let Some(r) = line.strip_prefix("pub async fn ").or_else(|| line.strip_prefix("async fn ")) {
                    push(&mut out, "function", r);
                } else if let Some(r) = line.strip_prefix("pub struct ").or_else(|| line.strip_prefix("struct ")) {
                    push(&mut out, "struct", r);
                } else if let Some(r) = line.strip_prefix("pub enum ").or_else(|| line.strip_prefix("enum ")) {
                    push(&mut out, "enum", r);
                } else if let Some(r) = line.strip_prefix("pub trait ").or_else(|| line.strip_prefix("trait ")) {
                    push(&mut out, "trait", r);
                } else if let Some(r) = line.strip_prefix("impl").and_then(|s| s.trim_start().strip_prefix("for ").or(Some(s.trim()))) {
                    push(&mut out, "impl", r);
                }
            }
            "TypeScript" | "JavaScript" => {
                if let Some(r) = line.strip_prefix("export async function ").or_else(|| line.strip_prefix("export function ")).or_else(|| line.strip_prefix("async function ")).or_else(|| line.strip_prefix("function ")) {
                    push(&mut out, "function", r);
                } else if let Some(r) = line.strip_prefix("export default function ") {
                    push(&mut out, "function", r);
                } else if let Some(r) = line.strip_prefix("export class ").or_else(|| line.strip_prefix("class ")) {
                    push(&mut out, "class", r);
                } else if let Some(r) = line.strip_prefix("export const ").or_else(|| line.strip_prefix("export type ")).or_else(|| line.strip_prefix("export interface ")) {
                    push(&mut out, "declaration", r);
                }
            }
            "Python" => {
                if let Some(r) = line.strip_prefix("def ") {
                    push(&mut out, "function", r);
                } else if let Some(r) = line.strip_prefix("async def ") {
                    push(&mut out, "function", r);
                } else if let Some(r) = line.strip_prefix("class ") {
                    push(&mut out, "class", r);
                }
            }
            "Go" => {
                if let Some(r) = line.strip_prefix("func ") {
                    push(&mut out, "function", r);
                } else if let Some(r) = line.strip_prefix("type ") {
                    push(&mut out, "type", r);
                }
            }
            _ => {}
        }
    }
    out
}

/// Scan one file for common security and quality issues. Pattern based; expect false positives and review.
pub fn security_review(path: &str, content: &str) -> Vec<Finding> {
    let mut out = Vec::new();
    let rules: [(&str, Severity, &str, &[&str]); 10] = [
        ("hardcoded_secret", Severity::High, "Looks like a hardcoded credential.", &["sk-", "ghp_", "AKIA", "password = \"", "api_key = \"", "secret = \""]),
        ("dangerous_eval", Severity::High, "Dynamic code execution can run untrusted input.", &["eval(", "new Function(", "child_process.exec", "os.system(", "Command::new(\"sh\""]),
        ("raw_sql", Severity::High, "SQL built by string concatenation risks injection.", &["format!(\"SELECT", "format!(\"INSERT", "format!(\"DELETE", "+ \" WHERE ", "query(`SELECT"]),
        ("unsafe_block", Severity::Medium, "Unsafe code needs careful review.", &["unsafe {", "unsafe fn"]),
        ("unwrap_panic", Severity::Low, "unwrap()/expect() can panic on bad input.", &[".unwrap()", ".expect("]),
        ("inner_html", Severity::Medium, "Raw HTML can introduce XSS.", &["dangerouslySetInnerHTML", "innerHTML ="]),
        ("insecure_http", Severity::Low, "Plain HTTP URL found.", &["http://"]),
        ("weak_hash", Severity::Medium, "MD5/SHA1 are weak for security uses.", &["md5(", "sha1(", "Md5::"]),
        ("debug_mode", Severity::Low, "Debug mode left enabled.", &["debug = True", "DEBUG = True", "NODE_ENV = \"development\""]),
        ("todo_marker", Severity::Low, "Unfinished work marker.", &["TODO", "FIXME"]),
    ];
    for (i, line) in content.lines().enumerate() {
        for (rule, sev, msg, needles) in rules {
            if needles.iter().any(|n| line.contains(n)) {
                // http:// rule is noisy inside comments/docs; skip markdown docs for it
                if rule == "insecure_http" && (path.ends_with(".md") || line.trim_start().starts_with("//")) {
                    continue;
                }
                out.push(Finding::new(rule, sev, msg, Some(format!("{path}:{}", i + 1))));
            }
        }
    }
    out
}

fn parse_dependencies(path: &str, content: &str) -> Vec<String> {
    let mut deps = Vec::new();
    let name = path.rsplit('/').next().unwrap_or(path);
    if name == "package.json" {
        if let Ok(v) = serde_json::from_str::<serde_json::Value>(content) {
            for key in ["dependencies", "devDependencies"] {
                if let Some(obj) = v.get(key).and_then(|d| d.as_object()) {
                    for (k, ver) in obj {
                        deps.push(format!("{k} {}", ver.as_str().unwrap_or("")));
                    }
                }
            }
        }
    } else if name == "Cargo.toml" || name == "pyproject.toml" {
        let mut in_deps = false;
        for line in content.lines() {
            let t = line.trim();
            if t.starts_with('[') {
                in_deps = t.contains("dependencies");
                continue;
            }
            if in_deps && !t.is_empty() && !t.starts_with('#') {
                let key = t.split(['=', ' ']).next().unwrap_or("").to_string();
                if !key.is_empty() && key != "]" {
                    deps.push(key);
                }
            }
        }
    } else if name == "requirements.txt" {
        for line in content.lines() {
            let t = line.trim();
            if !t.is_empty() && !t.starts_with('#') {
                deps.push(t.to_string());
            }
        }
    }
    deps
}

/// Analyze a snapshot of repository files (bounded for safety).
pub fn analyze_repo(files: &[RepoFile]) -> RepoReport {
    let mut report = RepoReport::default();
    for f in files.iter().take(MAX_FILES) {
        let path = f.path.trim_start_matches("./");
        let content = if f.content.len() > MAX_FILE_BYTES { &f.content[..MAX_FILE_BYTES] } else { &f.content };
        let lang = detect_language(path).to_string();
        let lines = content.lines().count();
        *report.languages.entry(lang.clone()).or_insert(0) += 1;
        report.total_lines += lines;
        report.files.push(FileInfo { path: path.to_string(), language: lang, lines, bytes: content.len() });
        if path.contains("test") || path.contains("spec") || content.contains("#[test]") || content.contains("describe(") {
            report.has_tests = true;
        }
        if path.starts_with(".github/workflows") || path.contains(".gitlab-ci") || path == ".circleci/config.yml" {
            report.has_ci = true;
        }
        report.symbols.extend(extract_symbols(path, content));
        report.dependencies.extend(parse_dependencies(path, content));
        report.findings.extend(security_review(path, content));
    }
    report.dependencies.sort();
    report.dependencies.dedup();
    report
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct DiffSummary {
    pub files_changed: usize,
    pub additions: usize,
    pub deletions: usize,
    pub new_files: Vec<String>,
    pub modified_files: Vec<String>,
}

/// Summarize a unified diff.
pub fn review_diff(diff: &str) -> DiffSummary {
    let mut s = DiffSummary::default();
    let mut pending_new = false;
    for line in diff.lines() {
        if line.starts_with("--- /dev/null") {
            pending_new = true;
        } else if let Some(rest) = line.strip_prefix("+++ b/") {
            s.files_changed += 1;
            s.modified_files.push(rest.to_string());
            if pending_new {
                s.new_files.push(rest.to_string());
                pending_new = false;
            }
        } else if line.starts_with('+') && !line.starts_with("+++") {
            s.additions += 1;
        } else if line.starts_with('-') && !line.starts_with("---") {
            s.deletions += 1;
        }
    }
    s
}

/// Generate a minimal test skeleton for a listed symbol. The user (or model) must fill in the assertions.
pub fn test_skeleton(language: &str, file: &str, symbols: &[Symbol]) -> String {
    let fns: Vec<&Symbol> = symbols.iter().filter(|s| s.file == file && s.kind == "function").collect();
    match language {
        "Rust" => {
            let mut s = String::from("#[cfg(test)]\nmod tests {\n    use super::*;\n");
            for sym in fns {
                s.push_str(&format!("\n    #[test]\n    fn {}_works() {{\n        // TODO: call {}() with real inputs and assert the result.\n    }}\n", sym.name.to_ascii_lowercase(), sym.name));
            }
            s.push_str("}\n");
            s
        }
        "TypeScript" | "JavaScript" => {
            let mut s = format!("import * as mod from \"./{}\";\n\ndescribe(\"{file}\", () => {{\n", file.trim_end_matches(".ts").trim_end_matches(".tsx"));
            for sym in fns {
                s.push_str(&format!("  test(\"{}\", () => {{\n    // expect(mod.{}()).toBeDefined();\n  }});\n", sym.name, sym.name));
            }
            s.push_str("});\n");
            s
        }
        "Python" => {
            let mut s = String::new();
            for sym in fns {
                s.push_str(&format!("def test_{}():\n    # call {}() and assert the result\n    pass\n\n", sym.name.to_ascii_lowercase(), sym.name));
            }
            if s.is_empty() {
                s.push_str("# no functions found to test\n");
            }
            s
        }
        _ => format!("# No test template for language {language}\n"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_repo() -> Vec<RepoFile> {
        vec![
            RepoFile { path: "src/lib.rs".into(), content: "pub fn add(a: i32, b: i32) -> i32 { a + b }\nstruct Store { items: Vec<String> }\nfn run() { let x = opt.unwrap(); }\n".into() },
            RepoFile { path: "src/config.rs".into(), content: format!("const KEY: &str = \"{}\";\nfn query(id: &str) {{ let _ = format!(\"SELECT * FROM users WHERE id = '{{}}'\", id); }}\n", concat!("sk-", "abcdefghijklmnop")) },
            RepoFile { path: "Cargo.toml".into(), content: "[package]\nname = \"demo\"\n[dependencies]\nserde = \"1\"\n".into() },
            RepoFile { path: "src/lib_test.rs".into(), content: "#[test]\nfn adds() { assert_eq!(1 + 1, 2); }\n".into() },
        ]
    }

    #[test]
    fn analyzes_languages_symbols_and_deps() {
        let r = analyze_repo(&sample_repo());
        assert_eq!(r.files.len(), 4);
        assert_eq!(r.languages.get("Rust"), Some(&3));
        assert_eq!(r.languages.get("Config"), Some(&1));
        assert!(r.symbols.iter().any(|s| s.name == "add" && s.kind == "function"));
        assert!(r.symbols.iter().any(|s| s.name == "Store" && s.kind == "struct"));
        assert!(r.dependencies.contains(&"serde".to_string()));
        assert!(r.has_tests);
    }

    #[test]
    fn finds_security_findings() {
        let r = analyze_repo(&sample_repo());
        let rules: Vec<&str> = r.findings.iter().map(|f| f.rule.as_str()).collect();
        assert!(rules.contains(&"hardcoded_secret"));
        assert!(rules.contains(&"raw_sql"));
        assert!(rules.contains(&"unwrap_panic"));
    }

    #[test]
    fn diff_summary_counts() {
        let diff = "--- a/src/a.rs\n+++ b/src/a.rs\n@@ -1 +1,2 @@\n-old\n+new\n+more\n--- /dev/null\n+++ b/src/new.rs\n+x\n";
        let s = review_diff(diff);
        assert_eq!(s.files_changed, 2);
        assert_eq!(s.additions, 3);
        assert_eq!(s.deletions, 1);
        assert_eq!(s.new_files, vec!["src/new.rs"]);
    }

    #[test]
    fn generates_test_skeleton() {
        let r = analyze_repo(&sample_repo());
        let ts = test_skeleton("Rust", "src/lib.rs", &r.symbols);
        assert!(ts.contains("#[cfg(test)]"));
        assert!(ts.contains("fn add_works()"));
    }
}
