'use strict';
// Settings popup (extension icon) and options page: rooms server address, automatic join
// requests, and the room status of the Meet tab, asked from its content script.
const $ = (id) => document.getElementById(id);
const defaults = globalThis.MEET_ROOM_CONFIG || {};
const LOCAL = 'http://127.0.0.1:8787';

// Same rule as room.js: https anywhere, plain http only for this machine.
function normalize(value) {
  const text = value.trim().replace(/\/+$/, '');
  if (!text) return { server: '' };
  try {
    const url = new URL(text);
    const local = ['localhost', '127.0.0.1'].includes(url.hostname);
    if (url.protocol === 'https:' || (url.protocol === 'http:' && local)) return { server: url.origin };
  } catch {}
  return { error: 'Use an https:// address, or http://127.0.0.1:8787 for local tests.' };
}

async function load() {
  const stored = await chrome.storage.local.get(['meetRoomServer', 'meetRoomAutoKnock', 'meetFollowCanvas']);
  $('server').value = stored.meetRoomServer ?? defaults.server ?? '';
  $('auto-knock').checked = stored.meetRoomAutoKnock ?? defaults.autoKnock ?? true;
  $('follow').checked = stored.meetFollowCanvas ?? true;
}

$('use-local').addEventListener('click', () => { $('server').value = LOCAL; $('server').focus(); });

$('settings').addEventListener('submit', async (event) => {
  event.preventDefault();
  const { server, error } = normalize($('server').value);
  $('server-error').hidden = !error;
  $('server-error').textContent = error || '';
  $('server').setAttribute('aria-invalid', String(!!error));
  if (error) { $('server').focus(); return; }
  $('server').value = server;
  // Open Meet tabs pick this up at once and reconnect (room.js watches these keys).
  await chrome.storage.local.set({ meetRoomServer: server, meetRoomAutoKnock: $('auto-knock').checked, meetFollowCanvas: $('follow').checked });
  $('saved').textContent = server ? 'Saved. Meet tabs reconnect now.' : 'Saved. Sharing is off.';
  setTimeout(() => { $('saved').textContent = ''; }, 4000);
  void refresh();
});

let meetTab = null;
async function ask(message) {
  if (!meetTab) return null;
  try { return await chrome.tabs.sendMessage(meetTab.id, message, { frameId: 0 }); } catch { return { unreachable: true }; }
}

const STATES = {
  off: ['', 'Sharing is off: set a server above.'],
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
  $('meeting-actions').hidden = !status || status.unreachable || !status.meeting;
  if (!meetTab) { $('meeting').textContent = 'Open a Google Meet meeting in this tab to see its status.'; showState(''); showHealth(null); return; }
  if (!status || status.unreachable) { $('meeting').textContent = 'The extension is not running in this tab yet.'; showState('warn', 'Reload the Meet tab (F5).'); showHealth(null); return; }
  showHealth(await ask({ type: 'MEET_HEALTH' }));
  if (!status.meeting) { $('meeting').textContent = 'This Meet page is not a meeting.'; showState(''); return; }

  const label = document.createElement('strong'); label.textContent = status.meeting;
  $('meeting').replaceChildren('Meeting ', label);
  const [tone, text] = STATES[status.state] || ['warn', status.state];
  if (status.state === 'connected') {
    const others = status.peers === 1 ? '1 other participant' : `${status.peers} other participants`;
    showState(tone, `Connected as ${status.role === 'owner' ? 'owner' : 'participant'} · ${others}.`);
  } else if (status.state === 'waiting-approval') {
    const code = document.createElement('span'); code.className = 'code'; code.textContent = status.code ?? '····';
    showState(tone, 'Waiting for approval · your code ', code);
  } else if (status.state === 'error') {
    showState(tone, `Can’t reach the server (${status.error || 'unknown error'}). Use Test connection.`);
  } else {
    showState(tone, text);
  }
  $('invite').hidden = status.role !== 'owner';
  $('test').disabled = !status.server;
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

$('test').addEventListener('click', async () => {
  $('result').textContent = 'Testing from the Meet tab…';
  const r = await ask({ type: 'MEET_ROOM_TEST' });
  if (r?.ok) $('result').textContent = 'The Meet tab reaches the server.';
  else if (r?.error === 'no_server') $('result').textContent = 'Set and save a server address first.';
  else if (r?.status) $('result').textContent = `The server answered with an error (HTTP ${r.status}). Check the address.`;
  else if (r?.local) $('result').textContent = 'Chrome blocked the Meet tab from reaching this computer. Click the icon at the left of the address bar on the Meet tab, allow “Local network access” (or answer Allow on its prompt), then reload the tab. Also check that “npm run dev” is running.';
  else $('result').textContent = 'The Meet tab can’t reach the server. Check the address and that the server is running.';
});

$('invite').addEventListener('click', async () => {
  const r = await ask({ type: 'MEET_ROOM_INVITE' });
  if (!r?.link) { $('result').textContent = 'Could not create an invite link.'; return; }
  await navigator.clipboard.writeText(r.link);
  $('result').textContent = 'Invite link copied. Whoever opens it joins without approval.';
});

void load().then(refresh);
setInterval(refresh, 1500);
