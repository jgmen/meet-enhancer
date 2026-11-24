// A virtual participant that speaks, for testing transcription and captions in a real call.
//
// It joins the Meet call open in the debug Chromium (--remote-debugging-port=9222) as a guest from a
// separate browser context (its own cookies, no extension). Its microphone is a recording played in a
// loop through Web Audio and its camera a canvas with its name, so no device, permission or browser
// restart is needed. Your tab (the meeting's host) admits it through People.
//
//   node tests/extension/meet-virtual-speaker.mjs [voice.ogg|.wav|.mp3] [name]   join and speak
//   node tests/extension/meet-virtual-speaker.mjs --leave                         remove every virtual participant
//   node tests/extension/meet-virtual-speaker.mjs --e2ee [voice] [name]           join with encrypted audio
//     (extension/meet-e2ee.js with audio and video encryption on; its keys come from whoever runs the
//     key exchange for it, e.g. e2ee-live.mjs)
//
// Without a file it speaks Brazilian Portuguese: "Bolinho de Chuva" from the Spoken Portuguese
// Wikipedia (Wikimedia Commons, CC BY-SA), downloaded once into tests/extension/.cache/.
import fs from 'node:fs';
import path from 'node:path';

const CDP = process.env.CDP_URL || 'http://127.0.0.1:9222';
const CACHE = path.join(path.dirname(new URL(import.meta.url).pathname), '.cache');
const DEFAULT_VOICE = 'https://upload.wikimedia.org/wikipedia/commons/2/2d/Bolinho_de_Chuva.ogg';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const version = await (await fetch(`${CDP}/json/version`)).json();
const ws = new WebSocket(version.webSocketDebuggerUrl);
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let seq = 0;
const waits = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && waits.has(d.id)) { waits.get(d.id)(d); waits.delete(d.id); } };
const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
  const id = ++seq;
  waits.set(id, (d) => (d.error ? reject(new Error(`${method}: ${d.error.message}`)) : resolve(d.result)));
  ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
});
const evaluate = async (sessionId, expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }, sessionId);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
};

const { targetInfos } = await send('Target.getTargets');
if (process.argv[2] === '--leave') {
  const { browserContextIds: madeContexts = [] } = await send('Target.getBrowserContexts');
  for (const t of targetInfos.filter((t) => t.type === 'page' && madeContexts.includes(t.browserContextId) && t.url.startsWith('https://meet.google.com/'))) {
    await send('Target.closeTarget', { targetId: t.targetId }).catch(() => {});
    if (t.browserContextId) await send('Target.disposeBrowserContext', { browserContextId: t.browserContextId }).catch(() => {});
    console.log('left', t.targetId);
  }
  process.exit(0);
}

