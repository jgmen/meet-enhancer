// Separated streams while someone shares their screen again and again, in a real Meet call.
//
// Two virtual guests join your call: a teacher and a student. The teacher keeps talking, shares a
// moving video with sound (a 660 Hz tone) 6 times, for short and long moments, and goes on talking at
// the end. Meet makes each presentation a new participant, yet the recording must have one file for
// the teacher, whole, one for the student and one for all the presentations. The student is muted
// after the first share, so the two voices can be told apart.
//
//   node tests/extension/recording-share-live.mjs
//
// Needs: Chromium with --remote-debugging-port=9222, the unpacked extension loaded, your Meet tab in a
// call with nobody else, ffmpeg. The test recording is deleted at the end. Exit 0 = all passed,
// 1 = a check failed, 2 = environment missing.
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
const quit = async (code, message) => { if (message) console.error(message); await speaker('--leave'); process.exit(code); };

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
const teacher = await join('Professora Teste', []);
const student = await join('Aluno Teste', [teacher.id]);
// The shared screen plays a pulsing tone (a steady one is taken for noise).
await evaluate(teacher.session, `(() => {
  const md = navigator.mediaDevices, screen = md.getDisplayMedia;
  md.getDisplayMedia = async (options) => {
    const base = await screen.call(md, options), ctx = new AudioContext(), out = ctx.createMediaStreamDestination();
    // A video playing: the whole picture moves, 25 times a second.
    const canvas = document.createElement('canvas'), g = canvas.getContext('2d');
    canvas.width = 1280; canvas.height = 720;
    const started = performance.now();
    setInterval(() => {
      const t = (performance.now() - started) / 1000;
      for (let x = 0; x < 16; x++) { g.fillStyle = 'hsl(' + (x * 22 + t * 90) % 360 + ' 70% 50%)'; g.fillRect((x * 80 + t * 200) % 1360 - 80, 0, 81, 720); }
      g.fillStyle = '#fff'; g.font = '80px sans-serif'; g.fillText('video ' + t.toFixed(1), 440, 380);
    }, 40);
    const [shown] = base.getVideoTracks(), video = canvas.captureStream(25).getVideoTracks()[0];
    // What Meet asks a shared tab's track, as the virtual guest's own one answers it.
    video.getSettings = () => shown.getSettings();
    video.getCapabilities = () => shown.getCapabilities();
    Object.defineProperty(video, 'label', { value: shown.label });
    const stream = new MediaStream([video]);
    const tone = ctx.createOscillator(), gain = ctx.createGain(), pulse = ctx.createOscillator(), depth = ctx.createGain();
    tone.frequency.value = 660; gain.gain.value = 0.15; pulse.frequency.value = 2; depth.gain.value = 0.15;
    pulse.connect(depth).connect(gain.gain); tone.connect(gain).connect(out); tone.start(); pulse.start();
    stream.addTrack(out.stream.getAudioTracks()[0]);
    return stream;
  };
  return 1;
})()`);
await sleep(2000);

// ---- Recording, started as the Record window does (without Chrome's tab picker) ----
await evaluate(page, `chrome.runtime.sendMessage({ type: 'MEET_RECORDER_LOAD' }).then((r) => r.ok)`, world);
const selectors = await evaluate(page, `(() => { const { participant, speaking, selfTileIcons, presentationTileIcons, tileMenuIcon } = MeetMap.SEL; return { participant, speaking, selfTileIcons, presentationTileIcons, tileMenuIcon }; })()`, world);
const command = (cmd, options) => evaluate(page, `new Promise((resolve, reject) => {
  const id = 'live-' + Math.random();
  addEventListener('message', function reply({ data }) {
    if (data?.type !== 'reply' || data.id !== id) return;
    removeEventListener('message', reply);
    if (data.ok) resolve(data.saved || data.status); else reject(new Error(data.error));
  });
  postMessage({ __meetEnhancerRec: 'command', id, cmd: ${JSON.stringify(cmd)}, options: ${JSON.stringify(options || {})} }, location.origin);
})`);
await evaluate(page, `(() => { const hook = navigator.mediaDevices.__meetEnhancerHook; window.__realDisplayMedia = hook.original; hook.original = async () => new MediaStream(); return 1; })()`);
await command('start', { video: false, audioProvider: 'streams', selectors });
const t0 = Date.now(), seconds = () => (Date.now() - t0) / 1000;
const PRESENT = `${button('/^(Share screen|Present now|Apresentar agora|Compartilhar tela)\\|/i')}?.click()`;
const STOP = `${button('/Stop presenting|Parar apresentação|Parar de apresentar/i')}?.click()`;
const SHARES = [6, 3, 5, 8, 3, 5]; // how long each one lasts, in seconds
const spans = {};
await sleep(5000);
spans.before = [1, seconds()];
for (const [i, length] of SHARES.entries()) {
  const from = seconds();
  await evaluate(teacher.session, PRESENT); await sleep(length * 1000);
  spans[`share${i + 1}`] = [from + 1.7, seconds()]; // the sound takes about 1 s to arrive
  await evaluate(teacher.session, STOP); await sleep(2500);
  if (!i) { await evaluate(student.session, `${button('/^(Turn off microphone|Desativar microfone)/i')}?.click()`); spans.muted = [seconds() + 1.5, 0]; }
}
const last = seconds();
await sleep(10000);
spans.final = [last, seconds()];
spans.muted[1] = seconds();
const saved = await command('stop');
await evaluate(page, `(() => { navigator.mediaDevices.__meetEnhancerHook.original = window.__realDisplayMedia; delete window.__realDisplayMedia; return 1; })()`);

