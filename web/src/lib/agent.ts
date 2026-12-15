"use client";

import type { AgentRun, AgentStep } from "./types";
import { uid } from "./utils";
import { vokAnalyzeCode, vokDesignReview, vokPlan } from "./vok";

export const SPECIALISTS = [
  "coding",
  "debugging",
  "research",
  "architecture",
  "database",
  "security",
  "testing",
  "documentation",
  "design",
  "deployment",
] as const;

export type Specialist = (typeof SPECIALISTS)[number];

/** Safe arithmetic evaluator (no eval). */
export function calc(expr: string): number {
  const tokens = expr.replace(/\s+/g, "").split("");
  let pos = 0;
  const peek = () => tokens[pos];
  function atom(): number {
    if (peek() === "(") {
      pos++;
      const v = sum();
      if (peek() !== ")") throw new Error("missing )");
      pos++;
      return v;
    }
    if (peek() === "-") {
      pos++;
      return -atom();
    }
    let s = "";
    while (pos < tokens.length && /[0-9.]/.test(tokens[pos])) s += tokens[pos++];
    if (!s) throw new Error("expected number");
    return Number(s);
  }
  function product(): number {
    let v = atom();
    while (peek() === "*" || peek() === "/" || peek() === "%") {
      const op = tokens[pos++];
      const r = atom();
      if ((op === "/" || op === "%") && r === 0) throw new Error("division by zero");
      v = op === "*" ? v * r : op === "/" ? v / r : v % r;
    }
    return v;
  }
  function sum(): number {
    let v = product();
    while (peek() === "+" || peek() === "-") {
      const op = tokens[pos++];
      const r = product();
      v = op === "+" ? v + r : v - r;
    }
    return v;
  }
  const value = sum();
  if (pos !== tokens.length) throw new Error("unexpected input");
  if (!Number.isFinite(value)) throw new Error("not finite");
  return value;
}

export type RunOptions = {
  code?: string;
  brief?: string;
  allowSensitive?: boolean;
  onStep?: (index: number, step: AgentStep) => void;
};

/** Local agent loop: plan from the Rust/WASM core, then run the tools that exist in the browser. */
export async function runLocalAgent(specialist: Specialist, task: string, opts: RunOptions = {}): Promise<AgentRun> {
  const plan = await vokPlan(specialist, task);
  const steps: AgentStep[] = plan.map((p) => ({ title: p.title, tool: p.tool ?? null, status: "pending", requiresApproval: p.tool === "deploy" }));
  const emit = (i: number) => opts.onStep?.(i, steps[i]);

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    step.status = "running";
    emit(i);
    try {
      if (!step.tool) {
        step.status = "done";
        step.note = "Plan step recorded. No tool call needed.";
      } else if (step.tool === "design_review") {
        step.note = await vokDesignReview(opts.brief || task);
        step.status = "done";
      } else if (step.tool === "analyze_code") {
        step.note = await vokAnalyzeCode(opts.code || task);
        step.status = "done";
      } else if (step.tool === "deploy") {
        if (!opts.allowSensitive) {
          step.status = "rejected";
          step.note = "Blocked: publishing needs explicit approval. Enable “Allow sensitive steps” to record approval.";
        } else {
          step.status = "skipped";
          step.note = "Approval recorded. This browser build has no deploy tool; run the GitHub/Vercel step yourself and verify the live URL.";
        }
      } else if (step.tool === "calc") {
        const m = task.match(/[-+*/%().\d\s]{3,}/);
        step.note = m ? String(calc(m[0])) : "No arithmetic expression found.";
        step.status = "done";
      } else {
        step.status = "skipped";
        step.note = `Tool “${step.tool}” is not available in the browser build. Connect the Rust service for full tool access.`;
      }
    } catch (e) {
      step.status = "failed";
      step.note = e instanceof Error ? e.message : "tool failed";
    }
    emit(i);
  }

  const done = steps.filter((s) => s.status === "done").length;
  const rejected = steps.filter((s) => s.status === "rejected").length;
  const failed = steps.filter((s) => s.status === "failed").length;
  return {
    id: uid("run"),
    task,
    specialist,
    status: failed ? "failed" : rejected ? "awaiting_approval" : "done",
    steps,
    createdAt: Date.now(),
    summary: `${done} done, ${rejected} blocked for approval, ${failed} failed. Only steps marked done produced output.`,
  };
}
