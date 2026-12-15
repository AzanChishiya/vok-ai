"use client";

import { useEffect, useState } from "react";
import { getSession } from "@/lib/auth";
import { buildBrief, fetchSource, makeDoc } from "@/lib/research";
import { useAppData } from "@/lib/store";
import type { KnowledgeDoc, Session } from "@/lib/types";
import { copyText, formatDate, truncate, uid } from "@/lib/utils";
import { Icon, Markdown, useToast } from "./ui";

export default function ResearchWorkspace() {
  const [session, setSession] = useState<Session | null>(null);
  useEffect(() => {
    setSession(getSession());
  }, []);
  const { data, update } = useAppData(session?.id || "anon");
  const { push } = useToast();
  const [question, setQuestion] = useState("How do I add row level security to a Supabase table?");
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [pasted, setPasted] = useState("");
  const [license, setLicense] = useState("");
  const [busy, setBusy] = useState(false);
  const [brief, setBrief] = useState("");

  function saveDoc(doc: KnowledgeDoc) {
    update((d) => ({ ...d, knowledge: [doc, ...d.knowledge].slice(0, 200) }));
  }

  async function addFromUrl() {
    if (!url.trim()) return;
    setBusy(true);
    try {
      const src = await fetchSource(url.trim());
      const doc = makeDoc(src, license);
      saveDoc(doc);
      push(`Added ${truncate(doc.title, 50)}`);
      setUrl("");
      setLicense("");
    } catch (e) {
      push(e instanceof Error ? e.message : "Fetch failed", "error");
    } finally {
      setBusy(false);
    }
  }

  function addPasted() {
    if (!pasted.trim()) return;
    const doc = makeDoc({ url: url.trim() || "https://local.paste/note", title: title.trim() || "Pasted note", text: pasted, contentType: "text/plain" }, license);
    saveDoc(doc);
    setPasted("");
    setTitle("");
    push("Source saved with provenance");
  }

  function generate() {
    setBrief(buildBrief(question, data.knowledge));
  }

  function toggleApproved(id: string) {
    update((d) => ({ ...d, knowledge: d.knowledge.map((k) => (k.id === id ? { ...k, approved: !k.approved } : k)) }));
  }

  function remove(id: string) {
    update((d) => ({ ...d, knowledge: d.knowledge.filter((k) => k.id !== id) }));
  }

  return (
    <div className="workspace-pad">
      <div className="workspace-head">
        <div>
          <h1 className="display workspace-title">Research</h1>
          <p className="workspace-lede">Collect sources with provenance, rank them, and build an extractive brief with citations. Nothing is trained silently.</p>
        </div>
        <span className="tag">{data.knowledge.length} sources</span>
      </div>

      <div className="grid-2" style={{ alignItems: "start" }}>
        <div className="stack">
          <div className="panel">
            <div className="panel-head"><span className="panel-title">Add a source</span></div>
            <div className="stack" style={{ gap: 10 }}>
              <div className="field">
                <label className="label" htmlFor="src-url">URL</label>
                <div className="row">
                  <input id="src-url" className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/article" />
                  <button type="button" className="btn btn-accent btn-sm" onClick={addFromUrl} disabled={busy || !url.trim()}>
                    {busy ? <span className="spinner" /> : <Icon name="download" size={13} />} Fetch
                  </button>
                </div>
                <span className="hint">Server-side fetch. Localhost and private IPs are blocked. Max 256 KB.</span>
              </div>
              <div className="field">
                <label className="label" htmlFor="src-license">Declared licence (optional)</label>
                <input id="src-license" className="input" value={license} onChange={(e) => setLicense(e.target.value)} placeholder="MIT, Apache-2.0, CC-BY-4.0…" />
              </div>
              <div className="divider" />
              <div className="field">
                <label className="label" htmlFor="src-title">Or paste text</label>
                <input id="src-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title" />
                <textarea className="textarea" value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder="Paste notes, docs or a transcript…" style={{ minHeight: 110 }} />
                <button type="button" className="btn btn-sm" onClick={addPasted} disabled={!pasted.trim()}>Save pasted source</button>
              </div>
            </div>
          </div>

          <div className="panel">
            <div className="panel-head"><span className="panel-title">Question</span></div>
            <textarea className="textarea" value={question} onChange={(e) => setQuestion(e.target.value)} style={{ minHeight: 80 }} aria-label="Research question" />
            <div className="row" style={{ marginTop: 10 }}>
              <button type="button" className="btn btn-primary btn-sm" onClick={generate} disabled={!data.knowledge.length}>
                <Icon name="spark" size={13} /> Build brief
              </button>
              {brief && <button type="button" className="btn btn-ghost btn-sm" onClick={() => copyText(brief).then((ok) => push(ok ? "Copied brief" : "Copy failed", ok ? "info" : "error"))}><Icon name="copy" size={12} /> Copy</button>}
            </div>
            <p className="hint" style={{ marginTop: 8 }}>Ranking is keyword overlap over saved text. It is not a web-wide search and it does not invent facts.</p>
          </div>
        </div>

        <div className="stack">
          <div className="panel">
            <div className="panel-head"><span className="panel-title">Brief</span>{brief && <span className="tag tag-accent">extractive</span>}</div>
            {brief ? <Markdown text={brief} /> : <div className="empty">Add sources, then build a cited brief.</div>}
          </div>

          <div className="panel">
            <div className="panel-head"><span className="panel-title">Sources</span><span className="tiny muted">provenance kept</span></div>
            {data.knowledge.length === 0 ? (
              <div className="empty">No sources yet.</div>
            ) : (
              <div className="list">
                {data.knowledge.map((k) => (
                  <div className="list-item" key={k.id}>
                    <div className="row-between">
                      <strong style={{ fontSize: 13 }}>{k.title}</strong>
                      <span className={`tag ${k.license === "permissive" ? "tag-ok" : k.license === "restricted" ? "tag-danger" : k.license === "copyleft" ? "tag-warn" : ""}`}>{k.license}</span>
                    </div>
                    <a href={k.url} target="_blank" rel="noreferrer noopener" className="small" style={{ color: "var(--accent)", wordBreak: "break-all" }}>{k.url}</a>
                    <div className="row wrap" style={{ gap: 6 }}>
                      <span className="tiny muted">{formatDate(k.fetchedAt)}</span>
                      {k.flags.length > 0 && <span className="tag tag-danger">injection flags: {k.flags.join(", ")}</span>}
                      <span className={`tag ${k.approved ? "tag-ok" : ""}`}>{k.approved ? "approved for training" : "not approved"}</span>
                    </div>
                    <div className="row" style={{ gap: 6 }}>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => toggleApproved(k.id)}>{k.approved ? "Unapprove" : "Approve"}</button>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => remove(k.id)}><Icon name="trash" size={12} /> Delete</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <p className="hint" style={{ marginTop: 10 }}>Approval requires a permissive/copyleft licence and no injection flags. Approval stores knowledge for retrieval; it does not change model weights.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
