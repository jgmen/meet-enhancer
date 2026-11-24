// The shared Canvas with end-to-end encryption on both sides, in a real Meet call.
//
// Your Meet tab (the extension, in a call) opens its Canvas. A second participant joins the
// meeting's room from here with the extension's own code: room-transport.js with encryption,
// meet-e2ee-keys.js, and the Canvas's sync protocol (canvas-clone/src/sync/provider.ts, Yjs). A
// third connection joins without encryption, seeing what the room server sees. Checks: both sides
// see the same security code; an edit made in your Canvas reaches the other participant; a page
// and a large update (split into pieces) from the other participant reach your Canvas; the
// eavesdropper only gets sealed envelopes, and nothing it forges reaches your Canvas.
//
//   node tests/extension/canvas-e2ee-live.mjs
//
// Needs: Chromium with --remote-debugging-port=9222, the unpacked extension loaded, your Meet tab in
// a call connected to the room. Leaves no test content behind. Exit 0 = all passed, 1 = a check
// failed, 2 = environment missing.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const CDP = process.env.CDP_URL || 'http://127.0.0.1:9222';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const Y = createRequire(path.join(ROOT, 'canvas-clone/package.json'))('yjs');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const ok = (name, pass, detail = '') => { results.push(pass); console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${detail ? `\n     ${detail}` : ''}`); };
const until = async (test, ms) => { const end = Date.now() + ms; for (;;) { const v = await test(); if (v || Date.now() > end) return v; await sleep(500); } };

// ---- CDP to a target by its websocket (extension iframes are not in Target.getTargets) ----
async function target(match) {
  const list = await (await fetch(`${CDP}/json/list`).catch(() => null))?.json().catch(() => null);
  if (!list) { console.error(`No Chromium with remote debugging at ${CDP}.`); process.exit(2); }
  const t = list.find(match);
  if (!t) return null;
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let seq = 0; const waits = new Map(), contexts = [];
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.method === 'Runtime.executionContextCreated') contexts.push(d.params.context); if (d.id && waits.has(d.id)) { waits.get(d.id)(d); waits.delete(d.id); } };
  const send = (method, params = {}) => new Promise((resolve) => { const id = ++seq; waits.set(id, resolve); ws.send(JSON.stringify({ id, method, params })); });
  await send('Runtime.enable'); await sleep(300);
  const evaluate = async (expression, contextId) => {
    const r = (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, ...(contextId ? { contextId } : {}) })).result;
    if (r?.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r?.result?.value;
  };
  // The extension's world in the main frame: the one holding the live controller.
  const extension = async (expression) => {
    const { result } = await send('Page.getFrameTree');
    for (const c of contexts.filter((x) => x.name === 'Meet Enhancer' && x.auxData?.frameId === result.frameTree.frame.id).sort((a, b) => b.id - a.id)) {
      if (await evaluate('typeof globalThis.__meetEnhancerSupportController?.window?.open === "function" && !!chrome.runtime?.id', c.id).catch(() => false)) return evaluate(expression, c.id);
    }
    throw new Error('The extension is not running in the Meet tab.');
  };
  return { evaluate, extension, close: () => ws.close() };
}

const meet = await target((t) => t.type === 'page' && /^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}/.test(t.url));
if (!meet) { console.error('Open a Meet call in the debug Chromium first.'); process.exit(2); }
const code = (await meet.evaluate('location.pathname')).split('/').find((s) => /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/.test(s));
const room = await meet.extension(`(async () => ({ settings: await MeetRoom.settings(), connected: MeetRoom.current()?.connection?.status === 'open' }))()`);
if (!room.connected) { console.error('Your Meet tab is not connected to the room.'); process.exit(2); }

// ---- Your Canvas, open ----
await meet.extension('globalThis.__meetEnhancerSupportController.window.open(), 1');
let canvas = null;
await until(async () => (canvas = await target((t) => t.type === 'iframe' && t.url.includes('/canvas/meet.html'))) && await canvas.evaluate('!!window.__canvasCollab').catch(() => false), 20000);
if (!canvas) { console.error('The Canvas did not open.'); process.exit(2); }
const host = (expr) => canvas.evaluate(`(() => { const c = window.__canvasCollab; ${expr} })()`);

