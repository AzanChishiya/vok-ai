"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { isCloudAuth, signIn, signUp } from "@/lib/auth";
import { Brand, ThemeToggle } from "./ui";

export default function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const cloud = isCloudAuth();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (mode === "signup" && password !== confirm) {
      setError("Passwords do not match.");
      return;
    }
    setLoading(true);
    try {
      if (mode === "signup") await signUp(username, password);
      else await signIn(username, password);
      router.push("/app");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="auth-wrap">
      <main className="auth-main">
        <div className="auth-card">
          <div className="row-between">
            <Brand />
            <ThemeToggle />
          </div>
          <div>
            <p className="kicker">{mode === "signup" ? "Create account" : "Welcome back"}</p>
            <h1 className="display auth-title">{mode === "signup" ? "Start with VOK.AI." : "Sign in to VOK.AI."}</h1>
            <p className="muted small" style={{ marginTop: 8 }}>
              {cloud ? "Cloud accounts use Supabase Auth. Your data is protected by row level security." : "Local device mode: the account and data stay in this browser. Configure Supabase for cloud sync."}
            </p>
          </div>
          <form onSubmit={submit} className="stack" style={{ gap: 14 }}>
            <div className="field">
              <label className="label" htmlFor="username">Username</label>
              <input id="username" className="input" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="azan_hussain" autoComplete="username" autoCapitalize="none" spellCheck={false} required />
              <span className="hint">3–24 characters. Letters, numbers, underscore.</span>
            </div>
            <div className="field">
              <label className="label" htmlFor="password">Password</label>
              <input id="password" className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 8 characters" autoComplete={mode === "signup" ? "new-password" : "current-password"} required />
            </div>
            {mode === "signup" && (
              <div className="field">
                <label className="label" htmlFor="confirm">Confirm password</label>
                <input id="confirm" className="input" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" required />
              </div>
            )}
            {error && <p className="error-text" role="alert">{error}</p>}
            <button className="btn btn-accent btn-lg btn-block" disabled={loading} type="submit">
              {loading ? <span className="spinner" /> : null}
              {loading ? "Working…" : mode === "signup" ? "Create account" : "Sign in"}
            </button>
          </form>
          <p className="auth-switch">
            {mode === "signup" ? (
              <>Already have an account? <a href="/login">Sign in</a></>
            ) : (
              <>New to VOK.AI? <a href="/signup">Create an account</a></>
            )}
          </p>
          <p className="auth-note">
            {cloud
              ? "Passwords are handled by Supabase Auth. VOK.AI never stores your password in plain text."
              : "Local mode hashes your password with PBKDF2-SHA256 (210,000 iterations) in this browser. It is not synced. For real accounts, set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY."}
          </p>
        </div>
      </main>
      <aside className="auth-aside">
        <Brand />
        <div>
          <p className="auth-quote">“An independent AI workspace for code, research and design — built in Rust, honest about its limits.”</p>
          <p className="muted small" style={{ marginTop: 14 }}>Built by Azan Hussain.</p>
        </div>
        <ul className="auth-points">
          <li>Rust engine in the browser, plus an optional native inference service.</li>
          <li>Conversations, projects, memory and agent runs you can inspect and delete.</li>
          <li>No paid AI provider keys. No silent training on your private data.</li>
        </ul>
      </aside>
    </div>
  );
}
