"use client";
import { useState } from "react";
import { supabase } from "@/lib/supabase";

type Props = { onAuth: (user: { id: string; username: string }) => void };

export default function Auth({ onAuth }: Props) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const u = username.trim().toLowerCase();
    if (!/^[a-z0-9_]{3,20}$/.test(u)) {
      setError("Username must be 3-20 chars: letters, numbers, underscore.");
      return;
    }
    if (password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }
    setLoading(true);
    try {
      if (supabase) {
        const email = `${u}@vok.ai`;
        if (mode === "signup") {
          const { data, error } = await supabase.auth.signUp({ email, password });
          if (error) throw error;
          const id = data.user?.id || u;
          onAuth({ id, username: u });
        } else {
          const { data, error } = await supabase.auth.signInWithPassword({ email, password });
          if (error) throw error;
          const id = data.user?.id || u;
          onAuth({ id, username: u });
        }
      } else {
        const key = `vok_user_${u}`;
        if (mode === "signup") {
          if (localStorage.getItem(key)) { throw new Error("Username taken (local)."); }
          localStorage.setItem(key, password);
        } else {
          if (localStorage.getItem(key) !== password) { throw new Error("Invalid credentials (local)."); }
        }
        onAuth({ id: u, username: u });
      }
    } catch (err: any) {
      setError(err?.message || "Auth failed.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-neutral-950 text-neutral-100 p-4">
      <form onSubmit={submit} className="w-full max-w-sm bg-neutral-900 border border-neutral-800 rounded-xl p-6 space-y-4">
        <h1 className="text-2xl font-bold">vok.ai</h1>
        <p className="text-sm text-neutral-400">By Azan Hussain. {supabase ? "Supabase auth" : "Local auth (configure Supabase for cloud)."}</p>
        <div className="flex gap-2">
          <button type="button" onClick={() => setMode("login")} className={`flex-1 py-2 rounded ${mode==="login"?"bg-white text-black":"bg-neutral-800"}`}>Login</button>
          <button type="button" onClick={() => setMode("signup")} className={`flex-1 py-2 rounded ${mode==="signup"?"bg-white text-black":"bg-neutral-800"}`}>Sign up</button>
        </div>
        <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="username" className="w-full px-3 py-2 rounded bg-neutral-800 border border-neutral-700" autoComplete="username" />
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="password" className="w-full px-3 py-2 rounded bg-neutral-800 border border-neutral-700" autoComplete={mode === "signup" ? "new-password" : "current-password"} />
        {error && <p className="text-red-400 text-sm">{error}</p>}
        <button disabled={loading} className="w-full py-2 rounded bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50">
          {loading ? "..." : mode === "signup" ? "Create account" : "Sign in"}
        </button>
      </form>
    </div>
  );
}