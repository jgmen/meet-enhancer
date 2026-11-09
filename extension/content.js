(() => {
  'use strict';
  const KEY = '__meetEnhancerSupportController';
  const VERSION = '0.29.0';
  if (globalThis[KEY]?.version === VERSION) { globalThis[KEY].schedule(); return; }
  globalThis[KEY]?.destroy();

  let ready = false;
  let room = null, bridge = null, roomUI = null, follow = null;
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
    // Opens over the stage (Meeting full screen); the window menu still offers side/floating.
    mode:'stage',
    // Single entry: the button in Meet's toolbar, next to chat. No floating launcher.
    launcher:false,
    toolbar:true,
    // Material Symbols "stylus_note": notes and drawing.
    iconPath:'m499-259 364-363-81-80-363 363 80 80Zm-399-90q0 31 23 50t71 26q12 2 19.5 11t6.5 21q-1 13-10 21t-21 6q-73-11-111-44.5T40-349q0-60 51-98t142-46q44-4 65.5-16t21.5-33q0-26-22.5-41T224-606q-13-2-20.5-11t-6.5-22q1-13 11-20.5t22-5.5q74 12 112 42.5t38 80.5q0 46-37.5 75T238-433q-69 5-103.5 26T100-349Zm418 156L353-358l398-397q14-14 31.5-13.5T814-755l102 101q14 14 14 32t-14 32L518-193Zm-159 33q-17 4-30-9t-9-30l33-159 165 165-159 33Z',
    onOpenNative:openNative,
    // Chrome can leave an old content-script observer alive after an unpacked reload.
    isValid() { try { return !!chrome.runtime?.id && !!chrome.runtime.getManifest(); } catch { return false; } },
    onDestroy() { clearInterval(accountTimer); window.removeEventListener('pageshow', onPageShow); chrome.runtime.onMessage.removeListener(onSettingsMessage); follow?.stop(); roomUI?.stop(); bridge?.stop(); room?.stop(); delete globalThis[KEY]; MeetUI.destroyAll(); },
  });
  mainWindow.body.style.padding = '0';
  // Realtime room for this meeting (room.js); inactive until a rooms server is configured.
  room = MeetRoom.start();
  // Hands the room to the Canvas iframe (room-bridge.js), which syncs pages with other participants.
  bridge = MeetRoomBridge.start();
  // Join requests and approvals for the shared Canvas (room-ui.js).
  roomUI = MeetRoomUI.start();
  // Opening/closing the Canvas is mirrored for the others in the room (canvas-follow.js).
  follow = MeetCanvasFollow.start({ window:mainWindow, bridge, notify:(text) => roomUI.notify(text) });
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
  globalThis[KEY] = { version:VERSION, schedule:mainWindow.schedule, destroy() { clearInterval(accountTimer); chrome.runtime.onMessage.removeListener(onSettingsMessage); follow?.stop(); roomUI?.stop(); bridge?.stop(); room?.stop(); destroyAll(); }, ui:MeetUI, window:mainWindow, rooms:room };
  void connect();
})();
