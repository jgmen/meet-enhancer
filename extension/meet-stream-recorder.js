/* Experimental capture of decoded remote streams. A stream can change speakers
   or include more than one contributor. Attribution is separate from the PCM. */
var MeetStreamRecorder = (() => {
  'use strict';
  const POLL_MS = 200;
  const MAX_EVENTS = 20000;
  const SPEECH = 0.012;
  const SIGNAL = 0.00001;
  const validId = (id) => Number.isInteger(id) && id >= 0 && id <= 0xffffffff;

  function start({ t0, receivers, tiles, mono, rms, onFrame }) {
    const graph = window.__meetEnhancerAudioGraph;
    const active = new Map(), nativeIds = new WeakMap(), clocks = new Map();
    const participantIds = new Map(), mappings = new Map();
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
          key: `receiver-${id.id}-${id.ssrc ?? 'unknown'}`, path: 'webrtc', ssrc: id.ssrc,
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
      const state = { ...stream, tap, reader, level: 0, heardAt: -Infinity, end: 0, offset: null, hadAudio: false };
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
            state.level = level;
            if (level >= SPEECH) state.heardAt = now;
            if (!state.hadAudio && level < SIGNAL) continue;
            state.hadAudio = true;
            // Trim duplicate/overlapping samples at a clock correction or at the
            // start of the meeting. Gaps are filled by the recording writer.
            if (Math.abs(state.end - at) < 0.003) at = state.end;
            const trim = Math.max(0, Math.round((state.end - at) * rate));
            if (trim >= pcm.length) continue;
            const start = Math.max(state.end, at + trim / rate);
            state.end = start + (pcm.length - trim) / rate;
            if (onFrame(state.key, { pcm: pcm.subarray(trim), rate, at: start, level }) === false) pcmDrops++;
          } finally { value.close(); }
        }
      } catch {
        log({ event: 'read-error', stream: state.key });
      } finally { state.reader.releaseLock(); }
    }

    function closeStream(state) {
      state.closed = true;
      if (!state.done) void state.reader.cancel().catch(() => {});
      log({ event: 'closed', stream: state.key, audio: state.hadAudio });
    }

    function contributors(state, now) {
      const snapshot = state.metadata();
      if (!snapshot || now - snapshot.seenAt > 1200) return [];
      return snapshot.sources.flatMap(({ source, timestamp }) => {
        if (!validId(source) || !Number.isFinite(timestamp)) return [];
        const relative = timestamp > 1e12 ? timestamp - performance.timeOrigin : timestamp;
        const age = now - relative;
        return age >= -150 && age < 1200 ? [{ csrc: source, lastMs: ms(relative) }] : [];
      }).sort((a, b) => a.csrc - b.csrc);
    }

    function association(now) {
      const loud = [...active.values()].filter(({ heardAt }) => now - heardAt <= POLL_MS * 1.5);
      const visible = [...tiles.activeAround(now, 300).keys()].filter((id) => id !== tiles.self());
      for (const state of active.values()) {
        const sources = contributors(state, now);
        const csrcs = [...new Set(sources.map(({ csrc }) => csrc))];
        const key = csrcs.length === 1 ? `csrc-${csrcs[0]}` : state.key;
        let votes = mappings.get(key);
        if (loud.length === 1 && loud[0] === state && visible.length === 1 && csrcs.length < 2) {
          if (!votes) { votes = new Map(); mappings.set(key, votes); }
          const id = visible[0];
          if (!participantIds.has(id)) participantIds.set(id, `participant-${participantIds.size + 1}`);
          votes.set(id, (votes.get(id) || 0) + 1);
        }
        const [first, second] = [...(votes || [])].sort((a, b) => b[1] - a[1]);
        const identified = first?.[1] >= 3 && (!second || first[1] >= 3 * second[1]);
        const status = csrcs.length > 1 ? 'multiple-contributors' : identified ? 'inferred' : second ? 'ambiguous' : 'unassigned';
        const participant = status === 'inferred' ? participantIds.get(first[0]) : null;
        // The tile (Meet's participant id) behind the stream right now, for live labels (speakerOf).
        state.tile = status === 'inferred' ? first[0] : null;
        const signature = JSON.stringify([csrcs, status, participant]);
        if (signature === state.signature) continue;
        state.signature = signature;
        log({ event: 'association', stream: state.key, ssrc: state.ssrc, sources, status, participant });
      }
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
        if (active.has(stream.key)) continue;
        try { active.set(stream.key, startStream(stream)); }
        catch { log({ event: 'tap-error', stream: stream.key, path: stream.path }); }
      }
      association(performance.now());
    }

    poll();
    const timer = setInterval(poll, POLL_MS);
    return {
      /** Meet's participant id (tile) inferred for a stream right now, or null. */
      speakerOf: (key) => active.get(key)?.tile ?? null,
      /** Streams loud in the last moment (their keys). */
      loud: () => [...active.values()].filter(({ heardAt }) => performance.now() - heardAt <= POLL_MS * 1.5).map(({ key }) => key),
      async stop() {
        stopped = true;
        clearInterval(timer);
        for (const state of active.values()) closeStream(state);
        await Promise.all(tasks);
        return { version: 1, durationMs: ms(), droppedEvents, pcmDrops, events };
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

  return { start, watchTiles };
})();
