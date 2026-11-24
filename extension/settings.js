'use strict';
// Settings popup (extension icon) and options page: automatic join requests, opening the Canvas
// together, and the room status of the Meet tab, asked from its content script. The rooms server
// comes with the build (room-config.js) and is not shown; developers override it in storage
// (chrome.storage.local meetRoomServer), see server/README.md.
const $ = (id) => document.getElementById(id);
const defaults = globalThis.MEET_ROOM_CONFIG || {};

async function load() {
  const stored = await chrome.storage.local.get(['meetRoomAutoKnock', 'meetFollowCanvas', 'meetLightTheme']);
  $('auto-knock').checked = stored.meetRoomAutoKnock ?? defaults.autoKnock ?? true;
  $('follow').checked = stored.meetFollowCanvas ?? true;
  $('light-theme').checked = stored.meetLightTheme === true;
}

$('settings').addEventListener('submit', async (event) => {
  event.preventDefault();
  await chrome.storage.local.set({ meetRoomAutoKnock: $('auto-knock').checked, meetFollowCanvas: $('follow').checked, meetLightTheme: $('light-theme').checked });
  $('saved').textContent = 'Saved.';
  setTimeout(() => { $('saved').textContent = ''; }, 4000);
  void refresh();
});

let meetTab = null;
async function ask(message) {
  if (!meetTab) return null;
  try { return await chrome.tabs.sendMessage(meetTab.id, message, { frameId: 0 }); } catch { return { unreachable: true }; }
}

const STATES = {
  off: ['', 'Shared Canvas is off in this version.'],
  idle: ['warn', 'Not connected.'],
  connecting: ['warn', 'Connecting…'],
  connected: ['ok', null],
  'waiting-approval': ['warn', null],
  denied: ['bad', 'Your request to join was declined.'],
  'needs-invite': ['warn', 'This meeting needs an invite link.'],
  closed: ['bad', 'Disconnected (opened in another tab?).'],
  error: ['bad', null],
};

function showState(tone, ...parts) {
  $('state').dataset.tone = tone;
  $('state-text').replaceChildren(...parts);
}

async function refresh() {
  // The active tab in the popup; opened as a page (options), the most recent Meet tab of the window.
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const meetTabs = await chrome.tabs.query({ url: 'https://meet.google.com/*', currentWindow: true });
  meetTab = tab?.url?.startsWith('https://meet.google.com/') ? tab : meetTabs.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0] ?? null;
  const status = await ask({ type: 'MEET_ROOM_STATUS' });
  // The server can be tested from here too, so the test works without a Meet tab.
  const hasServer = !!(await serverAddress());
  $('meeting-actions').hidden = !hasServer;
  $('test').disabled = testing;
  $('invite').hidden = status?.state !== 'connected';
  if (!meetTab) { $('meeting').textContent = 'Open a Google Meet meeting in this tab to see its status.'; showState(''); showHealth(null); return; }
  if (!status || status.unreachable) { $('meeting').textContent = 'The extension is not running in this tab yet.'; showState('warn', 'Reload the Meet tab (F5).'); showHealth(null); return; }
  showHealth(await ask({ type: 'MEET_HEALTH' }));
  if (!status.meeting) { $('meeting').textContent = 'This Meet page is not a meeting.'; showState(''); return; }

  const label = document.createElement('strong'); label.textContent = status.meeting;
  $('meeting').replaceChildren('Meeting ', label);
  const [tone, text] = STATES[status.state] || ['warn', status.state];
  if (status.state === 'connected') {
    // Counts the other people in the room (this person is always connected when this shows).
    showState(tone, status.peers === 0 ? 'No participants connected' : status.peers === 1 ? '1 participant connected' : `${status.peers} participants connected`);
  } else if (status.state === 'waiting-approval') {
    const code = document.createElement('span'); code.className = 'code'; code.textContent = status.code ?? '····';
    showState(tone, 'Waiting for approval · your code ', code);
  } else if (status.state === 'error') {
    showState(tone, `Can’t reach the server (${status.error || 'unknown error'}). Use Test connection.`);
  } else {
    showState(tone, text);
  }
}

