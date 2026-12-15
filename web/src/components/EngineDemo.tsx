"use client";

import { useEffect, useState } from "react";
import { localModelInfo, vokAnalyzeCode, vokDesignReview, vokPlan, type LocalModelInfo } from "@/lib/vok";
import { Icon } from "./ui";

type DemoResult = { label: string; text: string };

export default function EngineDemo() {
  const [info, setInfo] = useState<LocalModelInfo | null>(null);
  const [prompt, setPrompt] = useState("fn handler(id: &str) { let q = format!(\"SELECT * FROM users WHERE id = '{}'\", id); db.query(&q); }");
  const [results, setResults] = useState<DemoResult[]>([]);
  const [busy, setBusy] = useState(false);
  const [ms, setMs] = useState<number | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    localModelInfo()
      .then((i) => {
        if (!alive) return;
        if (!i) setError("The WASM engine did not load in this browser.");
        else setInfo(i);
      })
      .catch(() => {
        if (alive) setError("The WASM engine did not load in this browser.");
      });
    return () => {
      alive = false;
    };
  }, []);

  async function run() {
    const text = prompt.trim();
    if (!text || busy) return;
    setBusy(true);
    setError("");
    setResults([]);
    try {
      const t0 = performance.now();
      const looksLikeCode = /[{};=]|\bfn\b|\bdef\b|\bfunction\b|\bimport\b|SELECT|=>/.test(text);
      const out: DemoResult[] = [];
      if (looksLikeCode) {
        out.push({ label: "analyze_code", text: await vokAnalyzeCode(text) });
        out.push({ label: "design_review", text: await vokDesignReview(text) });
      } else {
        const steps = await vokPlan("coding", text);
        out.push({
          label: "plan_task (coding)",
          text: steps.length
            ? steps.map((s, i) => `${i + 1}. ${s.title}${s.tool ? `  [${s.tool}]` : ""}${s.detail ? `\n   ${s.detail}` : ""}`).join("\n")
            : "No plan returned.",
        });
      }
      setMs(Math.round(performance.now() - t0));
      setResults(out);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Tool run failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel" style={{ padding: 0, overflow: "hidden" }}>
      <div className="preview-bar">
        <div className="preview-dots"><i /><i /><i /></div>
        <span className="preview-title">live · rust/wasm engine</span>
        <span className="tag tag-accent" style={{ marginLeft: "auto", height: 20, fontSize: 10 }}>
          {info ? "tools ready" : error ? "unavailable" : "loading"}
        </span>
      </div>
      <div style={{ padding: 16, display: "grid", gap: 10 }}>
        <label className="label" htmlFor="demo-prompt">Run the real engine tools in this browser — paste code or describe a task</label>
        <textarea id="demo-prompt" className="textarea" value={prompt} onChange={(e) => setPrompt(e.target.value)} style={{ minHeight: 64, fontSize: 13 }} />
        <div className="row wrap">
          <button type="button" className="btn btn-accent btn-sm" onClick={run} disabled={busy || !info || !prompt.trim()}>
            {busy ? <span className="spinner" /> : <Icon name="play" size={13} />} Run engine
          </button>
          {ms !== null && <span className="tag">{ms} ms</span>}
          {info && <span className="tag">{info.params.toLocaleString()}-param model · {info.layers} layers · d_model {info.d_model}</span>}
        </div>
        <div style={{ border: "1px solid var(--line)", borderRadius: 8, padding: "10px 12px", minHeight: 92, background: "var(--bg-sunken)", maxHeight: 220, overflow: "auto" }}>
          {error ? (
            <span className="error-text">{error}</span>
          ) : results.length ? (
            <div style={{ display: "grid", gap: 8 }}>
              {results.map((r) => (
                <div key={r.label}>
                  <div className="label" style={{ marginBottom: 2 }}>{r.label}</div>
                  <pre className="mono" style={{ margin: 0, whiteSpace: "pre-wrap", fontSize: 12, lineHeight: 1.55 }}>{r.text}</pre>
                </div>
              ))}
            </div>
          ) : (
            <span className="small muted">Code is sent to analyze_code and design_review; anything else goes to plan_task. All deterministic, offline, no API key. The bundled 139,907-parameter transformer is experimental and not a frontier model.</span>
          )}
        </div>
        <p className="hint">No request leaves your browser for this demo. For real language generation, run the native Rust service with an open-weight GGUF model.</p>
      </div>
    </div>
  );
}
