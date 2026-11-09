(() => {
  'use strict';
  const KEY = '__meetEnhancerSupportController';
  const VERSION = '0.27.0';
  if (globalThis[KEY]?.version === VERSION) { globalThis[KEY].schedule(); return; }
  globalThis[KEY]?.destroy();

  let ready = false;
  let room = null, bridge = null, roomUI = null;
  // The canvas app (built from canvas-clone) runs in an extension page; an iframe keeps it
  // isolated from Meet's Trusted Types policy and styles.
  const canvas = document.createElement('iframe');
  canvas.title = 'Canvas';
  canvas.allow = 'clipboard-read; clipboard-write';
  canvas.style.cssText = 'display:block;width:100%;height:100%;border:0;background:transparent;color-scheme:dark';
  // The main window owns the floating launcher and Meet's toolbar entries.
  const mainWindow = MeetUI.create({
    label:'Canvas',
    title:'Canvas',
    content:canvas,
    launcher:true,
    toolbar:true,
    onOpenNative:openNative,
    // Chrome can leave an old content-script observer alive after an unpacked reload.
    isValid() { try { return !!chrome.runtime?.id && !!chrome.runtime.getManifest(); } catch { return false; } },
    onDestroy() { clearInterval(accountTimer); window.removeEventListener('pageshow', onPageShow); chrome.runtime.onMessage.removeListener(onSettingsMessage); roomUI?.stop(); bridge?.stop(); room?.stop(); delete globalThis[KEY]; MeetUI.destroyAll(); },
  });
  mainWindow.body.style.padding = '0';
  // Realtime room for this meeting (room.js); inactive until a rooms server is configured.
  room = MeetRoom.start();
  // Hands the room to the Canvas iframe (room-bridge.js), which syncs pages with other participants.
  bridge = MeetRoomBridge.start();
  // Join requests and approvals for the shared Canvas (room-ui.js).
  roomUI = MeetRoomUI.start();
  // Load the app on first open so joining a call stays light; notes are kept per meeting code.
  mainWindow.on('open', () => {
    if (canvas.src) return;
    const meeting = MeetRoom.meetingFromUrl() || location.pathname.split('/').filter(Boolean).pop() || 'default';
    canvas.src = chrome.runtime.getURL(`canvas/meet.html?meeting=${encodeURIComponent(meeting)}`);
  });
  async function connect() {
    try {
      const reply = await chrome.runtime.sendMessage({ type:'MEET_SUPPORT_READY' });
      ready = reply?.ready === true;
      mainWindow.enable();
      if (!ready) mainWindow.notify('Reload the tab to open the window.');
    } catch {
      mainWindow.enable();
      ready = false;
    }
  }
  function openNative() {
    if (!ready) { mainWindow.notify('Reload the tab or use the extension icon.'); return; }
    chrome.runtime.sendMessage({ type:'MEET_SUPPORT_OPEN' }).then((reply) => {
      if (reply?.opened) mainWindow.close();
      else mainWindow.notify('Chrome did not open the side panel. Try again.');
    }).catch(() => mainWindow.notify('Reload the tab to reconnect the extension.'));
  }
  // The settings popup (settings.js) asks this tab for its room status, a server test made from
  // here (the real path: Meet's origin, Chrome's local network rules) and the invite link.
  const Rooms = MeetRoom;
  function onSettingsMessage(message, sender, respond) {
    if (sender.id !== chrome.runtime.id || sender.tab) return; // extension pages only
    const current = room?.room;
    if (message?.type === 'MEET_ROOM_STATUS') {
      Rooms.settings().then((config) => respond({
        meeting: Rooms.meetingFromUrl(), server: config.server,
        state: config.server ? current?.state ?? 'idle' : 'off', error: current?.lastError ?? null,
        role: current?.connection?.self?.role ?? null, peers: current?.connection?.peers.size ?? 0,
        code: current?.request?.verification ?? null,
      }), () => respond(null));
      return true;
    }
    if (message?.type === 'MEET_ROOM_TEST') {
      Rooms.settings().then(async ({ server }) => {
        if (!server) return respond({ ok: false, error: 'no_server' });
        const local = /^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(server + '/');
        try {
          const res = await fetch(`${server}/health`, { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(8000) });
          respond({ ok: res.ok, status: res.ok ? undefined : res.status });
        } catch (error) { respond({ ok: false, error: error.name === 'TimeoutError' ? 'timeout' : 'network', local }); }
      });
      return true;
    }
    if (message?.type === 'MEET_ROOM_INVITE') {
      if (!current) { respond({ error: 'no_room' }); return; }
      current.inviteLink().then((link) => respond({ link }), (error) => respond({ error: error.code || error.message }));
      return true;
    }
  }
  chrome.runtime.onMessage.addListener(onSettingsMessage);

  // The name on this participant's Canvas cursor: the Google account name, read from Meet's
  // account button ("Google Account: Name (email)"). Only the name is kept, never the email.
  const ACCOUNT_LABEL = /^\s*(?:Google Account|Conta do Google|Cuenta de Google)\s*:\s*([^(\n]+?)\s*(?:\(|\n|$)/i;
  let accountName = null;
  function readAccountName() {
    for (const el of document.querySelectorAll('[aria-label*="Google Account" i],[aria-label*="Conta do Google" i],[aria-label*="Cuenta de Google" i]')) {
      const name = el.getAttribute('aria-label').match(ACCOUNT_LABEL)?.[1]?.trim();
      if (!name || name.includes('@') || name.length > 60) continue;
      if (name !== accountName) { accountName = name; void chrome.storage.local.set({ meetAccountName: name }).catch(() => {}); }
      return;
    }
  }
  readAccountName();
  // The bar is shown before joining and may be gone in the call: look again for a while.
  const accountTimer = setInterval(readAccountName, 5000);
  // On BFCache restore, pageshow re-registers the tab without retaining call state.
  function onPageShow() { mainWindow.schedule(); void connect(); }
  window.addEventListener('pageshow', onPageShow);
  // Bound now: a later injection replaces the MeetUI global with a module that does not know these windows.
  const destroyAll = MeetUI.destroyAll;
  globalThis[KEY] = { version:VERSION, schedule:mainWindow.schedule, destroy() { clearInterval(accountTimer); chrome.runtime.onMessage.removeListener(onSettingsMessage); roomUI?.stop(); bridge?.stop(); room?.stop(); destroyAll(); }, ui:MeetUI, window:mainWindow, rooms:room };
  void connect();
})();
