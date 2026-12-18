// Encrypted audio (branch e2ee-audio-poc) in a real Meet call: Google can't understand it, we can.
//
// Two participants with encryption on: your Meet tab (the extension, signed in) and a virtual guest
// (meet-virtual-speaker.mjs --e2ee) whose fake microphone reads a real Portuguese recording. The
// guest has no extension: this script plays it, with the extension's own code. It joins the
// meeting's room for it, runs the same key exchange (extension/meet-e2ee-keys.js), handing its keys
// to its page, and the shared call mode (meet-call-mode.js, meet-full-offer.js), so the call
// encrypts itself in Automatic as it would between two people with Meet Enhancer. No key is built in. In your
// tab, Google Meet's captions (made on Google's servers) must show nothing of what the guest says,
// while Meet Enhancer's own transcription (local Whisper, on the decrypted audio) must write it.
// A control at the end turns the guest's encryption off: then Google's captions must work.
//
//   node tests/extension/e2ee-live.mjs [https://meet.google.com/xxx-xxxx-xxx]
//
// Needs: Chromium with --remote-debugging-port=9222, the unpacked extension loaded, a Meet tab open
// (it is moved to the meeting given and joins it). Exit 0 = all passed, 1 = a check failed,
// 2 = environment missing. It leaves the guest out of the call and the transcription running.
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
// Automatic (meet-mode.js): the call starts unencrypted and encrypts itself once the guest, playing
// Meet Enhancer below, is in the call. The mode before the test comes back at the end.
const modeBefore = await evaluate(worker, `chrome.storage.local.get('meetMode').then((r) => r.meetMode || 'auto')`).catch(() => 'auto');
await evaluate(worker, `chrome.storage.local.set({ meetMode: 'auto', meetCaptions: { provider: 'meet' } }).then(() => setTimeout(() => chrome.runtime.reload(), 100)), 1`).catch(() => {});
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
// A fresh start: no call state kept from an earlier run (meet-mode.js keeps it on reload).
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
ok('your tab: encryption hooked into the call', !!host?.hooked && host.senders > 0 && host.receivers > 0, JSON.stringify({ hooked: host?.hooked, senders: host?.senders, receivers: host?.receivers }));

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
const guestState = guestKeys.state();
ok('keys exchanged both ways over the room (no key built in)', hostKeys?.peers > 0 && guestState.peers > 0, JSON.stringify({ host: hostKeys, guest: guestState }));
ok('both see the same security code', !!hostKeys?.code && hostKeys.code === guestState.code, `${hostKeys?.code} / ${guestState.code}`);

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

// ---- The call encrypts itself: both sides with Meet Enhancer (meet-full-offer.js agrees by itself) ----
let hostFull = null;
for (let i = 0; i < 30 && !(hostFull === 'full' && guestMode === 'full'); i++) { await sleep(1000); hostFull = await evx('MeetMode.get()').catch(() => null); }
ok('the call turns encryption on by itself (Automatic, both with Meet Enhancer)', hostFull === 'full' && guestMode === 'full', `your tab ${hostFull}, guest ${guestMode}`);
await sleep(2000);

// ---- Both encrypt and decrypt each other ----
// The call started unencrypted, so "nothing in the clear" counts from here, after it turned on.
const counts = async (s) => (await evaluate(s, 'window.__meetEnhancerE2ee.status()')).counts;
let h0 = await counts(page), g0 = await counts(guest);
await sleep(8000);
let h1 = await counts(page), g1 = await counts(guest);
ok('the guest sends encrypted, nothing in the clear', g1.encrypted - g0.encrypted > 100 && g1.clear === g0.clear && g1.errors === 0, `encrypted +${g1.encrypted - g0.encrypted}, clear +${g1.clear - g0.clear}, errors ${g1.errors}`);
ok('your tab decrypts the guest', h1.decrypted - h0.decrypted > 100 && h1.failed === 0, `decrypted +${h1.decrypted - h0.decrypted}, failed ${h1.failed}`);
ok('the guest decrypts your tab', g1.decrypted - g0.decrypted > 100 && g1.failed === 0, `decrypted +${g1.decrypted - g0.decrypted}, failed ${g1.failed}`);
ok('your tab sends encrypted, nothing in the clear', h1.encrypted - h0.encrypted > 100 && h1.clear === h0.clear, `encrypted +${h1.encrypted - h0.encrypted}, clear +${h1.clear - h0.clear}`);

