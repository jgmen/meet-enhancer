/* Lets the Meet tab recognise this page when it is presented ("Present now → A tab"): the page
   sets a Capture Handle (a Chrome web platform feature) with a random code that only
   meet.google.com can read from the shared video, and tells background.js which tab has the code.
   Nothing else is exposed: no URL, no title, no content. Runs on every page while the person
   allowed the page editor on all sites. */
(() => {
  'use strict';
  if (globalThis.__meetEnhancerCaptureHandle || window.top !== window) return;
  const token = crypto.randomUUID();
  globalThis.__meetEnhancerCaptureHandle = token;
  try { navigator.mediaDevices?.setCaptureHandleConfig?.({ handle: `meet-enhancer-pe:${token}`, permittedOrigins: ['https://meet.google.com'] }); } catch {}
  try { void chrome.runtime.sendMessage({ type: 'PE_HANDLE', token }).catch(() => {}); } catch {}
})();
