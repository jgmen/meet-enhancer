'use strict';
// "Continue with ChatGPT" for the assistant (sign-in, encrypted tokens, refresh).
importScripts('chatgpt-auth.js');

const PANEL = 'panel.html';
const isMeetSender = (sender) => {
  try { return Number.isInteger(sender.tab?.id) && new URL(sender.url).origin === 'https://meet.google.com'; }
  catch { return false; }
};

async function initialize({ reason } = {}) {
  if (reason === 'install') {
    // Seed the factory choice before injecting Meet support into any already-open tabs.
    const { meetMode } = await chrome.storage.local.get('meetMode');
    if (meetMode === undefined) {
      await chrome.storage.local.set({ meetMode: 'auto', meetE2eeAudio: false, meetE2eeVideo: false, meetE2eeChat: false });
    }
  }
  await chrome.sidePanel.setOptions({ path: PANEL, enabled: false });
  // The toolbar icon opens the settings popup (manifest default_popup) on every tab; the side
  // panel is opened from the Meet page instead.
  await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false });
  // Installing into an already open call must not force a meeting reload.
  const tabs = await chrome.tabs.query({ url:'https://meet.google.com/*' });
  await Promise.allSettled(tabs.map((tab) => chrome.scripting.executeScript({
    // The same files, in the same order, as the manifest's content script.
    target:{ tabId:tab.id }, files:chrome.runtime.getManifest().content_scripts[0].js, world:'ISOLATED',
  })));
  // Meet's screen-share and connection hooks (MAIN world) for calls already open.
  await Promise.allSettled(tabs.map((tab) => chrome.scripting.executeScript({
    target: { tabId: tab.id }, files: chrome.runtime.getManifest().content_scripts[1].js, world: 'MAIN',
  })));
}
chrome.runtime.onInstalled.addListener((details) => { void initialize(details).catch(() => {}); });
chrome.runtime.onStartup.addListener(() => { void initialize().catch(() => {}); });

// A navigation resets eligibility; the new Meet document opts its own tab in.
// No URL, meeting content, account data or tab history is read here.
// The Page Editor's panel (page-editor/panel.html) stays: following a link in a shared tab must
// not close it (reopening it would need another click); it reconnects to the new page by itself.
chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (change.status !== 'loading') return;
  void chrome.sidePanel.getOptions({ tabId }).then((options) => {
    if (String(options?.path || '').startsWith('page-editor/panel.html')) return;
    return chrome.sidePanel.setOptions({ tabId, enabled: false });
  }).catch(() => {});
});

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (!isMeetSender(sender)) return;
  const tabId = sender.tab.id;
  if (message?.type === 'MEET_SUPPORT_READY') {
    Promise.all([
      chrome.sidePanel.setOptions({ tabId, path: PANEL, enabled: true }),
    ]).then(() => respond({ ready: true }), () => respond({ ready: false }));
    return true;
  }
  if (message?.type === 'MEET_RECORDER_LOAD') {
    // The call recorder (meet-recorder.js, with Mediabunny to encode) runs in Meet's page, where
    // the call's media is. Loaded on the first recording.
    const target = { tabId, frameIds:[sender.frameId ?? 0] };
    // meet-recorder.js keeps a running version and replaces an older idle one by itself; Mediabunny
    // must not be loaded twice in a page.
    chrome.scripting.executeScript({ target, world:'MAIN', func:() => !!globalThis.Mediabunny })
      .then(async ([probe]) => {
        const files = ['meet-stream-recorder.js', 'meet-recorder.js'];
        if (!probe?.result) files.unshift('vendor/mediabunny.min.js');
        await chrome.scripting.executeScript({ target, world:'MAIN', files });
        respond({ ok:true });
      })
      .catch(() => respond({ ok:false }));
    return true;
  }
  if (message?.type === 'MEET_TRANSCRIBER_LOAD') {
    // The transcription's audio source (meet-transcriber.js, with the stream taps it shares with
    // the recorder) runs in Meet's page, where the call's audio is. Loaded on the first use; a
    // running version stays, an older idle one is replaced by the new file itself.
    chrome.scripting.executeScript({ target:{ tabId, frameIds:[sender.frameId ?? 0] }, world:'MAIN', files:['meet-stream-recorder.js', 'meet-transcriber.js'] })
      .then(() => respond({ ok:true }), () => respond({ ok:false }));
    return true;
  }
  if (message?.type === 'MEET_SUPPORT_OPEN') {
    // Call open directly in the gesture-originated message, without async work first.
    chrome.sidePanel.open({ tabId }).then(
      () => respond({ opened: true }),
      () => respond({ opened: false }),
    );
    return true;
  }
});

