// Meet Enhancer rooms: one Durable Object per Google Meet code relays messages between the
// extension instances authorized for that meeting. The meeting code only names the room;
// access needs a participant token, obtained by creating the room or redeeming its invite.
import { DurableObject } from 'cloudflare:workers';

const MEETING_CODE = /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/;
const PROTOCOL = 'meet-enhancer.v1';
const MAX_FRAME_BYTES = 16 * 1024;
const MAX_BODY_BYTES = 1024;
const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
const EMPTY_ROOM_TTL_MS = 30 * 60 * 1000;
const RATE_WINDOW_MS = 1000;
const RATE_MAX = 30;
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
    if (url.pathname === '/health') return json(200, { ok: true }, cors);

    const match = url.pathname.match(/^\/rooms\/([^/]+)(?:\/(join|invite|ws))?$/);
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
    const member = await this.authenticate(token);
    if (!member) return { status: 401, body: { error: 'unauthorized' } };
    if (member.role !== 'owner') return { status: 403, body: { error: 'owner_only' } };
    const invite = randomToken();
    this.sql.exec('UPDATE meta SET value = ? WHERE key = ?', await sha256(invite), 'invite_hash');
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
    const member = await this.authenticate(offered.find((p) => p.startsWith('auth.'))?.slice(5));
    const [client, server] = Object.values(new WebSocketPair());
    const headers = { 'Sec-WebSocket-Protocol': PROTOCOL };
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
    server.send(JSON.stringify({ type: 'welcome', self, peers: this.peers(member.id), meeting: this.meta('code') }));
    if (!replaced.length) this.broadcast({ type: 'peer-joined', peer: self }, member.id);
    await this.ctx.storage.deleteAlarm();
    return new Response(null, { status: 101, webSocket: client, headers });
  }

  async webSocketMessage(ws, message) {
    const self = this.info(ws);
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
    this.rates.delete(self.connectionId);
    const rest = this.open().filter((s) => s !== ws);
    if (self.participantId && !self.replaced && !rest.some((s) => this.info(s).participantId === self.participantId)) {
      this.broadcast({ type: 'peer-left', peer: { participantId: self.participantId, connectionId: self.connectionId } }, self.participantId, rest);
    }
    if (!rest.length) await this.ctx.storage.setAlarm(Date.now() + EMPTY_ROOM_TTL_MS);
  }

  // A room nobody has used for EMPTY_ROOM_TTL_MS is deleted: invites and tokens stop working,
  // and the meeting code becomes free again.
  async alarm() {
    if (this.open().length) return;
    await this.ctx.storage.deleteAll();
  }

  open() { return this.ctx.getWebSockets().filter((ws) => ws.readyState === WebSocket.OPEN); }
  info(ws) { try { return ws.deserializeAttachment() || {}; } catch { return {}; } }

  peers(exceptId) {
    const seen = new Map();
    for (const ws of this.open()) {
      const p = this.info(ws);
      if (p.participantId && !p.replaced && p.participantId !== exceptId) seen.set(p.participantId, p);
    }
    return [...seen.values()];
  }

  broadcast(message, exceptId, sockets = this.open()) {
    for (const ws of sockets) {
      const p = this.info(ws);
      if (p.participantId !== exceptId && !p.replaced) send(ws, message);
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
  if (msg.type !== 'msg' && msg.type !== 'ack') return 'invalid_type';
  if (typeof msg.id !== 'string' || !ID.test(msg.id)) return 'invalid_id';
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

async function sha256(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