// Meet compatibility (meet-health.js): whether the parts of Meet the extension relies on are
// still where it expects them. Shown during a call; a missing part means Meet changed.
function showHealth(health) {
  const text = $('health-text'), list = $('health-missing');
  list.hidden = true; list.replaceChildren();
  if (!health || health.unreachable || !health.results) { text.textContent = ''; return; }
  if (!health.inCall) { $('health').dataset.tone = ''; text.textContent = 'Meet compatibility is checked during a call.'; return; }
  const missing = health.results.filter((r) => r.status === 'fail');
  $('health').dataset.tone = missing.length ? 'bad' : 'ok';
  text.textContent = missing.length ? `Meet changed: ${missing.length} part${missing.length > 1 ? 's' : ''} not found` : 'Meet compatibility: all parts found';
  for (const r of missing) { const li = document.createElement('li'); li.textContent = r.label; list.append(li); }
  list.hidden = !missing.length;
}

// Result line with an animated icon: a spinner while testing, a green check that draws itself on
// success, a red X with a short shake on failure.
const SVG = 'http://www.w3.org/2000/svg';
function svg(tag, attrs) { const n = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; }
function resultIcon(kind) {
  const icon = svg('svg', { viewBox: '0 0 24 24', class: `result-icon result-icon--${kind}`, 'aria-hidden': 'true' });
  if (kind === 'testing') icon.append(svg('circle', { cx: 12, cy: 12, r: 9 }));
  else {
    icon.append(svg('circle', { class: 'disc', cx: 12, cy: 12, r: 11 }));
    if (kind === 'ok') icon.append(svg('path', { class: 'mark', d: 'M7 12.5l3.2 3.2L17 9.3', pathLength: 20 }));
    else icon.append(svg('path', { class: 'mark', d: 'M8.5 8.5l7 7', pathLength: 20 }), svg('path', { class: 'mark mark--late', d: 'M15.5 8.5l-7 7', pathLength: 20 }));
  }
  return icon;
}
/** kind: 'testing' | 'ok' | 'fail' | 'info' (text only). */
function showResult(kind, text, detail = '') {
  const result = $('result');
  result.dataset.kind = kind;
  const message = document.createElement('span'); message.className = 'result-text'; message.textContent = text;
  if (detail) { const extra = document.createElement('span'); extra.className = 'result-detail'; extra.textContent = detail; message.append(' ', extra); }
  result.replaceChildren(...(kind === 'info' ? [] : [resultIcon(kind)]), message);
}

// Same rules as room.js settings(): the build's server, or a developer's override in storage.
async function serverAddress() {
  const { meetRoomServer } = await chrome.storage.local.get('meetRoomServer');
  const server = String(meetRoomServer ?? defaults.server ?? '').trim().replace(/\/+$/, '');
  try { const u = new URL(server); if (u.protocol === 'https:' || (u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname))) return server; } catch {}
  return '';
}

// Whether the server answers at all, tested from this page. The server only serves Meet's origin,
// so the answer is opaque (no-cors): it proves the server is up, not that it accepts us.
async function probeServer(server) {
  const started = performance.now();
  try {
    await fetch(`${server}/health`, { mode: 'no-cors', cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(8000) });
    return { ok: true, ms: Math.round(performance.now() - started) };
  } catch (error) { return { ok: false, timeout: error?.name === 'TimeoutError' }; }
}

