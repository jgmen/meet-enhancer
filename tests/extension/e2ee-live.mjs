// Encrypted audio (branch e2ee-audio-poc) in a real Meet call: Google can't understand it, we can.
//
// Two participants with encryption on: your Meet tab (the extension, signed in) and a virtual guest
// (meet-virtual-speaker.mjs --e2ee) whose fake microphone reads a real Portuguese recording. The
// guest has no extension: this script joins the meeting's room for it and runs the same key
// exchange (extension/meet-e2ee-keys.js), handing its keys to its page. No key is built in. In your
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
await evaluate(worker, `chrome.storage.local.set({ meetE2eeAudio: true, meetCaptions: { provider: 'meet' } }).then(() => setTimeout(() => chrome.runtime.reload(), 100)), 1`).catch(() => {});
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
// Admitted only when the guest itself is in the call and its audio goes out (its name in your tab
// can be the waiting list). Meet may flag it as a bot: "Admit" is then under the row's "More actions".
let guest = null, sending = false;
const gev = (expr) => evaluate(guest, expr);
const sent = () => gev('window.__meetEnhancerE2ee?.status().counts?.sent ?? 0').catch(() => 0);
for (let end = Date.now() + 180000; Date.now() < end && !sending;) {
  if (!guest) {
    const t = (await targets()).find((x) => x.type === 'page' && x.url.startsWith(MEETING) && x.targetId !== meet.targetId);
    if (t) guest = await attach(t.targetId);
  }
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
await sleep(2000);

// ---- Both encrypt and decrypt each other ----
const counts = async (s) => (await evaluate(s, 'window.__meetEnhancerE2ee.status()')).counts;
let h0 = await counts(page), g0 = await counts(guest);
await sleep(8000);
let h1 = await counts(page), g1 = await counts(guest);
ok('the guest sends encrypted, nothing in the clear', g1.encrypted - g0.encrypted > 100 && g1.clear === 0 && g1.errors === 0, `encrypted +${g1.encrypted - g0.encrypted}, clear ${g1.clear}, errors ${g1.errors}`);
ok('your tab decrypts the guest', h1.decrypted - h0.decrypted > 100 && h1.failed === 0, `decrypted +${h1.decrypted - h0.decrypted}, failed ${h1.failed}`);
ok('the guest decrypts your tab', g1.decrypted - g0.decrypted > 100 && g1.failed === 0, `decrypted +${g1.decrypted - g0.decrypted}, failed ${g1.failed}`);
ok('your tab sends encrypted, nothing in the clear', h1.encrypted - h0.encrypted > 100 && h1.clear === 0, `encrypted +${h1.encrypted - h0.encrypted}, clear ${h1.clear}`);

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
const openChat = async (session) => { for (let i = 0; i < 6 && !await evaluate(session, `!!${CHAT_BOX}?.offsetWidth`).catch(() => false); i++) { await clickAt(session, CHAT_BUTTON); await sleep(1500); } };
const pageText = (session) => evaluate(session, 'document.body.innerText').catch(() => '');
await evx(`chrome.storage.local.set({ meetE2eeChat: true })`);
await openChat(page); await openChat(guest);
// You -> the guest: typed and sent with the real keyboard.
const mine = `Mensagem secreta do chat ${Date.now().toString(36)}`;
await clickAt(page, CHAT_BOX);
await send('Input.insertText', { text: mine }, page);
for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, ...(type === 'keyDown' ? { text: '\r' } : {}) }, page);
let token = null;
for (let i = 0; i < 20 && !token; i++) { await sleep(1000); token = (await pageText(guest)).match(/mex1:([A-Za-z0-9_-]{40,})/)?.[1] ?? null; }
const guestScreen = await pageText(guest);
ok('chat: what Google delivers is only a code (the guest\'s screen, no extension)', !!token && !guestScreen.includes(mine), token ? `mex1:${token.slice(0, 40)}…` : '(no message arrived)');
const openedByGuest = token ? await guestKeys.openText(token) : null;
ok('chat: with the exchanged keys, the guest reads it', openedByGuest === mine, String(openedByGuest));
ok('chat: your own message shows as text, with a lock, in your chat', (await pageText(page)).includes(`🔒 ${mine}`));
// The guest -> you: sealed with the guest's key, sent through its chat box.
const theirs = `Resposta criptografada do convidado ${Date.now().toString(36)}`;
const sealed = `🔒 Encrypted message (Meet Enhancer) mex1:${await guestKeys.sealText(theirs)}`;
await gev(`(async () => { const b = ${CHAT_BOX}; Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(b, ${JSON.stringify(sealed)}); b.dispatchEvent(new Event('input', { bubbles: true })); await new Promise((r) => setTimeout(r, 300)); document.querySelector('button[jsname="SoqoBf"],button[aria-label="Send a message"],button[aria-label="Enviar uma mensagem"]').click(); return 1; })()`);
let shown = false;
for (let i = 0; i < 20 && !shown; i++) { await sleep(1000); shown = (await pageText(page)).includes(`🔒 ${theirs}`); }
ok('chat: a message the guest sealed shows as text in your chat', shown, shown ? theirs : (await pageText(page)).match(/mex1:\S{0,30}/)?.[0] || '(not arrived)');
await evx(`chrome.storage.local.set({ meetE2eeChat: false })`);

// ---- Control: the guest's encryption off, Google's captions must work ----
await evx(`globalThis.__meetEnhancerSupportController.captions().choose('meet')`).catch(() => {});
await gev('window.__meetEnhancerE2ee.setActive(false); window.__virtualSpeaker.restart(); 1');
const control = await googleCaptions(30);
ok('control, guest NOT encrypted: Google Meet captions do work', control.length > 0, control.slice(-5).join(' | '));
await gev('window.__meetEnhancerE2ee.setActive(true); 1');
await evx(`globalThis.__meetEnhancerSupportController.captions().choose('enhancer')`).catch(() => {});

room.close();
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
