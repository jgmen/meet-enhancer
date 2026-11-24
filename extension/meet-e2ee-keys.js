/* Proof of concept (branch e2ee-audio-poc): end-to-end keys for everything the extension shares
   between participants: the room's messages (Canvas, whiteboard, PDFs, polls, Q&A, page editing,
   names...) and, when encrypted audio is on, the call's audio. Runs over the meeting's room
   (room-transport.js) and knows nothing about Meet, the DOM or chrome.* APIs, so tests can run it
   for a virtual participant too.

   - Each instance makes an ECDH P-256 key pair; the private key cannot be exported.
   - Joining the room (and on each reconnection) it announces its public key: { t:'hello', pub }.
     Whoever gets a hello answers with its own (reply: true) and sends its own key.
   - Each instance draws its own key (32 random bytes, with a random 32-bit id) and sends it to each
     peer alone ({ t:'key' } with `to`), sealed with a key only the two of them can compute: HKDF-
     SHA-256 over their ECDH secret, salted with the meeting code and bound to both participant
     ids. From it come, by HKDF, the AES-256-GCM key for its room messages and the one for its audio.
   - Room messages (crypto, for room-transport.js setCrypto): { e2e: 1, k: key id, t: recipient
     or '*', iv, c } sealed with the sender's key; sender, recipient and key id are authenticated,
     so the server cannot pass a message off as someone else's or redirect it. A message whose key
     has not arrived yet waits for it (KEY_WAIT_MS). Only this exchange ({ ch: 'e2ee' }) travels in
     the clear: public keys and sealed keys.
   - Meet chat messages (sealText / openText, for meet-chat-e2ee.js): text sealed with the sender's
     key into a token for Meet's chat: base64url of [1][key id: 4][IV: 12][ciphertext], bound to
     the meeting code. Chat stays on screen after keys change, so every key seen in this session is
     kept for it.
   - Someone leaves: everyone draws a new key, so the one who left cannot read what follows. Peers
     get it before it is used (ROTATE_DELAY_MS).
   - Security code: 6 digits from every public key in use. Everyone seeing the same code means
     nobody, not even the room server, swapped a key on the way. People compare it in the call.

   The room's `from` comes from the server (the authenticated socket), never from the sender.

     const keys = MeetE2eeKeys.start({ post, meeting: () => code, onChange });
     connection.setCrypto(keys.crypto); keys.attach(connection);
     keys.state();              // { connected, peers, known, code }
     await keys.sealText('hi'); await keys.openText(token);  // Meet chat (null if not readable)
   post({ type: 'send-key', id, raw } | { type: 'recv-key', id, raw } | { type: 'drop-key', id })
   hands the audio keys to meet-e2ee.js (which uses them only while encrypted audio is on). */
