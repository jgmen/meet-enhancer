// Protocol tests against a real Worker: a local `wrangler dev` (default) or ROOMS_URL.
//   npm test                                   # starts wrangler dev on a free port
//   ROOMS_URL=https://<worker>.workers.dev ROOMS_KEY=<access key> npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let BASE = process.env.ROOMS_URL, dev, state;
// Access key: the local wrangler dev gets this one; against a deployed Worker, pass ROOMS_KEY.
const KEY = process.env.ROOMS_URL ? process.env.ROOMS_KEY : 'test-access-key';
const code = () => { const l = () => String.fromCharCode(97 + Math.floor(Math.random() * 26)); const s = (n) => Array.from({ length: n }, l).join(''); return `${s(3)}-${s(4)}-${s(3)}`; };
const api = async (path, { body, token, origin } = {}) => {
  const res = await fetch(BASE + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(origin ? { Origin: origin } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json() };
};

// Minimal client that records every frame and lets tests wait for one.
function connect(meeting, token) {
  const ws = new WebSocket(`${BASE.replace(/^http/, 'ws')}/rooms/${meeting}/ws`, ['meet-enhancer.v1', `auth.${token}`]);
  const frames = [], waiters = [];
  const client = { ws, frames, closed: null };
  ws.onmessage = (e) => {
    if (e.data === 'pong') return;
    const m = JSON.parse(e.data); frames.push(m);
    for (const w of [...waiters]) if (w.pred(m)) { waiters.splice(waiters.indexOf(w), 1); w.resolve(m); }
  };
  client.next = (pred, ms = 3000) => {
    const found = frames.find(pred); if (found) { frames.splice(frames.indexOf(found), 1); return Promise.resolve(found); }
    return new Promise((resolve, reject) => {
      const w = { pred, resolve: (m) => { clearTimeout(t); frames.splice(frames.indexOf(m), 1); resolve(m); } };
      const t = setTimeout(() => { waiters.splice(waiters.indexOf(w), 1); reject(new Error('timeout waiting for frame')); }, ms);
      waiters.push(w);
    });
  };
  client.none = async (pred, ms = 400) => { await new Promise((r) => setTimeout(r, ms)); assert.equal(frames.filter(pred).length, 0, 'unexpected frame'); };
  client.closedWith = new Promise((resolve) => { ws.onclose = (e) => { client.closed = e.code; resolve(e.code); }; });
  client.send = (m) => ws.send(typeof m === 'string' ? m : JSON.stringify(m));
  client.welcome = client.next((m) => m.type === 'welcome');
  client.welcome.catch(() => {}); // rejected sockets never get one
  return client;
}

async function twoMembers() {
  const meeting = code();
  const owner = await api(`/rooms/${meeting}`);
  const guest = await api(`/rooms/${meeting}/join`, { body: { invite: owner.body.invite } });
  return { meeting, owner: owner.body, guest: guest.body };
}

before(async () => {
  if (BASE) return;
  const port = 18787 + Math.floor(Math.random() * 1000);
  state = mkdtempSync(join(tmpdir(), 'rooms-state-'));
  dev = spawn('npx', ['wrangler', 'dev', '--port', String(port), '--persist-to', state, '--var', `ACCESS_KEYS:${KEY}`, '--show-interactive-dev-session=false'], { cwd: new URL('..', import.meta.url).pathname, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  let log = ''; dev.stdout.on('data', (d) => { log += d; }); dev.stderr.on('data', (d) => { log += d; });
  BASE = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 120; i++) {
    try { if ((await fetch(`${BASE}/health`)).ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`wrangler dev did not start:\n${log}`);
});
after(() => { if (dev) { try { process.kill(-dev.pid); } catch {} } if (state) rmSync(state, { recursive: true, force: true }); });

test('meeting code alone is not a credential', async () => {
  const meeting = code();
  assert.equal((await api(`/rooms/${meeting}/join`, { body: { invite: 'x' } })).status, 404);
  const owner = await api(`/rooms/${meeting}`);
  assert.equal(owner.status, 201);
  assert.equal(owner.body.role, 'owner');
  assert.equal((await api(`/rooms/${meeting}`)).status, 409, 'room cannot be recreated');
  assert.equal((await api(`/rooms/${meeting}/join`, { body: { invite: 'wrong' } })).status, 403);
  assert.equal((await api(`/rooms/${meeting}/join`, {})).status, 403);
  const c = connect(meeting, 'not-a-real-token');
  assert.equal(await c.closedWith, 4401);
  assert.equal((await api('/rooms/not-a-code')).status, 400);
  assert.equal((await api(`/rooms/${meeting}`, { origin: 'https://evil.example' })).status, 403, 'foreign browser origins refused');
});

test('any participant can issue a new invite, which invalidates the old one', async () => {
  const { meeting, owner, guest } = await twoMembers();
  assert.equal((await api(`/rooms/${meeting}/invite`)).status, 401);
  assert.equal((await api(`/rooms/${meeting}/invite`, { token: 'not-a-member' })).status, 401);
  const rotated = await api(`/rooms/${meeting}/invite`, { token: guest.token });
  assert.equal(rotated.status, 200);
  const old = await api(`/rooms/${meeting}/join`, { body: { invite: owner.invite } });
  assert.equal(old.status, 403);
  assert.equal((await api(`/rooms/${meeting}/join`, { body: { invite: rotated.body.invite } })).status, 201);
});

test('discovery, bidirectional messages, acknowledgement and latency', async () => {
  const { meeting, owner, guest } = await twoMembers();
  const a = connect(meeting, owner.token);
  const wa = await a.welcome;
  assert.equal(wa.self.participantId, owner.participantId);
  assert.deepEqual(wa.peers, []);
  assert.equal(wa.meeting, meeting);

  // Second participant joins: discovers the first, and the first is told.
  const b = connect(meeting, guest.token);
  const wb = await b.welcome;
  assert.deepEqual(wb.peers.map((p) => p.participantId), [owner.participantId]);
  assert.equal((await a.next((m) => m.type === 'peer-joined')).peer.participantId, guest.participantId);

  // A -> B broadcast, then B -> A direct with acknowledgement.
  a.send({ type: 'msg', id: 'm1', data: { type: 'test', message: 'hello' } });
  const got = await b.next((m) => m.type === 'msg');
  assert.equal(got.from, owner.participantId);
  assert.deepEqual(got.data, { type: 'test', message: 'hello' });

  const rtts = [];
  for (let i = 0; i < 5; i++) {
    const t0 = performance.now();
    b.send({ type: 'msg', id: `p${i}`, to: owner.participantId, ack: true, data: { type: 'ping' } });
    const m = await a.next((f) => f.type === 'msg' && f.id === `p${i}`);
    assert.equal(m.ack, true);
    a.send({ type: 'ack', id: m.id, to: m.from });
    const ack = await b.next((f) => f.type === 'ack' && f.id === `p${i}`);
    assert.equal(ack.from, owner.participantId);
    rtts.push(performance.now() - t0);
  }
  console.log(`  round trip (B->A->B, ${BASE}): ${rtts.map((r) => r.toFixed(1)).join(', ')} ms`);
  a.ws.close(); b.ws.close();
});

test('server assigns identity; spoofed fields are ignored', async () => {
  const { meeting, owner, guest } = await twoMembers();
  const a = connect(meeting, owner.token), b = connect(meeting, guest.token);
  await a.welcome; await b.welcome;
  b.send({ type: 'msg', id: 'spoof', from: owner.participantId, role: 'owner', data: 'x' });
  const m = await a.next((f) => f.id === 'spoof');
  assert.equal(m.from, guest.participantId);
  assert.equal(m.role, undefined);
  a.ws.close(); b.ws.close();
});

test('validation and size limits', async () => {
  const { meeting, owner, guest } = await twoMembers();
  const a = connect(meeting, owner.token), b = connect(meeting, guest.token);
  await a.welcome; await b.welcome;
  const cases = [
    ['not json', 'invalid_json'],
    [{ type: 'admin', id: 'x' }, 'invalid_type'],
    [{ type: 'msg', id: 'has space', data: 1 }, 'invalid_id'],
    [{ type: 'msg', id: 'x' }, 'missing_data'],
    [{ type: 'msg', id: 'x', to: 'nope', data: 1 }, 'invalid_recipient'],
    [{ type: 'msg', id: 'x', to: crypto.randomUUID(), data: 1 }, 'peer_not_found'],
    [{ type: 'msg', id: 'x', ack: true, data: 1 }, 'ack_requires_recipient'],
    [{ type: 'msg', id: 'big', data: 'x'.repeat(65 * 1024) }, 'message_too_large'],
  ];
  for (const [frame, error] of cases) {
    a.send(frame);
    assert.equal((await a.next((m) => m.type === 'error')).code, error, JSON.stringify(frame).slice(0, 60));
  }
  await b.none((m) => m.type === 'msg');
  a.ws.close(); b.ws.close();
});

test('rate limit', async () => {
  const { meeting, owner } = await twoMembers();
  const a = connect(meeting, owner.token); await a.welcome;
  for (let i = 0; i < 80; i++) a.send({ type: 'msg', id: `r${i}`, data: i });
  assert.equal((await a.next((m) => m.type === 'error')).code, 'rate_limited');
  a.ws.close();
});

test('rooms are isolated', async () => {
  const one = await twoMembers(), two = await twoMembers();
  // A token from room one cannot open room two, and invites do not cross rooms.
  const intruder = connect(two.meeting, one.guest.token);
  assert.equal(await intruder.closedWith, 4401);
  assert.equal((await api(`/rooms/${two.meeting}/join`, { body: { invite: 'x' } })).status, 403);

  const a1 = connect(one.meeting, one.owner.token), b1 = connect(one.meeting, one.guest.token);
  const a2 = connect(two.meeting, two.owner.token), b2 = connect(two.meeting, two.guest.token);
  await Promise.all([a1.welcome, b1.welcome, a2.welcome, b2.welcome]);
  a1.send({ type: 'msg', id: 'room1', data: 'only room one' });
  await b1.next((m) => m.id === 'room1');
  // Addressing a participant of another room is treated as unknown.
  a1.send({ type: 'msg', id: 'cross', to: two.guest.participantId, data: 'x' });
  assert.equal((await a1.next((m) => m.type === 'error')).code, 'peer_not_found');
  await a2.none((m) => m.type === 'msg'); await b2.none((m) => m.type === 'msg');
  for (const c of [a1, b1, a2, b2]) c.ws.close();
});

test('disconnect, reconnect and replaced connections', async () => {
  const { meeting, owner, guest } = await twoMembers();
  const a = connect(meeting, owner.token); await a.welcome;
  let b = connect(meeting, guest.token); await b.welcome;
  await a.next((m) => m.type === 'peer-joined');

  b.ws.close();
  assert.equal((await a.next((m) => m.type === 'peer-left')).peer.participantId, guest.participantId);

  // Same credential reconnects and keeps its identity.
  b = connect(meeting, guest.token);
  assert.equal((await b.welcome).self.participantId, guest.participantId);
  assert.equal((await a.next((m) => m.type === 'peer-joined')).peer.participantId, guest.participantId);

  // A second tab with the same credential replaces the first without a leave/join flicker.
  const b2 = connect(meeting, guest.token); await b2.welcome;
  // Node's client reports this close ~10 s later (TCP teardown via the local dev proxy); the 4001 frame arrives at once.
  assert.equal(await b.closedWith, 4001);
  await a.none((m) => m.type === 'peer-left' || m.type === 'peer-joined');
  b2.send({ type: 'msg', id: 'after', data: 'still here' });
  assert.equal((await a.next((m) => m.id === 'after')).from, guest.participantId);
  a.ws.close(); b2.ws.close();
});

test('heartbeat is answered without application traffic', async () => {
  const { meeting, owner } = await twoMembers();
  const a = connect(meeting, owner.token); await a.welcome;
  const pong = new Promise((resolve) => a.ws.addEventListener('message', (e) => { if (e.data === 'pong') resolve(); }));
  a.ws.send('ping');
  await pong;
  a.ws.close();
});

// Asking to join ("knock"): no credential, approved or denied by someone already in the room.
function knock(meeting) {
  const ws = new WebSocket(`${BASE.replace(/^http/, 'ws')}/rooms/${meeting}/ws`, ['meet-enhancer.v1', 'knock']);
  const frames = [];
  const client = { ws, frames };
  client.closedWith = new Promise((resolve) => { ws.onclose = (e) => resolve(e.code); });
  client.next = (type, ms = 3000) => new Promise((resolve, reject) => {
    const found = frames.find((m) => m.type === type); if (found) return resolve(found);
    const t = setTimeout(() => reject(new Error(`timeout waiting for ${type}`)), ms);
    ws.addEventListener('message', function on(e) { const m = JSON.parse(e.data); if (m.type === type) { clearTimeout(t); ws.removeEventListener('message', on); resolve(m); } });
  });
  ws.addEventListener('message', (e) => { if (e.data !== 'pong') frames.push(JSON.parse(e.data)); });
  return client;
}

test('knock: approval issues a credential to the requester only', async () => {
  const { meeting, owner } = await twoMembers();
  assert.equal(await knock(code()).closedWith, 4404, 'no room, nothing to knock on');
  const a = connect(meeting, owner.token); await a.welcome;

  const k = knock(meeting);
  const pending = await k.next('knock-pending');
  assert.match(pending.request.verification, /^\d{4}$/);
  const seen = await a.next((m) => m.type === 'knock');
  assert.deepEqual(seen.request, pending.request, 'members see the same request and code');

  // A pending requester gets no room traffic and cannot send any.
  a.send({ type: 'msg', id: 'secret', data: 'members only' });
  k.ws.send(JSON.stringify({ type: 'msg', id: 'x', data: 'from outside' }));
  await a.none((m) => m.type === 'msg');
  assert.equal(k.frames.filter((m) => m.type === 'msg').length, 0);

  a.send({ type: 'approve', id: pending.request.requestId });
  const approved = await k.next('approved');
  assert.equal(approved.role, 'guest');
  assert.equal(await k.closedWith, 4002);
  assert.equal((await a.next((m) => m.type === 'knock-resolved')).approved, true);

  // The new credential works like any other.
  const b = connect(meeting, approved.token);
  assert.equal((await b.welcome).self.participantId, approved.participantId);
  assert.equal((await a.next((m) => m.type === 'peer-joined')).peer.participantId, approved.participantId);

  // Deciding again on a resolved request does nothing.
  a.send({ type: 'deny', id: pending.request.requestId });
  assert.equal((await a.next((m) => m.type === 'error')).code, 'request_not_found');
  a.ws.close(); b.ws.close();
});

test('knock: deny, cancel, late members and the pending limit', async () => {
  const { meeting, owner, guest } = await twoMembers();
  // Requests made while nobody is connected are shown to whoever connects.
  const k1 = knock(meeting);
  const r1 = (await k1.next('knock-pending')).request;
  const g = connect(meeting, guest.token);
  assert.deepEqual((await g.welcome).requests, [r1]);

  // Any participant can decide; denial closes the requester with 4003.
  g.send({ type: 'deny', id: r1.requestId });
  await k1.next('denied');
  assert.equal(await k1.closedWith, 4003);
  assert.equal((await g.next((m) => m.type === 'knock-resolved')).approved, false);

  // A requester that goes away withdraws its request.
  const k2 = knock(meeting);
  const r2 = (await k2.next('knock-pending')).request;
  await g.next((m) => m.type === 'knock' && m.request.requestId === r2.requestId);
  k2.ws.close();
  const cancelled = await g.next((m) => m.type === 'knock-resolved' && m.requestId === r2.requestId);
  assert.equal(cancelled.cancelled, true);

  // At most 10 requests wait at once; codes are distinct.
  const many = Array.from({ length: 10 }, () => knock(meeting));
  const codes = await Promise.all(many.map(async (k) => (await k.next('knock-pending')).request.verification));
  assert.equal(new Set(codes).size, 10);
  assert.equal(await knock(meeting).closedWith, 4429);
  g.send({ type: 'approve', id: 'not-a-uuid' });
  assert.equal((await g.next((m) => m.type === 'error')).code, 'invalid_id');
  for (const k of many) k.ws.close();
  g.ws.close();
  void owner;
});

test('access key: everyone enters directly, as equals, with no approval', { skip: !KEY && 'ROOMS_KEY not set' }, async () => {
  const meeting = code();
  assert.equal((await api(`/rooms/${meeting}/enter`, { body: { key: 'wrong' } })).status, 403);
  assert.equal((await api(`/rooms/${meeting}/enter`, { body: {} })).status, 403);
  const a = await api(`/rooms/${meeting}/enter`, { body: { key: KEY } });
  const b = await api(`/rooms/${meeting}/enter`, { body: { key: KEY } });
  assert.equal(a.status, 201); assert.equal(b.status, 201);
  assert.equal(a.body.role, 'member'); assert.equal(b.body.role, 'member');
  assert.notEqual(a.body.participantId, b.body.participantId);
  // The room now exists for the older clients too.
  assert.equal((await api(`/rooms/${meeting}`)).status, 409);
  const ca = connect(meeting, a.body.token);
  await ca.welcome;
  const cb = connect(meeting, b.body.token);
  const welcome = await cb.welcome;
  assert.deepEqual(welcome.peers.map((p) => p.participantId), [a.body.participantId]);
  await ca.next((m) => m.type === 'peer-joined' && m.peer.participantId === b.body.participantId);
  // Anyone can still make an invite in a room opened with the key, and it works.
  const invite = await api(`/rooms/${meeting}/invite`, { token: b.body.token });
  assert.equal(invite.status, 200);
  assert.equal((await api(`/rooms/${meeting}/join`, { body: { invite: invite.body.invite } })).status, 201);
  ca.ws.close(); cb.ws.close();
});
