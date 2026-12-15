"use client";

import { useCallback, useEffect, useState } from "react";
import type { AppData, AuditEvent, Settings } from "./types";
import { todayKey, uid } from "./utils";

const VERSION = 2;

export const DEFAULT_SETTINGS: Settings = {
  theme: "system",
  defaultModel: "vok-local-tiny",
  streaming: true,
  training: true,
  autoMemory: false,
  systemPrompt: "You are VOK.AI, an independent assistant built by Azan Hussain. Be concise and honest. Say when you are unsure.",
  useRemote: true,
};

export function defaultData(): AppData {
  return {
    conversations: [],
    projects: [],
    memories: [],
    knowledge: [],
    runs: [],
    settings: { ...DEFAULT_SETTINGS },
    usage: { requests: 0, tokens: 0, trainSteps: 0, days: {} },
    audit: [],
  };
}

function key(userId: string) {
  return `vok:data:${userId}:v${VERSION}`;
}

export function loadData(userId: string): AppData {
  if (typeof window === "undefined") return defaultData();
  try {
    const raw = localStorage.getItem(key(userId));
    if (!raw) return defaultData();
    const parsed = JSON.parse(raw) as Partial<AppData>;
    const base = defaultData();
    return {
      ...base,
      ...parsed,
      settings: { ...base.settings, ...(parsed.settings || {}) },
      usage: { ...base.usage, ...(parsed.usage || {}) },
    };
  } catch {
    return defaultData();
  }
}

export function saveData(userId: string, data: AppData) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(key(userId), JSON.stringify(data));
    window.dispatchEvent(new CustomEvent("vok:data", { detail: userId }));
  } catch {
    // Quota errors are surfaced by the UI through storageSize instead of crashing.
  }
}

export function dataSize(userId: string): number {
  if (typeof window === "undefined") return 0;
  return (localStorage.getItem(key(userId)) || "").length;
}

export function useAppData(userId: string) {
  const [data, setData] = useState<AppData>(defaultData);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setData(loadData(userId));
    setReady(true);
    const onChange = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      if (!detail || detail === userId) setData(loadData(userId));
    };
    window.addEventListener("vok:data", onChange);
    window.addEventListener("storage", onChange);
    return () => {
      window.removeEventListener("vok:data", onChange);
      window.removeEventListener("storage", onChange);
    };
  }, [userId]);

  const update = useCallback(
    (fn: (d: AppData) => AppData) => {
      setData((prev) => {
        const next = fn(prev);
        saveData(userId, next);
        return next;
      });
    },
    [userId],
  );

  return { data, update, ready };
}

export function audit(data: AppData, action: string, detail: string): AppData {
  const event: AuditEvent = { id: uid("audit"), at: Date.now(), action, detail };
  return { ...data, audit: [event, ...data.audit].slice(0, 100) };
}

export function recordUsage(data: AppData, tokens: number, trained: boolean): AppData {
  const day = todayKey();
  const days = { ...data.usage.days };
  const d = days[day] || { requests: 0, tokens: 0 };
  days[day] = { requests: d.requests + 1, tokens: d.tokens + tokens };
  return {
    ...data,
    usage: {
      requests: data.usage.requests + 1,
      tokens: data.usage.tokens + tokens,
      trainSteps: data.usage.trainSteps + (trained ? 1 : 0),
      days,
    },
  };
}
