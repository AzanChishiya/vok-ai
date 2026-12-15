"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { changePassword, clearSession, getSession, isCloudAuth } from "@/lib/auth";
import { checkEngine } from "@/lib/engine";
import { useAppData } from "@/lib/store";
import type { EngineHealth, Session } from "@/lib/types";
import { formatDate } from "@/lib/utils";
import { Icon, useToast } from "./ui";

export default function SecurityWorkspace() {
  const router = useRouter();
  const [session, setSession] = useState<Session | null>(null);
  useEffect(() => {
    setSession(getSession());
  }, []);
  const { data } = useAppData(session?.id || "anon");
  const { push } = useToast();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  const [engine, setEngine] = useState<EngineHealth | null>(null);

  useEffect(() => {
    checkEngine().then(setEngine);
  }, []);

  async function updatePassword(e: React.FormEvent) {
    e.preventDefault();
    if (!session) return;
    setBusy(true);
    try {
      await changePassword(session.username, current, next);
      setCurrent("");
      setNext("");
      push("Password updated");
    } catch (err) {
      push(err instanceof Error ? err.message : "Password change failed", "error");
    } finally {
      setBusy(false);
    }
  }

  const checks = [
    { label: "HTTPS in production (Vercel)", ok: true, note: "Vercel serves production over TLS." },
    { label: "Passwords never stored in plain text", ok: true, note: isCloudAuth() ? "Supabase Auth hashes credentials." : "PBKDF2-SHA256, 210k iterations, random salt." },
    { label: "Service-role key absent from the browser", ok: true, note: "Only NEXT_PUBLIC_SUPABASE_URL and the anon key are exposed." },
    { label: "Row level security migration included", ok: true, note: "supabase/migrations/0001_vok.sql. Run it in your project." },
    { label: "Inference service requires a bearer token", ok: Boolean(engine?.configured), note: "vokd refuses to start without a token of 16+ characters." },
    { label: "Rate limiting on the inference API", ok: Boolean(engine?.configured), note: "60 requests/minute per vokd process." },
    { label: "Tool sandbox blocks path traversal", ok: true, note: "Rust safe_join + tests; shell execution disabled." },
    { label: "Sensitive actions need approval", ok: true, note: "deploy, push and publish are blocked by policy." },
    { label: "Untrusted content is flagged", ok: true, note: "Injection patterns are detected and wrapped as data." },
  ];

  return (
    <div className="workspace-pad">
      <div className="workspace-head">
        <div>
          <h1 className="display workspace-title">Security</h1>
          <p className="workspace-lede">Session controls, password change and the protections this build actually implements. Items marked “not connected” are not claimed as active.</p>
        </div>
        <span className={`tag ${session?.mode === "supabase" ? "tag-ok" : "tag-warn"}`}>{session?.mode === "supabase" ? "cloud auth" : "local auth"}</span>
      </div>

      <div className="grid-2" style={{ alignItems: "start" }}>
        <div className="stack">
          <div className="panel">
            <div className="panel-head"><span className="panel-title">Session</span></div>
            <dl className="kv">
              <dt>User</dt><dd>{session?.username}</dd>
              <dt>Mode</dt><dd>{session?.mode === "supabase" ? "Supabase Auth (cloud)" : "Local device (PBKDF2)"}</dd>
              <dt>Expires</dt><dd>{session ? new Date(session.expiresAt).toLocaleString() : "—"}</dd>
              <dt>Inference</dt><dd>{engine?.configured ? `${engine.backend || "vokd"} · token required` : "Not connected"}</dd>
            </dl>
            <button type="button" className="btn btn-sm" style={{ marginTop: 12 }} onClick={() => { clearSession(); router.replace("/login"); }}>
              <Icon name="logout" size={13} /> End session
            </button>
          </div>

          <form className="panel stack" onSubmit={updatePassword}>
            <div className="panel-head"><span className="panel-title">Change password</span></div>
            <div className="field">
              <label className="label" htmlFor="s-current">Current password</label>
              <input id="s-current" className="input" type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" required />
            </div>
            <div className="field">
              <label className="label" htmlFor="s-next">New password</label>
              <input id="s-next" className="input" type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" minLength={8} required />
            </div>
            <button className="btn btn-accent" type="submit" disabled={busy}>{busy ? <span className="spinner" /> : <Icon name="key" size={14} />} Update password</button>
            <p className="hint">{isCloudAuth() ? "Handled by Supabase Auth." : "Re-hashes locally with a new random salt."}</p>
          </form>
        </div>

        <div className="stack">
          <div className="panel">
            <div className="panel-head"><span className="panel-title">Protections</span><span className="tiny muted">{checks.filter((c) => c.ok).length}/{checks.length} active</span></div>
            <div className="checklist">
              {checks.map((c) => (
                <div className="check" key={c.label}>
                  <i className={c.ok ? "ok" : "warn"}>{c.ok ? "✓" : "!"}</i>
                  <span><strong style={{ fontWeight: 500 }}>{c.label}</strong><br /><span className="tiny muted">{c.note}</span></span>
                </div>
              ))}
            </div>
          </div>

          <div className="panel">
            <div className="panel-head"><span className="panel-title">Audit log</span><span className="tiny muted">local</span></div>
            {data.audit.length === 0 ? (
              <div className="empty">No security events recorded yet.</div>
            ) : (
              <div className="list">
                {data.audit.slice(0, 12).map((a) => (
                  <div className="list-item" key={a.id}>
                    <div className="row-between"><strong style={{ fontSize: 12.5 }}>{a.action}</strong><span className="tiny muted">{formatDate(a.at)}</span></div>
                    <span className="small muted">{a.detail}</span>
                  </div>
                ))}
              </div>
            )}
            <p className="hint" style={{ marginTop: 10 }}>Audit events are stored locally. Server-side audit rows are defined in the Supabase schema.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
