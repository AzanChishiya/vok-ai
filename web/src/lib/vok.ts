// Client-only loader for the Rust/WASM core.
export type VokModule = {
  default: (input?: string | URL | Request) => Promise<unknown>;
  init: (seed: bigint) => void;
  generate: (prompt: string, maxTokens: number, temperature: number) => string;
  train: (text: string, lr: number) => number;
  pretrain: (steps: number, lr: number) => number;
  save_weights: () => Uint8Array;
  load_weights: (bytes: Uint8Array) => boolean;
  memory_size: () => number;
  analyze_code: (code: string) => string;
  github_summary: (text: string) => string;
  design_review: (desc: string) => string;
  plan_task: (specialist: string, task: string) => string;
  model_info: () => string;
  ingest_github: (text: string) => number;
  ingest_google: (text: string) => number;
  version: () => string;
};

export type LocalModelInfo = {
  params: number;
  d_model: number;
  layers: number;
  vocab: number;
  max_seq: number;
  runtime: string;
};

let modPromise: Promise<VokModule> | null = null;

export function loadVok(): Promise<VokModule> {
  if (typeof window === "undefined") return Promise.reject(new Error("vok runs in the browser only"));
  if (!modPromise) {
    const importer = new Function("p", "return import(p)") as (p: string) => Promise<VokModule>;
    modPromise = importer("/wasm/vok_core.js").then(async (m) => {
      await m.default("/wasm/vok_core_bg.wasm");
      try {
        m.init(BigInt(42));
      } catch {
        // init is idempotent; ignore double init
      }
      return m;
    });
  }
  return modPromise;
}

export async function vokGenerate(prompt: string, maxTokens = 120, temperature = 0.8): Promise<string> {
  const m = await loadVok();
  return m.generate(prompt, maxTokens, temperature);
}

export async function vokTrain(text: string, lr = 0.002): Promise<number> {
  const m = await loadVok();
  return m.train(text, lr);
}

let pretrainPromise: Promise<number> | null = null;

/** Warm the tiny model on a built-in corpus once per page load. Returns the loss. */
export function vokPretrain(steps = 40, lr = 0.5): Promise<number> {
  if (!pretrainPromise) {
    pretrainPromise = loadVok().then((m) => m.pretrain(steps, lr));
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
  const m = await loadVok();
  return m.analyze_code(code);
}

export async function vokDesignReview(desc: string): Promise<string> {
  const m = await loadVok();
  return m.design_review(desc);
}

export async function vokPlan(specialist: string, task: string): Promise<Array<{ title: string; tool?: string | null; detail?: string }>> {
  const m = await loadVok();
  try {
    return JSON.parse(m.plan_task(specialist, task)) as Array<{ title: string; tool?: string | null; detail?: string }>;
  } catch {
    return [];
  }
}

export async function localModelInfo(): Promise<LocalModelInfo | null> {
  try {
    const m = await loadVok();
    return JSON.parse(m.model_info()) as LocalModelInfo;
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
  const m = await loadVok();
  const bytes = m.save_weights();
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(bytes, userId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  return bytes.byteLength;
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
    const m = await loadVok();
    return m.load_weights(bytes);
  } catch {
    return false;
  }
}
