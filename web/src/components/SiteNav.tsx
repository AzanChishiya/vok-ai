"use client";

import { useState } from "react";
import { Brand, Icon, ThemeToggle } from "./ui";

const LINKS = [
  { href: "#capabilities", label: "Capabilities" },
  { href: "#engine", label: "Engine" },
  { href: "#architecture", label: "Architecture" },
  { href: "#limits", label: "Limits" },
];

export default function SiteNav() {
  const [open, setOpen] = useState(false);
  return (
    <header className="site-header">
      <div className="container site-header-inner">
        <Brand />
        <nav className={`site-nav ${open ? "open" : ""}`} aria-label="Main">
          {LINKS.map((l) => (
            <a key={l.href} href={l.href} onClick={() => setOpen(false)}>{l.label}</a>
          ))}
        </nav>
        <div className="site-actions">
          <ThemeToggle />
          <a className="btn btn-sm" href="/login">Sign in</a>
          <a className="btn btn-primary btn-sm" href="/signup">Open VOK.AI <Icon name="arrow" size={14} /></a>
          <button type="button" className="btn btn-ghost btn-sm menu-btn" onClick={() => setOpen((v) => !v)} aria-label="Toggle menu" aria-expanded={open}>
            <Icon name={open ? "close" : "menu"} />
          </button>
        </div>
      </div>
    </header>
  );
}
