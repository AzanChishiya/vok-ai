"use client";

import { useEffect, useMemo, useState } from "react";
import { getSession } from "@/lib/auth";
import { useAppData } from "@/lib/store";
import type { MemoryItem, MemoryKind, Session } from "@/lib/types";
import { downloadJSON, formatDate, truncate, uid } from "@/lib/utils";
import { Icon, useToast } from "./ui";

const KINDS: MemoryKind[] = ["preference", "project", "fact", "task", "document", "conversation"];

export default function MemoryWorkspace() {
  const [session, setSession] = useState<Session | null>(null);
  useEffect(() => {
    setSession(getSession());
  }, []);
  const { data, update } = useAppData(session?.id || "anon");
  const { push } = useToast();
  const [kind, setKind] = useState<MemoryKind>("fact");
  const [text, setText] = useState("");
  const [importance, setImportance] = useState(3);
  const [tags, setTags] = useState("");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [editText, setEditText] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return data.memories.filter((m) => !q || m.text.toLowerCase().includes(q) || m.tags.some((t) => t.includes(q)));
  }, [data.memories, query]);

  function add(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    const item: MemoryItem = {
      id: uid("mem"),
      kind,
      text: text.trim(),
      tags: tags.split(",").map((t) => t.trim()).filter(Boolean),
      importance,
      source: "manual",
      createdAt: Date.now(),
      updatedAt: Date.now(),
      pinned: false,
    };
    update((d) => ({ ...d, memories: [item, ...d.memories] }));
    setText("");
    setTags("");
    push("Memory saved");
  }

  function saveEdit(id: string) {
    update((d) => ({ ...d, memories: d.memories.map((m) => (m.id === id ? { ...m, text: editText.trim(), updatedAt: Date.now() } : m)) }));
    setEditing(null);
    push("Memory updated");
  }

  function remove(id: string) {
    update((d) => ({ ...d, memories: d.memories.filter((m) => m.id !== id) }));
    push("Memory deleted");
  }

  function clearAll() {
    if (!window.confirm("Delete all memories on this device? This cannot be undone.")) return;
    update((d) => ({ ...d, memories: [] }));
    push("All memories deleted");
  }

  return (
    <div className="workspace-pad">
      <div className="workspace-head">
        <div>
          <h1 className="display workspace-title">Memory</h1>
          <p className="workspace-lede">You control what VOK.AI remembers. Auto-save is off by default. Every item can be edited, pinned or deleted.</p>
        </div>
        <div className="row">
          <button type="button" className="btn btn-sm" onClick={() => downloadJSON("vok-memory.json", { memories: data.memories, knowledge: data.knowledge })}><Icon name="download" size={13} /> Export</button>
          <button type="button" className="btn btn-danger btn-sm" onClick={clearAll} disabled={!data.memories.length}>Clear all</button>
        </div>
      </div>

      <div className="stat-grid" style={{ marginBottom: 18 }}>
        <div className="stat"><b>{data.memories.length}</b><span>memories</span></div>
        <div className="stat"><b>{data.memories.filter((m) => m.pinned).length}</b><span>pinned</span></div>
        <div className="stat"><b>{data.knowledge.length}</b><span>knowledge docs</span></div>
        <div className="stat"><b>{data.knowledge.filter((k) => k.approved).length}</b><span>approved for retrieval</span></div>
      </div>

      <div className="grid-2" style={{ alignItems: "start" }}>
        <form className="panel stack" onSubmit={add}>
          <div className="panel-head"><span className="panel-title">Add memory</span></div>
          <div className="field">
            <label className="label" htmlFor="m-kind">Kind</label>
            <select id="m-kind" className="select" value={kind} onChange={(e) => setKind(e.target.value as MemoryKind)}>
              {KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
            </select>
          </div>
          <div className="field">
            <label className="label" htmlFor="m-text">What should VOK.AI remember?</label>
            <textarea id="m-text" className="textarea" value={text} onChange={(e) => setText(e.target.value)} placeholder="The API uses cursor pagination with a 50 row limit." required />
          </div>
          <div className="field">
            <label className="label" htmlFor="m-tags">Tags (comma separated)</label>
            <input id="m-tags" className="input" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="api, pagination" />
          </div>
          <div className="field">
            <label className="label" htmlFor="m-imp">Importance: {importance}/5</label>
            <input id="m-imp" type="range" min={1} max={5} value={importance} onChange={(e) => setImportance(Number(e.target.value))} />
          </div>
          <button className="btn btn-accent" type="submit"><Icon name="plus" size={14} /> Save memory</button>
          <p className="hint">Private content is never used as public training data. Knowledge approval is separate from model weights.</p>
        </form>

        <div className="stack">
          <div className="panel">
            <div className="panel-head">
              <span className="panel-title">Stored memories</span>
              <input className="input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Filter…" aria-label="Filter memories" style={{ width: 160, height: 30, fontSize: 12 }} />
            </div>
            {filtered.length === 0 ? (
              <div className="empty">No memories match. Add one, or save a chat reply to memory.</div>
            ) : (
              <div className="list">
                {filtered.map((m) => (
                  <div className="list-item" key={m.id}>
                    <div className="row-between">
                      <div className="row" style={{ gap: 6 }}>
                        <span className="tag">{m.kind}</span>
                        <span className="tiny muted">importance {m.importance}/5</span>
                        {m.pinned && <span className="tag tag-accent">pinned</span>}
                      </div>
                      <span className="tiny muted">{formatDate(m.updatedAt)}</span>
                    </div>
                    {editing === m.id ? (
                      <div className="stack" style={{ gap: 6 }}>
                        <textarea className="textarea" value={editText} onChange={(e) => setEditText(e.target.value)} style={{ minHeight: 70 }} />
                        <div className="row">
                          <button type="button" className="btn btn-sm btn-primary" onClick={() => saveEdit(m.id)}>Save</button>
                          <button type="button" className="btn btn-sm" onClick={() => setEditing(null)}>Cancel</button>
                        </div>
                      </div>
                    ) : (
                      <p className="small" style={{ whiteSpace: "pre-wrap" }}>{truncate(m.text, 600)}</p>
                    )}
                    <div className="row wrap" style={{ gap: 6 }}>
                      {m.tags.map((t) => <span className="tag" key={t}>{t}</span>)}
                      {m.source && <span className="tiny muted">source: {m.source}</span>}
                    </div>
                    <div className="row" style={{ gap: 4 }}>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setEditing(m.id); setEditText(m.text); }}>Edit</button>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => update((d) => ({ ...d, memories: d.memories.map((x) => (x.id === m.id ? { ...x, pinned: !x.pinned } : x)) }))}>
                        <Icon name="pin" size={12} /> {m.pinned ? "Unpin" : "Pin"}
                      </button>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => remove(m.id)}><Icon name="trash" size={12} /> Delete</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="panel">
            <div className="panel-head"><span className="panel-title">Knowledge</span><span className="tiny muted">from Research</span></div>
            {data.knowledge.length === 0 ? (
              <div className="empty">No knowledge documents. Add sources in Research.</div>
            ) : (
              <div className="list">
                {data.knowledge.map((k) => (
                  <div className="list-item" key={k.id}>
                    <div className="row-between">
                      <strong style={{ fontSize: 13 }}>{k.title}</strong>
                      <span className={`tag ${k.approved ? "tag-ok" : ""}`}>{k.approved ? "approved" : "not approved"}</span>
                    </div>
                    <span className="tiny muted" style={{ wordBreak: "break-all" }}>{k.url}</span>
                    <div className="row">
                      <span className="tag">{k.license}</span>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => update((d) => ({ ...d, knowledge: d.knowledge.filter((x) => x.id !== k.id) }))}><Icon name="trash" size={12} /> Delete</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
