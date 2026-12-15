"use client";

import { useEffect, useState } from "react";
import { getSession } from "@/lib/auth";
import { useAppData } from "@/lib/store";
import type { Project, Session } from "@/lib/types";
import { formatDate, uid } from "@/lib/utils";
import { Icon, useToast } from "./ui";

export default function ProjectsWorkspace() {
  const [session, setSession] = useState<Session | null>(null);
  useEffect(() => {
    setSession(getSession());
  }, []);
  const { data, update } = useAppData(session?.id || "anon");
  const { push } = useToast();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [repo, setRepo] = useState("");

  function create(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    const project: Project = { id: uid("proj"), name: name.trim(), description: description.trim(), repo: repo.trim() || undefined, createdAt: Date.now() };
    update((d) => ({ ...d, projects: [project, ...d.projects], activeProjectId: project.id }));
    setName("");
    setDescription("");
    setRepo("");
    push("Project created");
  }

  function remove(id: string) {
    update((d) => ({ ...d, projects: d.projects.filter((p) => p.id !== id), activeProjectId: d.activeProjectId === id ? undefined : d.activeProjectId }));
    push("Project deleted");
  }

  return (
    <div className="workspace-pad">
      <div className="workspace-head">
        <div>
          <h1 className="display workspace-title">Projects</h1>
          <p className="workspace-lede">Group context for a codebase or a piece of work. The active project appears in the top bar and in workspaces.</p>
        </div>
        <span className="tag">{data.projects.length} projects</span>
      </div>

      <div className="grid-2" style={{ alignItems: "start" }}>
        <form className="panel stack" onSubmit={create}>
          <div className="panel-head"><span className="panel-title">New project</span></div>
          <div className="field">
            <label className="label" htmlFor="p-name">Name</label>
            <input id="p-name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="VOK.AI platform" required />
          </div>
          <div className="field">
            <label className="label" htmlFor="p-desc">Description</label>
            <textarea id="p-desc" className="textarea" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What are we building? Constraints, stack, goals." style={{ minHeight: 90 }} />
          </div>
          <div className="field">
            <label className="label" htmlFor="p-repo">Repository (optional)</label>
            <input id="p-repo" className="input" value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="https://github.com/owner/repo" />
            <span className="hint">Stored as a link. No token is stored in the browser.</span>
          </div>
          <button className="btn btn-accent" type="submit"><Icon name="plus" size={14} /> Create project</button>
        </form>

        <div className="stack">
          {data.projects.length === 0 ? (
            <div className="empty">No projects yet. Create one to group your work.</div>
          ) : (
            data.projects.map((p) => {
              const active = data.activeProjectId === p.id;
              return (
                <div className="panel" key={p.id}>
                  <div className="row-between">
                    <div>
                      <div className="row" style={{ gap: 8 }}>
                        <strong>{p.name}</strong>
                        {active && <span className="tag tag-accent">active</span>}
                      </div>
                      <p className="small muted" style={{ marginTop: 4 }}>{p.description || "No description."}</p>
                    </div>
                    <span className="tiny muted">{formatDate(p.createdAt)}</span>
                  </div>
                  {p.repo && <a className="small" href={p.repo} target="_blank" rel="noreferrer noopener" style={{ color: "var(--accent)", wordBreak: "break-all", display: "inline-block", marginTop: 8 }}>{p.repo}</a>}
                  <div className="row" style={{ marginTop: 12, gap: 6 }}>
                    <button type="button" className="btn btn-sm" onClick={() => update((d) => ({ ...d, activeProjectId: active ? undefined : p.id }))}>{active ? "Deactivate" : "Set active"}</button>
                    <a className="btn btn-sm" href="/app">Open chat</a>
                    <button type="button" className="btn btn-danger btn-sm" onClick={() => remove(p.id)}><Icon name="trash" size={12} /> Delete</button>
                  </div>
                </div>
              );
            })
          )}
          <div className="panel">
            <div className="panel-head"><span className="panel-title">Context</span></div>
            <p className="small muted">
              Conversations: {data.conversations.length} · Memories: {data.memories.length} · Knowledge: {data.knowledge.length} · Agent runs: {data.runs.length}
            </p>
            <p className="hint" style={{ marginTop: 8 }}>Project records are local to this device in this build. The Supabase schema includes a projects table for cloud sync.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
