"use client";

import { useEffect, useRef, useState } from "react";
import { getSession } from "@/lib/auth";
import { appendCloudMessage, cloudEnabled, createCloudConversation, loadCloudConversations } from "@/lib/cloud";
import { checkEngine, streamRemote } from "@/lib/engine";
import { recordUsage, useAppData } from "@/lib/store";
import type { Conversation, EngineHealth, MemoryItem, Msg, Session } from "@/lib/types";
import { estimateTokens, formatDate, truncate, uid } from "@/lib/utils";
import { cleanTinyOutput, localModelInfo, restoreWeights, saveWeights, vokAnalyzeCode, vokDesignReview, vokGenerate, vokPlan, vokTrain } from "@/lib/vok";
import { Icon, Markdown, useToast } from "./ui";

const SUGGESTIONS = [
  { title: "Review this Rust function", body: "Paste code in Code, or ask: /analyze fn main() { ... }", prompt: "/analyze fn main() { let x = read().unwrap(); println!(\"{}\", x); }" },
  { title: "Plan a coding task", body: "Get a bounded plan with tools and checks.", prompt: "/plan coding Add pagination to the conversations API with tests" },
  { title: "Critique a design brief", body: "Find gaps in accessibility and hierarchy.", prompt: "/design A landing page for a Rust developer tool, light theme, one primary action" },
  { title: "Ask about the engine", body: "Understand what runs where, honestly.", prompt: "What model runs in this browser, and what are its limits?" },
];

function reveal(text: string, onChunk: (s: string) => void): Promise<void> {
  return new Promise((resolve) => {
    let i = 0;
    const step = Math.max(2, Math.round(text.length / 90));
    const timer = setInterval(() => {
      i += step;
      onChunk(text.slice(0, i));
      if (i >= text.length) {
        clearInterval(timer);
        resolve();
      }
    }, 14);
  });
}

