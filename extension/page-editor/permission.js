'use strict';
// Grants Meet Enhancer access to one site, at the person's click (Chrome asks for confirmation):
// - mode=site: saved page edits come back on every visit to that site;
// - mode=join: open a page shared live in the meeting and join the editing session.
const params = new URLSearchParams(location.search);
const mode = params.get('mode');
const $ = (id) => document.getElementById(id);
let origin = null;
try { origin = new URL(mode === 'join' ? params.get('url') : params.get('origin')).origin; } catch {}
if (!origin || !/^https?:/.test(origin)) { $('title').textContent = 'Nothing to do here'; $('allow').hidden = true; }
else if (mode === 'join') {
  $('title').textContent = 'Join the live edit';
  $('text').textContent = 'Someone in your meeting is editing this site live. To open it with their edits, allow Meet Enhancer on:';
  $('allow').textContent = 'Allow and open';
} else {
  $('title').textContent = 'Apply your edits on every visit';
  $('text').textContent = 'Your saved changes will be applied each time you open pages of this site, without opening the editor. Allow Meet Enhancer on:';
  $('allow').textContent = 'Allow';
}
$('site').textContent = origin ? origin.replace(/^https?:\/\//, '') : '';
$('cancel').addEventListener('click', () => window.close());
$('allow').addEventListener('click', async () => {
  $('error').textContent = '';
  const granted = await chrome.permissions.request({ origins: [`${origin}/*`] }).catch(() => false);
  if (!granted) { $('error').textContent = 'Not allowed. Nothing was changed.'; return; }
  if (mode === 'join') await chrome.runtime.sendMessage({ type: 'PE_OPEN_SHARED', url: params.get('url'), s: params.get('s') }).catch(() => {});
  else await chrome.runtime.sendMessage({ type: 'PE_SITE_GRANTED', origin }).catch(() => {});
  window.close();
});