const e2ee = process.argv.includes('--e2ee');
const positional = process.argv.slice(2).filter((a) => !a.startsWith('--'));
let voiceFile = positional[0];
const name = positional[1] || 'Professor Teste';
if (!voiceFile) {
  voiceFile = path.join(CACHE, 'bolinho-de-chuva.ogg');
  if (!fs.existsSync(voiceFile)) {
    fs.mkdirSync(CACHE, { recursive: true });
    const res = await fetch(DEFAULT_VOICE, { headers: { 'user-agent': 'meet-enhancer-tests/1.0' } });
    if (!res.ok) { console.error(`Could not download the voice (${res.status}). Pass a speech file instead.`); process.exit(2); }
    fs.writeFileSync(voiceFile, Buffer.from(await res.arrayBuffer()));
  }
}
if (!fs.existsSync(voiceFile)) { console.error('usage: node meet-virtual-speaker.mjs [voice.ogg] [name]'); process.exit(2); }
// Your tab is in the default browser context; virtual participants are in contexts made over CDP.
const { browserContextIds: madeContexts = [] } = await send('Target.getBrowserContexts');
const host = targetInfos.find((t) => t.type === 'page' && /^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}/.test(t.url) && !madeContexts.includes(t.browserContextId));
if (!host) { console.error('Open the meeting in the debug Chromium first.'); process.exit(2); }
const meetingUrl = host.url.split(/[?#]/)[0];

// Devices: a looping recording through Web Audio as the microphone and a canvas with the name as
// the camera. No real device or permission is used.
const injected = `(() => {
  const B64 = ${JSON.stringify(fs.readFileSync(voiceFile).toString('base64'))};
  const NAME = ${JSON.stringify(name)};
  const md = navigator.mediaDevices;
  let ctx = null, dest = null, ready = null, canvas = null;
  function voice() {
    ready ??= (async () => {
      ctx = new AudioContext({ sampleRate: 48000 });
      dest = ctx.createMediaStreamDestination();
      const bytes = Uint8Array.from(atob(B64), (c) => c.charCodeAt(0));
      const buffer = await ctx.decodeAudioData(bytes.buffer);
      let src = null;
      const play = (offset = 0) => { src?.stop(); src = ctx.createBufferSource(); src.buffer = buffer; src.loop = true; src.connect(dest); src.start(0, offset); };
      play();
      const resume = () => { if (ctx.state !== 'running') void ctx.resume(); };
      addEventListener('pointerdown', resume, true);
      setInterval(resume, 1000);
      window.__virtualSpeaker = { ctx, restart: () => play(0), pause: () => ctx.suspend(), resume: () => ctx.resume(), duration: buffer.duration };
    })();
    return ready.then(() => dest.stream.getAudioTracks()[0].clone());
  }
  function camera() {
    if (!canvas) {
      canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 360;
      const g = canvas.getContext('2d');
      const draw = () => {
        g.fillStyle = '#1e3a5f'; g.fillRect(0, 0, 640, 360);
        g.fillStyle = '#fff'; g.font = '600 40px sans-serif'; g.textAlign = 'center'; g.fillText(NAME, 320, 170);
        g.font = '24px sans-serif'; g.fillText(new Date().toLocaleTimeString(), 320, 220);
      };
      draw(); setInterval(draw, 500);
    }
    return canvas.captureStream(10).getVideoTracks()[0];
  }
  // "Present now": a canvas instead of Chrome's picker, so the guest can share a screen too.
  md.getDisplayMedia = async () => {
    const c = document.createElement('canvas'); c.width = 1280; c.height = 720;
    const g = c.getContext('2d');
    const draw = () => {
      g.fillStyle = '#f1f3f4'; g.fillRect(0, 0, 1280, 720);
      g.fillStyle = '#174ea6'; g.font = '600 64px sans-serif'; g.textAlign = 'center'; g.fillText('Apresentação de teste', 640, 330);
      g.fillStyle = '#3c4043'; g.font = '40px sans-serif'; g.fillText(NAME + ' · ' + new Date().toLocaleTimeString(), 640, 420);
    };
    draw(); setInterval(draw, 500);
    const stream = c.captureStream(10);
    // Meet refuses a track that does not say what was shared ("Something went wrong when screen
    // sharing"): it passes for a tab.
    const t = stream.getVideoTracks()[0], settings = t.getSettings.bind(t), caps = t.getCapabilities?.bind(t);
    t.getSettings = () => ({ ...settings(), displaySurface: 'browser', logicalSurface: true, cursor: 'never', width: 1280, height: 720 });
    t.getCapabilities = () => ({ ...(caps?.() || {}), displaySurface: 'browser', logicalSurface: true });
    Object.defineProperty(t, 'label', { value: 'web-contents-media-stream://1:1' });
    return stream;
  };
  md.getUserMedia = async (constraints = {}) => {
    const out = new MediaStream();
    if (constraints.audio) out.addTrack(await voice());
    if (constraints.video) out.addTrack(camera());
    return out;
  };
  const device = (kind, deviceId, label) => ({ kind, deviceId, label, groupId: 'virtual', toJSON() { return { kind, deviceId, label, groupId: 'virtual' }; } });
  md.enumerateDevices = async () => [device('audioinput', 'default', 'Virtual voice'), device('videoinput', 'virtual-camera', 'Virtual camera'), device('audiooutput', 'default', 'Default')];
  const query = navigator.permissions.query.bind(navigator.permissions);
  navigator.permissions.query = async (d) => {
    if (d?.name === 'microphone' || d?.name === 'camera') { const s = new EventTarget(); s.state = 'granted'; s.name = d.name; s.onchange = null; return s; }
    return query(d);
  };
})();`;

const { browserContextId } = await send('Target.createBrowserContext', { disposeOnDetach: false });
const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId, newWindow: true, background: true });
const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
await send('Page.enable', {}, sessionId);
await send('Runtime.enable', {}, sessionId);
await send('Page.addScriptToEvaluateOnNewDocument', { source: injected }, sessionId);
if (e2ee) {
  // Encrypted audio (proof of concept): the extension's page script with its switch on, before Meet loads.
  const script = fs.readFileSync(new URL('../../extension/meet-e2ee.js', import.meta.url), 'utf8');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `try { localStorage.setItem('meetEnhancerE2eeAudio', 'on'); localStorage.setItem('meetEnhancerE2eeVideo', 'on'); } catch {}\n${script}` }, sessionId);
}
await send('Browser.grantPermissions', { browserContextId, origin: 'https://meet.google.com', permissions: ['audioCapture', 'videoCapture'] });
await send('Page.navigate', { url: meetingUrl }, sessionId);
console.log('virtual participant page', targetId);