export default function Chat() {
  const { push } = useToast();
  const [session, setSession] = useState<Session | null>(null);
  useEffect(() => {
    setSession(getSession());
  }, []);
  const { data, update, ready } = useAppData(session?.id || "anon");
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [streamText, setStreamText] = useState("");
  const [engineLabel, setEngineLabel] = useState("");
  const [health, setHealth] = useState<EngineHealth | null>(null);
  const [attach, setAttach] = useState<{ name: string; text: string } | null>(null);
  const [loss, setLoss] = useState<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const cloudLoaded = useRef(false);

  const conversation = data.conversations.find((c) => c.id === data.activeConversationId);
  const messages = conversation?.messages || [];

  useEffect(() => {
    checkEngine().then(setHealth);
    if (session) restoreWeights(session.id);
  }, [session]);

  useEffect(() => {
    if (!session || !cloudEnabled() || session.mode !== "supabase" || cloudLoaded.current) return;
    cloudLoaded.current = true;
    loadCloudConversations(session.id).then((cloud) => {
      if (!cloud.length) return;
      update((d) => {
        const map = new Map(d.conversations.map((c) => [c.id, c]));
        for (const c of cloud) if (!map.has(c.id)) map.set(c.id, c);
        return { ...d, conversations: Array.from(map.values()).sort((a, b) => b.updatedAt - a.updatedAt) };
      });
    });
  }, [session, update]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, streamText]);

  function addMemory(text: string) {
    const item: MemoryItem = {
      id: uid("mem"),
      kind: "conversation",
      text: truncate(text, 1200),
      tags: ["chat"],
      importance: 3,
      source: "chat",
      createdAt: Date.now(),
      updatedAt: Date.now(),
      pinned: false,
    };
    update((d) => ({ ...d, memories: [item, ...d.memories] }));
    push("Saved to memory");
  }

  async function send() {
    const text = input.trim();
    if (!text || busy || !session) return;
    setInput("");
    setBusy(true);
    setStreamText("");
    setLoss(null);

    const userMsg: Msg = { id: uid("msg"), role: "user", text, createdAt: Date.now() };
    let conv: Conversation = conversation || {
      id: uid("conv"),
      title: truncate(text.replace(/^\/\w+\s*/, ""), 52) || "New conversation",
      createdAt: Date.now(),
      updatedAt: Date.now(),
      messages: [],
    };
    const isNew = !conversation;
    const history = [...conv.messages, userMsg];
    const updated: Conversation = { ...conv, messages: history, updatedAt: Date.now() };
    update((d) => ({
      ...d,
      conversations: [updated, ...d.conversations.filter((c) => c.id !== updated.id)],
      activeConversationId: updated.id,
    }));
    if (cloudEnabled() && session.mode === "supabase") {
      if (isNew) await createCloudConversation(session.id, updated.id, updated.title);
      await appendCloudMessage(session.id, updated.id, userMsg);
    }

    try {
      let reply = "";
      let engine = "rust-wasm";
      const lower = text.toLowerCase();
      const attachment = attach ? `\n\nAttached file ${attach.name}:\n${attach.text.slice(0, 12000)}` : "";

      if (lower.startsWith("/help")) {
        reply = "Commands:\n- `/analyze <code>` — static code review (Rust/WASM tool)\n- `/design <brief>` — design gap review\n- `/plan <specialist> <task>` — bounded agent plan\n- `/help` — this list\n\nEverything else goes to the selected engine. The local engine is a tiny experimental model; connect the Rust service for open-weight quality.";
        engine = "tools";
      } else if (lower.startsWith("/analyze")) {
        reply = await vokAnalyzeCode(text.slice(8).trim() || text);
        engine = "rust-wasm · analyze_code";
      } else if (lower.startsWith("/design")) {
        reply = await vokDesignReview(text.slice(7).trim() || text);
        engine = "rust-wasm · design_review";
      } else if (lower.startsWith("/plan")) {
        const rest = text.slice(5).trim();
        const [spec, ...taskParts] = rest.split(/\s+/);
        const plan = await vokPlan(spec || "coding", taskParts.join(" ") || rest);
        reply = plan.length
          ? `Plan for **${spec || "coding"}**:\n${plan.map((s, i) => `${i + 1}. ${s.title}${s.detail || ""}${s.tool ? ` \`${s.tool}\`` : ""}`).join("\n")}\n\nRun it in Agent to execute the tools and record approvals.`
          : "Could not build a plan for that task.";
        engine = "rust-wasm · plan_task";
      } else if (lower.includes("model") && (lower.includes("browser") || lower.includes("engine") || lower.includes("limit"))) {
        const info = await localModelInfo();
        const h = health;
        reply = [
          "Browser engine (Rust/WASM):",
          info ? `- ${info.params.toLocaleString()} parameters, ${info.layers} layers, d_model ${info.d_model}, vocab ${info.vocab}, context ${info.max_seq} tokens` : "- (loading model info…)",
          `- Runtime: ${info?.runtime ?? "wasm"}`,
          "- It is a tiny experimental transformer. Its output is often unreadable; it is not a real assistant.",
          "",
          "Native service (vokd):",
          h?.configured ? `- Connected: ${h.backend || "vokd"} · ${h.model || "open-weight"}` : "- Not configured. Set VOK_INFERENCE_URL and VOK_INFERENCE_TOKEN to run open-weight GGUF models.",
          "",
          "Limits: 128-token context in the browser, no reliable reasoning, output-head-only training, weights saved in IndexedDB. Connect the native service for real answers.",
        ].join("\n");
        engine = "info";
      } else if (data.settings.useRemote && health?.configured) {
        abortRef.current = new AbortController();
        const remote = await streamRemote(history, (t) => setStreamText((prev) => prev + t), {
          signal: abortRef.current.signal,
          maxTokens: 700,
        });
        reply = remote.text.trim() || "(The service returned an empty reply.)";
        engine = `${remote.backend} · ${remote.model}`;
      } else {
        const trimmedQ = text.trim();
        const normQ = trimmedQ.toLowerCase().replace(/[?!.,]+$/g, "").trim().replace(/\s+/g, " ");
        const isConversational =
          normQ.length < 4 ||
          /^(hi|hello|hey|yo|sup|thanks|thank you|thx|help|capabilities|about|greetings)\b/i.test(normQ) ||
          /\b(who (are|r|is) (u|you|ya)|what (are|r|is) (u|you)|your name|what can you do|how do you work|who (made|built|created) you)\b/i.test(normQ) ||
          /^(who|what)\s+(are|r|is|do)\s+(u|you)\b/i.test(normQ);

        if (isConversational) {
          reply = [
            "Hello! I am VOK.AI, an independent AI workspace built by Azan Hussain.",
            "",
            "What I can do right now (no native language model is connected):",
            "- Search connected knowledge sources (Wikipedia, arXiv, GitHub, Stack Overflow, and more) for factual questions.",
            "- Analyze, plan, and review code and design via /analyze, /plan, /design.",
            "- Save notes to memory and track usage.",
            "",
            "For real language-model answers, connect a native engine:",
            "1. Run vokd with a GGUF model (see docs/ENGINE.md), or point VOK_INFERENCE_URL and VOK_INFERENCE_TOKEN at one.",
            "2. Or set a free provider key (GROQ_API_KEY, GEMINI_API_KEY, OPENROUTER_API_KEY, etc.) on the server.",
            "",
            "The tiny in-browser model is intentionally not used for chat, because its output is unreadable. Ask a factual question and I will search the sources.",
          ].join("\n");
          engine = "info";
        } else {
          // No remote language model available: answer from the connected knowledge sources instead of the tiny model.
          let foundSources = false;
          try {
            setStreamText("Searching connected sources…");
            const res = await fetch("/api/research/search", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ query: text, limit: 5 }),
            });
            if (res.ok) {
              const json = (await res.json()) as { results?: Array<{ title?: string; snippet?: string; url?: string; source?: string; sourceLabel?: string }> };
              const results = Array.isArray(json.results) ? json.results.slice(0, 5) : [];
              if (results.length) {
                const lines: string[] = [
                  "I do not have a language model running right now, so here are the closest results from the connected sources:",
                  "",
                ];
                for (const r of results) {
                  lines.push(`- ${r.title || "Untitled"}${r.sourceLabel || r.source ? ` (${r.sourceLabel || r.source})` : ""}`);
                  if (r.snippet) lines.push(`  ${r.snippet}`);
                  if (r.url) lines.push(`  ${r.url}`);
                }
                lines.push("", "Connect a native engine (vokd) for full answers.");
                reply = lines.join("\n");
                engine = "research · sources";
                foundSources = true;
              }
            }
          } catch {
            // Fall through to the honest message below.
          }
          if (!foundSources) {
            reply = [
              "I do not have a language model or matching sources for that question right now.",
              "",
              "Try one of these:",
              "- Ask a factual question (e.g. \"What is Rust ownership?\").",
              "- Use /analyze, /plan, or /design for code and design help.",
              "- Connect a native engine (vokd) or set a free provider key for full answers.",
            ].join("\n");
            engine = "info";
          }
        }
      }

      const assistantMsg: Msg = { id: uid("msg"), role: "assistant", text: reply, createdAt: Date.now(), engine };
      update((d) => ({
        ...d,
        conversations: d.conversations.map((c) => (c.id === updated.id ? { ...c, messages: [...c.messages, assistantMsg], updatedAt: Date.now() } : c)),
      }));
      if (cloudEnabled() && session.mode === "supabase") await appendCloudMessage(session.id, updated.id, assistantMsg);

      let trained = false;
      if (data.settings.training) {
        try {
          const l = await vokTrain(`user: ${text}\nassistant: ${reply}`, 0.002);
          setLoss(l);
          trained = true;
          await saveWeights(session.id);
        } catch {
          // Training is best-effort; the reply is already saved.
        }
      }
      update((d) => recordUsage(d, estimateTokens(text + reply), trained));
      if (data.settings.autoMemory) addMemory(reply);
      setEngineLabel(engine);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Generation failed.";
      const assistantMsg: Msg = { id: uid("msg"), role: "assistant", text: `Engine error: ${msg}`, createdAt: Date.now(), engine: "error" };
      update((d) => ({
        ...d,
        conversations: d.conversations.map((c) => (c.id === updated.id ? { ...c, messages: [...c.messages, assistantMsg] } : c)),
      }));
      push(msg, "error");
    } finally {
      setBusy(false);
      setStreamText("");
      setAttach(null);
      abortRef.current = null;
    }
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    if (file.size > 200_000) {
      push("File is larger than 200 KB. Attach a smaller text file.", "error");
      return;
    }
    const text = await file.text();
    setAttach({ name: file.name, text });
    push(`Attached ${file.name}`);
  }

  if (!ready) return <div className="workspace-pad"><span className="muted small">Loading workspace…</span></div>;

  return (
    <div className="chat-wrap">
      <div className="chat-scroll">
        <div className="chat-inner">
          {!conversation && (
            <div className="chat-empty">
              <span className="tag tag-accent"><i className="dot" /> {health?.configured ? "Rust service connected" : "Local Rust/WASM engine"}</span>
              <h1 className="display" style={{ marginTop: 16 }}>What should we build?</h1>
              <p>
                VOK.AI runs a Rust engine in your browser and can connect to a native open-weight service. It is honest about limits:
                the local model is tiny and experimental. Use it for tools, plans and experiments; connect the service for real language quality.
              </p>
              <div className="suggestions">
                {SUGGESTIONS.map((s) => (
                  <button key={s.title} type="button" className="suggestion" onClick={() => { setInput(s.prompt); requestAnimationFrame(() => { const ta = document.querySelector('textarea[aria-label="Message"]') as HTMLTextAreaElement | null; ta?.focus(); ta?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }); }}>
                    <strong>{s.title}</strong>
                    <span>{s.body}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((m) => (
            <article key={m.id} className={`msg msg-${m.role}`}>
              <div className="msg-head">
                <span>{m.role === "user" ? session?.username || "you" : "vok.ai"}</span>
                <span>·</span>
                <span>{formatDate(m.createdAt)}</span>
                {m.engine && <span className="tag" style={{ height: 19, fontSize: 10 }}>{m.engine}</span>}
              </div>
              <div className="msg-body">{m.role === "assistant" ? <Markdown text={m.text} /> : m.text}</div>
              {m.role === "assistant" && (
                <div className="msg-actions">
                  <button type="button" className="btn btn-ghost" onClick={() => addMemory(m.text)}><Icon name="pin" size={12} /> Save to memory</button>
                  <button type="button" className="btn btn-ghost" onClick={() => navigator.clipboard.writeText(m.text).then(() => push("Copied reply"))}><Icon name="copy" size={12} /> Copy</button>
                </div>
              )}
            </article>
          ))}

          {busy && (
            <article className="msg msg-assistant">
              <div className="msg-head"><span>vok.ai</span><span>·</span><span className="typing"><i /><i /><i /></span></div>
              <div className="msg-body">
                {streamText ? <Markdown text={streamText} /> : <span className="muted small">Running the Rust engine…</span>}
              </div>
            </article>
          )}
          {loss !== null && !busy && (
            <p className="tiny muted" style={{ textAlign: "center" }}>Training step complete · loss {loss.toFixed(4)} · weights saved on this device</p>
          )}
          <div ref={endRef} />
        </div>
      </div>

      <div className="composer-wrap">
        <div className="composer">
          <div className="engine-line">
            <span className={`tag ${health?.configured ? "tag-ok" : ""}`} style={{ height: 20, fontSize: 10.5 }}>
              <i className="dot" /> {health?.configured ? `${health.backend || "vokd"} · ${health.model || "open-weight"}` : "local tiny model"}
            </span>
            {engineLabel && <span className="mono" style={{ fontSize: 10.5 }}>last: {engineLabel}</span>}
            {attach && (
              <span className="tag tag-accent" style={{ height: 20, fontSize: 10.5 }}>
                <Icon name="file" size={10} /> {attach.name}
                <button type="button" onClick={() => setAttach(null)} aria-label="Remove attachment" style={{ border: 0, background: "transparent", color: "inherit", padding: 0, display: "grid" }}><Icon name="close" size={10} /></button>
              </span>
            )}
            <span style={{ marginLeft: "auto" }} className="composer-hint">/analyze · /design · /plan · /help</span>
          </div>
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
            placeholder="Message VOK.AI. Enter to send, Shift+Enter for a new line."
            aria-label="Message"
            rows={2}
          />
          <div className="composer-bar">
            <div className="composer-tools">
              <input ref={fileRef} type="file" accept=".txt,.md,.rs,.ts,.tsx,.js,.jsx,.py,.json,.sql,.toml,.css,.html,.yml,.yaml" hidden onChange={(e) => onFile(e.target.files?.[0])} />
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => fileRef.current?.click()} title="Attach a text file">
                <Icon name="file" size={14} /> Attach
              </button>
              {busy && health?.configured && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => abortRef.current?.abort()}>
                  <Icon name="stop" size={13} /> Stop
                </button>
              )}
              <span className="composer-hint">{data.settings.training ? "training on" : "training off"} · {data.settings.useRemote ? "service preferred" : "local only"}</span>
            </div>
            <button type="button" className="send-btn" onClick={send} disabled={busy || !input.trim()} aria-label="Send message">
              <Icon name="send" size={16} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
