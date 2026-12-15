"use client";

import { useEffect, useState } from "react";
import { getSession } from "@/lib/auth";
import { checkEngine } from "@/lib/engine";
import { useAppData } from "@/lib/store";
import type { EngineHealth, Session } from "@/lib/types";
import { localModelInfo, vokGenerate, type LocalModelInfo } from "@/lib/vok";
import { Icon, useToast } from "./ui";

const REGISTRY = [
  { id: "qwen3.5-4b", name: "Qwen3.5-4B-Instruct", license: "Apache-2.0", size: "~3.3 GB download", ctx: "262k", budget: true, note: "Default pick for the <5 GB target. Tool calling and reasoning mode. Measure RAM on your machine." },
  { id: "qwen2.5-coder-1.5b", name: "Qwen2.5-Coder-1.5B-Instruct", license: "Apache-2.0", size: "~1.0 GB", ctx: "32k", budget: true, note: "Lowest RAM and fastest on CPU. Good for completion and short Q&A; weak agentic coding." },
  { id: "qwen2.5-coder-7b", name: "Qwen2.5-Coder-7B-Instruct", license: "Apache-2.0", size: "~4.7 GB", ctx: "32k", budget: false, note: "Better coding quality, but the file alone is near 5 GB; needs ~6+ GB RAM with context." },
  { id: "qwen2.5-coder-3b", name: "Qwen2.5-Coder-3B-Instruct", license: "Qwen Research", size: "~1.9 GB", ctx: "32k", budget: true, note: "Fits the budget but has a research licence. Check commercial terms." },
];

export default function ModelsWorkspace() {
  const [session, setSession] = useState<Session | null>(null);
  useEffect(() => {
    setSession(getSession());
  }, []);
  const { data, update } = useAppData(session?.id || "anon");
  const { push } = useToast();
  const [info, setInfo] = useState<LocalModelInfo | null>(null);
  const [health, setHealth] = useState<EngineHealth | null>(null);
  const [latency, setLatency] = useState<number | null>(null);
  const [heap, setHeap] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    localModelInfo().then(setInfo);
    checkEngine().then(setHealth);
  }, []);

  async function measure() {
    setBusy(true);
    try {
      const t0 = performance.now();
      await vokGenerate("Hello", 24, 0.7);
      setLatency(Math.round(performance.now() - t0));
      const perf = performance as Performance & { memory?: { usedJSHeapSize: number } };
      if (perf.memory) setHeap(perf.memory.usedJSHeapSize);
      push("Local generation measured");
    } catch (e) {
      push(e instanceof Error ? e.message : "Measurement failed", "error");
    } finally {
      setBusy(false);
    }
  }

  async function refresh() {
    setHealth(await checkEngine());
    push("Engine status refreshed");
  }

  return (
    <div className="workspace-pad">
      <div className="workspace-head">
        <div>
          <h1 className="display workspace-title">Models</h1>
          <p className="workspace-lede">Two engines: a tiny Rust/WASM model in the browser, and an optional native service that runs open-weight GGUF models through llama.cpp.</p>
        </div>
        <button type="button" className="btn btn-sm" onClick={refresh}><Icon name="refresh" size={13} /> Refresh status</button>
      </div>

      <div className="grid-2" style={{ alignItems: "start", marginBottom: 18 }}>
        <div className="panel">
          <div className="panel-head"><span className="panel-title">Browser engine (Rust/WASM)</span><span className="tag tag-accent">active</span></div>
          {info ? (
            <dl className="kv">
              <dt>Parameters</dt><dd>{info.params.toLocaleString()}</dd>
              <dt>Architecture</dt><dd>{info.layers} layers · d_model {info.d_model} · vocab {info.vocab}</dd>
              <dt>Context</dt><dd>{info.max_seq} tokens</dd>
              <dt>Runtime</dt><dd className="mono">{info.runtime}</dd>
              <dt>Training</dt><dd>Online output-head updates, saved in IndexedDB</dd>
            </dl>
          ) : (
            <div className="empty">Loading model info…</div>
          )}
          <div className="row wrap" style={{ marginTop: 12 }}>
            <button type="button" className="btn btn-sm" onClick={measure} disabled={busy}>{busy ? <span className="spinner" /> : <Icon name="play" size={12} />} Measure generation</button>
            {latency !== null && <span className="tag">latency {latency} ms</span>}
            {heap !== null && <span className="tag">JS heap {(heap / 1048576).toFixed(1)} MB</span>}
          </div>
          <p className="hint" style={{ marginTop: 10 }}>This model is experimental. It is a real transformer, but it is tiny and will not match frontier models. Do not judge VOK.AI quality by it alone.</p>
        </div>

        <div className="panel">
          <div className="panel-head"><span className="panel-title">Native service (vokd)</span><span className={`tag ${health?.configured ? "tag-ok" : ""}`}>{health?.configured ? "connected" : "not configured"}</span></div>
          <dl className="kv">
            <dt>Status</dt><dd>{health?.status || "unknown"}</dd>
            <dt>Backend</dt><dd>{health?.backend || "—"}</dd>
            <dt>Model</dt><dd>{health?.model || "—"}</dd>
            <dt>Endpoint</dt><dd className="mono">VOK_INFERENCE_URL (server only)</dd>
          </dl>
          {!health?.configured && (
            <p className="hint" style={{ marginTop: 10 }}>
              Start the Rust service with a GGUF model, then set <code className="mono">VOK_INFERENCE_URL</code> and <code className="mono">VOK_INFERENCE_TOKEN</code> in Vercel.
              The browser never sees the token.
            </p>
          )}
          <div className="field" style={{ marginTop: 12 }}>
            <label className="label" htmlFor="m-default">Default model label</label>
            <select id="m-default" className="select" value={data.settings.defaultModel} onChange={(e) => update((d) => ({ ...d, settings: { ...d.settings, defaultModel: e.target.value } }))}>
              <option value="vok-local-tiny">vok-local-tiny (browser)</option>
              {REGISTRY.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </div>
          <div className="row wrap" style={{ marginTop: 10 }}>
            <label className="check" style={{ cursor: "pointer" }}>
              <input type="checkbox" checked={data.settings.useRemote} onChange={(e) => update((d) => ({ ...d, settings: { ...d.settings, useRemote: e.target.checked } }))} />
              <span>Prefer the native service when connected</span>
            </label>
          </div>
        </div>
      </div>

      <div className="panel">
        <div className="panel-head"><span className="panel-title">Open-weight options</span><span className="tiny muted">verify licence and RAM before use</span></div>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Model</th><th>Licence</th><th>Weights</th><th>Context</th><th>&lt;5 GB</th><th>Notes</th></tr></thead>
            <tbody>
              {REGISTRY.map((m) => (
                <tr key={m.id}>
                  <td><strong>{m.name}</strong><div className="tiny muted mono">{m.id}</div></td>
                  <td>{m.license}</td>
                  <td>{m.size}</td>
                  <td>{m.ctx}</td>
                  <td>{m.budget ? <span className="tag tag-ok">yes</span> : <span className="tag tag-warn">no</span>}</td>
                  <td className="muted">{m.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="hint" style={{ marginTop: 10 }}>
          Sizes are from public model tags (December 2026). RAM must be measured on your machine. The Rust service prints process RSS; measure llama.cpp separately.
        </p>
      </div>
    </div>
  );
}
