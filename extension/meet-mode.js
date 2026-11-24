/* Two different things live here:

   The start mode, saved by the settings popup (preference()): how a meeting starts.
   - off:  nothing of the extension runs in the meeting (content.js starts nothing): plain Meet.
   - auto (default): every feature, the call starting without encryption, so someone without the
     extension never hears it glitch. When the first participant met has the extension too, the
     call encrypts itself (meet-full-offer.js). (Older builds saved 'full' or 'strict': now auto.)

   The call's encryption state (get(), follow(), setForCall()): 'off' (start mode off), 'auto'
   (not encrypted) or 'full' (audio, video and chat encrypted). It starts unencrypted and then is
   one state shared by everyone in the call with the extension (meet-call-mode.js): a
   change by one reaches all, and encryption turns off for everyone when someone without the
   extension joins. A reload keeps it (sessionStorage). The prejoin
   checkbox and the Encryption window change only the current meeting in this tab.

   The saved encryption switches follow the default mode for compatibility with older builds.
   During the call, audio, video and chat follow the effective mode of this tab.

   Meet sets the call's connection up on the "Ready to join?" screen already, as the page loads
   (measured), and encryption can only be fitted to it then. So in auto the page is
   "armed" from the start (localStorage meetEnhancerE2eeArmed, read by meet-e2ee.js as the page
   loads): frames pass through untouched until the call turns encryption on, which then works at
   once. Off leaves Meet untouched. A choice on that screen that crosses this line
   (off <-> the others) reloads the screen, before joining.

     await MeetMode.get();  await MeetMode.preference();  await MeetMode.setForCall('full');
     MeetMode.follow((mode) => …); */
