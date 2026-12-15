import EngineDemo from "@/components/EngineDemo";
import SiteNav from "@/components/SiteNav";
import { Brand, Icon } from "@/components/ui";

const FEATURES = [
  {
    n: "01",
    title: "Coding with evidence",
    body: "Inspect a repository, find symbols and risks, generate test skeletons, review diffs. The agent reports only what it actually ran.",
    points: ["Static analysis in Rust", "Test skeletons for Rust, TS and Python", "Approval before push or deploy"],
  },
  {
    n: "02",
    title: "Research with provenance",
    body: "Collect sources, keep URL, title, date and licence, flag injected instructions, and build an extractive brief with numbered citations.",
    points: ["Licence-aware ingestion", "Injection detection", "No silent weight changes"],
  },
  {
    n: "03",
    title: "An agent, not a chat toy",
    body: "Ten specialist roles share one engine. Plans are bounded by step, retry and time limits. Sensitive tools are blocked by code, not by prompt text.",
    points: ["Step and retry limits", "Cancellation and timeouts", "Human approval checkpoints"],
  },
  {
    n: "04",
    title: "Memory you control",
    body: "Preferences, project facts, tasks and documents are separate. Auto-save is off by default. Every item can be inspected, edited and deleted.",
    points: ["Typed memory", "Deduplication", "Export and delete"],
  },
  {
    n: "05",
    title: "Design that is judged by screenshots",
    body: "The interface is part of the product: warm paper surfaces, editorial type, one signal colour, real states and keyboard access.",
    points: ["Light and dark themes", "Mobile, tablet and desktop", "Reduced-motion support"],
  },
  {
    n: "06",
    title: "Security by construction",
    body: "RLS policies, server-side authorization, bearer-token inference, sandboxed tools, rate limits and secret redaction are in the design, not an afterthought.",
    points: ["Supabase RLS schema", "Sandboxed file tools", "No service-role key in the browser"],
  },
];

const ARCH = [
  { title: "Client", lines: ["Next.js + React + TypeScript", "Rust/WASM engine", "Local-first store", "Vercel hosting"] },
  { title: "Edge", lines: ["Cloudflare Workers API", "Rate limit + auth check", "R2 uploads", "KV cache, Queues jobs"] },
  { title: "Data", lines: ["Supabase Auth", "PostgreSQL + RLS", "Migrations and indexes", "Single source of truth"] },
  { title: "Engine", lines: ["Rust vokd service", "llama.cpp + GGUF", "Qwen3.5-4B default", "Bearer token, 60 req/min"] },
];