// ---------------------------------------------------------------------------------------------
// Visual Page Editor (page-editor/): edit and annotate any page. Loaded on demand in the tab the
// person chooses (toolbar popup, Alt+Shift+E, right-click menu), thanks to activeTab: no access
// to other sites. Sites where the person turns on "Apply on every visit" are granted one by one
// (optional host permission) and get page-editor/core.js, which restores the saved edits.
const EDITOR_FILES = ['page-editor/icons.js', 'page-editor/toolbar.js', 'page-editor/core.js', 'page-editor/collab.js', 'page-editor/ui.js',
  'page-editor/tools.js', 'page-editor/style-panel.js', 'page-editor/share-menus.js', 'page-editor/stream.js'];
const AUTO_APPLY_ID = 'pe-auto-apply';
const isWebUrl = (url) => /^https?:\/\//.test(url || '');
const originOf = (url) => { try { const u = new URL(url); return /^https?:$/.test(u.protocol) ? u.origin : null; } catch { return null; } };

/** Opens (or, without join, toggles) the editor in a tab; loads it the first time. */
async function openEditor(tabId, { join, toggle = true, auto = false } = {}) {
  const message = join || !toggle || auto ? { type: 'PE_OPEN', join, auto } : { type: 'PE_TOGGLE' };
  try {
    const reply = await chrome.tabs.sendMessage(tabId, message, { frameId: 0 });
    if (reply) return { ok: true, open: reply.open };
  } catch {}
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: EDITOR_FILES });
    await chrome.tabs.sendMessage(tabId, { type: 'PE_OPEN', join, auto }, { frameId: 0 });
    return { ok: true, open: true };
  } catch (error) {
    return { ok: false, error: String(error?.message || error) };
  }
}

function createMenus() {
  if (!chrome.contextMenus) return;
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'pe-edit', title: 'Edit this page', contexts: ['page', 'selection', 'image', 'link'], documentUrlPatterns: ['http://*/*', 'https://*/*'] }, () => void chrome.runtime.lastError);
  });
}
chrome.runtime.onInstalled.addListener(() => { createMenus(); void syncAutoApply(); });
chrome.runtime.onStartup.addListener(() => { void syncAutoApply(); });
chrome.contextMenus?.onClicked.addListener((info, tab) => { if (info.menuItemId === 'pe-edit' && tab?.id != null) void openEditor(tab.id, { toggle: false }).then(userOpened); });
chrome.commands?.onCommand.addListener((command, tab) => { if (command === 'toggle-page-editor' && tab?.id != null && isWebUrl(tab.url)) void openEditor(tab.id).then(userOpened); });

async function syncAutoApply() {
  const { peAutoApply = [] } = await chrome.storage.local.get('peAutoApply');
  const granted = [];
  for (const origin of peAutoApply) if (await chrome.permissions.contains({ origins: [`${origin}/*`] }).catch(() => false)) granted.push(origin);
  await chrome.scripting.unregisterContentScripts({ ids: [AUTO_APPLY_ID] }).catch(() => {});
  if (granted.length) {
    await chrome.scripting.registerContentScripts([{ id: AUTO_APPLY_ID, matches: granted.map((o) => `${o}/*`), js: ['page-editor/icons.js', 'page-editor/core.js'], runAt: 'document_idle', persistAcrossSessions: true }]).catch(() => {});
  }
}
async function setAutoApply(origin, on) {
  const { peAutoApply = [] } = await chrome.storage.local.get('peAutoApply');
  const next = on ? [...new Set([...peAutoApply, origin])] : peAutoApply.filter((o) => o !== origin);
  await chrome.storage.local.set({ peAutoApply: next });
  if (!on) await chrome.permissions.remove({ origins: [`${origin}/*`] }).catch(() => {});
  await syncAutoApply();
}
chrome.permissions.onRemoved.addListener(() => { void syncAutoApply(); });

