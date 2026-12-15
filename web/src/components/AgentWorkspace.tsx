"use client";

import { useEffect, useState } from "react";
import { getSession } from "@/lib/auth";
import { runLocalAgent, SPECIALISTS, type Specialist } from "@/lib/agent";
import { useAppData } from "@/lib/store";
import type { AgentRun, AgentStep, Session } from "@/lib/types";
import { formatDate, truncate } from "@/lib/utils";
import { Icon, useToast } from "./ui";

const STATUS_CLASS: Record<string, string> = { done: "done", failed: "failed", rejected: "rejected", skipped: "rejected", running: "", pending: "" };

export default function AgentWorkspace() {
  const [session, setSession] = useState<Session | null>(null);
  useEffect(() => {
    setSession(getSession());
  }, []);
  const { data, update } = useAppData(session?.id || "anon");
  const { push } = useToast();
  const [specialist, setSpecialist] = useState<Specialist>("coding");
  const [task, setTask] = useState("Add cursor pagination to the conversations API and cover it with tests.");
  const [code, setCode] = useState("");
  const [brief, setBrief] = useState("");
  const [allowSensitive, setAllowSensitive] = useState(false);
  const [steps, setSteps] = useState<AgentStep[]>([]);
  const [running, setRunning] = useState(false);
  const [summary, setSummary] = useState("");

  async function run() {
    if (!task.trim() || running) return;
    setRunning(true);
    setSteps([]);
    setSummary("");
    try {
      const result: AgentRun = await runLocalAgent(specialist, task.trim(), {
        code: code.trim() || undefined,
        brief: brief.trim() || undefined,
        allowSensitive,
        onStep: (i, step) => setSteps((prev) => {
          const next = [...prev];
          next[i] = { ...step };
          return next;
        }),
      });
      setSteps(result.steps);
      setSummary(result.summary);
      update((d) => ({ ...d, runs: [result, ...d.runs].slice(0, 50) }));
      push(result.status === "awaiting_approval" ? "Run finished with blocked steps" : "Agent run finished");
    } catch (e) {
      push(e instanceof Error ? e.message : "Agent failed", "error");
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="workspace-pad">
      <div className="workspace-head">
        <div>
          <h1 className="display workspace-title">Agent</h1>
          <p className="workspace-lede">One engine, specialist roles, bounded tool use. Sensitive steps are blocked unless you approve them. No step is reported as done without output.</p>
        </div>
        <span className="tag">{data.runs.length} runs</span>
      </div>

      <div className="grid-2" style={{ alignItems: "start" }}>
        <div className="panel stack">
          <div className="panel-head"><span className="panel-title">New run</span></div>
          <div className="field">
            <label className="label" htmlFor="a-spec">Specialist</label>
            <select id="a-spec" className="select" value={specialist} onChange={(e) => setSpecialist(e.target.value as Specialist)}>
              {SPECIALISTS.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <div className="field">
            <label className="label" htmlFor="a-task">Task</label>
            <textarea id="a-task" className="textarea" value={task} onChange={(e) => setTask(e.target.value)} style={{ minHeight: 90 }} />
          </div>
          <div className="field">
            <label className="label" htmlFor="a-code">Code or repository notes (optional)</label>
            <textarea id="a-code" className="textarea mono" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Paste the code the agent should inspect…" style={{ minHeight: 90, fontSize: 12 }} />
          </div>
          <div className="field">
            <label className="label" htmlFor="a-brief">Design brief (optional)</label>
            <input id="a-brief" className="input" value={brief} onChange={(e) => setBrief(e.target.value)} placeholder="Audience, goal, constraints" />
          </div>
          <label className="check" style={{ cursor: "pointer" }}>
            <input type="checkbox" checked={allowSensitive} onChange={(e) => setAllowSensitive(e.target.checked)} />
            <span>Allow sensitive steps (deploy/push). Approval is recorded; this build still does not deploy for you.</span>
          </label>
          <button type="button" className="btn btn-accent" onClick={run} disabled={running || !task.trim()}>
            {running ? <span className="spinner" /> : <Icon name="play" size={14} />} Run agent
          </button>
          <p className="hint">The plan comes from the Rust/WASM core. Tools run locally. A connected model service can add reasoning, but permissions stay in code.</p>
        </div>

        <div className="stack">
          <div className="panel">
            <div className="panel-head"><span className="panel-title">Execution log</span>{summary && <span className="tiny muted">{summary}</span>}</div>
            {steps.length === 0 ? (
              <div className="empty">No run yet. Start one to see each step, tool and result.</div>
            ) : (
              <div className="step-list">
                {steps.map((s, i) => (
                  <div className={`step ${STATUS_CLASS[s.status] || ""}`} key={`${s.title}-${i}`}>
                    <span className="step-num">{s.status === "done" ? "✓" : s.status === "failed" ? "!" : i + 1}</span>
                    <div>
                      <div className="step-title">{s.title}</div>
                      {s.tool && <div className="tiny muted mono">tool: {s.tool}{s.requiresApproval ? " · needs approval" : ""}</div>}
                      {s.note && <div className="step-note">{truncate(s.note, 900)}</div>}
                    </div>
                    <span className={`tag ${s.status === "done" ? "tag-ok" : s.status === "failed" ? "tag-danger" : s.status === "rejected" ? "tag-warn" : ""}`}>{s.status}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="panel">
            <div className="panel-head"><span className="panel-title">History</span></div>
            {data.runs.length === 0 ? (
              <div className="empty">Runs are saved here.</div>
            ) : (
              <div className="list">
                {data.runs.slice(0, 8).map((r) => (
                  <div className="list-item" key={r.id}>
                    <div className="row-between">
                      <strong style={{ fontSize: 13 }}>{truncate(r.task, 70)}</strong>
                      <span className={`tag ${r.status === "done" ? "tag-ok" : r.status === "failed" ? "tag-danger" : "tag-warn"}`}>{r.status}</span>
                    </div>
                    <span className="tiny muted">{r.specialist} · {formatDate(r.createdAt)} · {r.steps.length} steps</span>
                    <span className="small muted">{r.summary}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
