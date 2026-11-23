// Meet Enhancer captions (extension/meet-captions.js) in the real Meet, driven with real clicks and
// keys over the Chrome DevTools Protocol. Nothing is simulated: Meet's own captions, the tray, the
// transcription (local Whisper) and the settings popup are the real ones.
//
// Needs: Chromium with --remote-debugging-port=9222, the unpacked extension loaded, your Meet tab in
// a call, and someone speaking Portuguese in it, e.g. a virtual participant:
//   node tests/extension/meet-virtual-speaker.mjs
//   node tests/extension/captions-live.mjs
//
// It reloads the extension twice (which stops a running transcription), turns Meet's captions on if
// they are off, switches the captions source back and forth and leaves Meet Enhancer's captions on
// with the transcription running. The first run downloads the speech model (hundreds of MB).
// Exit 0 = all passed, 1 = a check failed, 2 = environment missing.

const CDP = process.env.CDP_URL || 'http://127.0.0.1:9222';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const ok = (name, pass, detail = '') => { results.push(pass); console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${detail ? `  ${detail}` : ''}`); };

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
  // The extension's isolated world: the newest one (each reload adds another).
  if (world) params.contextId = Math.max(...contexts.get(sessionId).filter((x) => x.name === world).map((x) => x.id));
  const r = await send('Runtime.evaluate', params, sessionId);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}

const targets = async () => (await send('Target.getTargets')).targetInfos;
// Virtual participants (meet-virtual-speaker.mjs) live in browser contexts made over CDP; yours is the default one.
const { browserContextIds: madeContexts = [] } = await send('Target.getBrowserContexts');
const meet = (await targets()).find((t) => t.type === 'page' && /^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}/.test(t.url) && !madeContexts.includes(t.browserContextId));
if (!meet) { console.error('No Meet meeting tab found. Join a call first.'); process.exit(2); }

async function extensionWorker() {
  for (const t of await targets()) {
    if (t.type !== 'service_worker' || !t.url.startsWith('chrome-extension://') || !t.url.endsWith('/background.js')) continue;
    const s = await attach(t.targetId);
    if (await evaluate(s, 'chrome.runtime.getManifest().name').catch(() => '') === 'Meet Enhancer') return { session: s, id: new URL(t.url).host };
    await send('Target.detachFromTarget', { sessionId: s });
  }
  return null;
}
async function reloadExtension() {
  const w = await extensionWorker();
  if (!w) { console.error('Meet Enhancer is not loaded in this Chromium.'); process.exit(2); }
  await evaluate(w.session, 'setTimeout(() => chrome.runtime.reload(), 100), 1').catch(() => {});
  await sleep(5000);
  return w.id;
}

// ---- The Meet tab ----
let page = await attach(meet.targetId);
const ev = (expr) => evaluate(page, expr);
const evx = (expr) => evaluate(page, expr, 'Meet Enhancer');
async function click(elementExpr) {
  const at = await ev(`(() => { const e = (${elementExpr}); if (!e) return null; const b = e.getBoundingClientRect(); return b.width ? { x: b.x + b.width / 2, y: b.y + b.height / 2 } : null; })()`);
  if (!at) return false;
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: 'left', clickCount: 1 }, page);
  return true;
}
async function key(k) {
  for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: k, code: `Key${k.toUpperCase()}`, text: type === 'keyDown' ? k : undefined, windowsVirtualKeyCode: k.toUpperCase().charCodeAt(0) }, page);
}
const CAPTIONS_BUTTON = `document.querySelector('button[aria-label="Captions and translation"],button[aria-label="Legendas e tradução"]')`;
const TRAY = `document.querySelector('[role="dialog"][aria-label="Captions and translation"],[role="dialog"][aria-label="Legendas e tradução"]')`;
const PICKER = `${TRAY}?.querySelector('meet-enhancer-captions-source')?.shadowRoot`;
const OURS = `document.querySelector('meet-enhancer-captions')?.shadowRoot`;
const STATE = `(() => {
  const host = document.querySelector('meet-enhancer-captions'), s = host?.shadowRoot, chip = s?.querySelector('.chip');
  const region = document.querySelector('[role="region"][jscontroller="KPn5nb"],[role="region"][aria-label="Captions"],[role="region"][aria-label="Legendas"]');
  return {
    on: ${CAPTIONS_BUTTON}?.getAttribute('aria-pressed'),
    ours: !!host && !host.hidden && host.getBoundingClientRect().height > 0,
    hideNative: document.documentElement.hasAttribute('data-meet-enhancer-captions'),
    nativeVisible: region ? [...region.children].filter((b) => b.querySelector('img')).some((b) => getComputedStyle(b).visibility === 'visible') : false,
    chip: chip && getComputedStyle(chip).display !== 'none' ? chip.textContent : null,
    blocks: [...(s?.querySelectorAll('.block') || [])].map((b) => ({ name: b.querySelector('.name').textContent, text: b.querySelector('.text').textContent })),
  };
})()`;
const until = async (test, ms) => { const end = Date.now() + ms; let s; for (;;) { s = await ev(STATE); if (test(s) || Date.now() > end) return s; await sleep(500); } };
const openTray = async () => { if (!await ev(`!!${TRAY}?.offsetWidth`)) { await click(CAPTIONS_BUTTON); await sleep(1000); } return ev(`!!${PICKER}`); };
const closeTray = async () => { if (await ev(`!!${TRAY}?.offsetWidth`)) { await click(CAPTIONS_BUTTON); await sleep(700); } };
const provider = () => evx(`chrome.storage.local.get('meetCaptions').then((r) => r.meetCaptions?.provider || 'meet')`);
const pickSource = (re) => click(`[...(${PICKER}?.querySelectorAll('button[role="radio"]') || [])].find((b) => ${re}.test(b.textContent))`);

// 0. A fresh extension (the transcription stops), Meet's captions on, Meet Enhancer's chosen.
const extensionId = await reloadExtension();
if (!await ev('!!document.querySelector(\'button[aria-label="Leave call"],button[aria-label="Sair da chamada"]\')')) { console.error('The Meet tab is not in a call.'); process.exit(2); }
if ((await ev(STATE)).on !== 'true') { await key('c'); await until((s) => s.on === 'true', 4000); }
await evx(`chrome.storage.local.set({ meetCaptions: { provider: 'enhancer' } })`);

// 1. Transcription stopped: Meet's captions stay, with a way to resume.
let s = await until((x) => !!x.chip, 8000);
ok('stopped: Google Meet captions are not hidden', !s.hideNative, JSON.stringify({ hideNative: s.hideNative }));
ok('stopped: a chip offers to resume', /Retomar|Resume/.test(s.chip || ''), s.chip || '');

// 2. Resume from the chip: our captions replace Meet's, with the speaker's name.
await click(`${OURS}?.querySelector('.chip button')`);
s = await until((x) => x.blocks.some((b) => b.text.trim().length > 3 && !/^(Joao|Você|You)/.test(b.name)) && !x.chip, 180000);
const remote = s.blocks.find((b) => !/^(Você|You)$/.test(b.name));
ok('resumed: our captions show what a participant says', !!remote, s.blocks.map((b) => `${b.name}: ${b.text.slice(-60)}`).join(' | '));
ok('resumed: the name is a person, not an icon', !!remote && !/^[a-z_]+$/.test(remote.name), remote?.name || '');
ok('resumed: Meet\'s text is hidden', s.hideNative && !s.nativeVisible);
ok('resumed: no status chip once the model is ready', !s.chip, s.chip || '');

// 3. Meet's size and color: ours follow the text Meet would show.
const look = await ev(`(() => { const r = document.querySelector('[role="region"][jscontroller="KPn5nb"],[role="region"][aria-label="Legendas"],[role="region"][aria-label="Captions"]');
  const t = r && [...r.children].find((b) => b.querySelector('img'))?.lastElementChild; const o = ${OURS}?.querySelector('.text');
  return t && o ? [getComputedStyle(t).fontSize, getComputedStyle(o).fontSize, getComputedStyle(t).color, getComputedStyle(o).color] : null; })()`);
ok('same font size and color as Meet\'s captions', !!look && look[0] === look[1] && look[2] === look[3], JSON.stringify(look));

// 4. A plate only where the color would not read: none on Meet's dark stage, one on the light theme.
const theme = await ev(`document.documentElement.getAttribute('data-meet-theme')`);
await ev(`document.documentElement.removeAttribute('data-meet-theme')`); await sleep(1200);
const dark = await ev(`${OURS}.querySelector('.area').className`);
await ev(`document.documentElement.setAttribute('data-meet-theme', 'light')`); await sleep(1200);
const light = await ev(`${OURS}.querySelector('.area').className`);
if (theme) await ev(`document.documentElement.setAttribute('data-meet-theme', ${JSON.stringify(theme)})`); else await ev(`document.documentElement.removeAttribute('data-meet-theme')`);
ok('dark stage: no plate; light theme: a plate (white text)', dark === 'area' && /plate-/.test(light), `${dark} / ${light}`);

// 5. Meet's C shortcut turns captions off and on; ours follow.
await ev('document.activeElement?.blur?.()');
await key('c'); s = await until((x) => x.on === 'false', 4000);
ok('C off: our captions go too', s.on === 'false' && !s.ours && !s.hideNative);
await key('c'); s = await until((x) => x.on === 'true' && x.ours, 6000);
ok('C on: our captions come back', s.on === 'true' && s.ours && s.hideNative);

// 6. The source picker in Meet's captions tray.
ok('the tray has the source picker', await openTray());
await pickSource('/Google Meet/');
s = await until((x) => !x.ours && !x.hideNative, 6000);
ok('tray → Google Meet: ours hidden, Meet\'s not hidden', !s.ours && !s.hideNative);
ok('tray → Google Meet: saved', await provider() === 'meet');
await openTray();
await pickSource('/Enhancer/');
s = await until((x) => x.ours && x.hideNative, 6000);
ok('tray → Meet Enhancer with the transcription running: at once', s.ours && s.hideNative && !await ev(`!!${PICKER}?.querySelector('.hint')`));
ok('tray → Meet Enhancer: saved', await provider() === 'enhancer');
await closeTray();

// 7. Without the transcription, Meet Enhancer can't be chosen until it runs (tray).
await reloadExtension();
await evx(`chrome.storage.local.set({ meetCaptions: { provider: 'meet' } })`); await sleep(800);
await openTray();
await pickSource('/Enhancer/'); await sleep(800);
const hint = await ev(`${PICKER}?.querySelector('.hint')?.textContent || ''`);
ok('tray → Meet Enhancer, transcription stopped: refused, asks to start it', await provider() === 'meet' && /Iniciar transcrição|Start transcription/.test(hint), hint);
await closeTray();

// 8. The settings popup (a background tab, so the Meet tab stays the active one).
const { targetId: popupTarget } = await send('Target.createTarget', { url: `chrome-extension://${extensionId}/settings.html`, background: true });
const popup = await attach(popupTarget);
const pev = (expr) => evaluate(popup, expr);
const read = async () => JSON.parse(await pev(`JSON.stringify({ checked: document.querySelector('input[name=captions]:checked')?.value, result: document.getElementById('captions-result').textContent,
  start: document.getElementById('captions-actions').hidden ? null : document.getElementById('captions-start').textContent })`));
await sleep(2500);
await pev(`document.querySelector('input[value=enhancer]').click()`); await sleep(1200);
let p = await read();
ok('popup → Meet Enhancer, transcription stopped: refused, offers to start it', p.checked === 'meet' && p.start === 'Start transcription', JSON.stringify(p));
await pev(`document.getElementById('captions-start').click()`);
for (let i = 0; i < 60 && p.checked !== 'enhancer'; i++) { await sleep(1000); p = await read(); }
ok('popup → Start transcription: it runs and Meet Enhancer is chosen', p.checked === 'enhancer' && await provider() === 'enhancer', JSON.stringify(p));
await pev(`document.querySelector('input[value=meet]').click()`); await sleep(1200);
ok('popup → Google Meet', (await read()).checked === 'meet' && await provider() === 'meet');
await pev(`document.querySelector('input[value=enhancer]').click()`); await sleep(1200);
p = await read();
ok('popup → Meet Enhancer with the transcription running: accepted', p.checked === 'enhancer' && await provider() === 'enhancer', p.result);
await send('Target.closeTarget', { targetId: popupTarget });

const passed = results.filter(Boolean).length;
console.log(`\n${passed}/${results.length} passed`);
ws.close();
process.exit(passed === results.length ? 0 : 1);
