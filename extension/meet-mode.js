/* How Meet Enhancer runs in a meeting, chosen on Meet's "Ready to join?" screen (and in the
   Encryption window and the settings popup). Saved in chrome.storage.local meetMode; the last
   choice is the next meeting's.

   - off:  nothing of the extension runs in the meeting (content.js starts nothing): plain Meet.
   - auto (default): the tools (Canvas, assistant, PDFs, transcription...) without the extra
     encryption of the call's audio, video and chat. People with the extension in the same meeting
     share the collaborative tools as they come and go; the room between them is always encrypted.
   - full: everything, with the call's audio, video and chat encrypted end to end. Meant for
     meetings where everyone has the extension: the others hear noise, see a broken picture and
     read codes, and Meet Enhancer says so instead of lowering the protection.

   The encryption switches (meetE2eeAudio, meetE2eeVideo, meetE2eeChat, read by
   meet-e2ee-bridge.js and meet-chat-e2ee.js) follow the mode: on in full, off otherwise.

   Meet sets the call's connection up on the "Ready to join?" screen already, as the page loads
   (measured), and encryption can only be fitted to it then. So in auto and full the page is
   "armed" from the start (localStorage meetEnhancerE2eeArmed, read by meet-e2ee.js as the page
   loads): frames pass through untouched until full turns encryption on, which then works at once,
   even during a call. Off leaves Meet untouched. A choice on that screen that crosses this line
   (off <-> the others) reloads the screen, before joining.

     await MeetMode.get();  await MeetMode.set('full');  MeetMode.follow((mode) => …);
     MeetMode.selector()    // the selector, an element to place anywhere */
