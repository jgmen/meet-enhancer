/* Transcription engine: an extension page in a hidden iframe of the Meet tab (meet-transcript-ui.js
   creates it outside every window, so closing or moving the Transcribe window never stops it).

   Two MessagePorts arrive from the parent (only Meet's page, where our content script runs):
   - "control": the Transcribe window. Commands in ({ t:'start', config } / 'stop' / 'clear');
     status, transcript entries and a snapshot on connect go out.
   - "audio": live 16 kHz chunks per source from meet-transcriber.js (Meet's page), one port per
     transcription.

   Each source gets a Segmenter (voice activity). Finished utterances are queued for the provider in
   order; when the queue is empty and the provider is local, the utterance still being spoken is
   re-read about once a second so words show up while the person talks (interim entries, replaced by
   the final text).

   The transcript of each meeting is kept in this extension's IndexedDB (by meeting code), so it
   survives a reload and is there for later uses (the assistant, a meeting summary). */
import { Segmenter, RATE } from './segmenter.js';
import { createProvider, describeProviders, providerOf } from './providers.js';

const MEET = 'https://meet.google.com';
const meeting = new URLSearchParams(location.search).get('meeting') || 'default';
const INTERIM_STEP = 1.0;     // seconds of new speech before another interim read
const MAX_QUEUE = 120;        // utterances waiting (while the model downloads, say)
const UNLOAD_AFTER_MS = 3 * 60 * 1000;

let control = null, audio = null;
let state = 'idle', startedAt = 0, stopReason = null;
let config = null, provider = null, providerKey = '', unloadTimer = 0;
let model = { state: 'none' };
const sources = new Map();    // key -> { key, kind, segmenter, speaker, utterance }
const queue = [];             // final jobs
let working = false, dropped = 0;
let entries = [];             // the meeting's transcript, oldest first
const byId = new Map();

// ---- Ports ------------------------------------------------------------------------------------
addEventListener('message', (event) => {
  if (event.source !== parent || event.origin !== MEET) return;
  const kind = event.data?.__meetEnhancerStt;
  const port = event.ports?.[0];
  if (!port) return;
  if (kind === 'control') attachControl(port);
  else if (kind === 'audio') attachAudio(port);
});

function attachControl(port) {
  control?.close();
  control = port;
  port.onmessage = ({ data }) => onControl(data);
  send({ t: 'snapshot', providers: describeProviders(), entries, status: status() });
}

function send(message) { try { control?.postMessage(message); } catch {} }

function onControl(data) {
  if (data?.t === 'start') void start(data.config || {});
  else if (data?.t === 'stop') finish('user');
  else if (data?.t === 'abort') { if (state === 'starting') { state = 'idle'; broadcast(); } }
  else if (data?.t === 'clear') clear();
}

function attachAudio(port) {
  audio?.close();
  audio = port;
  port.onmessage = ({ data }) => {
    if (port !== audio) return;
    if (data?.t === 'audio') onAudio(data);
    else if (data?.t === 'end') sources.get(data.key)?.segmenter.close();
    else if (data?.t === 'started') { state = 'running'; startedAt = data.startedAt; stopReason = null; broadcast(); }
    else if (data?.t === 'stopped') finish(data.reason || 'user');
  };
}

// ---- Start / stop -----------------------------------------------------------------------------
async function start(next) {
  if (state === 'running' || state === 'starting') return;
  clearTimeout(unloadTimer);
  config = { provider: 'whisper-local', model: null, language: 'auto', ...next };
  state = 'starting';
  stopReason = null;
  dropped = 0;
  broadcast();
  void ensureProvider();
}

// Loads the chosen provider (again only when provider or model changed). Utterances queue up
// meanwhile and are transcribed once it is ready.
async function ensureProvider() {
  const info = providerOf(config.provider);
  const key = `${config.provider}:${config.model || info?.defaultModel || ''}`;
  if (provider && providerKey === key && model.state !== 'error') return;
  provider?.dispose();
  providerKey = key;
  model = { state: 'loading', phase: 'download', provider: config.provider, model: config.model || info?.defaultModel };
  broadcast();
  let current;
  try {
    current = provider = createProvider(config, {
      onProgress(p) {
        if (provider !== current) return;
        model = { ...model, phase: p.phase, ...(p.total ? { loaded: p.loaded, total: p.total, progress: p.progress } : {}) };
        broadcast();
      },
    });
    const { device } = await current.load();
    if (provider !== current) return;
    model = { state: 'ready', provider: model.provider, model: model.model, device };
  } catch (error) {
    if (provider !== current && current) return;
    console.warn('[Meet Enhancer] transcription model', error);
    model = { state: 'error', provider: model.provider, model: model.model, error: error.code || 'model-load', message: String(error.message || '').slice(0, 200) };
    current?.dispose();
    provider = null;
    providerKey = '';
  }
  broadcast();
  pump();
}

