"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { copyText } from "@/lib/utils";

/* ---------------- icons ---------------- */
const PATHS: Record<string, ReactNode> = {
  chat: <path d="M4 5.5h16v10H9l-5 4v-14Z" />,
  code: <><path d="m9 8-4 4 4 4" /><path d="m15 8 4 4-4 4" /></>,
  research: <><circle cx="11" cy="11" r="6" /><path d="m20 20-4.2-4.2" /></>,
  projects: <><path d="M3 7h7l2 2h9v10H3V7Z" /></>,
  memory: <><path d="M12 3v18" /><path d="M5 7h14M5 12h14M5 17h14" /></>,
  agent: <><rect x="5" y="7" width="14" height="11" rx="2" /><path d="M12 3v4M9 12h.01M15 12h.01M9 16h6" /></>,
  models: <><path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z" /><path d="M12 12 4 7.5M12 12l8-4.5M12 12v9" /></>,
  usage: <><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></>,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M19.1 4.9 17 7M7 17l-2.1 2.1" /></>,
  security: <><path d="M12 3 5 6v6c0 4 3 7 7 9 4-2 7-5 7-9V6l-7-3Z" /><path d="m9 12 2 2 4-4" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  send: <path d="M4 12 20 4l-4 16-4-6-8-2Z" />,
  copy: <><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5h10" /></>,
  check: <path d="m5 12 5 5L20 7" />,
  trash: <><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" /></>,
  pin: <path d="M9 4h6l-1 6 4 3v2H6v-2l4-3-1-6Z" />,
  download: <><path d="M12 3v12M7 11l5 5 5-5" /><path d="M4 21h16" /></>,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9 6.3 6.3M17.7 17.7l1.4 1.4M19.1 4.9 17.7 6.3M6.3 17.7 4.9 19.1" /></>,
  moon: <path d="M20 14.5A8 8 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5Z" />,
  arrow: <path d="M5 12h14M13 6l6 6-6 6" />,
  external: <><path d="M14 4h6v6" /><path d="M20 4 10 14" /><path d="M18 14v6H4V6h6" /></>,
  logout: <><path d="M10 4H4v16h6" /><path d="M14 8l4 4-4 4M8 12h10" /></>,
  search: <><circle cx="11" cy="11" r="6" /><path d="m20 20-4.2-4.2" /></>,
  play: <path d="M7 4v16l13-8L7 4Z" />,
  stop: <rect x="6" y="6" width="12" height="12" rx="2" />,
  alert: <><path d="M12 3 2 21h20L12 3Z" /><path d="M12 9v5M12 17h.01" /></>,
  spark: <path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18" />,
  file: <><path d="M6 3h8l4 4v14H6V3Z" /><path d="M14 3v4h4" /></>,
  refresh: <><path d="M20 12a8 8 0 1 1-2.3-5.7" /><path d="M20 4v5h-5" /></>,
  key: <><circle cx="8" cy="15" r="4" /><path d="m11 12 9-9M17 6l3 3M14 9l2 2" /></>,
};

export function Icon({ name, size = 16, className }: { name: keyof typeof PATHS | string; size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      {PATHS[name] || PATHS.spark}
    </svg>
  );
}

/* ---------------- brand ---------------- */
export function Brand({ href = "/" }: { href?: string }) {
  return (
    <a href={href} className="brand" aria-label="VOK.AI home">
      <span className="brand-mark" aria-hidden="true">V</span>
      <span className="brand-word">VOK<span>.AI</span></span>
    </a>
  );
}