/** A small window where the person grants one site (a permission request needs their click on an extension page). */
function askForSite(params) {
  const url = chrome.runtime.getURL(`page-editor/permission.html?${new URLSearchParams(params)}`);
  return chrome.windows.create({ url, type: 'popup', width: 460, height: 380, focused: true });
}

async function openShared(url, session) {
  const origin = originOf(url);
  if (!origin) return { ok: false };
  if (!(await chrome.permissions.contains({ origins: [`${origin}/*`] }).catch(() => false))) {
    await askForSite({ mode: 'join', url, s: session });
    return { ok: true, pending: true };
  }
  const tab = await chrome.tabs.create({ url, active: true });
  // Remembered so the tab can be closed when the session ends (PE_SESSION_ENDED).
  void sessionGet('peSessionTabs').then((map) => { map[tab.id] = session; return chrome.storage.session.set({ peSessionTabs: map }); });
  await new Promise((resolve) => {
    const done = (id, change) => { if (id === tab.id && change.status === 'complete') { chrome.tabs.onUpdated.removeListener(done); resolve(); } };
    chrome.tabs.onUpdated.addListener(done);
    setTimeout(() => { chrome.tabs.onUpdated.removeListener(done); resolve(); }, 30000);
  });
  return openEditor(tab.id, { join: session });
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || typeof message?.type !== 'string' || !message.type.startsWith('PE_')) return;
  const fromExtensionPage = !sender.tab || String(sender.url || '').startsWith(chrome.runtime.getURL(''));
  if (message.type === 'PE_TOGGLE_TAB' && fromExtensionPage) {
    openEditor(message.tabId, { toggle: message.toggle !== false }).then(userOpened).then(respond);
    return true;
  }
  if (message.type === 'PE_CAPTURE' && sender.tab) {
    chrome.tabs.captureVisibleTab(sender.tab.windowId, { format: 'png' }).then((dataUrl) => respond({ dataUrl }), () => respond({ dataUrl: null }));
    return true;
  }
  if (message.type === 'PE_AUTO_APPLY') {
    const origin = sender.tab ? originOf(sender.tab.url) : originOf(message.origin);
    if (!origin) { respond({ ok: false }); return; }
    (async () => {
      if (!message.on) { await setAutoApply(origin, false); return { ok: true }; }
      if (await chrome.permissions.contains({ origins: [`${origin}/*`] })) { await setAutoApply(origin, true); return { ok: true }; }
      if (!sender.tab) return { ok: false, needsPermission: true };
      await askForSite({ mode: 'site', origin });
      return { ok: false, pending: true };
    })().then(respond, () => respond({ ok: false }));
    return true;
  }
  if (message.type === 'PE_SITE_GRANTED' && fromExtensionPage) {
    setAutoApply(originOf(message.origin), true).then(() => respond({ ok: true }), () => respond({ ok: false }));
    return true;
  }
  if (message.type === 'PE_OPEN_SHARED') {
    // From the Meet tab (an invitation in the meeting) or the permission window.
    if (!fromExtensionPage && !isMeetSender(sender)) return;
    openShared(String(message.url || ''), String(message.s || '')).then(respond, () => respond({ ok: false }));
    return true;
  }
});

// Live editing: an editor tab talks to the meeting room through the Meet tab (room-bridge.js,
// channel "page-edit"). Only this relay sees both ends; the edited page never sees room traffic.
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'pe-collab' || port.sender?.id !== chrome.runtime.id || !port.sender.tab) return;
  let room = null, closed = false, told = false;
  const open = async () => {
    const tabs = await chrome.tabs.query({ url: 'https://meet.google.com/*' });
    const meet = tabs.filter((t) => /^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}/.test(t.url || '')).sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0];
    if (closed) return;
    // No call yet: look again a bit later while the tab stays connected.
    const retry = () => {
      if (!told) { told = true; try { port.postMessage({ type: 'state', connected: false, noMeet: true }); } catch {} }
      setTimeout(() => { if (!closed && !room) void open(); }, 5000);
    };
    if (!meet) { retry(); return; }
    try { room = chrome.tabs.connect(meet.id, { name: 'room:page-edit', frameId: 0 }); }
    catch { retry(); return; }
    room.onMessage.addListener((m) => { try { port.postMessage(m); } catch {} });
    // The Meet tab reloaded, closed or its content script restarted: hang up, so the editor tab
    // reconnects (collab.js) and this relay finds the Meet tab again.
    room.onDisconnect.addListener(() => { room = null; if (!closed) { closed = true; try { port.disconnect(); } catch {} } });
  };
  port.onMessage.addListener((m) => { if (m?.type === 'send') { try { room?.postMessage({ type: 'send', body: m.body, to: m.to }); } catch {} } });
  port.onDisconnect.addListener(() => { closed = true; try { room?.disconnect(); } catch {} });
  void open();
});

