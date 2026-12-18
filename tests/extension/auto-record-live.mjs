// Recording that starts by itself (extension/meet-auto-record.js), in a real Meet call.
//
// A virtual guest who talks joins your call. With "audio only", the recording must start with no click
// and no tab dialog, have the guest's voice, end when you leave the call and offer to save the files.
// Then your tab joins again with "with video" chosen: a notice asks, and one click starts it.
//
//   node tests/extension/auto-record-live.mjs [folder for screenshots]
//
// Needs: Chromium with --remote-debugging-port=9222, the unpacked extension loaded, your Meet tab in a
// call with nobody else, ffmpeg. Your settings are put back and the test recordings deleted. Exit
// 0 = all passed, 1 = a check failed, 2 = environment missing.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CDP = process.env.CDP_URL || 'http://127.0.0.1:9222';
const SPEAKER = path.join(path.dirname(new URL(import.meta.url).pathname), 'meet-virtual-speaker.mjs');
const VOICE = path.join(path.dirname(SPEAKER), '.cache/bolinho-de-chuva.ogg');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const ok = (name, pass, detail = '') => { results.push(pass); console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${detail ? `\n     ${detail}` : ''}`); };
const speaker = (...args) => new Promise((resolve) => spawn(process.execPath, [SPEAKER, ...args], { stdio: 'ignore' }).on('exit', resolve));
let restore = async () => {};
const quit = async (code, message) => { if (message) console.error(message); await restore().catch(() => {}); await speaker('--leave'); process.exit(code); };

const version = await (await fetch(`${CDP}/json/version`).catch(() => null))?.json().catch(() => null);
if (!version) { console.error(`No Chromium with remote debugging at ${CDP}.`); process.exit(2); }
const ws = new WebSocket(version.webSocketDebuggerUrl);
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let seq = 0;
const waits = new Map(), contexts = new Map();
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (waits.has(d.id)) { waits.get(d.id)(d); waits.delete(d.id); }
  else if (d.method === 'Runtime.executionContextCreated') contexts.get(d.sessionId)?.push(d.params.context);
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
async function evaluate(session, expression, contextId) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true, ...(contextId ? { contextId } : {}) }, session);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}
const meetPages = async () => (await send('Target.getTargets')).targetInfos.filter((t) => t.type === 'page' && /^https:\/\/meet\.google\.com\/\w{3}-\w{4}-\w{3}/.test(t.url));
const LEAVE = `document.querySelector('button[aria-label="Leave call"],button[aria-label="Sair da chamada"]')`;
const button = (re) => `[...document.querySelectorAll('button')].find((b) => ${re}.test((b.getAttribute('aria-label') || '') + '|' + b.textContent.trim()))`;

await speaker('--leave');
const host = (await meetPages())[0];
const page = host && await attach(host.targetId);
if (!page || !await evaluate(page, `!!${LEAVE}`)) await quit(2, 'Open the debug Chromium in a Meet call first.');
let world = null;
for (const { id, name } of [...contexts.get(page)].reverse()) {
  if (name === 'Meet Enhancer' && await evaluate(page, `typeof MeetMap === 'object' && !!chrome.runtime?.id`, id).catch(() => false)) { world = id; break; }
}
if (!world) await quit(2, 'Meet Enhancer is not running in the Meet tab.');
async function click(expression) {
  const at = await evaluate(page, `(() => { const b = (${expression})?.getBoundingClientRect(); return b?.width ? { x: b.x + b.width / 2, y: b.y + b.height / 2 } : null; })()`).catch(() => null);
  if (at) for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 }, page);
  return !!at;
}

// ---- The two guests ----
async function join(name, others) {
  void speaker(VOICE, name);
  let session = null, id = null;
  for (const end = Date.now() + 60000; Date.now() < end;) {
    const target = (await meetPages()).find((t) => t.targetId !== host.targetId && !others.includes(t.targetId));
    if (target && !session) { id = target.targetId; session = await attach(id); }
    if (session && await evaluate(session, `!!${LEAVE} && !/Please wait|Aguarde|Asking to join|Pedindo para participar/.test(document.body.innerText)`).catch(() => false)) return { session, id };
    await click(`[...document.querySelectorAll('[role="menuitem"]')].find((e) => /Permitir entrada|Admitir|^.?Admit/.test(e.textContent))`)
      || await click(`document.querySelector('button[aria-label="Admitir ${name}"],button[aria-label="Admit ${name}"],button[aria-label="Permitir ${name}"]')`)
      || await click(`(() => { let r = document.querySelector('button[aria-label="Negar ${name}"],button[aria-label="Deny ${name}"]'); for (let i = 0; i < 4 && r; i++) r = r.parentElement; return r?.querySelector('button[aria-label="Mais ações"],button[aria-label="More actions"]'); })()`);
    await sleep(800);
  }
  return quit(2, `${name} did not get into the call.`);
}
const SHOTS = process.argv[2];
const shot = async (name) => { if (SHOTS) fs.writeFileSync(path.join(SHOTS, `${name}.png`), Buffer.from((await send('Page.captureScreenshot', {}, page)).data, 'base64')); };
const until = async (check, ms) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(250)) { const v = await check().catch(() => null); if (v) return v; } return null; };
async function findWorld() {
  for (const { id, name } of [...contexts.get(page)].reverse())
    if (name === 'Meet Enhancer' && await evaluate(page, `typeof MeetMap === 'object' && !!chrome.runtime?.id`, id).catch(() => false)) return id;
  return null;
}
const KEYS = ['meetAutoRecord', 'meetAutoRecordKind'];
const set = (values) => evaluate(page, `chrome.storage.local.set(${JSON.stringify(values)}).then(() => 1)`, world);
const before = await evaluate(page, `chrome.storage.local.get(${JSON.stringify(KEYS)})`, world);
const realDialog = () => evaluate(page, `(() => { if (window.__realDisplayMedia) navigator.mediaDevices.__meetEnhancerHook.original = window.__realDisplayMedia; delete window.__realDisplayMedia; return 1; })()`);
restore = () => realDialog().then(() => evaluate(page, `chrome.storage.local.remove(${JSON.stringify(KEYS)}).then(() => chrome.storage.local.set(${JSON.stringify(before)})).then(() => 1)`, world));
const state = () => evaluate(page, `window.__meetEnhancerRecorder?.status() ?? { state: 'idle' }`);
const CARDS = `[...(document.getElementById('meet-enhancer-room-notices')?.shadowRoot.querySelectorAll('.card') ?? [])]`;
const notice = (re) => evaluate(page, `${CARDS}.map((c) => c.innerText).find((t) => ${re}.test(t)) ?? null`);
const noticeButton = (re) => `${CARDS}.flatMap((c) => [...c.querySelectorAll('button')]).find((b) => ${re}.test(b.textContent))`;
// Counts the tab dialogs. Chrome's own can't be answered from here: a moving canvas with a tone takes its place.
const watchDialogs = () => evaluate(page, `(() => {
  window.__dialogs = [];
  window.__realDisplayMedia ??= navigator.mediaDevices.__meetEnhancerHook.original;
  navigator.mediaDevices.__meetEnhancerHook.original = async () => {
    window.__dialogs.push(navigator.userActivation.isActive);
    const canvas = document.createElement('canvas'), g = canvas.getContext('2d'), ctx = new AudioContext(), tone = ctx.createOscillator(), out = ctx.createMediaStreamDestination();
    canvas.width = 640; canvas.height = 360; setInterval(() => { g.fillStyle = 'hsl(' + Date.now() / 20 % 360 + ' 60% 50%)'; g.fillRect(0, 0, 640, 360); }, 100);
    tone.connect(out); tone.start();
    return new MediaStream([canvas.captureStream(10).getVideoTracks()[0], out.stream.getAudioTracks()[0]]);
  };
  return 1;
})()`);
const ROOT = `(await (await navigator.storage.getDirectory()).getDirectoryHandle('meet-enhancer-recordings'))`;
// The level of each audio file of a recording, which is then deleted.
async function takeRecording(folder) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'meet-auto-record-')), levels = {};
  const names = await evaluate(page, `(async () => { const names = []; for await (const n of (await ${ROOT}.getDirectoryHandle(${JSON.stringify(folder)})).keys()) names.push(n); return names; })()`);
  for (const name of names.filter((n) => !n.endsWith('.json'))) {
    const data = await evaluate(page, `(async () => {
      const bytes = new Uint8Array(await (await (await (await ${ROOT}.getDirectoryHandle(${JSON.stringify(folder)})).getFileHandle(${JSON.stringify(name)})).getFile()).arrayBuffer());
      let text = ''; for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
      return btoa(text);
    })()`);
    const file = path.join(directory, name);
    fs.writeFileSync(file, Buffer.from(data, 'base64'));
    const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-vn', '-ac', '1', '-ar', '8000', '-f', 'f32le', 'pipe:1'], { maxBuffer: 1 << 28 });
    const pcm = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
    levels[name] = { seconds: Number((pcm.length / 8000).toFixed(1)), level: Number(Math.sqrt(pcm.reduce((sum, x) => sum + x * x, 0) / (pcm.length || 1)).toFixed(4)) };
  }
  fs.rmSync(directory, { recursive: true });
  await evaluate(page, `(async () => { await ${ROOT}.removeEntry(${JSON.stringify(folder)}, { recursive: true }); return 1; })()`);
  return levels;
}

// ---- Audio only: no click ----
await watchDialogs();
await set({ meetAutoRecord: true, meetAutoRecordKind: 'audio' });
await sleep(4000);
ok('alone in the call: waits', (await state()).state === 'idle');
await join('Professora Teste', []);
const joined = Date.now();
const running = await until(async () => { const s = await state(); return s.state === 'recording' && s; }, 20000);
ok('someone joins: audio recording starts by itself', running?.audioProvider === 'streams' && running.video === false, running ? `${((Date.now() - joined) / 1000).toFixed(1)} s after the guest was in` : 'never started');
if (!running) { await shot('audio-failed'); console.log(await notice('/./')); await quit(1); }
ok('no tab dialog', (await evaluate(page, 'window.__dialogs.length')) === 0);
ok('a notice says it', !!await until(() => notice('/Recording this meeting|Gravando esta reunião/'), 3000));
await shot('audio');
await sleep(12000);
await click(LEAVE);
await sleep(1000);
// An organizer may be asked whether to only leave or end the call.
await click(button('/Just leave the call|Só sair da chamada|Apenas sair/i'));
const offer = await until(() => notice('/Recording saved in this browser|Gravação salva neste navegador/'), 15000);
ok('leaving the call ends it, and a notice offers to save', !!offer && (await state()).state === 'idle' && !!await evaluate(page, `!!${noticeButton('/Save to a folder|Salvar numa pasta/')}?.getBoundingClientRect().width`));
await shot('saved');
const voices = await takeRecording(running.folder);
ok('the guest\'s voice is in a file', Object.entries(voices).some(([name, { seconds, level }]) => name.startsWith('Stream ') && seconds > 10 && level > 0.005), JSON.stringify(voices));

// ---- With video: a notice and one click ----
await set({ meetAutoRecordKind: 'video' });
contexts.set(page, []);
await send('Page.enable', {}, page);
await send('Page.navigate', { url: host.url.split(/[?#]/)[0] }, page);
const back = await until(async () => await evaluate(page, `!!${LEAVE}`) || (await click(`[...document.querySelectorAll('button')].find((b) => /^(Participar agora|Join now|Mudar para cá|Switch here)$/i.test(b.textContent.trim()) && !b.disabled)`), await sleep(600), null), 30000);
world = await until(findWorld, 8000);
if (!back || !world) await quit(2, 'Could not join the call again.');
await watchDialogs();
ok('with video: a notice asks first', !!await until(() => notice('/Record this meeting\\?|Gravar esta reunião\\?/'), 15000) && (await state()).state === 'idle' && (await evaluate(page, 'window.__dialogs.length')) === 0);
await shot('video');
await click(noticeButton('/^(Record|Gravar)$/'));
const filming = await until(async () => { const s = await state(); return s.state === 'recording' && s; }, 15000);
ok('one click starts it, inside the click', filming?.video === true && filming.audioProvider === 'host' && JSON.stringify(await evaluate(page, 'window.__dialogs')) === '[true]');
if (filming) {
  await sleep(4000);
  await evaluate(page, 'window.__meetEnhancerRecorder.stop("user").then(() => 1)');
  const film = await takeRecording(filming.folder);
  ok('the video file has sound', Object.entries(film).some(([name, { level }]) => name.startsWith('Meeting') && level > 0.005), JSON.stringify(film));
}
console.log(`${results.filter(Boolean).length}/${results.length}`);
await quit(results.every(Boolean) ? 0 : 1);
