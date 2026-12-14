"use client";
import { useEffect, useRef, useState } from "react";
import { vokGenerate, vokTrain, vokAnalyzeCode, vokDesignReview } from "@/lib/vok";
import { supabase } from "@/lib/supabase";

type Msg = { role: "user" | "assistant"; text: string };

export default function Chat({ username }: { username: string }) {
  const [msgs, setMsgs] = useState<Msg[]>([
    { role: "assistant", text: "I am vok.ai, built by Azan Hussain. I run on Rust (WASM) and learn continuously from our chats. Ask me to code, reverse-engineer, or design." },
  ]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [learnUrl, setLearnUrl] = useState("");
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [msgs]);

  async function send() {
    const text = input.trim();
    if (!text || busy) return;
    setInput("");
    setMsgs((m) => [...m, { role: "user", text }]);
    setBusy(true);
    try {
      let reply = "";
      const lower = text.toLowerCase();
      if (lower.startsWith("/analyze")) {
        const code = text.slice(8).trim();
        reply = await vokAnalyzeCode(code || text);
      } else if (lower.startsWith("/design")) {
        reply = await vokDesignReview(text.slice(7).trim());
      } else {
        const ctx = msgs.slice(-6).map((m) => `${m.role}: ${m.text}`).join("\n");
        const prompt = `${ctx}\nuser: ${text}\nassistant:`;
        reply = await vokGenerate(prompt, 120, 0.8);
        if (!reply.trim()) reply = "(model produced empty output; continuing to learn...)";
      }
      setMsgs((m) => [...m, { role: "assistant", text: reply }]);
      const trainText = `user: ${text}\nassistant: ${reply}`;
      vokTrain(trainText, 0.002).catch(() => {});
      if (supabase) {
        supabase.from("vok_conversations").insert({ username, role_user: text, role_assistant: reply }).then(() => {});
      }
    } catch (e: any) {
      setMsgs((m) => [...m, { role: "assistant", text: `Error: ${e?.message || e}` }]);
    } finally {
      setBusy(false);
    }
  }

  async function learnFromUrl() {
    if (!learnUrl.trim()) return;
    setBusy(true);
    try {
      const res = await fetch(learnUrl);
      const txt = await res.text();
      const { vokTrain: vt, loadVok } = await import("@/lib/vok");
      const loss = await vt(txt.slice(0, 20000), 0.001);
      const m = await loadVok();
      m.ingest_github(txt.slice(0, 20000));
      setMsgs((m2) => [...m2, { role: "assistant", text: `Learned from URL (loss ${loss.toFixed(4)}). Memory updated.` }]);
      setLearnUrl("");
    } catch (e: any) {
      setMsgs((m2) => [...m2, { role: "assistant", text: `Learn failed: ${e?.message || e}` }]);
    } finally {
      setBusy(false);
    }
  }

  async function learnFromGithub() {
    const repo = prompt("GitHub repo (owner/name):");
    if (!repo) return;
    setBusy(true);
    try {
      const r = await fetch(`https://api.github.com/repos/${repo}/contents/`);
      const j = await r.json();
      let text = `Repository: ${repo}\n`;
      if (Array.isArray(j)) {
        for (const f of j.slice(0, 20)) {
          if (f.type === "file" && (f.name.endsWith(".rs") || f.name.endsWith(".ts") || f.name.endsWith(".js") || f.name.endsWith(".py") || f.name.endsWith(".md"))) {
            try {
              const fr = await fetch(f.download_url);
              const ft = await fr.text();
              text += `\n--- ${f.name} ---\n${ft.slice(0, 4000)}\n`;
            } catch {}
          }
        }
      }
      const m = await (await import("@/lib/vok")).loadVok();
      m.ingest_github(text.slice(0, 40000));
      setMsgs((m2) => [...m2, { role: "assistant", text: `Ingested GitHub repo ${repo}. Memory updated.` }]);
    } catch (e: any) {
      setMsgs((m2) => [...m2, { role: "assistant", text: `GitHub ingest failed: ${e?.message || e}` }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col h-screen bg-neutral-950 text-neutral-100">
      <header className="border-b border-neutral-800 px-4 py-3 flex items-center justify-between">
        <div>
          <span className="font-bold text-lg">vok.ai</span>
          <span className="text-neutral-500 text-sm ml-2">by Azan Hussain · Rust/WASM · continuous learning</span>
        </div>
        <div className="text-xs text-neutral-500">user: {username}</div>
      </header>
      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {msgs.map((m, i) => (
          <div key={i} className={`max-w-3xl ${m.role === "user" ? "ml-auto" : ""}`}>
            <div className={`rounded-lg px-3 py-2 text-sm whitespace-pre-wrap ${m.role === "user" ? "bg-indigo-600" : "bg-neutral-800"}`}>
              {m.text}
            </div>
          </div>
        ))}
        <div ref={endRef} />
      </div>
      <div className="border-t border-neutral-800 p-3 space-y-2">
        <div className="flex gap-2">
          <input value={learnUrl} onChange={(e) => setLearnUrl(e.target.value)} placeholder="Learn from URL (paste link)" className="flex-1 px-3 py-1.5 rounded bg-neutral-800 border border-neutral-700 text-sm" />
          <button onClick={learnFromUrl} disabled={busy} className="px-3 py-1.5 rounded bg-neutral-700 text-sm">Learn URL</button>
          <button onClick={learnFromGithub} disabled={busy} className="px-3 py-1.5 rounded bg-neutral-700 text-sm">Learn GitHub</button>
        </div>
        <div className="flex gap-2">
          <textarea value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }} placeholder="Message vok.ai... (Enter to send, Shift+Enter newline). Commands: /analyze <code>, /design <desc>" className="flex-1 px-3 py-2 rounded bg-neutral-800 border border-neutral-700 text-sm resize-none" rows={2} />
          <button onClick={send} disabled={busy} className="px-4 py-2 rounded bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50">
            {busy ? "..." : "Send"}
          </button>
        </div>
      </div>
    </div>
  );
}