// The audio stopped (the person, or the call ended): open utterances become final, and the
// queue is worked through before going idle.
function finish(reason) {
  if (state === 'idle') return;
  stopReason = reason;
  if (audio) { try { audio.close(); } catch {} audio = null; }
  for (const src of sources.values()) src.segmenter.close();
  sources.clear();
  state = 'finishing';
  broadcast();
  pump();
}

function idleIfDone() {
  if (state !== 'finishing' || working || (queue.length && model.state === 'ready')) return;
  // Nothing more can be transcribed without a model: what is left is dropped.
  if (queue.length) { dropped += queue.length; for (const job of queue.splice(0)) remove(job.id); }
  state = 'idle';
  broadcast();
  clearTimeout(unloadTimer);
  // Frees the GPU memory a while after the last transcription.
  unloadTimer = setTimeout(() => {
    if (state !== 'idle') return;
    provider?.dispose(); provider = null; providerKey = ''; model = { state: 'none' };
    broadcast();
  }, UNLOAD_AFTER_MS);
}

// ---- Audio ------------------------------------------------------------------------------------
function onAudio({ key, kind, at, pcm, speaker }) {
  if (state !== 'running' || !(pcm instanceof Float32Array)) return;
  let src = sources.get(key);
  if (!src) {
    src = { key, kind, speaker: null, utterance: null, heardAt: 0, level: 0 };
    src.segmenter = new Segmenter({
      onStart: (u) => { src.utterance = { id: u.id, start: u.start, speaker: src.speaker, interimAt: 0 }; },
      onEnd: (u) => ended(src, u),
    });
    sources.set(key, src);
  }
  if (speaker?.id) {
    // Another person in the same stream: what the previous one said is a finished utterance.
    if (kind === 'remote' && src.segmenter.active && src.utterance?.speaker?.id && src.utterance.speaker.id !== speaker.id) src.segmenter.close();
    src.speaker = speaker;
    if (src.utterance) src.utterance.speaker = speaker;
  }
  src.segmenter.push(pcm, at);
  src.level = src.segmenter.level;
  if (src.segmenter.active) src.heardAt = performance.now();
  pump();
}

function ended(src, u) {
  const meta = src.utterance;
  src.utterance = null;
  if (!meta || meta.id !== u.id) return;
  if (u.dropped || !u.audio) { remove(u.id); return; }
  if (queue.length >= MAX_QUEUE) { const old = queue.shift(); dropped++; remove(old.id); }
  queue.push({
    id: u.id, audio: u.audio, kind: src.kind, key: src.key,
    start: startedAt + u.start * 1000, end: startedAt + u.end * 1000,
    speaker: meta.speaker, voiced: u.voiced,
  });
  pump();
}

// ---- Queue ------------------------------------------------------------------------------------
function pump() {
  if (working) return;
  if (!provider || model.state !== 'ready') { idleIfDone(); return; }
  const job = queue.shift();
  if (job) { void run(job, true); return; }
  // Nothing final waiting: a quick read of what someone is saying right now.
  if (state === 'running' && provider.interim) {
    let pick = null, gain = 0;
    for (const src of sources.values()) {
      const u = src.utterance;
      if (!u || !src.segmenter.active) continue;
      const pcm = src.segmenter.current();
      const seconds = pcm.length / RATE;
      if (seconds < 0.8 || seconds - u.interimAt < INTERIM_STEP) continue;
      if (seconds - u.interimAt > gain) { gain = seconds - u.interimAt; pick = { src, u, pcm, seconds }; }
    }
    if (pick) {
      pick.u.interimAt = pick.seconds;
      void run({ id: pick.u.id, audio: pick.pcm, kind: pick.src.kind, key: pick.src.key, start: startedAt + pick.u.start * 1000, speaker: pick.u.speaker }, false);
      return;
    }
  }
  idleIfDone();
}

async function run(job, final) {
  working = true;
  const current = provider;
  try {
    const raw = await current.transcribe({ audio: job.audio, language: config?.language || 'auto' });
    const text = clean(raw, job);
    if (final) {
      if (text) upsert(job, text, true); else remove(job.id);
    } else if (text && byId.get(job.id)?.final !== true && isOpen(job.id)) {
      upsert(job, text, false);
    }
  } catch (error) {
    if (error.code !== 'disposed') console.warn('[Meet Enhancer] transcription', error);
    if (final) remove(job.id);
  } finally {
    working = false;
    broadcast();
    pump();
  }
}

const isOpen = (id) => [...sources.values()].some((src) => src.utterance?.id === id) || queue.some((job) => job.id === id);

