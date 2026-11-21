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
    .root { box-sizing: border-box; height: 100%; overflow: auto; padding: 16px; display: flex; flex-direction: column; gap: 20px;
      font: 400 14px/20px "Google Sans Text","Google Sans",Roboto,Arial,sans-serif; color: var(--me-e3e3e3,#e3e3e3); }
    h2 { margin: 0 0 8px; font: 500 16px/24px "Google Sans",Roboto,Arial,sans-serif; }
    h3 { margin: 0 0 8px; font: 500 14px/20px "Google Sans",Roboto,Arial,sans-serif; color: var(--me-c4c7c5,#c4c7c5); }
    p { margin: 0 0 8px; color: var(--me-c4c7c5,#c4c7c5); }
    .small { font-size: 12px; line-height: 16px; }
    label.check { display: flex; align-items: center; gap: 8px; margin: 8px 0 12px; cursor: pointer; }
    input[type=checkbox] { width: 18px; height: 18px; margin: 0; accent-color: var(--me-a8c7fa,#a8c7fa); }
    button { all: unset; box-sizing: border-box; cursor: pointer; height: 36px; padding: 0 16px; border-radius: 18px; text-align: center;
      font: 500 14px/36px "Google Sans",Roboto,Arial,sans-serif; color: var(--me-a8c7fa,#a8c7fa); }
    button:hover { background: #a8c7fa14; }
    button:focus-visible { outline: 2px solid var(--me-a8c7fa,#a8c7fa); outline-offset: 2px; }
    button[disabled] { opacity: .5; cursor: default; }
    button.primary { background: var(--me-a8c7fa,#a8c7fa); color: var(--me-062e6f,#062e6f); }
    button.primary:hover { background: var(--me-b9d3fb,#b9d3fb); }
    button.stop { background: var(--me-f28b82,#f28b82); color: #601410; }
    button.danger { color: var(--me-f28b82,#f28b82); }
    .row { display: flex; align-items: center; gap: 8px; }
    .grow { flex: 1; min-width: 0; }
    .live { display: flex; align-items: center; gap: 10px; margin-bottom: 12px; font: 500 16px/24px "Google Sans",Roboto,Arial,sans-serif; }
    .dot { width: 12px; height: 12px; border-radius: 50%; background: #ea4335; animation: blink 1.2s steps(2, start) infinite; }
    .time { font-variant-numeric: tabular-nums; }
    .voices { display: flex; flex-direction: column; gap: 6px; }
    .voice { display: grid; grid-template-columns: 1fr 72px; align-items: center; gap: 10px; padding: 6px 10px; border-radius: 12px; background: var(--me-303134,#303134); }
    .voice[data-talking="true"] { box-shadow: inset 0 0 0 2px var(--me-81c995,#81c995); }
    .voice input { all: unset; box-sizing: border-box; width: 100%; height: 28px; padding: 0 6px; border-radius: 6px; font: inherit; color: inherit; }
    .voice input:hover { background: #ffffff10; }
    .voice input:focus { background: #ffffff14; outline: 1px solid var(--me-a8c7fa,#a8c7fa); }
    .voice .name { padding: 4px 6px; }
    .meter { height: 6px; border-radius: 3px; background: #ffffff1f; overflow: hidden; }
    .meter > i { display: block; height: 100%; width: 0; background: var(--me-81c995,#81c995); transition: width 120ms linear; }
    .card { padding: 12px; border-radius: 12px; background: var(--me-303134,#303134); }
    .card + .card { margin-top: 8px; }
    .card .title { margin: 0; color: var(--me-e3e3e3,#e3e3e3); font-weight: 500; word-break: break-word; }
    .files { margin: 4px 0 8px; padding: 0; list-style: none; }
    .files li { display: flex; justify-content: space-between; gap: 8px; font-size: 12px; line-height: 18px; color: var(--me-c4c7c5,#c4c7c5); }
    .actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 4px; }
    .message { padding: 8px 12px; border-radius: 8px; background: var(--me-004a77,#004a77); color: var(--me-c2e7ff,#c2e7ff); }
    .message.error { background: #8c1d18; color: #f9dedc; }
    @keyframes blink { to { opacity: .35; } }
    @media (prefers-reduced-motion: reduce) { .dot { animation: none; } .meter > i { transition: none; } }
  `;
  const BADGE_CSS = `
    :host { all: initial; }
    button { all: unset; position: fixed; z-index: 2147483001; left: 12px; top: 12px; display: flex; align-items: center; gap: 8px; height: 32px; padding: 0 12px;
      border-radius: 16px; background: #000000b3; color: #fff; cursor: pointer; font: 500 13px/32px "Google Sans",Roboto,Arial,sans-serif; font-variant-numeric: tabular-nums; box-shadow: 0 1px 4px #0006; }
    button:focus-visible { outline: 2px solid #a8c7fa; outline-offset: 2px; }
    i { width: 10px; height: 10px; border-radius: 50%; background: #ea4335; animation: blink 1.2s steps(2, start) infinite; }
    @keyframes blink { to { opacity: .35; } }
    @media (prefers-reduced-motion: reduce) { i { animation: none; } }
  `;
  const ERRORS = {
    cancelled: 'Recording not started: the tab was not shared.',
    'no-call': 'Join the call first, then start recording.',
    unsupported: 'This browser can’t encode the recording. Update Chrome and try again.',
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
  const size = (bytes) => bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1e3))} KB` : bytes < 1e9 ? `${(bytes / 1e6).toFixed(1)} MB` : `${(bytes / 1e9).toFixed(2)} GB`;

  function start({ ui, meeting = () => '' }) {
    // ---- Talking to meet-recorder.js (Meet's page) ----
    let seq = 0;
    const pending = new Map();
    let status = { state: 'idle' }, message = null, busy = false, list = [], lastSaved = null;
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
        const r = await command('start', { options: { video, meeting: meeting(), selectors } }, 10 * 60 * 1000);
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
        if (typeof showDirectoryPicker !== 'function') { download(rec); message = { text: 'Downloading the files.' }; return; }
        const picked = await showDirectoryPicker({ id: 'meet-enhancer-recordings', mode: 'readwrite', startIn: 'videos' });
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

    const win = ui.create({ id: 'meet-enhancer-recorder', label: 'Record', title: 'Record', content: host, mode: 'docked', launcher: false, toolbar: true, iconPath: ICON });
    win.body.style.padding = '0';
    win.on('open', () => void refresh());

    // Badge while recording, wherever the window is.
    const badgeHost = el('div', { id: 'meet-enhancer-recording-badge' });
    const badgeShadow = badgeHost.attachShadow({ mode: 'open' });
    const badgeTime = el('span', {}, '0:00');
    badgeShadow.append(el('style', {}, BADGE_CSS), el('button', { type: 'button', 'aria-label': 'Recording. Open the Record window', onclick: () => win.open() }, el('i'), 'REC ', badgeTime));

    function meter(level) { const fill = el('i'); fill.style.width = `${Math.min(100, Math.round(Math.sqrt(level) * 220))}%`; return el('div', { class: 'meter' }, fill); }
    function setMeter(node, level) { node.firstChild.style.width = `${Math.min(100, Math.round(Math.sqrt(level || 0) * 220))}%`; }

    function render() {
      rows = new Map(); timeNode = null; micMeter = null;
      const parts = [];
      const recording = status.state === 'recording', saving = status.state === 'saving';
      if (recording || saving) {
        timeNode = el('span', { class: 'time' }, clock(status.elapsed || 0));
        parts.push(el('section', {},
          el('div', { class: 'live' }, el('span', { class: 'dot', 'aria-hidden': 'true' }), el('span', { class: 'grow' }, saving ? 'Finishing the files…' : 'Recording'), timeNode),
          el('div', { class: 'row' }, el('span', { class: 'grow small' }, status.video ? 'Screen and audio' : 'Audio only'),
            el('button', { type: 'button', class: 'stop', disabled: saving || busy, onclick: stopRecording }, 'Stop'))));
        micMeter = meter(status.mic?.level || 0);
        const voices = el('div', { class: 'voices' }, el('div', { class: 'voice' }, el('span', { class: 'name' }, 'You (microphone)'), micMeter));
        for (const sp of status.speakers || []) voices.append(voiceRow(sp));
        parts.push(el('section', {}, el('h3', {}, 'Voices'),
          el('p', { class: 'small' }, 'Each person who speaks gets their own file, named after their tile. You can rename them; the name becomes the file name.'),
          voices,
          status.tabAudio === false ? el('p', { class: 'small' }, 'The tab’s sound was not shared, so the other people are not recorded. Stop, start again and keep “Also share tab audio” on.') : null));
      } else {
        const video = el('input', { type: 'checkbox', checked: true });
        parts.push(el('section', {},
          el('h2', {}, 'Record this call'),
          el('p', {}, 'Recorded and saved on this computer. The recording has the tab as you see it and everyone’s audio; your microphone and each person who speaks also get their own audio file.'),
          el('p', { class: 'small' }, 'Chrome asks to share this tab: keep “Also share tab audio” on, it is how the other people’s voices are recorded.'),
          el('label', { class: 'check' }, video, 'Record the screen too'),
          el('div', { class: 'row' }, el('span', { class: 'grow small' }, 'Let everyone know before you record.'),
            el('button', { type: 'button', class: 'primary', disabled: busy, onclick: () => startRecording(video.checked) }, busy ? 'Starting…' : 'Start recording'))));
      }
      if (message) parts.push(el('div', { class: `message${message.error ? ' error' : ''}`, role: 'status' }, message.text));
      const done = list.filter((r) => r.name !== status.folder);
      parts.push(el('section', {}, el('h3', {}, 'Recordings in this browser'),
        done.length ? null : el('p', { class: 'small' }, 'None yet.'),
        ...done.map((rec) => el('div', { class: 'card' },
          el('p', { class: 'title' }, rec.name, rec.name === lastSaved ? ' · new' : ''),
          el('ul', { class: 'files' }, ...rec.files.map((f) => el('li', {}, el('span', {}, f.name), el('span', {}, size(f.size))))),
          el('div', { class: 'actions' },
            el('button', { type: 'button', class: 'danger', disabled: busy, onclick: () => remove(rec) }, confirmDelete === rec.name ? 'Confirm delete' : 'Delete'),
            el('button', { type: 'button', class: 'primary', disabled: busy || !rec.files.length, onclick: () => saveToFolder(rec) }, 'Save to folder…'))))));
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
        // Names learned from Meet's tiles show up, unless the person is typing their own.
        if (!r.edited && shadow.activeElement !== r.input && r.input.value !== sp.label) { r.input.value = sp.label; r.input.setAttribute('aria-label', `Name for ${sp.label}`); }
      }
      badge();
    }
    function badge() {
      const on = status.state === 'recording' || status.state === 'saving';
      badgeTime.textContent = clock(status.elapsed || 0);
      if (on && !badgeHost.isConnected) (document.body || document.documentElement).append(badgeHost);
      if (!on) badgeHost.remove();
    }

    render();
    // A recording may already be running (the extension's scripts were injected again).
    void command('status', {}, 1500).then((r) => { if (r.ok && r.status) { status = r.status; render(); } });

    let stopped = false;
    return {
      window: win,
      stop() { if (stopped) return; stopped = true; removeEventListener('message', onMessage); badgeHost.remove(); win.destroy(); },
    };
  }

  globalThis.MeetRecorderUI = { start };
})();