let testing = false;
async function testConnection() {
  const server = await serverAddress();
  if (!server) { showResult('fail', 'Shared Canvas is off in this version.'); return; }
  // The real path is from the Meet tab (Meet's origin, Chrome's local network rules); without a
  // Meet tab that answers, test from here and say what is missing.
  const inMeet = meetTab ? await ask({ type: 'MEET_ROOM_TEST' }) : null;
  if (inMeet?.ok) { showResult('ok', 'The Meet tab reaches the server.', Number.isFinite(inMeet.ms) ? `${inMeet.ms} ms` : ''); return; }
  if (inMeet?.status) { showResult('fail', `The server answered with an error (HTTP ${inMeet.status}). Try again later.`); return; }
  const direct = await probeServer(server);
  const ms = direct.ok ? `${direct.ms} ms` : '';
  if (!inMeet) {
    if (direct.ok) showResult('ok', 'The server is up.', `${ms} · open a Meet call to connect the Canvas`);
    else showResult('fail', direct.timeout ? 'The server took too long to answer. Try again in a moment.' : 'Can’t reach the server. Check your internet connection and try again.');
  } else if (inMeet.unreachable) {
    // The Meet tab did not answer (not loaded yet, discarded by Chrome, or the extension was updated).
    if (direct.ok) showResult('ok', 'The server is up.', `${ms} · the Meet tab isn’t responding: reload it (F5)`);
    else showResult('fail', 'Can’t reach the server. Check your internet connection and try again.');
  } else if (direct.ok) {
    if (inMeet.local) showResult('fail', 'The server is up, but Chrome blocked the Meet tab from reaching this computer. Click the icon at the left of the address bar on the Meet tab, allow “Local network access” (or answer Allow on its prompt), then reload the tab.');
    else showResult('fail', 'The server is up, but the Meet tab can’t reach it. Reload the Meet tab (F5), then use Reconnect in Meeting details.', ms);
  } else if (inMeet.local) {
    showResult('fail', 'Can’t reach the local server. Check that “npm run dev” is running.');
  } else {
    showResult('fail', direct.timeout || inMeet.error === 'timeout' ? 'The server took too long to answer. Try again in a moment.' : 'Can’t reach the server. Check your internet connection and try again.');
  }
}

$('test').addEventListener('click', async () => {
  if (testing) return;
  testing = true; $('test').disabled = true;
  showResult('testing', meetTab ? 'Testing from the Meet tab…' : 'Testing…');
  try { await testConnection(); }
  catch { showResult('fail', 'The test didn’t finish. Try again.'); }
  finally { testing = false; $('test').disabled = false; }
});

$('invite').addEventListener('click', async () => {
  const r = await ask({ type: 'MEET_ROOM_INVITE' });
  if (!r?.link) { showResult('fail', 'Could not create an invite link.'); return; }
  await navigator.clipboard.writeText(r.link);
  showResult('ok', 'Invite link copied. Whoever opens it joins without approval.');
});

setInterval(refresh, 1500);

// ---------- Captions source (meet-captions.js): Google Meet's, or Meet Enhancer's from the transcription ----------
// Meet Enhancer's captions need the transcription running in the Meet tab, so that choice goes through
// the tab, which checks it; Google Meet's can always be chosen.
const captionRadios = [...document.querySelectorAll('input[name="captions"]')];
let captionsBusy = false;
async function refreshCaptions() {
  const status = meetTab ? await ask({ type: 'MEET_CAPTIONS_STATUS' }) : null;
  const live = status && !status.unreachable;
  const { meetCaptions } = await chrome.storage.local.get('meetCaptions');
  const provider = live ? status.provider : meetCaptions?.provider === 'enhancer' ? 'enhancer' : 'meet';
  for (const radio of captionRadios) radio.checked = radio.value === provider;
  // Without a Meet tab in a call, Meet Enhancer's captions can't be turned on from here.
  captionRadios.find((r) => r.value === 'enhancer').disabled = !live || !status.inCall;
  if (captionsBusy) return;
  const result = $('captions-result');
  $('captions-actions').hidden = true;
  if (!live || !status.inCall) result.textContent = provider === 'enhancer' ? 'Meet Enhancer captions show during a call while Transcribe is running.' : 'To use Meet Enhancer captions, join a call and start Transcribe.';
  else if (provider === 'enhancer' && !status.running) { result.textContent = 'Transcription stopped: Google Meet captions show until it runs again.'; $('captions-actions').hidden = false; $('captions-start').textContent = 'Resume transcription'; }
  else if (provider === 'enhancer') result.textContent = status.on ? 'Showing Meet Enhancer captions.' : 'Turn captions on in Meet (CC button or the C key) to see them.';
  else result.textContent = '';
}
for (const radio of captionRadios) {
  radio.addEventListener('change', async () => {
    if (!radio.checked) return;
    if (radio.value === 'meet') { await (meetTab ? ask({ type: 'MEET_CAPTIONS_SET', provider: 'meet' }) : null); await chrome.storage.local.set({ meetCaptions: { provider: 'meet' } }); void refreshCaptions(); return; }
    const r = await ask({ type: 'MEET_CAPTIONS_SET', provider: 'enhancer' });
    if (r?.ok) { void refreshCaptions(); return; }
    // Needs the transcription first: offer to start it.
    captionRadios.find((x) => x.value === 'meet').checked = true;
    captionsBusy = true;
    $('captions-result').textContent = 'Meet Enhancer captions come from the live transcription. Start it first (let everyone know).';
    $('captions-start').textContent = 'Start transcription';
    $('captions-actions').hidden = false;
  });
}
$('captions-start').addEventListener('click', async () => {
  $('captions-start').disabled = true;
  $('captions-result').textContent = 'Starting the transcription…';
  const r = await ask({ type: 'MEET_CAPTIONS_START' });
  $('captions-start').disabled = false;
  captionsBusy = false;
  if (!r?.ok) { $('captions-result').textContent = 'The transcription did not start. Open Meeting tools → Transcribe in Meet to see why.'; return; }
  void refreshCaptions();
});
setInterval(() => { void refreshCaptions(); }, 1500);
void load().then(refresh).then(refreshCaptions);

