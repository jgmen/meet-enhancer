// Meet Enhancer rooms: one Durable Object per Google Meet code relays messages between the
// extension instances authorized for that meeting. The meeting code only names the room;
// access needs a participant token, obtained with the group's access key ("enter": creates the
// room if needed, no approval), or the older ways: creating the room, redeeming its invite, or
// asking to join ("knock") and being approved by a participant already in the room.
import { DurableObject } from 'cloudflare:workers';
import { PRIVACY_HTML } from './privacy.js';

const MEETING_CODE = /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/;
const PROTOCOL = 'meet-enhancer.v1';
const MAX_FRAME_BYTES = 64 * 1024;
const MAX_BODY_BYTES = 1024;
const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
const EMPTY_ROOM_TTL_MS = 30 * 60 * 1000;
const RATE_WINDOW_MS = 1000;
const RATE_MAX = 60;
const MAX_PENDING_REQUESTS = 10;
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin');
    const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
    // Browsers always send Origin on CORS and WebSocket requests; other pages are refused.
    // Non-browser clients can forge it, so this is not authorization, only cross-site hygiene.
    if (origin && !allowed.includes(origin)) return json(403, { error: 'origin_not_allowed' });
    const cors = origin ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {};
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: { ...cors, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '600' } });
    }
    if (url.pathname === '/privacy') return new Response(PRIVACY_HTML, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } });
    if (url.pathname === '/health') return json(200, { ok: true }, cors);

    const match = url.pathname.match(/^\/rooms\/([^/]+)(?:\/(join|invite|enter|ws))?$/);
    if (!match) return json(404, { error: 'not_found' }, cors);
    const [, code, action = 'create'] = match;
    if (!MEETING_CODE.test(code)) return json(400, { error: 'invalid_meeting_code' }, cors);
    const room = env.ROOMS.get(env.ROOMS.idFromName(code));

    if (action === 'ws') {
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return json(426, { error: 'websocket_required' }, cors);
      return room.fetch(request);
    }
    if (request.method !== 'POST') return json(405, { error: 'method_not_allowed' }, cors);
    const body = await readBody(request);
    if (body === null) return json(400, { error: 'invalid_body' }, cors);
    if (action === 'enter') {
      // Access key of the group (ACCESS_KEYS, a Worker secret): straight in, no host, no approval.
      const keys = (env.ACCESS_KEYS || '').split(',').map((s) => s.trim()).filter(Boolean);
      if (!keys.length) return json(404, { error: 'keys_disabled' }, cors);
      if (typeof body.key !== 'string' || !(await matchesAny(body.key, keys))) return json(403, { error: 'invalid_key' }, cors);
      const result = await room.enter(code);
      return json(result.status, result.body, cors);
    }
    const token = bearer(request);
    const result = action === 'create' ? await room.create(code)
      : action === 'join' ? await room.join(typeof body.invite === 'string' ? body.invite : '')
      : await room.rotateInvite(token);
    return json(result.status, result.body, cors);
  },
};

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS participants (
        id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, role TEXT NOT NULL,
        created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);`);
    // Answered by the runtime without waking a hibernated object.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    this.rates = new Map(); // in-memory only; resets when the object hibernates
  }

  meta(key) { return this.sql.exec('SELECT value FROM meta WHERE key = ?', key).toArray()[0]?.value ?? null; }

  async create(code) {
    const invite = randomToken(), inviteHash = await sha256(invite);
    const member = await this.newMember('owner');
    // Check and write with no await in between, so concurrent creates cannot both win.
    if (this.meta('code')) return { status: 409, body: { error: 'room_exists' } };
    this.sql.exec('INSERT INTO meta (key, value) VALUES (?, ?), (?, ?), (?, ?)', 'code', code, 'invite_hash', inviteHash, 'created_at', String(Date.now()));
    this.insertMember(member);
    await this.ctx.storage.setAlarm(Date.now() + EMPTY_ROOM_TTL_MS);
    return { status: 201, body: { ...member.public, invite } };
  }

  /** Anyone with the group's key: creates the room on first use, then adds an equal member. */
  async enter(code) {
    const member = await this.newMember('member');
    // No await between the check and the writes: two people entering at once create it once.
    if (!this.meta('code')) {
      this.sql.exec('INSERT INTO meta (key, value) VALUES (?, ?), (?, ?)', 'code', code, 'created_at', String(Date.now()));
    }
    this.insertMember(member);
    // Nobody connected yet: the room still expires if nobody ever connects.
    if (!this.members().length) await this.ctx.storage.setAlarm(Date.now() + EMPTY_ROOM_TTL_MS);
    return { status: 201, body: member.public };
  }

  async join(invite) {
    const hash = await sha256(invite);
    const expected = this.meta('invite_hash');
    if (!expected) return { status: 404, body: { error: 'room_not_found' } };
    if (!invite || hash !== expected) return { status: 403, body: { error: 'invalid_invite' } };
    const member = await this.newMember('guest');
    this.insertMember(member);
    return { status: 201, body: member.public };
  }

  async rotateInvite(token) {
    // Every participant is equal: anyone in the room can issue a new invite (they can already
    // approve join requests). The new invite replaces the previous one.
    const member = await this.authenticate(token);
    if (!member) return { status: 401, body: { error: 'unauthorized' } };
    const invite = randomToken();
    // A room opened with the access key has no invite until someone asks for one.
    this.sql.exec('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)', 'invite_hash', await sha256(invite));
    return { status: 200, body: { invite } };
  }

  async newMember(role) {
    const token = randomToken(), id = crypto.randomUUID(), expiresAt = Date.now() + TOKEN_TTL_MS;
    return { id, role, tokenHash: await sha256(token), expiresAt, public: { participantId: id, token, role, expiresAt } };
  }

  insertMember(m) {
    this.sql.exec('INSERT INTO participants (id, token_hash, role, created_at, expires_at) VALUES (?, ?, ?, ?, ?)', m.id, m.tokenHash, m.role, Date.now(), m.expiresAt);
  }

  async authenticate(token) {
    if (typeof token !== 'string' || !ID.test(token)) return null;
    const hash = await sha256(token);
    const row = this.sql.exec('SELECT id, role FROM participants WHERE token_hash = ? AND expires_at > ?', hash, Date.now()).toArray()[0];
    return row ? { id: row.id, role: row.role } : null;
  }

  // WebSocket upgrade. The token travels as a subprotocol ("auth.<token>"): browsers cannot set
  // headers on WebSockets, and this keeps it out of URLs and access logs.
  async fetch(request) {
    const offered = (request.headers.get('Sec-WebSocket-Protocol') || '').split(',').map((s) => s.trim());
    if (!offered.includes(PROTOCOL)) return new Response('Unsupported protocol', { status: 400 });
    const [client, server] = Object.values(new WebSocketPair());
    const headers = { 'Sec-WebSocket-Protocol': PROTOCOL };
    if (offered.includes('knock')) return this.knock(client, server, headers);
    const member = await this.authenticate(offered.find((p) => p.startsWith('auth.'))?.slice(5));
    if (!member) {
      // Accept, then close with an application code: a failed handshake would look like a network error.
      server.accept();
      server.close(4401, 'unauthorized');
      return new Response(null, { status: 101, webSocket: client, headers });
    }
    const now = Date.now();
    this.sql.exec('DELETE FROM participants WHERE expires_at <= ?', now);
    this.sql.exec('UPDATE participants SET expires_at = ? WHERE id = ?', now + TOKEN_TTL_MS, member.id);

    // One live connection per participant: a newer tab replaces the older one.
    const replaced = this.open().filter((ws) => this.info(ws).participantId === member.id);
    for (const ws of replaced) { ws.serializeAttachment({ ...this.info(ws), replaced: true }); try { ws.close(4001, 'replaced'); } catch {} }

    const self = { participantId: member.id, role: member.role, connectionId: crypto.randomUUID(), joinedAt: now };
    this.ctx.acceptWebSocket(server, [member.id]);
    server.serializeAttachment(self);
    server.send(JSON.stringify({ type: 'welcome', self, peers: this.peers(member.id), requests: this.requests(), meeting: this.meta('code') }));
    if (!replaced.length) this.broadcast({ type: 'peer-joined', peer: self }, member.id);
    await this.ctx.storage.deleteAlarm();
    return new Response(null, { status: 101, webSocket: client, headers });
  }

  // Asking to join without a credential. The socket waits until a participant approves or
  // denies it; on approval the credential is sent over this same socket, so only the requester
  // receives it. The 4-digit code, chosen here, lets people confirm in the call who is asking.
  knock(client, server, headers) {
    const refuse = (code, reason) => { server.accept(); server.close(code, reason); return new Response(null, { status: 101, webSocket: client, headers }); };
    if (!this.meta('code')) return refuse(4404, 'room_not_found');
    const pending = this.pending();
    if (pending.length >= MAX_PENDING_REQUESTS) return refuse(4429, 'too_many_requests');
    const used = new Set(pending.map((ws) => this.info(ws).verification));
    let verification;
    do { verification = String(crypto.getRandomValues(new Uint32Array(1))[0] % 10000).padStart(4, '0'); } while (used.has(verification));
    const request = { requestId: crypto.randomUUID(), verification, at: Date.now() };
    this.ctx.acceptWebSocket(server, [`knock:${request.requestId}`]);
    server.serializeAttachment({ pending: true, ...request });
    server.send(JSON.stringify({ type: 'knock-pending', request }));
    this.broadcast({ type: 'knock', request });
    return new Response(null, { status: 101, webSocket: client, headers });
  }

  async decide(ws, self, msg) {
    const target = this.pending().find((s) => this.info(s).requestId === msg.id);
    if (!target) return this.reject(ws, 'request_not_found', msg.id);
    const request = this.info(target);
    // Marked before any await, so two participants deciding at once cannot both act.
    target.serializeAttachment({ ...request, decided: true });
    const approved = msg.type === 'approve';
    if (approved) {
      const member = await this.newMember('guest');
      this.insertMember(member);
      send(target, { type: 'approved', ...member.public });
      try { target.close(4002, 'approved'); } catch {}
    } else {
      send(target, { type: 'denied' });
      try { target.close(4003, 'denied'); } catch {}
    }
    this.broadcast({ type: 'knock-resolved', requestId: msg.id, approved, by: self.participantId });
  }

  async webSocketMessage(ws, message) {
    const self = this.info(ws);
    // Pending (knocking) sockets have no participant: they cannot send anything.
    if (!self.participantId || self.replaced) return;
    if (typeof message !== 'string') return this.reject(ws, 'binary_not_supported');
    if (new TextEncoder().encode(message).byteLength > MAX_FRAME_BYTES) return this.reject(ws, 'message_too_large');
    let msg;
    try { msg = JSON.parse(message); } catch { msg = undefined; }
    const id = typeof msg?.id === 'string' && ID.test(msg.id) ? msg.id : undefined;
    // Rejections carry the message id when there is one, so senders can fail fast.
    if (!this.withinRate(self.connectionId)) return this.reject(ws, 'rate_limited', id);
    if (msg === undefined) return this.reject(ws, 'invalid_json');
    const error = validate(msg);
    if (error) return this.reject(ws, error, id);

    if (msg.type === 'approve' || msg.type === 'deny') return this.decide(ws, self, msg);
    // The envelope is rebuilt here: `from` comes from the authenticated socket, never the client.
    const out = msg.type === 'msg'
      ? { type: 'msg', id: msg.id, from: self.participantId, data: msg.data, ack: msg.ack === true, ts: Date.now() }
      : { type: 'ack', id: msg.id, from: self.participantId };
    if (msg.to) {
      const targets = this.open().filter((s) => this.info(s).participantId === msg.to && !this.info(s).replaced);
      if (!targets.length) return this.reject(ws, 'peer_not_found', msg.id);
      for (const s of targets) send(s, out);
    } else {
      this.broadcast(out, self.participantId);
    }
  }

  async webSocketClose(ws, code) {
    try { ws.close(code === 1005 || code === 1006 ? 1000 : code, 'closing'); } catch {}
    await this.leave(ws);
  }

  async webSocketError(ws) { await this.leave(ws); }

  async leave(ws) {
    const self = this.info(ws);
    if (self.pending) {
      if (!self.decided) this.broadcast({ type: 'knock-resolved', requestId: self.requestId, approved: false, cancelled: true });
      return;
    }
    this.rates.delete(self.connectionId);
    const rest = this.members().filter((s) => s !== ws);
    if (self.participantId && !self.replaced && !rest.some((s) => this.info(s).participantId === self.participantId)) {
      this.broadcast({ type: 'peer-left', peer: { participantId: self.participantId, connectionId: self.connectionId } }, self.participantId, rest);
    }
    if (!rest.length) await this.ctx.storage.setAlarm(Date.now() + EMPTY_ROOM_TTL_MS);
  }

  // A room nobody has used for EMPTY_ROOM_TTL_MS is deleted: invites and tokens stop working,
  // and the meeting code becomes free again.
  async alarm() {
    if (this.members().length) return;
    for (const ws of this.pending()) { try { ws.close(4404, 'room_closed'); } catch {} }
    await this.ctx.storage.deleteAll();
  }

  open() { return this.ctx.getWebSockets().filter((ws) => ws.readyState === WebSocket.OPEN); }
  members() { return this.open().filter((ws) => { const p = this.info(ws); return p.participantId && !p.replaced; }); }
  pending() { return this.open().filter((ws) => { const p = this.info(ws); return p.pending && !p.decided; }); }
  requests() { return this.pending().map((ws) => { const { requestId, verification, at } = this.info(ws); return { requestId, verification, at }; }); }
  info(ws) { try { return ws.deserializeAttachment() || {}; } catch { return {}; } }

  peers(exceptId) {
    const seen = new Map();
    for (const ws of this.open()) {
      const p = this.info(ws);
      if (p.participantId && !p.replaced && p.participantId !== exceptId) seen.set(p.participantId, p);
    }
    return [...seen.values()];
  }

  broadcast(message, exceptId, sockets = this.members()) {
    for (const ws of sockets) {
      const p = this.info(ws);
      if (p.participantId && p.participantId !== exceptId && !p.replaced) send(ws, message);
    }
  }

  reject(ws, code, id) { send(ws, { type: 'error', code, ...(id ? { id } : {}) }); }

  withinRate(key) {
    const now = Date.now();
    const r = this.rates.get(key);
    if (!r || now - r.start >= RATE_WINDOW_MS) { this.rates.set(key, { start: now, count: 1 }); return true; }
    return ++r.count <= RATE_MAX;
  }
}

export function validate(msg) {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return 'invalid_message';
  if (!['msg', 'ack', 'approve', 'deny'].includes(msg.type)) return 'invalid_type';
  if (typeof msg.id !== 'string' || !ID.test(msg.id)) return 'invalid_id';
  if (msg.type === 'approve' || msg.type === 'deny') return UUID.test(msg.id) ? null : 'invalid_id';
  if (msg.to !== undefined && (typeof msg.to !== 'string' || !UUID.test(msg.to))) return 'invalid_recipient';
  if (msg.type === 'ack' && !msg.to) return 'invalid_recipient';
  if (msg.type === 'msg' && (msg.data === undefined || msg.data === null)) return 'missing_data';
  if (msg.ack !== undefined && typeof msg.ack !== 'boolean') return 'invalid_ack';
  if (msg.ack === true && !msg.to) return 'ack_requires_recipient';
  return null;
}

function send(ws, message) { try { ws.send(JSON.stringify(message)); } catch {} }

function json(status, body, headers = {}) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers } });
}

function bearer(request) {
  const m = (request.headers.get('Authorization') || '').match(/^Bearer ([A-Za-z0-9_-]{1,64})$/);
  return m ? m[1] : null;
}

async function readBody(request) {
  const text = await request.text();
  if (!text) return {};
  if (text.length > MAX_BODY_BYTES) return null;
  try {
    const value = JSON.parse(text);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch { return null; }
}

function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// Compares digests, so the time taken does not tell how much of a key was right.
async function matchesAny(key, keys) {
  if (!key || key.length > 256) return false;
  const given = await sha256(key);
  let found = false;
  for (const k of keys) {
    const expected = await sha256(k);
    let diff = 0;
    for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ given.charCodeAt(i);
    found ||= diff === 0;
  }
  return found;
}

async function sha256(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
