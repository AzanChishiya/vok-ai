"use client";

import { useEffect, useState } from "react";
import { getSession } from "@/lib/auth";
import type { Session } from "@/lib/types";
import { dataSize, useAppData } from "@/lib/store";
import { formatBytes, todayKey } from "@/lib/utils";
import { Icon, useToast } from "./ui";

const QUOTAS = [
  { service: "Supabase Free", limit: "500 MB database · 1 GB storage · 5 GB egress · 50k MAU · 2 active projects", note: "Projects pause after 1 week of inactivity. No backups on Free." },
  { service: "Cloudflare Workers Free", limit: "100,000 requests/day · 10 ms CPU per request · 128 MB memory", note: "Not a place to run a multi-GB model." },
  { service: "Cloudflare R2 Free", limit: "10 GB-month storage · 1M Class A · 10M Class B · free egress", note: "Use for uploads, archives and model files where allowed." },
  { service: "Cloudflare KV Free", limit: "100k reads/day · 1k writes/day · 1 GB stored", note: "Cache and rate-limit support only, not the primary database." },
  { service: "Cloudflare Queues Free", limit: "10,000 operations/day · 24 h retention", note: "Background jobs with retries." },
];

export default function UsageWorkspace() {
  const [session, setSession] = useState<Session | null>(null);
  useEffect(() => {
    setSession(getSession());
  }, []);
  const { data, update } = useAppData(session?.id || "anon");
  const { push } = useToast();
  const size = typeof window !== "undefined" ? dataSize(session?.id || "anon") : 0;
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (6 - i));
    const key = d.toISOString().slice(0, 10);
    return { key, label: d.toLocaleDateString([], { weekday: "short" }), ...(data.usage.days[key] || { requests: 0, tokens: 0 }) };
  });
  const max = Math.max(1, ...days.map((d) => d.requests));
  const today = data.usage.days[todayKey()] || { requests: 0, tokens: 0 };
  const storagePct = Math.min(100, Math.round((size / (5 * 1024 * 1024)) * 100));

  return (
    <div className="workspace-pad">
      <div className="workspace-head">
        <div>
          <h1 className="display workspace-title">Usage</h1>
          <p className="workspace-lede">Counters are local to this browser. They measure your activity, not provider billing. Free-tier limits below come from official docs.</p>
        </div>
        <button type="button" className="btn btn-sm" onClick={() => { update((d) => ({ ...d, usage: { requests: 0, tokens: 0, trainSteps: 0, days: {} } })); push("Local usage reset"); }}>
          <Icon name="refresh" size={13} /> Reset counters
        </button>
      </div>

      <div className="stat-grid" style={{ marginBottom: 18 }}>
        <div className="stat"><b>{today.requests}</b><span>requests today</span></div>
        <div className="stat"><b>{data.usage.requests}</b><span>requests total</span></div>
        <div className="stat"><b>{data.usage.tokens.toLocaleString()}</b><span>tokens (estimated)</span></div>
        <div className="stat"><b>{data.usage.trainSteps}</b><span>training steps</span></div>
      </div>

      <div className="grid-2" style={{ alignItems: "start" }}>
        <div className="panel">
          <div className="panel-head"><span className="panel-title">Last 7 days</span><span className="tiny muted">requests</span></div>
          <div style={{ display: "flex", alignItems: "flex-end", gap: 10, height: 150, padding: "10px 4px 0" }}>
            {days.map((d) => (
              <div key={d.key} style={{ flex: 1, display: "grid", gap: 6, justifyItems: "center", alignContent: "end", height: "100%" }}>
                <span className="tiny muted">{d.requests || ""}</span>
                <div style={{ width: "100%", maxWidth: 34, height: `${Math.max(4, (d.requests / max) * 100)}%`, background: d.key === todayKey() ? "var(--accent)" : "var(--line-strong)", borderRadius: "4px 4px 2px 2px" }} />
                <span className="tiny muted">{d.label}</span>
              </div>
            ))}
          </div>
          <div className="divider" style={{ margin: "14px 0" }} />
          <div className="row-between">
            <span className="small">Local storage used</span>
            <span className="small mono">{formatBytes(size)} / ~5 MB</span>
          </div>
          <div style={{ height: 6, background: "var(--bg-sunken)", borderRadius: 99, marginTop: 8, overflow: "hidden" }}>
            <div style={{ width: `${storagePct}%`, height: "100%", background: storagePct > 80 ? "var(--danger)" : "var(--accent)" }} />
          </div>
          {storagePct > 80 && <p className="error-text" style={{ marginTop: 6 }}>Local storage is above 80%. Export and delete old conversations.</p>}
          <p className="hint" style={{ marginTop: 10 }}>Weights are stored in IndexedDB and are not counted here. Model weights stay on this device.</p>
        </div>

        <div className="panel">
          <div className="panel-head"><span className="panel-title">Free-tier reference</span><span className="tiny muted">official docs</span></div>
          <div className="list">
            {QUOTAS.map((q) => (
              <div className="list-item" key={q.service}>
                <strong style={{ fontSize: 13 }}>{q.service}</strong>
                <span className="small">{q.limit}</span>
                <span className="tiny muted">{q.note}</span>
              </div>
            ))}
          </div>
          <p className="hint" style={{ marginTop: 10 }}>
            Keep 15–20% headroom. VOK.AI does not upgrade paid plans automatically. Verify current limits at supabase.com/pricing and developers.cloudflare.com before launch.
          </p>
        </div>
      </div>
    </div>
  );
}