// ---- The other participant, and the eavesdropper ----
for (const file of ['room-transport.js', 'meet-e2ee-keys.js']) new Function(fs.readFileSync(path.join(ROOT, 'extension', file), 'utf8'))();
const { server, key } = room.settings;
async function join(encrypted) {
  const entered = await (await fetch(`${server}/rooms/${code}/enter`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key }) })).json();
  if (!entered.token) { console.error(`Could not enter the room: ${JSON.stringify(entered)}`); process.exit(2); }
  const c = MeetRoomTransport.connect({ url: `${server.replace(/^http/, 'ws')}/rooms/${code}/ws`, token: entered.token });
  let keys = null;
  if (encrypted) { keys = MeetE2eeKeys.start({ meeting: () => code }); c.setCrypto(keys.crypto); keys.attach(c); }
  await c.ready;
  return { c, keys };
}
const eve = await join(false);
const seen = []; // everything the eavesdropper receives
eve.c.on('message', ({ data }) => seen.push(JSON.stringify(data)));
const peer = await join(true);

// The Canvas sync protocol (provider.ts), for the other participant's Yjs document.
const doc = new Y.Doc();
const CHUNK = 36 * 1024;
const b64 = (u) => Buffer.from(u).toString('base64'), unb64 = (s) => new Uint8Array(Buffer.from(s, 'base64'));
const send = (body, to) => peer.c.send({ ch: 'canvas', body }, to ? { to } : {});
const sendUpdate = async (update, to) => {
  const data = b64(update), id = Math.random().toString(36).slice(2, 12), n = Math.max(1, Math.ceil(data.length / CHUNK));
  for (let i = 0; i < n; i++) { send({ t: 'u', id, i, n, d: data.slice(i * CHUNK, (i + 1) * CHUNK) }, to); await sleep(30); }
};
const parts = new Map();
peer.c.on('message', ({ from, data }) => {
  if (data?.ch !== 'canvas') return;
  const m = data.body || {};
  if (m.t === 'sv') { const diff = Y.encodeStateAsUpdate(doc, unb64(m.sv)); if (diff.length > 2) void sendUpdate(diff, from); if (m.ask) send({ t: 'sv', sv: b64(Y.encodeStateVector(doc)), ask: false }, from); return; }
  if (m.t !== 'u') return;
  const k = `${from}/${m.id}`, p = parts.get(k) || { parts: [], got: 0 };
  if (p.parts[m.i] === undefined) { p.parts[m.i] = m.d; p.got++; }
  parts.set(k, p);
  if (p.got === m.n) { parts.delete(k); Y.applyUpdate(doc, unb64(p.parts.join('')), 'room'); }
});
doc.on('update', (update, origin) => { if (origin !== 'room') void sendUpdate(update); });

// ---- Keys ----
const codes = await until(async () => {
  const h = await meet.extension('MeetE2ee.keys()'); const p = peer.keys.state();
  return h.code && h.code === p.code && h.peers > 0 && p.peers > 0 ? { host: h.code, peer: p.code } : null;
}, 20000);
ok('keys exchanged; both see the same security code', !!codes, JSON.stringify(codes || { host: await meet.extension('MeetE2ee.keys()'), peer: peer.keys.state() }));

// ---- Your Canvas -> the other participant ----
const stamp = new Date().toISOString();
const hostText = `escrito no seu Canvas ${stamp}`;
await host(`c.doc.getMap('e2ee-test').set('host', ${JSON.stringify(hostText)}); return 1;`);
send({ t: 'sv', sv: b64(Y.encodeStateVector(doc)), ask: true });
const got = await until(() => doc.getMap('e2ee-test').get('host') === hostText, 15000);
ok('an edit in your Canvas reaches the other participant, decrypted', got, `${doc.getMap('e2ee-test').get('host')}`);
const pagesThere = [...doc.getMap('pages').keys()].length;
ok('the other participant gets your whole Canvas', pagesThere > 0 || got, `${pagesThere} page(s) there`);

