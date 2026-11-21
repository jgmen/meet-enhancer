/* Call recorder, in Meet's own page (MAIN world). Loaded on demand by the background
   (MEET_RECORDER_LOAD) right after vendor/mediabunny.min.js, which encodes and writes the files.
   Driven by meet-recorder-ui.js (isolated world) through window.postMessage.

   Host writes one file with tab audio and the local microphone mixed into one
   track. Separated streams writes the detected remote streams, local microphone,
   a stream report and optional video. Everything is stored locally in OPFS. */
(() => {
  'use strict';
  // A newer version (an extension update) replaces an older one, unless the older one is recording.
  const VERSION = 7;
  const prior = window.__meetEnhancerRecorder;
  if (prior && (prior.version >= VERSION || prior.status().state !== 'idle')) return;
  prior?.dispose?.();
  const MB = globalThis.Mediabunny;
  const TAG = '__meetEnhancerRec';
  const ROOT = 'meet-enhancer-recordings';
  const SPEECH = 0.01;
  const media = () => window.__meetEnhancerMedia;
  const md = navigator.mediaDevices;
  // The browser's own getDisplayMedia: meet-capture-hook.js wraps it for Meet's screen sharing.
  const displayMedia = (options) => (md.__meetEnhancerHook?.original || md.getDisplayMedia).call(md, options);

  const post = (data) => window.postMessage({ [TAG]: 'event', ...data }, location.origin);
  const fail = (code, cause) => Object.assign(new Error(code), { code, cause });
  const pad2 = (n) => String(n).padStart(2, '0');
  // File names: no path separators or characters other systems refuse, at most 60 characters.
  const safe = (text) => String(text || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);

  let session = null, starting = false;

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
      folder: s.folder, video: !!s.videoTrack, tabAudio: !!s.tabTrack, audioProvider: s.audioProvider, elapsed: (now - s.t0) / 1000,
      mic: { level: s.micLevel(), live: !!s.micTrack, source: s.micOwn ? 'device' : s.micTrack ? 'meet' : null },
      speakers: [...s.speakers.values()].map((sp) => ({ key: sp.key, label: sp.label, level: now - sp.heardAt < 300 ? sp.level : 0, talking: now - sp.heardAt < 400, seconds: sp.voiced, written: sp.pos, error: sp.error || null })),
    };
  }

  // ---- Start -------------------------------------------------------------------------------------
  async function start({ video = true, meeting = '', selectors = null, audioProvider = 'host' } = {}) {
    if (session || starting) throw fail('busy');
    if (audioProvider !== 'host' && audioProvider !== 'streams') throw fail('failed');
    if (!MB || typeof AudioEncoder === 'undefined') throw fail('unsupported');
    if (audioProvider === 'streams' && (typeof MediaStreamTrackProcessor !== 'function' || !window.__meetEnhancerAudioGraph ||
        typeof MeetStreamRecorder === 'undefined')) throw fail('streams-unsupported');
    if (!media()?.receivers().length) throw fail('no-call');
    // Chrome's "share this tab" dialog first, while the click that started this still counts as a
    // user gesture. It gives the tab's picture and sound; without "video", the picture is dropped.
    starting = true;
    let display;
    try {
      display = await displayMedia({
        video: { frameRate: { ideal: 30, max: 30 }, width: { max: 1920 }, height: { max: 1080 } },
        audio: audioProvider === 'host' || video
          ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false, suppressLocalAudioPlayback: false }
          : false,
        preferCurrentTab: true, selfBrowserSurface: 'include', systemAudio: 'exclude', surfaceSwitching: 'exclude', monitorTypeSurfaces: 'exclude',
      });
      if (!video) for (const track of display.getVideoTracks()) { display.removeTrack(track); track.stop(); }
      if (audioProvider === 'host' && !display.getAudioTracks().length) throw fail('tab-audio-required');
      session = await open({ display, meeting, selectors, audioProvider });
    } catch (error) {
      display?.getTracks().forEach((track) => track.stop());
      throw error;
    } finally { starting = false; }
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
    const mp4 = !videoCodec || videoCodec === 'avc';
    const audioCodec = aac ? 'aac' : 'opus';
    const fragmented = () => new MB.Mp4OutputFormat({ fastStart: 'fragmented', minimumFragmentDuration: 2 });
    return {
      videoCodec, audioCodec, mainAudioCodec: mp4 ? audioCodec : 'opus',
      // The meeting file: MP4 (H.264) or WebM (VP9/VP8), both written front to back.
      main: () => {
        if (!videoCodec && !aac) return new MB.OggOutputFormat();
        return mp4 ? fragmented() : new MB.WebMOutputFormat({ appendOnly: true });
      },
      mainExt: videoCodec ? (mp4 ? '.mp4' : '.webm') : (aac ? '.m4a' : '.ogg'),
      // Voice files: M4A (AAC) or Ogg (Opus).
      voice: () => aac ? fragmented() : new MB.OggOutputFormat(),
      voiceExt: aac ? '.m4a' : '.ogg',
    };
  }

  async function open({ display, meeting, selectors, audioProvider }) {
    const videoTrack = display.getVideoTracks()[0] || null;
    const tabTrack = display.getAudioTracks()[0] || null;
    const separateStreams = audioProvider === 'streams';
    const hasMain = !separateStreams || !!videoTrack;
    const codecs = await chooseCodecs(videoTrack);
    const now = new Date();
    const seconds = `m${pad2(now.getSeconds())}.${String(now.getMilliseconds()).padStart(3, '0')}`;
    const folder = safe(`${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())} ${pad2(now.getHours())}h${pad2(now.getMinutes())}${seconds}${meeting ? ` ${meeting}` : ''}`);
    const root = await navigator.storage.getDirectory();
    const dir = await (await root.getDirectoryHandle(ROOT, { create: true })).getDirectoryHandle(folder, { create: true });

    const ctx = new AudioContext({ sampleRate: 48000 });
    await ctx.resume().catch(() => {});
    const micBus = ctx.createGain();
    // Silence while the person is muted in Meet (see sync).
    const micGate = ctx.createGain();
    micGate.gain.value = 0;
    micGate.connect(micBus);
    const mixOut = hasMain && tabTrack ? ctx.createMediaStreamDestination() : null;
    if (mixOut) {
      micBus.connect(mixOut);
      ctx.createMediaStreamSource(new MediaStream([tabTrack])).connect(mixOut);
    }
    const micAnalyser = ctx.createAnalyser(); micAnalyser.fftSize = 512; micBus.connect(micAnalyser);
    const micBuffer = new Float32Array(micAnalyser.fftSize);

    const s = {
      folder, dir, codecs, ctx, micBus, micGate, display, videoTrack, tabTrack, audioProvider,
      t0: 0, stopped: false, stopping: null, outputs: [], speakers: new Map(), timers: [],
      micTrack: null, micSource: null, micOwn: false, micDevice: null, micOpening: null, micFallback: false, noCall: 0,
      remoteLoudAt: -Infinity,
      micLevel() { micAnalyser.getFloatTimeDomainData(micBuffer); return rms(micBuffer); },
    };
    // This computer's person is speaking: microphone loud and the tab (everyone else) quiet.
    const selfMoment = () => s.micLevel() > 0.02 && performance.now() - s.remoteLoudAt > 400;
    if (separateStreams) s.tiles = watchTiles(selectors || { participant: '[data-participant-id]', speaking: '[jsname="QgSmzd"]', selfTileIcons: ['frame_person', 'visual_effects'] }, selfMoment);
    try {
      const main = hasMain ? await output(s, `Meeting${codecs.mainExt}`, codecs.main()) : null;
      if (videoTrack) {
        // frameRate null: each frame the tab produces, when it produces one (a still slide makes
        // few). A fixed rate would need Mediabunny's timer Worker, which Meet's Trusted Types block.
        const source = new MB.MediaStreamVideoTrackSource(videoTrack, { codec: codecs.videoCodec, quality: MB.QUALITY_MEDIUM, sizeChangeBehavior: 'contain' }, { frameRate: null });
        main.output.addVideoTrack(source, { name: 'Meet' });
        source.errorPromise.catch((error) => broken(s, error));
      }
      if (mixOut) addAudio(s, main, mixOut, 'Everyone', codecs.mainAudioCodec);
      if (separateStreams) {
        const micOut = ctx.createMediaStreamDestination();
        micOut.channelCount = 1;
        micOut.channelCountMode = 'explicit';
        micBus.connect(micOut);
        const mic = await output(s, `You (microphone)${codecs.voiceExt}`, codecs.voice());
        addAudio(s, mic, micOut, 'You', codecs.audioCodec);
      }
      s.t0 = performance.now();
      sync(s);
      await Promise.all(s.outputs.map(({ output }) => output.start()));
      if (separateStreams) s.streams = MeetStreamRecorder.start({
        t0: s.t0,
        receivers: () => media()?.receivers() || [],
        tiles: s.tiles, mono, rms,
        onFrame(id, { pcm, rate, at, level }) {
          const sp = speaker(s, id);
          if (sp.error || sp.pending >= 200) return false;
          sp.rate = rate;
          sp.level = level;
          if (level >= SPEECH) {
            sp.heardAt = s.remoteLoudAt = performance.now();
            sp.voiced += pcm.length / rate;
          }
          write(s, sp, pcm, rate, at);
          return true;
        },
      });
    } catch (error) {
      await Promise.allSettled(s.outputs.map((o) => o.output.cancel()));
      s.tiles?.stop();
      s.stopped = true;
      await s.micOpening;
      useMic(s, null, false);
      await ctx.close().catch(() => {});
      await root.getDirectoryHandle(ROOT).then((r) => r.removeEntry(folder, { recursive: true })).catch(() => {});
      throw error;
    }
    // Chrome's "Stop sharing" bar ends the recording.
    for (const t of display.getTracks()) t.addEventListener('ended', () => void stop('screen-ended'));
    s.timers.push(setInterval(() => sync(s), 500));
    s.timers.push(setInterval(() => post({ type: 'status', status: status() }), 250));
    return s;
  }

  function addAudio(s, out, destination, name, codec) {
    const source = new MB.MediaStreamAudioTrackSource(destination.stream.getAudioTracks()[0], { codec, quality: MB.QUALITY_HIGH });
    out.output.addAudioTrack(source, { name });
    source.errorPromise.catch((error) => broken(s, error));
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
  // The microphone is recorded from the device itself, not from the track Meet sends (that one
  // carries Meet's own processing). Meet's sender only says which device is in use and whether
  // the person is muted (Meet keeps the track live and sets enabled = false; observed 2026-11-21).
  // While muted, or while Meet sends no microphone, the recording gets silence.
  // Checked twice a second. The first audio sender is the call's (a presentation's comes later).
  function sync(s) {
    if (s.stopped) return;
    const meetMic = (media()?.senders() || []).find(({ track }) => track?.kind === 'audio' && track.readyState === 'live')?.track || null;
    if (meetMic) {
      const device = meetMic.getSettings().deviceId || '';
      if (device !== s.micDevice && !s.micOpening) s.micOpening = openMic(s, device, meetMic).finally(() => { s.micOpening = null; });
      // Meet's own track is the fallback when the device could not be opened.
      if (s.micFallback && s.micTrack !== meetMic) useMic(s, meetMic, false);
    }
    if (s.micTrack?.readyState === 'ended') { useMic(s, null, false); s.micDevice = null; }
    s.micGate.gain.setTargetAtTime(meetMic?.enabled ? 1 : 0, s.ctx.currentTime, 0.015);
    // Left the call (Meet stops using its connection): the recording ends by itself.
    if (media()?.receivers().length) s.noCall = 0;
    else if (++s.noCall >= 6) void stop('call-ended');
  }

  // The same device Meet uses, without noise suppression or automatic gain. Echo cancellation
  // stays on so the call coming out of the speakers does not end up in the microphone file.
  async function openMic(s, device, meetMic) {
    s.micDevice = device;
    try {
      const stream = await md.getUserMedia({ audio: {
        ...(device ? { deviceId: { exact: device } } : {}),
        echoCancellation: true, noiseSuppression: false, autoGainControl: false,
        channelCount: 1, sampleRate: 48000,
      } });
      const track = stream.getAudioTracks()[0];
      if (s.stopped || s.micDevice !== device) { track.stop(); return; }
      s.micFallback = false;
      useMic(s, track, true);
    } catch (error) {
      console.warn('[Meet Enhancer] microphone device unavailable, recording Meet\'s microphone track', error);
      s.micFallback = true;
      if (!s.stopped) useMic(s, meetMic, false);
    }
  }

  function useMic(s, track, own) {
    if (track === s.micTrack) return;
    s.micSource?.disconnect();
    if (s.micOwn) s.micTrack?.stop();
    s.micTrack = track;
    s.micOwn = !!track && own;
    s.micSource = track ? s.ctx.createMediaStreamSource(new MediaStream([track])) : null;
    s.micSource?.connect(s.micGate);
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

  // ---- Meet's voice indicators -------------------------------------------------------------------
  // Watches the indicator of every tile (selectors from meet-map.js, sent by the UI) and keeps when
  // each one changed. Learns which participant is this computer's person: the one whose indicator
  // moves while the microphone is loud and the tab is quiet.
  function watchTiles(selectors, isSelfMoment) {
    const KEEP_MS = 5000;
    const moves = new Map();   // participant id -> [times]
    const selfVotes = new Map();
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
      if (top && max >= 5) selfId = top;
    }
    scan();
    const timers = [setInterval(scan, 1000), setInterval(learn, 100)];
    return {
      activeAround, self: () => ownTile || selfId,
      stop() { observer.disconnect(); timers.forEach(clearInterval); },
    };
  }

  // ---- Voice files -------------------------------------------------------------------------------
  function speaker(s, id) {
    let sp = s.speakers.get(id);
    if (sp) return sp;
    const index = s.speakers.size + 1;
    const defaultLabel = `Stream ${index}`;
    sp = { key: id, defaultLabel, label: defaultLabel, level: 0, heardAt: 0, voiced: 0, pos: 0, pending: 0, out: null, source: null, chain: null };
    s.speakers.set(id, sp);
    sp.chain = (async () => {
      const out = await output(s, `${defaultLabel}${s.codecs.voiceExt}`, s.codecs.voice());
      sp.source = new MB.AudioSampleSource({ codec: s.codecs.audioCodec, quality: MB.QUALITY_HIGH });
      out.output.addAudioTrack(sp.source, { name: sp.label });
      await out.output.start();
      sp.out = out;
    })().catch((error) => { failed(sp, error); sp.source = null; });
    return sp;
  }

  function rename(key, label) {
    const sp = session?.speakers.get(key);
    if (!sp || typeof label !== 'string') return;
    sp.label = label.trim().slice(0, 60) || sp.defaultLabel;
  }

  // Writes are queued per file, in order. Gaps before a frame are filled with silence, so the voice
  // stays at its moment in the meeting.
  function write(s, sp, pcm, rate, at) {
    sp.pending++;
    sp.chain = sp.chain.then(async () => {
      if (!sp.source) return;
      await silenceUntil(sp, at, rate);
      const t = Math.max(at, sp.pos);
      const sample = new MB.AudioSample({ data: pcm, format: 'f32-planar', numberOfChannels: 1, sampleRate: rate, timestamp: t });
      try { await sp.source.add(sample); } finally { sample.close(); }
      sp.pos = t + pcm.length / rate;
    }).catch((error) => failed(sp, error)).finally(() => { sp.pending--; });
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
      try { await sp.source.add(sample); } finally { sample.close(); }
      sp.pos += frames / rate;
    }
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
      const streamLog = await s.streams?.stop();
      s.tiles?.stop();
      // Every voice file ends where the meeting file ends.
      await Promise.allSettled([...s.speakers.values()].map((sp) => sp.chain.then(() => silenceUntil(sp, end, sp.rate)).catch((error) => failed(sp, error))));
      const finalized = await Promise.allSettled(s.outputs.map((o) => o.output.state === 'started' ? o.output.finalize() : o.output.cancel()));
      const failedOutputs = new Set(s.outputs.filter((_, index) => finalized[index].status === 'rejected'));
      s.display.getTracks().forEach((t) => t.stop());
      await s.micOpening;
      useMic(s, null, false);
      await s.ctx.close().catch(() => {});
      // The names given while recording become the file names (never two files with one name).
      const taken = new Set(s.outputs.map((o) => o.name.toLowerCase()));
      for (const sp of s.speakers.values()) {
        const label = safe(sp.label);
        if (!sp.out || !label || label === sp.defaultLabel) continue;
        let name = `${label}${s.codecs.voiceExt}`;
        for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${label} (${n})${s.codecs.voiceExt}`;
        const ok = await sp.out.handle.move?.(name).then(() => true, () => false);
        if (ok) { taken.delete(sp.out.name.toLowerCase()); taken.add(name.toLowerCase()); sp.out.name = name; }
      }
      const saved = { folder: s.folder, reason: failedOutputs.size ? 'error' : reason, files: s.outputs.map((o) => o.name) };
      if (streamLog) {
        const name = 'Audio streams.json';
        streamLog.files = [...s.speakers.values()].map((sp) => ({
          stream: sp.key, file: sp.out?.name ?? null, writeError: !!sp.error || failedOutputs.has(sp.out),
        }));
        saved.remoteFiles = streamLog.files.filter(({ file, writeError }) => file && !writeError).length;
        try {
          const handle = await s.dir.getFileHandle(name, { create: true });
          const writable = await handle.createWritable();
          await writable.write(JSON.stringify(streamLog, null, 2));
          await writable.close();
          saved.files.push(name);
        } catch {
          saved.streamLogError = true;
        }
      }
      session = null;
      post({ type: 'state', status: { state: 'idle' }, saved });
      return saved;
    })();
    return s.stopping;
  }

  function dispose() { removeEventListener('message', onCommand); removeEventListener('beforeunload', onUnload); }
  Object.defineProperty(window, '__meetEnhancerRecorder', { value: { version: VERSION, status, stop, dispose }, configurable: true, writable: true });
  post({ type: 'ready' });
})();