// ---- Video: cameras and a screen share, encrypted as VP9 ----
const vstatus = async (session) => (await evaluate(session, 'window.__meetEnhancerE2ee.status().video').catch(() => null)) || {};
// Frames Chrome actually decoded in your tab, per incoming video stream.
const decodedVideo = () => ev(`(async () => { const o = {}; for (const { object, track } of window.__meetEnhancerMedia.receivers()) { if (track?.kind !== 'video') continue; (await object.getStats()).forEach((r) => { if (r.type === 'inbound-rtp' && r.packetsReceived) o[r.ssrc] = { decoded: r.framesDecoded || 0, w: r.frameWidth || 0, h: r.frameHeight || 0 }; }); } return o; })()`);
const gained = (a, b) => Object.entries(b).map(([k, v]) => ({ ssrc: k, frames: v.decoded - (a[k]?.decoded || 0), size: `${v.w}x${v.h}` })).filter((x) => x.frames > 0);
let hv0 = await vstatus(page), gv0 = await vstatus(guest), d0 = await decodedVideo();
await sleep(6000);
let hv1 = await vstatus(page), gv1 = await vstatus(guest), d1 = await decodedVideo();
const vdelta = (a, b, k) => (b.counts?.[k] || 0) - (a.counts?.[k] || 0);
ok('video: your camera goes out encrypted, as VP9, nothing in the clear', vdelta(hv0, hv1, 'encrypted') > 30 && !vdelta(hv0, hv1, 'clear') && !!hv1.codecs.send?.['video/VP9'],
  `encrypted +${vdelta(hv0, hv1, 'encrypted')}, clear +${vdelta(hv0, hv1, 'clear')}, AV1 dropped before the switch ${hv1.counts?.codec}, codecs ${JSON.stringify(hv1.codecs.send)}`);
ok('video: the guest\'s camera goes out encrypted, as VP9', vdelta(gv0, gv1, 'encrypted') > 5 && !vdelta(gv0, gv1, 'clear'), `encrypted +${vdelta(gv0, gv1, 'encrypted')}, clear +${vdelta(gv0, gv1, 'clear')}, codecs ${JSON.stringify(gv1.codecs.send)}`);
ok('video: the guest decrypts your camera', vdelta(gv0, gv1, 'decrypted') > 30 && !vdelta(gv0, gv1, 'failed'), `decrypted +${vdelta(gv0, gv1, 'decrypted')}, failed ${vdelta(gv0, gv1, 'failed')}`);
const camera = gained(d0, d1);
ok('video: your tab decrypts the guest\'s camera and Chrome decodes the picture', vdelta(hv0, hv1, 'decrypted') > 5 && !vdelta(hv0, hv1, 'failed') && camera.length > 0,
  `decrypted +${vdelta(hv0, hv1, 'decrypted')}, failed ${vdelta(hv0, hv1, 'failed')}, decoded ${JSON.stringify(camera)}`);
if (process.env.E2EE_SHOTS) fs.writeFileSync(path.join(process.env.E2EE_SHOTS, 'camera.png'), Buffer.from((await send('Page.captureScreenshot', { format: 'png' }, page)).data, 'base64'));
// The guest presents (its "screen" is a canvas): a new connection, encrypted from its start.
const PRESENT = `[...document.querySelectorAll('button')].find((b) => /^(Share screen|Present now|Apresentar agora|Compartilhar tela)$/i.test(b.getAttribute('aria-label') || ''))`;
// The guest's window is in the background: its buttons are clicked from its page, as a user
// gesture (screen sharing needs one; mouse events do not reach it while it presents).
const gclick = (expr) => send('Runtime.evaluate', { expression: `(${expr})?.click()`, userGesture: true }, guest);
await gclick(PRESENT);
let presenting = null;
for (let i = 0; i < 20 && !presenting; i++) {
  await sleep(1500);
  const d = await decodedVideo();
  presenting = Object.entries(d).find(([, v]) => v.w >= 960) || null;
}
const hv2 = await vstatus(page), d2 = await decodedVideo();
await sleep(5000);
const hv3 = await vstatus(page), d3 = await decodedVideo();
const screen = gained(d2, d3).filter((x) => /^(9[6-9]\d|1\d{3,})x/.test(x.size));
ok('screen share: the guest\'s presentation reaches your tab encrypted and Chrome decodes it', !!presenting && vdelta(hv2, hv3, 'decrypted') > 10 && !vdelta(hv2, hv3, 'failed') && screen.length > 0,
  `presenting ${presenting ? presenting[1].w + 'x' + presenting[1].h : 'no'}, decrypted +${vdelta(hv2, hv3, 'decrypted')}, failed ${vdelta(hv2, hv3, 'failed')}, decoded ${JSON.stringify(screen)}, guest sends ${JSON.stringify((await vstatus(guest)).codecs?.send)}`);
