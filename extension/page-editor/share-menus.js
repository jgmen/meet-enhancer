/* Save, export and collaboration menus of the Page Editor toolbar. */
(() => {
  'use strict';
  const PE = globalThis.PageEditor;
  if (PE.shareReady) return;
  PE.shareReady = true;
  const U = PE.U, h = U.h, icon = U.icon;

  const fileBase = () => `${location.hostname.replace(/^www\./, '') || 'page'}-edited`;
  function download(name, blobOrUrl) {
    const url = typeof blobOrUrl === 'string' ? blobOrUrl : URL.createObjectURL(blobOrUrl);
    const a = h('a', { href: url, download: name, style: 'display:none' });
    U.root.append(a); a.click(); a.remove();
    if (typeof blobOrUrl !== 'string') setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  async function copy(text, done) {
    try { await navigator.clipboard.writeText(text); U.toast(done, { ms: 2500 }); }
    catch { U.toast('Could not copy. Click the page once and try again.'); }
  }

  let lastSaved = null;
  PE.on('saved', (s) => { lastSaved = s; if (s.error === 'quota') U.toast('Not saved: this browser’s storage for the extension is full. Remove large images or saved pages.'); });

  async function screenshot() {
    const host = U.root.getRootNode().host;
    host.style.visibility = 'hidden';
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    let reply = null;
    try { reply = await chrome.runtime.sendMessage({ type: 'PE_CAPTURE' }); } catch {}
    host.style.visibility = '';
    if (!reply?.dataUrl) { U.toast('Could not capture this tab. Open the editor again from the extension icon and retry.'); return; }
    download(`${fileBase()}.png`, reply.dataUrl);
  }

  async function siteStatus() {
    try { const { peAutoApply = [] } = await chrome.storage.local.get('peAutoApply'); return peAutoApply.includes(location.origin); } catch { return false; }
  }

  U.menus.save = () => {
    const menu = h('div', { role: 'menu', style: 'width:320px' });
    const status = h('p', { class: 'note' });
    const showStatus = () => {
      if (lastSaved?.error) status.textContent = 'Last save failed.';
      else if (!PE.history.index) status.textContent = 'No changes on this page yet.';
      else if (PE.autosave && lastSaved?.at) status.textContent = `Saved on this device at ${new Date(lastSaved.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}. Open the editor here again to get them back.`;
      else status.textContent = PE.autosave ? 'Changes are saved on this device as you edit.' : 'Automatic saving is off.';
    };
    showStatus();
    const auto = h('input', { type: 'checkbox', role: 'switch', checked: PE.autosave });
    auto.addEventListener('change', () => { PE.autosave = auto.checked; try { void chrome.storage.local.set({ peAutosave: auto.checked }); } catch {} if (auto.checked) void PE.save(); showStatus(); });
    const site = h('input', { type: 'checkbox', role: 'switch' });
    void siteStatus().then((on) => { site.checked = on; });
    site.addEventListener('change', async () => {
      const on = site.checked;
      site.checked = !on;
      const reply = await chrome.runtime.sendMessage({ type: 'PE_AUTO_APPLY', origin: location.origin, on }).catch(() => null);
      if (reply?.pending) U.toast('Confirm in the window that opened to apply your edits on every visit.');
      else if (reply?.ok) { site.checked = on; U.toast(on ? 'Your saved edits now come back on every visit to this site.' : 'Saved edits are no longer applied automatically on this site.'); }
    });
    menu.append(
      h('label', { class: 'switch' }, h('span', {}, 'Save automatically', h('small', {}, 'On this device only')), auto),
      h('label', { class: 'switch' }, h('span', {}, 'Apply on every visit', h('small', {}, location.hostname)), site),
      status,
      U.mi('save', 'Save now', async () => { if (await PE.save()) U.toast('Saved on this device.', { ms: 2500 }); }),
      h('div', { class: 'msep' }),
      U.mi('photo_camera', 'Screenshot (PNG)', () => void screenshot()),
      U.mi('html', 'Download page (HTML)', () => download(`${fileBase()}.html`, new Blob([PE.snapshotHTML()], { type: 'text/html' }))),
      U.mi('data_object', 'Copy CSS of the changes', () => { const css = PE.cssOfChanges(); if (!css) U.toast('There are no style changes yet.'); else void copy(css, 'CSS copied. Paste it in your stylesheet.'); }),
      U.mi('file_export' in (globalThis.PageEditorIcons || {}) ? 'file_export' : 'download', 'Export changes (.json)', () => download(`${fileBase()}.json`, new Blob([JSON.stringify({ v: 1, url: location.href, title: document.title, at: new Date().toISOString(), ops: PE.appliedOps() })], { type: 'application/json' }))),
      U.mi('upload', 'Import changes…', () => importChanges()),
      h('div', { class: 'msep' }),
      U.mi(PE.layerHidden ? 'visibility' : 'visibility_off', PE.layerHidden ? 'Show annotations' : 'Hide annotations', () => { PE.layerHidden = !PE.layerHidden; PE.setLayerVisible(!PE.layerHidden); }),
      U.mi('delete', 'Delete what is saved for this page', async () => {
        try { await chrome.storage.local.remove(`pe:page:${PE.pageKey()}`); } catch {}
        U.toast('Saved edits deleted. This page keeps them until you reload it.', { ms: 4000 });
      }, { danger: true }),
    );
    return menu;
  };

  function importChanges() {
    const input = h('input', { type: 'file', accept: 'application/json,.json', style: 'display:none' });
    U.root.append(input);
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      input.remove();
      if (!file) return;
      try {
        const data = JSON.parse(await file.text());
        if (!Array.isArray(data?.ops)) throw new Error('format');
        const r = await PE.replay(data.ops, { reason: 'import' });
        U.toast(r.missing ? `${r.applied} changes imported, ${r.missing} did not fit this page.` : `${r.applied} changes imported.`, { action: 'Undo', onAction: () => { for (let i = 0; i < r.applied; i++) PE.undo(); } });
      } catch { U.toast('This file is not a Page Editor export.'); }
    }, { once: true });
    input.click();
  }

  // ---------- Collaboration ----------
  /** Editing through the screen share (stream.js): the watchers annotate/edit over the presentation video. */
  function streamSection() {
    const ST = PE.stream, C = PE.collab;
    const box = h('div', {});
    box.append(h('h3', { style: 'margin:8px 16px' }, 'Through your screen share'));
    const edits = h('input', { type: 'checkbox', role: 'switch', checked: !!ST.edits });
    edits.addEventListener('change', () => { if (ST.id) ST.setEdits(edits.checked); });
    if (!ST.id) {
      box.append(h('p', { class: 'note' }, 'Present this tab in Meet (Present now → A tab). The people watching get drawing tools over your presentation, and what they do appears on this page, live.'));
      box.append(h('label', { class: 'switch' }, h('span', {}, 'Let them edit the page too', h('small', {}, 'Select, change text and style, move, hide, delete')), edits));
      box.append(h('div', { style: 'display:flex;justify-content:flex-end;padding:0 12px 4px' },
        h('button', { class: 'fbtn', type: 'button', onclick: () => { ST.start({ edits: edits.checked }); U.refreshPopover(); U.toast(edits.checked ? 'The meeting can annotate and edit this tab through your screen share.' : 'The meeting can annotate this tab through your screen share.'); } }, icon('screen_share'), 'Allow on my shared tab')));
      return box;
    }
    const people = h('div', { class: 'people' });
    for (const [id, v] of ST.viewers) people.append(h('span', { class: 'chip' }, h('b', { style: `background:${C.colorFor(id)}` }, (v.name || 'P').slice(0, 1).toUpperCase()), v.name || 'Participant'));
    box.append(h('p', { class: 'note' }, ST.viewers.size ? 'Working on your shared tab:' : 'Waiting for someone to use the tools over your presentation. Keep this tab shared in Meet.'));
    if (ST.viewers.size) box.append(people);
    box.append(h('label', { class: 'switch' }, h('span', {}, 'Let them edit the page too', h('small', {}, 'Annotations are always allowed while this is on')), edits));
    box.append(h('div', { style: 'display:flex;justify-content:flex-end;gap:4px;padding:0 12px 4px' },
      h('button', { class: 'tbtn', type: 'button', onclick: () => { void chrome.runtime.sendMessage({ type: 'PE_PANEL_OPEN' }).catch(() => {}); U.closePopover(); } }, 'Hide controls from the video'),
      h('button', { class: 'tbtn', type: 'button', onclick: () => { ST.stop(); U.refreshPopover(); U.toast('The meeting can no longer change this tab.'); } }, 'Stop')));
    return box;
  }

  const initials = (name) => (name || '?').trim().slice(0, 1).toUpperCase();
  U.menus.collab = () => {
    const C = PE.collab;
    C.connect();
    const sheet = h('div', { style: 'width:340px' });
    const title = (text) => h('h3', { style: 'margin:8px 16px' }, text);
    if (!C.connected) {
      sheet.append(title('Edit together'));
      sheet.append(h('p', { class: 'note' }, C.noMeet
        ? 'Open your Google Meet call in another tab of this window. Everyone in the call who has Meet Enhancer can then open this page and edit it with you, live.'
        : 'Waiting for the meeting room. The shared Canvas must be connected in your Google Meet tab (see the extension icon there).'));
      sheet.append(h('div', { style: 'display:flex;justify-content:flex-end;padding:0 12px 4px' }, h('button', { class: 'tbtn', type: 'button', onclick: () => { C.disconnect(); C.connect(); setTimeout(U.refreshPopover, 600); } }, icon('sync'), ' Try again')));
      return sheet;
    }
    sheet.append(streamSection());
    sheet.append(h('div', { class: 'msep' }));
    if (C.session) {
      sheet.append(title(C.session.host ? 'You are sharing this page live' : 'Live with the meeting'));
      const people = h('div', { class: 'people' }, h('span', { class: 'chip' }, h('b', { style: `background:${C.colorFor(C.self || 'me')}` }, initials(C.name || 'You')), C.name ? `${C.name} (You)` : 'You'));
      for (const [id, m] of C.members) people.append(h('span', { class: 'chip' }, h('b', { style: `background:${C.colorFor(id)}` }, initials(m.name || 'P')), m.name || 'Participant'));
      sheet.append(people);
      sheet.append(h('p', { class: 'note' }, C.session.host
        ? 'People in your call get an invitation to open this page. Edits, annotations and pointers are shared as they happen. Your page stays as it is when you stop.'
        : 'Your edits and pointer are shared too.'));
      sheet.append(h('div', { style: 'display:flex;justify-content:flex-end;padding:0 12px 4px' }, h('button', { class: 'tbtn', type: 'button', onclick: () => { C.stop(); U.closePopover(); U.toast(C.session?.host === false ? 'You left the live session.' : 'Live sharing stopped.'); } }, C.session.host ? 'Stop sharing' : 'Leave')));
      return sheet;
    }
    sheet.append(title('Or open this page for them'));
    const offers = [...C.offers.entries()].filter(([, o]) => o.key === PE.pageKey() && Date.now() - o.at < 60000);
    for (const [id, o] of offers) {
      sheet.append(U.mi('person_add', `Join ${o.name || 'a participant'}’s live edit`, () => { C.join(id); U.toast('Joining…', { ms: 2000 }); }));
    }
    if (offers.length) sheet.append(h('div', { class: 'msep' }));
    sheet.append(h('p', { class: 'note' }, `Share this page with the ${C.peers.length ? `${C.peers.length} other${C.peers.length > 1 ? 's' : ''}` : 'people'} connected in your meeting. They open it with one click and see your edits, annotations and pointer live.`));
    sheet.append(h('div', { style: 'display:flex;justify-content:flex-end;padding:0 12px 4px' },
      h('button', { class: 'fbtn', type: 'button', disabled: false, onclick: () => { C.share(); U.closePopover(); U.toast(C.peers.length ? 'Shared with your meeting. They get an invitation to open this page.' : 'Live session started. Nobody else is connected in the meeting room yet.'); } }, icon('screen_share'), 'Share this page live')));
    return sheet;
  };
})();
