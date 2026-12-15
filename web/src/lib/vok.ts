// Client-only loader for the Rust/WASM core. Heavy work runs in a Web Worker so the UI stays responsive.
export type LocalModelInfo = {
  params: number;
  d_model: number;
  layers: number;
  vocab: number;
  max_seq: number;
  runtime: string;
};

let worker: Worker | null = null;
let reqId = 0;
const pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();

function getWorker(): Worker {
  if (typeof window === "undefined") throw new Error("vok runs in the browser only");
  if (!worker) {
    worker = new Worker("/vok-worker.js");
    worker.onmessage = (e: MessageEvent) => {
      const { id, result, error } = e.data || {};
      const p = pending.get(id);
      if (!p) return;
      pending.delete(id);
      if (error) p.reject(new Error(error));
      else p.resolve(result);
    };
    worker.onerror = (e) => {
      for (const p of pending.values()) p.reject(new Error(e.message || "worker error"));
      pending.clear();
    };
  }
  return worker;
}

function rpc(type: string, args: any = {}): Promise<any> {
  const w = getWorker();
  const id = ++reqId;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    w.postMessage({ id, type, args });
  });
}

export async function vokGenerate(prompt: string, maxTokens = 120, temperature = 0.8): Promise<string> {
  return rpc("generate", { prompt, maxTokens, temperature }) as Promise<string>;
}

export async function vokTrain(text: string, lr = 0.002): Promise<number> {
  return rpc("train", { text, lr }) as Promise<number>;
}

let pretrainPromise: Promise<number> | null = null;

/** Warm the tiny model on a built-in corpus once per page load. Returns the loss. */
export function vokPretrain(steps = 40, lr = 0.5): Promise<number> {
  if (!pretrainPromise) {
    pretrainPromise = rpc("pretrain", { steps, lr }) as Promise<number>;
  }
  return pretrainPromise;
}

/** Keep only readable text from the tiny byte-level model. */
export function cleanTinyOutput(text: string): string {
  return text
    .replace(/[^\x20-\x7E\n]+/g, " ")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/^[\s\n]+/, "")
    .trim();
}

export async function vokAnalyzeCode(code: string): Promise<string> {
  return rpc("analyze_code", { code }) as Promise<string>;
}

export async function vokDesignReview(desc: string): Promise<string> {
  return rpc("design_review", { desc }) as Promise<string>;
}

export async function vokPlan(specialist: string, task: string): Promise<Array<{ title: string; tool?: string | null; detail?: string }>> {
  try {
    const raw = await (rpc("plan_task", { specialist, task }) as Promise<string>);
    return JSON.parse(raw) as Array<{ title: string; tool?: string | null; detail?: string }>;
  } catch {
    return [];
  }
}

export async function localModelInfo(): Promise<LocalModelInfo | null> {
  try {
    const raw = await (rpc("model_info", {}) as Promise<string>);
    return JSON.parse(raw) as LocalModelInfo;
  } catch {
    return null;
  }
}

// ---- weight persistence (IndexedDB; localStorage is too small for weights) ----
const DB_NAME = "vok-engine";
const STORE = "weights";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveWeights(userId: string): Promise<number> {
  const bytes = (await rpc("save_weights", {})) as number[];
  const arr = new Uint8Array(bytes);
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(arr, userId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  return arr.byteLength;
}

export async function restoreWeights(userId: string): Promise<boolean> {
  try {
    const db = await openDb();
    const bytes = await new Promise<Uint8Array | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly");
      const req = tx.objectStore(STORE).get(userId);
      req.onsuccess = () => resolve(req.result as Uint8Array | undefined);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (!bytes) return false;
    return (await rpc("load_weights", { bytes: Array.from(bytes) })) as boolean;
  } catch {
    return false;
  }
}
