/* Splits one source's live 16 kHz audio into utterances with a voice activity detector based on
   energy: a frame is speech when it is clearly above the source's noise floor. An utterance starts
   after a few speech frames (with a little audio before them, so the first syllable is kept) and
   ends after a pause, or is cut at the quietest moment before it gets too long for the model.

   Remote streams arrive already cleaned by Meet and are silent between words; the microphone comes
   with the browser's noise suppression. Energy is enough for both. */
export const RATE = 16000;
const FRAME = 320;              // 20 ms
const START_FRAMES = 3;         // 60 ms of speech opens an utterance
const PREROLL = 0.3;            // seconds kept before it
const END_SILENCE = 0.7;        // a pause this long closes it
const TAIL = 0.2;               // silence kept after the last word
const MAX_SECONDS = 24;         // Whisper reads 30 s windows
const MIN_VOICED = 0.3;         // shorter utterances are dropped (clicks, breaths)
const MIN_THRESHOLD = 0.006;

export class Segmenter {
  /** @param {{ onStart?: (u) => void, onEnd: (u) => void }} handlers */
  constructor({ onStart, onEnd }) {
    this.onStart = onStart || (() => {});
    this.onEnd = onEnd;
    this.floor = 0.002;
    this.pending = new Float32Array(0);   // samples not yet in a whole frame
    this.pendingAt = 0;
    this.ring = [];                        // recent frames while idle (pre-roll)
    this.utterance = null;
    this.level = 0;
  }

  get active() { return !!this.utterance; }

  /** Audio of the open utterance so far (for interim results). */
  current() {
    const u = this.utterance;
    return u ? join(u.frames, u.frames.length - u.silent) : null;
  }

  /** @param {Float32Array} pcm 16 kHz mono @param {number} at seconds of its first sample */
  push(pcm, at) {
    let data = pcm, start = at;
    if (this.pending.length) {
      data = new Float32Array(this.pending.length + pcm.length);
      data.set(this.pending); data.set(pcm, this.pending.length);
      start = this.pendingAt;
    }
    let i = 0;
    for (; i + FRAME <= data.length; i += FRAME) this.frame(data.subarray(i, i + FRAME), start + i / RATE);
    this.pending = data.slice(i);
    this.pendingAt = start + i / RATE;
  }

  frame(samples, at) {
    const frame = samples.slice();
    const level = rms(frame);
    this.level = level;
    const threshold = Math.max(MIN_THRESHOLD, this.floor * 3.5);
    const speech = level > threshold;
    const u = this.utterance;
    // Noise floor: follows quiet frames quickly, loud ones slowly, and even more slowly while
    // someone talks (a steady noise still becomes floor after half a minute).
    const rise = u && speech ? 0.0002 : 0.001;
    this.floor = level < this.floor ? this.floor * 0.9 + level * 0.1 : this.floor * (1 - rise) + level * rise;
    if (!u) {
      this.ring.push({ frame, at, speech });
      const keep = Math.round(PREROLL * RATE / FRAME) + START_FRAMES;
      if (this.ring.length > keep) this.ring.shift();
      const recent = this.ring.slice(-START_FRAMES);
      if (recent.length === START_FRAMES && recent.every((f) => f.speech)) this.open();
      return;
    }
    u.frames.push(frame);
    u.levels.push(level);
    if (speech) { u.voiced += FRAME / RATE; u.silent = 0; }
    else u.silent++;
    if (u.silent * FRAME / RATE >= END_SILENCE) this.close();
    else if (u.frames.length * FRAME / RATE >= MAX_SECONDS) this.cut();
  }

  open() {
    const frames = this.ring.map((f) => f.frame);
    this.utterance = {
      id: crypto.randomUUID(), start: this.ring[0].at, frames, levels: frames.map(rms),
      voiced: this.ring.filter((f) => f.speech).length * FRAME / RATE, silent: 0,
    };
    this.ring = [];
    this.onStart(this.utterance);
  }

  /** Closes the open utterance now (a pause, a speaker change, the source ending). */
  close() {
    const u = this.utterance;
    if (!u) return;
    this.utterance = null;
    const tail = Math.round(TAIL * RATE / FRAME);
    const keep = Math.max(1, u.frames.length - Math.max(0, u.silent - tail));
    const audio = join(u.frames, keep);
    if (u.voiced < MIN_VOICED) { this.onEnd({ ...u, audio: null, dropped: true }); return; }
    this.onEnd({ ...u, audio, end: u.start + audio.length / RATE });
  }

  // Too long: closes at the quietest 200 ms of the last 4 s and continues with the rest.
  cut() {
    const u = this.utterance;
    const span = Math.round(4 * RATE / FRAME), win = Math.round(0.2 * RATE / FRAME);
    let best = u.frames.length - 1, bestLevel = Infinity;
    for (let i = Math.max(win, u.frames.length - span); i < u.frames.length; i++) {
      let sum = 0;
      for (let j = i - win; j < i; j++) sum += u.levels[j];
      if (sum < bestLevel) { bestLevel = sum; best = i; }
    }
    const rest = u.frames.slice(best), restLevels = u.levels.slice(best);
    u.frames = u.frames.slice(0, best); u.levels = u.levels.slice(0, best); u.silent = 0;
    const restStart = u.start + best * FRAME / RATE;
    this.close();
    this.utterance = {
      id: crypto.randomUUID(), start: restStart, frames: rest, levels: restLevels,
      voiced: restLevels.filter((l) => l > MIN_THRESHOLD).length * FRAME / RATE, silent: 0,
    };
    this.onStart(this.utterance);
  }
}

function join(frames, count) {
  const out = new Float32Array(count * FRAME);
  for (let i = 0; i < count; i++) out.set(frames[i], i * FRAME);
  return out;
}

export function rms(buffer) {
  let sum = 0;
  for (let i = 0; i < buffer.length; i++) sum += buffer[i] * buffer[i];
  return Math.sqrt(sum / (buffer.length || 1));
}
