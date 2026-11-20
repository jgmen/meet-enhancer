/* Runs in Meet's own page (MAIN world): when Meet starts a screen share, reads the Capture Handle
   of the shared video, if any (set by page-editor/capture-handle.js on pages with the editor), and
   tells the extension's content script (page-edit-share.js) through window.postMessage. Only the
   handle string goes out; the media itself is untouched. Reports again when the handle changes and
   when the share stops. Can first wait for the extension's question about guest editing. */
(() => {
  'use strict';
  const md = navigator.mediaDevices;
  // A newer version (an extension update during a call) replaces an older one in place: it wraps
  // the browser's own function, kept by the older hook. The first version (0.37) only left the flag
  // __meetEnhancerHooked, so it is wrapped as it is.
  const VERSION = 2;
  const prior = md?.__meetEnhancerHook;
  if (!md?.getDisplayMedia || prior?.version >= VERSION) return;
  const original = prior?.original || md.getDisplayMedia;
  Object.defineProperty(md, '__meetEnhancerHook', { value: { version: VERSION, original }, configurable: true, writable: true });
  const post = (handle, live) => window.postMessage({ __meetEnhancerCapture: true, handle: typeof handle === 'string' ? handle : null, live }, location.origin);
  function watch(track) {
    let ended = false;
    const report = () => { if (!ended) post(track.getCaptureHandle?.()?.handle, true); };
    const end = () => { if (ended) return; ended = true; clearInterval(timer); post(null, false); };
    track.addEventListener('capturehandlechange', report);
    track.addEventListener('ended', end);
    // Meet stops its own share with track.stop(), which fires no event.
    const stop = track.stop;
    track.stop = function () { end(); return stop.apply(this, arguments); };
    const timer = setInterval(() => { if (track.readyState === 'ended') end(); }, 2000);
    report();
  }
  // Before Chrome's picker, the extension's content script (page-edit-share.js) asks whether the
  // people watching may also edit the presented page. It says it can ask with a config message;
  // without it (no permission for all sites, or the extension was reloaded) nothing is asked.
  let ask = false;
  let seq = 0;
  addEventListener('message', (event) => {
    if (event.source === window && event.data?.__meetEnhancerCaptureConfig) ask = !!event.data.ask;
  });
  // Resolves true to go on to the picker, false if the person cancelled. If the content script
  // does not show its question within a moment, the picker opens as if nothing was asked.
  function question() {
    const id = ++seq;
    return new Promise((resolve) => {
      let shown = false;
      const onMessage = (event) => {
        const d = event.data;
        if (event.source !== window || !d?.__meetEnhancerCaptureAnswer || d.id !== id) return;
        if (d.shown) { shown = true; return; }
        removeEventListener('message', onMessage);
        resolve(!!d.go);
      };
      addEventListener('message', onMessage);
      setTimeout(() => { if (!shown) { removeEventListener('message', onMessage); resolve(null); } }, 600);
      window.postMessage({ __meetEnhancerCapture: true, phase: 'ask', id }, location.origin);
    });
  }
  md.getDisplayMedia = async function () {
    const args = arguments;
    if (ask) {
      const go = await question();
      if (go === false) throw new DOMException('Permission denied', 'NotAllowedError');
      // go === true: the content script already said 'picking' in the click on its dialog.
      if (go === null) window.postMessage({ __meetEnhancerCapture: true, phase: 'picking' }, location.origin);
    } else {
      // Said at once, still inside the person's click on Meet's Present button: the extension can
      // only open its side panel during a click (background.js opens it on the candidate tabs).
      window.postMessage({ __meetEnhancerCapture: true, phase: 'picking' }, location.origin);
    }
    let stream;
    try { stream = await original.apply(this, args); }
    catch (error) { window.postMessage({ __meetEnhancerCapture: true, phase: 'cancel' }, location.origin); throw error; }
    try { for (const track of stream.getVideoTracks()) watch(track); } catch {}
    return stream;
  };
})();