// ---------- Page editor during calls (background.js): needs the permission for all sites ----------
(async () => {
  const ALL_SITES = ['https://*/*', 'http://*/*'];
  const { peAutoMeeting = true } = await chrome.storage.local.get('peAutoMeeting');
  $('editor-meeting').checked = peAutoMeeting && await chrome.permissions.contains({ origins: ALL_SITES });
  $('editor-meeting').addEventListener('change', async () => {
    if ($('editor-meeting').checked) {
      const granted = await chrome.permissions.request({ origins: ALL_SITES }).catch(() => false);
      if (!granted) { $('editor-meeting').checked = false; return; }
      await chrome.storage.local.set({ peAutoMeeting: true });
    } else {
      await chrome.storage.local.set({ peAutoMeeting: false });
    }
  });
})();

// ---------- Where the editor's controls go while a tab is presented (background.js, stream.js) ----------
(async () => {
  const { peShareControls = 'page' } = await chrome.storage.local.get('peShareControls');
  $('editor-share-panel').checked = peShareControls === 'panel';
  $('editor-share-panel').addEventListener('change', () => { void chrome.storage.local.set({ peShareControls: $('editor-share-panel').checked ? 'panel' : 'page' }); });
})();

// ---------- Mode in meetings (meet-mode.js): off, auto (default) or full ----------
// The saved encryption switches follow the default for compatibility with older builds.
(async () => {
  const MODES = ['off', 'auto', 'full'];
  const radios = [...document.querySelectorAll('input[name="mode"]')];
  const current = async () => { const { meetMode } = await chrome.storage.local.get('meetMode'); return MODES.includes(meetMode) ? meetMode : 'auto'; };
  const show = (mode) => { for (const r of radios) r.checked = r.value === mode; };
  show(await current());
  for (const r of radios) r.addEventListener('change', () => {
    if (!r.checked) return;
    const full = r.value === 'full';
    void chrome.storage.local.set({ meetMode: r.value, meetE2eeAudio: full, meetE2eeVideo: full, meetE2eeChat: full }).then(refreshE2ee);
  });
  chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && 'meetMode' in changes) { show(changes.meetMode.newValue); void refreshE2ee(); } });
  async function refreshE2ee() {
    const preference = await current();
    const result = $('e2ee-result');
    const s = meetTab ? await ask({ type: 'MEET_E2EE_STATUS' }) : null;
    if ((s?.mode ?? preference) !== 'full') { result.textContent = ''; return; }
    const prefix = preference === 'auto' ? 'Full mode is on for this meeting. ' : '';
    const showStatus = (text) => { result.textContent = prefix + text; };
    if (!s || s.unreachable) { showStatus(meetTab ? 'Reload the Meet tab to start encryption.' : 'Full: encryption turns on when you meet someone with Meet Enhancer.'); return; }
    if (!s.hooked) { showStatus('Reload the Meet tab to start encryption.'); return; }
    if (s.blocked || s.video?.blocked) { showStatus('Outgoing media blocked. Reload and rejoin to start encryption.'); return; }
    if (!s.active || !s.video?.active) { showStatus('Starting encryption…'); return; }
    if (s.senders + s.video.senders === 0) { showStatus('No outgoing audio or video.'); return; }
    const c = s.counts;
    if (!s.workerReady || !s.sendKey || !c) { showStatus('Starting encryption…'); return; }
    const x = s.exchange;
    showStatus(`Encrypting.${x?.code ? ` Security code ${x.code} (keys with ${x.peers}).` : x && !x.connected ? ' Not connected to the room: keys cannot be exchanged.' : ''} Audio frames sent encrypted: ${c.encrypted} · decrypted: ${c.decrypted}.`);
  }
  setInterval(() => { void refreshE2ee(); }, 1500);
  // meetTab is found by load(); give it a moment the first time.
  setTimeout(() => { void refreshE2ee(); }, 300);
})();

