/* Live audio for transcription, in Meet's own page (MAIN world). Loaded on demand by the background
   (MEET_TRANSCRIBER_LOAD) after meet-stream-recorder.js, whose stream taps and voice-indicator
   watching it reuses. Driven by meet-transcript-ui.js (isolated world) through window.postMessage.

   Nothing is recorded and no file is written: each source's audio is turned into 16 kHz mono and
   sent, about ten times a second, over a MessagePort to the transcription engine (the extension
   page transcribe/engine.html), which decides what to transcribe and with which provider.

   Sources: every remote stream Meet decodes (one per slot; who speaks in it is inferred from the
   tiles' voice indicators, like the recorder's stream report) and, optionally, this computer's
   microphone, opened from the same device Meet uses. While the person is muted in Meet the
   microphone sends silence. No screen-share dialog is needed. */
(() => {
  'use strict';
  const VERSION = 2;
  const TAG = '__meetEnhancerStt';
  const prior = window.__meetEnhancerTranscriber;
  if (prior && (prior.version >= VERSION || prior.status().state !== 'idle')) return;
  prior?.dispose?.();
  const RATE = 16000;
  // Samples per message: 100 ms.
  const CHUNK = RATE / 10;
  // A source that sends nothing for this long has ended (its stream closed).
  const IDLE_MS = 1500;
  const SPEECH = 0.01;
  const media = () => window.__meetEnhancerMedia;
  const md = navigator.mediaDevices;

  const post = (data) => window.postMessage({ [TAG]: 'event', ...data }, location.origin);
  const fail = (code) => Object.assign(new Error(code), { code });
  let session = null;

  // ---- Commands from meet-transcript-ui.js -------------------------------------------------------
  function onCommand(event) {
    const d = event.data;
    if (event.source !== window || d?.[TAG] !== 'command') return;
    const reply = (data) => post({ type: 'reply', id: d.id, ...data });
    if (d.cmd === 'start') {
      try { start(d.options || {}, event.ports?.[0]); reply({ ok: true, status: status() }); }
      catch (error) { console.warn('[Meet Enhancer] transcription', error); reply({ ok: false, error: error.code || 'failed' }); }
    } else if (d.cmd === 'stop') { stop('user'); reply({ ok: true }); }
    else if (d.cmd === 'status') reply({ ok: true, status: status() });
  }
  addEventListener('message', onCommand);

  function status() {
    const s = session;
    if (!s) return { state: 'idle' };
    return { state: 'running', startedAt: s.startedAt, mic: !!s.mic, micLive: !!s.micTrack };
  }

  // ---- Start -------------------------------------------------------------------------------------
  function start({ selectors, mic = true, selfName = '' } = {}, port) {
    if (session) throw fail('busy');
    if (!(port instanceof MessagePort)) throw fail('failed');
    if (typeof MediaStreamTrackProcessor !== 'function' || !window.__meetEnhancerAudioGraph || typeof MeetStreamRecorder === 'undefined') throw fail('unsupported');
    if (!media()?.receivers().length) throw fail('no-call');
    const t0 = performance.now();
    const s = {
      port, t0, startedAt: Date.now(), selectors, selfName: String(selfName || '').slice(0, 60),
      sources: new Map(), names: new Map(), timers: [], stopped: false, noCall: 0,
      mic, micTrack: null, micReader: null, micDevice: null, micOpening: null, micLevel: 0, remoteLoudAt: -Infinity,
    };
    session = s;
    // The engine went away (its iframe removed, or another transcription took its audio port):
    // nothing listens any more, so the microphone and the stream taps are released.
    port.addEventListener('close', () => { if (session === s) stop('engine-gone'); });
    port.start();
    // This computer's person is speaking: microphone loud and every remote stream quiet.
    const selfMoment = () => s.micLevel > 0.02 && performance.now() - s.remoteLoudAt > 400;
    s.tiles = MeetStreamRecorder.watchTiles(selectors, selfMoment);
    s.streams = MeetStreamRecorder.start({
      t0, receivers: () => media()?.receivers() || [], tiles: s.tiles, mono, rms,
      onFrame(key, { pcm, rate, at, level }) {
        if (s.stopped) return false;
        if (level >= SPEECH) s.remoteLoudAt = performance.now();
        feed(s, key, 'remote', pcm, rate, at);
        return true;
      },
    });
    port.postMessage({ t: 'started', startedAt: s.startedAt });
    sync(s);
    s.timers.push(setInterval(() => sync(s), 500));
    return s;
  }

  // ---- Sources -----------------------------------------------------------------------------------
  // Each source keeps its own resampler and a pending 100 ms chunk.
  function feed(s, key, kind, pcm, rate, at) {
    let src = s.sources.get(key);
    if (!src) {
      src = { key, kind, resample: resampler(rate), rate, buffer: new Float32Array(CHUNK), filled: 0, at: 0, seenAt: 0 };
      s.sources.set(key, src);
    }
    if (src.rate !== rate) { src.resample = resampler(rate); src.rate = rate; }
    src.seenAt = performance.now();
    const out = src.resample(pcm);
    // The time of the first sample still waiting in the buffer.
    if (!src.filled) src.at = at;
    let offset = 0;
    while (offset < out.length) {
      const n = Math.min(CHUNK - src.filled, out.length - offset);
      src.buffer.set(out.subarray(offset, offset + n), src.filled);
      src.filled += n; offset += n;
      if (src.filled === CHUNK) {
        send(s, src);
        src.at = at + offset / RATE;
      }
    }
  }

  function send(s, src) {
    if (!src.filled) return;
    const pcm = src.buffer.slice(0, src.filled);
    src.filled = 0;
    const speaker = src.kind === 'mic' ? self(s) : remote(s, src.key);
    try { s.port.postMessage({ t: 'audio', key: src.key, kind: src.kind, at: src.at, pcm, speaker }, [pcm.buffer]); } catch {}
  }

  // Who is in a remote stream: the stream recorder's inference, or, while it is still learning, the
  // only remote tile whose voice indicator moves when this is the only loud stream.
  function remote(s, key) {
    let id = s.streams.speakerOf(key);
    if (!id) {
      const loud = s.streams.loud();
      const visible = [...s.tiles.activeAround(performance.now(), 300).keys()].filter((tile) => tile !== s.tiles.self());
      if (loud.length === 1 && loud[0] === key && visible.length === 1) id = visible[0];
    }
    return id ? { id, name: nameOf(s, id) } : null;
  }
  function self(s) {
    const id = s.tiles.self();
    return { id: id || 'self', name: s.selfName || (id && nameOf(s, id)) || '', self: true };
  }
  // The name shown on the participant's tile; the last one seen is kept for tiles out of view.
  function nameOf(s, id) {
    const tile = document.querySelector(`[data-participant-id="${CSS.escape(id)}"]`);
    const label = tile && [...tile.querySelectorAll(s.selectors.participantName)].map((node) => node.textContent.trim()).find(Boolean);
    if (label) s.names.set(id, label.slice(0, 60));
    return s.names.get(id) || '';
  }

  // Streaming resampler to 16 kHz: each output sample is the mean of the input samples it covers
  // (a box filter, enough against aliasing for speech recognition).
  function resampler(from) {
    const ratio = from / RATE;
    if (ratio === 1) return (input) => input;
    let carry = new Float32Array(0), pos = 0;
    return (input) => {
      let data = input;
      if (carry.length) { data = new Float32Array(carry.length + input.length); data.set(carry); data.set(input, carry.length); }
      const out = new Float32Array(Math.max(0, Math.floor((data.length - pos) / ratio) + 1));
      let n = 0;
      while (pos + ratio <= data.length) {
        const a = Math.floor(pos), b = Math.max(a + 1, Math.floor(pos + ratio));
        let sum = 0;
        for (let i = a; i < b; i++) sum += data[i];
        out[n++] = sum / (b - a);
        pos += ratio;
      }
      const keep = Math.min(Math.floor(pos), data.length);
      carry = data.slice(keep); pos -= keep;
      return out.subarray(0, n);
    };
  }

  // ---- The microphone and the call ---------------------------------------------------------------
  // Like the recorder: the device Meet uses, opened again (with the browser's noise suppression,
  // which helps recognition); Meet's sender only says which device and whether the person is
  // muted. Checked twice a second, with the end of the call and sources that went quiet.
  function sync(s) {
    if (s.stopped) return;
    const meetMic = (media()?.senders() || []).find(({ track }) => track?.kind === 'audio' && track.readyState === 'live')?.track || null;
    s.muted = !meetMic?.enabled;
    if (s.mic && meetMic) {
      const device = meetMic.getSettings().deviceId || '';
      if (device !== s.micDevice && !s.micOpening) s.micOpening = openMic(s, device).finally(() => { s.micOpening = null; });
    }
    if (s.micTrack?.readyState === 'ended') { closeMic(s); s.micDevice = null; }
    const now = performance.now();
    for (const [key, src] of s.sources) {
      if (now - src.seenAt < IDLE_MS) continue;
      send(s, src);
      s.sources.delete(key);
      try { s.port.postMessage({ t: 'end', key }); } catch {}
    }
    if (media()?.receivers().length) s.noCall = 0;
    else if (++s.noCall >= 6) stop('call-ended');
  }

  async function openMic(s, device) {
    s.micDevice = device;
    let track;
    try {
      const stream = await md.getUserMedia({ audio: {
        ...(device ? { deviceId: { exact: device } } : {}),
        echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1,
      } });
      track = stream.getAudioTracks()[0];
    } catch (error) {
      console.warn('[Meet Enhancer] transcription: microphone unavailable', error);
      return;
    }
    if (s.stopped || s.micDevice !== device) { track.stop(); return; }
    closeMic(s);
    s.micTrack = track;
    const reader = s.micReader = new MediaStreamTrackProcessor({ track }).readable.getReader();
    void (async () => {
      try {
        while (!s.stopped && s.micReader === reader) {
          const { done, value } = await reader.read();
          if (done) break;
          try {
            const rate = value.sampleRate, duration = value.numberOfFrames / rate;
            const pcm = mono(value);
            s.micLevel = rms(pcm);
            // Muted in Meet: silence, so the engine still sees the speech end.
            if (s.muted) pcm.fill(0);
            feed(s, 'mic', 'mic', pcm, rate, (performance.now() - s.t0) / 1000 - duration);
          } finally { value.close(); }
        }
      } catch {}
    })();
  }

  function closeMic(s) {
    const reader = s.micReader;
    s.micReader = null;
    reader?.cancel().catch(() => {});
    s.micTrack?.stop();
    s.micTrack = null;
    s.micLevel = 0;
  }

  // The average of the frame's channels.
  function mono(data) {
    const n = data.numberOfFrames, channels = data.numberOfChannels;
    const out = new Float32Array(n);
    if (channels === 1) { data.copyTo(out, { planeIndex: 0, format: 'f32-planar' }); return out; }
    const plane = new Float32Array(n);
    for (let c = 0; c < channels; c++) {
      data.copyTo(plane, { planeIndex: c, format: 'f32-planar' });
      for (let i = 0; i < n; i++) out[i] += plane[i] / channels;
    }
    return out;
  }
  function rms(buffer) {
    let sum = 0;
    for (let i = 0; i < buffer.length; i++) sum += buffer[i] * buffer[i];
    return Math.sqrt(sum / (buffer.length || 1));
  }

  // ---- Stop --------------------------------------------------------------------------------------
  function stop(reason) {
    const s = session;
    if (!s || s.stopped) return;
    s.stopped = true;
    session = null;
    for (const timer of s.timers) clearInterval(timer);
    void s.streams.stop().catch(() => {});
    s.tiles.stop();
    closeMic(s);
    for (const src of s.sources.values()) send(s, src);
    try { s.port.postMessage({ t: 'stopped', reason }); s.port.close(); } catch {}
    post({ type: 'state', status: { state: 'idle' }, reason });
  }

  function dispose() { removeEventListener('message', onCommand); }
  Object.defineProperty(window, '__meetEnhancerTranscriber', { value: { version: VERSION, status, stop, dispose }, configurable: true, writable: true });
  post({ type: 'ready' });
})();