// During a Meet call, the editor toolbar opens by itself at the bottom of every other page (in
// Interact mode, so the page works as usual), and closes when the call ends. Needs the optional
// permission for all sites, granted once by the person (Meet notice, popup or permission window).
// A toolbar the person closes stays closed in that tab until it navigates. "peAutoMeeting" (popup)
// turns it off. State survives service-worker restarts in storage.session.
const ALL_SITES = ['https://*/*', 'http://*/*'];
// closed: the person closed the toolbar (✕) in some tab — global: it closes in the other tabs and
// no tab opens it again until they open it on purpose (icon, shortcut, right-click) or a new call.
const auto = { meetings: new Set(), opened: new Set(), closed: false, loaded: false };
async function loadAuto() {
  if (auto.loaded) return;
  auto.loaded = true;
  const { peAuto } = await chrome.storage.session.get('peAuto').catch(() => ({}));
  for (const k of ['meetings', 'opened']) for (const id of peAuto?.[k] || []) auto[k].add(id);
  auto.closed = !!peAuto?.closed;
}
const saveAuto = () => chrome.storage.session.set({ peAuto: { meetings: [...auto.meetings], opened: [...auto.opened], closed: auto.closed } }).catch(() => {});
/** The person opened the editor on purpose: the toolbar is wanted again on every page. */
async function userOpened(result) {
  if (!result?.ok || result.open === false) return result;
  await loadAuto();
  if (auto.closed) { auto.closed = false; void saveAuto(); }
  return result;
}
const hasAllSites = () => chrome.permissions.contains({ origins: ALL_SITES }).catch(() => false);
async function autoWanted() {
  await loadAuto();
  if (!auto.meetings.size || auto.closed) return false;
  const { peAutoMeeting = true } = await chrome.storage.local.get('peAutoMeeting');
  return peAutoMeeting && hasAllSites();
}
const autoEligible = (tab) => tab?.id != null && /^https?:\/\//.test(tab.url || '') && !/^https:\/\/(meet\.google\.com|chromewebstore\.google\.com)\//.test(tab.url) && tab.status === 'complete';
async function autoOpen(tab) {
  if (!autoEligible(tab) || auto.opened.has(tab.id) || !(await autoWanted())) return;
  const r = await openEditor(tab.id, { auto: true });
  if (r.ok) { auto.opened.add(tab.id); void saveAuto(); }
}
async function autoOpenVisible() {
  for (const tab of await chrome.tabs.query({ active: true })) await autoOpen(tab);
}
async function autoCloseAll() {
  await loadAuto();
  for (const id of auto.opened) chrome.tabs.sendMessage(id, { type: 'PE_CLOSE', reason: 'meeting' }, { frameId: 0 }).catch(() => {});
  auto.opened.clear();
  void saveAuto();
}
async function setMeeting(tabId, inCall) {
  await loadAuto();
  const had = auto.meetings.size > 0;
  if (inCall) auto.meetings.add(tabId); else auto.meetings.delete(tabId);
  if (!had && auto.meetings.size) auto.closed = false; // a new call: the toolbar is back
  void saveAuto();
  if (!had && auto.meetings.size) await autoOpenVisible();
  if (had && !auto.meetings.size) await autoCloseAll();
}
chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (change.status === 'loading') {
    void loadAuto().then(() => { if (auto.opened.delete(tabId)) void saveAuto(); });
    if (auto.meetings.has(tabId) && !/^https:\/\/meet\.google\.com\//.test(tab.url || '')) void setMeeting(tabId, false);
  }
  if (change.status === 'complete' && tab.active) void autoOpen(tab);
});
chrome.tabs.onActivated.addListener(({ tabId }) => { chrome.tabs.get(tabId).then(autoOpen, () => {}); });
chrome.tabs.onRemoved.addListener((tabId) => {
  void loadAuto().then(() => {
    auto.opened.delete(tabId);
    if (auto.meetings.has(tabId)) void setMeeting(tabId, false); else void saveAuto();
  });
});
chrome.permissions.onAdded.addListener(() => { void autoOpenVisible(); });
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !('peAutoMeeting' in changes)) return;
  if (changes.peAutoMeeting.newValue === false) void autoCloseAll(); else void autoOpenVisible();
});

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id) return;
  if (message?.type === 'PE_MEETING' && isMeetSender(sender)) {
    (async () => {
      await setMeeting(sender.tab.id, !!message.inCall);
      const { peAutoMeeting = true } = await chrome.storage.local.get('peAutoMeeting');
      return { needsPermission: !!message.inCall && peAutoMeeting && !(await hasAllSites()) };
    })().then(respond, () => respond({}));
    return true;
  }
  // Presented tabs are recognised only with the permission for all sites (their Capture Handle):
  // without it, the Meet tab does not ask about guest editing before the share picker.
  if (message?.type === 'PE_CAN_ANNOTATE' && isMeetSender(sender)) {
    hasAllSites().then((ok) => respond({ ok }), () => respond({ ok: false }));
    return true;
  }
  if (message?.type === 'PE_ASK_ALL_SITES' && (isMeetSender(sender) || !sender.tab)) {
    void askForSite({ mode: 'all' });
    respond({ ok: true });
    return;
  }
  if (message?.type === 'PE_PANEL_OPEN' && sender.tab && !isMeetSender(sender)) {
    // The editor's controls in Chrome's side panel (not part of a tab share). open() is called
    // right away, still inside the click that sent this message, as Chrome requires.
    const tabId = sender.tab.id;
    chrome.sidePanel.setOptions({ tabId, path: `page-editor/panel.html?tab=${tabId}`, enabled: true }).catch(() => {});
    chrome.sidePanel.open({ tabId }).then(() => respond({ opened: true }), (error) => respond({ opened: false, error: String(error?.message || error) }));
    return true;
  }
  if (message?.type === 'PE_DISMISSED' && sender.tab) {
    // Closed by the person in one tab: closed in every tab, and not opened again by itself.
    void (async () => {
      await loadAuto();
      auto.closed = true;
      const others = (await chrome.tabs.query({ url: ALL_SITES }).catch(() => [])).filter((t) => t.id !== sender.tab.id);
      for (const t of others) chrome.tabs.sendMessage(t.id, { type: 'PE_CLOSE', reason: 'sync' }, { frameId: 0 }).catch(() => {});
      auto.opened.clear();
      void saveAuto();
    })();
    respond({ ok: true });
  }
});

