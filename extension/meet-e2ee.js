/* Proof of concept (branch e2ee-audio-poc): end-to-end encrypted audio over Google Meet.
   Runs in Meet's own page (MAIN world) from document_start.

   Every audio frame is encrypted after Opus encodes it and before WebRTC sends it, and decrypted
   after it arrives and before it is decoded. Meet's servers only forward the frames, so they carry
   ciphertext: people with the same key hear each other; Meet's servers (captions, recording) and
   people without the key get noise.

   Keys: each participant encrypts with its own audio key, and gets everyone else's through the
   key exchange (meet-e2ee-keys.js, over the meeting's room, with ECDH key pairs), relayed by
   meet-e2ee-bridge.js. No key is built in. Without its own key yet, nothing is sent (silence),
   never audio in the clear.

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

   It acts when localStorage "meetEnhancerE2eeAudio" is "on" as Meet creates the call's connections
   (set by meet-e2ee-bridge.js from the settings popup's switch). Turning the switch off during the
   call stops encrypting and decrypting at once (frames pass through).

   Limits of this proof of concept: video is not encrypted; Meet's own code runs in this page and
   can hear the microphone before it is encrypted (and could read the audio keys handed to it). */
(() => {
  'use strict';
  const KEY = '__meetEnhancerE2ee';
  const VERSION = 1;
  // The hooks on RTCPeerConnection can only be installed once, before Meet freezes it.
  if (window[KEY]) return;
  const FLAG = 'meetEnhancerE2eeAudio';
  const flagOn = () => { try { return localStorage.getItem(FLAG) === 'on'; } catch { return false; } };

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
      // Switched off: encrypted frames go on as they are (what Meet's servers get).
      if (!state.active) { counts.passed++; controller.enqueue(frame); return; }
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
        // Dropped, so the decoder conceals it instead of playing noise: a key not here (yet), or
        // another key, or damaged.
        if (error?.unknown) counts.nokey++; else counts.failed++;
      }
    }

    return { encrypt, decrypt };
  }

  const newState = (active) => ({
    sendKey: null, keys: new Map(), active,
    // sent = encrypted + clear (switched off) + empty + waiting (no key yet, dropped) + errors (dropped)
    // received = decrypted + plain (not encrypted) + passed (switched off) + nokey + failed
    counts: { sent: 0, encrypted: 0, clear: 0, empty: 0, waiting: 0, received: 0, decrypted: 0, plain: 0, passed: 0, nokey: 0, failed: 0, errors: 0 },
    codecs: {}, streams: {}, samples: [],
  });

  // ---------- Worker: the RTCRtpScriptTransforms ----------
  // active: the switch when the Worker is made (later changes come as messages), so no frame
  // leaves in the clear while the first message is on its way.
  function workerMain(frameCrypto, newState, active) {
    const state = newState(active);
    const { encrypt, decrypt } = frameCrypto(state);
    // Keys arrive raw and are imported in order (a key dropped right after it came must stay dropped).
    const importKey = (raw) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
    let queue = Promise.resolve();
    self.onmessage = ({ data }) => {
      if (!data) return;
      if ('active' in data) state.active = !!data.active;
      queue = queue.then(async () => {
        if (data.clear) { state.sendKey = null; state.keys.clear(); }
        if (data.sendKey) state.sendKey = { id: data.sendKey.id, key: await importKey(data.sendKey.raw) };
        if (data.recvKey) state.keys.set(data.recvKey.id, await importKey(data.recvKey.raw));
        if (data.dropKey) state.keys.delete(data.dropKey);
      }).catch(() => { state.counts.errors++; });
    };
    setInterval(() => self.postMessage({ counts: state.counts, codecs: state.codecs, streams: state.streams, samples: state.samples, sendKey: !!state.sendKey, keys: state.keys.size }), 1000);
    self.onrtctransform = ({ transformer }) => {
      const send = transformer.options?.side === 'send';
      transformer.readable
        .pipeThrough(new TransformStream({ transform: send ? encrypt : decrypt }))
        .pipeTo(transformer.writable)
        .catch(() => { state.counts.errors++; });
    };
  }

  // The switch and the keys (raw, from the key exchange), handed to the Worker.
  const page = { active: flagOn() };
  const ring = { send: null, recv: new Map() }; // send: { id, raw }; recv: id -> raw
  let worker = null, report = null; // report: the worker's latest counters
  const attached = { send: new Set(), recv: new Set() };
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
    const blob = new Blob([`(${workerMain})(${frameCrypto}, ${newState}, ${page.active});`], { type: 'text/javascript' });
    worker = new Worker(scriptURL(URL.createObjectURL(blob)), { name: 'meet-enhancer-e2ee' });
    worker.onmessage = ({ data }) => { report = data; };
    worker.postMessage({ active: page.active });
    if (ring.send) worker.postMessage({ sendKey: ring.send });
    for (const [id, raw] of ring.recv) worker.postMessage({ recvKey: { id, raw } });
    return worker;
  }

  let ours = false; // true while this file sets a transform (diagnostics below)
  function attach(object, side) {
    if (!object || attached[side].has(object) || object.transform) return;
    try {
      ours = true;
      object.transform = new RTCRtpScriptTransform(ensureWorker(), { side });
      attached[side].add(object);
    } catch (error) {
      console.warn('[Meet Enhancer] e2ee could not attach', side, error);
    } finally {
      ours = false;
    }
  }

  // An audio transceiver Meet just created or negotiated: both directions, before media flows.
  function consider(transceiver) {
    if (!transceiver || !flagOn()) return;
    let kind = null;
    try { kind = transceiver.receiver.track?.kind; } catch {}
    if (kind !== 'audio') return;
    attach(transceiver.sender, 'send');
    attach(transceiver.receiver, 'recv');
  }
  function scan(pc) { try { for (const t of pc.getTransceivers()) consider(t); } catch {} }

  // ---------- Hooks on RTCPeerConnection (before Meet freezes it) ----------
  let hooked = false;
  const onTrack = (event) => consider(event.transceiver);
  const listening = new WeakSet();
  function listen(pc) {
    if (listening.has(pc)) return;
    listening.add(pc);
    try { pc.addEventListener('track', onTrack); } catch {}
  }
  try {
    const proto = RTCPeerConnection.prototype;
    if (typeof RTCRtpScriptTransform !== 'function' || Object.isFrozen(proto)) throw new Error('unavailable');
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
        consider(transceiver);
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
        const done = original.setRemoteDescription.apply(this, arguments);
        Promise.resolve(done).then(() => scan(this), () => {});
        return done;
      },
      setLocalDescription() {
        listen(this);
        const done = original.setLocalDescription.apply(this, arguments);
        Promise.resolve(done).then(() => scan(this), () => {});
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
  for (const [side, Class] of [['recv', globalThis.RTCRtpReceiver], ['send', globalThis.RTCRtpSender]]) {
    const proto = Class?.prototype;
    if (!proto || Object.isFrozen(proto)) continue;
    const createEncodedStreams = proto.createEncodedStreams;
    if (typeof createEncodedStreams === 'function') {
      proto.createEncodedStreams = { createEncodedStreams() {
        let kind = null;
        try { kind = this.track?.kind; } catch {}
        if (kind === 'audio' && flagOn()) {
          count(`${side} createEncodedStreams audio refused`);
          throw new DOMException('Encoded streams are not available.', 'InvalidStateError');
        }
        count(`${side} createEncodedStreams ${kind}`);
        return createEncodedStreams.apply(this, arguments);
      } }.createEncodedStreams;
    }
    const descriptor = Object.getOwnPropertyDescriptor(proto, 'transform');
    if (descriptor?.set && descriptor.configurable) {
      Object.defineProperty(proto, 'transform', { ...descriptor, set: Object.getOwnPropertyDescriptor({ set transform(value) {
        if (!ours) count(`${side} transform set by Meet${value ? '' : ' (null)'}`);
        return descriptor.set.call(this, value);
      } }, 'transform').set });
    }
  }

  function setActive(on) {
    page.active = !!on;
    worker?.postMessage({ active: page.active });
  }

  function status() {
    const live = (set) => [...set].filter((o) => { try { return o.track?.readyState !== 'ended'; } catch { return false; } }).length;
    return {
      version: VERSION,
      hooked,
      flag: flagOn(),
      active: page.active,
      senders: live(attached.send),
      receivers: live(attached.recv),
      counts: report?.counts ?? null,
      codecs: report?.codecs ?? {},
      streams: report?.streams ?? {},
      samples: report?.samples ?? [],
      sendKey: !!ring.send,
      keys: ring.recv.size,
      others: { ...others },
    };
  }

  // The extension's content script (meet-e2ee-bridge.js) talks to this page through postMessage.
  addEventListener('message', (event) => {
    const d = event.data;
    if (event.source !== window || !d || typeof d.__meetEnhancerE2ee !== 'string') return;
    if (d.__meetEnhancerE2ee === 'set') setActive(d.active);
    else if (d.__meetEnhancerE2ee === 'key' && d.key && (d.key.type === 'clear' || Number.isInteger(d.key.id)) && (d.key.raw === undefined || d.key.raw instanceof ArrayBuffer)) keyMessage(d.key);
    else if (d.__meetEnhancerE2ee === 'status?') window.postMessage({ __meetEnhancerE2ee: 'status', id: d.id, status: status() }, location.origin);
  });

  Object.defineProperty(window, KEY, { value: { version: VERSION, status, setActive, key: keyMessage }, configurable: true });
})();