if (process.env.E2EE_SHOTS) fs.writeFileSync(path.join(process.env.E2EE_SHOTS, 'screen.png'), Buffer.from((await send('Page.captureScreenshot', { format: 'png' }, page)).data, 'base64'));
await gclick(`[...document.querySelectorAll('button')].find((b) => /(Stop presenting|Parar apresentação|Parar de apresentar)/i.test((b.getAttribute('aria-label') || '') + b.textContent))`);
await sleep(2000);

// ---- Google Meet's captions: nothing ----
const CAPTIONS_BUTTON = `document.querySelector('button[aria-label="Captions and translation"],button[aria-label="Legendas e tradução"]')`;
const REGION = `document.querySelector('[role="region"][aria-label="Legendas"],[role="region"][aria-label="Captions"]')`;
const NAMES = new Set([GUEST, 'Joao G', 'Você', 'You', 'P', 'J']);
// Controls inside Meet's captions area, not speech.
const CONTROLS = /^(Ir para o fim|Jump to (the )?(end|bottom))$/i;
async function googleCaptions(seconds) {
  const seen = new Set();
  for (let i = 0; i < seconds * 2; i++) {
    await sleep(500);
    const text = await ev(`(${REGION})?.textContent ? [...(${REGION}).querySelectorAll('*')].filter((e) => !e.children.length).map((e) => e.textContent.trim()).join('\\n') : ''`).catch(() => '');
    for (const line of text.split('\n').map((l) => l.trim()).filter((l) => l && !NAMES.has(l) && !CONTROLS.test(l) && !/^[a-z_]+$/.test(l))) seen.add(line);
  }
  return [...seen];
}
if (await ev(`${CAPTIONS_BUTTON}?.getAttribute('aria-pressed')`) !== 'true') {
  await ev('document.activeElement?.blur?.()');
  for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: 'c', code: 'KeyC', text: type === 'keyDown' ? 'c' : undefined, windowsVirtualKeyCode: 67 }, page);
  await sleep(2000);
}
ok('Google Meet captions are on', await ev(`!!${REGION}`));
await gev('window.__virtualSpeaker.restart(); 1');
const google = await googleCaptions(30);
ok('Google Meet captions: nothing of what the guest says (30 s of speech)', google.length === 0, google.length ? google.slice(-5).join(' | ') : '(nothing)');

// ---- Meet Enhancer's transcription: the words ----
const started = await evx(`(async () => { const c = globalThis.__meetEnhancerSupportController?.captions?.(); return c ? (await c.startAndChoose()).ok : false; })()`).catch((e) => String(e));
ok('Meet Enhancer transcription started', started === true, String(started));
await gev('window.__virtualSpeaker.restart(); 1');
const OURS = `[...(document.querySelector('meet-enhancer-captions')?.shadowRoot?.querySelectorAll('.block') || [])].map((b) => ({ name: b.querySelector('.name').textContent, text: b.querySelector('.text').textContent }))`;
let ours = [];
const heard = new Map(); // what our captions wrote for the guest, newest last
for (let end = Date.now() + 180000; Date.now() < end;) {
  await sleep(1000);
  ours = await ev(OURS).catch(() => []);
  // Not your own voice. (With Chrome's decoder, which encryption needs, the guest may show as
  // "Participant": its name is not known on that path yet.)
  for (const b of ours) if (!/^(Joao G|Você|You)$/.test(b.name) && b.text.trim()) heard.set(b.text.trim().slice(0, 40), `${b.name}: ${b.text.trim()}`);
  const words = [...heard.values()].join(' ').split(/\s+/).filter(Boolean).length;
  if (words >= 15) break;
}
const ourText = [...heard.values()].join(' … ');
ok('Meet Enhancer transcription writes what the guest says', ourText.split(/\s+/).filter(Boolean).length >= 15, ourText.slice(-300) || JSON.stringify(ours));