// Presenting a tab in Meet turns on annotations for it, with nothing else to click: every page
// gets a Capture Handle with a random code (page-editor/capture-handle.js, on all sites once the
// person allowed them); Meet's share hook (meet-capture-hook.js) reads the code from the shared
// video and the Meet tab passes it here. The tab with that code gets the editor, its toolbar
// leaves the page (it would be in the video) and the people watching can annotate. The Meet tab
// opens nothing more: the side panel was already opened on the shared tab (PE_PICKING below).
const HANDLE_PREFIX = 'meet-enhancer-pe:';
const HANDLE_SCRIPT = 'pe-capture-handle';
const sessionGet = async (key) => (await chrome.storage.session.get(key).catch(() => ({})))[key] || {};
async function syncCaptureHandles({ injectOpen = false } = {}) {
  const granted = await hasAllSites();
  await chrome.scripting.unregisterContentScripts({ ids: [HANDLE_SCRIPT] }).catch(() => {});
  if (!granted) return;
  await chrome.scripting.registerContentScripts([{ id: HANDLE_SCRIPT, matches: ALL_SITES, excludeMatches: ['https://meet.google.com/*'], js: ['page-editor/capture-handle.js'], runAt: 'document_start', allFrames: false, persistAcrossSessions: true }]).catch(() => {});
  if (!injectOpen) return;
  for (const tab of await chrome.tabs.query({ url: ALL_SITES })) {
    if (/^https:\/\/meet\.google\.com\//.test(tab.url || '') || tab.discarded) continue;
    chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['page-editor/capture-handle.js'] }).catch(() => {});
  }
}
chrome.runtime.onInstalled.addListener(() => { void syncCaptureHandles({ injectOpen: true }); });
chrome.runtime.onStartup.addListener(() => { void syncCaptureHandles(); });
chrome.permissions.onAdded.addListener(() => { void syncCaptureHandles({ injectOpen: true }); });
chrome.permissions.onRemoved.addListener(() => { void syncCaptureHandles(); });

