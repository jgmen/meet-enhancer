/* Proof of concept (branch e2ee-audio-poc): end-to-end encrypted audio and video over Google Meet.
   Runs in Meet's own page (MAIN world) from document_start. Audio and video have a switch each.

   Every audio frame is encrypted after Opus encodes it and before WebRTC sends it, and decrypted
   after it arrives and before it is decoded. Meet's servers only forward the frames, so they carry
   ciphertext: people with the same key hear each other; Meet's servers (captions, recording) and
   people without the key get noise.

   Keys: each participant encrypts with its own audio key, and gets everyone else's through the
   key exchange (meet-e2ee-keys.js, over the meeting's room, with ECDH key pairs), relayed by
   meet-e2ee-bridge.js. No key is built in. In Full, frames are dropped until a key is ready, and
   senders without an encryption transform stop.

   Opus block on the wire:  [TOC byte, clear] [AES-GCM ciphertext + 16-byte tag] [IV: 12] [key id: 4] ["me" 2]
   The TOC byte (frame size and mode) stays clear, as Jitsi does, in case a server reads it. The key
   id says whose key sealed it (Meet sends several speakers on one stream). The "me" trailer tells
   encrypted blocks apart from those of people without the extension, which pass through
   unchanged. A block that does not decrypt is dropped: the decoder conceals it.

   Meet sends audio as RED (RFC 2198: the Opus frame plus copies of earlier ones, after a small
   header saying where each block starts), and its servers read that header: they forward only the
   main block to people who get plain Opus. A frame encrypted whole was dropped by Meet's servers
   (measured 2026-11-24), so the RED header stays clear, with each block encrypted on its own and
   the lengths rewritten.

   Where frames are changed (measured on Chrome 157, 2026-11-24):
   - Sending, and receiving when Chrome decodes the audio: an RTCRtpScriptTransform in a Worker.
     Chrome only runs a transform attached before media flows (attached later, it gets no frames),
     so it is attached when Meet creates its audio transceivers. That needs RTCPeerConnection's
     prototype before Meet freezes it: this file has to run at document_start.
   - Meet can also decode audio itself (its WebAssembly NetEq, seen with signed-in accounts),
     taking the frames with receiver.createEncodedStreams(). That is refused for audio while
     encryption is on, and Meet falls back to Chrome's decoder (see below).

   Video (camera and screen share, their own switch): each frame is sealed the same way, keeping
   its first bytes clear as Jitsi does (10 on a key frame, 3 otherwise: VP8's frame tag and size,
   VP9's header start), which decoders and servers read:
     [first bytes, clear] [ciphertext + tag] [IV: 12] [key id: 4] [clear bytes: 1] ["me" 3]
   Meet sends AV1, whose RTP packetizer parses the frame (OBUs): a sealed AV1 frame never decodes
   (measured: 0 frames; VP8 and VP9 sealed decode fine). So encrypted senders send VP9: AV1 is
   swapped for VP9 in setParameters (Meet picks the codec per encoding there) and right after
   negotiation; Meet keeps it (measured). An AV1 frame that still comes is dropped, never sent in
   the clear. Screen share has its own connection, made when it starts: encrypted if the switch is
   on by then.

   Automatic and Full attach transforms at connection setup. They encrypt while the corresponding
   audio or video setting is active (mirrored by meet-e2ee-bridge.js).

   Limits of this proof of concept: Meet's own code runs in this page and can hear the microphone
   and see the camera before they are encrypted (and could read the keys handed to it). */
