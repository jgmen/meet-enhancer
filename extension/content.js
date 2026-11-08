(() => {
  'use strict';
  const KEY = '__meetEnhancerSupportController';
  const VERSION = '0.16.0';
  if (globalThis[KEY]?.version === VERSION) { globalThis[KEY].schedule(); return; }
  globalThis[KEY]?.destroy();

  let ready = false;
  // The main window owns the floating launcher and Meet's toolbar entries.
  const mainWindow = MeetUI.create({
    label:'Window',
    launcher:true,
    toolbar:true,
    onOpenNative:openNative,
    // Chrome can leave an old content-script observer alive after an unpacked reload.
    isValid() { try { return !!chrome.runtime?.id && !!chrome.runtime.getManifest(); } catch { return false; } },
    onDestroy() { window.removeEventListener('pageshow', onPageShow); delete globalThis[KEY]; MeetUI.destroyAll(); },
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
  globalThis[KEY] = { version:VERSION, schedule:mainWindow.schedule, destroy:MeetUI.destroyAll, ui:MeetUI, window:mainWindow };
  void connect();
})();