(() => {
  'use strict';
  const CH = 'e2ee';
  const ROTATE_DELAY_MS = 1500; // a new key goes out this long before it is used
  const OLD_KEY_MS = 10000;     // a replaced key still opens what is in flight this long
  const KEY_WAIT_MS = 20000;    // a message waits this long for its sender's key
  const enc = new TextEncoder(), dec = new TextDecoder();
  const b64 = (bytes) => { const u = new Uint8Array(bytes); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  const randomId = () => { const [n] = crypto.getRandomValues(new Uint32Array(1)); return n || 1; };

  function start({ post = () => {}, meeting = () => '', onChange = () => {} }) {
    const subtle = crypto.subtle;
    let connection = null, offs = [];
    // This instance's key pair, made once.
    const identity = (async () => {
      const pair = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
      return { pair, pub: b64(await subtle.exportKey('raw', pair.publicKey)) };
    })();
    // participantId -> { pub, seal: Promise<CryptoKey>, keys: Map(id -> { message: Promise<CryptoKey> }), order: [ids] }
    const peers = new Map();
    const waiting = new Map(); // `${peer}|${id}` -> [resolve]: messages waiting for that key
    const session = new Map(); // key id -> Promise<CryptoKey>: every message key seen, for chat history
    let code = '';

    const self = () => connection?.self?.participantId || '';
    const send = (body, to) => { try { connection?.send({ ch: CH, body }, to ? { to } : {}); } catch {} };
    const changed = () => { void refreshCode().then(() => { try { onChange(state()); } catch {} }); };

    // The two keys that come from one raw key: for room messages and for audio.
    async function derive(raw) {
      const base = await subtle.importKey('raw', raw, 'HKDF', false, ['deriveBits', 'deriveKey']);
      const params = (label) => ({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: enc.encode(`meet-enhancer ${label}`) });
      return {
        message: subtle.deriveKey(params('room messages v1'), base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']),
        audio: subtle.deriveBits(params('audio v1'), base, 256),
      };
    }
    function newKey() {
      const raw = crypto.getRandomValues(new Uint8Array(32)).buffer;
      const key = { id: randomId(), raw };
      key.derived = derive(raw);
      session.set(key.id, key.derived.then((d) => d.message));
      return key;
    }
    let mine = newKey(); // this instance's key, the one it seals with
    const useAudio = (key) => { void key.derived.then(async (d) => { if (mine === key) post({ type: 'send-key', id: key.id, raw: await d.audio }); }); };
    useAudio(mine);

    // The key that seals keys between this instance and `peer`.
    async function sealKey(peer, pub) {
      const { pair } = await identity;
      const theirs = await subtle.importKey('raw', unb64(pub), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
      const bits = await subtle.deriveBits({ name: 'ECDH', public: theirs }, pair.privateKey, 256);
      const base = await subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey']);
      const [a, b] = [self(), peer].sort();
      return subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: enc.encode(`meet-enhancer e2ee ${meeting()}`), info: enc.encode(`key exchange v1|${a}|${b}`) },
        base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    }

    async function sendKeyTo(peer, key = mine) {
      const p = peers.get(peer);
      if (!p) return;
      try {
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const box = await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(`${self()}>${peer}|${key.id}`) }, await p.seal, key.raw);
        send({ t: 'key', id: key.id, iv: b64(iv), box: b64(box) }, peer);
      } catch {}
    }

    async function hello(to, reply = false) {
      const { pub } = await identity;
      send({ t: 'hello', pub, ...(reply ? { reply: true } : {}) }, to);
    }

    // A new key: to every peer now, used once they have it.
    function rotate() {
      const key = newKey();
      for (const peer of peers.keys()) void sendKeyTo(peer, key);
      setTimeout(() => { mine = key; useAudio(key); }, ROTATE_DELAY_MS);
    }

    function forget(peer) {
      const p = peers.get(peer);
      if (!p) return;
      peers.delete(peer);
      setTimeout(() => { for (const id of p.order) post({ type: 'drop-key', id }); }, OLD_KEY_MS);
    }

    async function receive({ from, data }) {
      if (!data || data.ch !== CH || !from || from === self()) return;
      const m = data.body || {};
      if (m.t === 'hello' && typeof m.pub === 'string' && m.pub.length < 200) {
        const known = peers.get(from);
        if (!known || known.pub !== m.pub) {
          // A new peer, or the same one with a new key pair (it reloaded): start over with it.
          if (known) forget(from);
          peers.set(from, { pub: m.pub, seal: sealKey(from, m.pub), keys: new Map(), order: [] });
          changed();
        }
        // In this order (the room keeps a sender's order): the peer must know this instance's
        // public key before the sealed key arrives.
        void (async () => { if (!m.reply) await hello(from, true); await sendKeyTo(from); })();
        return;
      }
      if (m.t === 'key' && Number.isInteger(m.id) && typeof m.iv === 'string' && typeof m.box === 'string') {
        const p = peers.get(from);
        if (!p || p.keys.has(m.id)) return;
        try {
          const raw = await subtle.decrypt({ name: 'AES-GCM', iv: unb64(m.iv), additionalData: enc.encode(`${from}>${self()}|${m.id}`) }, await p.seal, unb64(m.box));
          const derived = derive(raw);
          p.keys.set(m.id, { message: derived.then((d) => d.message) });
          session.set(m.id, p.keys.get(m.id).message);
          p.order.push(m.id);
          post({ type: 'recv-key', id: m.id, raw: await (await derived).audio });
          for (const resolve of waiting.get(`${from}|${m.id}`) || []) resolve();
          waiting.delete(`${from}|${m.id}`);
          // Older keys of this peer stop working a little after a newer one arrives.
          while (p.order.length > 2) {
            const old = p.order.shift();
            setTimeout(() => { p.keys.delete(old); post({ type: 'drop-key', id: old }); }, OLD_KEY_MS);
          }
          changed();
        } catch {}
      }
    }

    // ---- Room messages (room-transport.js setCrypto) ----
    const crypto_ = {
      plain: (data) => !!data && data.ch === CH,
      async seal(data, { to } = {}) {
        const key = mine, { message } = await key.derived;
        const t = to || '*';
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const c = await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(`${self()}|${t}|${key.id}`) }, await message, enc.encode(JSON.stringify(data)));
        return { e2e: 1, k: key.id, t, iv: b64(iv), c: b64(c) };
      },
      // Resolves the message, or throws: not an envelope, not for this instance, never got the key, or forged.
      async open(from, env) {
        if (!env || env.e2e !== 1 || !Number.isInteger(env.k) || typeof env.iv !== 'string' || typeof env.c !== 'string') throw new Error('not sealed');
        if (env.t !== '*' && env.t !== self()) throw new Error('not for this instance');
        let entry = peers.get(from)?.keys.get(env.k);
        if (!entry) {
          await new Promise((resolve, reject) => {
            const id = `${from}|${env.k}`;
            if (!waiting.has(id)) waiting.set(id, []);
            waiting.get(id).push(resolve);
            setTimeout(() => reject(new Error('no key')), KEY_WAIT_MS);
          });
          entry = peers.get(from)?.keys.get(env.k);
          if (!entry) throw new Error('no key');
        }
        const plain = await subtle.decrypt({ name: 'AES-GCM', iv: unb64(env.iv), additionalData: enc.encode(`${from}|${env.t}|${env.k}`) }, await entry.message, unb64(env.c));
        return JSON.parse(dec.decode(plain));
      },
    };

    // ---- Meet chat ----
    const chatData = () => enc.encode(`meet chat v1|${meeting()}`);
    const b64url = (bytes) => b64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const unb64url = (text) => unb64(text.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((text.length + 3) % 4));
    async function sealText(text) {
      const key = mine, { message } = await key.derived;
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const c = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: chatData() }, await message, enc.encode(text)));
      const out = new Uint8Array(1 + 4 + 12 + c.length);
      out[0] = 1;
      new DataView(out.buffer).setUint32(1, key.id);
      out.set(iv, 5);
      out.set(c, 17);
      return b64url(out);
    }
    // The text, or null: not a token, a key this instance never got, or forged.
    async function openText(token) {
      try {
        const bytes = unb64url(token);
        if (bytes.length < 1 + 4 + 12 + 16 || bytes[0] !== 1) return null;
        const key = session.get(new DataView(bytes.buffer, bytes.byteOffset).getUint32(1));
        if (!key) return null;
        return dec.decode(await subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(5, 17), additionalData: chatData() }, await key, bytes.subarray(17)));
      } catch { return null; }
    }

    async function refreshCode() {
      const pubs = [...peers.values()].map((p) => p.pub);
      if (!pubs.length) { code = ''; return; }
      pubs.push((await identity).pub);
      const digest = new Uint8Array(await subtle.digest('SHA-256', enc.encode(pubs.sort().join('|'))));
      const n = ((digest[0] << 24) | (digest[1] << 16) | (digest[2] << 8) | digest[3]) >>> 0;
      const digits = String(n % 1000000).padStart(6, '0');
      code = `${digits.slice(0, 3)} ${digits.slice(3)}`;
    }

    function onOpen() { void hello(); changed(); }

    function attach(next) {
      for (const off of offs) off();
      offs = [];
      connection = next;
      if (next) {
        offs = [
          next.on('open', onOpen),
          next.on('message', (m) => { void receive(m); }),
          next.on('peer-left', (p) => { if (peers.has(p.participantId)) { forget(p.participantId); rotate(); changed(); } }),
          next.on('status', () => changed()),
        ];
        if (next.status === 'open') onOpen();
      }
      changed();
    }

    function state() {
      return {
        connected: connection?.status === 'open',
        // Peers whose key arrived: those whose messages and audio this instance can read.
        peers: [...peers.values()].filter((p) => p.keys.size).length,
        known: peers.size,
        code,
      };
    }

    return { attach, crypto: crypto_, state, sealText, openText, stop() { attach(null); } };
  }

  globalThis.MeetE2eeKeys = { start };
})();
