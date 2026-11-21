/* Record window: starts and stops a recording of the call (meet-recorder.js, which runs in Meet's
   page and is loaded on the first use) and lists the recordings kept in this browser, to save them
   to a folder or delete them. While recording, a red badge stays at the top left.
   Isolated in Shadow DOM and built without HTML parsing (Meet enforces Trusted Types). */
(() => {
  'use strict';
  const TAG = '__meetEnhancerRec';
  const ROOT = 'meet-enhancer-recordings';
  // Material Symbols "radio_button_checked".
  const ICON = 'M480-280q83 0 141.5-58.5T680-480q0-83-58.5-141.5T480-680q-83 0-141.5 58.5T280-480q0 83 58.5 141.5T480-280Zm0 200q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Zm0-80q134 0 227-93t93-227q0-134-93-227t-227-93q-134 0-227 93t-93 227q0 134 93 227t227 93Zm0-320Z';
  const CSS = `
    :host { all: initial; display: block; height: 100%; color-scheme: var(--me-color-scheme, dark); }
    .root { box-sizing: border-box; height: 100%; overflow: auto; padding: 8px 16px 16px; display: flex; flex-direction: column;
      font: 400 14px/20px "Google Sans Text","Google Sans",Roboto,Arial,sans-serif; color: var(--me-e3e3e3,#e3e3e3); }
    section { padding: 16px 0; }
    section + section, .message + section { border-top: 1px solid var(--me-444746,#444746); }
    h2 { margin: 0 0 6px; font: 400 22px/28px "Google Sans",Roboto,Arial,sans-serif; }
    h3 { margin: 0; font: 500 16px/24px "Google Sans",Roboto,Arial,sans-serif; }
    p { margin: 0; color: var(--me-c4c7c5,#c4c7c5); }
    .lead { margin-bottom: 16px; }
    .small { font-size: 12px; line-height: 16px; }
    svg { flex: none; width: 20px; height: 20px; fill: currentColor; }
    .row { display: flex; align-items: center; gap: 12px; }
    .grow { flex: 1; min-width: 0; }
    .head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 12px; }
    /* "Record the screen too" card with a switch */
    .option { display: flex; align-items: center; gap: 16px; padding: 14px 16px; border-radius: 16px; background: var(--me-2d2f31,#ffffff0f); cursor: pointer; }
    .option:hover { background: #ffffff17; }
    .option svg { width: 22px; height: 22px; color: var(--me-c4c7c5,#c4c7c5); }
    .option .label { font: 400 16px/22px "Google Sans",Roboto,Arial,sans-serif; color: var(--me-e3e3e3,#e3e3e3); }
    .option .sub { color: var(--me-c4c7c5,#c4c7c5); }
    .providers { display: grid; gap: 8px; margin: 0 0 12px; padding: 0; border: 0; min-width: 0; }
    .providers legend { padding: 0 0 8px; font-weight: 500; }
    .providers input { margin: 0; flex: none; accent-color: var(--me-a8c7fa,#a8c7fa); }
    .providers .option:has(input:checked) { box-shadow: inset 0 0 0 1px var(--me-a8c7fa,#a8c7fa); }
    .switch { position: relative; flex: none; width: 52px; height: 32px; }
    .switch input { all: unset; position: absolute; inset: 0; border-radius: 16px; cursor: pointer; box-sizing: border-box;
      border: 2px solid var(--me-8e918f,#8e918f); background: var(--me-36343b,#36343b); transition: background 150ms, border-color 150ms; }
    .switch input:checked { border-color: var(--me-a8c7fa,#a8c7fa); background: var(--me-a8c7fa,#a8c7fa); }
    .switch input:focus-visible { outline: 2px solid var(--me-a8c7fa,#a8c7fa); outline-offset: 2px; }
    .switch .knob { position: absolute; top: 8px; left: 8px; width: 16px; height: 16px; border-radius: 50%; background: var(--me-8e918f,#8e918f);
      display: grid; place-items: center; pointer-events: none; transition: all 150ms; }
    .switch .knob svg { width: 16px; height: 16px; opacity: 0; color: var(--me-a8c7fa,#a8c7fa); }
    .switch input:checked + .knob { top: 4px; left: 24px; width: 24px; height: 24px; background: var(--me-062e6f,#062e6f); }
    .switch input:checked + .knob svg { opacity: 1; }
    .note { display: flex; gap: 8px; margin: 14px 4px 0; color: var(--me-c4c7c5,#c4c7c5); }
    .note svg { width: 18px; height: 18px; margin-top: 1px; color: var(--me-a8c7fa,#a8c7fa); }
    button { all: unset; box-sizing: border-box; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 8px;
      height: 36px; padding: 0 16px; border-radius: 18px; font: 500 14px/20px "Google Sans",Roboto,Arial,sans-serif; color: var(--me-a8c7fa,#a8c7fa); }
    button:hover { background: #a8c7fa14; }
    button:focus-visible { outline: 2px solid var(--me-a8c7fa,#a8c7fa); outline-offset: 2px; }
    button[disabled] { opacity: .5; cursor: default; }
    button.big { width: 100%; height: 48px; margin-top: 16px; border-radius: 24px; font-size: 16px; }
    button.big svg { width: 22px; height: 22px; }
    button.start { background: var(--me-e3e3e3,#e3e3e3); color: var(--me-1f1f1f,#1f1f1f); }
    button.start:hover { background: #fff; }
    button.start svg { color: #1f1f1f; }
    button.stop { background: var(--me-f28b82,#f28b82); color: #601410; }
    button.stop:hover { background: #f6aea9; }
    button.primary { background: var(--me-a8c7fa,#a8c7fa); color: var(--me-062e6f,#062e6f); }
    button.primary:hover { background: var(--me-b9d3fb,#b9d3fb); }
    button.icon { width: 36px; padding: 0; color: var(--me-c4c7c5,#c4c7c5); }
    button.icon:hover { background: #ffffff14; }
    button.danger { color: var(--me-f28b82,#f28b82); }
    /* Save location */
    .location { display: flex; height: auto; justify-content: flex-start; gap: 14px; margin: -8px -8px; padding: 8px; border-radius: 12px;
      width: calc(100% + 16px); color: var(--me-e3e3e3,#e3e3e3); font: inherit; }
    .location:hover { background: #ffffff0f; }
    .location > svg { color: var(--me-c4c7c5,#c4c7c5); }
    .location .text { display: flex; flex-direction: column; min-width: 0; flex: 1; }
    .location .label { font-weight: 500; }
    .location .sub { color: var(--me-c4c7c5,#c4c7c5); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    /* Recording */
    .live { display: flex; align-items: center; gap: 12px; }
    .live .what { font: 400 22px/28px "Google Sans",Roboto,Arial,sans-serif; }
    .live .time { margin-left: auto; font: 400 22px/28px "Google Sans",Roboto,Arial,sans-serif; font-variant-numeric: tabular-nums; }
    .dot { width: 12px; height: 12px; border-radius: 50%; background: #ea4335; animation: blink 1.2s steps(2, start) infinite; }
    .voices { display: flex; flex-direction: column; gap: 6px; margin-top: 12px; }
    .voice { display: grid; grid-template-columns: 1fr 72px; align-items: center; gap: 10px; padding: 6px 10px; border-radius: 12px; background: var(--me-2d2f31,#ffffff0f); }
    .voice[data-talking="true"] { box-shadow: inset 0 0 0 2px var(--me-81c995,#81c995); }
    .voice input { all: unset; box-sizing: border-box; width: 100%; height: 28px; padding: 0 6px; border-radius: 6px; font: inherit; color: inherit; }
    .voice input:hover { background: #ffffff10; }
    .voice input:focus { background: #ffffff14; outline: 1px solid var(--me-a8c7fa,#a8c7fa); }
    .voice .name { padding: 4px 6px; }
    .meter { height: 6px; border-radius: 3px; background: #ffffff1f; overflow: hidden; }
    .meter > i { display: block; height: 100%; width: 0; background: var(--me-81c995,#81c995); transition: width 120ms linear; }
    /* Recordings list */
    .empty { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 16px 0 4px; color: var(--me-c4c7c5,#c4c7c5); }
    .empty svg { width: 28px; height: 28px; color: var(--me-8e918f,#8e918f); }
    .card { padding: 12px 12px 8px 16px; border-radius: 16px; background: var(--me-2d2f31,#ffffff0f); }
    .card + .card { margin-top: 8px; }
    .card .title { display: flex; align-items: center; gap: 10px; margin: 0; color: var(--me-e3e3e3,#e3e3e3); font-weight: 500; word-break: break-word; }
    .card .title svg { color: var(--me-c4c7c5,#c4c7c5); }
    .badge { padding: 0 8px; border-radius: 10px; background: var(--me-004a77,#004a77); color: var(--me-c2e7ff,#c2e7ff); font-size: 11px; line-height: 20px; }
    .files { margin: 6px 0 4px 30px; padding: 0; list-style: none; }
    .files li { display: flex; justify-content: space-between; gap: 8px; font-size: 12px; line-height: 18px; color: var(--me-c4c7c5,#c4c7c5); }
    .files li span:first-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .actions { display: flex; align-items: center; justify-content: flex-end; gap: 4px; }
    .message { margin: 4px 0 12px; padding: 10px 14px; border-radius: 12px; background: var(--me-004a77,#004a77); color: var(--me-c2e7ff,#c2e7ff); }
    .message.error { background: #8c1d18; color: #f9dedc; }
    @keyframes blink { to { opacity: .35; } }
    @media (prefers-reduced-motion: reduce) { .dot { animation: none; } .meter > i, .switch input, .switch .knob { transition: none; } }
  `;
  // Material Symbols (outlined), 0 -960 960 960.
  const PATHS = {
    screen: 'M320-120v-80h80v-80H160q-33 0-56.5-23.5T80-360v-400q0-33 23.5-56.5T160-840h640q33 0 56.5 23.5T880-760v400q0 33-23.5 56.5T800-280H560v80h80v80H320ZM160-360h640v-400H160v400Zm0 0v-400 400Z',
    check: 'M382-240 154-468l57-57 171 171 367-367 57 57-424 424Z',
    info: 'M440-280h80v-240h-80v240Zm40-320q17 0 28.5-11.5T520-640q0-17-11.5-28.5T480-680q-17 0-28.5 11.5T440-640q0 17 11.5 28.5T480-600Zm0 520q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Zm0-80q134 0 227-93t93-227q0-134-93-227t-227-93q-134 0-227 93t-93 227q0 134 93 227t227 93Zm0-320Z',
    folder: 'M160-160q-33 0-56.5-23.5T80-240v-480q0-33 23.5-56.5T160-800h240l80 80h320q33 0 56.5 23.5T880-640v400q0 33-23.5 56.5T800-160H160Zm0-80h640v-400H447l-80-80H160v480Zm0 0v-480 480Z',
    chevron: 'M504-480 320-664l56-56 240 240-240 240-56-56 184-184Z',
    history: 'M480-120q-138 0-240.5-91.5T122-440h82q14 104 92.5 172T480-200q117 0 198.5-81.5T760-480q0-117-81.5-198.5T480-760q-69 0-129 32t-101 88h110v80H120v-240h80v94q51-64 124.5-99T480-840q75 0 140.5 28.5t114 77q48.5 48.5 77 114T840-480q0 75-28.5 140.5t-77 114q-48.5 48.5-114 77T480-120Zm112-192L440-464v-216h80v184l128 128-56 56Z',
    video: 'M160-160q-33 0-56.5-23.5T80-240v-480q0-33 23.5-56.5T160-800h480q33 0 56.5 23.5T720-720v180l160-160v440L720-420v180q0 33-23.5 56.5T640-160H160Zm0-80h480v-480H160v480Zm0 0v-480 480Z',
    save: 'M480-320 280-520l56-56 104 104v-328h80v328l104-104 56 56-200 200ZM240-160q-33 0-56.5-23.5T160-240v-120h80v120h480v-120h80v120q0 33-23.5 56.5T720-160H240Z',
    delete: 'M280-120q-33 0-56.5-23.5T200-200v-520h-40v-80h200v-40h240v40h200v80h-40v520q0 33-23.5 56.5T680-120H280Zm400-600H280v520h400v-520ZM360-280h80v-360h-80v360Zm160 0h80v-360h-80v360ZM280-720v520-520Z',
    stop: 'M240-240v-480h480v480H240Z',
  };
  const BADGE_CSS = `
    :host { all: initial; }
    button { all: unset; position: fixed; z-index: 2147483001; left: 12px; top: 12px; display: flex; align-items: center; gap: 8px; height: 32px; padding: 0 12px;
      border-radius: 16px; background: #000000b3; color: #fff; cursor: pointer; font: 500 13px/32px "Google Sans",Roboto,Arial,sans-serif; font-variant-numeric: tabular-nums; box-shadow: 0 1px 4px #0006; }
    button:focus-visible { outline: 2px solid #a8c7fa; outline-offset: 2px; }
    i { width: 10px; height: 10px; border-radius: 50%; background: #ea4335; animation: blink 1.2s steps(2, start) infinite; }
    @keyframes blink { to { opacity: .35; } }
    @media (prefers-reduced-motion: reduce) { i { animation: none; } }
  `;
  const TOOL_CSS = `
    :host { all: initial; display: block; margin: 8px 0 0; }
    button { all: unset; box-sizing: border-box; display: flex; align-items: center; gap: 20px; width: 100%; min-height: 68px; padding: 12px 24px;
      border-radius: 34px; background: var(--me-2d2f31,#ffffff0f); cursor: pointer; color: var(--me-e3e3e3,#e3e3e3);
      font: 400 14px/20px "Google Sans Text","Google Sans",Roboto,Arial,sans-serif; }
    button:hover { background: #ffffff1a; }
    button:focus-visible { outline: 2px solid var(--me-a8c7fa,#a8c7fa); outline-offset: 2px; }
    svg { flex: none; width: 24px; height: 24px; fill: #f28b82; }
    .text { display: flex; flex-direction: column; min-width: 0; }
    .title { font: 500 16px/24px "Google Sans",Roboto,Arial,sans-serif; }
    .sub { color: var(--me-c4c7c5,#c4c7c5); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  `;
  const ERRORS = {
    cancelled: 'Recording not started: the tab was not shared.',
    'no-call': 'Join the call first, then start recording.',
    unsupported: 'This browser can’t encode the recording. Update Chrome and try again.',
    'streams-unsupported': 'Separated audio is unavailable in this tab. Reload Meet or choose Host.',
    'tab-audio-required': 'Host needs the tab’s audio. Choose this Meet tab and turn on “Also share tab audio”.',
    busy: 'A recording is already running.',
    load: 'The recorder could not load. Reload the Meet tab and try again.',
    timeout: 'The recorder did not answer. Reload the Meet tab and try again.',
    failed: 'The recording could not start.',
  };
  const ENDED = {
    'screen-ended': 'Recording stopped: the tab is no longer shared.',
    'call-ended': 'Recording stopped: you left the call.',
    error: 'Recording stopped because of an error. What was recorded until then is saved.',
  };

  function el(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (value === undefined || value === false) continue;
      if (key === 'class') node.className = value;
      else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value === true ? '' : value);
    }
    node.append(...children.filter((c) => c != null && c !== false));
    return node;
  }
  const clock = (seconds) => {
    const s = Math.max(0, Math.floor(seconds)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
    return `${h ? `${h}:` : ''}${String(m).padStart(h ? 2 : 1, '0')}:${String(s % 60).padStart(2, '0')}`;
  };
  function icon(name, path = PATHS[name] || name) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg'); svg.setAttribute('viewBox', '0 -960 960 960'); svg.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS(ns, 'path'); p.setAttribute('d', path); svg.append(p);
    return svg;
  }
  // The chosen save folder is remembered in this origin's IndexedDB (a folder handle can't go in chrome.storage).
  function kv(mode, fn) {
    return new Promise((resolve) => {
      const req = indexedDB.open('meet-enhancer-recorder', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('kv');
      req.onerror = () => resolve(null);
      req.onsuccess = () => {
        try {
          const tx = req.result.transaction('kv', mode), r = fn(tx.objectStore('kv'));
          tx.oncomplete = () => { req.result.close(); resolve(r?.result ?? null); };
          tx.onerror = tx.onabort = () => { req.result.close(); resolve(null); };
        } catch { req.result.close(); resolve(null); }
      };
    });
  }
  const size = (bytes) => bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1e3))} KB` : bytes < 1e9 ? `${(bytes / 1e6).toFixed(1)} MB` : `${(bytes / 1e9).toFixed(2)} GB`;

  function start({ ui, meeting = () => '' }) {
    // ---- Talking to meet-recorder.js (Meet's page) ----
    let seq = 0;
    const pending = new Map();
    let status = { state: 'idle' }, message = null, busy = false, list = [], lastSaved = null;
    let withVideo = true, audioProvider = 'host', folder = null;
    const canPick = typeof showDirectoryPicker === 'function';
    void kv('readonly', (store) => store.get('folder')).then((handle) => { if (handle && !folder) { folder = handle; render(); } });
    function onMessage(event) {
      const d = event.data;
      if (event.source !== window || d?.[TAG] !== 'event') return;
      if (d.type === 'reply') { pending.get(d.id)?.(d); pending.delete(d.id); return; }
      if (d.type === 'status' || d.type === 'state') {
        const was = status.state;
        status = d.status || { state: 'idle' };
        if (d.saved) {
          lastSaved = d.saved.folder;
          message = ENDED[d.saved.reason] ? { text: ENDED[d.saved.reason], error: d.saved.reason === 'error' } : { text: 'Recording saved in this browser. Save it to a folder below.' };
          if (d.saved.remoteFiles === 0) message.text += ' The experiment found no usable remote audio streams.';
          if (d.saved.streamLogError) message.text += ' The stream report could not be saved.';
          void refresh();
        }
        if (was !== status.state || d.type === 'state') render(); else update();
      }
    }
    addEventListener('message', onMessage);
    function command(cmd, extra = {}, timeout = 15000) {
      const id = `${Date.now()}-${++seq}`;
      return new Promise((resolve) => {
        pending.set(id, resolve);
        window.postMessage({ [TAG]: 'command', cmd, id, ...extra }, location.origin);
        setTimeout(() => { if (pending.delete(id)) resolve({ ok: false, error: 'timeout' }); }, timeout);
      });
    }
    // The recorder (and Mediabunny, ~760 KB) is loaded into Meet's page only when needed.
    let loaded = null;
    function load() {
      loaded ??= chrome.runtime.sendMessage({ type: 'MEET_RECORDER_LOAD' }).then((r) => { if (!r?.ok) throw new Error('load'); }).catch((error) => { loaded = null; throw error; });
      return loaded;
    }

    async function startRecording(video) {
      if (busy) return;
      busy = true; message = null; render();
      try {
        await load();
        // Long timeout: Chrome's "share this tab" dialog waits for the person.
        // Meet's selectors stay in meet-map.js; the recorder (Meet's page) gets them here.
        const selectors = { participant: MeetMap.SEL.participant, speaking: MeetMap.SEL.speaking, selfTileIcons: MeetMap.SEL.selfTileIcons };
        const r = await command('start', { options: { video, audioProvider, meeting: meeting(), selectors } }, 10 * 60 * 1000);
        if (!r.ok) message = { text: ERRORS[r.error] || ERRORS.failed, error: r.error !== 'cancelled' };
        else status = r.status;
      } catch { message = { text: ERRORS.load, error: true }; }
      busy = false; render();
    }
    async function stopRecording() {
      if (busy) return;
      busy = true; render();
      const r = await command('stop', {}, 5 * 60 * 1000);
      busy = false;
      if (!r.ok) message = { text: 'The recording could not be finished properly.', error: true };
      render();
    }

    // ---- Recordings kept in this origin's private storage ----
    async function rootDir(create = false) {
      try { return await (await navigator.storage.getDirectory()).getDirectoryHandle(ROOT, { create }); } catch { return null; }
    }
    async function refresh() {
      const root = await rootDir();
      const next = [];
      if (root) {
        for await (const [name, handle] of root.entries()) {
          if (handle.kind !== 'directory') continue;
          const files = [];
          for await (const [fileName, fileHandle] of handle.entries()) {
            if (fileHandle.kind !== 'file') continue;
            try { const file = await fileHandle.getFile(); files.push({ name: fileName, size: file.size, handle: fileHandle }); } catch {}
          }
          files.sort((a, b) => order(a.name) - order(b.name) || a.name.localeCompare(b.name));
          next.push({ name, handle, files });
        }
      }
      list = next.sort((a, b) => b.name.localeCompare(a.name));
      render();
    }
    const order = (name) => name.startsWith('Meeting.') ? 0 : name.startsWith('You (') ? 1 : 2;

    async function saveToFolder(rec) {
      if (busy) return;
      busy = true; message = { text: `Saving “${rec.name}”…` }; render();
      try {
        if (!canPick) { download(rec); message = { text: 'Downloading the files.' }; return; }
        // The remembered folder, if Chrome still lets us write there; else ask (and remember the answer).
        let picked = folder;
        if (picked && (await picked.queryPermission({ mode: 'readwrite' })) !== 'granted' && (await picked.requestPermission({ mode: 'readwrite' })) !== 'granted') picked = null;
        if (!picked) picked = await pickFolder();
        if (!picked) { if (!message?.error) message = null; return; }
        const target = await picked.getDirectoryHandle(rec.name, { create: true });
        for (const f of rec.files) {
          const file = await f.handle.getFile();
          const writable = await (await target.getFileHandle(f.name, { create: true })).createWritable();
          await file.stream().pipeTo(writable);
        }
        message = { text: `Saved in the folder “${rec.name}” inside “${picked.name}”.` };
      } catch (error) {
        message = error?.name === 'AbortError' ? null : { text: 'The files could not be saved there. Try another folder.', error: true };
      } finally { busy = false; render(); }
    }
    function download(rec) {
      for (const f of rec.files) {
        f.handle.getFile().then((file) => {
          const url = URL.createObjectURL(file);
          el('a', { href: url, download: `${rec.name} - ${f.name}` }).click();
          setTimeout(() => URL.revokeObjectURL(url), 60000);
        }).catch(() => {});
      }
    }
    async function pickFolder() {
      try {
        const handle = await showDirectoryPicker({ id: 'meet-enhancer-recordings', mode: 'readwrite', startIn: 'videos' });
        folder = handle;
        void kv('readwrite', (store) => store.put(handle, 'folder'));
        return handle;
      } catch (error) {
        if (error?.name !== 'AbortError') message = { text: 'That folder can’t be used. Choose another one.', error: true };
        return null;
      }
    }
    async function chooseLocation() {
      if (busy || !canPick) return;
      if (await pickFolder()) message = null;
      render();
    }
    let confirmDelete = null;
    async function remove(rec) {
      if (confirmDelete !== rec.name) { confirmDelete = rec.name; render(); setTimeout(() => { if (confirmDelete === rec.name) { confirmDelete = null; render(); } }, 4000); return; }
      confirmDelete = null;
      try { await (await rootDir())?.removeEntry(rec.name, { recursive: true }); } catch { message = { text: 'The recording could not be deleted.', error: true }; }
      await refresh();
    }

    // ---- View ----
    const host = el('div', { style: 'display:block;height:100%' });
    const shadow = host.attachShadow({ mode: 'open' });
    const root = el('div', { class: 'root' });
    shadow.append(el('style', {}, CSS), root);
    let rows = new Map(), timeNode = null, micMeter = null;

    const win = ui.create({ id: 'meet-enhancer-recorder', label: 'Record', title: 'Record', content: host, mode: 'docked', launcher: false, toolbar: false, iconPath: ICON });
    win.body.style.padding = '0';
    win.on('open', () => void refresh());

    // Badge while recording, wherever the window is.
    const badgeHost = el('div', { id: 'meet-enhancer-recording-badge' });
    const badgeShadow = badgeHost.attachShadow({ mode: 'open' });
    const badgeTime = el('span', {}, '0:00');
    badgeShadow.append(el('style', {}, BADGE_CSS), el('button', { type: 'button', 'aria-label': 'Recording. Open the Record window', onclick: () => win.open() }, el('i'), 'REC ', badgeTime));

    // Entry inside Meet's "Meeting tools" panel (data-panel-id 10), next to Timer, styled like it.
    const toolHost = el('div', { id: 'meet-enhancer-record-tool', style: 'display:block' });
    const toolShadow = toolHost.attachShadow({ mode: 'open' });
    const toolSub = el('span', { class: 'sub' }, 'Screen and everyone’s audio, on this computer');
    const svgNs = 'http://www.w3.org/2000/svg';
    const toolIcon = document.createElementNS(svgNs, 'svg'); toolIcon.setAttribute('viewBox', '0 -960 960 960'); toolIcon.setAttribute('aria-hidden', 'true');
    const toolPath = document.createElementNS(svgNs, 'path'); toolPath.setAttribute('d', ICON); toolIcon.append(toolPath);
    toolShadow.append(el('style', {}, TOOL_CSS), el('button', { type: 'button', onclick: openFromTools }, toolIcon,
      el('span', { class: 'text' }, el('span', { class: 'title' }, 'Record (Meet Enhancer)'), toolSub)));
    const toolsPanel = MeetMap.SEL.panelContent(MeetMap.PANEL.tools);
    // Meet's open panel would push the docked window back to minimized: close it first.
    function openFromTools() {
      MeetMap.toolsButton()?.click();
      setTimeout(() => win.open(), 300);
    }
    function placeTool() {
      toolFrame = 0;
      const panel = [...document.querySelectorAll(toolsPanel)].find(MeetMap.visible);
      if (!panel) { toolHost.remove(); return; }
      // Right after Meet's Timer entry; else under the panel's heading.
      const timer = [...panel.querySelectorAll('button,[role="button"]')].find((b) => /^(timer|cronômetro)/i.test((b.innerText || '').trim()));
      // The Timer card is the button's closest ancestor with a background; the entry goes after it.
      let card = timer;
      while (card && card !== panel && getComputedStyle(card).backgroundColor === 'rgba(0, 0, 0, 0)') card = card.parentElement;
      if (card && card !== panel) { if (card.nextSibling !== toolHost) card.after(toolHost); return; }
      if (toolHost.parentElement !== panel) panel.prepend(toolHost);
    }
    let toolFrame = 0;
    const toolObserver = new MutationObserver((records) => {
      if (!toolFrame && records.some(({ target, type }) => type === 'childList'
        ? !toolHost.contains(target)
        : target.matches(toolsPanel) || target === MeetMap.toolsButton())) toolFrame = setTimeout(placeTool, 200);
    });
    toolObserver.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'aria-expanded'] });
    placeTool();

    function meter(level) { const fill = el('i'); fill.style.width = `${Math.min(100, Math.round(Math.sqrt(level) * 220))}%`; return el('div', { class: 'meter' }, fill); }
    function setMeter(node, level) { node.firstChild.style.width = `${Math.min(100, Math.round(Math.sqrt(level || 0) * 220))}%`; }

    function render() {
      rows = new Map(); timeNode = null; micMeter = null;
      const parts = [];
      const recording = status.state === 'recording', saving = status.state === 'saving';
      if (recording || saving) {
        const streams = status.audioProvider === 'streams';
        const recordingDetail = streams ? (status.video ? 'Separated audio and screen' : 'Separated audio streams')
          : (status.video ? 'Screen and one audio track' : 'Everyone in one audio track');
        timeNode = el('span', { class: 'time' }, clock(status.elapsed || 0));
        parts.push(el('section', {},
          el('div', { class: 'live' }, el('span', { class: 'dot', 'aria-hidden': 'true' }), el('span', { class: 'what' }, saving ? 'Finishing…' : 'Recording'), timeNode),
          el('p', { class: 'small', style: 'margin-top:4px' }, recordingDetail),
          el('button', { type: 'button', class: 'big stop', disabled: saving || busy, onclick: stopRecording }, icon('stop'), saving ? 'Finishing the files…' : 'Stop recording')));
        if (streams) {
          micMeter = meter(status.mic?.level || 0);
          const voices = el('div', { class: 'voices' }, el('div', { class: 'voice' }, el('span', { class: 'name' }, 'You (microphone)'), micMeter));
          for (const sp of status.speakers || []) voices.append(voiceRow(sp));
          parts.push(el('section', {}, el('h3', {}, 'Audio streams'),
            el('p', { class: 'small', style: 'margin-top:4px' }, 'Participant matches are estimates in the stream report.'),
            voices,
            status.video && !status.tabAudio ? el('p', { class: 'small' }, 'The video is silent. Audio is saved in separate files.') : null));
        }
      } else {
        const video = el('input', { type: 'checkbox', role: 'switch', checked: withVideo, disabled: busy, 'aria-label': 'Record the screen too', onchange: () => { withVideo = video.checked; } });
        const shareHint = el('span');
        function updateShareHint() {
          shareHint.textContent = audioProvider === 'host'
            ? 'Let everyone know before recording. Choose this Meet tab in Chrome and turn on “Also share tab audio”.'
            : 'Let everyone know before recording. Choose this Meet tab in Chrome.';
        }
        function providerOption(value, name, description) {
          const radio = el('input', { type: 'radio', name: 'audio-provider', value, 'aria-label': name, checked: audioProvider === value, disabled: busy, onchange: () => {
            if (radio.checked) { audioProvider = value; updateShareHint(); }
          } });
          return el('label', { class: 'option' }, radio, el('span', {},
            el('span', { class: 'label' }, name), el('span', { class: 'sub', style: 'display:block' }, description)));
        }
        updateShareHint();
        parts.push(el('section', {},
          el('h2', {}, 'Record this call'),
          el('fieldset', { class: 'providers' }, el('legend', {}, 'Audio provider'),
            providerOption('host', 'Host', 'The meeting and your microphone in one local audio track.'),
            providerOption('streams', 'Separated streams (experimental)', 'One local file per detected stream, plus your microphone and a stream report.')),
          el('label', { class: 'option' }, icon('screen'),
            el('span', { class: 'grow' }, el('div', { class: 'label' }, 'Record the screen too'), el('div', { class: 'sub' }, 'Include video and presentation')),
            el('span', { class: 'switch' }, video, el('span', { class: 'knob' }, icon('check')))),
          el('div', { class: 'note small' }, icon('info'), shareHint),
          el('button', { type: 'button', class: 'big start', disabled: busy, onclick: () => startRecording(withVideo) }, icon(ICON), busy ? 'Starting…' : 'Start recording')));
      }
      if (message) parts.push(el('div', { class: `message${message.error ? ' error' : ''}`, role: 'status' }, message.text));
      parts.push(el('section', {},
        el('button', { type: 'button', class: 'location', disabled: !canPick, onclick: chooseLocation, 'aria-label': 'Change where recordings are saved' }, icon('folder'),
          el('span', { class: 'text' }, el('span', { class: 'label' }, 'Save location'),
            el('span', { class: 'sub' }, !canPick ? 'Downloads' : folder ? `${folder.name} / one folder per recording` : 'Ask each time')),
          canPick ? icon('chevron') : null)));
      const done = list.filter((r) => r.name !== status.folder);
      parts.push(el('section', {},
        el('div', { class: 'head' }, el('h3', {}, 'Recordings in this browser'),
          el('button', { type: 'button', class: 'icon', title: 'Refresh', 'aria-label': 'Refresh the list', onclick: () => void refresh() }, icon('history'))),
        done.length ? null : el('div', { class: 'empty' }, icon('video'), el('span', {}, 'No recordings yet')),
        ...done.map((rec) => el('div', { class: 'card' },
          el('p', { class: 'title' }, icon(rec.files.some((f) => /\.(mp4|webm)$/i.test(f.name)) ? 'video' : ICON), el('span', { class: 'grow' }, rec.name),
            rec.name === lastSaved ? el('span', { class: 'badge' }, 'New') : null),
          el('ul', { class: 'files' }, ...rec.files.map((f) => el('li', {}, el('span', {}, f.name), el('span', {}, size(f.size))))),
          el('div', { class: 'actions' },
            confirmDelete === rec.name
              ? el('button', { type: 'button', class: 'danger', disabled: busy, onclick: () => remove(rec) }, 'Confirm delete')
              : el('button', { type: 'button', class: 'icon', title: 'Delete', 'aria-label': `Delete ${rec.name}`, disabled: busy, onclick: () => remove(rec) }, icon('delete')),
            el('button', { type: 'button', class: 'primary', disabled: busy || !rec.files.length, onclick: () => saveToFolder(rec) }, icon('save'),
              canPick && folder ? `Save to ${folder.name}` : canPick ? 'Save to folder…' : 'Download'))))));
      root.replaceChildren(...parts);
      badge();
    }

    function voiceRow(sp) {
      const input = el('input', { type: 'text', value: sp.label, 'aria-label': `Name for ${sp.label}`, maxlength: '60', spellcheck: 'false' });
      let timer = 0;
      const entry = { row: null, meter: null, input, edited: false };
      input.addEventListener('input', () => { entry.edited = true; clearTimeout(timer); timer = setTimeout(() => void command('rename', { key: sp.key, label: input.value }), 300); });
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); e.stopPropagation(); });
      const m = meter(sp.level);
      const row = el('div', { class: 'voice', 'data-talking': String(!!sp.talking) }, input, m);
      entry.row = row; entry.meter = m;
      rows.set(sp.key, entry);
      return row;
    }

    // Live values without rebuilding the view (keeps focus in a name being typed).
    function update() {
      if (status.state !== 'recording' && status.state !== 'saving') { render(); return; }
      if (timeNode) timeNode.textContent = clock(status.elapsed || 0);
      if (micMeter) setMeter(micMeter, status.mic?.level);
      const voices = root.querySelector('.voices');
      for (const sp of status.speakers || []) {
        const r = rows.get(sp.key);
        if (!r) { voices?.append(voiceRow(sp)); continue; }
        setMeter(r.meter, sp.level);
        r.row.dataset.talking = String(!!sp.talking);
        if (!r.edited && shadow.activeElement !== r.input && r.input.value !== sp.label) { r.input.value = sp.label; r.input.setAttribute('aria-label', `Name for ${sp.label}`); }
      }
      badge();
    }
    function badge() {
      const on = status.state === 'recording' || status.state === 'saving';
      badgeTime.textContent = clock(status.elapsed || 0);
      toolSub.textContent = on ? `Recording · ${clock(status.elapsed || 0)}` : 'Screen and everyone’s audio, on this computer';
      if (on && !badgeHost.isConnected) (document.body || document.documentElement).append(badgeHost);
      if (!on) badgeHost.remove();
    }

    render();
    // A recording may already be running (the extension's scripts were injected again).
    void command('status', {}, 1500).then((r) => { if (r.ok && r.status) { status = r.status; render(); } });

    let stopped = false;
    return {
      window: win,
      stop() { if (stopped) return; stopped = true; removeEventListener('message', onMessage); badgeHost.remove(); toolObserver.disconnect(); clearTimeout(toolFrame); toolHost.remove(); win.destroy(); },
    };
  }

  globalThis.MeetRecorderUI = { start };
})();