// ---- Meet's chat, encrypted (meet-chat-e2ee.js) ----
const CHAT_BUTTON = `[...document.querySelectorAll('button')].find((b) => /^(Chat com todos|Chat with everyone|Conversar com todos)/i.test(b.getAttribute('aria-label') || ''))`;
const CHAT_BOX = `document.querySelector('textarea[jsname="YPqjbf"],textarea[aria-label="Send a message"],textarea[aria-label="Enviar uma mensagem"]')`;
const openChat = async (session) => { for (let i = 0; i < 6 && !await evaluate(session, `!!${CHAT_BOX}?.offsetWidth`).catch(() => false); i++) { if (session === guest) await gclick(CHAT_BUTTON); else await clickAt(session, CHAT_BUTTON); await sleep(1500); } };
const pageText = (session) => evaluate(session, 'document.body.innerText').catch(() => '');
await openChat(page); await openChat(guest);
// You -> the guest: typed and sent with the real keyboard.
const mine = `Mensagem do chat com o texto literal mex1: ${Date.now().toString(36)}`;
await clickAt(page, CHAT_BOX);
await ev(`(() => { const b = ${CHAT_BOX}; Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(b, ''); b.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
await send('Input.insertText', { text: mine }, page);
for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, ...(type === 'keyDown' ? { text: '\r' } : {}) }, page);
let token = null;
for (let i = 0; i < 20 && !token; i++) { await sleep(1000); token = (await pageText(guest)).match(/mex1:([A-Za-z0-9_-]{40,})/)?.[1] ?? null; }
const guestScreen = await pageText(guest);
ok('chat: what Google delivers is only a code (the guest\'s screen, no extension)', !!token && !guestScreen.includes(mine), token ? `mex1:${token.slice(0, 40)}…` : '(no message arrived)');
const openedByGuest = token ? await guestKeys.openText(token) : null;
ok('chat: with the exchanged keys, the guest reads it', openedByGuest === mine, String(openedByGuest));
const lockByTime = (text) => ev(`(() => {
  const bubble = [...document.querySelectorAll('[data-mex-sealed]')].find((b) => b.textContent.includes(${JSON.stringify(text)}) && !/mex1:[A-Za-z0-9_-]{40,}/.test(b.textContent));
  if (!bubble || getComputedStyle(bubble, '::after').content !== 'none') return false;
  for (let row = bubble.parentElement; row && !row.matches('[role="log"], [data-panel-id="2"]'); row = row.parentElement) {
    if (row.querySelectorAll('button[data-message-id]').length > 1) return false;
    const time = row.querySelector('[data-mex-sealed-time]');
    if (time) return !bubble.contains(time) && getComputedStyle(time, '::before').content === '""';
  }
  return false;
})()`);
ok('chat: your own message is readable, with a lock before its timestamp', (await pageText(page)).includes(mine) && !(await pageText(page)).includes(`🔒 ${mine}`) && await lockByTime(mine));
// The guest -> you: sealed with the guest's key, sent through its chat box.
const theirs = `Resposta criptografada do convidado ${Date.now().toString(36)}`;
const sealed = `🔒 Encrypted message (Meet Enhancer) mex1:${await guestKeys.sealText(theirs)}`;
await gev(`(async () => { const b = ${CHAT_BOX}; Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(b, ${JSON.stringify(sealed)}); b.dispatchEvent(new Event('input', { bubbles: true })); await new Promise((r) => setTimeout(r, 300)); document.querySelector('button[jsname="SoqoBf"],button[aria-label="Send a message"],button[aria-label="Enviar uma mensagem"]').click(); return 1; })()`);
let shown = false;
for (let i = 0; i < 20 && !shown; i++) { await sleep(1000); shown = (await pageText(page)).includes(theirs) && await lockByTime(theirs); }
ok('chat: the guest’s encrypted message is readable, with a lock before its timestamp', shown, shown ? theirs : (await pageText(page)).match(/mex1:\S{0,30}/)?.[0] || '(not arrived)');
if (process.env.E2EE_SHOTS) fs.writeFileSync(path.join(process.env.E2EE_SHOTS, 'chat.png'), Buffer.from((await send('Page.captureScreenshot', { format: 'png' }, page)).data, 'base64'));

// ---- Control: the guest's encryption off, Google's captions must work ----
await evx(`globalThis.__meetEnhancerSupportController.captions().choose('meet')`).catch(() => {});
await gev('window.__meetEnhancerE2ee.setActive(false); window.__virtualSpeaker.restart(); 1');
const gc0 = (await evaluate(guest, 'window.__meetEnhancerE2ee.status().counts')).clear;
const control = await googleCaptions(30);
const gc1 = (await evaluate(guest, 'window.__meetEnhancerE2ee.status().counts')).clear;
ok('control, guest NOT encrypted: Google Meet captions do work', control.length > 0, control.length ? control.slice(-5).join(' | ') : `(nothing; the guest sent ${gc1 - gc0} audio frames in the clear meanwhile)`);
await gev('window.__meetEnhancerE2ee.setActive(true); 1');
await evx(`globalThis.__meetEnhancerSupportController.captions().choose('enhancer')`).catch(() => {});

clearInterval(guestWatch); clearInterval(guestTick);
room.close();
await evx(`chrome.storage.local.set({ meetMode: ${JSON.stringify(modeBefore)} })`).catch(() => {});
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
