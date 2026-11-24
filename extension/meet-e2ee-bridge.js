/* Connects the current meeting mode (meet-mode.js) to meet-e2ee.js in Meet's page.

   meet-e2ee.js decides at the moment Meet creates the call's connections, before this content
   script can answer, so meet-mode.js also stores the initial flags on the page for a reload.
   During the call the effective mode sets the audio and video transforms through postMessage.

   It also runs the key exchange (meet-e2ee-keys.js) over the meeting's room (room.js), always, not
   only with encrypted audio: every message in the room (Canvas, whiteboard, PDFs, polls, Q&A, page
   editing, names...) is sealed with it, and room connections send nothing until it is in place.
   The audio keys go to meet-e2ee.js. Meet's page sees them pass (postMessage): Meet's code can
   hear the microphone anyway; the point is that Google's servers and our room server cannot.

     await MeetE2ee.status();     // meet-e2ee.js status() in this page, or null
     MeetE2ee.keys();             // the key exchange: { connected, peers, known, code }
     MeetE2ee.onKeys((keys) => …) // the key exchange */
(() => {
  'use strict';
  const keyListeners = new Set();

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

  MeetMode.follow((mode) => {
    const full = mode === 'full';
    window.postMessage({ __meetEnhancerE2ee: 'media', active: full, video: full }, location.origin);
  });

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

  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id || sender.tab) return; // extension pages only
    if (message?.type !== 'MEET_E2EE_STATUS') return;
    Promise.all([status(), MeetMode.get()]).then(([s, mode]) => respond(s && { ...s, mode, exchange: exchange.state() }));
    return true;
  });
  globalThis.MeetE2ee = {
    status,
    keys: () => exchange.state(),
    sealText: (text) => exchange.sealText(text),
    openText: (token) => exchange.openText(token),
    onKeys(fn) { keyListeners.add(fn); return () => keyListeners.delete(fn); },
  };
})();
