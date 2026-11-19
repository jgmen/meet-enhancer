'use strict';
// "Continue with ChatGPT" for the assistant (sign-in, encrypted tokens, refresh).
importScripts('chatgpt-auth.js');

const PANEL = 'panel.html';
const isMeetSender = (sender) => {
  try { return Number.isInteger(sender.tab?.id) && new URL(sender.url).origin === 'https://meet.google.com'; }
  catch { return false; }
};

async function initialize() {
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
}
chrome.runtime.onInstalled.addListener(() => { void initialize().catch(() => {}); });
chrome.runtime.onStartup.addListener(() => { void initialize().catch(() => {}); });

// A navigation resets eligibility; the new Meet document opts its own tab in.
// No URL, meeting content, account data or tab history is read here.
chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (change.status !== 'loading') return;
  void chrome.sidePanel.setOptions({ tabId, enabled: false }).catch(() => {});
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
const EDITOR_FILES = ['page-editor/icons.js', 'page-editor/core.js', 'page-editor/collab.js', 'page-editor/ui.js',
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
chrome.contextMenus?.onClicked.addListener((info, tab) => { if (info.menuItemId === 'pe-edit' && tab?.id != null) void openEditor(tab.id, { toggle: false }); });
chrome.commands?.onCommand.addListener((command, tab) => { if (command === 'toggle-page-editor' && tab?.id != null && isWebUrl(tab.url)) void openEditor(tab.id); });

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
    openEditor(message.tabId, { toggle: message.toggle !== false }).then(respond);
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
  let room = null, closed = false;
  const open = async () => {
    const tabs = await chrome.tabs.query({ url: 'https://meet.google.com/*' });
    const meet = tabs.filter((t) => /^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}/.test(t.url || '')).sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0];
    if (closed) return;
    if (!meet) { port.postMessage({ type: 'state', connected: false, noMeet: true }); return; }
    try { room = chrome.tabs.connect(meet.id, { name: 'room:page-edit', frameId: 0 }); }
    catch { port.postMessage({ type: 'state', connected: false, noMeet: true }); return; }
    room.onMessage.addListener((m) => { try { port.postMessage(m); } catch {} });
    room.onDisconnect.addListener(() => { room = null; if (!closed) try { port.postMessage({ type: 'state', connected: false, noMeet: false }); } catch {} });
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
const auto = { meetings: new Set(), opened: new Set(), dismissed: new Set(), loaded: false };
async function loadAuto() {
  if (auto.loaded) return;
  auto.loaded = true;
  const { peAuto } = await chrome.storage.session.get('peAuto').catch(() => ({}));
  for (const k of ['meetings', 'opened', 'dismissed']) for (const id of peAuto?.[k] || []) auto[k].add(id);
}
const saveAuto = () => chrome.storage.session.set({ peAuto: { meetings: [...auto.meetings], opened: [...auto.opened], dismissed: [...auto.dismissed] } }).catch(() => {});
const hasAllSites = () => chrome.permissions.contains({ origins: ALL_SITES }).catch(() => false);
async function autoWanted() {
  await loadAuto();
  if (!auto.meetings.size) return false;
  const { peAutoMeeting = true } = await chrome.storage.local.get('peAutoMeeting');
  return peAutoMeeting && hasAllSites();
}
const autoEligible = (tab) => tab?.id != null && /^https?:\/\//.test(tab.url || '') && !/^https:\/\/(meet\.google\.com|chromewebstore\.google\.com)\//.test(tab.url) && tab.status === 'complete';
async function autoOpen(tab) {
  if (!autoEligible(tab) || auto.dismissed.has(tab.id) || auto.opened.has(tab.id) || !(await autoWanted())) return;
  const r = await openEditor(tab.id, { auto: true });
  if (r.ok) { auto.opened.add(tab.id); void saveAuto(); }
}
async function autoOpenVisible() {
  for (const tab of await chrome.tabs.query({ active: true })) await autoOpen(tab);
}
async function autoCloseAll() {
  await loadAuto();
  for (const id of auto.opened) chrome.tabs.sendMessage(id, { type: 'PE_CLOSE', reason: 'meeting' }, { frameId: 0 }).catch(() => {});
  auto.opened.clear(); auto.dismissed.clear();
  void saveAuto();
}
async function setMeeting(tabId, inCall) {
  await loadAuto();
  const had = auto.meetings.size > 0;
  if (inCall) auto.meetings.add(tabId); else auto.meetings.delete(tabId);
  void saveAuto();
  if (!had && auto.meetings.size) await autoOpenVisible();
  if (had && !auto.meetings.size) await autoCloseAll();
}
chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (change.status === 'loading') {
    void loadAuto().then(() => { if (auto.opened.delete(tabId) | auto.dismissed.delete(tabId)) void saveAuto(); });
    if (auto.meetings.has(tabId) && !/^https:\/\/meet\.google\.com\//.test(tab.url || '')) void setMeeting(tabId, false);
  }
  if (change.status === 'complete' && tab.active) void autoOpen(tab);
});
chrome.tabs.onActivated.addListener(({ tabId }) => { chrome.tabs.get(tabId).then(autoOpen, () => {}); });
chrome.tabs.onRemoved.addListener((tabId) => {
  void loadAuto().then(() => {
    auto.opened.delete(tabId); auto.dismissed.delete(tabId);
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
  if (message?.type === 'PE_ASK_ALL_SITES' && (isMeetSender(sender) || !sender.tab)) {
    void askForSite({ mode: 'all' });
    respond({ ok: true });
    return;
  }
  if (message?.type === 'PE_DISMISSED' && sender.tab) {
    void loadAuto().then(() => { auto.dismissed.add(sender.tab.id); auto.opened.delete(sender.tab.id); void saveAuto(); });
    respond({ ok: true });
  }
});
