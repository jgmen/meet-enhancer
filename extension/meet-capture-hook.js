/* Runs in Meet's own page (MAIN world): when Meet starts a screen share, reads the Capture Handle
   of the shared video, if any (set by page-editor/capture-handle.js on pages with the editor), and
   tells the extension's content script (page-edit-share.js) through window.postMessage. Only the
   handle string goes out; the media itself is untouched. Reports again when the handle changes and
   when the share stops. */
(() => {
  'use strict';
  const md = navigator.mediaDevices;
  if (!md?.getDisplayMedia || md.__meetEnhancerHooked) return;
  Object.defineProperty(md, '__meetEnhancerHooked', { value: true });
  const original = md.getDisplayMedia;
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
  md.getDisplayMedia = async function () {
    // Said at once, still inside the person's click on Meet's Present button: the extension can
    // only open its side panel during a click (background.js opens it on the candidate tabs).
    window.postMessage({ __meetEnhancerCapture: true, phase: 'picking' }, location.origin);
    let stream;
    try { stream = await original.apply(this, arguments); }
    catch (error) { window.postMessage({ __meetEnhancerCapture: true, phase: 'cancel' }, location.origin); throw error; }
    try { for (const track of stream.getVideoTracks()) watch(track); } catch {}
    return stream;
  };
})();
