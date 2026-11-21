/* Call recorder, in Meet's own page (MAIN world). Loaded on demand by the background
   (MEET_RECORDER_LOAD) right after vendor/mediabunny.min.js, which encodes and writes the files.
   Driven by meet-recorder-ui.js (isolated world) through window.postMessage.

   One recording is a folder in this origin's private storage (OPFS, meet-enhancer-recordings/):
     Meeting.mp4            the tab as it looks (Meet, Canvas, annotations) with everyone's audio
     You (microphone).m4a   what Meet sends from this computer's microphone
     <Name>.m4a             one file per other person who spoke, silent while they don't
   (.webm / .ogg when the browser cannot encode H.264 / AAC.) All files share one timeline.

   Where the audio comes from (measured in a real call, 2026-11-20):
   - Other people: the tab's own audio, shared in the same "share this tab" dialog as the screen.
     Meet decodes the call's audio itself and plays it through Web Audio; its RTCRtpReceiver tracks
     carry no samples and report no contributing sources (CSRC), so they cannot be recorded or
     split. The tab's sound is exactly what Meet plays: every other person, already mixed.
   - This computer's person: the audio track Meet sends (meet-media-hook.js finds the sender).
   How the voices are separated: Meet shows a voice indicator on each person's tile that moves
   while they speak. Each 10 ms of the tab's sound, once loud enough, goes to the file of the
   people whose indicator moved at that moment (to each of them when several talk at once).

   Media never leaves this computer: everything is encoded and stored locally. */
