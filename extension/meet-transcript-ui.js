/* Transcribe window, one of Meet's Meeting tools (listed next to Record). Starts and stops a live
   transcription of the call and shows it as it is spoken.

   Three pieces, so the window can close or move without stopping anything:
   - meet-transcriber.js, in Meet's page (loaded on first use): the call's audio, one source per
     remote stream plus this computer's microphone, sent live as 16 kHz chunks;
   - transcribe/engine.html, an extension page in a hidden iframe created here, outside every
     window: voice activity, the queue and the speech-to-text provider (transcribe/providers.js);
   - this window: settings, status and the transcript.
   The audio goes from Meet's page straight to the engine over a MessagePort created here; this
   window talks to the engine over another one.

   Meet's own captions are not used. Isolated in Shadow DOM and built without HTML parsing (Meet
   enforces Trusted Types). */
(() => {
  'use strict';
  const TAG = '__meetEnhancerStt';
  const STORE = 'meetTranscription';
  // Material Symbols "speech_to_text".
  const ICON = 'M689.57-570q-28.57 0-49.07-20.5T620-640v-160q0-29 20.56-49.5Q661.13-870 690-870q29 0 49.5 20.5T760-800v160q0 29-20.5 49.5T689.57-570ZM180-80q-24.75 0-42.37-17.63Q120-115.25 120-140v-680q0-24.75 17.63-42.38Q155.25-880 180-880h340v60H180v680h480v-110h60v110q0 24.75-17.62 42.37Q684.75-80 660-80H180Zm100-170v-60h280v60H280Zm0-120v-60h200v60H280Zm440 40h-60v-102q-76-11-128-70t-52-138h60q0 62 43.88 106 43.89 44 105.97 44 63.15 0 106.65-43.93Q840-577.86 840-640h60q0 79-51.5 138T720-432v102Z';
  const PATHS = {
    check: 'M382-240 154-468l57-57 171 171 367-367 57 57-424 424Z',
    info: 'M440-280h80v-240h-80v240Zm40-320q17 0 28.5-11.5T520-640q0-17-11.5-28.5T480-680q-17 0-28.5 11.5T440-640q0 17 11.5 28.5T480-600Zm0 520q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Zm0-80q134 0 227-93t93-227q0-134-93-227t-227-93q-134 0-227 93t-93 227q0 134 93 227t227 93Zm0-320Z',
    mic: 'M408-453.92q-29-30.91-29-75.08v-251q0-41.67 29.44-70.83Q437.88-880 479.94-880t71.56 29.17Q581-821.67 581-780v251q0 44.17-29 75.08Q523-423 480-423t-72-30.92ZM480-651Zm-30 531v-136q-106-11-178-89t-72-184h60q0 91 64.29 153t155.5 62q91.21 0 155.71-62Q700-438 700-529h60q0 106-72 184t-178 89v136h-60Zm59.5-376.5Q521-510 521-529v-251q0-17-11.79-28.5T480-820q-17.42 0-29.21 11.5T439-780v251q0 19 11.5 32.5T480-483q18 0 29.5-13.5Z',
    tune: 'M440-120v-240h80v80h320v80H520v80h-80Zm-320-80v-80h240v80H120Zm160-160v-80H120v-80h160v-80h80v240h-80Zm160-80v-80h400v80H440Zm160-160v-240h80v80h160v80H680v80h-80Zm-480-80v-80h400v80H120Z',
    copy: 'M300-200q-24 0-42-18t-18-42v-560q0-24 18-42t42-18h440q24 0 42 18t18 42v560q0 24-18 42t-42 18H300Zm0-60h440v-560H300v560ZM180-80q-24 0-42-18t-18-42v-620h60v620h500v60H180Zm120-180v-560 560Z',
    download: 'M480-313 287-506l43-43 120 120v-371h60v371l120-120 43 43-193 193ZM220-160q-24 0-42-18t-18-42v-143h60v143h520v-143h60v143q0 24-18 42t-42 18H220Z',
    delete: 'M261-120q-24.75 0-42.37-17.63Q201-155.25 201-180v-570h-41v-60h188v-30h264v30h188v60h-41v570q0 24-18 42t-42 18H261Zm438-630H261v570h438v-570ZM367-266h60v-399h-60v399Zm166 0h60v-399h-60v399ZM261-750v570-570Z',
    chevron: 'M504-480 320-664l56-56 240 240-240 240-56-56 184-184Z',
  };
  const CSS = `
    :host {
      all: initial;
      display: block;
      height: 100%;
      color-scheme: var(--me-color-scheme, dark);
      --text: var(--mw-on-surface, #e3e3e3);
      --muted: var(--mw-muted, #c4c7c5);
      --raised: var(--mw-surface-raised, #282a2c);
      --divider: var(--mw-outline, #444746);
      --outline: var(--gm3-sys-color-outline, var(--me-8e918f, #8e918f));
      --accent: var(--mw-accent, #a8c7fa);
      --on-accent: var(--gm3-sys-color-on-primary, var(--me-062e6f, #062e6f));
      --tonal: var(--gm3-sys-color-secondary-container, var(--me-004a77, #004a77));
      --on-tonal: var(--gm3-sys-color-on-secondary-container, var(--me-c2e7ff, #c2e7ff));
      --error: var(--gm3-sys-color-error, var(--me-f28b82, #f28b82));
      --on-error: var(--gm3-sys-color-on-error, #601410);
      --error-container: var(--gm3-sys-color-error-container, #8c1d18);
      --on-error-container: var(--gm3-sys-color-on-error-container, #f9dedc);
      --hover: var(--mw-hover, color-mix(in srgb, var(--text) 8%, transparent));
      --live: var(--me-81c995, #81c995);
    }
    *, *::before, *::after { box-sizing: border-box; }
    [hidden] { display: none !important; }
    .root {
      height: 100%;
      display: flex;
      flex-direction: column;
      color: var(--text);
      font: 400 14px/20px "Google Sans Text", Roboto, Arial, sans-serif;
    }
    .top { flex: none; padding: 0 16px; max-height: 70%; overflow: auto; scrollbar-width: none; }
    .top::-webkit-scrollbar { display: none; }
    /* Laid out like Meet's Timer: an intro line inset 16 px, then outlined cards. */
    .intro { margin: 0; padding: 16px; color: var(--text); font: 400 14px/20px "Google Sans", Roboto, Arial, sans-serif; }
    section { margin: 0 0 14px; }
    .tool-card { display: flex; flex-direction: column; gap: 12px; padding: 16px; border: 1px solid var(--divider); border-radius: 12px; }
    .card-heading-text { margin: 0; color: var(--text); font: 500 14px/20px "Google Sans", Roboto, Arial, sans-serif; }
    h3 { margin: 0; font: 500 15px/22px "Google Sans", Roboto, Arial, sans-serif; }
    p { margin: 0; color: var(--muted); }
    .small, .sub { color: var(--muted); font-size: 12px; line-height: 17px; }
    .sub { display: block; margin-top: 2px; }
    svg { flex: none; width: 20px; height: 20px; fill: currentColor; }
    .grow { flex: 1; min-width: 0; }
    .label { font-weight: 500; }

    /* Setup */
    .summary { display: flex; align-items: center; gap: 12px; }
    .summary > svg { color: var(--accent); }
    fieldset { margin: 0; padding: 0; border: 0; min-width: 0; }
    legend { padding: 0 0 4px; color: var(--muted); font: 400 12px/16px "Google Sans", Roboto, Arial, sans-serif; }
    .choice { display: flex; align-items: center; gap: 12px; margin: 0 -8px; padding: 8px; border-radius: 8px; cursor: pointer; }
    .choice:hover:not(:has(input:disabled)), .option:hover:not(:has(input:disabled)) { background: var(--hover); }
    .choice:has(input:focus-visible) { outline: 2px solid var(--accent); outline-offset: -2px; }
    .choice:has(input:disabled), .option:has(input:disabled) { cursor: default; opacity: .64; }
    .choice input { width: 20px; height: 20px; margin: 0 2px; flex: none; accent-color: var(--accent); }
    .choice-title { display: flex; align-items: center; flex-wrap: wrap; column-gap: 8px; }
    .tag { color: var(--accent); font-size: 11px; line-height: 16px; }
    .row { display: flex; align-items: center; gap: 12px; }
    select {
      all: unset; box-sizing: border-box; flex: none; min-width: 140px; height: 36px; padding: 0 12px; border: 1px solid var(--outline);
      border-radius: 8px; color: var(--text); font: inherit; cursor: pointer;
    }
    select:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
    select option { background: var(--raised); color: var(--text); }
    .option { display: flex; align-items: center; gap: 12px; margin: 0 -8px; padding: 8px; border-radius: 8px; cursor: pointer; }
    .option > svg { color: var(--muted); }
    .switch { position: relative; flex: none; width: 42px; height: 26px; }
    .switch input {
      appearance: none; position: absolute; inset: 0; margin: 0; border: 2px solid var(--outline); border-radius: 13px;
      background: var(--raised); cursor: inherit; transition: background-color 120ms, border-color 120ms;
    }
    .switch input:checked { border-color: var(--accent); background: var(--accent); }
    .switch input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    .switch .knob {
      position: absolute; top: 5px; left: 5px; width: 16px; height: 16px; display: grid; place-items: center;
      border-radius: 50%; background: var(--outline); pointer-events: none; transition: transform 120ms, background-color 120ms;
    }
    .switch .knob svg { width: 12px; height: 12px; opacity: 0; color: var(--accent); }
    .switch input:checked + .knob { transform: translateX(16px); background: var(--on-accent); }
    .switch input:checked + .knob svg { opacity: 1; }
    .note { display: flex; gap: 12px; margin: 0; color: var(--muted); }
    .note svg { color: var(--muted); }

    /* Buttons */
    button {
      all: unset; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; gap: 8px;
      min-height: 36px; padding: 4px 14px; border-radius: 20px; color: var(--accent);
      font: 500 14px/20px "Google Sans", Roboto, Arial, sans-serif; cursor: pointer;
    }
    button:enabled:hover { background: var(--hover); }
    button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    button:disabled { opacity: .48; cursor: default; }
    button.filled { min-height: 40px; padding: 0 24px; }
    button.start { background: var(--accent); color: var(--on-accent); }
    button.stop { background: var(--error); color: var(--on-error); }
    button.start:enabled:hover { background: color-mix(in srgb, var(--accent) 90%, var(--on-accent)); }
    button.stop:enabled:hover { background: color-mix(in srgb, var(--error) 90%, var(--on-error)); }
    button.icon { width: 36px; padding: 0; color: var(--muted); }
    button.icon svg { width: 18px; height: 18px; }
    button.danger { color: var(--error); }
    button.more svg { transform: rotate(90deg); transition: transform 120ms; }
    button.more[aria-expanded="true"] svg { transform: rotate(-90deg); }
    .actions { display: flex; align-items: center; justify-content: flex-end; gap: 4px; flex-wrap: wrap; }
    .message { margin: 0 0 14px; padding: 10px 12px; border-radius: 8px; background: var(--tonal); color: var(--on-tonal); overflow-wrap: anywhere; }
    .message.error { background: var(--error-container); color: var(--on-error-container); }

    /* Live */
    .live { display: flex; align-items: center; gap: 10px; }
    .live h2 { margin: 0; font: 500 16px/24px "Google Sans", Roboto, Arial, sans-serif; }
    .live .time { margin-inline-start: auto; padding: 3px 10px; border-radius: 12px; background: var(--raised); font-variant-numeric: tabular-nums; }
    .dot { width: 10px; height: 10px; border-radius: 50%; background: var(--live); animation: blink 1.2s steps(2, start) infinite; }
    .progress { height: 4px; border-radius: 2px; background: var(--divider); overflow: hidden; }
    .progress > i { display: block; height: 100%; width: 0; background: var(--accent); transition: width 200ms linear; }
    .model-line.error { color: var(--error); }
    .sources { display: flex; flex-wrap: wrap; gap: 6px; }
    .source { display: inline-flex; align-items: center; gap: 6px; max-width: 100%; padding: 2px 10px 2px 8px; border-radius: 12px; background: var(--raised); font-size: 12px; line-height: 20px; }
    .source > i { width: 8px; height: 8px; border-radius: 50%; background: var(--outline); flex: none; }
    .source[data-talking="true"] > i { background: var(--live); }
    .source span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    @keyframes blink { to { opacity: .35; } }
    @media (prefers-reduced-motion: reduce) { .dot { animation: none; } }

    /* Transcript */
    .transcript { flex: 1; min-height: 120px; display: flex; flex-direction: column; border-top: 1px solid var(--divider); }
    .transcript-head { flex: none; display: flex; align-items: center; gap: 4px; padding: 8px 8px 4px 16px; }
    .transcript-head h3 { flex: 1; }
    .list { flex: 1; overflow: auto; padding: 4px 16px 16px; overscroll-behavior: contain; }
    .empty { display: flex; align-items: center; gap: 12px; padding: 16px; border: 1px dashed var(--divider); border-radius: 12px; color: var(--muted); }
    .entry { padding: 6px 0; }
    .entry.cont { padding-top: 0; }
    .meta { display: flex; align-items: baseline; gap: 8px; margin-bottom: 2px; }
    .who { font: 500 13px/18px "Google Sans", Roboto, Arial, sans-serif; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .entry.self .who { color: var(--accent); }
    .when { color: var(--muted); font-size: 11px; line-height: 16px; font-variant-numeric: tabular-nums; }
    .text { margin: 0; color: var(--text); overflow-wrap: anywhere; white-space: pre-wrap; user-select: text; }
    .entry:not(.final) .text { color: var(--muted); font-style: italic; }
  `;
  const PT = /^pt(?:-|$)/i.test(document.documentElement.lang || navigator.language);
  const tr = (en, pt) => (PT ? pt : en);
  const loc = (value) => (value && typeof value === 'object' ? (PT ? value.pt : value.en) || value.en || '' : String(value || ''));
  const ERRORS = {
    'no-call': tr('Join the call first, then start transcribing.', 'Entre na chamada antes de começar a transcrever.'),
    unsupported: tr('This tab can’t read the call’s audio. Update Chrome and reload Meet.', 'Esta aba não consegue ler o áudio da chamada. Atualize o Chrome e recarregue o Meet.'),
    busy: tr('A transcription is already running.', 'Já existe uma transcrição em andamento.'),
    load: tr('The transcription could not load. Reload the Meet tab and try again.', 'A transcrição não carregou. Recarregue a aba do Meet e tente de novo.'),
    engine: tr('The transcription engine did not answer. Reload the Meet tab and try again.', 'O motor de transcrição não respondeu. Recarregue a aba do Meet e tente de novo.'),
    timeout: tr('The transcription did not answer. Reload the Meet tab and try again.', 'A transcrição não respondeu. Recarregue a aba do Meet e tente de novo.'),
    failed: tr('The transcription could not start.', 'Não foi possível iniciar a transcrição.'),
  };
  const ENDED = {
    'call-ended': tr('Transcription stopped: you left the call.', 'Transcrição parada: você saiu da chamada.'),
  };
  const LANGUAGE_NAMES = {
    auto: tr('Detect automatically', 'Detectar automaticamente'),
    portuguese: tr('Portuguese', 'Português'), english: tr('English', 'Inglês'), spanish: tr('Spanish', 'Espanhol'),
  };

  function el(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (value === undefined || value === false || value === null) continue;
      if (key === 'class') node.className = value;
      else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value === true ? '' : value);
    }
    node.append(...children.filter((c) => c != null && c !== false));
    return node;
  }
  function icon(name, path = PATHS[name] || name) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg'); svg.setAttribute('viewBox', '0 -960 960 960'); svg.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS(ns, 'path'); p.setAttribute('d', path); svg.append(p);
    return svg;
  }
  const clock = (seconds) => {
    const s = Math.max(0, Math.floor(seconds)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
    return `${h ? `${h}:` : ''}${String(m).padStart(h ? 2 : 1, '0')}:${String(s % 60).padStart(2, '0')}`;
  };
  const hhmm = (ms) => new Date(ms).toLocaleTimeString(PT ? 'pt-BR' : 'en', { hour: '2-digit', minute: '2-digit' });
  const megabytes = (bytes) => `${Math.round(bytes / 1e6)} MB`;

  function start({ ui, recorder, meeting = () => '' }) {
    const extensionOrigin = new URL(chrome.runtime.getURL('')).origin;
    let providers = null, entries = [], status = { state: 'idle', model: { state: 'none' } };
    let settings = { provider: 'whisper-local', model: null, language: PT ? 'portuguese' : 'auto', mic: true };
    let busy = false, message = null, showSettings = false, confirmClear = false;
    void chrome.storage.local.get(STORE).then((stored) => {
      if (stored?.[STORE] && typeof stored[STORE] === 'object') { settings = { ...settings, ...stored[STORE] }; render(); }
    }).catch(() => {});
    const saveSettings = () => { void chrome.storage.local.set({ [STORE]: settings }).catch(() => {}); };
    // The settings page changes the same preferences: follow them (a running transcription keeps
    // its model and language until it is started again).
    const onSettingsChange = (changes, area) => {
      const next = area === 'local' ? changes[STORE]?.newValue : null;
      if (!next || typeof next !== 'object') return;
      settings = { ...settings, ...next };
      render();
    };
    chrome.storage.onChanged.addListener(onSettingsChange);

    // ---- The engine (hidden iframe, outside every window) ----
    let engine = null, control = null, engineReady = null, resolveReady = null;
    const statusWaiters = new Set();
    // Other parts of the extension (the captions, meet-captions.js) follow the transcript live.
    const listeners = new Set();
    const notify = (change) => { for (const fn of listeners) { try { fn(change); } catch (error) { console.warn('[Meet Enhancer] transcript listener', error); } } };
    function ensureEngine() {
      if (engine?.isConnected) return engineReady;
      control?.close(); control = null;
      engineReady = new Promise((resolve) => { resolveReady = resolve; });
      engine = el('iframe', {
        id: 'meet-enhancer-transcription-engine', title: 'Meet Enhancer transcription', 'aria-hidden': 'true', tabindex: '-1',
        style: 'position:fixed;left:-10px;top:-10px;width:1px;height:1px;border:0;opacity:0;pointer-events:none',
      });
      engine.addEventListener('load', connectEngine);
      engine.src = chrome.runtime.getURL(`transcribe/engine.html?meeting=${encodeURIComponent(meeting() || 'default')}`);
      (document.body || document.documentElement).append(engine);
      return engineReady;
    }
    function connectEngine() {
      const channel = new MessageChannel();
      control?.close();
      control = channel.port1;
      control.onmessage = ({ data }) => onEngine(data);
      engine.contentWindow.postMessage({ __meetEnhancerStt: 'control' }, extensionOrigin, [channel.port2]);
    }
    function toEngine(message) { try { control?.postMessage(message); } catch {} }
    function onEngine(data) {
      if (data?.t === 'snapshot') {
        providers = data.providers;
        entries = Array.isArray(data.entries) ? data.entries : [];
        setStatus(data.status);
        render();
        renderTranscript();
        resolveReady?.(); resolveReady = null;
        notify({ t: 'snapshot' });
      } else if (data?.t === 'status') {
        setStatus(data.status);
      } else if (data?.t === 'entry' && data.entry) {
        const i = entries.findIndex((e) => e.id === data.entry.id);
        if (i >= 0) entries[i] = data.entry;
        else {
          let at = entries.length;
          while (at > 0 && entries[at - 1].start > data.entry.start) at--;
          entries.splice(at, 0, data.entry);
        }
        renderTranscript();
        notify({ t: 'entry', entry: data.entry });
      } else if (data?.t === 'remove') {
        entries = entries.filter((e) => e.id !== data.id);
        renderTranscript();
        notify({ t: 'remove', id: data.id });
      }
    }
    function setStatus(next) {
      if (!next) return;
      const was = status;
      status = next;
      for (const waiter of statusWaiters) waiter();
      if (was.state !== 'idle' && next.state === 'idle' && next.reason && ENDED[next.reason]) message = { text: ENDED[next.reason] };
      if (was.state !== next.state || was.model?.state !== next.model?.state || was.model?.phase !== next.model?.phase) render();
      else update();
      notify({ t: 'status', was });
    }
    function waitForStatus(test, timeout = 5000) {
      if (test(status)) return Promise.resolve(true);
      return new Promise((resolve) => {
        const done = (ok) => { statusWaiters.delete(check); clearTimeout(timer); resolve(ok); };
        const check = () => { if (test(status)) done(true); };
        const timer = setTimeout(() => done(false), timeout);
        statusWaiters.add(check);
      });
    }

    // ---- Meet's page (meet-transcriber.js) ----
    let seq = 0;
    const pending = new Map();
    function onPageMessage(event) {
      const d = event.data;
      if (event.source !== window || d?.[TAG] !== 'event') return;
      if (d.type === 'reply') { pending.get(d.id)?.(d); pending.delete(d.id); }
    }
    addEventListener('message', onPageMessage);
    function command(cmd, extra = {}, transfer = [], timeout = 10000) {
      const id = `${Date.now()}-${++seq}`;
      return new Promise((resolve) => {
        pending.set(id, resolve);
        window.postMessage({ [TAG]: 'command', cmd, id, ...extra }, location.origin, transfer);
        setTimeout(() => { if (pending.delete(id)) resolve({ ok: false, error: 'timeout' }); }, timeout);
      });
    }
    let loaded = null;
    function load() {
      loaded ??= chrome.runtime.sendMessage({ type: 'MEET_TRANSCRIBER_LOAD' }).then((r) => { if (!r?.ok) throw new Error('load'); }).catch((error) => { loaded = null; throw error; });
      return loaded;
    }

    // Resolves true once the transcription runs (or was already running).
    async function startTranscription() {
      if (status.state !== 'idle') return true;
      if (busy) return waitForStatus((s) => s.state !== 'idle', 15000);
      busy = true; message = null; render();
      try {
        const ready = await Promise.race([ensureEngine().then(() => true), new Promise((r) => setTimeout(() => r(false), 8000))]);
        if (!ready || !control) { message = { text: ERRORS.engine, error: true }; return false; }
        toEngine({ t: 'start', config: { provider: settings.provider, model: settings.model, language: settings.language } });
        if (!await waitForStatus((s) => s.state !== 'idle')) { message = { text: ERRORS.engine, error: true }; return false; }
        try { await load(); } catch { message = { text: ERRORS.load, error: true }; toEngine({ t: 'abort' }); return false; }
        const channel = new MessageChannel();
        engine.contentWindow.postMessage({ __meetEnhancerStt: 'audio' }, extensionOrigin, [channel.port2]);
        // The name Meet shows for this tab (meet-identity.js), else the stored account name.
        const { meetAccountName: stored = '' } = await chrome.storage.local.get('meetAccountName').catch(() => ({}));
        const selfName = globalThis.MeetIdentity?.current?.selfName() || stored;
        const selectors = { participant: MeetMap.SEL.participant, speaking: MeetMap.SEL.speaking, selfTileIcons: MeetMap.SEL.selfTileIcons, participantName: MeetMap.SEL.participantName };
        const r = await command('start', { options: { selectors, mic: !!settings.mic, selfName } }, [channel.port1]);
        if (!r.ok) { message = { text: ERRORS[r.error] || ERRORS.failed, error: true }; toEngine({ t: 'abort' }); return false; }
        return waitForStatus((s) => s.state !== 'idle');
      } finally { busy = false; render(); }
    }
    async function stopTranscription() {
      if (busy) return;
      busy = true; render();
      // The page's audio stops (the engine sees its port end) and the engine finishes its queue.
      await command('stop', {}, [], 3000);
      toEngine({ t: 'stop' });
      busy = false; render();
    }

    // ---- Transcript actions ----
    const nameOf = (entry) => entry.speaker || (entry.self ? tr('You', 'Você') : tr('Participant', 'Participante'));
    function asText() {
      return entries.filter((e) => e.final).map((e) => `[${hhmm(e.start)}] ${nameOf(e)}: ${e.text}`).join('\n');
    }
    async function copyAll() {
      try { await navigator.clipboard.writeText(asText()); message = { text: tr('Transcript copied.', 'Transcrição copiada.') }; }
      catch { message = { text: tr('The transcript could not be copied.', 'Não foi possível copiar a transcrição.'), error: true }; }
      render();
    }
    function download() {
      const blob = new Blob([asText() + '\n'], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const day = new Date().toISOString().slice(0, 10);
      el('a', { href: url, download: `${tr('Transcript', 'Transcrição')} ${day}${meeting() ? ` ${meeting()}` : ''}.txt` }).click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    }
    function clearAll() {
      if (!confirmClear) {
        confirmClear = true; renderTranscriptHead();
        setTimeout(() => { if (confirmClear) { confirmClear = false; renderTranscriptHead(); } }, 4000);
        return;
      }
      confirmClear = false;
      toEngine({ t: 'clear' });
    }

    // ---- View ----
    const host = el('div', { style: 'display:block;height:100%' });
    const shadow = host.attachShadow({ mode: 'open' });
    const top = el('div', { class: 'top' });
    const head = el('div', { class: 'transcript-head' });
    const list = el('div', { class: 'list', role: 'log', 'aria-live': 'polite', 'aria-label': tr('Transcript', 'Transcrição') });
    shadow.append(el('style', {}, CSS), el('div', { class: 'root' }, top, el('section', { class: 'transcript' }, head, list)));
    let timeNode = null, progressNode = null, modelLine = null, queueLine = null, sourcesNode = null;

    // One of Meeting tools: back arrow to the tools list and close, like Meet's Timer.
    const win = ui.create({ id: 'meet-enhancer-transcribe', label: tr('Transcribe', 'Transcrever'), title: tr('Transcribe', 'Transcrever'), content: host, mode: 'docked', launcher: false, toolbar: false, iconPath: ICON,
      backLabel: tr('Back', 'Voltar'), onBack: () => { if (win.getMode() !== 'docked') win.minimize(); MeetMap.toolsButton()?.click(); } });
    win.body.style.padding = '0';
    // The engine loads with the window: it brings the providers and the meeting's saved transcript.
    win.on('open', () => { void ensureEngine(); });
    const toolSubtitle = tr('Transcribe with Meet Enhancer', 'Transcrever com o Meet Enhancer');
    const entry = recorder.addTool({ iconPath: ICON, glyph: 'speech_to_text', title: tr('Transcribe', 'Transcrever'), subtitle: toolSubtitle, window: win, native: 'transcribe' });

    const providerInfo = () => providers?.find((p) => p.id === settings.provider) || providers?.find((p) => p.available) || null;
    const modelInfo = (provider = providerInfo()) => provider?.models.find((m) => m.id === settings.model) || provider?.models.find((m) => m.id === provider.defaultModel) || provider?.models[0] || null;

    function render() {
      timeNode = progressNode = modelLine = queueLine = sourcesNode = null;
      const parts = [el('p', { class: 'intro' }, tr('Transcribe this call live with a speech model. Let everyone know before you start.', 'Transcreva esta chamada ao vivo com um modelo de fala. Avise a todos antes de começar.'))];
      const active = status.state !== 'idle';
      parts.push(active ? liveCard() : setupCard());
      if (message) parts.push(el('div', { class: `message${message.error ? ' error' : ''}`, role: 'status' }, message.text));
      top.replaceChildren(...parts);
      renderTranscriptHead();
      update();
    }

    function setupCard() {
      if (!providers) {
        return el('section', { class: 'tool-card' }, el('p', {}, tr('Loading…', 'Carregando…')));
      }
      const provider = providerInfo(), model = modelInfo(provider);
      const summary = [provider?.name, model ? `${loc(model.name)} (${model.detail})` : null, LANGUAGE_NAMES[settings.language]].filter(Boolean).join(' · ');
      const more = el('button', {
        type: 'button', class: 'icon more', 'aria-expanded': String(showSettings), title: tr('Provider and model', 'Provedor e modelo'),
        'aria-label': tr('Change provider, model and language', 'Mudar provedor, modelo e idioma'),
        onclick: () => { showSettings = !showSettings; render(); },
      }, icon('chevron'));
      const mic = el('input', {
        type: 'checkbox', role: 'switch', checked: !!settings.mic, disabled: busy, 'aria-label': tr('Transcribe my microphone', 'Transcrever meu microfone'),
        onchange: () => { settings.mic = mic.checked; saveSettings(); },
      });
      return el('section', { class: 'tool-card' },
        el('h2', { class: 'card-heading-text' }, tr('New transcription', 'Nova transcrição')),
        el('div', { class: 'summary' }, icon('tune'), el('span', { class: 'grow' }, el('span', { class: 'label' }, tr('Model', 'Modelo')), el('span', { class: 'sub' }, summary)), more),
        showSettings ? settingsPanel(provider, model) : null,
        el('label', { class: 'option' }, icon('mic'),
          el('span', { class: 'grow' }, el('span', { class: 'label' }, tr('Transcribe my microphone', 'Transcrever meu microfone')),
            el('span', { class: 'sub' }, tr('Silent while you are muted in Meet', 'Fica em silêncio enquanto você está sem som no Meet'))),
          el('span', { class: 'switch' }, mic, el('span', { class: 'knob' }, icon('check')))),
        el('p', { class: 'note small' }, icon('info'), el('span', {}, provider?.local
          ? tr(`The first time, the model is downloaded once (${model ? megabytes(model.size) : ''}) and kept in this browser. Then nothing leaves this computer.`, `Na primeira vez, o modelo é baixado uma vez (${model ? megabytes(model.size) : ''}) e fica neste navegador. Depois, nada sai deste computador.`)
          : loc(provider?.detail))),
        el('div', { class: 'actions' },
          el('button', { type: 'button', class: 'filled start', disabled: busy || !provider?.available, onclick: startTranscription },
            busy ? tr('Starting…', 'Iniciando…') : tr('Start transcribing', 'Iniciar transcrição'))));
    }

    function settingsPanel(provider, model) {
      const radio = (name, value, checked, disabled, onchange, title, detail, tag) => {
        const input = el('input', { type: 'radio', name, value, checked, disabled: disabled || busy, onchange: () => { if (input.checked) onchange(); } });
        return el('label', { class: 'choice' }, input, el('span', { class: 'grow' },
          el('span', { class: 'choice-title' }, el('span', { class: 'label' }, title), tag ? el('span', { class: 'tag' }, tag) : null),
          detail ? el('span', { class: 'sub' }, detail) : null));
      };
      const language = el('select', { 'aria-label': tr('Language', 'Idioma'), disabled: busy, onchange: () => { settings.language = language.value; saveSettings(); render(); } },
        ...Object.entries(LANGUAGE_NAMES).map(([value, name]) => el('option', { value, selected: settings.language === value }, name)));
      return el('div', { class: 'settings' },
        el('fieldset', {}, el('legend', {}, tr('Provider', 'Provedor')),
          ...providers.map((p) => radio('stt-provider', p.id, p.id === provider?.id, !p.available,
            () => { settings.provider = p.id; settings.model = null; saveSettings(); render(); },
            p.name, loc(p.detail), p.available ? null : tr('Coming soon', 'Em breve')))),
        provider?.models.length ? el('fieldset', {}, el('legend', {}, tr('Model', 'Modelo')),
          ...provider.models.map((m) => radio('stt-model', m.id, m.id === model?.id, false,
            () => { settings.model = m.id; saveSettings(); render(); },
            loc(m.name), `${m.detail} · ${megabytes(m.size)}`))) : null,
        el('div', { class: 'row' }, el('span', { class: 'grow' }, el('span', { class: 'label' }, tr('Language', 'Idioma')),
          el('span', { class: 'sub' }, tr('Choosing it avoids wrong guesses', 'Escolher evita palpites errados'))), language));
    }

    function liveCard() {
      const finishing = status.state === 'finishing', starting = status.state === 'starting';
      timeNode = el('span', { class: 'time' }, '0:00');
      modelLine = el('p', { class: 'model-line small' });
      progressNode = el('div', { class: 'progress', hidden: true }, el('i'));
      queueLine = el('p', { class: 'small', hidden: true });
      sourcesNode = el('div', { class: 'sources' });
      return el('section', { class: 'tool-card' },
        el('div', { class: 'live' }, el('span', { class: 'dot', 'aria-hidden': 'true' }),
          el('h2', {}, finishing ? tr('Finishing…', 'Finalizando…') : starting ? tr('Starting…', 'Iniciando…') : tr('Transcribing', 'Transcrevendo')), timeNode),
        modelLine, progressNode, sourcesNode, queueLine,
        el('div', { class: 'actions' },
          el('button', { type: 'button', class: 'filled stop', disabled: busy || finishing, onclick: stopTranscription },
            finishing ? tr('Finishing the last sentences…', 'Terminando as últimas frases…') : tr('Stop transcribing', 'Parar transcrição'))));
    }

    // Live values without rebuilding the view.
    function update() {
      const running = status.state !== 'idle';
      const elapsed = running && status.startedAt ? (Date.now() - status.startedAt) / 1000 : 0;
      entry.setSubtitle(running ? `${tr('Transcribing', 'Transcrevendo')} · ${clock(elapsed)}` : toolSubtitle);
      if (!running) return;
      if (timeNode) timeNode.textContent = clock(elapsed);
      const m = status.model || {};
      const provider = providers?.find((p) => p.id === m.provider);
      const model = provider?.models.find((x) => x.id === m.model);
      if (modelLine) {
        modelLine.classList.toggle('error', m.state === 'error');
        let text = '';
        if (m.state === 'loading' && m.phase === 'warmup') text = tr('Preparing the model on this computer…', 'Preparando o modelo neste computador…');
        else if (m.state === 'loading' && m.total) text = tr(`Downloading the model · ${Math.floor(m.progress || 0)}% of ${megabytes(m.total)}`, `Baixando o modelo · ${Math.floor(m.progress || 0)}% de ${megabytes(m.total)}`);
        else if (m.state === 'loading') text = tr('Loading the model…', 'Carregando o modelo…');
        else if (m.state === 'ready') text = `${provider?.name || ''}${model ? ` ${model.detail}` : ''} · ${m.device === 'wasm' ? tr('CPU (slower)', 'CPU (mais lento)') : 'WebGPU'}`;
        else if (m.state === 'error') text = tr('The model could not load. The first use needs the internet to download it. Stop and try again.', 'O modelo não carregou. O primeiro uso precisa de internet para baixá-lo. Pare e tente de novo.');
        modelLine.textContent = text;
        if (m.state === 'error' && m.message) modelLine.title = m.message;
      }
      if (progressNode) {
        const show = m.state === 'loading' && !!m.total;
        progressNode.hidden = !show;
        if (show) progressNode.firstChild.style.width = `${Math.min(100, m.progress || 0)}%`;
      }
      if (queueLine) {
        const waiting = status.queue || 0;
        queueLine.hidden = !waiting && !status.dropped;
        queueLine.textContent = [
          waiting ? tr(`${waiting} ${waiting === 1 ? 'sentence' : 'sentences'} waiting for the model`, `${waiting} ${waiting === 1 ? 'trecho aguardando' : 'trechos aguardando'} o modelo`) : '',
          status.dropped ? tr(`${status.dropped} skipped`, `${status.dropped} descartados`) : '',
        ].filter(Boolean).join(' · ');
      }
      if (sourcesNode) {
        const items = (status.sources || []).map((s) => el('span', { class: 'source', 'data-talking': String(!!s.talking), title: s.kind === 'mic' ? tr('Your microphone', 'Seu microfone') : tr('Audio stream from the call', 'Fluxo de áudio da chamada') },
          el('i'), el('span', {}, s.name || (s.kind === 'mic' ? tr('You', 'Você') : tr('Participant', 'Participante')))));
        sourcesNode.replaceChildren(...(items.length ? items : [el('span', { class: 'small' }, tr('Waiting for someone to speak…', 'Esperando alguém falar…'))]));
      }
    }

    function renderTranscriptHead() {
      const hasText = entries.some((e) => e.final);
      head.replaceChildren(el('h3', {}, tr('Transcript', 'Transcrição')),
        el('button', { type: 'button', class: 'icon', title: tr('Copy', 'Copiar'), 'aria-label': tr('Copy the transcript', 'Copiar a transcrição'), disabled: !hasText, onclick: copyAll }, icon('copy')),
        el('button', { type: 'button', class: 'icon', title: tr('Download (.txt)', 'Baixar (.txt)'), 'aria-label': tr('Download the transcript', 'Baixar a transcrição'), disabled: !hasText, onclick: download }, icon('download')),
        confirmClear
          ? el('button', { type: 'button', class: 'danger', onclick: clearAll }, tr('Confirm clear', 'Confirmar limpeza'))
          : el('button', { type: 'button', class: 'icon', title: tr('Clear', 'Limpar'), 'aria-label': tr('Clear the transcript of this meeting', 'Limpar a transcrição desta reunião'), disabled: !hasText, onclick: clearAll }, icon('delete')));
    }

    function renderTranscript() {
      const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 48;
      if (!entries.length) {
        list.replaceChildren(el('div', { class: 'empty' }, icon(ICON), el('span', {}, tr('What is said in the call shows up here.', 'O que for falado na chamada aparece aqui.'))));
      } else {
        let previous = null;
        list.replaceChildren(...entries.map((e) => {
          const cont = previous && nameOf(previous) === nameOf(e) && e.start - previous.end < 60000;
          previous = e;
          return el('article', { class: `entry${e.final ? ' final' : ''}${e.self ? ' self' : ''}${cont ? ' cont' : ''}` },
            cont ? null : el('div', { class: 'meta' }, el('span', { class: 'who' }, nameOf(e)), el('span', { class: 'when' }, hhmm(e.start))),
            el('p', { class: 'text' }, e.text));
        }));
      }
      if (atBottom) list.scrollTop = list.scrollHeight;
      renderTranscriptHead();
    }

    render();
    renderTranscript();
    const clockTimer = setInterval(() => { if (status.state !== 'idle') update(); }, 1000);

    let stopped = false;
    return {
      window: win,
      /** The meeting's transcript, oldest first: { id, speaker, self, text, final, start, end }. */
      entries: () => entries,
      /** The engine's status: { state: 'idle' | 'starting' | 'running' | 'finishing', model, ... }. */
      status: () => status,
      running: () => status.state === 'starting' || status.state === 'running',
      /** Starts with the saved settings, as the window's Start button does. Resolves true when it runs. */
      start: () => startTranscription(),
      /** fn({ t: 'entry', entry } | { t: 'remove', id } | { t: 'snapshot' } | { t: 'status', was }); returns unsubscribe. */
      subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
      stop() {
        if (stopped) return;
        stopped = true;
        listeners.clear();
        chrome.storage.onChanged.removeListener(onSettingsChange);
        clearInterval(clockTimer);
        removeEventListener('message', onPageMessage);
        // The page's audio stops with its port; the engine goes with its iframe.
        void command('stop', {}, [], 1000);
        control?.close();
        engine?.remove();
        entry.remove();
        win.destroy();
      },
    };
  }

  globalThis.MeetTranscriptUI = { start };
})();
