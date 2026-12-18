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
      --selected: color-mix(in srgb, var(--accent) 10%, transparent);
    }
    *, *::before, *::after { box-sizing: border-box; }
    [hidden] { display: none !important; }
    .root {
      height: 100%;
      overflow: auto;
      scrollbar-width: none;
      padding: 0 16px 16px;
      color: var(--text);
      font: 400 14px/20px "Google Sans Text", Roboto, Arial, sans-serif;
    }
    .root::-webkit-scrollbar { display: none; }
    /* Laid out like Meet's Timer (measured 2026-11-22): an intro line inset 16 px, then cards with a
       1 px outline-variant border, 12 px radius and 16 px padding, 14 px apart. */
    .intro { margin: 0; padding: 16px; color: var(--text); font: 400 14px/20px "Google Sans", Roboto, Arial, sans-serif; }
    section { margin: 0 0 14px; }
    .tool-card { display: flex; flex-direction: column; gap: 12px; padding: 16px; border: 1px solid var(--divider); border-radius: 12px; }
    .card-heading-text { margin: 0; color: var(--text); font: 500 14px/20px "Google Sans", Roboto, Arial, sans-serif; }
    h2 { margin: 0; font: 400 20px/26px "Google Sans", Roboto, Arial, sans-serif; }
    h3 { margin: 0; font: 500 15px/22px "Google Sans", Roboto, Arial, sans-serif; }
    p { margin: 0; color: var(--muted); }
    .caption { margin-top: 4px; }
    .small, .sub { color: var(--muted); font-size: 12px; line-height: 17px; }
    .sub { display: block; margin-top: 2px; }
    svg { flex: none; width: 20px; height: 20px; fill: currentColor; }
    .grow { flex: 1; min-width: 0; }
    .head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
    .label { font-weight: 500; }

    /* Capture setup */
    .providers { margin: 0; padding: 0; border: 0; min-width: 0; }
    .providers legend { padding: 0 0 4px; color: var(--muted); font: 400 12px/16px "Google Sans", Roboto, Arial, sans-serif; }
    .provider {
      display: flex;
      align-items: center;
      gap: 12px;
      margin: 0 -8px;
      padding: 8px;
      border-radius: 8px;
      cursor: pointer;
    }
    .provider:hover:not(:has(input:disabled)), .option:hover:not(:has(input:disabled)) { background: var(--hover); }
    .provider:has(input:focus-visible) { outline: 2px solid var(--accent); outline-offset: -2px; }
    .provider:has(input:disabled), .option:has(input:disabled) { cursor: default; opacity: .64; }
    .provider input { width: 20px; height: 20px; margin: 0 2px; flex: none; accent-color: var(--accent); }
    .provider-title { display: flex; align-items: center; flex-wrap: wrap; column-gap: 8px; }
    .experimental { color: var(--accent); font-size: 11px; line-height: 16px; }

    .option {
      display: flex;
      align-items: center;
      gap: 12px;
      margin: 0 -8px;
      padding: 8px;
      border-radius: 8px;
      cursor: pointer;
    }
    .option > svg { color: var(--muted); }
    .switch { position: relative; flex: none; width: 42px; height: 26px; }
    .switch input {
      appearance: none;
      position: absolute;
      inset: 0;
      margin: 0;
      border: 2px solid var(--outline);
      border-radius: 13px;
      background: var(--raised);
      cursor: inherit;
      transition: background-color 120ms, border-color 120ms;
    }
    .switch input:checked { border-color: var(--accent); background: var(--accent); }
    .switch input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    .switch .knob {
      position: absolute;
      top: 5px;
      left: 5px;
      width: 16px;
      height: 16px;
      display: grid;
      place-items: center;
      border-radius: 50%;
      background: var(--outline);
      pointer-events: none;
      transition: transform 120ms, background-color 120ms;
    }
    .switch .knob svg { width: 12px; height: 12px; opacity: 0; color: var(--accent); }
    .switch input:checked + .knob { transform: translateX(16px); background: var(--on-accent); }
    .switch input:checked + .knob svg { opacity: 1; }
    .note { display: flex; gap: 12px; margin: 0; color: var(--muted); }
    .note svg { width: 20px; height: 20px; color: var(--muted); }

    /* Actions */
    button {
      all: unset;
      box-sizing: border-box;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      min-height: 36px;
      padding: 4px 14px;
      border-radius: 20px;
      color: var(--accent);
      font: 500 14px/20px "Google Sans", Roboto, Arial, sans-serif;
      cursor: pointer;
    }
    button:enabled:hover { background: var(--hover); }
    button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    button:disabled { opacity: .48; cursor: default; }
    /* Meet's filled pill ("Iniciar" in the Timer): 40 px high, 24 px sides. */
    button.filled { min-height: 40px; padding: 0 24px; }
    button.primary svg { width: 18px; height: 18px; }
    button.start { background: var(--accent); color: var(--on-accent); }
    button.stop { background: var(--error); color: var(--on-error); }
    button.primary { min-width: 0; max-width: 100%; background: var(--tonal); color: var(--on-tonal); }
    button.start:enabled:hover { background: color-mix(in srgb, var(--accent) 90%, var(--on-accent)); }
    button.stop:enabled:hover { background: color-mix(in srgb, var(--error) 90%, var(--on-error)); }
    button.primary:enabled:hover { background: color-mix(in srgb, var(--tonal) 90%, var(--on-tonal)); }
    button.icon { width: 36px; padding: 0; color: var(--muted); }
    button.icon svg { width: 18px; height: 18px; }
    button.danger { color: var(--error); }
    button .button-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

    /* Save location and recordings */
    /* A row like Timer in Meet's tools list. */
    .location {
      display: flex;
      justify-content: flex-start;
      gap: 12px;
      width: 100%;
      min-height: 64px;
      padding: 8px 16px;
      border-radius: 32px;
      background: var(--raised);
      color: var(--text);
      font: inherit;
    }
    .location:enabled:hover { background: color-mix(in srgb, var(--raised), var(--text) 8%); }
    .location:disabled { opacity: 1; }
    .location > svg { color: var(--accent); }
    .location > svg:last-child { color: var(--muted); }
    .location .sub { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .history-section .head { margin: 4px 0 10px; }
    .history-actions, .actions { display: flex; align-items: center; justify-content: flex-end; gap: 4px; }
    .history-actions { flex: none; gap: 0; }
    .history-toggle svg { transform: rotate(90deg); }
    .history-toggle[aria-expanded="true"] svg { transform: rotate(-90deg); }
    .empty {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 16px;
      border: 1px solid var(--divider);
      border-radius: 12px;
      color: var(--muted);
    }
    .empty svg { color: var(--outline); }
    .card { padding: 16px 16px 10px; border: 1px solid var(--divider); border-radius: 12px; }
    .card + .card { margin-top: 8px; }
    .card-heading { display: flex; align-items: flex-start; gap: 10px; }
    .card-heading > svg { margin-top: 1px; color: var(--accent); }
    .card-title { margin: 0; color: var(--text); font-weight: 500; overflow-wrap: anywhere; }
    .badge { padding: 0 8px; border-radius: 10px; background: var(--tonal); color: var(--on-tonal); font-size: 11px; line-height: 20px; }
    .files { margin: 8px 0 10px; padding: 0; list-style: none; }
    .files li {
      display: grid;
      grid-template-columns: 18px minmax(0, 1fr) auto;
      align-items: center;
      gap: 8px;
      padding: 5px 0;
      color: var(--muted);
      font-size: 12px;
      line-height: 18px;
    }
    .files svg { width: 16px; height: 16px; }
    .file-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .file-size { font-variant-numeric: tabular-nums; }
    .actions { flex-wrap: wrap; }
    .message { margin: 0 0 14px; padding: 10px 12px; border-radius: 8px; background: var(--tonal); color: var(--on-tonal); overflow-wrap: anywhere; }
    .message.error { background: var(--error-container); color: var(--on-error-container); }

    /* Active recording */
    .live { display: flex; align-items: center; gap: 10px; }
    .live h2 { font: 500 16px/24px "Google Sans", Roboto, Arial, sans-serif; }
    .live .time {
      margin-inline-start: auto;
      padding: 3px 10px;
      border-radius: 12px;
      background: var(--raised);
      font-variant-numeric: tabular-nums;
    }
    .dot { width: 10px; height: 10px; border-radius: 50%; background: var(--error); animation: blink 1.2s steps(2, start) infinite; }
    .voices { display: grid; gap: 6px; margin: 10px 0 4px; }
    .voice {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 72px;
      align-items: center;
      gap: 10px;
      padding: 6px 10px;
      border-radius: 8px;
      background: var(--raised);
    }
    .voice[data-talking="true"] { box-shadow: inset 0 0 0 2px var(--me-81c995, #81c995); }
    .voice input { all: unset; box-sizing: border-box; width: 100%; height: 28px; padding: 0 6px; border-radius: 6px; font: inherit; color: inherit; }
    .voice input:hover { background: var(--hover); }
    .voice input:focus { background: var(--hover); outline: 1px solid var(--accent); }
    .voice .name { padding: 4px 6px; }
    .meter { height: 6px; border-radius: 3px; background: var(--divider); overflow: hidden; }
    .meter > i { display: block; height: 100%; width: 0; background: var(--me-81c995, #81c995); transition: width 120ms linear; }
    @keyframes blink { to { opacity: .35; } }
    @media (prefers-reduced-motion: reduce) {
      .dot { animation: none; }
      .meter > i, .switch input, .switch .knob { transition: none; }
    }
    @media (forced-colors: active) {
      .switch input { appearance: auto; }
      .switch .knob { display: none; }
    }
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
    audio: 'M160-360v-240h80v240h-80Zm140 120v-480h80v480h-80Zm140 120v-720h80v720h-80Zm140-120v-480h80v480h-80Zm140-120v-240h80v240h-80Z',
    file: 'M320-280h320v-80H320v80Zm0-160h320v-80H320v80Zm-80 360q-33 0-56.5-23.5T160-160v-640q0-33 23.5-56.5T240-880h320l240 240v480q0 33-23.5 56.5T720-80H240Zm280-520v-200H240v640h480v-440H520Z',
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
    :host {
      all: initial; display: flex; flex-direction: column; gap: 8px; flex: none; box-sizing: border-box; inline-size: 100%; margin: 4px 0 8px; padding: 0 16px;
      --accent: var(--gm3-sys-color-primary,var(--me-a8c7fa,#a8c7fa));
      --raised: var(--gm3-sys-color-surface-container-high,var(--me-282a2c,#282a2c));
      --text: var(--gm3-sys-color-on-surface,var(--me-e3e3e3,#e3e3e3));
      --muted: var(--gm3-sys-color-on-surface-variant,var(--me-c4c7c5,#c4c7c5));
      --capture-icon: #ffaba6;
      --interactive-icon: #d7b7ff;
    }
    button { all: unset; box-sizing: border-box; display: flex; align-items: center; gap: 12px; width: 100%; min-height: 48px;
      padding: 8px 12px; border-radius: 12px; cursor: pointer; color: var(--text);
      font: 500 14px/20px "Google Sans Text","Google Sans",Roboto,Arial,sans-serif; }
    button[hidden] { display: none; }
    /* Rows like Meet's own tools (e.g. Timer): a pill on the raised surface, a trailing chevron.
       Meet's surface tokens follow its theme, so light and dark both match the native rows. */
    .record, .tool { min-height: 64px; gap: 16px; padding: 8px 12px 8px 20px; border-radius: 32px; background: var(--raised); }
    .record:hover, .tool:hover { background: color-mix(in srgb, var(--text) 8%, var(--raised)); }
    .record:active, .tool:active { background: color-mix(in srgb, var(--text) 12%, var(--raised)); }
    :is(.record, [data-tool="transcribe"], [data-tool="radio_button_checked"], [data-tool="speech_to_text"]) {
      --tool-icon: var(--capture-icon);
    }
    :is([data-tool="timer"], [data-tool="polls"], [data-tool="poll"], [data-tool="qa"], [data-tool="contact_support"]) {
      --tool-icon: var(--interactive-icon);
    }
    .native-tools { display: contents; }
    .native-icon { flex: none; width: 24px; height: 24px; }
    img.native-icon { object-fit: contain; }
    .record .text, .tool .text { flex: 1; }
    .sub { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    svg.next, .glyph.next { fill: var(--text); color: var(--text); }
    :host(:dir(rtl)) .next { transform: scaleX(-1); }
    .toggle { margin-top: -4px; color: var(--muted); }
    .toggle:hover { background: color-mix(in srgb, var(--text) 8%, transparent); }
    button:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
    svg { flex: none; width: 22px; height: 22px; fill: var(--tool-icon, var(--accent)); }
    /* Meet's own icon font, as in its tools list (e.g. "poll"), when the page has loaded it. */
    .glyph { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; color: var(--tool-icon, var(--accent)); font: 400 24px/1 "Google Symbols"; font-feature-settings: "liga";
      -webkit-font-smoothing: antialiased; letter-spacing: normal; text-transform: none; white-space: nowrap; direction: ltr; overflow: hidden; }
    .tools-icon { width: 22px; height: 22px; flex: none; display: grid; place-items: center; }
    .tools-icon::before { content: ""; width: 4px; height: 4px; border-radius: 50%; background: currentColor;
      box-shadow: -6px -6px, 0 -6px, 6px -6px, -6px 0, 6px 0, -6px 6px, 0 6px, 6px 6px; }
    .chevron { width: 7px; height: 7px; flex: none; margin-inline-start: auto; margin-inline-end: 4px;
      border-inline-end: 2px solid; border-block-end: 2px solid; transform: translateY(-2px) rotate(45deg); }
    [aria-expanded="true"] .chevron { transform: translateY(2px) rotate(225deg); }
    .text { display: grid; min-width: 0; }
    .sub { color: var(--muted); font-size: 12px; line-height: 17px; font-weight: 400; }

    :host-context(html[data-meet-theme="light"]) {
      --raised: #f5f7fb;
      --row-outline: #e5eaf2;
      --capture-icon: #ad302d;
      --interactive-icon: #6842a5;

      & :is(.record, .tool) { --native-icon-color: var(--tool-icon, var(--accent));
        gap: 12px; padding-inline-start: 12px; border: 1px solid var(--row-outline); }
      & :is(.record, .tool):hover { background: #eaf1fd; border-color: #d9e5fa; }
      & :is(.record, .tool):active { background: #dfeafb; }
      & :is(.record, .tool) > :first-child { box-sizing: border-box; width: 36px; height: 36px; border-radius: 50%;
        background: color-mix(in srgb, var(--native-icon-color) 9%, #fff); }
      & :is(.record, .tool) > :is(svg, img):first-child { padding: 7px; }
      & :is(svg.next, .glyph.next) { fill: var(--muted); color: var(--muted); }
    }
  `;
  const CALL_MENU_CSS = `
    [data-meet-enhancer-unavailable-recording], [data-meet-enhancer-replaced-tool] { display: none !important; }
    meet-enhancer-record-option {
      display: flex; align-items: center; gap: 16px; box-sizing: border-box;
      min-height: 48px; padding: 8px 12px; border-radius: 4px; cursor: pointer;
      color: var(--gm3-sys-color-on-surface, var(--me-e3e3e3, #e3e3e3));
      font: 500 14px/20px "Google Sans Text", Roboto, Arial, sans-serif;
    }
    meet-enhancer-record-option:is(:hover, :focus-visible) {
      background: color-mix(in srgb, currentColor 8%, transparent);
    }
    meet-enhancer-record-option svg {
      flex: none; width: 24px; height: 24px;
      fill: var(--gm3-sys-color-on-surface-variant, var(--me-c4c7c5, #c4c7c5));
    }
  `;
  // Meet's language: Portuguese or English, like Meet's own tools.
  const PT = /^pt(?:-|$)/i.test(document.documentElement.lang || navigator.language);
  const tr = (en, pt) => (PT ? pt : en);
  const ERRORS = {
    cancelled: tr('Recording not started: the tab was not shared.', 'A gravação não começou: a aba não foi compartilhada.'),
    'no-call': tr('Join the call first, then start recording.', 'Entre na chamada antes de começar a gravar.'),
    unsupported: tr('This browser can’t encode the recording. Update Chrome and try again.', 'Este navegador não consegue codificar a gravação. Atualize o Chrome e tente de novo.'),
    'streams-unsupported': tr('Separated audio is unavailable in this tab. Reload Meet or choose Host.', 'Faixas separadas não estão disponíveis nesta aba. Recarregue o Meet ou escolha Faixa única.'),
    'tab-audio-required': tr('Host needs the tab’s audio. Choose this Meet tab and turn on “Also share tab audio”.', 'Faixa única precisa do áudio da aba. Escolha esta aba do Meet e ative “Também compartilhar o áudio da guia”.'),
    'audio-blocked': tr('Chrome held the audio of this page. Click anywhere in the call and start again.', 'O Chrome segurou o áudio desta página. Clique em qualquer lugar da chamada e comece de novo.'),
    busy: tr('A recording is already running.', 'Já existe uma gravação em andamento.'),
    load: tr('The recorder could not load. Reload the Meet tab and try again.', 'O gravador não carregou. Recarregue a aba do Meet e tente de novo.'),
    timeout: tr('The recorder did not answer. Reload the Meet tab and try again.', 'O gravador não respondeu. Recarregue a aba do Meet e tente de novo.'),
    failed: tr('The recording could not start.', 'Não foi possível iniciar a gravação.'),
  };
  const ENDED = {
    'screen-ended': tr('Recording stopped: the tab is no longer shared.', 'Gravação parada: a aba deixou de ser compartilhada.'),
    'call-ended': tr('Recording stopped: you left the call.', 'Gravação parada: você saiu da chamada.'),
    error: tr('Recording stopped because of an error. What was recorded until then is saved.', 'A gravação parou por causa de um erro. O que foi gravado até ali está salvo.'),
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
  // Meet's icon (Google Symbols ligature) when its font is loaded in the page, else our SVG.
  function meetIcon(name, path) {
    const loaded = [...document.fonts].some(({ family, status }) => status === 'loaded' && family.replace(/["']/g, '') === 'Google Symbols');
    if (!loaded) return icon(path);
    const glyph = document.createElement('i');
    glyph.className = 'glyph'; glyph.setAttribute('aria-hidden', 'true'); glyph.textContent = name;
    return glyph;
  }
  // Trailing chevron of a tools-list row, Meet's "chevron_right".
  function nextIcon() {
    const next = meetIcon('chevron_right', 'M504-480 320-664l56-56 240 240-240 240-56-56 184-184Z');
    next.classList.add('next');
    return next;
  }
  function recordingFileIcon(name) {
    if (/\.(mp4|webm)$/i.test(name)) return 'video';
    if (/\.(ogg|wav|m4a|mp3)$/i.test(name)) return 'audio';
    return 'file';
  }

  function start({ ui, meeting = () => '', onSaved = () => {} }) {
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
          message = ENDED[d.saved.reason] ? { text: ENDED[d.saved.reason], error: d.saved.reason === 'error' } : { text: tr('Recording saved in this browser. Save it to a folder below.', 'Gravação salva neste navegador. Salve-a numa pasta abaixo.') };
          if (d.saved.remoteFiles === 0) message.text += tr(' The experiment found no usable remote audio streams.', ' O experimento não encontrou fluxos de áudio remotos utilizáveis.');
          if (d.saved.streamLogError) message.text += tr(' The stream report could not be saved.', ' Não foi possível salvar o relatório dos fluxos.');
          void refresh();
          onSaved(d.saved);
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

    async function startRecording(video, provider = audioProvider) {
      if (busy) return { ok: false, error: 'busy' };
      busy = true; message = null; render();
      let r = { ok: false, error: 'load' };
      try {
        await load();
        // Long timeout: Chrome's "share this tab" dialog waits for the person.
        // Meet's selectors stay in meet-map.js; the recorder (Meet's page) gets them here.
        const selectors = { participant: MeetMap.SEL.participant, speaking: MeetMap.SEL.speaking, selfTileIcons: MeetMap.SEL.selfTileIcons,
          presentationTileIcons: MeetMap.SEL.presentationTileIcons, tileMenuIcon: MeetMap.SEL.tileMenuIcon };
        r = await command('start', { options: { video, audioProvider: provider, meeting: meeting(), selectors } }, 10 * 60 * 1000);
        if (!r.ok) message = { text: ERRORS[r.error] || ERRORS.failed, error: r.error !== 'cancelled' };
        else status = r.status;
      } catch { message = { text: ERRORS.load, error: true }; }
      busy = false; render();
      return r;
    }
    async function stopRecording() {
      if (busy) return;
      busy = true; render();
      const r = await command('stop', {}, 5 * 60 * 1000);
      busy = false;
      if (!r.ok) message = { text: tr('The recording could not be finished properly.', 'A gravação não pôde ser finalizada corretamente.'), error: true };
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
      busy = true; message = { text: tr(`Saving “${rec.name}”…`, `Salvando “${rec.name}”…`) }; render();
      try {
        if (!canPick) { download(rec); message = { text: tr('Downloading the files.', 'Baixando os arquivos.') }; return; }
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
        message = { text: tr(`Saved in the folder “${rec.name}” inside “${picked.name}”.`, `Salvo na pasta “${rec.name}” dentro de “${picked.name}”.`) };
      } catch (error) {
        message = error?.name === 'AbortError' ? null : { text: tr('The files could not be saved there. Try another folder.', 'Não foi possível salvar os arquivos ali. Tente outra pasta.'), error: true };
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
        if (error?.name !== 'AbortError') message = { text: tr('That folder can’t be used. Choose another one.', 'Essa pasta não pode ser usada. Escolha outra.'), error: true };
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
      try { await (await rootDir())?.removeEntry(rec.name, { recursive: true }); } catch { message = { text: tr('The recording could not be deleted.', 'Não foi possível excluir a gravação.'), error: true }; }
      await refresh();
    }

    // ---- View ----
    const host = el('div', { style: 'display:block;height:100%' });
    const shadow = host.attachShadow({ mode: 'open' });
    const root = el('div', { class: 'root' });
    shadow.append(el('style', {}, CSS), root);
    let rows = new Map(), timeNode = null, micMeter = null;
    let historyExpanded = true;

    // One of Meeting tools: back arrow to the tools list and close, like Meet's Timer.
    const win = ui.create({ id: 'meet-enhancer-recorder', label: tr('Record', 'Gravar'), title: tr('Record', 'Gravar'), content: host, mode: 'docked', launcher: false, toolbar: false, iconPath: ICON,
      backLabel: tr('Back', 'Voltar'), onBack: () => { if (win.getMode() !== 'docked') win.minimize(); MeetMap.toolsButton()?.click(); } });
    win.body.style.padding = '0';
    win.on('open', () => void refresh());

    // Badge while recording, wherever the window is.
    const badgeHost = el('div', { id: 'meet-enhancer-recording-badge' });
    const badgeShadow = badgeHost.attachShadow({ mode: 'open' });
    const badgeTime = el('span', {}, '0:00');
    badgeShadow.append(el('style', {}, BADGE_CSS), el('button', { type: 'button', 'aria-label': tr('Recording. Open the Record window', 'Gravando. Abrir a janela Gravar'), onclick: () => win.open() }, el('i'), 'REC ', badgeTime));

    // Keep Meet's header and native controls in place. The recorder comes before the native body.
    const portuguese = /^pt(?:-|$)/i.test(document.documentElement.lang || navigator.language);
    const toolCopy = portuguese
      ? { record: 'Gravar', subtitle: 'Gravar com o Meet Enhancer', recording: 'Gravação no Meet Enhancer', nativeTools: 'Ferramentas do Meet' }
      : { record: 'Record', subtitle: 'Record with Meet Enhancer', recording: 'Recording with Meet Enhancer', nativeTools: 'Meet tools' };
    // Meet reuses divs when it rebuilds the drawer. A dedicated tag keeps our shadow root
    // from becoming the native tools body and hiding that body's light DOM.
    const toolHost = el('meet-enhancer-tools', { id: 'meet-enhancer-record-tool' });
    const toolShadow = toolHost.attachShadow({ mode: 'open' });
    const toolSub = el('span', { class: 'sub' }, toolCopy.subtitle);
    // Meet's own tools that are enabled in this call (e.g. Timer), listed with ours: being outside
    // the collapsed "Meet tools" list is what says they are available.
    const nativeList = el('div', { class: 'native-tools' });
    const nativeToggle = el('button', { class: 'toggle', type: 'button', hidden: true, 'aria-expanded': 'false', onclick: toggleNativeTools },
      el('span', { class: 'tools-icon', 'aria-hidden': 'true' }), toolCopy.nativeTools,
      el('span', { class: 'chevron', 'aria-hidden': 'true' }));
    const recordButton = el('button', { class: 'record', type: 'button', onclick: () => openFromTools(win) }, meetIcon('radio_button_checked', ICON),
      el('span', { class: 'text' }, el('span', {}, toolCopy.record), toolSub), nextIcon());
    toolShadow.append(el('style', {}, TOOL_CSS), nativeList, recordButton, nativeToggle);
    // Our tools, Record first, then the others (addTool). `native` names Meet's own version of the
    // tool (MeetMap.nativeTool): ours shows its icon, as Meet draws it. Meet's row stays in its list
    // (premium or unavailable), so the user picks which one to use.
    const ourTools = new Set([{ button: recordButton, native: 'record', iconKey: '' }]);
    const replacedTool = 'data-meet-enhancer-replaced-tool';
    function addTool({ iconPath, glyph = null, title, subtitle, window: target, native }) {
      const sub = el('span', { class: 'sub' }, subtitle);
      const button = el('button', { class: 'tool', type: 'button', 'data-tool': native, onclick: () => openFromTools(target) }, glyph ? meetIcon(glyph, iconPath) : icon(iconPath),
        el('span', { class: 'text' }, el('span', {}, title), sub), nextIcon());
      const entry = { button, native, iconKey: '' };
      ourTools.add(entry);
      nativeToggle.before(button);
      placeTool();
      return {
        setSubtitle(text) { sub.textContent = text; },
        remove() { ourTools.delete(entry); button.remove(); },
      };
    }
    // Each enabled native row gets a row of ours that clicks it; the native row is hidden.
    const nativeRows = new Map();
    const nativePaint = (paint) => paint === 'none' || paint.startsWith('url(') ? paint : `var(--native-icon-color, ${paint})`;
    function nativeIcon({ glyph, svg, img }) {
      const source = glyph || svg || img;
      if (!source) return meetIcon('apps', 'M240-160q-33 0-56.5-23.5T160-240q0-33 23.5-56.5T240-320q33 0 56.5 23.5T320-240q0 33-23.5 56.5T240-160Zm240 0q-33 0-56.5-23.5T400-240q0-33 23.5-56.5T480-320q33 0 56.5 23.5T560-240q0 33-23.5 56.5T480-160Zm240 0q-33 0-56.5-23.5T640-240q0-33 23.5-56.5T720-320q33 0 56.5 23.5T800-240q0 33-23.5 56.5T720-160ZM240-400q-33 0-56.5-23.5T160-480q0-33 23.5-56.5T240-560q33 0 56.5 23.5T320-480q0 33-23.5 56.5T240-400Zm240 0q-33 0-56.5-23.5T400-480q0-33 23.5-56.5T480-560q33 0 56.5 23.5T560-480q0 33-23.5 56.5T480-400Zm240 0q-33 0-56.5-23.5T640-480q0-33 23.5-56.5T720-560q33 0 56.5 23.5T800-480q0 33-23.5 56.5T720-400ZM240-640q-33 0-56.5-23.5T160-720q0-33 23.5-56.5T240-800q33 0 56.5 23.5T320-720q0 33-23.5 56.5T240-640Zm240 0q-33 0-56.5-23.5T400-720q0-33 23.5-56.5T480-800q33 0 56.5 23.5T560-720q0 33-23.5 56.5T480-640Zm240 0q-33 0-56.5-23.5T640-720q0-33 23.5-56.5T720-800q33 0 56.5 23.5T800-720q0 33-23.5 56.5T720-640Z');
      if (glyph) {
        const copy = meetIcon(glyph.textContent.trim(), '');
        if (copy.tagName !== 'I') return null;
        const style = getComputedStyle(glyph);
        Object.assign(copy.style, { color: nativePaint(style.color), fontSize: style.fontSize, fontVariationSettings: style.fontVariationSettings });
        return copy;
      }
      // Carry the original paint through the shadow root and let the light palette tint the icon.
      const copy = source.cloneNode(true);
      copy.removeAttribute('class'); copy.removeAttribute('width'); copy.removeAttribute('height');
      copy.classList.add('native-icon');
      const from = [source, ...source.querySelectorAll('*')], to = [copy, ...copy.querySelectorAll('*')];
      from.forEach((node, i) => {
        const style = getComputedStyle(node);
        to[i].style.color = nativePaint(style.color);
        if (svg) { to[i].style.fill = nativePaint(style.fill); to[i].style.stroke = nativePaint(style.stroke); }
      });
      return copy;
    }
    function mirrorNativeTools(panel) {
      const rows = MeetMap.availableTools(panel);
      for (const [native, mirror] of nativeRows) {
        if (rows.some((row) => row.button === native)) continue;
        mirror.button.remove(); native.removeAttribute(replacedTool); nativeRows.delete(native);
      }
      rows.forEach((row, i) => {
        let mirror = nativeRows.get(row.button);
        if (!mirror) {
          const title = el('span', {}, row.title), sub = el('span', { class: 'sub' }, row.subtitle);
          const tool = row.glyph?.textContent.trim() || (row.title === 'Timer' ? 'timer' : undefined);
          mirror = { title, sub, button: el('button', { class: 'tool', type: 'button', 'data-tool': tool, onclick: () => row.button.click() },
            nativeIcon(row) || meetIcon('apps', ''), el('span', { class: 'text' }, title, sub), nextIcon()) };
          nativeRows.set(row.button, mirror);
        }
        if (mirror.title.textContent !== row.title) mirror.title.textContent = row.title;
        if (mirror.sub.textContent !== row.subtitle) mirror.sub.textContent = row.subtitle;
        row.button.setAttribute(replacedTool, '');
        if (nativeList.children[i] !== mirror.button) nativeList.insertBefore(mirror.button, nativeList.children[i] || null);
      });
    }
    // Our tools take the icon of Meet's own version, when Meet lists one.
    function matchNativeIcons(panel) {
      for (const entry of ourTools) {
        const glyph = entry.native && MeetMap.nativeTool(panel, entry.native)?.glyph;
        if (!glyph) continue;
        const style = getComputedStyle(glyph);
        const key = `${glyph.textContent}|${style.color}|${style.fontSize}`;
        if (key === entry.iconKey) continue;
        const copy = nativeIcon({ glyph });
        if (!copy) continue;
        entry.button.firstElementChild.replaceWith(copy);
        entry.iconKey = key;
      }
    }
    const toolsPanel = MeetMap.SEL.panelContent(MeetMap.PANEL.tools);
    const toolsControl = MeetMap.SEL.panelButton(MeetMap.PANEL.tools);
    const collapsed = '#meet-enhancer-record-tool[data-native-collapsed]';
    // Meet can put the tabs and their contents in different wrappers. Hide following siblings
    // up to the panel itself so both disappear without moving any of Meet's elements.
    const toolSheet = el('style', {}, `${toolsPanel} :is(${collapsed}, :has(${collapsed})) ~ * { display: none !important; }`, CALL_MENU_CSS);
    document.head.append(toolSheet);
    let nativeExpanded = false;
    function toggleNativeTools() {
      nativeExpanded = !nativeExpanded;
      nativeToggle.setAttribute('aria-expanded', String(nativeExpanded));
      toolHost.toggleAttribute('data-native-collapsed', !nativeExpanded);
    }
    function openFromTools(target) {
      // A right-docked window takes over the open drawer. Closing and immediately reopening
      // it can hit Meet's limit on opening panels.
      if (target.getMode() === 'docked') {
        target.open();
        return;
      }
      MeetMap.toolsButton()?.click();
      setTimeout(() => target.open(), 300);
    }
    function placeTool() {
      const panels = [...document.querySelectorAll(toolsPanel)];
      const panel = panels.find(MeetMap.visible) || panels[0];
      mirrorNativeTools(panel);
      if (panel) matchNativeIcons(panel);
      const placement = panel && MeetMap.meetingToolsPlacement(panel);
      if (!placement) { toolHost.remove(); return; }
      const { after, collapsible } = placement;
      nativeToggle.hidden = !collapsible;
      toolHost.toggleAttribute('data-native-collapsed', collapsible && !nativeExpanded);
      if (after.nextElementSibling !== toolHost) after.after(toolHost);
    }

    const replacedRecording = 'data-meet-enhancer-unavailable-recording';
    let recordingOption = null;
    const menuRecord = el('meet-enhancer-record-option', { role: 'menuitem', tabindex: '-1', onclick: openFromCallOptions },
      icon(ICON), el('span', {}, toolCopy.subtitle));
    function openFromCallOptions(event) {
      if (!recordingOption) return;
      event.preventDefault();
      event.stopPropagation();
      recordingOption.opener.click();
      win.open();
    }
    function onCallOptionsKey(event) {
      const current = event.target.closest(MeetMap.SEL.menuItem);
      if (current === menuRecord && (event.key === 'Enter' || event.key === ' ')) {
        openFromCallOptions(event);
        return;
      }
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
      const items = [...recordingOption.menu.querySelectorAll(MeetMap.SEL.menuItem)]
        .filter((item) => !item.matches(MeetMap.SEL.disabled) && MeetMap.visible(item));
      const index = items.indexOf(current);
      const last = items.length - 1;
      const next = items[event.key === 'Home' ? 0 : event.key === 'End' ? last
        : event.key === 'ArrowDown' ? (index + 1) % items.length : index <= 0 ? last : index - 1];
      // Let Meet handle navigation between its own items.
      if (!next || (current !== menuRecord && next !== menuRecord)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      next.focus();
    }
    function clearCallOptions() {
      if (!recordingOption) return;
      recordingOption.menu.removeEventListener('keydown', onCallOptionsKey, true);
      recordingOption.row.removeAttribute(replacedRecording);
      menuRecord.remove();
      recordingOption = null;
    }
    function placeCallOptions() {
      const option = MeetMap.unavailableRecordingOption();
      if (option?.row !== recordingOption?.row || option?.menu !== recordingOption?.menu) {
        clearCallOptions();
        if (!option) return;
        option.menu.addEventListener('keydown', onCallOptionsKey, true);
        option.row.setAttribute(replacedRecording, '');
      }
      recordingOption = option;
      if (option && option.row.previousElementSibling !== menuRecord) option.row.before(menuRecord);
    }

    const menuTargets = `${toolsPanel},${MeetMap.SEL.callOptionsMenu}`;
    const menuControls = `${toolsControl},${MeetMap.SEL.callOptionsButton}`;
    function placeEntries() {
      toolFrame = 0;
      placeTool();
      placeCallOptions();
    }
    let toolFrame = 0;
    const toolObserver = new MutationObserver((records) => {
      if (toolFrame) return;
      const changed = records.some(({ target, type, addedNodes, removedNodes }) => {
        if (target.closest(menuTargets)) return true;
        if (type === 'attributes') return target.matches(menuControls);
        return [...addedNodes, ...removedNodes].some((node) =>
          node.nodeType === Node.ELEMENT_NODE && (node.matches(menuTargets) || node.querySelector(menuTargets)));
      });
      if (changed) toolFrame = requestAnimationFrame(placeEntries);
    });
    toolObserver.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'aria-expanded', 'aria-disabled', 'disabled'] });
    placeEntries();

    function meter(level) { const fill = el('i'); fill.style.width = `${Math.min(100, Math.round(Math.sqrt(level) * 220))}%`; return el('div', { class: 'meter' }, fill); }
    function setMeter(node, level) { node.firstChild.style.width = `${Math.min(100, Math.round(Math.sqrt(level || 0) * 220))}%`; }

    function recordingCard(rec) {
      const count = rec.files.length;
      const total = rec.files.reduce((bytes, file) => bytes + file.size, 0);
      const summary = `${count} ${count === 1 ? tr('file', 'arquivo') : tr('files', 'arquivos')}${total ? ` · ${size(total)} total` : ''}`;
      const hasVideo = rec.files.some((file) => recordingFileIcon(file.name) === 'video');
      const saveLabel = canPick && folder ? tr(`Save to ${folder.name}`, `Salvar em ${folder.name}`) : canPick ? tr('Save to folder…', 'Salvar numa pasta…') : tr('Download', 'Baixar');
      const files = rec.files.map((file) => el('li', {}, icon(recordingFileIcon(file.name)),
        el('span', { class: 'file-name', title: file.name }, file.name),
        el('span', { class: 'file-size' }, size(file.size))));
      const deleteButton = confirmDelete === rec.name
        ? el('button', { type: 'button', class: 'danger', disabled: busy, onclick: () => remove(rec) }, tr('Confirm delete', 'Confirmar exclusão'))
        : el('button', { type: 'button', class: 'icon', title: tr('Delete', 'Excluir'), 'aria-label': tr(`Delete ${rec.name}`, `Excluir ${rec.name}`), disabled: busy, onclick: () => remove(rec) }, icon('delete'));
      return el('article', { class: 'card' },
        el('div', { class: 'card-heading' }, icon(hasVideo ? 'video' : ICON),
          el('div', { class: 'grow' }, el('h4', { class: 'card-title' }, rec.name), el('p', { class: 'sub' }, summary)),
          rec.name === lastSaved ? el('span', { class: 'badge' }, tr('New', 'Nova')) : null),
        count ? el('ul', { class: 'files' }, ...files) : null,
        el('div', { class: 'actions' }, deleteButton,
          el('button', { type: 'button', class: 'primary', title: saveLabel, disabled: busy || !count, onclick: () => saveToFolder(rec) },
            icon('save'), el('span', { class: 'button-label' }, saveLabel))));
    }

    function recordingHistory() {
      const done = list.filter((rec) => rec.name !== status.folder);
      const history = el('div', { id: 'recordings-list', hidden: !historyExpanded },
        done.length ? null : el('div', { class: 'empty' }, icon('video'), el('span', {}, tr('No recordings yet', 'Nenhuma gravação ainda'))),
        ...done.map(recordingCard));
      const toggleLabel = () => historyExpanded ? tr('Hide recordings', 'Ocultar gravações') : tr('Show recordings', 'Mostrar gravações');
      const toggle = el('button', {
        type: 'button', class: 'icon history-toggle', 'aria-controls': history.id,
        'aria-expanded': String(historyExpanded), 'aria-label': toggleLabel(), title: toggleLabel(),
        onclick: () => {
          historyExpanded = !historyExpanded;
          history.hidden = !historyExpanded;
          toggle.setAttribute('aria-expanded', String(historyExpanded));
          toggle.setAttribute('aria-label', toggleLabel());
          toggle.title = toggleLabel();
        },
      }, icon('chevron'));
      return el('section', { class: 'history-section', 'aria-labelledby': 'recordings-heading' },
        el('div', { class: 'head' },
          el('h3', { id: 'recordings-heading' }, tr('Recordings in this browser', 'Gravações neste navegador')),
          el('div', { class: 'history-actions' },
            el('button', { type: 'button', class: 'icon', title: tr('Refresh', 'Atualizar'), 'aria-label': tr('Refresh the list', 'Atualizar a lista'), onclick: () => void refresh() }, icon('history')),
            toggle)),
        history);
    }

    function render() {
      rows = new Map(); timeNode = null; micMeter = null;
      // Like Meet's own tools: a line saying what this is, then outlined cards.
      const parts = [el('p', { class: 'intro' }, tr('Record this call on this computer. Let everyone know before you start.', 'Grave esta chamada neste computador. Avise a todos antes de começar.'))];
      const recording = status.state === 'recording', saving = status.state === 'saving';
      if (recording || saving) {
        const streams = status.audioProvider === 'streams';
        const recordingDetail = streams ? (status.video ? tr('Separated audio and screen', 'Faixas separadas e tela') : tr('Separated audio streams', 'Faixas de áudio separadas'))
          : (status.video ? tr('Screen and one audio track', 'Tela e uma faixa de áudio') : tr('Everyone in one audio track', 'Todos numa faixa de áudio'));
        timeNode = el('span', { class: 'time' }, clock(status.elapsed || 0));
        parts.push(el('section', { class: 'tool-card' },
          el('div', { class: 'live' }, el('span', { class: 'dot', 'aria-hidden': 'true' }), el('h2', {}, saving ? tr('Finishing…', 'Finalizando…') : tr('Recording', 'Gravando')), timeNode),
          el('p', { class: 'caption' }, recordingDetail),
          el('div', { class: 'actions' },
            el('button', { type: 'button', class: 'filled stop', disabled: saving || busy, onclick: stopRecording }, saving ? tr('Finishing the files…', 'Finalizando os arquivos…') : tr('Stop recording', 'Parar gravação')))));
        if (streams) {
          micMeter = meter(status.mic?.level || 0);
          const voices = el('div', { class: 'voices' }, el('div', { class: 'voice' }, el('span', { class: 'name' }, tr('You (microphone)', 'Você (microfone)')), micMeter));
          for (const sp of status.speakers || []) voices.append(voiceRow(sp));
          parts.push(el('section', { class: 'tool-card' }, el('h3', { class: 'card-heading-text' }, tr('Audio streams', 'Fluxos de áudio')),
            el('p', { class: 'caption small' }, tr('Participant matches are estimates in the stream report.', 'A associação com participantes é uma estimativa (veja o relatório).')),
            voices,
            status.video && !status.tabAudio ? el('p', { class: 'small' }, tr('The video is silent. Audio is saved in separate files.', 'O vídeo fica sem som. O áudio vai em arquivos separados.')) : null));
        }
      } else {
        const video = el('input', {
          type: 'checkbox', role: 'switch', checked: withVideo, disabled: busy,
          'aria-label': tr('Record the screen too', 'Gravar a tela também'), 'aria-describedby': 'record-screen-description',
          onchange: () => { withVideo = video.checked; updateShareHint(); },
        });
        const shareHint = el('span');
        function updateShareHint() {
          shareHint.textContent = audioProvider === 'host'
            ? tr('Let everyone know before recording. Choose this Meet tab in Chrome and turn on “Also share tab audio”.', 'Avise a todos antes de gravar. No Chrome, escolha esta aba do Meet e ative “Também compartilhar o áudio da guia”.')
            : !withVideo ? tr('Let everyone know before recording. It starts right away.', 'Avise a todos antes de gravar. Começa na hora.')
            : tr('Let everyone know before recording. Choose this Meet tab in Chrome.', 'Avise a todos antes de gravar. No Chrome, escolha esta aba do Meet.');
        }
        function providerOption(value, name, description, experimental = false) {
          const descriptionId = `audio-provider-${value}-description`;
          const radio = el('input', {
            type: 'radio', name: 'audio-provider', value, 'aria-label': experimental ? `${name} (experimental)` : name,
            'aria-describedby': descriptionId, checked: audioProvider === value, disabled: busy,
            onchange: () => { if (radio.checked) { audioProvider = value; updateShareHint(); } },
          });
          return el('label', { class: 'provider' }, radio, el('span', { class: 'grow' },
            el('span', { class: 'provider-title' }, el('span', { class: 'label' }, name),
              experimental ? el('span', { class: 'experimental' }, tr('Experimental', 'Experimental')) : null),
            el('span', { class: 'sub', id: descriptionId }, description)));
        }
        updateShareHint();
        parts.push(el('section', { class: 'tool-card' },
          el('h2', { class: 'card-heading-text' }, tr('New recording', 'Nova gravação')),
          el('fieldset', { class: 'providers' }, el('legend', {}, tr('Audio', 'Áudio')),
            providerOption('host', tr('Host', 'Faixa única'), tr('The meeting and your microphone in one local audio track.', 'A reunião e seu microfone numa faixa de áudio local.')),
            providerOption('streams', tr('Separated streams', 'Faixas separadas'), tr('One local file per detected stream, plus your microphone and a stream report.', 'Um arquivo local por fluxo detectado, mais seu microfone e um relatório dos fluxos.'), true)),
          el('label', { class: 'option' }, icon('screen'),
            el('span', { class: 'grow' }, el('span', { class: 'label' }, tr('Record the screen too', 'Gravar a tela também')),
              el('span', { class: 'sub', id: 'record-screen-description' }, tr('Include video and presentation', 'Inclui vídeo e apresentação'))),
            el('span', { class: 'switch' }, video, el('span', { class: 'knob' }, icon('check')))),
          el('p', { class: 'note small' }, icon('info'), shareHint),
          el('div', { class: 'actions' },
            el('button', { type: 'button', class: 'filled start', disabled: busy, onclick: () => startRecording(withVideo) }, busy ? tr('Starting…', 'Iniciando…') : tr('Start recording', 'Iniciar gravação')))));
      }
      if (message) parts.push(el('div', { class: `message${message.error ? ' error' : ''}`, role: 'status' }, message.text));
      parts.push(el('section', { class: 'location-section' },
        el('button', {
          type: 'button', class: 'location', disabled: !canPick, onclick: chooseLocation,
          'aria-label': tr('Change where recordings are saved', 'Mudar onde as gravações são salvas'), 'aria-describedby': 'recording-save-location',
        }, icon('folder'),
          el('span', { class: 'grow' }, el('span', { class: 'label' }, tr('Save location', 'Local para salvar')),
            el('span', { class: 'sub', id: 'recording-save-location' }, !canPick ? tr('Downloads', 'Downloads') : folder ? tr(`${folder.name} / one folder per recording`, `${folder.name} / uma pasta por gravação`) : tr('Ask each time', 'Perguntar sempre'))),
          canPick ? icon('chevron') : null)));
      parts.push(recordingHistory());
      root.replaceChildren(...parts);
      badge();
    }

    function voiceRow(sp) {
      const input = el('input', { type: 'text', value: sp.label, 'aria-label': tr(`Name for ${sp.label}`, `Nome de ${sp.label}`), maxlength: '60', spellcheck: 'false' });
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
        if (!r.edited && shadow.activeElement !== r.input && r.input.value !== sp.label) { r.input.value = sp.label; r.input.setAttribute('aria-label', tr(`Name for ${sp.label}`, `Nome de ${sp.label}`)); }
      }
      badge();
    }
    function badge() {
      const on = status.state === 'recording' || status.state === 'saving';
      badgeTime.textContent = clock(status.elapsed || 0);
      toolSub.textContent = on ? `${toolCopy.recording} · ${clock(status.elapsed || 0)}` : toolCopy.subtitle;
      if (on && !badgeHost.isConnected) (document.body || document.documentElement).append(badgeHost);
      if (!on) badgeHost.remove();
    }

    render();
    // A recording may already be running (the extension's scripts were injected again).
    void command('status', {}, 1500).then((r) => { if (r.ok && r.status) { status = r.status; render(); } });

    let stopped = false;
    return {
      window: win,
      addTool,
      // For the recording that starts by itself (meet-auto-record.js).
      load,
      record: ({ video, audioProvider: provider }) => startRecording(video, provider),
      stopRecording,
      recording: () => status.state !== 'idle',
      busy: () => busy,
      /** Saves one recording to a folder, as its button in the window does; what there is to say about it, or null. */
      async saveRecording(name) {
        await refresh();
        const rec = list.find((r) => r.name === name);
        if (rec) await saveToFolder(rec);
        return message;
      },
      stop() {
        if (stopped) return;
        stopped = true;
        removeEventListener('message', onMessage);
        badgeHost.remove();
        toolObserver.disconnect();
        cancelAnimationFrame(toolFrame);
        clearCallOptions();
        ourTools.clear();
        for (const native of nativeRows.keys()) native.removeAttribute(replacedTool);
        nativeRows.clear();
        toolHost.remove();
        toolSheet.remove();
        win.destroy();
      },
    };
  }

  globalThis.MeetRecorderUI = { start };
})();