(() => {
  'use strict';
  const STORE = 'meetMode';
  const MODES = ['off', 'auto'];            // start modes
  const STATES = ['off', 'auto', 'full'];   // the call's encryption state
  const DEFAULT = 'auto';
  const ARMED = 'meetEnhancerE2eeArmed';
  const SWITCHES = ['meetE2eeAudio', 'meetE2eeVideo', 'meetE2eeChat'];
  const MEDIA_FLAGS = ['meetEnhancerE2eeAudio', 'meetEnhancerE2eeVideo'];
  const CALL_MODE = 'meetEnhancerCallMode'; // read by meet-e2ee.js at document start
  const PT = /^pt(?:-|$)/i.test(document.documentElement.lang || navigator.language);
  const tr = (en, pt) => (PT ? pt : en);
  const valid = (mode) => (MODES.includes(mode) ? mode : DEFAULT);
  const switches = () => Object.fromEntries(SWITCHES.map((name) => [name, false]));
  let callMode, joined = false, leaving = false, trackedCall = location.pathname;
  function readCallMode() {
    try {
      const stored = JSON.parse(sessionStorage.getItem(CALL_MODE));
      return stored?.path === location.pathname && STATES.includes(stored.mode) ? stored : null;
    } catch { return null; }
  }
  callMode = readCallMode();
  if (!callMode) rememberCall(null);
  // The call's state: what this call settled on, else the start mode (off, or auto: unencrypted).
  const effective = (mode) => callMode?.path === location.pathname ? callMode.mode : mode;

  function rememberCall(mode) {
    callMode = mode ? { path: location.pathname, mode } : null;
    try {
      if (callMode) sessionStorage.setItem(CALL_MODE, JSON.stringify(callMode));
      else sessionStorage.removeItem(CALL_MODE);
    } catch {}
  }

  async function get() { return effective(savedMode ?? await ready); }
  async function preference() { return savedMode ?? await ready; }
  async function setForCall(mode) {
    if (!STATES.includes(mode)) return;
    const current = await get();
    if (current === mode) return;
    rememberCall(mode);
    publish();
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
  function armedOnReload() {
    const override = readCallMode();
    if (override) return override.mode !== 'off';
    try { return localStorage.getItem(ARMED) === 'on' || MEDIA_FLAGS.some((flag) => localStorage.getItem(flag) === 'on'); } catch { return false; }
  }
  const armedAtLoad = armedOnReload();
  let reloading = false;
  function reloadIfNeeded(mode, prejoin) {
    const armed = mode !== 'off';
    if (reloading || armed === armedAtLoad || armed !== armedOnReload() || !prejoin()) return;
    reloading = true;
    location.reload();
  }
  // Armed unless Off; never encrypting as the page loads (older builds set the media flags).
  function saveMediaDefaults(mode) {
    try {
      if (mode === 'off') localStorage.removeItem(ARMED); else localStorage.setItem(ARMED, 'on');
      for (const flag of MEDIA_FLAGS) localStorage.removeItem(flag);
    } catch {}
  }

  let savedMode, announced;
  const listeners = new Set();
  function publish() {
    const mode = effective(savedMode);
    if (mode === announced) return;
    announced = mode;
    reloadIfNeeded(mode, MeetMap.prejoin);
    for (const fn of [...listeners]) { try { fn(mode); } catch (error) { console.error(error); } }
  }
  function applyPreference(mode) {
    if (savedMode !== mode) {
      savedMode = mode;
      saveMediaDefaults(mode);
    }
    publish();
  }
  void ready.then((mode) => {
    if (savedMode === undefined) applyPreference(mode);
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !(STORE in changes)) return;
    applyPreference(valid(changes[STORE].newValue));
  });
  /** Calls fn with the mode now and on every change; returns a function that stops it. */
  function follow(fn) {
    let delivered = false;
    const listener = (mode) => { delivered = true; fn(mode); };
    listeners.add(listener);
    void ready.then(() => { if (!delivered && listeners.has(listener)) listener(effective(savedMode)); });
    return () => listeners.delete(listener);
  }

  function trackCall(inCall) {
    const call = location.pathname;
    if (trackedCall !== call || (callMode && callMode.path !== call) || (joined && !inCall && (leaving || MeetMap.prejoin()))) {
      trackedCall = call;
      joined = leaving = false;
      rememberCall(null);
      publish();
    }
    if (inCall) joined = true;
  }
  document.addEventListener('click', (event) => {
    if (!callMode || !event.target.closest?.(MeetMap.SEL.leave)) return;
    leaving = true;
    // A reload after leaving should use the saved preference. Existing tracks stay protected
    // until the call view closes, even if Meet handles the click asynchronously.
    try { sessionStorage.removeItem(CALL_MODE); } catch {}
  }, true);

  // ---------- On Meet's "Ready to join?" screen ----------
  function disableCheckbox() {
    const host = document.createElement('div');
    host.setAttribute('data-meet-enhancer-prejoin', '');
    const shadow = host.attachShadow({ mode: 'open' });
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.disabled = true;
    input.addEventListener('change', () => {
      rememberCall(input.checked ? 'off' : savedMode === 'off' ? 'auto' : null);
      publish();
    });
    follow((mode) => { input.checked = mode === 'off'; input.disabled = false; });
    const style = document.createElement('style');
    style.textContent = `
      :host { all: initial; display: flex; justify-content: center; margin: 16px auto 0;
        color-scheme: var(--me-color-scheme, light dark); }
      label { display: inline-flex; align-items: center; gap: 8px; cursor: pointer;
        color: var(--gm3-sys-color-on-surface, CanvasText);
        font: 400 14px/20px "Google Sans Text", "Google Sans", Roboto, Arial, sans-serif; }
      input { flex: none; width: 16px; height: 16px; margin: 0; cursor: inherit;
        accent-color: var(--gm3-sys-color-primary, #0b57d0); }
    `;
    const label = document.createElement('label');
    label.append(input, tr('Turn off Meet Enhancer for this meeting', 'Desativar o Meet Enhancer nesta reunião'));
    shadow.append(style, label);
    return host;
  }

  let placed = null, frame = 0;
  function place() {
    frame = 0;
    if (!chrome.runtime?.id) { observer.disconnect(); placed?.remove(); return; } // extension reloaded
    const screen = globalThis.MeetMap?.prejoin();
    trackCall(!!MeetMap.leave?.());
    if (!screen?.column) { if (placed?.isConnected) placed.remove(); return; }
    if (announced !== undefined) reloadIfNeeded(announced, () => screen);
    placed ??= disableCheckbox();
    if (placed.parentElement !== screen.column || screen.column.lastElementChild !== placed) screen.column.append(placed);
  }
  const schedule = () => { if (!frame) frame = requestAnimationFrame(place); };
  const observer = new MutationObserver(schedule);
  observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'aria-hidden'] });
  window.addEventListener('popstate', schedule);
  place();

  globalThis.MeetMode = { get, preference, setForCall, follow, trackCall };
})();
