/* Capture of the call's decoded remote audio, one voice at a time.

   Meet sends the call's sound in a few streams (3, measured 2026-12-18) that it hands to whoever is
   speaking, so a stream is not a person. What stays with a person is the contributing source (CSRC)
   in the packets: the same one when Meet moves them to another stream and when they start or stop
   sharing their screen. So the sound goes out by CSRC ("csrc-<n>"), whatever stream it came in. A
   stream that names no CSRC goes out under its own key.

   The sound of a shared screen is a voice of its own, with a new CSRC each time someone shares. With
   groupPresentations all of them go out under one key, PRESENTATION: a new voice is held for a moment
   until its tile is known (vote), or, with everyone talking at once, until it is clear whether it
   started together with a presentation. If that cannot be told it goes out as a person's, so
   nobody's voice is lost; and a voice recognized later changes file then. */
var MeetStreamRecorder = (() => {
  'use strict';
  const POLL_MS = 200;
  const MAX_EVENTS = 20000;
  const SPEECH = 0.012;
  const SIGNAL = 0.00001;
  // Meet adds this contributing source to the voice it considers the main one; it is no one's.
  const MAIN_VOICE = 42;
  const PRESENTATION = 'presentation';
  const UNKNOWN_MS = 1000;      // how long a stream may play before it says whose sound it is
  const HOLD_SPEECH_MS = 4000;  // a new voice waits for its tile this long from its first loud moment…
  const HOLD_MS = 20000;        // …and at most this long
  // A new presentation's tile looks like a person's at first, and shows up around its sound.
  const NEW_TILE_MS = 3500;
  const validId = (id) => Number.isInteger(id) && id >= 0 && id <= 0xffffffff;

  function start({ t0, receivers, tiles, mono, rms, onFrame, groupPresentations = false }) {
    const graph = window.__meetEnhancerAudioGraph;
    const active = new Map(), nativeIds = new WeakMap(), clocks = new Map();
    const participantIds = new Map(), mappings = new Map();
    const voices = new Map();     // voice key -> { key, heardAt, route, held, … }
    const identified = new Map(); // voice key -> Meet's participant id (tile)
    const ends = new Map();       // key given to onFrame -> where its sound ends, in seconds
    const events = [], tasks = new Set();
    let nextNativeId = 0, stopped = false, droppedEvents = 0, pcmDrops = 0;
    const ms = (now = performance.now()) => Math.max(0, Math.round(now - t0));
    const log = (event) => {
      if (events.length >= MAX_EVENTS) { droppedEvents++; return; }
      events.push({ ms: ms(), ...event });
    };

    function nativeStreams() {
      const seen = new Set();
      const streams = [];
      for (const { object, track } of receivers()) {
        if (track?.kind !== 'audio' || track.readyState !== 'live' || seen.has(track.id)) continue;
        seen.add(track.id);
        let id = nativeIds.get(track);
        if (!id) { nativeIds.set(track, id = { id: ++nextNativeId, ssrc: null }); }
        const latest = sourcesOf(object, 'getSynchronizationSources')
          .reduce((best, source) => !best || source.timestamp > best.timestamp ? source : best, null);
        if (validId(latest?.source)) id.ssrc = latest.source;
        streams.push({
          key: `receiver-${id.id}`, path: 'webrtc', ssrc: id.ssrc,
          metadata: () => ({ seenAt: performance.now(), sources: sourcesOf(object, 'getContributingSources') }),
          tap() { const clone = track.clone(); return { track: clone, close: () => clone.stop() }; },
        });
      }
      return streams;
    }

    function sourcesOf(receiver, method) {
      try { return receiver[method]?.() || []; } catch { return []; }
    }

    function streams() {
      const outputs = graph?.outputs() || [];
      if (!outputs.length) return nativeStreams();
      const ids = new Map();
      // Deduplicate a known SSRC within its decoder. Independent decoders can
      // reuse an RTP identifier. Native receivers are a fallback path.
      return outputs.reverse().flatMap((out) => {
        let known = ids.get(out.node);
        if (!known) ids.set(out.node, known = new Set());
        if (out.ssrc !== null && known.has(out.ssrc)) return [];
        if (out.ssrc !== null) known.add(out.ssrc);
        return [{ ...out, tap: () => graph.tap(out) }];
      });
    }

    function startStream(stream) {
      const tap = stream.tap();
      let reader;
      try {
        reader = new MediaStreamTrackProcessor({ track: tap.track, maxBufferSize: 24 }).readable.getReader();
      } catch (error) {
        tap.close();
        throw error;
      }
      const state = { ...stream, tap, reader, offset: null, hadAudio: false, voice: null, early: [], earlySince: 0 };
      const task = read(state).finally(() => {
        state.done = true;
        tap.close();
        tasks.delete(task);
      });
      tasks.add(task);
      log({ event: 'opened', stream: stream.key, path: stream.path, ssrc: stream.ssrc });
      return state;
    }

    async function read(state) {
      try {
        while (!state.closed && !stopped) {
          const { done, value } = await state.reader.read();
          if (done) break;
          try {
            if (state.closed || stopped || state.isCurrent?.() === false) break;
            const now = performance.now(), rate = value.sampleRate;
            const duration = value.numberOfFrames / rate;
            const wall = (now - t0) / 1000 - duration;
            const timestamp = value.timestamp / 1e6;
            if (state.offset === null) {
              const shared = clocks.get(state.path);
              state.offset = shared !== undefined && Math.abs(shared + timestamp - wall) < 0.1 ? shared : wall - timestamp;
              if (shared === undefined) clocks.set(state.path, state.offset);
            }
            let at = timestamp + state.offset;
            if (Math.abs(at - wall) > 0.25) {
              state.offset = wall - timestamp;
              at = wall;
            }
            const pcm = mono(value), level = rms(pcm);
            if (!state.hadAudio && level < SIGNAL) continue;
            state.hadAudio = true;
            hear(state, { pcm, rate, at, level }, now);
          } finally { value.close(); }
        }
      } catch {
        log({ event: 'read-error', stream: state.key });
      } finally { state.reader.releaseLock(); }
    }

    // ---- Voices ----
    // Whose sound a stream is playing now. Between packets it is still the last one's.
    function voiceOf(state, now) {
      const csrcs = [...new Set(contributors(state, now).map(({ csrc }) => csrc))];
      if (csrcs.length === 1) state.voice = `csrc-${csrcs[0]}`;
      else if (csrcs.length && !csrcs.some((csrc) => state.voice === `csrc-${csrc}`)) state.voice = state.key;
      return state.voice;
    }

    function hear(state, frame, now) {
      let key = voiceOf(state, now);
      if (!key) {
        state.earlySince ||= now;
        if (now - state.earlySince < UNKNOWN_MS) { state.early.push(frame); return; }
        key = state.voice = state.key;
      }
      flushEarly(state, now);
      toVoice(key, frame, now);
    }
    function flushEarly(state, now = performance.now()) {
      for (const frame of state.early.splice(0)) toVoice(state.voice || state.key, frame, now);
    }

    function toVoice(key, frame, now) {
      let voice = voices.get(key);
      if (!voice) {
        if (frame.level < SIGNAL) return;
        voices.set(key, voice = { key, heardAt: -Infinity, route: groupPresentations ? null : key, held: [], heldSince: now, speechSince: 0, near: new Map() });
      }
      if (frame.level >= SPEECH) { voice.heardAt = now; voice.speechSince ||= now; }
      if (voice.route) { emit(voice.route, frame); return; }
      voice.held.push(frame);
      settle(voice, now);
    }

    // Decides where a held voice goes and lets its sound out.
    function settle(voice, now, force = false) {
      if (!groupPresentations) return;
      const tile = identified.get(voice.key), was = voice.route;
      if (tile && tiles.presentations().has(tile)) voice.route = PRESENTATION;
      else if (tile && now - tiles.seenSince(tile) >= NEW_TILE_MS) voice.route = voice.key;
      else if (!was && (force || now - voice.heldSince >= HOLD_MS || (voice.speechSince && now - voice.speechSince >= HOLD_SPEECH_MS))) {
        voice.route = startedWithPresentation(voice) ? PRESENTATION : voice.key;
      }
      if (voice.route === was) return;
      log({ event: 'voice', voice: voice.key, output: voice.route });
      for (const frame of joined(voice.held.splice(0))) emit(voice.route, frame);
    }

    // Someone else's presentation with sound appeared as this voice did, and no other new voice did.
    function startedWithPresentation(voice) {
      const known = new Set(identified.values());
      return [...tiles.presentations()].some((id) => {
        const since = tiles.seenSince(id), around = ({ heldSince }) => Math.abs(heldSince - since) <= NEW_TILE_MS;
        return !tiles.ownPresentations().has(id) && !known.has(id) && (voice.near.get(id) || 0) >= 3 && around(voice) &&
          ![...voices.values()].some((other) => other !== voice && !identified.has(other.key) && around(other));
      });
    }

    // Held frames (10 ms each) let out together, in pieces of up to 1 s: the writer refuses a long queue.
    function joined(frames) {
      const pieces = [];
      for (const frame of frames) {
        const last = pieces.at(-1);
        if (last && last.rate === frame.rate && last.length + frame.pcm.length <= frame.rate && Math.abs(last.at + last.length / last.rate - frame.at) < 0.003) {
          last.parts.push(frame.pcm); last.length += frame.pcm.length; last.level = Math.max(last.level, frame.level);
        } else pieces.push({ at: frame.at, rate: frame.rate, level: frame.level, parts: [frame.pcm], length: frame.pcm.length });
      }
      return pieces.map(({ at, rate, level, parts, length }) => {
        const pcm = new Float32Array(length);
        let offset = 0;
        for (const part of parts) { pcm.set(part, offset); offset += part.length; }
        return { pcm, rate, at, level };
      });
    }

    // Trims duplicate or overlapping samples (a clock correction, a voice changing streams, the
    // start of the meeting). Gaps are filled by the recording writer.
    function emit(key, { pcm, rate, at, level }) {
      const end = ends.get(key) ?? 0;
      if (Math.abs(end - at) < 0.003) at = end;
      const trim = Math.max(0, Math.round((end - at) * rate));
      if (trim >= pcm.length) return;
      const begin = Math.max(end, at + trim / rate);
      ends.set(key, begin + (pcm.length - trim) / rate);
      if (onFrame(key, { pcm: pcm.subarray(trim), rate, at: begin, level }) === false) pcmDrops++;
    }

    function closeStream(state) {
      state.closed = true;
      flushEarly(state);
      if (!state.done) void state.reader.cancel().catch(() => {});
      log({ event: 'closed', stream: state.key, audio: state.hadAudio });
    }

    // The sources in the stream's latest packet (the browser also lists those of the last seconds).
    function contributors(state, now) {
      const snapshot = state.metadata();
      if (!snapshot || now - snapshot.seenAt > 1200) return [];
      const recent = snapshot.sources.flatMap(({ source, timestamp }) => {
        if (!validId(source) || source === MAIN_VOICE || !Number.isFinite(timestamp)) return [];
        const relative = timestamp > 1e12 ? timestamp - performance.timeOrigin : timestamp;
        const age = now - relative;
        return age >= -150 && age < 1200 ? [{ csrc: source, at: relative }] : [];
      });
      const latest = Math.max(...recent.map(({ at }) => at));
      return recent.filter(({ at }) => latest - at < 10).map(({ csrc, at }) => ({ csrc, lastMs: ms(at) })).sort((a, b) => a.csrc - b.csrc);
    }

    const loudVoices = (now) => [...voices.values()].filter(({ heardAt }) => now - heardAt <= POLL_MS * 1.5).map(({ key }) => key);

    // Which tile a voice belongs to: the one moving when only that voice is heard, or the only one
    // left once the voices and tiles already known are set aside.
    function vote(now) {
      const loud = loudVoices(now);
      const moving = [...tiles.activeAround(now, 300).keys()].filter((id) => id !== tiles.self() && !tiles.ownPresentations().has(id));
      for (const key of loud) {
        const { near } = voices.get(key);
        for (const id of moving) near.set(id, (near.get(id) || 0) + 1);
      }
      const known = new Set(identified.values());
      const voicesLeft = loud.filter((key) => !identified.has(key)), tilesLeft = moving.filter((id) => !known.has(id));
      const [key, id] = loud.length === 1 && moving.length === 1 ? [loud[0], moving[0]]
        : voicesLeft.length === 1 && tilesLeft.length === 1 ? [voicesLeft[0], tilesLeft[0]] : [];
      if (!key) return;
      let votes = mappings.get(key);
      if (!votes) { votes = new Map(); mappings.set(key, votes); }
      if (!participantIds.has(id)) participantIds.set(id, `participant-${participantIds.size + 1}`);
      votes.set(id, (votes.get(id) || 0) + 1);
      const [first, second] = [...votes].sort((a, b) => b[1] - a[1]);
      if (first[1] >= 3 && (!second || first[1] >= 3 * second[1])) identified.set(key, first[0]);
      else identified.delete(key);
    }

    function association(now) {
      const mixed = [...active.values()].some((state) => contributors(state, now).length > 1);
      if (!mixed) vote(now);
      for (const state of active.values()) {
        const sources = contributors(state, now);
        const csrcs = sources.map(({ csrc }) => csrc);
        const tile = identified.get(state.voice);
        const status = csrcs.length > 1 ? 'multiple-contributors' : tile ? 'inferred' : mappings.get(state.voice)?.size > 1 ? 'ambiguous' : 'unassigned';
        const participant = status === 'inferred' ? participantIds.get(tile) : null;
        const signature = JSON.stringify([csrcs, status, participant]);
        if (signature === state.signature) continue;
        state.signature = signature;
        log({ event: 'association', stream: state.key, voice: state.voice, ssrc: state.ssrc, sources, status, participant });
      }
      for (const voice of voices.values()) settle(voice, now);
    }

    function poll() {
      const next = streams();
      const keys = new Set(next.map(({ key }) => key));
      for (const [key, state] of active) {
        if (keys.has(key)) continue;
        if (state) closeStream(state);
        active.delete(key);
      }
      for (const stream of next) {
        const running = active.get(stream.key);
        if (running) running.ssrc = stream.ssrc;
        if (active.has(stream.key)) continue;
        try { active.set(stream.key, startStream(stream)); }
        catch { log({ event: 'tap-error', stream: stream.key, path: stream.path }); }
      }
      association(performance.now());
    }

    poll();
    const timer = setInterval(poll, POLL_MS);
    return {
      /** Meet's participant id (tile) inferred for a voice, or null. */
      speakerOf: (key) => identified.get(key) ?? null,
      /** Voices loud in the last moment (their keys). */
      loud: () => loudVoices(performance.now()),
      async stop() {
        stopped = true;
        clearInterval(timer);
        for (const state of active.values()) closeStream(state);
        await Promise.all(tasks);
        const now = performance.now();
        for (const voice of voices.values()) settle(voice, now, true);
        return { version: 2, durationMs: ms(), droppedEvents, pcmDrops, events };
      },
    };
  }

  // ---- Meet's voice indicators -------------------------------------------------------------------
  // Watches the indicator of every tile (selectors from meet-map.js, sent by the UI) and keeps when
  // each one changed. Learns which participant is this computer's person: the one whose indicator
  // moves while the microphone is loud and the tab is quiet. Shared by the recorder and the
  // transcriber (meet-transcriber.js).
  function watchTiles(selectors, isSelfMoment) {
    const KEEP_MS = 5000;
    const moves = new Map();   // participant id -> [times]
    const selfVotes = new Map();
    const watched = new WeakSet();
    const presented = new Set(), ownPresented = new Set(); // ids of every presentation seen, and of this computer's
    const iconsOf = (tile) => [...tile.querySelectorAll('i')].map((i) => i.textContent.trim());
    const presentationTiles = () => [...document.querySelectorAll(selectors.participant)].flatMap((tile) => {
      if (tile.getAttribute('role') === 'listitem') return []; // a People panel row
      const icons = iconsOf(tile);
      return icons.some((icon) => selectors.presentationTileIcons?.includes(icon))
        ? [{ id: tile.getAttribute('data-participant-id'), own: !icons.includes(selectors.tileMenuIcon) }] : [];
    });
    function notePresentations() {
      for (const { id, own } of presentationTiles()) { presented.add(id); if (own) ownPresented.add(id); else ownPresented.delete(id); }
    }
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
    const since = new Map(); // participant id -> when its tile was first seen; 0 for those there from the start
    function scan(first = false) {
      notePresentations();
      for (const tile of document.querySelectorAll(selectors.participant)) {
        const id = tile.getAttribute('data-participant-id');
        if (id && !since.has(id)) since.set(id, first ? 0 : performance.now());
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
    scan(true);
    const timers = [setInterval(scan, 500), setInterval(learn, 100)];
    return {
      activeAround, self: () => ownTile || selfId,
      /** Ids of the presentations seen so far (Meet never reuses one), and of this computer's own. */
      presentations: () => presented,
      ownPresentations: () => ownPresented,
      /** When a tile was first seen. */
      seenSince: (id) => since.get(id) ?? performance.now(),
      stop() { observer.disconnect(); timers.forEach(clearInterval); },
    };
  }

  return { start, watchTiles, PRESENTATION };
})();