export default function Landing() {
  return (
    <>
      <SiteNav />
      <main>
        <section className="hero">
          <div className="container hero-grid">
            <div>
              <span className="eyebrow">Independent AI platform · Rust engine</span>
              <h1 className="display hero-title">An AI that shows <em>its work.</em></h1>
              <p className="hero-lede">
                VOK.AI is a local-first workspace for code, research and design. A Rust engine runs in your browser.
                A native service can run open-weight models. Data lives in Supabase with row level security. No paid AI provider APIs.
              </p>
              <div className="hero-actions">
                <a className="btn btn-accent btn-lg" href="/signup">Open the workspace <Icon name="arrow" size={16} /></a>
                <a className="btn btn-lg" href="#engine">Try the live engine</a>
              </div>
              <div className="hero-meta">
                <span><Icon name="check" size={13} /> Rust/WASM in the browser</span>
                <span><Icon name="check" size={13} /> Supabase data + RLS</span>
                <span><Icon name="check" size={13} /> Honest limits</span>
              </div>
            </div>

            <div className="hero-preview" aria-label="Interface preview">
              <div className="preview-frame">
                <div className="preview-bar">
                  <div className="preview-dots"><i /><i /><i /></div>
                  <span className="preview-title">vok.ai / workspace</span>
                  <span className="tag" style={{ marginLeft: "auto", height: 19, fontSize: 9.5 }}>interface preview</span>
                </div>
                <div className="preview-body">
                  <div className="preview-side">
                    <span className="on"><Icon name="chat" size={11} /> Chat</span>
                    <span><Icon name="code" size={11} /> Code</span>
                    <span><Icon name="research" size={11} /> Research</span>
                    <span><Icon name="projects" size={11} /> Projects</span>
                    <span><Icon name="memory" size={11} /> Memory</span>
                    <span><Icon name="agent" size={11} /> Agent</span>
                  </div>
                  <div className="preview-main">
                    <div className="preview-msg user">Review this Rust handler for injection and error handling.</div>
                    <div className="preview-msg bot">
                      <strong style={{ fontSize: 10.5 }}>rust-wasm · analyze_code</strong>
                      <div style={{ marginTop: 5 }}>2 high findings: SQL built by string concatenation, hardcoded key. Test skeleton generated.</div>
                    </div>
                    <div className="preview-code">
                      <b>let</b> row = db.query(format!(<span style={{ color: "#b8d98a" }}>&quot;SELECT …&quot;</span>)).unwrap();<br />
                      <span style={{ color: "#7d7768" }}>// use parameters + handle the error</span>
                    </div>
                    <div className="preview-input"><span>Message VOK.AI…</span><i /></div>
                  </div>
                </div>
              </div>
              <div className="preview-caption">
                <span>Interface preview. The live workspace is behind sign in.</span>
                <span className="mono">v0.2</span>
              </div>
            </div>
          </div>
        </section>

        <section className="section" id="capabilities">
          <div className="container">
            <div className="section-head">
              <div>
                <span className="kicker">01 — Capabilities</span>
                <h2 className="display section-title">Built for work that can be checked.</h2>
              </div>
              <p className="section-lede">
                Every capability below is implemented in this repository. Where a feature depends on a service you must connect,
                the interface says so instead of pretending it is live.
              </p>
            </div>
            <div className="grid-3">
              {FEATURES.map((f) => (
                <article className="feature" key={f.n}>
                  <span className="feature-num">{f.n}</span>
                  <h3>{f.title}</h3>
                  <p>{f.body}</p>
                  <ul>{f.points.map((p) => <li key={p}>{p}</li>)}</ul>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="section" id="engine">
          <div className="container">
            <div className="section-head">
              <div>
                <span className="kicker">02 — Engine</span>
                <h2 className="display section-title">Two engines. No invented benchmarks.</h2>
              </div>
              <p className="section-lede">
                The browser engine is a real transformer, but it is tiny and experimental. The native service runs open-weight GGUF models
                through llama.cpp. The default suggestion is Qwen3.5-4B-Instruct (Apache-2.0) for the under-5 GB target.
              </p>
            </div>
            <div className="grid-2" style={{ alignItems: "start" }}>
              <EngineDemo />
              <div className="stack">
                <div className="panel">
                  <div className="panel-head"><span className="panel-title">What runs where</span></div>
                  <dl className="kv">
                    <dt>Browser</dt><dd>Rust/WASM transformer, tools, training step, IndexedDB weights</dd>
                    <dt>Native</dt><dd>Rust <code className="mono">vokd</code> service, llama.cpp, streaming SSE, bearer token</dd>
                    <dt>Data</dt><dd>Supabase Auth + PostgreSQL with RLS; local fallback when unconfigured</dd>
                    <dt>Edge</dt><dd>Cloudflare Worker gateway, R2, KV and Queues (code included; deploy needs your account)</dd>
                  </dl>
                </div>
                <div className="panel">
                  <div className="panel-head"><span className="panel-title">Measured, not claimed</span></div>
                  <p className="small muted">
                    The Rust test suite covers security, memory, code analysis, learning, research, tools, the agent loop and the inference client.
                    Benchmarks run only against the backend that actually ran. The offline helper scores zero on the micro-suite by design.
                  </p>
                  <p className="hint" style={{ marginTop: 8 }}>Run <code className="mono">vokd bench</code> and <code className="mono">vokd info</code> to see real numbers on your machine.</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="section" id="architecture">
          <div className="container">
            <div className="section-head">
              <div>
                <span className="kicker">03 — Architecture</span>
                <h2 className="display section-title">Modular by design.</h2>
              </div>
              <p className="section-lede">
                Supabase PostgreSQL is the single source of truth for application data. Cloudflare handles edge requests, uploads and jobs.
                The inference service runs separately because a multi-gigabyte model does not belong in a normal Worker or serverless function.
              </p>
            </div>
            <div className="arch">
              {ARCH.map((c) => (
                <div className="arch-col" key={c.title}>
                  <h4>{c.title}</h4>
                  {c.lines.map((l) => <p key={l}>{l}</p>)}
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="section" id="limits">
          <div className="container">
            <div className="section-head">
              <div>
                <span className="kicker">04 — Limits</span>
                <h2 className="display section-title">What this build does not claim.</h2>
              </div>
              <p className="section-lede">Trust comes from clear boundaries. These are deliberate, documented limits.</p>
            </div>
            <div className="grid-2">
              <div className="panel">
                <div className="panel-head"><span className="panel-title">Honest boundaries</span></div>
                <div className="checklist">
                  <div className="check"><i className="warn">!</i><span>It does not match Claude Sonnet or Opus. No independent benchmark supports that claim.</span></div>
                  <div className="check"><i className="warn">!</i><span>Free infrastructure is not free AI inference. A 4B model needs your own CPU or GPU and RAM.</span></div>
                  <div className="check"><i className="warn">!</i><span>Internet access is not training. Knowledge is stored with provenance and retrieval, not silently written into weights.</span></div>
                  <div className="check"><i className="warn">!</i><span>Generated code is never executed on the production server. Tools are sandboxed and shell execution is disabled.</span></div>
                </div>
              </div>
              <div className="panel">
                <div className="panel-head"><span className="panel-title">Free-tier reality</span></div>
                <p className="small muted">
                  Supabase Free: 500 MB database, 1 GB storage, 5 GB egress, 50k MAU, two active projects. Cloudflare Workers Free: 100k requests/day and 10 ms CPU.
                  R2 Free: 10 GB-month. These limits are real; the app keeps headroom and does not upgrade plans automatically.
                </p>
                <p className="hint" style={{ marginTop: 10 }}>Verify current limits in the official Supabase and Cloudflare documentation before launch.</p>
              </div>
            </div>
          </div>
        </section>

        <section className="cta-band">
          <div className="container cta-inner">
            <div>
              <span className="kicker">Start</span>
              <h2 className="display" style={{ marginTop: 10 }}>A workspace that tells you the truth.</h2>
              <p>Create an account, run the engine, inspect the code. Built by Azan Hussain.</p>
            </div>
            <div className="row wrap">
              <a className="btn btn-accent btn-lg" href="/signup">Create account <Icon name="arrow" size={16} /></a>
              <a className="btn btn-lg" href="/login">Sign in</a>
            </div>
          </div>
        </section>
      </main>

      <footer className="site-footer">
        <div className="container footer-inner">
          <div className="row wrap">
            <Brand />
            <span>Built by Azan Hussain · © 2026 VOK.AI</span>
          </div>
          <nav className="footer-links" aria-label="Footer">
            <a href="https://github.com/AzanChishiya/vok-ai" target="_blank" rel="noreferrer noopener">GitHub</a>
            <a href="#engine">Engine</a>
            <a href="#limits">Limits</a>
            <a href="/login">Sign in</a>
          </nav>
        </div>
      </footer>
    </>
  );
}
