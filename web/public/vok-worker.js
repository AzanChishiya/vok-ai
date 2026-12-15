/* Web Worker: runs the Rust/WASM core off the main thread. */
let mod = null;

async function load() {
  if (mod) return mod;
  const importer = new Function("p", "return import(p)");
  const m = await importer("/wasm/vok_core.js");
  await m.default("/wasm/vok_core_bg.wasm");
  try {
    m.init(BigInt(42));
  } catch (e) {
    // init is idempotent; ignore double init
  }
  mod = m;
  return m;
}

self.onmessage = async (e) => {
  const { id, type, args } = e.data || {};
  try {
    const m = await load();
    let result;
    switch (type) {
      case "generate":
        result = m.generate(args.prompt, args.maxTokens, args.temperature);
        break;
      case "train":
        result = m.train(args.text, args.lr);
        break;
      case "pretrain":
        result = m.pretrain(args.steps, args.lr);
        break;
      case "analyze_code":
        result = m.analyze_code(args.code);
        break;
      case "design_review":
        result = m.design_review(args.desc);
        break;
      case "plan_task":
        result = m.plan_task(args.specialist, args.task);
        break;
      case "model_info":
        result = m.model_info();
        break;
      case "save_weights":
        result = Array.from(m.save_weights());
        break;
      case "load_weights":
        result = m.load_weights(new Uint8Array(args.bytes));
        break;
      case "memory_size":
        result = m.memory_size();
        break;
      case "version":
        result = m.version();
        break;
      default:
        throw new Error("unknown worker task: " + type);
    }
    self.postMessage({ id, result });
  } catch (err) {
    self.postMessage({ id, error: err && err.message ? err.message : String(err) });
  }
};
