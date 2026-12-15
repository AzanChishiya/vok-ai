"use client";

import { useEffect, useRef, useState } from "react";
import { getSession } from "@/lib/auth";
import type { Session } from "@/lib/types";
import { useAppData } from "@/lib/store";
import { vokAnalyzeCode } from "@/lib/vok";
import { copyText } from "@/lib/utils";
import { Icon, useToast } from "./ui";

const SAMPLE = `pub fn load_user(id: &str) -> User {
    let row = db.query(format!("SELECT * FROM users WHERE id = '{}'", id)).unwrap();
    let key = "sk-live-abc123";
    User::from_row(row)
}`;

type Stats = { lines: number; chars: number; functions: number; types: number; imports: number };

function stats(code: string): Stats {
  return {
    lines: code ? code.split("\n").length : 0,
    chars: code.length,
    functions: (code.match(/\b(fn|function|def)\s+\w+/g) || []).length,
    types: (code.match(/\b(struct|class|enum|interface|type)\s+\w+/g) || []).length,
    imports: (code.match(/^\s*(use|import|from|require)\b/gm) || []).length,
  };
}

function checks(code: string) {
  const lower = code.toLowerCase();
  return [
    { label: "No obvious hardcoded secret", ok: !/(sk-|ghp_|akia|password\s*=\s*")/i.test(code) },
    { label: "No dynamic code execution", ok: !/(eval\(|new function\(|child_process\.exec|os\.system\()/i.test(code) },
    { label: "No raw HTML injection", ok: !/(innerhtml|dangerouslysetinnerhtml)/i.test(code) },
    { label: "SQL uses parameters, not concatenation", ok: !(lower.includes("select") && (lower.includes("format!(\"select") || lower.includes("+ \" where"))) },
    { label: "Errors handled (no bare unwrap)", ok: !/\.unwrap\(\)/.test(code) },
    { label: "Tests present", ok: /#\[test\]|describe\(|def test_|it\(/.test(code) },
  ];
}

function testSkeleton(filename: string, code: string): string {
  const ext = filename.split(".").pop()?.toLowerCase() || "rs";
  const names = Array.from(code.matchAll(/\b(?:fn|function|def)\s+([a-zA-Z_][\w]*)/g)).map((m) => m[1]).slice(0, 6);
  if (ext === "rs") {
    return `#[cfg(test)]\nmod tests {\n    use super::*;\n${names.map((n) => `\n    #[test]\n    fn ${n}_works() {\n        // TODO: call ${n}() with real inputs and assert the result.\n    }`).join("\n")}\n}\n`;
  }
  if (ext === "py") {
    return names.map((n) => `def test_${n}():\n    # call ${n}() and assert the result\n    pass\n`).join("\n") || "# no functions found\n";
  }
  return `import * as mod from "./${filename.replace(/\.(tsx?|jsx?)$/, "")}";\n\ndescribe("${filename}", () => {\n${names.map((n) => `  test("${n}", () => {\n    // expect(mod.${n}()).toBeDefined();\n  });`).join("\n")}\n});\n`;
}

export default function CodeWorkspace() {
  const [session, setSession] = useState<Session | null>(null);
  useEffect(() => {
    setSession(getSession());
  }, []);
  const { data } = useAppData(session?.id || "anon");
  const { push } = useToast();
  const [code, setCode] = useState(SAMPLE);
  const [filename, setFilename] = useState("src/lib.rs");
  const [result, setResult] = useState("");
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const s = stats(code);
  const c = checks(code);
  const activeProject = data.projects.find((p) => p.id === data.activeProjectId);

  async function analyze() {
    if (!code.trim()) return;
    setBusy(true);
    try {
      setResult(await vokAnalyzeCode(code));
    } catch (e) {
      push(e instanceof Error ? e.message : "Analysis failed", "error");
    } finally {
      setBusy(false);
    }
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    if (file.size > 300_000) {
      push("File is larger than 300 KB.", "error");
      return;
    }
    setFilename(file.name);
    setCode(await file.text());
  }

  return (
    <div className="workspace-pad">
      <div className="workspace-head">
        <div>
          <h1 className="display workspace-title">Code workspace</h1>
          <p className="workspace-lede">
            Static analysis runs in the Rust/WASM core. It is a pattern scan, not a full compiler or a security audit.
            {activeProject ? ` Active project: ${activeProject.name}.` : ""}
          </p>
        </div>
        <div className="row wrap">
          <input ref={fileRef} type="file" hidden accept=".rs,.ts,.tsx,.js,.jsx,.py,.go,.java,.c,.h,.cpp,.sql,.json,.toml,.md,.css,.html" onChange={(e) => onFile(e.target.files?.[0])} />
          <button type="button" className="btn btn-sm" onClick={() => fileRef.current?.click()}><Icon name="file" size={14} /> Open file</button>
          <button type="button" className="btn btn-sm" onClick={() => { setCode(SAMPLE); setFilename("src/lib.rs"); setResult(""); }}>Sample</button>
          <button type="button" className="btn btn-accent btn-sm" onClick={analyze} disabled={busy || !code.trim()}>
            {busy ? <span className="spinner" /> : <Icon name="play" size={13} />} Analyze
          </button>
        </div>
      </div>

      <div className="grid-2" style={{ alignItems: "start" }}>
        <div className="panel">
          <div className="panel-head">
            <span className="panel-title">Source</span>
            <input className="input" value={filename} onChange={(e) => setFilename(e.target.value)} aria-label="File name" style={{ width: 170, height: 30, fontSize: 12 }} />
          </div>
          <textarea className="textarea mono" value={code} onChange={(e) => setCode(e.target.value)} spellCheck={false} style={{ minHeight: 330, fontSize: 12.5 }} aria-label="Code input" />
          <div className="row wrap" style={{ marginTop: 10, gap: 6 }}>
            <span className="tag">{s.lines} lines</span>
            <span className="tag">{s.functions} functions</span>
            <span className="tag">{s.types} types</span>
            <span className="tag">{s.imports} imports</span>
            <span className="tag">{s.chars} chars</span>
          </div>
        </div>

        <div className="stack">
          <div className="panel">
            <div className="panel-head">
              <span className="panel-title">Rust analysis</span>
              {result && <button type="button" className="btn btn-ghost btn-sm" onClick={() => copyText(result).then((ok) => push(ok ? "Copied" : "Copy failed", ok ? "info" : "error"))}><Icon name="copy" size={12} /> Copy</button>}
            </div>
            {result ? (
              <pre className="mono" style={{ whiteSpace: "pre-wrap", fontSize: 12.5, lineHeight: 1.65, margin: 0 }}>{result}</pre>
            ) : (
              <div className="empty">Run Analyze to get the Rust engine report.</div>
            )}
          </div>

          <div className="panel">
            <div className="panel-head"><span className="panel-title">Pre-flight checks</span><span className="tiny muted">{c.filter((x) => x.ok).length}/{c.length} pass</span></div>
            <div className="checklist">
              {c.map((x) => (
                <div className="check" key={x.label}>
                  <i className={x.ok ? "ok" : "warn"}>{x.ok ? "✓" : "!"}</i>
                  <span>{x.label}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="panel">
            <div className="panel-head">
              <span className="panel-title">Test skeleton</span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => copyText(testSkeleton(filename, code)).then((ok) => push(ok ? "Copied test skeleton" : "Copy failed", ok ? "info" : "error"))}><Icon name="copy" size={12} /> Copy</button>
            </div>
            <pre className="mono" style={{ whiteSpace: "pre-wrap", fontSize: 12, lineHeight: 1.6, margin: 0, maxHeight: 220, overflow: "auto" }}>{testSkeleton(filename, code)}</pre>
            <p className="hint" style={{ marginTop: 8 }}>Skeletons only. Fill in real assertions and run them in your project.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
