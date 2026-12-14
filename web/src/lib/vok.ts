type VokModule = {
  default: (input?: any) => Promise<any>;
  init: (seed: bigint) => void;
  generate: (prompt: string, maxTokens: number, temperature: number) => string;
  train: (text: string, lr: number) => number;
  save_weights: () => Uint8Array;
  load_weights: (bytes: Uint8Array) => boolean;
  memory_size: () => number;
  analyze_code: (code: string) => string;
  github_summary: (text: string) => string;
  design_review: (desc: string) => string;
  ingest_github: (text: string) => number;
  ingest_google: (text: string) => number;
  version: () => string;
};

let modPromise: Promise<VokModule> | null = null;

export function loadVok(): Promise<VokModule> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("vok runs in the browser only"));
  }
  if (!modPromise) {
    const importer: any = new Function("p", "return import(p)");
    modPromise = importer("/wasm/vok_core.js").then(async (m: any) => {
      await m.default("/wasm/vok_core_bg.wasm");
      try { m.init(BigInt(42)); } catch {}
      return m as VokModule;
    });
  }
  return modPromise as Promise<VokModule>;
}

export async function vokGenerate(prompt: string, maxTokens = 80, temperature = 0.8): Promise<string> {
  const m = await loadVok();
  return m.generate(prompt, maxTokens, temperature);
}

export async function vokTrain(text: string, lr = 0.001): Promise<number> {
  const m = await loadVok();
  return m.train(text, lr);
}

export async function vokAnalyzeCode(code: string): Promise<string> {
  const m = await loadVok();
  return m.analyze_code(code);
}

export async function vokDesignReview(desc: string): Promise<string> {
  const m = await loadVok();
  return m.design_review(desc);
}