async function setShared(tabId, on, edits) {
  const message = { type: 'PE_SHARED', on };
  if (typeof edits === 'boolean') message.edits = edits;
  try { await chrome.tabs.sendMessage(tabId, message, { frameId: 0 }); } catch {}
}
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id) return;
  if (message?.type === 'PE_HANDLE' && sender.tab && typeof message.token === 'string') {
    // One at a time: many tabs report together (extension reload, browser start), and parallel
    // read-modify-write of the map would lose some of them (those tabs would not be recognised).
    const tabId = sender.tab.id;
    handleTabs.add(tabId);
    handleWrites = handleWrites.then(async () => {
      const map = await sessionGet('peHandles');
      for (const [k, v] of Object.entries(map)) if (v === tabId) delete map[k];
      map[message.token] = tabId;
      await chrome.storage.session.set({ peHandles: map });
    }).catch(() => {});
    return;
  }
  if (message?.type === 'PE_CAPTURED_TAB' && isMeetSender(sender)) {
    (async () => {
      const meetTab = String(sender.tab.id);
      const shared = await sessionGet('peShared');
      const previous = shared[meetTab];
      let tabId = null;
      if (message.live && typeof message.handle === 'string' && message.handle.startsWith(HANDLE_PREFIX)) {
        await handleWrites;
        tabId = (await sessionGet('peHandles'))[message.handle.slice(HANDLE_PREFIX.length)] ?? null;
      }
      if (previous != null && previous !== tabId) await setShared(previous, false);
      // The side panel was opened on every candidate tab when the picker opened: keep it only on
      // the shared one.
      await closePicked(meetTab, tabId);
      // Whether the people watching may edit, as answered in Meet before the picker (PE_PICKING).
      const edits = (await sessionGet('peShareEdits'))[meetTab];
      if (tabId == null) { delete shared[meetTab]; await chrome.storage.session.set({ peShared: shared }); return { tabId: null }; }
      const tab = await chrome.tabs.get(tabId).catch(() => null);
      if (!tab) return { tabId: null };
      shared[meetTab] = tabId;
      await chrome.storage.session.set({ peShared: shared });
      const opened = await openEditor(tabId, { auto: true });
      if (!opened.ok) return { tabId: null };
      chrome.sidePanel.setOptions({ tabId, path: `page-editor/panel.html?tab=${tabId}`, enabled: true }).catch(() => {});
      await setShared(tabId, true, edits);
      return { tabId, title: (tab.title || '').slice(0, 120), host: originOf(tab.url)?.replace(/^https?:\/\//, '') || '' };
    })().then(respond, () => respond({ tabId: null }));
    return true;
  }
});

// Side panel on the shared tab without another click. Chrome opens a side panel only during a
// click, and when the share starts the click on Meet's Present button is over. So when the share
// picker opens (inside that click, reported by meet-capture-hook.js) the panel is opened on every
// tab that could be chosen; Chrome loads it only when the tab is shown. When the shared tab is
// known, the panel is closed on the others; a cancelled picker closes it everywhere.
// "peShareControls": where the editor's controls go while a tab is presented. 'page' (default):
// the toolbar stays on the page, as placed; 'panel': Chrome's side panel, out of the video. Kept in
// memory because PE_PICKING must open the panel without waiting (Chrome needs the click).
let shareControls = 'page';
void chrome.storage.local.get('peShareControls').then((v) => { shareControls = v.peShareControls === 'panel' ? 'panel' : 'page'; }).catch(() => {});
chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && 'peShareControls' in changes) shareControls = changes.peShareControls.newValue === 'panel' ? 'panel' : 'page'; });