// ---- The files ----
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'meet-recording-share-'));
const pcm = {};
let report = null;
for (const name of saved.files) {
  const data = await evaluate(page, `(async () => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('meet-enhancer-recordings');
    const bytes = new Uint8Array(await (await (await (await root.getDirectoryHandle(${JSON.stringify(saved.folder)})).getFileHandle(${JSON.stringify(name)})).getFile()).arrayBuffer());
    let text = ''; for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return btoa(text);
  })()`);
  const file = path.join(directory, name);
  fs.writeFileSync(file, Buffer.from(data, 'base64'));
  if (name.endsWith('.json')) { report = JSON.parse(fs.readFileSync(file, 'utf8')); continue; }
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', '8000', '-f', 'f32le', 'pipe:1'], { maxBuffer: 1 << 28 });
  pcm[name.replace(/\.\w+$/, '')] = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
}
await evaluate(page, `(async () => { const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('meet-enhancer-recordings'); await root.removeEntry(${JSON.stringify(saved.folder)}, { recursive: true }); return 1; })()`);
if (process.env.KEEP_RECORDING) console.log(`files kept in ${directory}`); else fs.rmSync(directory, { recursive: true });

const rms = (data, from, to) => { const part = data.subarray(from * 8000, to * 8000); let sum = 0; for (const x of part) sum += x * x; return Math.sqrt(sum / (part.length || 1)); };
// The share of the sound between two moments that is the 660 Hz tone, in 50 ms windows.
function tone(data, from, to) {
  let matched = 0, total = 0;
  for (let start = Math.floor(from * 8000); start + 400 <= to * 8000; start += 400) {
    let re = 0, im = 0;
    for (let i = 0; i < 400; i++) { const x = data[start + i] || 0, a = i * 2 * Math.PI * 660 / 8000; re += x * Math.cos(a); im += x * Math.sin(a); total += x * x; }
    matched += 2 * (re * re + im * im) / 400;
  }
  return total ? matched / total : 0;
}
const shares = SHARES.map((_, i) => `share${i + 1}`);
// The longest stretch without sound between two moments, in seconds.
function longestSilence(data, from, to) {
  let run = 0, longest = 0;
  for (let t = from; t + 0.1 <= to; t += 0.1) { run = rms(data, t, t + 0.1) < 0.0015 ? run + 0.1 : 0; longest = Math.max(longest, run); }
  return longest;
}
const levels = (name) => Object.fromEntries(Object.entries(spans).map(([span, [from, to]]) => [span, Number(rms(pcm[name], from, to).toFixed(4))]));
const people = Object.keys(pcm).filter((name) => /^Stream /.test(name));
const tones = (name) => shares.map((share) => tone(pcm[name], ...spans[share]));
for (const name of [...people, 'Presentation'].filter((name) => pcm[name])) console.log(`  ${name}: level ${JSON.stringify(levels(name))}, video sound ${tones(name).map((n) => n.toFixed(2)).join(' ')}`);
console.log(`  voices: ${report.events.filter((e) => e.event === 'voice').map((e) => `${e.voice} -> ${e.output} (${(e.ms / 1000).toFixed(1)} s)`).join(', ')}; frames dropped ${report.pcmDrops}`);

ok(`one file per person: two remote voices, after ${SHARES.length} shares`, people.length === 2, saved.files.join(', '));
const teacherFile = people.find((name) => levels(name).final > 0.005);
const { muted, ...talking } = teacherFile ? levels(teacherFile) : {};
ok('the teacher’s file has the voice before, in every share and at the end', !!teacherFile && Object.values(talking).every((level) => level > 0.005), JSON.stringify(talking));
const gap = teacherFile ? longestSilence(pcm[teacherFile], 1, spans.final[1]) : Infinity;
ok('…without a hole from start to end', gap < 1.5, `longest silence ${gap.toFixed(1)} s in ${spans.final[1].toFixed(0)} s`);
ok('the student’s file is another one, silent while muted', people.length === 2 && people.some((name) => name !== teacherFile && levels(name).before > 0.005 && levels(name).muted < 0.002));
ok('every shared video is in one file, with its sound', !!pcm.Presentation && tones('Presentation').every((n) => n > 0.8));
ok('no video sound in the people’s files', people.every((name) => tones(name).every((n) => n < 0.25)));
ok('nothing was dropped', report.pcmDrops === 0 && report.droppedEvents === 0);
const passed = results.filter(Boolean).length;
console.log(`\n${passed}/${results.length} passed`);
await quit(passed === results.length ? 0 : 1);