(() => {
  'use strict';
  const STORE = 'meetMode';
  const MODES = ['off', 'auto', 'full'];
  const DEFAULT = 'auto';
  const SWITCHES = ['meetE2eeAudio', 'meetE2eeVideo', 'meetE2eeChat'];
  const PT = /^pt(?:-|$)/i.test(document.documentElement.lang || navigator.language);
  const tr = (en, pt) => (PT ? pt : en);
  const valid = (mode) => (MODES.includes(mode) ? mode : DEFAULT);
  const switches = (mode) => Object.fromEntries(SWITCHES.map((name) => [name, mode === 'full']));

  async function get() {
    try { return valid((await chrome.storage.local.get(STORE))[STORE]); } catch { return DEFAULT; }
  }
  async function set(mode) {
    mode = valid(mode);
    await chrome.storage.local.set({ [STORE]: mode, ...switches(mode) });
  }
  // First use, or switches left from an older build: they follow the mode.
  const ready = (async () => {
    try {
      const stored = await chrome.storage.local.get([STORE, ...SWITCHES]);
      const mode = valid(stored[STORE]);
      const want = switches(mode);
      if (stored[STORE] !== mode || SWITCHES.some((name) => stored[name] !== want[name])) await chrome.storage.local.set({ [STORE]: mode, ...want });
      return mode;
    } catch { return DEFAULT; }
  })();
  const ARMED = 'meetEnhancerE2eeArmed'; // same name in meet-e2ee.js
  const armedNow = () => { try { return localStorage.getItem(ARMED) === 'on'; } catch { return false; } };
  // What meet-e2ee.js saw as this page loaded (this script runs later, before any change).
  const armedAtLoad = armedNow();
  let first = true;
  function arm(mode) {
    try { if (mode === 'off') localStorage.removeItem(ARMED); else localStorage.setItem(ARMED, 'on'); } catch {}
    const changed = !first && (mode !== 'off') !== armedAtLoad;
    first = false;
    // On the "Ready to join?" screen, before joining: the screen loads again with the new setup.
    if (changed && globalThis.MeetMap?.prejoin()) {
      // Seed the MAIN-world media script before it runs on the reloaded page.
      try {
        for (const flag of ['meetEnhancerE2eeAudio', 'meetEnhancerE2eeVideo']) {
          if (mode === 'full') localStorage.setItem(flag, 'on'); else localStorage.removeItem(flag);
        }
      } catch {}
      location.reload();
    }
  }
  void ready.then(arm);

  const listeners = new Set();
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !(STORE in changes)) return;
    const mode = valid(changes[STORE].newValue);
    arm(mode);
    for (const fn of [...listeners]) { try { fn(mode); } catch (error) { console.error(error); } }
  });
  /** Calls fn with the mode now and on every change; returns a function that stops it. */
  function follow(fn) {
    let alive = true;
    void ready.then((mode) => { if (alive) fn(mode); });
    listeners.add(fn);
    return () => { alive = false; listeners.delete(fn); };
  }

  // ---------- The selector ----------
  const ICONS = {
    off: 'M440-440v-400h80v400h-80Zm40 320q-74 0-139.5-28.5T226-226q-49-49-77.5-114.5T120-480q0-80 33-151t93-123l56 56q-48 40-75 97t-27 121q0 116 82 198t198 82q117 0 198.5-82T760-480q0-64-26.5-121T658-698l56-56q60 52 93 123t33 151q0 74-28.5 139.5t-77 114.5q-48.5 49-114 77.5T480-120Z',
    auto: 'M40-160v-112q0-34 17.5-62.5T104-378q62-31 126-46.5T360-440q66 0 130 15.5T616-378q29 15 46.5 43.5T680-272v112H40Zm720 0v-120q0-44-24.5-84.5T666-434q51 6 96 20.5t84 35.5q36 20 55 44.5t19 53.5v120H760ZM360-480q-66 0-113-47t-47-113q0-66 47-113t113-47q66 0 113 47t47 113q0 66-47 113t-113 47Zm400-160q0 66-47 113t-113 47q-11 0-28-2.5t-28-5.5q27-32 41.5-71t14.5-81q0-42-14.5-81T544-792q14-5 28-6.5t28-1.5q66 0 113 47t47 113ZM120-240h480v-32q0-11-5.5-20T580-306q-54-27-109-40.5T360-360q-56 0-111 13.5T140-306q-9 5-14.5 14t-5.5 20v32Zm240-320q33 0 56.5-23.5T440-640q0-33-23.5-56.5T360-720q-33 0-56.5 23.5T280-640q0 33 23.5 56.5T360-560Zm0 320Zm0-400Z',
    full: 'M240-80q-33 0-56.5-23.5T160-160v-400q0-33 23.5-56.5T240-640h40v-80q0-83 58.5-141.5T480-920q83 0 141.5 58.5T680-720v80h40q33 0 56.5 23.5T800-560v400q0 33-23.5 56.5T720-80H240Zm0-80h480v-400H240v400Zm240-120q33 0 56.5-23.5T560-360q0-33-23.5-56.5T480-440q-33 0-56.5 23.5T400-360q0 33 23.5 56.5T480-280ZM360-640h240v-80q0-50-35-85t-85-35q-50 0-85 35t-35 85v80ZM240-160v-400 400Z',
  };
  const COPY = {
    off: { label: tr('Off', 'Desligado'), text: tr('Meet Enhancer stays off in this meeting: a regular Google Meet meeting.', 'O Meet Enhancer fica desligado nesta reunião: uma reunião comum do Google Meet.') },
    auto: { label: tr('Automatic', 'Automático'), text: tr('Canvas, assistant and PDFs for you. People who also have Meet Enhancer work with you; the others do not see these tools. No extra encryption.', 'Canvas, assistente e PDFs para você. Quem também tem o Meet Enhancer colabora junto; os outros não veem esses recursos. Sem criptografia adicional.') },
    full: { label: tr('Full', 'Completo'), text: tr('Everything on, with the audio, video and chat encrypted end to end. Everyone needs Meet Enhancer: anyone without it hears noise and sees a broken picture.', 'Tudo ligado, com áudio, vídeo e chat criptografados de ponta a ponta. Todos precisam ter o Meet Enhancer: quem não tiver ouve ruído e vê a imagem quebrada.') },
  };
  const CSS = `
    :host { all: initial; display: block; color-scheme: light dark; }
    * { box-sizing: border-box; }
    .box {
      --text: var(--gm3-sys-color-on-surface, #1f1f1f);
      --muted: var(--gm3-sys-color-on-surface-variant, #444746);
      --line: var(--gm3-sys-color-outline-variant, #c4c7c5);
      --pick: var(--gm3-sys-color-secondary-container, #c2e7ff);
      --on-pick: var(--gm3-sys-color-on-secondary-container, #001d35);
      --focus: var(--gm3-sys-color-primary, #0b57d0);
      display: flex; flex-direction: column; gap: 8px; width: 100%; max-width: 360px; margin: 0 auto;
      color: var(--text); font: 400 14px/20px "Google Sans Text", "Google Sans", Roboto, Arial, sans-serif;
    }
    .head { display: flex; align-items: center; justify-content: center; gap: 6px; color: var(--muted); font: 500 12px/16px "Google Sans", Roboto, Arial, sans-serif; letter-spacing: .1px; }
    .seg { display: grid; grid-template-columns: repeat(3, 1fr); border: 1px solid var(--line); border-radius: 20px; overflow: hidden; }
    button {
      all: unset; display: flex; align-items: center; justify-content: center; gap: 6px; height: 36px; padding: 0 8px;
      color: var(--text); font: 500 13px/20px "Google Sans", Roboto, Arial, sans-serif; cursor: pointer; white-space: nowrap;
    }
    button + button { border-left: 1px solid var(--line); }
    button:hover { background: color-mix(in srgb, var(--text) 8%, transparent); }
    button:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; border-radius: 18px; }
    button[aria-checked="true"] { background: var(--pick); color: var(--on-pick); }
    svg { width: 18px; height: 18px; fill: currentColor; flex: none; }
    .head svg { width: 14px; height: 14px; }
    .text { margin: 0; color: var(--muted); font-size: 12px; line-height: 17px; text-align: center; min-height: 34px; }
  `;
  function icon(path) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg'); svg.setAttribute('viewBox', '0 -960 960 960'); svg.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS(ns, 'path'); p.setAttribute('d', path); svg.append(p);
    return svg;
  }
  function el(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (key === 'class') node.className = value;
      else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value);
    }
    node.append(...children);
    return node;
  }
  /** The selector: a host element with its own Shadow DOM, kept in sync with the saved mode. */
  function selector({ heading = true } = {}) {
    const host = el('div', { 'data-meet-enhancer-mode': '' });
    const shadow = host.attachShadow({ mode: 'open' });
    const text = el('p', { class: 'text', 'aria-live': 'polite' });
    const buttons = MODES.map((mode) => el('button', {
      type: 'button', role: 'radio', 'aria-checked': 'false', 'data-mode': mode, title: COPY[mode].text,
      onclick: () => { void set(mode); },
      onkeydown: (event) => {
        const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
        if (!step) return;
        event.preventDefault();
        const next = MODES[(MODES.indexOf(mode) + step + MODES.length) % MODES.length];
        void set(next).then(() => shadow.querySelector(`[data-mode="${next}"]`)?.focus());
      },
    }, icon(ICONS[mode]), COPY[mode].label));
    const box = el('div', { class: 'box' },
      ...(heading ? [el('div', { class: 'head', id: 'h' }, icon(ICONS.full), 'Meet Enhancer')] : []),
      el('div', { class: 'seg', role: 'radiogroup', 'aria-label': tr('How Meet Enhancer works in this meeting', 'Como o Meet Enhancer funciona nesta reunião') }, ...buttons),
      text);
    shadow.append(el('style', {}, CSS), box);
    const show = (mode) => {
      for (const b of buttons) {
        const on = b.dataset.mode === mode;
        b.setAttribute('aria-checked', String(on));
        b.tabIndex = on ? 0 : -1;
      }
      text.textContent = COPY[mode].text;
    };
    show(DEFAULT);
    host.stop = follow(show);
    return host;
  }

  // ---------- On Meet's "Ready to join?" screen ----------
  let placed = null, frame = 0;
  function place() {
    frame = 0;
    if (!chrome.runtime?.id) { observer.disconnect(); placed?.remove(); return; } // extension reloaded
    const screen = globalThis.MeetMap?.prejoin();
    if (!screen?.column) { if (placed?.isConnected) placed.remove(); return; }
    placed ??= Object.assign(selector(), { style: 'display:block;margin:16px auto 0;width:100%;max-width:360px' });
    if (placed.parentElement !== screen.column || screen.column.lastElementChild !== placed) screen.column.append(placed);
  }
  const observer = new MutationObserver(() => { if (!frame) frame = requestAnimationFrame(place); });
  observer.observe(document.documentElement, { childList: true, subtree: true });
  place();

  globalThis.MeetMode = { get, set, follow, selector, label: (mode) => COPY[valid(mode)].label, MODES };
})();
