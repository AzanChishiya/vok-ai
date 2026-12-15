"use client";

import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { clearSession, getSession } from "@/lib/auth";
import { useAppData } from "@/lib/store";
import type { EngineHealth, Session } from "@/lib/types";
import { checkEngine } from "@/lib/engine";
import { Brand, Icon, ThemeToggle, useToast } from "./ui";

const NAV = [
  { group: "Work", items: [
    { href: "/app", label: "Chat", icon: "chat" },
    { href: "/app/code", label: "Code", icon: "code" },
    { href: "/app/research", label: "Research", icon: "research" },
    { href: "/app/projects", label: "Projects", icon: "projects" },
  ]},
  { group: "System", items: [
    { href: "/app/memory", label: "Memory", icon: "memory" },
    { href: "/app/agent", label: "Agent", icon: "agent" },
    { href: "/app/models", label: "Models", icon: "models" },
    { href: "/app/usage", label: "Usage", icon: "usage" },
  ]},
  { group: "Account", items: [
    { href: "/app/settings", label: "Settings", icon: "settings" },
    { href: "/app/security", label: "Security", icon: "security" },
  ]},
];

const TITLES: Record<string, [string, string]> = {
  "/app": ["Chat", "Local-first conversation with the Rust engine"],
  "/app/code": ["Code", "Inspect, review and test real code"],
  "/app/research": ["Research", "Sources with provenance and citations"],
  "/app/projects": ["Projects", "Group conversations, memory and context"],
  "/app/memory": ["Memory", "Inspect, edit and delete what VOK.AI remembers"],
  "/app/agent": ["Agent", "Plan, run tools, approve sensitive steps"],
  "/app/models": ["Models", "Engine status and open-weight options"],
  "/app/usage": ["Usage", "Local counters and free-tier headroom"],
  "/app/settings": ["Settings", "Profile, engine and data controls"],
  "/app/security": ["Security", "Sessions, password and protections"],
};

export default function AppShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { push } = useToast();
  const [session, setSession] = useState<Session | null>(null);
  const [checked, setChecked] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [engine, setEngine] = useState<EngineHealth | null>(null);
  const { data, update } = useAppData(session?.id || "anon");

  useEffect(() => {
    const s = getSession();
    if (!s) {
      router.replace("/login");
      return;
    }
    setSession(s);
    setChecked(true);
  }, [router]);

  useEffect(() => {
    checkEngine().then(setEngine);
  }, []);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  if (!checked || !session) {
    return (
      <div style={{ minHeight: "100vh", display: "grid", placeItems: "center" }}>
        <div className="row"><span className="spinner" /> <span className="muted small">Opening workspace…</span></div>
      </div>
    );
  }

  const [title, subtitle] = TITLES[pathname] || ["Workspace", "VOK.AI"];

  function newChat() {
    update((d) => ({ ...d, activeConversationId: undefined }));
    router.push("/app");
  }

  function deleteConversation(id: string) {
    update((d) => ({
      ...d,
      conversations: d.conversations.filter((c) => c.id !== id),
      activeConversationId: d.activeConversationId === id ? undefined : d.activeConversationId,
    }));
    push("Conversation deleted");
  }

  async function logout() {
    clearSession();
    router.replace("/login");
  }

  return (
    <div className="app-shell">
      <div className={`sidebar-backdrop ${menuOpen ? "show" : ""}`} onClick={() => setMenuOpen(false)} aria-hidden="true" />
      <aside className={`sidebar ${menuOpen ? "open" : ""}`} aria-label="Workspace navigation">
        <div className="sidebar-head">
          <Brand href="/app" />
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setMenuOpen(false)} aria-label="Close menu" style={{ display: menuOpen ? "inline-flex" : "none" }}>
            <Icon name="close" />
          </button>
        </div>
        <div className="sidebar-scroll">
          <button type="button" className="btn btn-primary btn-block" onClick={newChat}>
            <Icon name="plus" size={15} /> New chat
          </button>
          {NAV.map((group) => (
            <div className="nav-group" key={group.group}>
              <div className="nav-group-label">{group.group}</div>
              {group.items.map((item) => (
                <a key={item.href} href={item.href} className={`nav-link ${pathname === item.href ? "active" : ""}`} aria-current={pathname === item.href ? "page" : undefined}>
                  <Icon name={item.icon} />
                  {item.label}
                  {item.href === "/app/memory" && data.memories.length > 0 && <span className="nav-count">{data.memories.length}</span>}
                  {item.href === "/app/agent" && data.runs.length > 0 && <span className="nav-count">{data.runs.length}</span>}
                </a>
              ))}
              {group.group === "Work" && data.conversations.length > 0 && (
                <div className="conv-list" aria-label="Recent conversations">
                  {data.conversations.slice(0, 8).map((c) => (
                    <div key={c.id} className={`conv-item ${data.activeConversationId === c.id && pathname === "/app" ? "active" : ""}`}>
                      <button
                        type="button"
                        onClick={() => {
                          update((d) => ({ ...d, activeConversationId: c.id }));
                          router.push("/app");
                        }}
                        style={{ border: 0, background: "transparent", padding: 0, textAlign: "left", flex: 1, minWidth: 0, color: "inherit", fontSize: "inherit" }}
                      >
                        <span>{c.title}</span>
                      </button>
                      <button type="button" className="conv-del" aria-label={`Delete ${c.title}`} onClick={() => deleteConversation(c.id)}>
                        <Icon name="trash" size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
        <div className="sidebar-foot">
          <div className="row" style={{ padding: "0 4px 4px" }}>
            <span className={`tag ${engine?.configured ? "tag-ok" : ""}`}>
              <i className="dot" /> {engine?.configured ? "Rust service" : "Local WASM"}
            </span>
            <span className="tiny muted" style={{ marginLeft: "auto" }}>v0.2</span>
          </div>
          <button type="button" className="user-chip" onClick={() => router.push("/app/settings")}>
            <span className="user-avatar">{session.username.slice(0, 2)}</span>
            <span className="grow" style={{ minWidth: 0 }}>
              <span style={{ display: "block", fontSize: 13, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis" }}>{session.username}</span>
              <span className="tiny muted">{session.mode === "supabase" ? "Cloud account" : "Local device"}</span>
            </span>
            <Icon name="settings" size={14} />
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={logout} style={{ justifyContent: "flex-start" }}>
            <Icon name="logout" size={14} /> Sign out
          </button>
        </div>
      </aside>

      <div className="app-main">
        <header className="topbar">
          <button type="button" className="btn btn-ghost btn-sm menu-btn" onClick={() => setMenuOpen(true)} aria-label="Open menu" style={{ display: "inline-flex" }}>
            <Icon name="menu" />
          </button>
          <div className="grow" style={{ minWidth: 0 }}>
            <div className="topbar-title">{title}</div>
            <div className="topbar-sub">{subtitle}</div>
          </div>
          <select
            className="select"
            aria-label="Active project"
            value={data.activeProjectId || ""}
            onChange={(e) => update((d) => ({ ...d, activeProjectId: e.target.value || undefined }))}
            style={{ width: "auto", maxWidth: 190, height: 34, padding: "0 30px 0 10px", fontSize: 12.5 }}
          >
            <option value="">No project</option>
            {data.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <ThemeToggle />
        </header>
        <main className="workspace">{children}</main>
      </div>
    </div>
  );
}
