"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { clearSession, deleteLocalAccount, getSession, isCloudAuth, signOut } from "@/lib/auth";
import type { Session } from "@/lib/types";
import { deleteCloudData } from "@/lib/cloud";
import { useAppData } from "@/lib/store";
import { downloadJSON } from "@/lib/utils";
import { applyTheme, Icon, useToast } from "./ui";

export default function SettingsWorkspace() {
  const router = useRouter();
  const [session, setSession] = useState<Session | null>(null);
  useEffect(() => {
    setSession(getSession());
  }, []);
  const { data, update } = useAppData(session?.id || "anon");
  const { push } = useToast();
  const [prompt, setPrompt] = useState(data.settings.systemPrompt);
  const [busy, setBusy] = useState(false);

  function setTheme(theme: "light" | "dark" | "system") {
    update((d) => ({ ...d, settings: { ...d.settings, theme } }));
    applyTheme(theme);
  }

  async function deleteAll() {
    if (!session) return;
    if (!window.confirm("Delete all VOK.AI data for this account? Conversations, memory, projects, runs and knowledge will be removed. This cannot be undone.")) return;
    setBusy(true);
    try {
      if (isCloudAuth() && session.mode === "supabase") await deleteCloudData(session.id);
      localStorage.removeItem(`vok:data:${session.id}:v2`);
      window.dispatchEvent(new CustomEvent("vok:data", { detail: session.id }));
      push("All data deleted");
    } catch (e) {
      push(e instanceof Error ? e.message : "Delete failed", "error");
    } finally {
      setBusy(false);
    }
  }

  async function removeAccount() {
    if (!session) return;
    if (!window.confirm("Delete this account and sign out? Cloud accounts must also be removed in the Supabase dashboard.")) return;
    if (session.mode === "local") {
      deleteLocalAccount(session.username);
    } else {
      await deleteAll();
      await signOut();
    }
    clearSession();
    router.replace("/signup");
  }

  return (
    <div className="workspace-pad">
      <div className="workspace-head">
        <div>
          <h1 className="display workspace-title">Settings</h1>
          <p className="workspace-lede">Profile, engine behaviour and data controls. Changes save immediately on this device.</p>
        </div>
      </div>

      <div className="grid-2" style={{ alignItems: "start" }}>
        <div className="stack">
          <div className="panel">
            <div className="panel-head"><span className="panel-title">Profile</span><span className={`tag ${session?.mode === "supabase" ? "tag-ok" : ""}`}>{session?.mode === "supabase" ? "cloud account" : "local device"}</span></div>
            <dl className="kv">
              <dt>Username</dt><dd>{session?.username}</dd>
              <dt>Account ID</dt><dd className="mono" style={{ wordBreak: "break-all", fontSize: 11.5 }}>{session?.id}</dd>
              <dt>Session expires</dt><dd>{session ? new Date(session.expiresAt).toLocaleString() : "—"}</dd>
            </dl>
            <p className="hint" style={{ marginTop: 10 }}>{isCloudAuth() ? "Supabase Auth handles credentials and sessions." : "Local mode: credentials are hashed with PBKDF2-SHA256 in this browser. Set Supabase env vars for cloud accounts."}</p>
          </div>

          <div className="panel">
            <div className="panel-head"><span className="panel-title">Appearance</span></div>
            <div className="row wrap">
              {(["light", "dark", "system"] as const).map((t) => (
                <button key={t} type="button" className={`btn btn-sm ${data.settings.theme === t ? "btn-primary" : ""}`} onClick={() => setTheme(t)}>{t}</button>
              ))}
            </div>
          </div>

          <div className="panel">
            <div className="panel-head"><span className="panel-title">Engine</span></div>
            <div className="stack" style={{ gap: 10 }}>
              <label className="check" style={{ cursor: "pointer" }}>
                <input type="checkbox" checked={data.settings.useRemote} onChange={(e) => update((d) => ({ ...d, settings: { ...d.settings, useRemote: e.target.checked } }))} />
                <span>Prefer the native Rust service when it is connected</span>
              </label>
              <label className="check" style={{ cursor: "pointer" }}>
                <input type="checkbox" checked={data.settings.streaming} onChange={(e) => update((d) => ({ ...d, settings: { ...d.settings, streaming: e.target.checked } }))} />
                <span>Reveal local replies progressively (visual streaming)</span>
              </label>
              <label className="check" style={{ cursor: "pointer" }}>
                <input type="checkbox" checked={data.settings.training} onChange={(e) => update((d) => ({ ...d, settings: { ...d.settings, training: e.target.checked } }))} />
                <span>Train the tiny local model on each exchange (weights stay on this device)</span>
              </label>
              <label className="check" style={{ cursor: "pointer" }}>
                <input type="checkbox" checked={data.settings.autoMemory} onChange={(e) => update((d) => ({ ...d, settings: { ...d.settings, autoMemory: e.target.checked } }))} />
                <span>Automatically save assistant replies to memory (off by default)</span>
              </label>
            </div>
          </div>

          <div className="panel">
            <div className="panel-head"><span className="panel-title">System prompt</span></div>
            <textarea className="textarea" value={prompt} onChange={(e) => setPrompt(e.target.value)} style={{ minHeight: 100 }} aria-label="System prompt" />
            <button type="button" className="btn btn-sm" style={{ marginTop: 8 }} onClick={() => { update((d) => ({ ...d, settings: { ...d.settings, systemPrompt: prompt } })); push("System prompt saved"); }}>Save prompt</button>
          </div>
        </div>

        <div className="stack">
          <div className="panel">
            <div className="panel-head"><span className="panel-title">Your data</span></div>
            <p className="small muted">Conversations {data.conversations.length} · Memories {data.memories.length} · Projects {data.projects.length} · Runs {data.runs.length} · Knowledge {data.knowledge.length}</p>
            <div className="row wrap" style={{ marginTop: 12 }}>
              <button type="button" className="btn btn-sm" onClick={() => downloadJSON(`vok-export-${session?.username || "user"}.json`, data)}><Icon name="download" size={13} /> Export all data</button>
              <button type="button" className="btn btn-danger btn-sm" onClick={deleteAll} disabled={busy}>Delete all data</button>
            </div>
            <p className="hint" style={{ marginTop: 10 }}>Export includes conversations, memory, projects, agent runs, knowledge and settings. It does not include model weights.</p>
          </div>

          <div className="panel">
            <div className="panel-head"><span className="panel-title">Account</span></div>
            <div className="row wrap">
              <button type="button" className="btn btn-sm" onClick={async () => { await signOut(); router.replace("/login"); }}><Icon name="logout" size={13} /> Sign out</button>
              <button type="button" className="btn btn-danger btn-sm" onClick={removeAccount}>Delete account</button>
            </div>
            <p className="hint" style={{ marginTop: 10 }}>
              {session?.mode === "supabase"
                ? "Deleting a Supabase Auth user needs the service role and is done in the Supabase dashboard. This button deletes your rows and signs you out."
                : "Local account deletion removes the hashed credential and all local data on this device."}
            </p>
          </div>

          <div className="panel">
            <div className="panel-head"><span className="panel-title">About</span></div>
            <p className="small muted">VOK.AI · independent AI platform. Built by Azan Hussain. Rust engine, Next.js frontend, Supabase data, optional Cloudflare edge services.</p>
            <p className="hint" style={{ marginTop: 8 }}>Version 0.2.0 · no paid AI provider APIs.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