(() => {
  'use strict';
  const KEY = '__meetEnhancerE2ee';
  const VERSION = 1;
  // The hooks on RTCPeerConnection can only be installed once, before Meet freezes it.
  if (window[KEY]) return;
  // ARMED (meet-mode.js: Automatic and Full, not Off): transforms on every audio and video
  // transceiver from the start, passing frames through until encryption is on, so it can be turned
  // on and off at any moment of the call. Meet sets its connection up on the "Ready to join?"
  // screen already, before anyone picks a mode (measured), so this is read as the page loads.
  // FLAG / VIDEO_FLAG: encrypt (Full) when the page loads; later changes come as messages.
  const FLAG = 'meetEnhancerE2eeAudio', VIDEO_FLAG = 'meetEnhancerE2eeVideo', ARMED = 'meetEnhancerE2eeArmed';
  const flagOn = (name = FLAG) => {
    try {
      const call = JSON.parse(sessionStorage.getItem('meetEnhancerCallMode'));
      if (call?.path === location.pathname && ['off', 'auto', 'full'].includes(call.mode)) {
        return name === ARMED ? call.mode !== 'off' : call.mode === 'full';
      }
    } catch {}
    try { return localStorage.getItem(name) === 'on'; } catch { return false; }
  };
  const videoOn = () => flagOn(VIDEO_FLAG);
  const armed = () => flagOn(ARMED) || flagOn(FLAG) || videoOn();

  // ---------- Frame encryption (runs in the Worker) ----------
  // state: { sendKey: { id, key }|null, keys: Map(id -> CryptoKey), active, counts, codecs, streams,
  // samples }. Returns the two TransformStream transform functions.
  function frameCrypto(state) {
    const CLEAR = 1, IV = 12, TAG = 16;
    const ID = 4;
    const MAGIC = [0x6d, 0x65, 0x02]; // "me", format 2
    const TRAILER = IV + ID + MAGIC.length;
    const MAX_RED_BLOCK = 1023; // RED's block length field has 10 bits
    const { counts } = state;

    function note(side, frame, data) {
      const meta = frame.getMetadata?.() || {};
      const mime = meta.mimeType || (meta.payloadType != null ? `pt ${meta.payloadType}` : 'unknown');
      state.codecs[side] ??= mime;
      const id = `${side} ${meta.synchronizationSource ?? '?'}`;
      state.streams[id] = (state.streams[id] || 0) + 1;
      if (state.samples.length < 12 && state.streams[id] <= 2) state.samples.push({ id, mime, len: data.length, head: Array.from(data.subarray(0, 8)) });
      return mime;
    }
    const tagged = (d) => d.length >= CLEAR + TAG + TRAILER && d[d.length - 3] === MAGIC[0] && d[d.length - 2] === MAGIC[1] && d[d.length - 1] === MAGIC[2];

    // One Opus block: [TOC clear][ciphertext + tag][IV][key id][MAGIC]. Empty blocks stay empty.
    async function seal(block, { id, key }) {
      if (!block.length) return block;
      const iv = crypto.getRandomValues(new Uint8Array(IV));
      const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: block.subarray(0, CLEAR) }, key, block.subarray(CLEAR)));
      const out = new Uint8Array(CLEAR + sealed.length + TRAILER);
      out.set(block.subarray(0, CLEAR));
      out.set(sealed, CLEAR);
      out.set(iv, CLEAR + sealed.length);
      new DataView(out.buffer).setUint32(CLEAR + sealed.length + IV, id);
      out.set(MAGIC, out.length - MAGIC.length);
      return out;
    }
    // Throws if it does not decrypt: { unknown: true } without that key (yet), else another key or damaged.
    async function open(block) {
      const ivAt = block.length - TRAILER;
      const key = state.keys.get(new DataView(block.buffer, block.byteOffset, block.length).getUint32(ivAt + IV));
      if (!key) throw { unknown: true };
      const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: block.subarray(ivAt, ivAt + IV), additionalData: block.subarray(0, CLEAR) }, key, block.subarray(CLEAR, ivAt)));
      const out = new Uint8Array(CLEAR + plain.length);
      out.set(block.subarray(0, CLEAR));
      out.set(plain, CLEAR);
      return out;
    }

    // RED (RFC 2198): a 4-byte header per earlier block (F=1, payload type, timestamp offset, length),
    // then 1 byte for the main block (F=0, payload type); then the blocks, the main one last.
    function parseRed(d) {
      const blocks = [];
      let i = 0;
      for (;;) {
        if (i >= d.length) return null;
        if (!(d[i] & 0x80)) { blocks.push({ pt: d[i] & 0x7f, main: true }); i += 1; break; }
        if (i + 4 > d.length) return null;
        blocks.push({ pt: d[i] & 0x7f, ts: (d[i + 1] << 6) | (d[i + 2] >> 2), len: ((d[i + 2] & 0x03) << 8) | d[i + 3] });
        i += 4;
      }
      for (const b of blocks) {
        if (b.main) { b.data = d.subarray(i); break; }
        if (i + b.len > d.length) return null;
        b.data = d.subarray(i, i + b.len);
        i += b.len;
      }
      return blocks;
    }
    function buildRed(blocks) {
      const size = blocks.reduce((n, b) => n + (b.main ? 1 : 4) + b.data.length, 0);
      const out = new Uint8Array(size);
      let h = 0;
      for (const b of blocks) {
        if (b.main) { out[h++] = b.pt; break; }
        out[h++] = 0x80 | b.pt;
        out[h++] = (b.ts >> 6) & 0xff;
        out[h++] = ((b.ts & 0x3f) << 2) | ((b.data.length >> 8) & 0x03);
        out[h++] = b.data.length & 0xff;
      }
      for (const b of blocks) { out.set(b.data, h); h += b.data.length; }
      return out;
    }

    async function encrypt(frame, controller) {
      counts.sent++;
      const data = new Uint8Array(frame.data);
      const mime = note('send', frame, data);
      if (!data.length) { counts.empty++; controller.enqueue(frame); return; }
      if (!state.active) { counts.clear++; controller.enqueue(frame); return; }
      // Never send it in the clear: without a key yet, or on any error, the frame is dropped.
      const sendKey = state.sendKey;
      if (!sendKey) { counts.waiting++; return; }
      try {
        let out;
        if (mime === 'audio/red') {
          const blocks = parseRed(data);
          if (!blocks) throw new Error('bad RED');
          for (const b of blocks) b.data = await seal(b.data, sendKey);
          // An earlier copy too long for RED's length field is left out (only redundancy is lost).
          out = buildRed(blocks.filter((b) => b.main || b.data.length <= MAX_RED_BLOCK));
        } else {
          out = await seal(data, sendKey);
        }
        frame.data = out.buffer;
        counts.encrypted++;
        controller.enqueue(frame);
      } catch {
        counts.errors++;
      }
    }

    async function decrypt(frame, controller) {
      counts.received++;
      const data = new Uint8Array(frame.data);
      const mime = note('recv', frame, data);
      const blocks = mime === 'audio/red' ? parseRed(data) : null;
      const sealed = blocks ? blocks.some((b) => tagged(b.data)) : tagged(data);
      if (!sealed) { counts.plain++; controller.enqueue(frame); return; }
      // Switched off, a frame from someone still in Full (the call switches over within a moment)
      // is still decrypted when its key is here; otherwise it goes on as it is.
      const active = state.active;
      try {
        let out;
        if (blocks) {
          const kept = [];
          for (const b of blocks) {
            if (!tagged(b.data)) { kept.push(b); continue; }
            try { b.data = await open(b.data); kept.push(b); } catch (error) { if (b.main) throw error; } // a bad copy is left out
          }
          out = buildRed(kept);
        } else {
          out = await open(data);
        }
        frame.data = out.buffer;
        counts.decrypted++;
        controller.enqueue(frame);
      } catch (error) {
        if (!active) { counts.passed++; controller.enqueue(frame); return; }
        // Dropped, so the decoder conceals it instead of playing noise: a key not here (yet), or
        // another key, or damaged.
        if (error?.unknown) counts.nokey++; else counts.failed++;
      }
    }

    // ---- Video: [first bytes clear][ciphertext + tag][IV][key id][clear bytes: 1][VMAGIC] ----
    const VMAGIC = [0x6d, 0x65, 0x03]; // "me", format 3 (video)
    const VTRAILER = IV + ID + 1 + VMAGIC.length;
    const SEALABLE = new Set(['video/VP8', 'video/VP9']);
    const vcounts = state.vcounts;
    const vtagged = (d) => d.length >= TAG + VTRAILER && d[d.length - 3] === VMAGIC[0] && d[d.length - 2] === VMAGIC[1] && d[d.length - 1] === VMAGIC[2];
    function vnote(side, frame) {
      const mime = frame.getMetadata?.().mimeType || 'unknown';
      state.vcodecs[side] ??= {};
      state.vcodecs[side][mime] = (state.vcodecs[side][mime] || 0) + 1;
      return mime;
    }
    async function encryptVideo(frame, controller) {
      vcounts.sent++;
      const data = new Uint8Array(frame.data);
      const mime = vnote('send', frame);
      if (!data.length) { vcounts.empty++; controller.enqueue(frame); return; }
      if (!state.videoActive) { vcounts.clear++; controller.enqueue(frame); return; }
      const sendKey = state.sendKey;
      // Never sent in the clear: no key yet, or a codec that cannot carry it (AV1): dropped.
      if (!sendKey) { vcounts.waiting++; return; }
      if (!SEALABLE.has(mime)) { vcounts.codec++; return; }
      try {
        const clear = Math.min(frame.type === 'key' ? 10 : 3, data.length);
        const iv = crypto.getRandomValues(new Uint8Array(IV));
        const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: data.subarray(0, clear) }, sendKey.key, data.subarray(clear)));
        const out = new Uint8Array(clear + sealed.length + VTRAILER);
        out.set(data.subarray(0, clear));
        out.set(sealed, clear);
        const at = clear + sealed.length;
        out.set(iv, at);
        new DataView(out.buffer).setUint32(at + IV, sendKey.id);
        out[at + IV + ID] = clear;
        out.set(VMAGIC, out.length - VMAGIC.length);
        frame.data = out.buffer;
        vcounts.encrypted++;
        controller.enqueue(frame);
      } catch {
        vcounts.errors++;
      }
    }
    async function decryptVideo(frame, controller) {
      vcounts.received++;
      const data = new Uint8Array(frame.data);
      vnote('recv', frame);
      if (!vtagged(data)) { vcounts.plain++; controller.enqueue(frame); return; }
      const active = state.videoActive; // switched off: as for audio
      try {
        const at = data.length - VTRAILER;
        const clear = data[at + IV + ID];
        if (clear > at) throw new Error('bad frame');
        const key = state.keys.get(new DataView(data.buffer, data.byteOffset, data.length).getUint32(at + IV));
        if (!key) throw { unknown: true };
        const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.subarray(at, at + IV), additionalData: data.subarray(0, clear) }, key, data.subarray(clear, at)));
        const out = new Uint8Array(clear + plain.length);
        out.set(data.subarray(0, clear));
        out.set(plain, clear);
        frame.data = out.buffer;
        vcounts.decrypted++;
        controller.enqueue(frame);
      } catch (error) {
        if (!active) { vcounts.passed++; controller.enqueue(frame); return; }
        // Dropped: the decoder asks for a new key frame.
        if (error?.unknown) vcounts.nokey++; else vcounts.failed++;
      }
    }

    return { encrypt, decrypt, encryptVideo, decryptVideo };
  }

  const newState = (active, videoActive = false) => ({
    sendKey: null, keys: new Map(), active, videoActive,
    // video: as audio, plus codec (a frame the codec cannot carry encrypted, AV1: dropped)
    vcounts: { sent: 0, encrypted: 0, clear: 0, empty: 0, waiting: 0, codec: 0, received: 0, decrypted: 0, plain: 0, passed: 0, nokey: 0, failed: 0, errors: 0 },
    vcodecs: {},
    // sent = encrypted + clear (switched off) + empty + waiting (no key yet, dropped) + errors (dropped)
    // received = decrypted + plain (not encrypted) + passed (switched off) + nokey + failed
    counts: { sent: 0, encrypted: 0, clear: 0, empty: 0, waiting: 0, received: 0, decrypted: 0, plain: 0, passed: 0, nokey: 0, failed: 0, errors: 0 },
    codecs: {}, streams: {}, samples: [],
  });

  // ---------- Worker: the RTCRtpScriptTransforms ----------
  // active: the switch when the Worker is made (later changes come as messages), so no frame
  // leaves in the clear while the first message is on its way.
  function workerMain(frameCrypto, newState, active, videoActive) {
    const state = newState(active, videoActive);
    const { encrypt, decrypt, encryptVideo, decryptVideo } = frameCrypto(state);
    // Keys arrive raw and are imported in order (a key dropped right after it came must stay dropped).
    const importKey = (raw) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
    let queue = Promise.resolve();
    self.onmessage = ({ data }) => {
      if (!data) return;
      if ('active' in data) state.active = !!data.active;
      if ('videoActive' in data) state.videoActive = !!data.videoActive;
      if ('revision' in data) state.revision = data.revision;
      queue = queue.then(async () => {
        if (data.clear) { state.sendKey = null; state.keys.clear(); }
        if (data.sendKey) state.sendKey = { id: data.sendKey.id, key: await importKey(data.sendKey.raw) };
        if (data.recvKey) state.keys.set(data.recvKey.id, await importKey(data.recvKey.raw));
        if (data.dropKey) state.keys.delete(data.dropKey);
      }).catch(() => { state.counts.errors++; });
    };
    setInterval(() => self.postMessage({ counts: state.counts, codecs: state.codecs, streams: state.streams, samples: state.samples, sendKey: !!state.sendKey, keys: state.keys.size, video: state.vcounts, vcodecs: state.vcodecs, revision: state.revision }), 1000);
    self.onrtctransform = ({ transformer }) => {
      const send = transformer.options?.side === 'send', video = transformer.options?.kind === 'video';
      const transform = video ? (send ? encryptVideo : decryptVideo) : (send ? encrypt : decrypt);
      transformer.readable
        .pipeThrough(new TransformStream({ transform }))
        .pipeTo(transformer.writable)
        .catch(() => {
          (video ? state.vcounts : state.counts).errors++;
          if (send) self.postMessage({ failedSender: transformer.options.id });
        });
    };
  }

  // The switch and the keys (raw, from the key exchange), handed to the Worker.
  const page = { active: flagOn(), video: videoOn(), revision: 0 };
  const ring = { send: null, recv: new Map() }; // send: { id, raw }; recv: id -> raw
  let worker = null, report = null; // report: the worker's latest counters
  let workerFailed = false, nextSenderId = 0;
  const outgoing = new Map(); // sender -> transceiver and its original encryption transform
  const incoming = new Map(); // receiver -> its decryption transform
  const closedForProtection = new Set();
  const encryptionOn = (kind) => (kind === 'video' ? page.video : page.active);
  function keyMessage(m) {
    if (m.type === 'send-key') { ring.send = { id: m.id, raw: m.raw }; worker?.postMessage({ sendKey: ring.send }); }
    else if (m.type === 'recv-key') { ring.recv.set(m.id, m.raw); worker?.postMessage({ recvKey: { id: m.id, raw: m.raw } }); }
    else if (m.type === 'drop-key') { ring.recv.delete(m.id); worker?.postMessage({ dropKey: m.id }); }
    else if (m.type === 'clear') { ring.send = null; ring.recv.clear(); worker?.postMessage({ clear: true }); }
  }

  // Meet requires Trusted Types for script URLs; its CSP does not restrict policy names.
  let policy = null;
  function scriptURL(url) {
    if (!window.trustedTypes?.createPolicy) return url;
    policy ??= trustedTypes.createPolicy('meet-enhancer-e2ee', {
      createScriptURL: (s) => (s.startsWith(`blob:${location.origin}/`) ? s : ''),
    });
    return policy.createScriptURL(url);
  }

  function ensureWorker() {
    if (worker) return worker;
    const blob = new Blob([`(${workerMain})(${frameCrypto}, ${newState}, ${page.active}, ${page.video});`], { type: 'text/javascript' });
    worker = new Worker(scriptURL(URL.createObjectURL(blob)), { name: 'meet-enhancer-e2ee' });
    worker.onmessage = ({ data }) => {
      if (data.failedSender === undefined) { report = data; return; }
      for (const [sender, entry] of outgoing) {
        if (entry.id !== data.failedSender) continue;
        entry.failed = true;
        checkSender(sender, entry);
        break;
      }
    };
    worker.onerror = worker.onmessageerror = failWorker;
    sendMode();
    if (ring.send) worker.postMessage({ sendKey: ring.send });
    for (const [id, raw] of ring.recv) worker.postMessage({ recvKey: { id, raw } });
    return worker;
  }

  let ours = false; // true while this file sets a transform (diagnostics below)
  let guardsSending = false;
  function attach(object, side, kind, id) {
    if (!object || workerFailed || typeof RTCRtpScriptTransform !== 'function') return null;
    try {
      if (object.transform) return null;
      ours = true;
      const transform = new RTCRtpScriptTransform(ensureWorker(), { side, kind, id });
      object.transform = transform;
      return object.transform === transform ? transform : null;
    } catch (error) {
      console.warn('[Meet Enhancer] e2ee could not attach', side, error);
      return null;
    } finally {
      ours = false;
    }
  }

  function isProtected(sender, entry) {
    return !!entry.transform && !workerFailed && !entry.failed && sender.transform === entry.transform;
  }

  function checkSender(sender, entry, hasTrack = sender.track?.readyState === 'live' || entry.replacing > 0 || !guardsSending) {
    if (!encryptionOn(entry.kind) || !hasTrack || entry.pc.signalingState === 'closed') return;
    if (entry.blocked || isProtected(sender, entry)) return;
    entry.blocked = true;
    // A transform can only be trusted if it was installed before the sender started. Stopping
    // the transceiver also prevents a pending replaceTrack from starting it without protection.
    try { entry.transceiver.stop(); } catch {
      closedForProtection.add(entry.kind);
      entry.pc.close();
    }
  }

  function failWorker() {
    workerFailed = true;
    for (const [sender, entry] of outgoing) checkSender(sender, entry);
  }

  // Remember even senders created in Off. A later switch to Full must stop unprotected ones.
  function consider(pc, transceiver) {
    if (!transceiver) return;
    const { sender, receiver } = transceiver;
    const kind = receiver.track?.kind;
    if (kind !== 'audio' && kind !== 'video') return;
    let entry = outgoing.get(sender);
    if (!entry) {
      entry = { pc, transceiver, kind, id: nextSenderId++, transform: null, replacing: 0 };
      outgoing.set(sender, entry);
      if (armed() && guardsSending) entry.transform = attach(sender, 'send', kind, entry.id);
      if (armed()) incoming.set(receiver, { pc, kind, transform: attach(receiver, 'recv', kind) });
    }
    checkSender(sender, entry);
    if (kind === 'video' && page.video && isProtected(sender, entry) && !entry.blocked) preferVp9(sender);
  }

  // ---------- Encrypted video goes as VP9 (AV1 cannot carry it) ----------
  const isSealable = (codec) => /^video\/(VP8|VP9)$/i.test(codec?.mimeType || '');
  const vp9Of = (codecs = []) => codecs.find((c) => /^video\/VP9$/i.test(c.mimeType) && !/profile-id=[123]/.test(c.sdpFmtpLine || ''))
    || codecs.find((c) => /^video\/VP8$/i.test(c.mimeType)) || null;
  // Meet picks the codec per encoding: in its parameters, AV1 (or any other) becomes VP9 while
  // video is encrypted. Meet's own choice is kept, and given back when encryption goes off.
  const meetCodecs = new Map(); // sender -> the codecs Meet had chosen, per encoding
  function rewrite(params, sender) {
    const vp9 = vp9Of(params?.codecs);
    if (!vp9 || !params.encodings) return false;
    let changed = false;
    if (sender && params.encodings.some((e) => !isSealable(e.codec))) meetCodecs.set(sender, params.encodings.map((e) => e.codec));
    for (const e of params.encodings) if (!isSealable(e.codec)) { e.codec = vp9; changed = true; }
    return changed;
  }
  function restoreCodecs() {
    for (const [sender, codecs] of meetCodecs) {
      meetCodecs.delete(sender);
      try {
        const params = sender.getParameters();
        params.encodings.forEach((e, i) => { const c = codecs[i]; e.codec = c && params.codecs.some((x) => x.mimeType === c.mimeType && x.sdpFmtpLine === c.sdpFmtpLine) ? c : undefined; if (!e.codec) delete e.codec; });
        Promise.resolve(originalSetParameters.call(sender, params)).catch(() => {});
      } catch {}
    }
  }
  let originalSetParameters = null;
  function preferVp9(sender) {
    if (!sender || !originalSetParameters) return;
    let params;
    try { params = sender.getParameters(); } catch { return; }
    // Before negotiation there are no codecs yet: done again after it (scan).
    if (!params.codecs?.length || !rewrite(params, sender)) return;
    Promise.resolve(originalSetParameters.call(sender, params)).catch((error) => count(`video VP9 not set: ${error.name}`));
  }
  try {
    const proto = RTCRtpSender.prototype;
    if (!Object.isFrozen(proto)) {
      originalSetParameters = proto.setParameters;
      proto.setParameters = { setParameters(params) {
        if (page.video && outgoing.get(this)?.kind === 'video' && rewrite(params, this)) count('video codec set by Meet: swapped for VP9');
        return originalSetParameters.apply(this, arguments);
      } }.setParameters;
    }
  } catch {}
  function scan(pc) {
    for (const transceiver of pc.getTransceivers()) consider(pc, transceiver);
  }

  // ---------- Hooks on RTCPeerConnection (before Meet freezes it) ----------
  let hooked = false;
  const onTrack = (event) => consider(event.currentTarget, event.transceiver);
  const listening = new WeakSet();
  function listen(pc) {
    if (listening.has(pc)) return;
    listening.add(pc);
    try { pc.addEventListener('track', onTrack); } catch {}
  }
  try {
    const proto = RTCPeerConnection.prototype;
    if (Object.isFrozen(proto)) throw new Error('unavailable');
    const original = {
      addTransceiver: proto.addTransceiver,
      addTrack: proto.addTrack,
      setRemoteDescription: proto.setRemoteDescription,
      setLocalDescription: proto.setLocalDescription,
    };
    // Shorthand methods keep the browser's names and are not constructors, like the originals.
    const wrapped = {
      addTransceiver() {
        listen(this);
        const transceiver = original.addTransceiver.apply(this, arguments);
        consider(this, transceiver);
        return transceiver;
      },
      addTrack() {
        listen(this);
        const sender = original.addTrack.apply(this, arguments);
        scan(this);
        return sender;
      },
      setRemoteDescription() {
        listen(this);
        scan(this);
        const done = original.setRemoteDescription.apply(this, arguments);
        void done.then(() => scan(this), () => {});
        return done;
      },
      setLocalDescription() {
        listen(this);
        scan(this);
        const done = original.setLocalDescription.apply(this, arguments);
        void done.then(() => scan(this), () => {});
        return done;
      },
    };
    for (const name of Object.keys(wrapped)) {
      const descriptor = Object.getOwnPropertyDescriptor(proto, name);
      Object.defineProperty(proto, name, { ...descriptor, value: wrapped[name] });
    }
    hooked = true;
  } catch {
    hooked = false;
  }

  // ---------- Meet's own decoder: createEncodedStreams() ----------
  // With some accounts Meet decodes audio itself (WebAssembly NetEq): it takes the received frames
  // with receiver.createEncodedStreams(), which replaces our transform, and hands the streams to its
  // own Worker. A stream with our decryption in between reached that Worker but played silence, even
  // passing frames through untouched (measured 2026-11-24): only Chrome's own stream works there.
  // So while encryption is on, audio refuses it: Meet then falls back to Chrome's decoder (its
  // <audio> elements), where our transform decrypts, as with accounts that never use NetEq.
  const others = {}; // diagnostics: what Meet does with the encoded frames
  const count = (id) => { others[id] = (others[id] || 0) + 1; };
  const noEncryption = () => new DOMException('Outgoing media encryption is unavailable.', 'InvalidStateError');
  const senderProto = globalThis.RTCRtpSender?.prototype;
  const replace = senderProto && Object.getOwnPropertyDescriptor(senderProto, 'replaceTrack');
  const senderTransform = senderProto && Object.getOwnPropertyDescriptor(senderProto, 'transform');
  if (hooked && replace?.configurable && senderTransform?.configurable && senderTransform.set) {
    Object.defineProperty(senderProto, 'replaceTrack', { ...replace, value: { replaceTrack(track) {
      const entry = outgoing.get(this);
      if (track && encryptionOn(track.kind) && (!entry || entry.blocked || !isProtected(this, entry))) {
        if (entry) checkSender(this, entry, true);
        return Promise.reject(noEncryption());
      }
      const done = replace.value.apply(this, arguments);
      if (track && entry) {
        entry.replacing++;
        const settled = () => { entry.replacing--; checkSender(this, entry); };
        void done.then(settled, settled);
      }
      return done;
    } }.replaceTrack });
    guardsSending = true;
  }
  for (const [side, Class] of [['recv', globalThis.RTCRtpReceiver], ['send', globalThis.RTCRtpSender]]) {
    const proto = Class?.prototype;
    if (!proto || Object.isFrozen(proto)) continue;
    const createEncodedStreams = proto.createEncodedStreams;
    if (typeof createEncodedStreams === 'function') {
      proto.createEncodedStreams = { createEncodedStreams() {
        let kind = null;
        try { kind = this.track?.kind; } catch {}
        if ((kind === 'audio' || kind === 'video') && armed()) {
          count(`${side} createEncodedStreams ${kind} refused`);
          throw new DOMException('Encoded streams are not available.', 'InvalidStateError');
        }
        count(`${side} createEncodedStreams ${kind}`);
        return createEncodedStreams.apply(this, arguments);
      } }.createEncodedStreams;
    }
    const descriptor = Object.getOwnPropertyDescriptor(proto, 'transform');
    if (descriptor?.set && descriptor.configurable) {
      Object.defineProperty(proto, 'transform', { ...descriptor, set: Object.getOwnPropertyDescriptor({ set transform(value) {
        if (!ours) {
          count(`${side} transform set by Meet${value ? '' : ' (null)'}`);
          const entry = side === 'send' && outgoing.get(this);
          if (entry && encryptionOn(entry.kind) && entry.transform && value !== entry.transform
              && entry.pc.signalingState !== 'closed' && entry.transceiver.direction !== 'stopped') throw noEncryption();
        }
        return descriptor.set.call(this, value);
      } }, 'transform').set });
    }
  }

  function sendMode() {
    try { worker?.postMessage({ active: page.active, videoActive: page.video, revision: page.revision }); }
    catch { failWorker(); }
  }

  function setMedia(active, videoActive) {
    const videoChanged = page.video !== videoActive;
    if (page.active === active && !videoChanged) return;
    page.active = active;
    page.video = videoActive;
    page.revision++;
    for (const [sender, entry] of outgoing) checkSender(sender, entry);
    sendMode();
    if (!videoChanged) return;
    if (page.video) {
      for (const [sender, entry] of outgoing) {
        if (entry.kind === 'video' && !entry.blocked && isProtected(sender, entry)) preferVp9(sender);
      }
    } else restoreCodecs();
  }
  function setActive(on) { setMedia(!!on, page.video); }
  function setVideoActive(on) { setMedia(page.active, !!on); }

  function mediaStatus(kind) {
    let senders = 0, receivers = 0, blocked = Number(closedForProtection.has(kind));
    for (const [sender, entry] of outgoing) {
      if (entry.pc.signalingState === 'closed') { outgoing.delete(sender); meetCodecs.delete(sender); continue; }
      if (entry.kind !== kind) continue;
      if (entry.blocked) blocked++;
      else if (sender.track?.readyState === 'live' && isProtected(sender, entry)) senders++;
    }
    for (const [receiver, entry] of incoming) {
      if (entry.pc.signalingState === 'closed') { incoming.delete(receiver); continue; }
      if (entry.kind === kind && entry.transform && receiver.transform === entry.transform && receiver.track?.readyState === 'live') receivers++;
    }
    return { senders, receivers, blocked, active: encryptionOn(kind) };
  }

  function status() {
    return {
      version: VERSION,
      hooked,
      flag: flagOn(),
      armed: armed(),
      ...mediaStatus('audio'),
      workerReady: !workerFailed && report?.revision === page.revision,
      counts: report?.counts ?? null,
      codecs: report?.codecs ?? {},
      streams: report?.streams ?? {},
      samples: report?.samples ?? [],
      sendKey: !!report?.sendKey,
      keys: ring.recv.size,
      video: {
        flag: videoOn(), ...mediaStatus('video'),
        counts: report?.video ?? null, codecs: report?.vcodecs ?? {},
      },
      others: { ...others },
    };
  }

  // The extension's content script (meet-e2ee-bridge.js) talks to this page through postMessage.
  addEventListener('message', (event) => {
    const d = event.data;
    if (event.source !== window || !d || typeof d.__meetEnhancerE2ee !== 'string') return;
    if (d.__meetEnhancerE2ee === 'media') setMedia(!!(d.active ?? page.active), !!(d.video ?? page.video));
    else if (d.__meetEnhancerE2ee === 'key' && d.key && (d.key.type === 'clear' || Number.isInteger(d.key.id)) && (d.key.raw === undefined || d.key.raw instanceof ArrayBuffer)) keyMessage(d.key);
    else if (d.__meetEnhancerE2ee === 'status?') window.postMessage({ __meetEnhancerE2ee: 'status', id: d.id, status: status() }, location.origin);
  });

  Object.defineProperty(window, KEY, { value: { version: VERSION, status, setActive, setVideoActive, key: keyMessage }, configurable: true });
})();