/* ---------------- theme ---------------- */
export function applyTheme(theme: "light" | "dark" | "system") {
  const dark = theme === "dark" || (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  localStorage.setItem("vok:theme", theme);
}

export function ThemeToggle() {
  const [theme, setTheme] = useState<"light" | "dark">("light");
  useEffect(() => {
    const dark = document.documentElement.dataset.theme === "dark";
    setTheme(dark ? "dark" : "light");
  }, []);
  function toggle() {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    applyTheme(next);
  }
  return (
    <button type="button" className="theme-toggle" onClick={toggle} aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`} title="Toggle theme">
      <Icon name={theme === "dark" ? "sun" : "moon"} size={15} />
    </button>
  );
}

/* ---------------- toast ---------------- */
type Toast = { id: number; message: string; kind: "info" | "error" };
const ToastCtx = createContext<{ push: (message: string, kind?: "info" | "error") => void }>({ push: () => {} });

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const counter = useRef(0);
  const push = useCallback((message: string, kind: "info" | "error" = "info") => {
    const id = ++counter.current;
    setItems((prev) => [...prev, { id, message, kind }]);
    setTimeout(() => setItems((prev) => prev.filter((t) => t.id !== id)), 3800);
  }, []);
  const value = useMemo(() => ({ push }), [push]);
  return (
    <ToastCtx.Provider value={value}>
      {children}
      <div className="toast-stack" role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`toast ${t.kind === "error" ? "error" : ""}`}>{t.message}</div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export function useToast() {
  return useContext(ToastCtx);
}

/* ---------------- code + markdown ---------------- */
const KEYWORDS = /\b(fn|let|mut|pub|struct|enum|impl|use|mod|return|if|else|match|for|while|loop|const|async|await|function|export|import|from|class|extends|new|type|interface|def|self|None|True|False|try|except|with|as|in|of|var|void|int|string|bool|true|false|null|SELECT|FROM|WHERE|INSERT|UPDATE|DELETE|CREATE|TABLE|POLICY|USING)\b/g;

function highlight(code: string): ReactNode[] {
  const out: ReactNode[] = [];
  const pattern = /(\/\/[^\n]*|#[^\n]*|\/\*[\s\S]*?\*\/)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)|\b(\d+(?:\.\d+)?)\b/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let key = 0;
  const pushPlain = (text: string) => {
    let l = 0;
    let km: RegExpExecArray | null;
    KEYWORDS.lastIndex = 0;
    while ((km = KEYWORDS.exec(text))) {
      if (km.index > l) out.push(text.slice(l, km.index));
      out.push(<span key={`k${key++}`} className="tok-kw">{km[0]}</span>);
      l = km.index + km[0].length;
    }
    if (l < text.length) out.push(text.slice(l));
  };
  while ((m = pattern.exec(code))) {
    if (m.index > last) pushPlain(code.slice(last, m.index));
    if (m[1]) out.push(<span key={`c${key++}`} className="tok-com">{m[1]}</span>);
    else if (m[2]) out.push(<span key={`s${key++}`} className="tok-str">{m[2]}</span>);
    else if (m[3]) out.push(<span key={`n${key++}`} className="tok-num">{m[3]}</span>);
    last = m.index + m[0].length;
  }
  if (last < code.length) pushPlain(code.slice(last));
  return out;
}

export function CodeBlock({ code, lang }: { code: string; lang?: string }) {
  const { push } = useToast();
  return (
    <div className="codeblock">
      <div className="codeblock-head">
        <span>{lang || "code"}</span>
        <button
          type="button"
          className="copy"
          onClick={async () => {
            const ok = await copyText(code);
            push(ok ? "Copied code" : "Copy failed", ok ? "info" : "error");
          }}
        >
          copy
        </button>
      </div>
      <pre><code>{highlight(code)}</code></pre>
    </div>
  );
}

function inline(text: string, keyBase: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g);
  return parts.filter(Boolean).map((p, i) => {
    const key = `${keyBase}-${i}`;
    if (p.startsWith("**") && p.endsWith("**")) return <strong key={key}>{p.slice(2, -2)}</strong>;
    if (p.startsWith("`") && p.endsWith("`")) return <code key={key} className="inline">{p.slice(1, -1)}</code>;
    const link = p.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (link) return <a key={key} href={link[2]} target="_blank" rel="noreferrer noopener">{link[1]}</a>;
    return <span key={key}>{p}</span>;
  });
}

export function Markdown({ text }: { text: string }) {
  const blocks = text.split(/```/);
  return (
    <div className="md">
      {blocks.map((block, i) => {
        if (i % 2 === 1) {
          const nl = block.indexOf("\n");
          const lang = nl > 0 ? block.slice(0, nl).trim() : "";
          const code = nl > 0 ? block.slice(nl + 1) : block;
          return <CodeBlock key={i} code={code.replace(/\n$/, "")} lang={lang} />;
        }
        const lines = block.split("\n");
        const nodes: ReactNode[] = [];
        let list: string[] = [];
        const flush = () => {
          if (!list.length) return;
          nodes.push(<ul key={`ul-${nodes.length}`}>{list.map((li, j) => <li key={j}>{inline(li, `li-${nodes.length}-${j}`)}</li>)}</ul>);
          list = [];
        };
        lines.forEach((raw, j) => {
          const line = raw.trimEnd();
          if (/^\s*[-*]\s+/.test(line)) {
            list.push(line.replace(/^\s*[-*]\s+/, ""));
            return;
          }
          flush();
          if (!line.trim()) return;
          if (line.startsWith("### ")) nodes.push(<h3 key={j}>{inline(line.slice(4), `h-${j}`)}</h3>);
          else if (line.startsWith("## ")) nodes.push(<h3 key={j}>{inline(line.slice(3), `h-${j}`)}</h3>);
          else if (line.startsWith("# ")) nodes.push(<h3 key={j}>{inline(line.slice(2), `h-${j}`)}</h3>);
          else nodes.push(<p key={j}>{inline(line, `p-${j}`)}</p>);
        });
        flush();
        return <div key={i}>{nodes}</div>;
      })}
    </div>
  );
}
