pub fn analyze_code(code: &str) -> String {
    let lines = code.lines().count();
    let fns = code.matches("fn ").count() + code.matches("function ").count() + code.matches("def ").count();
    let classes = code.matches("class ").count() + code.matches("struct ").count();
    let mut out = String::new();
    out.push_str(&format!("Code analysis: {} lines, ~{} functions, ~{} types/structs.\n", lines, fns, classes));
    if code.contains("unsafe") { out.push_str("- Uses unsafe blocks: review carefully.\n"); }
    if code.contains("unwrap()") { out.push_str("- Contains unwrap(): consider error handling.\n"); }
    if code.contains("TODO") || code.contains("FIXME") { out.push_str("- Contains TODO/FIXME markers.\n"); }
    if !code.contains("test") { out.push_str("- No tests detected.\n"); }
    if code.len() > 5000 { out.push_str("- Large file: consider splitting.\n"); }
    out
}

pub fn github_summary(repo_text: &str) -> String {
    let lines = repo_text.lines().count();
    let files = repo_text.matches("filename:").count().max(1);
    format!("Repository digest: {} lines of content, ~{} files referenced. Key symbols extracted for training.", lines, files)
}

pub fn design_review(desc: &str) -> String {
    let mut out = String::new();
    out.push_str("Design review: ");
    if desc.len() < 50 { out.push_str("description too short; add constraints, audience, and goals. "); }
    if !desc.to_lowercase().contains("responsive") { out.push_str("Consider responsive layout. "); }
    if !desc.to_lowercase().contains("access") { out.push_str("Consider accessibility (contrast, keyboard). "); }
    if !desc.to_lowercase().contains("perf") { out.push_str("Consider performance (lazy load, code split). "); }
    if out == "Design review: " { out.push_str("looks reasonable; iterate on specifics."); }
    out
}