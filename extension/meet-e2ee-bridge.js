/* Proof of concept (branch e2ee-audio-poc): connects the "Encrypted audio" switch (chrome.storage.local
   meetE2eeAudio, set from Meeting tools in Meet, meet-e2ee-ui.js, or the settings popup) to
   meet-e2ee.js in Meet's page.

   meet-e2ee.js decides at the moment Meet creates the call's connections, before this content
   script can answer, so the switch is also mirrored into the page's localStorage, which it reads
   synchronously. During the call the switch turns encryption on and off at once (postMessage).

   It also runs the key exchange (meet-e2ee-keys.js) over the meeting's room (room.js), always, not
   only with encrypted audio: every message in the room (Canvas, whiteboard, PDFs, polls, Q&A, page
   editing, names...) is sealed with it, and room connections send nothing until it is in place.
   The audio keys go to meet-e2ee.js. Meet's page sees them pass (postMessage): Meet's code can
   hear the microphone anyway; the point is that Google's servers and our room server cannot.

     await MeetE2ee.get();        // the switch
     await MeetE2ee.set(true);    // saves it; every Meet tab and the popup follow
     await MeetE2ee.status();     // meet-e2ee.js status() in this page, or null
     MeetE2ee.keys();             // the key exchange: { connected, peers, known, code }
     MeetE2ee.onChange((on) => …) // the audio switch; getVideo / setVideo / onVideoChange the video's
     MeetE2ee.onKeys((keys) => …) // the key exchange */
(() => {
  'use strict';
  const STORE = 'meetE2eeAudio', VIDEO_STORE = 'meetE2eeVideo';
  const FLAG = 'meetEnhancerE2eeAudio', VIDEO_FLAG = 'meetEnhancerE2eeVideo'; // same names in meet-e2ee.js
  const listeners = new Set(), keyListeners = new Set(), videoListeners = new Set();

  // Key exchange over the meeting's room; the keys go to meet-e2ee.js.
  const exchange = MeetE2eeKeys.start({
    post: (key) => window.postMessage({ __meetEnhancerE2ee: 'key', key }, location.origin),
    meeting: () => MeetRoom.meetingFromUrl() || '',
    onChange: (state) => { for (const fn of [...keyListeners]) { try { fn(state); } catch (error) { console.error(error); } } },
  });
  // Every room connection is encrypted: set before it can send anything (room.js announces a
  // connection as it is made, before it opens), and the transport refuses to send without it.
  MeetRoomTransport.requireEncryption();
  const use = (connection) => { connection?.setCrypto(exchange.crypto); exchange.attach(connection); };
  MeetRoom.onConnection(use);
  use(MeetRoom.current()?.connection ?? null);

  async function get() {
    try { return (await chrome.storage.local.get(STORE))[STORE] === true; } catch { return false; }
  }
  async function set(on) { await chrome.storage.local.set({ [STORE]: !!on }); }
  async function getVideo() {
    try { return (await chrome.storage.local.get(VIDEO_STORE))[VIDEO_STORE] === true; } catch { return false; }
  }
  async function setVideo(on) { await chrome.storage.local.set({ [VIDEO_STORE]: !!on }); }

  function apply(values) {
    const settings = {};
    for (const [store, flag, target, follow] of [[STORE, FLAG, 'active', listeners], [VIDEO_STORE, VIDEO_FLAG, 'video', videoListeners]]) {
      if (!(store in values)) continue;
      const on = values[store] === true;
      settings[target] = on;
      try { if (on) localStorage.setItem(flag, 'on'); else localStorage.removeItem(flag); } catch {}
      for (const fn of [...follow]) { try { fn(on); } catch (error) { console.error(error); } }
    }
    window.postMessage({ __meetEnhancerE2ee: 'media', ...settings }, location.origin);
  }

  function status() {
    return new Promise((resolve) => {
      const id = `e2ee-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const done = (value) => { removeEventListener('message', onMessage); clearTimeout(timer); resolve(value); };
      const onMessage = (event) => {
        const d = event.data;
        if (event.source === window && d?.__meetEnhancerE2ee === 'status' && d.id === id) done(d.status);
      };
      const timer = setTimeout(() => done(null), 500);
      addEventListener('message', onMessage);
      window.postMessage({ __meetEnhancerE2ee: 'status?', id }, location.origin);
    });
  }

  const changed = new Set();
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    const values = {};
    for (const store of [STORE, VIDEO_STORE]) {
      if (!(store in changes)) continue;
      changed.add(store);
      values[store] = changes[store].newValue;
    }
    if (Object.keys(values).length) apply(values);
  });
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id || sender.tab) return; // extension pages only
    if (message?.type !== 'MEET_E2EE_STATUS') return;
    status().then((s) => respond(s && { ...s, exchange: exchange.state() }));
    return true;
  });
  void chrome.storage.local.get([STORE, VIDEO_STORE]).then((values) => {
    const initial = {};
    for (const store of [STORE, VIDEO_STORE]) if (!changed.has(store)) initial[store] = values[store];
    if (Object.keys(initial).length) apply(initial);
  }).catch(() => {});

  globalThis.MeetE2ee = {
    get, set, getVideo, setVideo, status,
    keys: () => exchange.state(),
    sealText: (text) => exchange.sealText(text),
    openText: (token) => exchange.openText(token),
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    onVideoChange(fn) { videoListeners.add(fn); return () => videoListeners.delete(fn); },
    onKeys(fn) { keyListeners.add(fn); return () => keyListeners.delete(fn); },
  };
})();