// What Whisper is known to "hear" in noise or silence (subtitle credits of its training data), and
// loops of one word.
const NOISE = [
  /amara\.org/i, /legendas?\s+(pela|por|de)\b/i, /legendado\s+por/i, /subt[ií]tulos?\s+(realizados|por|de)\b/i,
  /thanks?\s+for\s+watching/i, /inscreva-se/i, /^\W*(\[|\()?(m[uú]sica|music|applause|aplausos|risos|silence|sil[eê]ncio)(\]|\))?\W*$/i,
];
const SHORT_NOISE = /^\W*(obrigad[oa]|thank you|thanks|you|tchau|bye)\W*$/i;
function clean(raw, job) {
  let text = String(raw || '').replace(/\s+/g, ' ').trim();
  // Nothing but punctuation ("." from a beep or a breath).
  if (!text || !/[\p{L}\p{N}]/u.test(text) || NOISE.some((re) => re.test(text))) return '';
  if (SHORT_NOISE.test(text) && (job.voiced ?? 1) < 0.8) return '';
  return collapse(text);
}

// A word or a phrase (up to 8 words) said three times or more in a row is kept once, ignoring
// case and punctuation: "oito, oito, oito, oito" -> "oito,".
function collapse(text) {
  const words = text.split(' ');
  const key = words.map((w) => w.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ''));
  const out = [];
  for (let i = 0; i < words.length;) {
    let skipped = false;
    for (let n = 1; n <= 8 && !skipped; n++) {
      if (i + 3 * n > words.length) break;
      const phrase = key.slice(i, i + n).join(' ');
      if (!phrase.trim()) continue;
      let times = 1;
      while (key.slice(i + times * n, i + (times + 1) * n).join(' ') === phrase) times++;
      if (times >= 3) { out.push(...words.slice(i, i + n)); i += times * n; skipped = true; }
    }
    if (!skipped) { out.push(words[i]); i++; }
  }
  return out.join(' ').trim();
}

// ---- Transcript -------------------------------------------------------------------------------
// The window names entries without one ("You", "Participant").
const speakerName = (job) => job.speaker?.name || null;

function upsert(job, text, final) {
  let entry = byId.get(job.id);
  if (!entry) {
    entry = { id: job.id, kind: job.kind, start: Math.round(job.start), end: Math.round(job.end || job.start), speaker: speakerName(job), self: job.kind === 'mic', text, final };
    byId.set(entry.id, entry);
    // Kept in order of when the speech started.
    let i = entries.length;
    while (i > 0 && entries[i - 1].start > entry.start) i--;
    entries.splice(i, 0, entry);
  } else {
    entry.text = text;
    entry.final = final;
    entry.speaker = speakerName(job) || entry.speaker;
    if (job.end) entry.end = Math.round(job.end);
  }
  send({ t: 'entry', entry });
  if (final) save();
}

function remove(id) {
  const entry = byId.get(id);
  if (!entry) return;
  byId.delete(id);
  entries = entries.filter((e) => e !== entry);
  send({ t: 'remove', id });
}

function clear() {
  entries = entries.filter((e) => !e.final);
  for (const id of [...byId.keys()]) if (!entries.some((e) => e.id === id)) byId.delete(id);
  send({ t: 'snapshot', providers: describeProviders(), entries, status: status() });
  save(true);
}

// ---- Status -----------------------------------------------------------------------------------
function status() {
  const now = performance.now();
  return {
    state, startedAt, reason: stopReason, model, queue: queue.length, dropped, working,
    config,
    sources: [...sources.values()].map((src) => ({
      key: src.key, kind: src.kind, name: src.speaker?.name || '', level: src.level,
      talking: src.segmenter.active && now - src.heardAt < 400,
    })),
  };
}

let statusTimer = 0;
function broadcast() { send({ t: 'status', status: status() }); }
// Live levels a few times a second while there is something to show.
statusTimer = setInterval(() => { if (state !== 'idle' || model.state === 'loading') broadcast(); }, 250);

// ---- Storage (IndexedDB, this extension's origin) ---------------------------------------------
function db() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('meet-enhancer-transcripts', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('meetings', { keyPath: 'meeting' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
let saveTimer = 0;
function save(now = false) {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try {
      const d = await db();
      const tx = d.transaction('meetings', 'readwrite');
      tx.objectStore('meetings').put({ meeting, updatedAt: Date.now(), entries: entries.filter((e) => e.final) });
      tx.oncomplete = tx.onerror = () => d.close();
    } catch (error) { console.warn('[Meet Enhancer] transcript not saved', error); }
  }, now ? 0 : 1000);
}
async function restore() {
  try {
    const d = await db();
    const record = await new Promise((resolve) => {
      const req = d.transaction('meetings').objectStore('meetings').get(meeting);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    });
    d.close();
    if (!record?.entries?.length) return;
    // Entries arrived meanwhile stay after the saved ones.
    const fresh = entries;
    entries = [...record.entries.filter((e) => !byId.has(e.id)), ...fresh];
    for (const e of entries) byId.set(e.id, e);
    send({ t: 'snapshot', providers: describeProviders(), entries, status: status() });
  } catch {}
}
void restore();

addEventListener('pagehide', () => { clearInterval(statusTimer); provider?.dispose(); });
