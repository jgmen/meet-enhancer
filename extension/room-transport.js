/* Realtime transport: one WebSocket to a room on the rooms Worker, with heartbeat,
   reconnection with backoff, peer tracking and acknowledged messages.
   Knows nothing about Meet, the DOM or chrome.* APIs.

   End-to-end encryption (setCrypto, from meet-e2ee-keys.js): every message is sealed before it
   leaves and opened on arrival, so the room server only relays envelopes it cannot read. Messages
   are sealed and opened in order (each sender's order on arrival). Once encryption is required
   (requireEncryption), nothing is sent until it is set, and unsealed messages that arrive are
   dropped, except those the crypto lets through in the clear (its own key exchange). */
(() => {
  'use strict';
  const PROTOCOL = 'meet-enhancer.v1';
  const MAX_FRAME_BYTES = 64 * 1024;
  const HEARTBEAT_MS = 20000;   // the Worker answers "ping" without waking the Durable Object
  const DEAD_AFTER_MS = 45000;  // no frame for this long: assume the socket is dead
  const ACK_TIMEOUT_MS = 5000;
  // Close codes after which reconnecting cannot help.
  const FATAL = { 4401: 'unauthorized', 4001: 'replaced' };

  let encryptionRequired = false;
  const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');

  class RoomConnection {
    constructor({ url, token, WebSocketImpl = globalThis.WebSocket, backoff = {} }) {
      this.url = url; this.token = token; this.WS = WebSocketImpl;
      this.backoff = { base: 500, max: 30000, ...backoff };
      this.status = 'idle';          // idle | connecting | open | reconnecting | closed
      this.self = null;              // { participantId, role, connectionId }, assigned by the server
      this.peers = new Map();        // participantId -> peer
      this.requests = new Map();     // requestId -> { requestId, verification, at }: people asking to join
      this.listeners = new Map();
      this.pending = new Map();      // message id -> { resolve, reject, timer, sentAt }
      this.pongs = [];               // server round-trip measurements waiting for a "pong"
      this.attempt = 0;
      this.ws = null; this.retryTimer = 0; this.heartbeat = 0; this.lastSeen = 0; this.stopped = false;
      this.ready = new Promise((resolve, reject) => { this.resolveReady = resolve; this.rejectReady = reject; });
      this.ready.catch(() => {});
      this.onOnline = () => { if (this.status === 'reconnecting') { clearTimeout(this.retryTimer); this.dial(); } };
      globalThis.addEventListener?.('online', this.onOnline);
    }

    on(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
      return () => this.listeners.get(type)?.delete(fn);
    }

    emit(type, detail) {
      for (const fn of [...(this.listeners.get(type) || [])]) {
        try { fn(detail); } catch (error) { console.error('[Meet Enhancer] room listener failed', error); }
      }
    }

    setStatus(status) { if (this.status !== status) { this.status = status; this.emit('status', { status }); } }

    dial() {
      if (this.stopped) return;
      this.setStatus(this.attempt ? 'reconnecting' : 'connecting');
      let ws;
      try { ws = new this.WS(this.url, [PROTOCOL, `auth.${this.token}`]); }
      catch (error) { this.emit('error', { code: 'connect_failed', error }); this.scheduleRetry(); return; }
      this.ws = ws;
      ws.onmessage = (event) => { if (ws === this.ws) this.receive(event.data); };
      ws.onclose = (event) => { if (ws === this.ws) this.dropped(event.code, event.reason); };
      ws.onerror = () => {}; // always followed by close
    }

    receive(raw) {
      this.lastSeen = Date.now();
      if (raw === 'pong') { const now = performance.now(); for (const p of this.pongs.splice(0)) { clearTimeout(p.timer); p.resolve(now - p.sentAt); } return; }
      if (typeof raw !== 'string') return;
      let msg;
      try { msg = JSON.parse(raw); } catch { return; }
      switch (msg.type) {
        case 'welcome':
          this.attempt = 0;
          this.self = msg.self;
          this.peers = new Map((msg.peers || []).map((p) => [p.participantId, p]));
          this.requests = new Map((msg.requests || []).map((r) => [r.requestId, r]));
          this.emit('requests', [...this.requests.values()]);
          this.startHeartbeat();
          this.setStatus('open');
          this.emit('open', { self: this.self, peers: [...this.peers.values()], meeting: msg.meeting });
          this.resolveReady(this);
          break;
        case 'peer-joined':
          this.peers.set(msg.peer.participantId, msg.peer);
          this.emit('peer-joined', msg.peer);
          break;
        case 'peer-left':
          this.peers.delete(msg.peer.participantId);
          this.emit('peer-left', msg.peer);
          break;
        case 'knock':
          this.requests.set(msg.request.requestId, msg.request);
          this.emit('requests', [...this.requests.values()]);
          break;
        case 'knock-resolved':
          this.requests.delete(msg.requestId);
          this.emit('requests', [...this.requests.values()]);
          break;
        case 'msg':
          // Confirm receipt before handing over, so slow listeners do not inflate latency.
          if (msg.ack && msg.from) this.raw({ type: 'ack', id: msg.id, to: msg.from });
          this.deliver(msg);
          break;
        case 'ack': {
          const p = this.pending.get(msg.id);
          if (p) { this.pending.delete(msg.id); clearTimeout(p.timer); p.resolve({ id: msg.id, from: msg.from, rtt: performance.now() - p.sentAt }); }
          break;
        }
        case 'error': {
          const p = msg.id && this.pending.get(msg.id);
          if (p) { this.pending.delete(msg.id); clearTimeout(p.timer); p.reject(Object.assign(new Error(msg.code), { code: msg.code })); }
          this.emit('error', { code: msg.code, id: msg.id });
          break;
        }
      }
    }

    dropped(code, reason) {
      this.ws = null;
      clearInterval(this.heartbeat);
      const hadPeers = this.peers.size > 0;
      this.peers = new Map();
      if (this.requests.size) { this.requests = new Map(); this.emit('requests', []); }
      this.failPending('disconnected');
      if (hadPeers) this.emit('peers-reset', {});
      if (this.stopped) return;
      if (FATAL[code]) return this.finish(code, FATAL[code]);
      this.emit('disconnected', { code, reason });
      this.scheduleRetry();
    }

    scheduleRetry() {
      if (this.stopped) return;
      // Exponential backoff with jitter, capped; reset after the next welcome.
      const ceiling = Math.min(this.backoff.max, this.backoff.base * 2 ** this.attempt);
      const delay = Math.round(ceiling / 2 + Math.random() * ceiling / 2);
      this.attempt++;
      this.setStatus('reconnecting');
      clearTimeout(this.retryTimer);
      this.retryTimer = setTimeout(() => this.dial(), delay);
    }

    startHeartbeat() {
      clearInterval(this.heartbeat);
      this.lastSeen = Date.now();
      this.heartbeat = setInterval(() => {
        if (!this.ws) return;
        if (Date.now() - this.lastSeen > DEAD_AFTER_MS) {
          // A half-open TCP connection may never fire close; drop it ourselves.
          const ws = this.ws; this.ws = null;
          try { ws.close(4000, 'heartbeat timeout'); } catch {}
          this.dropped(1006, 'heartbeat timeout');
          return;
        }
        try { this.ws.send('ping'); } catch {}
      }, HEARTBEAT_MS);
    }

    raw(frame) {
      const text = JSON.stringify(frame);
      if (new TextEncoder().encode(text).byteLength > MAX_FRAME_BYTES) throw Object.assign(new Error('message_too_large'), { code: 'message_too_large' });
      if (this.status !== 'open' || !this.ws) throw Object.assign(new Error('not_connected'), { code: 'not_connected' });
      this.ws.send(text);
    }

    /** Encrypts every message from now on: { plain(data), seal(data, { to }), open(from, envelope) }. */
    setCrypto(crypto) { this.crypto = crypto; }

    // Sends a frame, sealing its data first when encryption is on. Not connected: throws at once,
    // as raw() does; a failure after sealing (e.g. too large) arrives as an 'error' event.
    post(frame) {
      if (this.status !== 'open' || !this.ws) throw Object.assign(new Error('not_connected'), { code: 'not_connected' });
      if (!this.crypto) {
        if (encryptionRequired) throw Object.assign(new Error('not_encrypted'), { code: 'not_encrypted' });
        this.raw(frame);
        return Promise.resolve();
      }
      if (this.crypto.plain(frame.data)) { this.raw(frame); return Promise.resolve(); }
      const crypto = this.crypto;
      const sent = (this.outbox || Promise.resolve()).then(async () => {
        const data = await crypto.seal(frame.data, { to: frame.to });
        this.raw({ ...frame, data });
      });
      this.outbox = sent.catch(() => {});
      sent.catch((error) => this.emit('error', { code: error.code || 'seal_failed', id: frame.id }));
      return sent;
    }

    // Hands a received message over, opened first when encryption is on (in order per sender).
    deliver(msg) {
      const out = { id: msg.id, from: msg.from, data: msg.data, ts: msg.ts };
      if (!this.crypto) { this.emit('message', out); return; }
      if (this.crypto.plain(msg.data)) { this.emit('message', out); return; }
      const crypto = this.crypto;
      this.inbox ??= new Map();
      const previous = this.inbox.get(msg.from) || Promise.resolve();
      const next = previous.then(async () => {
        let data;
        try { data = await crypto.open(msg.from, msg.data); } catch { return; } // not ours to read: dropped
        if (data !== undefined) this.emit('message', { ...out, data });
      });
      this.inbox.set(msg.from, next);
      void next.then(() => { if (this.inbox.get(msg.from) === next) this.inbox.delete(msg.from); });
    }

    /** Sends `data` (any JSON value) to every peer, or to one with `{ to }`. Returns the message id. */
    send(data, { to } = {}) {
      const id = randomId();
      void this.post({ type: 'msg', id, data, ...(to ? { to } : {}) }).catch(() => {});
      return id;
    }

    /** Sends to one peer and resolves with `{ id, from, rtt }` once that peer confirms receipt. */
    sendWithAck(data, { to, timeout = ACK_TIMEOUT_MS } = {}) {
      if (!to) return Promise.reject(new Error('ack_requires_recipient'));
      const id = randomId();
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { this.pending.delete(id); reject(Object.assign(new Error('ack_timeout'), { code: 'ack_timeout' })); }, timeout);
        this.pending.set(id, { resolve, reject, timer, sentAt: performance.now() });
        const fail = (error) => { clearTimeout(timer); this.pending.delete(id); reject(error); };
        try { this.post({ type: 'msg', id, data, to, ack: true }).catch(fail); }
        catch (error) { fail(error); }
      });
    }

    /** Lets someone who asked to join in (they receive their own credential), or turns them away. */
    approve(requestId) { this.raw({ type: 'approve', id: requestId }); }
    deny(requestId) { this.raw({ type: 'deny', id: requestId }); }

    /** Round trip to the server itself (the runtime answers "ping"), in milliseconds. */
    measure(timeout = 5000) {
      if (this.status !== 'open' || !this.ws) return Promise.reject(Object.assign(new Error('not_connected'), { code: 'not_connected' }));
      return new Promise((resolve, reject) => {
        const entry = { resolve, sentAt: performance.now(), timer: setTimeout(() => { this.pongs = this.pongs.filter((p) => p !== entry); reject(Object.assign(new Error('timeout'), { code: 'timeout' })); }, timeout) };
        this.pongs.push(entry);
        try { this.ws.send('ping'); } catch (error) { clearTimeout(entry.timer); this.pongs = this.pongs.filter((p) => p !== entry); reject(error); }
      });
    }

    /** Round trip to a peer through the server, in milliseconds. */
    async ping(to) { return (await this.sendWithAck({ type: 'ping' }, { to })).rtt; }

    failPending(code) {
      for (const [id, p] of this.pending) { clearTimeout(p.timer); p.reject(Object.assign(new Error(code), { code })); this.pending.delete(id); }
    }

    finish(code, reason) {
      this.stopped = true;
      clearTimeout(this.retryTimer); clearInterval(this.heartbeat);
      globalThis.removeEventListener?.('online', this.onOnline);
      this.setStatus('closed');
      this.rejectReady(Object.assign(new Error(reason), { code: reason }));
      this.emit('closed', { code, reason });
    }

    /** Drops the current socket (even one that looks open) and dials again right away. */
    redial() {
      if (this.stopped) return;
      const ws = this.ws;
      this.attempt = 0;
      if (!ws) { clearTimeout(this.retryTimer); this.dial(); return; } // waiting out a backoff
      this.ws = null;
      try { ws.close(4000, 'redial'); } catch {}
      this.dropped(1006, 'redial'); // retries after a short delay (attempt 0)
    }

    close() {
      if (this.stopped) return;
      const ws = this.ws; this.ws = null;
      try { ws?.close(1000, 'client closed'); } catch {}
      this.peers = new Map();
      this.failPending('closed');
      this.finish(1000, 'closed');
    }
  }

  /** Opens a connection; `connection.ready` resolves after the server's welcome. */
  function connect(options) {
    const connection = new RoomConnection(options);
    connection.dial();
    return connection;
  }

  globalThis.MeetRoomTransport = {
    connect, PROTOCOL, MAX_FRAME_BYTES,
    /** From now on, connections send nothing until encryption is set on them (setCrypto). */
    requireEncryption() { encryptionRequired = true; },
  };
})();