// Guest lobby: allow mic and camera, type the name, then "Ask to join".
const clickText = (re) => `(() => { const b = [...document.querySelectorAll('button')].find((b) => ${re}.test(b.textContent.trim()) && !b.disabled); if (b) { b.click(); return true; } return false; })()`;
let state = '';
for (let i = 0; i < 40 && state !== 'asked'; i++) {
  await sleep(1000);
  await evaluate(sessionId, clickText(/^(Allow microphone and camera|Use microphone and camera|Permitir microfone e câmera|Usar microfone e câmera)$/i)).catch(() => {});
  // Newer lobby: "Continue as guest" first (its icon's ligature follows the text).
  await evaluate(sessionId, clickText(/^(Continue as guest|Continuar como convidado)/i)).catch(() => {});
  const hasName = await evaluate(sessionId, `(() => { const i = document.querySelector('input[type="text"]'); if (!i) return null; if (!i.value) i.focus(); return i.value; })()`).catch(() => null);
  if (hasName === '') { await send('Input.insertText', { text: name }, sessionId); continue; }
  if (hasName && await evaluate(sessionId, clickText(/^(Ask to join|Pedir para participar|Join now|Participar agora)$/i)).catch(() => false)) state = 'asked';
}
console.log('lobby:', state || 'stuck');
if (state !== 'asked') process.exit(1);

// The host admits it (the "Admit" button in the notification, or in People).
const { sessionId: hostSession } = await send('Target.attachToTarget', { targetId: host.targetId, flatten: true });
// Meet asks to use the People panel (its button is the participant counter): "Admit <name>".
const admit = `(() => {
  const name = ${JSON.stringify(name)};
  const allow = [...document.querySelectorAll('button')].find((b) => /^(Admit|Admitir|Permitir) /i.test(b.getAttribute('aria-label') || '') && (b.getAttribute('aria-label') || '').includes(name));
  if (allow) { allow.click(); return 'admitted'; }
  // Opens People once (its button is a toggle; Meet also ignores panels opened in quick succession).
  if (!window.__meetVirtualSpeakerPeople && (window.__meetVirtualSpeakerPeople = true)) [...document.querySelectorAll('[jsname="ocqpFe"]')].find((b) => /^\\d+$/.test((b.innerText || '').trim()))?.click();
  return '';
})()`;
let admitted = '';
for (let i = 0; i < 30 && admitted !== 'admitted'; i++) {
  await sleep(1000);
  admitted = await evaluate(hostSession, admit).catch(() => '');
}
console.log('host:', admitted || 'no admit button found (admit it in Meet)');
await send('Target.detachFromTarget', { sessionId: hostSession });

// In the call when the host shows its tile.
const inCall = `[...document.querySelectorAll('[data-participant-id]')].some((t) => t.innerText.includes(${JSON.stringify(name)}))`;
const { sessionId: hostCheck } = await send('Target.attachToTarget', { targetId: host.targetId, flatten: true });
let joined = false;
for (let i = 0; i < 30 && !joined; i++) { await sleep(1000); joined = await evaluate(hostCheck, inCall).catch(() => false); }
await evaluate(sessionId, 'window.__virtualSpeaker?.resume()').catch(() => {});
const playing = await evaluate(sessionId, 'window.__virtualSpeaker ? window.__virtualSpeaker.ctx.state + " " + Math.round(window.__virtualSpeaker.duration) + "s" : "no voice"');
console.log(joined ? `in the call as "${name}", voice: ${playing}` : 'not in the call yet');
ws.close();
