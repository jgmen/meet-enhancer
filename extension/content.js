(() => {
  'use strict';
  const KEY = '__meetEnhancerSupportController';
  const VERSION = '0.20.0';
  if (globalThis[KEY]?.version === VERSION) { globalThis[KEY].schedule(); return; }
  globalThis[KEY]?.destroy();

  let ready = false;
  let room = null, bridge = null;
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
    onDestroy() { window.removeEventListener('pageshow', onPageShow); bridge?.stop(); room?.stop(); delete globalThis[KEY]; MeetUI.destroyAll(); },
  });
  mainWindow.body.style.padding = '0';
  // Realtime room for this meeting (room.js); inactive until a rooms server is configured.
  room = MeetRoom.start();
  // Hands the room to the Canvas iframe (room-bridge.js), which syncs pages with other participants.
  bridge = MeetRoomBridge.start();
  // Load the app on first open so joining a call stays light; notes are kept per meeting code.
  mainWindow.on('open', () => {
    if (canvas.src) return;
    const meeting = location.pathname.split('/').filter(Boolean).pop() || 'default';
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
      else mainWindow.notify('Open it from the extension icon in the Chrome toolbar.');
    }).catch(() => mainWindow.notify('Reload the tab to reconnect the extension.'));
  }
  // On BFCache restore, pageshow re-registers the tab without retaining call state.
  function onPageShow() { mainWindow.schedule(); void connect(); }
  window.addEventListener('pageshow', onPageShow);
  // Bound now: a later injection replaces the MeetUI global with a module that does not know these windows.
  const destroyAll = MeetUI.destroyAll;
  globalThis[KEY] = { version:VERSION, schedule:mainWindow.schedule, destroy() { bridge?.stop(); room?.stop(); destroyAll(); }, ui:MeetUI, window:mainWindow, rooms:room };
  void connect();
})();