// ---------- Page editor (page-editor/) for the active tab ----------
(async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let url = null;
  try { url = tab?.url ? new URL(tab.url) : null; } catch {}
  const web = url && /^https?:$/.test(url.protocol) && !/^https:\/\/chromewebstore\.google\.com/.test(url.href);
  if (!web) {
    $('editor-site').textContent = 'Open a web page in this tab to edit it. Chrome doesn’t let extensions change its own pages.';
    $('editor-open').disabled = true;
    return;
  }
  $('editor-site').textContent = `Draw, highlight, edit text, restyle and rearrange ${url.hostname.replace(/^www\./, '')}. Changes stay in this browser.`;
  const status = await chrome.tabs.sendMessage(tab.id, { type: 'PE_STATUS' }, { frameId: 0 }).catch(() => null);
  if (status?.open) $('editor-open').textContent = 'Close the editor';
  $('editor-open').addEventListener('click', async () => {
    $('editor-open').disabled = true;
    const reply = await chrome.runtime.sendMessage({ type: 'PE_TOGGLE_TAB', tabId: tab.id }).catch(() => null);
    if (reply?.ok) { window.close(); return; }
    $('editor-open').disabled = false;
    $('editor-result').textContent = 'This page can’t be edited (Chrome blocks extensions on it).';
  });

  // Apply on every visit: a permission for this site only, asked here (it needs a click on an extension page).
  const origin = url.origin;
  $('editor-auto-row').hidden = false;
  $('editor-auto-site').textContent = url.hostname;
  const { peAutoApply = [] } = await chrome.storage.local.get('peAutoApply');
  $('editor-auto').checked = peAutoApply.includes(origin) && await chrome.permissions.contains({ origins: [`${origin}/*`] });
  $('editor-auto').addEventListener('change', async () => {
    const on = $('editor-auto').checked;
    if (on) {
      const granted = await chrome.permissions.request({ origins: [`${origin}/*`] }).catch(() => false);
      if (!granted) { $('editor-auto').checked = false; return; }
      await chrome.runtime.sendMessage({ type: 'PE_SITE_GRANTED', origin });
    } else {
      await chrome.runtime.sendMessage({ type: 'PE_AUTO_APPLY', origin, on: false });
    }
  });

  // What is saved for this page.
  const key = `pe:page:${url.origin}${url.pathname}${url.search}`;
  const saved = (await chrome.storage.local.get(key))[key];
  if (saved?.ops?.length) {
    const del = document.createElement('button');
    del.type = 'button'; del.className = 'link'; del.textContent = 'Delete';
    del.addEventListener('click', async () => { await chrome.storage.local.remove(key); $('editor-saved').textContent = 'Saved edits deleted.'; });
    $('editor-saved').replaceChildren(`${saved.ops.length} saved change${saved.ops.length > 1 ? 's' : ''} for this page · `, del);
    $('editor-saved').hidden = false;
  }
})();