// Tabs with a Capture Handle (any of them can be presented), kept in memory for PE_PICKING.
const handleTabs = new Set();
let handleWrites = Promise.resolve(); // PE_HANDLE updates of peHandles, in order
void sessionGet('peHandles').then((map) => { for (const id of Object.values(map)) handleTabs.add(id); });
chrome.tabs.onRemoved.addListener((tabId) => handleTabs.delete(tabId));
async function closePicked(meetTab, keep) {
  const picking = await sessionGet('pePicking');
  for (const id of picking[meetTab] || []) {
    if (id === keep) continue;
    chrome.sidePanel.setOptions({ tabId: id, enabled: false }).catch(() => {});
  }
  delete picking[meetTab];
  await chrome.storage.session.set({ pePicking: picking });
}
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || !isMeetSender(sender)) return;
  if (message?.type === 'PE_PICKING') {
    const meetTab = String(sender.tab.id);
    if (typeof message.edits === 'boolean') {
      void sessionGet('peShareEdits').then((map) => { map[meetTab] = message.edits; return chrome.storage.session.set({ peShareEdits: map }); });
    }
    if (shareControls !== 'panel') { respond({ ok: true }); return; }
    // Synchronously, inside the click: no await before open() (Chrome would no longer see the
    // click). The candidate tabs come from memory: the tabs that announced a Capture Handle.
    const ids = [...handleTabs];
    for (const tabId of ids) {
      chrome.sidePanel.setOptions({ tabId, path: `page-editor/panel.html?tab=${tabId}`, enabled: true }).catch(() => {});
      chrome.sidePanel.open({ tabId }).catch(() => {});
    }
    void sessionGet('pePicking').then((picking) => { picking[meetTab] = ids; return chrome.storage.session.set({ pePicking: picking }); });
    respond({ ok: true });
    return;
  }
  if (message?.type === 'PE_PICK_CANCEL') {
    void closePicked(String(sender.tab.id), null);
    respond({ ok: true });
  }
});

// A live page session ended (the host stopped, closed or left the page, or left the meeting):
// the tab the invitation opened is closed and the person is taken back to the call, with a notice
// there. A tab they opened themselves only leaves the session (collab.js), it stays open.
async function meetTabInCall() {
  await loadAuto();
  const id = [...auto.meetings][0];
  if (id != null) return chrome.tabs.get(id).catch(() => null);
  return (await chrome.tabs.query({ url: 'https://meet.google.com/*-*-*' }))[0] || null;
}
async function noticeInMeet(text) {
  const meet = await meetTabInCall();
  if (meet) chrome.tabs.sendMessage(meet.id, { type: 'PE_NOTICE', text }, { frameId: 0 }).catch(() => {});
  return meet;
}
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || message?.type !== 'PE_SESSION_ENDED' || !sender.tab) return;
  (async () => {
    const map = await sessionGet('peSessionTabs');
    const name = typeof message.name === 'string' && message.name ? message.name.slice(0, 40) : 'The host';
    const opened = map[sender.tab.id] === message.s;
    if (opened) { delete map[sender.tab.id]; await chrome.storage.session.set({ peSessionTabs: map }); }
    const meet = await noticeInMeet(opened ? `${name} stopped sharing the page. It was closed.` : `${name} stopped sharing the page.`);
    if (!opened) return;
    if (meet) await chrome.tabs.update(meet.id, { active: true }).then(() => chrome.windows.update(meet.windowId, { focused: true })).catch(() => {});
    await chrome.tabs.remove(sender.tab.id).catch(() => {});
  })().then(() => respond({ ok: true }), () => respond({ ok: false }));
  return true;
});
chrome.tabs.onRemoved.addListener((tabId) => {
  void sessionGet('peSessionTabs').then((map) => { if (tabId in map) { delete map[tabId]; return chrome.storage.session.set({ peSessionTabs: map }); } });
});
