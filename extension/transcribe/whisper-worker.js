/* Whisper in a Worker (transformers.js + ONNX Runtime Web, both shipped in vendor/transformers: an
   extension may not load code from elsewhere). Messages from providers.js:
     { t:'load', repo, dtype }   -> progress..., { t:'ready', device } | { t:'load-error', message }
     { t:'run', id, audio, language } -> { t:'result', id, text } | { t:'error', id, message }
   Only the model's weights are downloaded (from Hugging Face, once; transformers.js keeps them in
   this extension's Cache Storage). */
import { pipeline, env } from '../vendor/transformers/transformers.min.js';

env.allowLocalModels = false;
env.useBrowserCache = true;
// The ONNX Runtime files next to transformers.js, never its CDN. A plain prefix (not an object)
// keeps transformers.js from turning them into blob: URLs, which the extension's CSP refuses.
env.backends.onnx.wasm.wasmPaths = new URL('../vendor/transformers/', import.meta.url).href;
env.backends.onnx.wasm.proxy = false;
// Extension pages are not cross-origin isolated: one thread (WebGPU does the heavy work).
env.backends.onnx.wasm.numThreads = 1;

let asr = null;

async function backend() {
  try {
    const adapter = await navigator.gpu?.requestAdapter();
    if (adapter) return adapter.features.has('shader-f16') ? 'webgpu-f16' : 'webgpu';
  } catch {}
  return 'wasm';
}

async function load({ repo, dtype, size = 0 }) {
  const kind = await backend();
  const device = kind === 'wasm' ? 'wasm' : 'webgpu';
  let lastSent = 0;
  // Summed from the files actually fetched. transformers.js' own "progress_total" counts files of
  // other precisions too (3.1 GB for large-v3-turbo when 564 MB are downloaded, seen 2026-11-22).
  const files = new Map();
  asr = await pipeline('automatic-speech-recognition', repo, {
    device,
    dtype: dtype[kind] || dtype.wasm,
    progress_callback(p) {
      if (p.status !== 'progress' || !p.file || !p.total) return;
      files.set(p.file, { loaded: p.loaded, total: p.total });
      const now = performance.now();
      if (now - lastSent < 200) return;
      lastSent = now;
      let loaded = 0, total = 0;
      for (const f of files.values()) { loaded += f.loaded; total += f.total; }
      // Files start one after another: the expected size keeps the bar from jumping back.
      total = Math.max(total, size);
      postMessage({ t: 'progress', phase: 'download', loaded, total, progress: Math.min(100, loaded / total * 100) });
    },
  });
  // The first run compiles the GPU shaders: done now, not on the first words of the meeting.
  postMessage({ t: 'progress', phase: 'warmup' });
  await asr(new Float32Array(16000), { task: 'transcribe' });
  postMessage({ t: 'ready', device: kind });
}

self.onmessage = async ({ data }) => {
  if (data.t === 'load') {
    try { await load(data); }
    catch (error) { postMessage({ t: 'load-error', message: String(error?.message || error) }); }
  } else if (data.t === 'run') {
    try {
      const seconds = data.audio.length / 16000;
      const long = seconds > 30;
      const out = await asr(data.audio, {
        task: 'transcribe',
        language: data.language || null,
        // Speech is a few tokens a second: a cap from the duration keeps a repetition loop (which
        // Whisper falls into on noise) from holding the queue for seconds.
        ...(long ? {} : { max_new_tokens: Math.min(440, Math.round(16 + seconds * 8)) }),
        ...(long ? { chunk_length_s: 30, stride_length_s: 5 } : {}),
      });
      postMessage({ t: 'result', id: data.id, text: (Array.isArray(out) ? out[0]?.text : out?.text) || '' });
    } catch (error) {
      postMessage({ t: 'error', id: data.id, message: String(error?.message || error) });
    }
  }
};
