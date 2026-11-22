/* Transcription providers: speech-to-text models the engine (engine.js) can use. Every provider has
   the same small interface, so the engine, the queue and the window do not depend on which one
   runs:

     const provider = createProvider(config, { onProgress });
     await provider.load();                        // download / warm up / check the key
     const text = await provider.transcribe({ audio, language });   // 16 kHz mono Float32Array
     provider.dispose();

   `interim: true` means short re-reads of an utterance still being spoken are cheap (a local
   model), so the window can show words while the person talks. A paid service only gets whole
   utterances.

   For now only Whisper running in this browser is available; OpenAI and ElevenLabs are listed and
   come next, with their own key. */

const MB = 1e6;

export const PROVIDERS = [
  {
    id: 'whisper-local',
    name: 'Whisper',
    detail: { en: 'Runs in this browser (WebGPU). The audio never leaves this computer.', pt: 'Roda neste navegador (WebGPU). O áudio não sai deste computador.' },
    local: true,
    interim: true,
    available: true,
    defaultModel: 'turbo',
    models: [
      {
        id: 'turbo', repo: 'onnx-community/whisper-large-v3-turbo', size: 564 * MB,
        name: { en: 'Accurate', pt: 'Preciso' }, detail: 'large-v3-turbo',
        // Per backend: WebGPU with 16-bit floats, WebGPU without them, CPU.
        dtype: {
          'webgpu-f16': { encoder_model: 'q4f16', decoder_model_merged: 'q4f16' },
          webgpu: { encoder_model: 'q4', decoder_model_merged: 'q4' },
          wasm: { encoder_model: 'q4', decoder_model_merged: 'q4' },
        },
      },
      {
        id: 'small', repo: 'onnx-community/whisper-small', size: 410 * MB,
        name: { en: 'Balanced', pt: 'Equilibrado' }, detail: 'small',
        dtype: {
          'webgpu-f16': { encoder_model: 'fp16', decoder_model_merged: 'q4' },
          webgpu: { encoder_model: 'fp32', decoder_model_merged: 'q4' },
          wasm: { encoder_model: 'q8', decoder_model_merged: 'q8' },
        },
      },
      {
        id: 'base', repo: 'onnx-community/whisper-base', size: 146 * MB,
        name: { en: 'Fast', pt: 'Rápido' }, detail: 'base',
        dtype: {
          'webgpu-f16': { encoder_model: 'fp16', decoder_model_merged: 'fp16' },
          webgpu: { encoder_model: 'fp32', decoder_model_merged: 'q4' },
          wasm: { encoder_model: 'q8', decoder_model_merged: 'q8' },
        },
      },
    ],
  },
  {
    id: 'openai',
    name: 'OpenAI',
    detail: { en: 'Whisper and GPT-4o Transcribe, with your API key.', pt: 'Whisper e GPT-4o Transcribe, com a sua chave de API.' },
    interim: false,
    available: false,
    models: [],
  },
  {
    id: 'elevenlabs',
    name: 'ElevenLabs',
    detail: { en: 'Scribe, with your API key.', pt: 'Scribe, com a sua chave de API.' },
    interim: false,
    available: false,
    models: [],
  },
];

export const LANGUAGES = ['auto', 'portuguese', 'english', 'spanish'];

export function providerOf(id) { return PROVIDERS.find((p) => p.id === id) || null; }

/** A plain copy of the list for the window (no functions). */
export function describeProviders() { return JSON.parse(JSON.stringify(PROVIDERS)); }

export function createProvider(config, { onProgress } = {}) {
  const info = providerOf(config.provider);
  if (!info?.available) throw Object.assign(new Error('provider-unavailable'), { code: 'provider-unavailable' });
  if (info.id === 'whisper-local') return new LocalWhisper(info, config, onProgress || (() => {}));
  throw Object.assign(new Error('provider-unavailable'), { code: 'provider-unavailable' });
}

// ---- Whisper in this browser ------------------------------------------------------------------
// transformers.js (vendor/transformers) in a Worker, on WebGPU when the browser has it. The model
// files come from Hugging Face the first time and stay in this extension's cache.
class LocalWhisper {
  constructor(info, config, onProgress) {
    this.info = info;
    this.model = info.models.find((m) => m.id === config.model) || info.models.find((m) => m.id === info.defaultModel);
    this.onProgress = onProgress;
    this.interim = true;
    this.calls = new Map();
    this.seq = 0;
    this.worker = null;
    this.loading = null;
  }

  load() {
    if (this.loading) return this.loading;
    this.worker = new Worker(new URL('./whisper-worker.js', import.meta.url), { type: 'module' });
    this.loading = new Promise((resolve, reject) => {
      this.worker.onmessage = ({ data }) => {
        if (data.t === 'progress') this.onProgress(data);
        else if (data.t === 'ready') { this.device = data.device; resolve({ device: data.device }); }
        else if (data.t === 'load-error') reject(Object.assign(new Error(data.message), { code: 'model-load' }));
        else if (data.t === 'result' || data.t === 'error') {
          const call = this.calls.get(data.id);
          this.calls.delete(data.id);
          if (data.t === 'result') call?.resolve(data.text);
          else call?.reject(Object.assign(new Error(data.message), { code: 'transcribe' }));
        }
      };
      this.worker.onerror = (event) => reject(Object.assign(new Error(event.message || 'worker'), { code: 'model-load' }));
      this.worker.postMessage({ t: 'load', repo: this.model.repo, dtype: this.model.dtype, size: this.model.size });
    });
    return this.loading;
  }

  transcribe({ audio, language }) {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.calls.set(id, { resolve, reject });
      this.worker.postMessage({ t: 'run', id, audio, language: language === 'auto' ? null : language });
    });
  }

  dispose() {
    this.worker?.terminate();
    for (const call of this.calls.values()) call.reject(Object.assign(new Error('disposed'), { code: 'disposed' }));
    this.calls.clear();
  }
}