(() => {
  'use strict';
  // A newer version (an extension update) replaces an older one, unless the older one is recording.
  const VERSION = 4;
  const prior = window.__meetEnhancerRecorder;
  if (prior && (prior.version >= VERSION || prior.status().state !== 'idle')) return;
  prior?.dispose?.();
  const MB = globalThis.Mediabunny;
  const TAG = '__meetEnhancerRec';
  const ROOT = 'meet-enhancer-recordings';
  const FILL_EVERY = 2000;  // voice files are filled with silence up to about now this often
  // Who spoke: frames wait DELAY_MS so the indicators can be read a little before and after the
  // sound; an indicator that moved within WINDOW_MS of a frame claims it; after a person's last
  // loud frame, TAIL_MS of quieter sound still goes to them (ends of words, short pauses).
  const DELAY_MS = 700, WINDOW_MS = 350, TAIL_MS = 1200, SPEECH = 0.01;
  const media = () => window.__meetEnhancerMedia;
  const md = navigator.mediaDevices;
  // The browser's own getDisplayMedia: meet-capture-hook.js wraps it for Meet's screen sharing.
  const displayMedia = (options) => (md.__meetEnhancerHook?.original || md.getDisplayMedia).call(md, options);

  const post = (data) => window.postMessage({ [TAG]: 'event', ...data }, location.origin);
  const fail = (code, cause) => Object.assign(new Error(code), { code, cause });
  const pad2 = (n) => String(n).padStart(2, '0');
  // File names: no path separators or characters other systems refuse, at most 60 characters.
  const safe = (text) => String(text || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);

  let session = null;

  // ---- Commands from meet-recorder-ui.js -------------------------------------------------------
  function onCommand(event) {
    const d = event.data;
    if (event.source !== window || d?.[TAG] !== 'command') return;
    const reply = (data) => post({ type: 'reply', id: d.id, ...data });
    const errorOf = (error) => error?.code || (error?.name === 'NotAllowedError' ? 'cancelled' : 'failed');
    if (d.cmd === 'start') start(d.options || {}).then(() => reply({ ok: true, status: status() }), (error) => { console.warn('[Meet Enhancer] recording', error); reply({ ok: false, error: errorOf(error) }); });
    else if (d.cmd === 'stop') stop('user').then((saved) => reply({ ok: true, saved }), (error) => reply({ ok: false, error: errorOf(error) }));
    else if (d.cmd === 'rename') { rename(d.key, d.label); reply({ ok: true }); }
    else if (d.cmd === 'status') reply({ ok: true, status: status() });
  }
  // Closing or reloading the tab loses the files being written: the browser asks first.
  function onUnload(event) { if (session && !session.stopped) { event.preventDefault(); event.returnValue = ''; } }
  addEventListener('message', onCommand);
  addEventListener('beforeunload', onUnload);

  function status() {
    const s = session;
    if (!s) return { state: 'idle' };
    const now = performance.now();
    return {
      state: s.stopped ? 'saving' : 'recording',
      folder: s.folder, video: !!s.videoTrack, tabAudio: !!s.tabTrack, elapsed: (now - s.t0) / 1000,
      mic: { level: s.micLevel(), live: !!s.micTrack },
      speakers: [...s.speakers.values()].map((sp) => ({ key: sp.key, label: sp.label, level: now - sp.heardAt < 300 ? sp.level : 0, talking: now - sp.heardAt < 400, seconds: sp.voiced, written: sp.pos, error: sp.error || null })),
    };
  }

  // ---- Start -------------------------------------------------------------------------------------
  async function start({ video = true, meeting = '', selectors = null } = {}) {
    if (session) throw fail('busy');
    if (!MB || typeof AudioEncoder === 'undefined') throw fail('unsupported');
    if (!media()?.receivers().length) throw fail('no-call');
    // Chrome's "share this tab" dialog first, while the click that started this still counts as a
    // user gesture. It gives the tab's picture and sound; without "video", the picture is dropped.
    const display = await displayMedia({
      video: { frameRate: { ideal: 30, max: 30 }, width: { max: 1920 }, height: { max: 1080 } },
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, suppressLocalAudioPlayback: false },
      preferCurrentTab: true, selfBrowserSurface: 'include', systemAudio: 'exclude', surfaceSwitching: 'exclude', monitorTypeSurfaces: 'exclude',
    });
    if (!video) for (const t of display.getVideoTracks()) { display.removeTrack(t); t.stop(); }
    try {
      session = await open({ display, meeting, selectors });
    } catch (error) {
      display.getTracks().forEach((t) => t.stop());
      session = null;
      throw error;
    }
    post({ type: 'state', status: status() });
  }

  async function chooseCodecs(videoTrack) {
    const settings = videoTrack?.getSettings() || {};
    const videoCodec = videoTrack ? await MB.getFirstEncodableVideoCodec(['avc', 'vp9', 'vp8'], { width: settings.width || 1920, height: settings.height || 1080, quality: MB.QUALITY_MEDIUM }) : null;
    if (videoTrack && !videoCodec) throw fail('unsupported');
    const aac = await MB.canEncodeAudio('aac', { numberOfChannels: 2, sampleRate: 48000 }).catch(() => false)
      && await MB.canEncodeAudio('aac', { numberOfChannels: 1, sampleRate: 48000 }).catch(() => false);
    const opus = await MB.canEncodeAudio('opus', { numberOfChannels: 2, sampleRate: 48000 }).catch(() => false);
    if (!aac && !opus) throw fail('unsupported');
    const audioCodec = aac ? 'aac' : 'opus';
    const mp4 = !videoCodec || videoCodec === 'avc';
    const fragmented = () => new MB.Mp4OutputFormat({ fastStart: 'fragmented', minimumFragmentDuration: 2 });
    return {
      videoCodec, audioCodec,
      // The meeting file: MP4 (H.264) or WebM (VP9/VP8), both written front to back.
      main: () => mp4 ? fragmented() : new MB.WebMOutputFormat({ appendOnly: true }),
      mainExt: videoCodec ? (mp4 ? '.mp4' : '.webm') : (aac ? '.m4a' : '.ogg'),
      // Voice files: M4A (AAC) or Ogg (Opus).
      voice: () => aac ? fragmented() : new MB.OggOutputFormat(),
      voiceExt: aac ? '.m4a' : '.ogg',
    };
  }

  async function open({ display, meeting, selectors }) {
    const videoTrack = display.getVideoTracks()[0] || null;
    const tabTrack = display.getAudioTracks()[0] || null;
    const codecs = await chooseCodecs(videoTrack);
    const now = new Date();
    const folder = safe(`${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())} ${pad2(now.getHours())}h${pad2(now.getMinutes())}${meeting ? ` ${meeting}` : ''}`);
    const root = await navigator.storage.getDirectory();
    const dir = await (await root.getDirectoryHandle(ROOT, { create: true })).getDirectoryHandle(folder, { create: true });

    // Audio graph: the tab's sound and the microphone into one mix; the microphone also alone.
    const ctx = new AudioContext({ sampleRate: 48000 });
    await ctx.resume().catch(() => {});
    const micBus = ctx.createGain();
    const mixOut = ctx.createMediaStreamDestination();
    const micOut = ctx.createMediaStreamDestination();
    micOut.channelCount = 1; micOut.channelCountMode = 'explicit';
    micBus.connect(mixOut); micBus.connect(micOut);
    const tabSource = tabTrack ? ctx.createMediaStreamSource(new MediaStream([tabTrack])) : null;
    tabSource?.connect(mixOut);
    const micAnalyser = ctx.createAnalyser(); micAnalyser.fftSize = 512; micBus.connect(micAnalyser);
    const micBuffer = new Float32Array(micAnalyser.fftSize);

    const s = {
      folder, dir, codecs, ctx, micBus, display, videoTrack, tabTrack, tabSource,
      t0: 0, stopped: false, stopping: null, outputs: [], speakers: new Map(), timers: [],
      micTrack: null, micSource: null, noCall: 0,
      tab: { reader: null, frames: 0, offset: null, queue: [], loudAt: 0, owners: new Map() },
      micLevel() { micAnalyser.getFloatTimeDomainData(micBuffer); return rms(micBuffer); },
    };
    // This computer's person is speaking: microphone loud and the tab (everyone else) quiet.
    const selfMoment = () => s.micLevel() > 0.02 && performance.now() - s.tab.loudAt > 400;
    s.errors = [];
    s.tiles = watchTiles(selectors || { participant: '[data-participant-id]', speaking: '[jsname="QgSmzd"]', selfTileIcons: ['frame_person', 'visual_effects'] }, selfMoment);
    try {
      const main = await output(s, `Meeting${codecs.mainExt}`, codecs.main());
      if (videoTrack) {
        // frameRate null: each frame the tab produces, when it produces one (a still slide makes
        // few). A fixed rate would need Mediabunny's timer Worker, which Meet's Trusted Types block.
        const source = new MB.MediaStreamVideoTrackSource(videoTrack, { codec: codecs.videoCodec, quality: MB.QUALITY_MEDIUM, sizeChangeBehavior: 'contain' }, { frameRate: null });
        main.output.addVideoTrack(source, { name: 'Meet' });
        source.errorPromise.catch((error) => broken(s, error));
      }
      const mixSource = new MB.MediaStreamAudioTrackSource(mixOut.stream.getAudioTracks()[0], { codec: codecs.audioCodec, quality: MB.QUALITY_HIGH });
      main.output.addAudioTrack(mixSource, { name: 'Everyone' });
      mixSource.errorPromise.catch((error) => broken(s, error));
      const mic = await output(s, `You (microphone)${codecs.voiceExt}`, codecs.voice());
      const micSource = new MB.MediaStreamAudioTrackSource(micOut.stream.getAudioTracks()[0], { codec: codecs.audioCodec, quality: MB.QUALITY_HIGH });
      mic.output.addAudioTrack(micSource, { name: 'You' });
      micSource.errorPromise.catch((error) => broken(s, error));
      s.t0 = performance.now();
      await Promise.all([main.output.start(), mic.output.start()]);
    } catch (error) {
      await Promise.allSettled(s.outputs.map((o) => o.output.cancel()));
      s.tiles.stop();
      await ctx.close().catch(() => {});
      await root.getDirectoryHandle(ROOT).then((r) => r.removeEntry(folder, { recursive: true })).catch(() => {});
      throw error;
    }
    // Chrome's "Stop sharing" bar ends the recording.
    for (const t of display.getTracks()) t.addEventListener('ended', () => void stop('screen-ended'));
    if (tabTrack && typeof MediaStreamTrackProcessor !== 'undefined') {
      // A clone, so the reader never holds the track the mix uses.
      s.tab.track = tabTrack.clone();
      s.tab.reader = new MediaStreamTrackProcessor({ track: s.tab.track }).readable.getReader();
      void pump(s);
    }
    sync(s);
    s.timers.push(setInterval(() => sync(s), 500));
    s.timers.push(setInterval(() => fillSilence(s), FILL_EVERY));
    s.timers.push(setInterval(() => post({ type: 'status', status: status() }), 250));
    return s;
  }

  async function output(s, name, format) {
    const handle = await s.dir.getFileHandle(name, { create: true });
    const writable = await handle.createWritable();
    const out = { name, handle, output: new MB.Output({ format, target: new MB.StreamTarget(writable, { chunked: true, chunkSize: 1 << 20 }) }) };
    s.outputs.push(out);
    return out;
  }

  function broken(s, error) {
    if (s.stopped) return;
    console.warn('[Meet Enhancer] recording stopped by an error', error);
    void stop('error');
  }

  // ---- The microphone and the call ---------------------------------------------------------------
  // Meet replaces its microphone track when the device changes and may drop it while muted:
  // checked twice a second. The first audio sender is the call's (a presentation's comes later).
  function sync(s) {
    if (s.stopped) return;
    const mic = (media()?.senders() || []).find(({ track }) => track?.kind === 'audio' && track.readyState === 'live')?.track || null;
    if (mic !== s.micTrack) {
      s.micSource?.disconnect();
      s.micTrack = mic;
      s.micSource = mic ? s.ctx.createMediaStreamSource(new MediaStream([mic])) : null;
      s.micSource?.connect(s.micBus);
    }
    // Left the call (Meet stops using its connection): the recording ends by itself.
    if (media()?.receivers().length) s.noCall = 0;
    else if (++s.noCall >= 6) void stop('call-ended');
  }

  // ---- Separating the voices ---------------------------------------------------------------------
  // The tab's frames are continuous, so their own sample count is the clock; it is pulled back to
  // the wall clock if they drift apart.
  async function pump(s) {
    const tab = s.tab;
    while (!s.stopped) {
      let result;
      try { result = await tab.reader.read(); } catch { return; }
      if (result.done) return;
      const data = result.value;
      try {
        const now = performance.now();
        const rate = data.sampleRate, n = data.numberOfFrames;
        const wall = (now - s.t0) / 1000 - n / rate;
        if (tab.offset === null) tab.offset = Math.max(0, wall);
        let at = tab.offset + tab.frames / rate;
        if (Math.abs(at - wall) > 0.5) { tab.offset += wall - at; at = wall; }
        tab.frames += n;
        const pcm = mono(data);
        const level = rms(pcm);
        if (level >= SPEECH) tab.loudAt = now;
        tab.queue.push({ t: now, at, pcm, rate, level });
        flush(s, now - DELAY_MS);
      } catch (error) { console.warn('[Meet Enhancer] recording', error); } finally { data.close(); }
    }
  }

  // The average of the frame's channels (tab audio is usually stereo).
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

  function flush(s, before) {
    const queue = s.tab.queue;
    while (queue.length && queue[0].t <= before) place(s, queue.shift());
  }

  // Where one frame goes: to everyone (other than this computer's person) whose indicator moved
  // around it. Quieter frames right after someone's speech stay with them.
  function place(s, item) {
    const owners = s.tab.owners;   // participant id -> time of their last loud frame
    if (item.level >= SPEECH) {
      const self = s.tiles.self();
      for (const [id] of s.tiles.activeAround(item.t, WINDOW_MS)) if (id !== self) owners.set(id, item.t);
    }
    for (const [id, at] of owners) {
      if (item.t - at > TAIL_MS) { owners.delete(id); continue; }
      const sp = speaker(s, id);
      if (item.level >= SPEECH) { sp.heardAt = performance.now(); sp.voiced += item.pcm.length / item.rate; s.tiles.heardOn(id); }
      sp.level = item.level;
      write(s, sp, item.pcm, item.rate, item.at);
    }
  }

  // ---- Meet's voice indicators -------------------------------------------------------------------
  // Watches the indicator of every tile (selectors from meet-map.js, sent by the UI) and keeps when
  // each one changed. Learns which participant is this computer's person: the one whose indicator
  // moves while the microphone is loud and the tab is quiet.
  function watchTiles(selectors, isSelfMoment) {
    const KEEP_MS = 5000;
    const moves = new Map();   // participant id -> [times]
    const names = new Map();   // participant id -> name shown on the tile
    const selfVotes = new Map(), remoteVotes = new Map();
    const watched = new WeakSet();
    const participantOf = (node) => node.closest?.(selectors.participant)?.getAttribute('data-participant-id') || null;
    const observer = new MutationObserver((records) => {
      const now = performance.now();
      for (const record of records) {
        const id = participantOf(record.target);
        if (!id) continue;
        const list = moves.get(id) || [];
        list.push(now);
        while (list.length && now - list[0] > KEEP_MS) list.shift();
        moves.set(id, list);
      }
    });
    function scan() {
      for (const tile of document.querySelectorAll(selectors.participant)) {
        const id = tile.getAttribute('data-participant-id');
        // The first line that is not a Material icon's name (frame_person, more_vert, ...).
        const name = (tile.innerText || '').split('\n').map((l) => l.trim()).find((l) => l && !/^[a-z0-9_]+$/.test(l));
        if (id && name && name.length <= 80) names.set(id, name);
        if (id && [...tile.querySelectorAll('i')].some((i) => selectors.selfTileIcons?.includes(i.textContent.trim()))) ownTile = id;
        for (const indicator of tile.querySelectorAll(selectors.speaking)) {
          if (watched.has(indicator)) continue;
          watched.add(indicator);
          observer.observe(indicator, { attributes: true, attributeFilter: ['class'] });
        }
      }
    }
    function activeAround(t, windowMs) {
      const out = new Map();
      for (const [id, list] of moves) {
        let n = 0;
        for (const time of list) if (Math.abs(time - t) <= windowMs) n++;
        if (n) out.set(id, n);
      }
      return out;
    }
    // This computer's tile, from its own controls; learned from the microphone if Meet hides them.
    let ownTile = null, selfId = null;
    function learn() {
      if (!isSelfMoment()) return;
      for (const [id] of activeAround(performance.now() - 150, 250)) selfVotes.set(id, (selfVotes.get(id) || 0) + 1);
      let top = null, max = 0;
      for (const [id, n] of selfVotes) if (n > max) { top = id; max = n; }
      if (top && max >= 5 && max > 2 * (remoteVotes.get(top) || 0)) selfId = top;
    }
    scan();
    const timers = [setInterval(scan, 1000), setInterval(learn, 100)];
    return {
      activeAround, self: () => ownTile || selfId, name: (id) => names.get(id) || null,
      heardOn(id) { remoteVotes.set(id, (remoteVotes.get(id) || 0) + 1); },
      stop() { observer.disconnect(); timers.forEach(clearInterval); },
    };
  }

  // ---- Voice files -------------------------------------------------------------------------------
  function speaker(s, id) {
    let sp = s.speakers.get(id);
    if (sp) return sp;
    const index = s.speakers.size + 1;
    sp = { key: id, index, label: s.tiles.name(id) || `Speaker ${index}`, custom: false, level: 0, heardAt: 0, voiced: 0, pos: 0, out: null, source: null, chain: null };
    s.speakers.set(id, sp);
    sp.chain = (async () => {
      const out = await output(s, `Speaker ${index}${s.codecs.voiceExt}`, s.codecs.voice());
      sp.source = new MB.AudioSampleSource({ codec: s.codecs.audioCodec, quality: MB.QUALITY_HIGH });
      out.output.addAudioTrack(sp.source, { name: sp.label });
      await out.output.start();
      sp.out = out;
    })().catch((error) => { console.warn('[Meet Enhancer] recording', error); sp.source = null; });
    return sp;
  }

  function rename(key, label) {
    const sp = session?.speakers.get(key);
    if (!sp || typeof label !== 'string') return;
    sp.label = label.trim().slice(0, 60) || `Speaker ${sp.index}`;
    sp.custom = !!label.trim();
  }

  // Writes are queued per file, in order. Gaps before a frame are filled with silence, so the voice
  // stays at its moment in the meeting.
  function write(s, sp, pcm, rate, at) {
    sp.chain = sp.chain.then(async () => {
      if (!sp.source) return;
      await silenceUntil(sp, at, rate);
      const t = Math.max(at, sp.pos);
      const sample = new MB.AudioSample({ data: pcm, format: 'f32-planar', numberOfChannels: 1, sampleRate: rate, timestamp: t });
      await sp.source.add(sample);
      sample.close();
      sp.pos = t + pcm.length / rate;
    }).catch((error) => failed(sp, error));
  }
  // A voice file that cannot be written any more says so in the console and in the status.
  function failed(sp, error) {
    sp.error = String(error?.message || error);
    console.warn('[Meet Enhancer] recording', sp.label, error);
  }

  const zeros = new Float32Array(48000);
  async function silenceUntil(sp, until, rate = 48000) {
    while (sp.source && until - sp.pos > 0.02) {
      const frames = Math.min(zeros.length, Math.round((until - sp.pos) * rate));
      const sample = new MB.AudioSample({ data: zeros.subarray(0, frames), format: 'f32-planar', numberOfChannels: 1, sampleRate: rate, timestamp: sp.pos });
      await sp.source.add(sample);
      sample.close();
      sp.pos += frames / rate;
    }
  }

  // Keeps every voice file close to now, so the silence is encoded a little at a time.
  function fillSilence(s) {
    const until = (performance.now() - s.t0) / 1000 - 1.5;
    for (const sp of s.speakers.values()) sp.chain = sp.chain.then(() => silenceUntil(sp, until)).catch((error) => failed(sp, error));
  }

  function rms(buffer) {
    let sum = 0;
    for (let i = 0; i < buffer.length; i++) sum += buffer[i] * buffer[i];
    return Math.sqrt(sum / (buffer.length || 1));
  }

  // ---- Stop --------------------------------------------------------------------------------------
  function stop(reason) {
    const s = session;
    if (!s) return Promise.resolve(null);
    if (s.stopping) return s.stopping;
    s.stopped = true;
    for (const timer of s.timers) clearInterval(timer);
    post({ type: 'state', status: status() });
    s.stopping = (async () => {
      const end = (performance.now() - s.t0) / 1000;
      flush(s, Infinity);
      s.tab.reader?.cancel().catch(() => {});
      s.tab.track?.stop();
      s.tiles.stop();
      // Every voice file ends where the meeting file ends.
      await Promise.allSettled([...s.speakers.values()].map((sp) => sp.chain.then(() => silenceUntil(sp, end)).catch((error) => failed(sp, error))));
      await Promise.allSettled(s.outputs.map((o) => o.output.state === 'started' ? o.output.finalize() : o.output.cancel()));
      s.display.getTracks().forEach((t) => t.stop());
      s.micSource?.disconnect();
      await s.ctx.close().catch(() => {});
      // The names given while recording become the file names (never two files with one name).
      const taken = new Set(s.outputs.map((o) => o.name.toLowerCase()));
      for (const sp of s.speakers.values()) {
        const label = safe(sp.label);
        if (!sp.out || !label || label === `Speaker ${sp.index}`) continue;
        let name = `${label}${s.codecs.voiceExt}`;
        for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${label} (${n})${s.codecs.voiceExt}`;
        const ok = await sp.out.handle.move?.(name).then(() => true, () => false);
        if (ok) { taken.delete(sp.out.name.toLowerCase()); taken.add(name.toLowerCase()); sp.out.name = name; }
      }
      session = null;
      const saved = { folder: s.folder, reason, files: s.outputs.map((o) => o.name) };
      post({ type: 'state', status: { state: 'idle' }, saved });
      return saved;
    })();
    return s.stopping;
  }

  function dispose() { removeEventListener('message', onCommand); removeEventListener('beforeunload', onUnload); }
  Object.defineProperty(window, '__meetEnhancerRecorder', { value: { version: VERSION, status, stop, dispose }, configurable: true, writable: true });
  post({ type: 'ready' });
})();
