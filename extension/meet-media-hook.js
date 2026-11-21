/* Runs in Meet's own page (MAIN world) from document_start: notes which WebRTC receivers and senders
   Meet is using, so the recorder (meet-recorder.js) can find the call's audio when the person starts
   a recording. It does not read, change or send any media, and Meet's calls return exactly what
   they returned before.

   Meet freezes RTCPeerConnection and its prototype, so its connections cannot be listed. It reads
   receiver.track and sender.track all the time instead (about 120 and 3 times a second in a call,
   measured 2026-11-20), and those prototypes are not frozen: the two getters are wrapped to note
   the object they are read on. This also finds a call that was already running when the extension
   was installed or updated. Objects Meet stops reading for 10 s, or whose track ended, are dropped. */
(() => {
  'use strict';
  const KEY = '__meetEnhancerMedia';
  const VERSION = 2;
  const STALE_MS = 10000;
  const prior = window[KEY];
  if (prior?.version >= VERSION) return;
  const seen = { receiver: new Map(), sender: new Map() };
  const originals = prior?.originals || {};
  function watch(name, Class) {
    const proto = Class?.prototype;
    const descriptor = proto && Object.getOwnPropertyDescriptor(proto, 'track');
    const get = originals[name] || descriptor?.get;
    if (!get || !descriptor.configurable) return;
    originals[name] = get;
    const map = seen[name];
    Object.defineProperty(proto, 'track', {
      ...descriptor,
      // Same name as the browser's own getter.
      get: Object.getOwnPropertyDescriptor({ get track() { const track = get.call(this); map.set(this, performance.now()); return track; } }, 'track').get,
    });
  }
  watch('receiver', globalThis.RTCRtpReceiver);
  watch('sender', globalThis.RTCRtpSender);
  // Objects still in use, oldest first (the call's own connection before a presentation's).
  function current(name) {
    const map = seen[name], now = performance.now(), get = originals[name], out = [];
    for (const [object, at] of map) {
      let track = null;
      try { track = get.call(object); } catch { map.delete(object); continue; }
      if (now - at > STALE_MS || track?.readyState === 'ended') { map.delete(object); continue; }
      out.push({ object, track });
    }
    return out;
  }
  Object.defineProperty(window, KEY, {
    value: {
      version: VERSION, originals,
      /** [{ object: RTCRtpReceiver, track }] Meet is receiving on. */
      receivers: () => current('receiver'),
      /** [{ object: RTCRtpSender, track }] Meet is sending on (track null while nothing is sent). */
      senders: () => current('sender'),
    },
    configurable: true, writable: true,
  });
})();