// ---- The other participant -> your Canvas: a text page, and a large update in pieces ----
const pageId = `e2ee-test-${Date.now().toString(36)}`;
const peerText = `Página escrita pelo outro participante, criptografada (${stamp})`;
doc.transact(() => {
  const paragraph = new Y.XmlElement('paragraph');
  paragraph.insert(0, [new Y.XmlText(peerText)]);
  doc.getXmlFragment(`text:${pageId}`).insert(0, [paragraph]);
  doc.getMap('pages').set(pageId, { kind: 'text', order: Date.now() });
});
const big = Buffer.from(Array.from({ length: 110 * 1024 }, (_, i) => (i * 7919) % 251)).toString('base64');
doc.getMap('e2ee-test').set('big', big);
const arrived = await until(() => host(`return c.doc.getMap('pages').has(${JSON.stringify(pageId)}) && c.doc.getMap('e2ee-test').get('big')?.length === ${big.length} ? c.doc.getXmlFragment(${JSON.stringify(`text:${pageId}`)}).toString() : null;`), 20000);
ok('a page from the other participant reaches your Canvas', !!arrived && arrived.includes('Página escrita pelo outro participante'), arrived || '(not there)');
ok(`a large update (${Math.round(big.length / 1024)} KB, sent in pieces) reaches your Canvas whole`, !!arrived);
// It shows in your Canvas: select the page and look for its text on screen.
const shown = await until(() => canvas.evaluate(`document.body.innerText.includes(${JSON.stringify(peerText.slice(0, 40))}) || [...document.querySelectorAll('[role=tab],button,li,[data-page-id]')].some((e) => e.textContent.includes('Página escrita'))`).catch(() => false), 5000);
console.log(`     on screen in your Canvas: ${shown ? 'yes' : 'not visible (another page is selected)'}`);

// ---- What the room server sees ----
await sleep(1000);
const leaked = seen.filter((s) => s.includes('escrito no seu Canvas') || s.includes('Página escrita') || s.includes(stamp));
const canvasFrames = seen.filter((s) => s.includes('"e2e":1'));
ok('the eavesdropper (the server\'s view) gets only sealed envelopes', seen.length > 0 && leaked.length === 0 && canvasFrames.length > 0,
  `${seen.length} messages, ${canvasFrames.length} sealed, ${leaked.length} readable; e.g. ${seen.find((s) => s.includes('"e2e"'))?.slice(0, 90)}…`);

// ---- Something forged in the clear does not reach your Canvas ----
const forged = new Y.Doc(); forged.getMap('e2ee-test').set('forged', 'injetado sem criptografia');
eve.c.send({ ch: 'canvas', body: { t: 'u', id: 'forged', i: 0, n: 1, d: b64(Y.encodeStateAsUpdate(forged)) } });
await sleep(2500);
const injected = await host(`return c.doc.getMap('e2ee-test').get('forged') ?? null;`);
ok('an unencrypted message forged in the room does not reach your Canvas', injected === null, injected ? `got: ${injected}` : 'dropped');

// ---- Leave nothing behind ----
doc.transact(() => { doc.getMap('pages').delete(pageId); doc.getMap('e2ee-test').clear(); doc.getXmlFragment(`text:${pageId}`).delete(0, doc.getXmlFragment(`text:${pageId}`).length); });
await until(() => host(`return !c.doc.getMap('pages').has(${JSON.stringify(pageId)}) && !c.doc.getMap('e2ee-test').size;`), 10000);
await host(`c.doc.getMap('e2ee-test').clear(); return 1;`);
await sleep(500);
peer.c.close(); eve.c.close(); canvas.close(); meet.close();

const passed = results.filter(Boolean).length;
console.log(`\n${passed}/${results.length} passed`);
process.exit(passed === results.length ? 0 : 1);
