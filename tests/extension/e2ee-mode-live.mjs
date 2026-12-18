// One encryption mode for the whole call (meet-call-mode.js), in a real Meet call.
//
// Your Meet tab runs the extension. A virtual guest (meet-virtual-speaker.mjs --e2ee) joins too,
// and this script plays the guest's extension: it enters the meeting's room with the extension's
// own code (room-transport.js, meet-e2ee-keys.js, meet-call-mode.js) and switches the guest page's
// encryption with the guest's mode. Checks: the call starts without encryption and turns Full by
// itself as the two meet, a change on either side reaches the other, turning off
// and on again never gets stuck, both sides toggling fast still end on the same mode, a frame
// encrypted by someone still in Full is decrypted by a tab already back in Automatic, and someone
// in the call without Meet Enhancer turns Full off for everyone with the warning chip.
//
//   node tests/extension/e2ee-mode-live.mjs [https://meet.google.com/xxx-xxxx-xxx]
//
// Needs: Chromium with --remote-debugging-port=9222, the unpacked extension loaded, a Meet tab open.
// Exit 0 = all passed, 1 = a check failed, 2 = environment missing.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const CDP = process.env.CDP_URL || 'http://127.0.0.1:9222';
const MEETING = (process.argv[2] || 'https://meet.google.com/uxr-eirw-tdj').split(/[?#]/)[0];
const HERE = path.dirname(new URL(import.meta.url).pathname);
const GUEST = 'Professor Teste';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const ok = (name, pass, detail = '') => { results.push(pass); console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${detail ? `\n     ${detail}` : ''}`); };

// ---- CDP ----
const version = await (await fetch(`${CDP}/json/version`).catch(() => null))?.json().catch(() => null);
if (!version) { console.error(`No Chromium with remote debugging at ${CDP}.`); process.exit(2); }
const ws = new WebSocket(version.webSocketDebuggerUrl);
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let seq = 0;
const waits = new Map(), contexts = new Map();
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && waits.has(d.id)) { waits.get(d.id)(d); waits.delete(d.id); return; }
  if (d.method === 'Runtime.executionContextCreated') contexts.get(d.sessionId)?.push(d.params.context);
};
const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
  const id = ++seq;
  waits.set(id, (d) => (d.error ? reject(new Error(`${method}: ${d.error.message}`)) : resolve(d.result)));
  ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
});
async function attach(targetId) {
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  contexts.set(sessionId, []);
  await send('Runtime.enable', {}, sessionId);
  await sleep(300);
  return sessionId;
}
async function evaluate(sessionId, expression, world) {
  const params = { expression, awaitPromise: true, returnByValue: true };
  // The extension's isolated world in the page's main frame (iframes have their own). Each reload
  // adds another and the dead ones stay, not always older: the one holding the live controller.
  if (world) {
    const { frameTree } = await send('Page.getFrameTree', {}, sessionId);
    const ids = contexts.get(sessionId).filter((x) => x.name === world && x.auxData?.frameId === frameTree.frame.id).map((x) => x.id).sort((a, b) => b - a);
    const seen = [];
    for (const contextId of ids) {
      const probe = await send('Runtime.evaluate', { expression: `typeof globalThis.__meetEnhancerSupportController?.captions === 'function' && !!chrome.runtime?.id`, returnByValue: true, contextId }, sessionId).catch((e) => ({ error: e.message }));
      seen.push(`${contextId}:${probe?.result?.value ?? probe?.error}`);
      if (probe?.result?.value === true) { params.contextId = contextId; break; }
    }
    if (!params.contextId) throw new Error(`The extension is not running in the Meet tab (${seen.join(' ') || 'no contexts'}).`);
  }
  const r = await send('Runtime.evaluate', params, sessionId);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}
const targets = async () => (await send('Target.getTargets')).targetInfos;
const made = async () => (await send('Target.getBrowserContexts')).browserContextIds || [];
async function clickAt(session, elementExpr) {
  const at = await evaluate(session, `(() => { const e = (${elementExpr}); if (!e) return null; const b = e.getBoundingClientRect(); return b.width ? { x: b.x + b.width / 2, y: b.y + b.height / 2 } : null; })()`).catch(() => null);
  if (!at) return false;
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: 'left', clickCount: 1 }, session);
  return true;
}

// ---- The extension: switch on, Google's captions chosen, a fresh start ----
let worker = null;
for (const t of await targets()) {
  if (t.type !== 'service_worker' || !t.url.startsWith('chrome-extension://') || !t.url.endsWith('/background.js')) continue;
  const s = await attach(t.targetId);
  if (await evaluate(s, 'chrome.runtime.getManifest().name').catch(() => '') === 'Meet Enhancer') { worker = s; break; }
}
if (!worker) { console.error('Meet Enhancer is not loaded in this Chromium.'); process.exit(2); }
// Your start mode: Automatic (the call starts unencrypted). The mode before the test comes back at the end.
const modeBefore = await evaluate(worker, `chrome.storage.local.get('meetMode').then((r) => r.meetMode || 'auto')`).catch(() => 'auto');
await evaluate(worker, `chrome.storage.local.set({ meetMode: 'auto', meetE2eeAudio: false, meetE2eeVideo: false, meetE2eeChat: false }).then(() => setTimeout(() => chrome.runtime.reload(), 100)), 1`).catch(() => {});
await sleep(5000);

// ---- Your tab: to the meeting, in the call ----
await spawnSync('--leave');
const contextsMade = await made();
const meet = (await targets()).find((t) => t.type === 'page' && t.url.startsWith('https://meet.google.com/') && !contextsMade.includes(t.browserContextId));
if (!meet) { console.error('Open a Meet tab in the debug Chromium first.'); process.exit(2); }
const page = await attach(meet.targetId);
const ev = (expr) => evaluate(page, expr);
// The extension's world: through a fresh session, which lists the page's current contexts (the
// first session, attached before the navigation, missed the live one).
const evx = async (expr) => {
  const fresh = await attach(meet.targetId);
  try { return await evaluate(fresh, expr, 'Meet Enhancer'); } finally { await send('Target.detachFromTarget', { sessionId: fresh }).catch(() => {}); }
};
const LEAVE = `document.querySelector('button[aria-label="Leave call"],button[aria-label="Sair da chamada"]')`;
await send('Page.enable', {}, page);
// A fresh start: no mode kept for this call from an earlier run (meet-mode.js keeps it on reload).
await ev(`sessionStorage.removeItem('meetEnhancerCallMode'); 1`).catch(() => {});
await send('Page.navigate', { url: MEETING }, page);
let inCall = false;
for (let i = 0; i < 45 && !inCall; i++) {
  await sleep(1000);
  inCall = await ev(`!!${LEAVE}`).catch(() => false);
  if (!inCall) await clickAt(page, `[...document.querySelectorAll('button')].find((b) => /^(Participar agora|Join now|Pedir para participar|Ask to join|Mudar para cá|Switch here)$/i.test(b.textContent.trim()) && !b.disabled)`);
}
if (!inCall) { console.error(`Could not join ${MEETING} (does this account need to be let in?).`); process.exit(2); }
await sleep(3000);
let host = await ev('window.__meetEnhancerE2ee?.status()');
if (!host?.hooked) { console.error(`Encryption is not hooked into your call: ${JSON.stringify(host)}`); process.exit(2); }

// ---- The guest: encrypted, speaking real Portuguese ----
const guestRun = spawn(process.execPath, [path.join(HERE, 'meet-virtual-speaker.mjs'), '--e2ee'], { stdio: ['ignore', 'pipe', 'pipe'] });
let guestLog = '';
guestRun.stdout.on('data', (d) => { guestLog += d; });
guestRun.stderr.on('data', (d) => { guestLog += d; });
const guestDone = new Promise((r) => guestRun.on('exit', r));
// E2EE_TRACE=1: a timeline of your tab's people count and mode while the guest joins.
const traceStart = Date.now();
const trace = (what) => { if (process.env.E2EE_TRACE) console.log(`  [${((Date.now() - traceStart) / 1000).toFixed(1)} s] ${what}`); };
if (process.env.E2EE_TRACE) {
  let last = '';
  setInterval(async () => {
    const now = await evx('(async () => `people ${MeetMap.callPeopleCount()} · mode ${await MeetMode.get()} · room peers ${MeetRoom.current()?.connection?.peers.size}`)()').catch(() => null);
    if (now && now !== last) { last = now; trace(`your tab: ${now}`); }
  }, 300).unref();
}
// The guest's page first: its "extension" (below) connects to the room before it is let in, as
// the real one does on "Ready to join?", and announces itself the moment it is in the call.
let guest = null;
const gev = (expr) => evaluate(guest, expr);
for (let end = Date.now() + 90000; Date.now() < end && !guest;) {
  const t = (await targets()).find((x) => x.type === 'page' && x.url.startsWith(MEETING) && x.targetId !== meet.targetId);
  if (t) {
    const session = await attach(t.targetId);
    if (await evaluate(session, '!!window.__meetEnhancerE2ee').catch(() => false)) guest = session;
  }
  if (!guest) await sleep(500);
}
if (!guest) { console.error(`The guest page did not open.\n${guestLog}`); process.exit(2); }

// ---- The guest's key exchange: this script in the meeting's room, with the extension's own code ----
for (const file of ['room-transport.js', 'meet-e2ee-keys.js']) new Function(fs.readFileSync(path.join(HERE, '../../extension', file), 'utf8'))();
const roomSettings = await evx('MeetRoom.settings()');
const code = MEETING.split('/').pop();
const entered = await (await fetch(`${roomSettings.server}/rooms/${code}/enter`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: roomSettings.key }) })).json();
if (!entered.token) { console.error(`The guest could not enter the room: ${JSON.stringify(entered)}`); process.exit(2); }
const room = MeetRoomTransport.connect({ url: `${roomSettings.server.replace(/^http/, 'ws')}/rooms/${code}/ws`, token: entered.token });
const b64 = (buf) => Buffer.from(buf).toString('base64');
// The guest's page gets its keys as meet-e2ee.js would from the extension (raw bytes as base64 here).
await gev(`window.__testE2eeKey = (m, b64) => window.__meetEnhancerE2ee.key(b64 ? { ...m, raw: Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer } : m); 1`);
const guestKeys = MeetE2eeKeys.start({
  meeting: () => code,
  post: ({ raw, ...m }) => { void gev(`window.__testE2eeKey(${JSON.stringify(m)}, ${JSON.stringify(raw ? b64(raw) : '')})`).catch(() => {}); },
});
for (const type of ['status', 'disconnected', 'error', 'closed']) room.on(type, (d) => trace(`guest room ${type} ${JSON.stringify(d)}`));
room.setCrypto(guestKeys.crypto);
guestKeys.attach(room);
let hostKeys = null;
for (let i = 0; i < 30; i++) {
  await sleep(1000);
  hostKeys = await evx('MeetE2ee.keys()').catch(() => null);
  if (hostKeys?.peers > 0 && guestKeys.state().peers > 0 && hostKeys.code) break;
}
if (!(hostKeys?.peers > 0 && guestKeys.state().peers > 0)) { console.error(`Keys not exchanged: ${JSON.stringify({ host: hostKeys, guest: guestKeys.state() })}`); process.exit(2); }

// ---- The guest's shared call mode: meet-call-mode.js itself, on the guest's room ----
let guestMode = 'auto';
const followers = new Set();
const setGuestMedia = (on) => gev(`window.__meetEnhancerE2ee.setActive(${on}); window.__meetEnhancerE2ee.setVideoActive(${on}); 1`).catch(() => {});
await setGuestMedia(false);
globalThis.MeetRoom = { current: () => ({ connection: room, meeting: code }), meetingFromUrl: () => code, onConnection: () => () => {} };
// In the call as soon as the guest's page shows the call (checked as often as the extension does).
let guestInCall = false, metAt = 0;
const guestWatch = setInterval(async () => {
  const now = await gev(`!!${LEAVE} && !/Please wait|Aguarde|Asking to join|Pedindo para participar/.test(document.body.innerText)`).catch(() => guestInCall);
  if (now && !guestInCall) { if (!metAt) metAt = Date.now(); trace('guest page in the call'); }
  if (!now && guestInCall) trace('guest page NOT in the call');
  guestInCall = now;
}, 200);
globalThis.MeetMap = { callPeopleCount: () => 2, inCall: () => guestInCall };
globalThis.MeetMode = {
  follow(fn) { followers.add(fn); queueMicrotask(() => fn(guestMode)); return () => followers.delete(fn); },
  async setForCall(mode) {
    if (mode === guestMode) return;
    guestMode = mode;
    await setGuestMedia(mode === 'full');
    for (const fn of [...followers]) fn(mode);
  },
};
new Function(fs.readFileSync(path.join(HERE, '../../extension/meet-call-mode.js'), 'utf8'))();
const guestSync = MeetCallMode.start({ onChange: () => guestOffer?.update(guestMode) });
// The guest's offer (meet-full-offer.js): it agrees as soon as it is asked.
globalThis.document = { documentElement: { lang: 'pt-BR' } };
globalThis.MeetE2ee = { keys: () => guestKeys.state() };
new Function(fs.readFileSync(path.join(HERE, '../../extension/meet-full-offer.js'), 'utf8'))();
let guestAsked = null;
const guestOffer = MeetFullOffer.start({
  notify(text, action) { if (action?.label) { guestAsked = text; setTimeout(() => action.run(), 300); } return () => {}; },
  setMode: (mode) => guestSync.set(mode), peers: () => guestSync.peers(), fresh: () => guestSync.fresh(), autoAgree: () => true,
});
followers.add((mode) => guestOffer.update(mode));
const guestTick = setInterval(() => { guestOffer.update(guestMode); }, 500);
guestSync.tick();


// Admitted only when the guest itself is in the call and its audio goes out (its name in your tab
// can be the waiting list). Meet may flag it as a bot: "Admit" is then under the row's "More actions".
let sending = false;
const sent = () => gev('window.__meetEnhancerE2ee?.status().counts?.sent ?? 0').catch(() => 0);
for (let end = Date.now() + 180000; Date.now() < end && !sending;) {
  if (guest && await gev(`!!${LEAVE} && !/Please wait|Aguarde|Asking to join|Pedindo para participar/.test(document.body.innerText)`).catch(() => false)) {
    await gev('window.__virtualSpeaker?.resume(); 1').catch(() => {});
    const before = await sent();
    await sleep(1500);
    sending = await sent() > before;
    continue;
  }
  await clickAt(page, `[...document.querySelectorAll('[role="menuitem"]')].find((e) => /Permitir entrada|Admitir|^.?Admit/.test(e.textContent))`)
    || await clickAt(page, `document.querySelector('button[aria-label="Admitir ${GUEST}"],button[aria-label="Admit ${GUEST}"],button[aria-label="Permitir ${GUEST}"]')`)
    || await clickAt(page, `(() => { let r = document.querySelector('button[aria-label="Negar ${GUEST}"],button[aria-label="Deny ${GUEST}"]'); for (let i = 0; i < 4 && r; i++) r = r.parentElement; return r?.querySelector('button[aria-label="Mais ações"],button[aria-label="More actions"]'); })()`)
    || await clickAt(page, `[...document.querySelectorAll('button, [role="button"]')].find((b) => /aguardando|waiting/i.test(b.textContent) && !document.querySelector('button[aria-label="Negar ${GUEST}"],button[aria-label="Deny ${GUEST}"]'))`);
  await sleep(1500);
}
await Promise.race([guestDone, sleep(5000)]);
if (!sending) { console.error(`The guest did not get into the call (or sends no audio).\n${guestLog}`); await spawnSync('--leave'); process.exit(2); }
await gev('window.__virtualSpeaker?.restart(); 1');

// ---- Your tab ----
const hostMode = () => evx('MeetMode.get()').catch(() => null);
// The Encryption panel's buttons live in open shadow roots.
const PANEL_BUTTON = (re) => `(() => {
  const walk = (root) => {
    for (const node of root.querySelectorAll('*')) {
      if (node.tagName === 'BUTTON' && !node.hidden && ${re}.test(node.textContent.trim())) return node;
      if (node.shadowRoot) { const found = walk(node.shadowRoot); if (found) return found; }
    }
    return null;
  };
  return walk(document);
})()`;
const TURN_OFF = /^(Desativar proteção adicional da chamada|Turn off extra call protection)$/;
const ENABLE = /^(Ativar criptografia de ponta a ponta|Enable end-to-end encryption)$/;
const clickPanel = (re) => evx(`(() => { const b = ${PANEL_BUTTON(re)}; if (!b) return false; b.click(); return true; })()`).catch(() => false);
const warning = () => ev(`document.getElementById('meet-enhancer-call-warning')?.shadowRoot?.textContent || ''`).catch(() => '');
async function until(test, seconds) {
  for (let end = Date.now() + seconds * 1000; Date.now() < end;) {
    const value = await test();
    if (value) return value;
    await sleep(250);
  }
  return test();
}
const both = async () => `your tab ${await hostMode()}, guest ${guestMode}`;

const startMedia = await ev('window.__meetEnhancerE2ee.status()').catch(() => null);
const startInfo = JSON.stringify({ audio: startMedia?.active, video: startMedia?.video?.active });
ok('both start in Automatic', await until(async () => await hostMode() === 'auto' && guestMode === 'auto', 3), await both());
ok('the call starts without encryption', startMedia?.active === false && startMedia.video?.active === false, startInfo);

// The offer, as the two meet.
const OFFER_TEXT = /Ativar criptografia de ponta a ponta no áudio|Turn on end-to-end encryption for audio/;
const AGREE = /^(Aceitar|Agree)$/;
const autoFull = await until(async () => await hostMode() === 'full' && guestMode === 'full', 30);
ok('the first participant has Meet Enhancer: the call goes Full by itself', !!autoFull, `after ${((Date.now() - metAt) / 1000).toFixed(1)} s; ${await both()}`);
const asked = await evx(`!!${PANEL_BUTTON(AGREE)}`).catch(() => null);
ok('…without asking anyone', asked === false && !guestAsked, `your tab asked: ${asked}; guest asked: ${!!guestAsked}`);
if (process.env.E2EE_SHOTS) fs.writeFileSync(path.join(process.env.E2EE_SHOTS, 'auto-full.png'), Buffer.from((await send('Page.captureScreenshot', { format: 'png' }, page)).data, 'base64'));
guestSync.set('auto');
await until(async () => await hostMode() === 'auto' && guestMode === 'auto', 6);
await sleep(4000);
const again = await evx(`!!${PANEL_BUTTON(AGREE)}`).catch(() => null);
ok('after a choice in this call, the offer isn’t made again', again === false, `offer shown again: ${again}`);

guestSync.set('full');
ok('the guest turns Full on: your tab follows', await until(async () => await hostMode() === 'full', 6), await both());

guestSync.set('auto');
ok('the guest turns it off: your tab follows', await until(async () => await hostMode() === 'auto', 6), await both());
const byOther = await until(async () => /outro participante|another participant/.test(await warning()) && await warning(), 4);
ok('your tab shows the warning chip saying another participant turned it off', !!byOther, byOther || '(no chip)');
if (process.env.E2EE_SHOTS) fs.writeFileSync(path.join(process.env.E2EE_SHOTS, 'turned-off-by-other.png'), Buffer.from((await send('Page.captureScreenshot', { format: 'png' }, page)).data, 'base64'));

guestSync.set('full');
ok('the guest turns it on again: your tab follows', await until(async () => await hostMode() === 'full', 6), await both());

const clicked = await clickPanel(TURN_OFF);
ok('you click “Turn off extra call protection”: the guest follows', clicked && await until(async () => guestMode === 'auto' && await hostMode() === 'auto', 6), `${clicked ? '' : '(button not found) '}${await both()}`);

guestSync.set('full');
ok('after you turned it off, the guest can still turn it on for both (the old dead end)', await until(async () => await hostMode() === 'full', 6), await both());

// Both sides toggling fast and at the same time.
for (let i = 0; i < 10; i++) {
  if (i % 2) guestSync.set(guestMode === 'full' ? 'auto' : 'full');
  else await clickPanel(await hostMode() === 'full' ? TURN_OFF : ENABLE);
  await sleep(40 + Math.floor(Math.random() * 260));
}
const settled = await until(async () => { const h = await hostMode(); return h && h === guestMode && h === guestSync.mode(); }, 8);
const guestMedia = await gev('window.__meetEnhancerE2ee.status().active').catch(() => null);
ok('both toggling fast: you end on the same mode, media included', !!settled && guestMedia === (guestMode === 'full'), `${await both()}, guest audio encryption ${guestMedia}`);

// Back in Automatic on both sides, the guest still encrypting (a switch the other way in flight).
if (await hostMode() === 'full') guestSync.set('auto');
await until(async () => await hostMode() === 'auto' && guestMode === 'auto', 6);
await setGuestMedia(true);
await gev('window.__virtualSpeaker?.restart(); 1').catch(() => {});
const c0 = (await ev('window.__meetEnhancerE2ee.status()')).counts;
await sleep(4000);
const c1 = (await ev('window.__meetEnhancerE2ee.status()')).counts;
await setGuestMedia(false);
ok('your tab in Automatic still decrypts frames from someone still in Full', c1.decrypted - c0.decrypted > 20,
  `decrypted +${c1.decrypted - c0.decrypted}, passed as they were +${c1.passed - c0.passed}, no key +${c1.nokey - c0.nokey}`);

// Someone without Meet Enhancer: the guest leaves the room but stays in the call.
guestSync.set('full');
const full = await until(async () => await hostMode() === 'full', 6);
clearInterval(guestTick);
guestSync.stop();
room.close();
await setGuestMedia(false);
const leftAt = Date.now();
const off = await until(async () => await hostMode() === 'auto', 25);
ok('someone in the call without Meet Enhancer: your tab turns Full off', full && off, `${await both()} after ${((Date.now() - leftAt) / 1000).toFixed(1)} s`);
const outsider = await until(async () => /sem o Meet Enhancer|without Meet Enhancer/.test(await warning()) && await warning(), 4);
ok('the warning chip says someone joined without Meet Enhancer', !!outsider, outsider || '(no chip)');
if (process.env.E2EE_SHOTS) fs.writeFileSync(path.join(process.env.E2EE_SHOTS, 'outsider.png'), Buffer.from((await send('Page.captureScreenshot', { format: 'png' }, page)).data, 'base64'));
const chatOn = await evx(`(() => { const t = document.querySelector(MeetMap.SEL.chatInput); return t ? t.placeholder : null; })()`).catch(() => null);
ok('chat encryption is off too', !/Mensagem criptografada|Encrypted message/.test(chatOn || ''), `chat box placeholder: ${chatOn}`);
await sleep(2500);
const notice = await evx(`(() => { const walk = (root) => { for (const n of root.querySelectorAll('*')) { if (n.getAttribute?.('role') === 'alert' && /Meet Enhancer/.test(n.textContent) && !n.hidden) return n.textContent; if (n.shadowRoot) { const f = walk(n.shadowRoot); if (f) return f; } } return ''; }; return walk(document); })()`).catch(() => '');
ok('the Encryption panel explains why Full is off', /não tem o Meet Enhancer|have Meet Enhancer/.test(notice), notice || '(no notice)');
const enableShown = await evx(`!!${PANEL_BUTTON(ENABLE)}`).catch(() => null);
ok('the Encryption panel hides “Enable” while that person is in the call', enableShown === false, `enable visible: ${enableShown}`);

await evx(`chrome.storage.local.set({ meetMode: ${JSON.stringify(modeBefore === 'off' ? 'off' : 'auto')}, meetE2eeAudio: false, meetE2eeVideo: false, meetE2eeChat: false })`).catch(() => {});
await spawnSync('--leave');
const passed = results.filter(Boolean).length;
console.log(`\n${passed}/${results.length} passed`);
ws.close();
process.exit(passed === results.length ? 0 : 1);

function spawnSync(arg) {
  // Removes virtual participants left from earlier runs (and this run's at the end).
  const r = spawn(process.execPath, [path.join(HERE, 'meet-virtual-speaker.mjs'), arg], { stdio: 'ignore' });
  return new Promise((resolve) => r.on('exit', resolve));
}
