// Cryptography of meet-e2ee-keys.js, without a browser: two instances (yours and a peer) joined by
// a fake room connection. Covers the key exchange, the room messages (AES-GCM, bound to sender,
// recipient and key id), the audio key handed to the media side, the chat tokens and the security code.
//
// Run: node --test tests/extension/e2ee-crypto.test.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { webcrypto } = require('node:crypto');

const source = fs.readFileSync(path.join(__dirname, '../../extension/meet-e2ee-keys.js'), 'utf8');
// Loaded in a function, not a vm context: the crypto and typed arrays are this realm's, as in the browser page.
const factory = new Function('crypto', 'TextEncoder', 'TextDecoder', 'btoa', 'atob', 'setTimeout', 'globalThis', source);

const MEETING = 'abc-defg-hij';
const until = async (check, ms = 3000) => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out waiting for the condition');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
};

// A fake room: each instance's connection delivers its messages to the others, asynchronously, the way
// the server relays them. `to` goes to one participant; without it, to everyone else in the room.
function room() {
  const people = new Map();
  function instance(id, { meeting = MEETING } = {}) {
    const events = new Map();
    const connection = {
      self: { participantId: id }, status: 'open',
      on(name, cb) { events.set(name, cb); return () => events.delete(name); },
      send(data, { to } = {}) {
        const targets = to ? [to] : [...people.keys()].filter((p) => p !== id);
        for (const target of targets) {
          setImmediate(() => people.get(target)?.emit('message', { from: id, data }));
        }
      },
    };
    const posts = [];
    const g = {};
    factory(webcrypto, TextEncoder, TextDecoder, btoa, atob, setTimeout, g);
    const keys = g.MeetE2eeKeys.start({ post: (msg) => posts.push(msg), meeting: () => meeting });
    people.set(id, { emit: (name, value) => events.get(name)?.(value) });
    keys.attach(connection);
    const instance = { id, keys, posts, crypto: keys.crypto, state: () => keys.state() };
    return instance;
  }
  return { instance };
}

// Two participants that have exchanged keys.
async function pair() {
  const r = room();
  const a = r.instance('a');
  const b = r.instance('b');
  await until(() => a.state().peers === 1 && b.state().peers === 1);
  return { a, b };
}

test('both sides derive the same security code from the same public keys', async () => {
  const { a, b } = await pair();
  await until(() => a.state().code && a.state().code === b.state().code);
  assert.match(a.state().code, /^\d{3} \d{3}$/);
  assert.equal(a.state().code, b.state().code);
});

test('the audio key the peer receives is the one this side sends', async () => {
  const { a, b } = await pair();
  await until(() => a.posts.some((m) => m.type === 'send-key') && b.posts.some((m) => m.type === 'recv-key'));
  const sent = a.posts.filter((m) => m.type === 'send-key');
  const received = b.posts.filter((m) => m.type === 'recv-key');
  const latest = sent[sent.length - 1];
  const match = received.find((m) => m.id === latest.id);
  assert.ok(match, 'b received a key with the id a sent');
  assert.equal(Buffer.from(match.raw).length, 32);
  assert.ok(Buffer.from(match.raw).equals(Buffer.from(latest.raw)));
});

test('a room message round-trips between the two sides, both ways', async () => {
  const { a, b } = await pair();
  const env = await a.crypto.seal({ kind: 'canvas', text: 'olá, ação' });
  assert.notEqual(JSON.stringify(env).includes('olá'), true, 'the envelope carries no plain text');
  assert.deepEqual(await b.crypto.open('a', env), { kind: 'canvas', text: 'olá, ação' });

  const back = await b.crypto.seal({ n: 2 });
  assert.deepEqual(await a.crypto.open('b', back), { n: 2 });
});

test('a message addressed to someone else is refused', async () => {
  const { a, b } = await pair();
  const env = await a.crypto.seal({ secret: 1 }, { to: 'c' });
  await assert.rejects(b.crypto.open('a', env), { message: 'not for this instance' });
});

test('changing the recipient or the ciphertext makes the message fail to open', async () => {
  const { a, b } = await pair();
  const env = await a.crypto.seal({ secret: 1 }, { to: 'b' });
  // The recipient is authenticated: a server that rewrites it breaks the tag.
  await assert.rejects(b.crypto.open('a', { ...env, t: '*' }));
  // The ciphertext is authenticated: one flipped bit breaks it.
  const bytes = Buffer.from(env.c, 'base64');
  bytes[0] ^= 0x01;
  await assert.rejects(b.crypto.open('a', { ...env, c: bytes.toString('base64') }));
  // The untouched message still opens.
  assert.deepEqual(await b.crypto.open('a', env), { secret: 1 });
});

test('a message claiming another sender fails to open', async () => {
  const { a, b } = await pair();
  // Only the sender's key can open it; the same envelope under another name finds no key for that name.
  const env = await a.crypto.seal({ secret: 1 });
  const claimed = b.crypto.open('impostor', env);
  // No key for 'impostor' ever arrives, so it must not resolve; it fails after the key wait.
  await assert.rejects(claimed, { message: 'no key' });
});

test('a different meeting code means the key exchange never completes', async () => {
  const r = room();
  const a = r.instance('a', { meeting: 'aaa-aaaa-aaa' });
  const b = r.instance('b', { meeting: 'bbb-bbbb-bbb' });
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(a.state().peers, 0);
  assert.equal(b.state().peers, 0);
  assert.equal(a.posts.filter((m) => m.type === 'recv-key').length, 0);
  assert.equal(b.posts.filter((m) => m.type === 'recv-key').length, 0);
});

test('chat text round-trips as a token; a fresh participant cannot read it', async () => {
  const { a, b } = await pair();
  const token = await a.keys.sealText('mensagem secreta 🔒');
  assert.doesNotMatch(token, /mensagem/);
  assert.equal(await b.keys.openText(token), 'mensagem secreta 🔒');
  // Someone who never got the key (a lone instance) reads nothing.
  const outsider = room().instance('x');
  assert.equal(await outsider.keys.openText(token), null);
});

test('a tampered or malformed chat token is refused', async () => {
  const { a, b } = await pair();
  const token = await a.keys.sealText('oi');
  const bytes = Buffer.from(token.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  const flipped = Buffer.from(bytes);
  flipped[flipped.length - 1] ^= 0x01;
  assert.equal(await b.keys.openText(flipped.toString('base64url')), null);
  assert.equal(await b.keys.openText('not a token'), null);
  assert.equal(await b.keys.openText(''), null);
  assert.equal(await b.keys.openText(token), 'oi');
});
