/* Page Editor UI: the floating toolbar and everything around it, in Google Meet's look.

   Isolation: one host element in the browser's top layer (popover="manual"), above every page
   element and dialog, with Shadow DOM so the page's CSS never reaches it. While a tool needs the
   pointer, a transparent surface covers the page: the page gets no clicks (links do not navigate)
   and scrolling is passed through. Closing the editor removes the host; the page works as before,
   with its edits and annotations kept.

   Tools live in tools.js, the style panel in style-panel.js; this file has the shell (toolbar,
   menus, tooltips, snackbar, dialogs), the selection and its overlay, and the keyboard. */
(() => {
  'use strict';
  const PE = globalThis.PageEditor;
  if (PE.U) return;
  const U = PE.U = {};
  const ICONS = globalThis.PageEditorIcons || {};
  const SVG_NS = 'http://www.w3.org/2000/svg';

  // ---------- DOM helpers ----------
  function h(tag, props = {}, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style') el.style.cssText = v;
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k in el && typeof v !== 'string') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid);
    return el;
  }
  function icon(name, size) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 -960 960 960');
    svg.setAttribute('aria-hidden', 'true');
    if (size) { svg.style.width = `${size}px`; svg.style.height = `${size}px`; }
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', ICONS[name] || '');
    svg.append(path);
    return svg;
  }
  U.h = h; U.icon = icon;

  // ---------- State ----------
  const S = U.state = {
    open: false, tool: 'select',
    color: '#ea4335', width: 4, hlColor: '#fde293', hlMode: 'text', textSize: 20, textKind: 'text',
    shape: 'rect', fill: false, icon: 'star', emoji: '👍', spotMode: 'region', badge: 1,
    sel: [], hover: null, editing: null, panel: false,
  };
  const PREFS = ['color', 'width', 'hlColor', 'hlMode', 'textSize', 'textKind', 'shape', 'fill', 'icon', 'emoji', 'spotMode'];
  const savePrefs = () => { try { void chrome.storage.local.set({ peToolPrefs: Object.fromEntries(PREFS.map((k) => [k, S[k]])) }); } catch {} };
  U.savePrefs = savePrefs;

  // ---------- Styles (Google Meet, dark Material 3) ----------
  const CSS = `
    :host { all: initial; }
    *, *::before, *::after { box-sizing: border-box; }
    .root { --bg: var(--me-1e1f20,#1e1f20); --surf: var(--me-2d2e31,#2d2e31); --surf-2: var(--me-37393b,#37383b); --on: var(--me-e3e3e3,#e3e3e3); --muted: var(--me-c4c7c5,#c4c7c5); --line: var(--me-444746,#444746); --outline: var(--me-8e918f,#8e918f);
      --primary: var(--me-a8c7fa,#a8c7fa); --on-primary: var(--me-062e6f,#062e6f); --tonal: var(--me-004a77,#004a77); --on-tonal: var(--me-c2e7ff,#c2e7ff); --hover: color-mix(in srgb,var(--on) 8%,transparent); --press: color-mix(in srgb,var(--on) 12%,transparent);
      --sel: #1a73e8; --guide: #f439a0; --ease: cubic-bezier(.2,0,0,1);
      font: 400 14px/20px "Google Sans Text", "Google Sans", Roboto, Arial, sans-serif; letter-spacing: .1px; color: var(--on); -webkit-font-smoothing: antialiased; }
    svg { fill: currentColor; flex: none; }
    button { font: inherit; color: inherit; }

    .surface { position: fixed; inset: 0; pointer-events: auto; background: transparent; touch-action: none; }
    .surface[data-pass] { pointer-events: none; }
    .overlay { position: fixed; inset: 0; pointer-events: none; }

    /* Toolbar */
    .bar { position: fixed; left: 0; top: 0; display: flex; align-items: center; gap: 2px; padding: 8px 10px 8px 4px; border-radius: 20px; background: var(--bg);
      box-shadow: 0 4px 8px 3px rgba(0,0,0,.15), 0 1px 3px rgba(0,0,0,.3); pointer-events: auto; user-select: none; touch-action: none;
      animation: bar-in 260ms var(--ease); }
    .bar.dragging { cursor: grabbing; }
    .handle { width: 22px; height: 40px; display: grid; place-items: center; color: var(--muted); cursor: grab; border-radius: 8px; }
    .handle:hover { background: var(--hover); }
    .handle svg { width: 20px; height: 20px; }
    .btn { all: unset; position: relative; flex: none; width: 40px; height: 40px; display: grid; place-items: center; border-radius: 20px; color: var(--on); cursor: pointer;
      transition: background-color 150ms var(--ease), color 150ms var(--ease), border-radius 250ms var(--ease); }
    .btn svg { width: 24px; height: 24px; }
    .btn:hover { background: var(--hover); }
    .btn:active { background: var(--press); }
    .btn:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
    .btn[aria-pressed="true"] { background: var(--primary); color: var(--on-primary); border-radius: 12px; }
    .btn[aria-expanded="true"]:not([aria-pressed="true"]) { background: var(--press); }
    .btn:disabled { opacity: .38; cursor: default; background: none; }
    .btn.menu::after { content: ""; position: absolute; right: 5px; bottom: 5px; width: 0; height: 0; border-left: 4px solid transparent; border-top: 4px solid transparent;
      border-right: 4px solid currentColor; border-bottom: 4px solid currentColor; border-radius: 0 0 2px 0; opacity: .55; transform: scale(.75); transform-origin: 100% 100%; }
    .btn .dot { position: absolute; left: 50%; bottom: 3px; width: 14px; height: 3px; margin-left: -7px; border-radius: 2px; background: var(--swatch, transparent); }
    .btn .live { position: absolute; right: 6px; top: 6px; width: 8px; height: 8px; border-radius: 50%; background: #6dd58c; box-shadow: 0 0 0 2px var(--bg); }
    .sep { flex: none; width: 1px; height: 24px; margin: 0 6px; background: var(--line); }
    /* Docked on a side: the same toolbar, vertical. */
    .bar.vertical { flex-direction: column; padding: 4px 8px 10px; max-height: calc(100vh - 16px); overflow-y: auto; scrollbar-width: none; }
    .bar.vertical::-webkit-scrollbar { display: none; }
    .bar.vertical .sep { width: 24px; height: 1px; margin: 6px 0; }
    .bar.vertical .handle { width: 40px; height: 22px; }
    .bar.vertical .handle svg { transform: rotate(90deg); }
    .dockhint { position: fixed; z-index: 0; border: 2px dashed var(--primary); border-radius: 24px; background: rgba(168,199,250,.16); pointer-events: none;
      transition: left 150ms var(--ease), top 150ms var(--ease), width 150ms var(--ease), height 150ms var(--ease); }

    /* Tooltip and snackbar */
    .tip { position: fixed; z-index: 3; max-width: 260px; padding: 4px 8px; border-radius: 4px; background: var(--me-e3e3e3,#e3e3e3); color: var(--me-inverse-text,#1f1f1f); font: 500 12px/16px "Google Sans", Roboto, Arial, sans-serif;
      pointer-events: none; opacity: 0; transform: translateY(2px); transition: opacity 120ms var(--ease), transform 120ms var(--ease); white-space: nowrap; }
    .tip.show { opacity: 1; transform: none; }
    .tip kbd { margin-left: 8px; color: #5e5e5e; font: inherit; }
    .snack { position: fixed; left: 16px; bottom: 16px; z-index: 4; display: flex; align-items: center; gap: 4px; min-height: 48px; max-width: min(560px, calc(100vw - 32px)); padding: 6px 8px 6px 16px;
      border-radius: 4px; background: var(--me-e3e3e3,#e3e3e3); color: var(--me-inverse-text,#1f1f1f); box-shadow: 0 2px 6px 2px rgba(0,0,0,.15), 0 1px 2px rgba(0,0,0,.3); pointer-events: auto; animation: snack-in 220ms var(--ease); }
    .snack span { flex: 1; padding: 8px 8px 8px 0; }
    .snack button { all: unset; height: 36px; padding: 0 12px; border-radius: 18px; color: #0b57d0; font: 500 14px/36px "Google Sans", Roboto, Arial, sans-serif; cursor: pointer; }
    .snack button:hover { background: rgba(11,87,208,.08); }

    /* Menus and option sheets */
    .pop { position: fixed; z-index: 2; min-width: 200px; max-width: min(360px, calc(100vw - 16px)); max-height: calc(100vh - 16px); overflow: auto; padding: 8px 0; border-radius: 12px; background: var(--surf);
      box-shadow: 0 4px 8px 3px rgba(0,0,0,.15), 0 1px 3px rgba(0,0,0,.3); pointer-events: auto; animation: pop-in 180ms var(--ease); transform-origin: var(--origin, 50% 100%); scrollbar-width: thin; }
    .pop.sheet { padding: 12px 16px 14px; }
    .pop h3 { margin: 4px 0 8px; color: var(--muted); font: 500 12px/16px "Google Sans", Roboto, Arial, sans-serif; letter-spacing: .3px; }
    .pop h3:not(:first-child) { margin-top: 14px; }
    .mi { all: unset; display: flex; align-items: center; gap: 12px; width: 100%; height: 40px; padding: 0 16px; box-sizing: border-box; color: var(--on); cursor: pointer; white-space: nowrap; }
    .mi:hover, .mi:focus-visible { background: var(--hover); }
    .mi:disabled { opacity: .38; cursor: default; background: none; }
    .mi svg { width: 20px; height: 20px; color: var(--muted); }
    .mi .k { margin-left: auto; padding-left: 24px; color: var(--muted); font-size: 12px; }
    .mi.danger, .mi.danger svg { color: #f2b8b5; }
    .msep { height: 1px; margin: 8px 0; background: var(--line); }
    .note { margin: 4px 16px 8px; color: var(--muted); font-size: 12px; line-height: 16px; white-space: normal; }
    .sheet .note { margin: 4px 0 8px; }
    .row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
    .sw { all: unset; width: 28px; height: 28px; border-radius: 50%; cursor: pointer; box-shadow: inset 0 0 0 1px rgba(255,255,255,.18); position: relative; transition: transform 150ms var(--ease); }
    .sw:hover { transform: scale(1.08); }
    .sw[aria-pressed="true"]::after { content: ""; position: absolute; inset: -4px; border-radius: 50%; border: 2px solid var(--primary); }
    .sw.custom { display: grid; place-items: center; background: conic-gradient(#ea4335, #fbbc04, #34a853, #4285f4, #a142f4, #ea4335); }
    .sw.custom input { position: absolute; inset: 0; opacity: 0; cursor: pointer; width: 100%; height: 100%; }
    .wd { all: unset; width: 36px; height: 36px; display: grid; place-items: center; border-radius: 18px; cursor: pointer; }
    .wd:hover { background: var(--hover); }
    .wd[aria-pressed="true"] { background: var(--tonal); }
    .wd i { display: block; border-radius: 50%; background: var(--on); }
    .seg { display: inline-flex; border: 1px solid var(--outline); border-radius: 20px; overflow: hidden; }
    .seg button { all: unset; display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 12px; color: var(--on); font: 500 13px/32px "Google Sans", Roboto, Arial, sans-serif; cursor: pointer; }
    .seg button + button { border-left: 1px solid var(--outline); }
    .seg button:hover { background: var(--hover); }
    .seg button[aria-pressed="true"] { background: var(--tonal); color: var(--on-tonal); }
    .seg svg { width: 18px; height: 18px; }
    .grid { display: grid; grid-template-columns: repeat(5, 44px); gap: 4px; }
    .tile { all: unset; width: 44px; height: 44px; display: grid; place-items: center; border-radius: 12px; cursor: pointer; font-size: 22px; line-height: 1; }
    .tile svg { width: 24px; height: 24px; }
    .tile:hover { background: var(--hover); }
    .tile[aria-pressed="true"] { background: var(--tonal); color: var(--on-tonal); }
    .switch { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 8px 16px; cursor: pointer; }
    .switch input { appearance: none; position: relative; flex: none; width: 44px; height: 26px; margin: 0; border: 2px solid var(--outline); border-radius: 13px; cursor: pointer; transition: background-color 150ms, border-color 150ms; }
    .switch input::before { content: ""; position: absolute; top: 50%; left: 4px; width: 14px; height: 14px; border-radius: 50%; background: var(--outline); transform: translateY(-50%); transition: left 150ms var(--ease), width 150ms, height 150ms, background-color 150ms; }
    .switch input:checked { border-color: var(--primary); background: var(--primary); }
    .switch input:checked::before { left: 20px; width: 18px; height: 18px; background: var(--on-primary); }
    .switch small { display: block; color: var(--muted); font-size: 12px; line-height: 16px; }
    .people { display: flex; flex-wrap: wrap; gap: 6px; margin: 4px 16px 8px; }
    .chip { display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 10px 0 4px; border-radius: 14px; background: var(--surf-2); font-size: 12px; }
    .chip b { display: grid; place-items: center; width: 20px; height: 20px; border-radius: 50%; color: #fff; font: 500 11px/1 "Google Sans", Roboto, Arial, sans-serif; }
    .fbtn { all: unset; display: inline-flex; align-items: center; gap: 8px; height: 36px; padding: 0 16px; border-radius: 18px; background: var(--primary); color: var(--on-primary); font: 500 14px/36px "Google Sans", Roboto, Arial, sans-serif; cursor: pointer; }
    .fbtn:hover { box-shadow: 0 1px 2px rgba(0,0,0,.3), 0 1px 3px 1px rgba(0,0,0,.15); }
    .tbtn { all: unset; height: 36px; padding: 0 12px; border-radius: 18px; color: var(--primary); font: 500 14px/36px "Google Sans", Roboto, Arial, sans-serif; cursor: pointer; }
    .tbtn:hover { background: rgba(168,199,250,.08); }
    .fbtn svg, .tbtn svg { width: 18px; height: 18px; }

    /* Selection, hover, guides */
    .box { position: fixed; pointer-events: none; border: 1.5px solid var(--sel); border-radius: 2px; }
    .box.hover { border-style: dashed; border-color: #8ab4f8; }
    .box.member { border-color: rgba(26,115,232,.55); }
    .box.edit { border: 2px solid var(--sel); border-radius: 4px; box-shadow: 0 0 0 4px rgba(26,115,232,.18); }
    .box.target { border: 2px solid var(--sel); background: rgba(26,115,232,.08); }
    .tag { position: absolute; left: -1.5px; bottom: calc(100% + 4px); height: 20px; padding: 0 6px; border-radius: 4px; background: var(--sel); color: #fff;
      font: 500 11px/20px "Google Sans Mono", "Roboto Mono", monospace; white-space: nowrap; }
    .tag.below { bottom: auto; top: calc(100% + 4px); }
    .hd { position: fixed; width: 10px; height: 10px; margin: -5px 0 0 -5px; background: #fff; border: 1.5px solid var(--sel); border-radius: 2px; pointer-events: auto; touch-action: none; }
    .guide { position: fixed; background: var(--guide); pointer-events: none; }
    .drop { position: fixed; height: 3px; margin-top: -1.5px; border-radius: 2px; background: var(--sel); box-shadow: 0 0 0 2px rgba(26,115,232,.25); pointer-events: none; }
    .drop.v { width: 3px; height: auto; margin: 0 0 0 -1.5px; }
    .marquee { position: fixed; border: 1px solid var(--sel); background: rgba(26,115,232,.1); pointer-events: none; }
    .draft { position: fixed; pointer-events: none; }

    /* Context bar for the selection */
    .ctx { position: fixed; z-index: 1; display: flex; align-items: center; gap: 0; padding: 4px; border-radius: 14px; background: var(--bg); pointer-events: auto;
      box-shadow: 0 2px 6px 2px rgba(0,0,0,.15), 0 1px 2px rgba(0,0,0,.3); animation: pop-in 140ms var(--ease); }
    .ctx .btn { width: 34px; height: 34px; border-radius: 10px; }
    .ctx .btn svg { width: 20px; height: 20px; }
    .ctx .sep { height: 20px; margin: 0 3px; }
    .ctx .label { padding: 0 8px 0 6px; color: var(--muted); font: 500 12px/34px "Google Sans Mono", "Roboto Mono", monospace; max-width: 160px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

    /* Spotlight */
    .spot { position: fixed; pointer-events: none; border-radius: 14px; box-shadow: 0 0 0 200vmax rgba(0,0,0,.62);
      transition: left 260ms var(--ease), top 260ms var(--ease), width 260ms var(--ease), height 260ms var(--ease), border-radius 260ms var(--ease), opacity 200ms; }
    .spot.live { transition: opacity 200ms; }
    .spot.focus { border-radius: 50%; }
    .spot[hidden] { display: block; opacity: 0; }
    .laser { position: fixed; inset: 0; pointer-events: none; }

    /* Panel and dialog */
    .panel { position: fixed; right: 16px; top: 16px; z-index: 1; width: 304px; max-height: calc(100vh - 32px); display: flex; flex-direction: column; border-radius: 16px; background: var(--surf);
      box-shadow: 0 4px 8px 3px rgba(0,0,0,.15), 0 1px 3px rgba(0,0,0,.3); pointer-events: auto; animation: panel-in 240ms var(--ease); overflow: hidden; }
    .phead { display: flex; align-items: center; gap: 4px; height: 56px; padding: 0 8px 0 16px; cursor: grab; flex: none; }
    .phead h2 { flex: 1; margin: 0; font: 400 18px/24px "Google Sans", Roboto, Arial, sans-serif; }
    .phead .sub { display: block; color: var(--muted); font: 400 12px/16px "Google Sans Mono", "Roboto Mono", monospace; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 200px; }
    .pbody { overflow: auto; padding: 0 16px 16px; scrollbar-width: thin; }
    .sec { padding: 12px 0; border-top: 1px solid var(--line); }
    .sec > summary { list-style: none; display: flex; align-items: center; justify-content: space-between; cursor: pointer; font: 500 14px/20px "Google Sans", Roboto, Arial, sans-serif; }
    .sec > summary::-webkit-details-marker { display: none; }
    .sec > summary svg { width: 20px; height: 20px; color: var(--muted); transition: transform 200ms var(--ease); }
    .sec[open] > summary svg { transform: rotate(180deg); }
    .sec .fields { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 10px; }
    .f { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
    .f.wide { grid-column: 1 / -1; }
    .f > span { color: var(--muted); font-size: 11px; line-height: 14px; letter-spacing: .3px; }
    .in, select.in, textarea.in { width: 100%; height: 32px; padding: 0 8px; border: 1px solid var(--line); border-radius: 8px; background: transparent; color: var(--on);
      font: 400 13px/30px "Google Sans Text", Roboto, Arial, sans-serif; outline: none; transition: border-color 120ms; }
    select.in { padding-right: 4px; }
    select.in option { background: var(--surf); color: var(--on); }
    .in:hover { border-color: var(--outline); }
    .in:focus { border-color: var(--primary); box-shadow: inset 0 0 0 1px var(--primary); }
    textarea.in { height: auto; min-height: 88px; padding: 8px; line-height: 18px; resize: vertical; font-family: "Google Sans Mono", "Roboto Mono", monospace; font-size: 12px; }
    .color { display: flex; gap: 6px; align-items: center; }
    .color input[type=color] { flex: none; width: 32px; height: 32px; padding: 0; border: 1px solid var(--line); border-radius: 8px; background: none; cursor: pointer; }
    .color input[type=color]::-webkit-color-swatch-wrapper { padding: 3px; }
    .color input[type=color]::-webkit-color-swatch { border: 0; border-radius: 5px; }
    .boxmodel { grid-column: 1 / -1; position: relative; padding: 26px 34px; border: 1px dashed var(--outline); border-radius: 10px; }
    .boxmodel .inner { position: relative; padding: 26px 34px; border: 1px solid var(--line); border-radius: 8px; background: rgba(168,199,250,.06); }
    .boxmodel .core { height: 24px; border-radius: 4px; background: rgba(168,199,250,.16); }
    .boxmodel .cap { position: absolute; left: 8px; top: 4px; color: var(--muted); font-size: 10px; letter-spacing: .4px; text-transform: uppercase; }
    .boxmodel input { position: absolute; width: 36px; height: 22px; padding: 0 2px; border: 0; border-radius: 4px; background: transparent; color: var(--on); text-align: center; font: 400 12px/22px "Google Sans Mono", "Roboto Mono", monospace; outline: none; }
    .boxmodel input:hover { background: var(--hover); }
    .boxmodel input:focus { background: var(--surf-2); box-shadow: inset 0 0 0 1px var(--primary); }
    .boxmodel input.t { top: 2px; left: 50%; margin-left: -18px; } .boxmodel input.b { bottom: 2px; left: 50%; margin-left: -18px; }
    .boxmodel input.l { left: 0; top: 50%; margin-top: -11px; } .boxmodel input.r { right: 0; top: 50%; margin-top: -11px; }
    .tg { display: inline-flex; gap: 2px; padding: 2px; border-radius: 10px; background: var(--surf-2); }
    .tg button { all: unset; width: 32px; height: 28px; display: grid; place-items: center; border-radius: 8px; cursor: pointer; color: var(--muted); }
    .tg button:hover { background: var(--hover); color: var(--on); }
    .tg button[aria-pressed="true"] { background: var(--tonal); color: var(--on-tonal); }
    .tg svg { width: 18px; height: 18px; }
    .range { display: flex; align-items: center; gap: 8px; }
    .range input[type=range] { flex: 1; accent-color: var(--primary); }
    .range output { width: 40px; text-align: right; color: var(--muted); font: 400 12px "Google Sans Mono", "Roboto Mono", monospace; }
    .scrim { position: fixed; inset: 0; z-index: 5; display: grid; place-items: center; background: rgba(0,0,0,.4); pointer-events: auto; animation: fade 160ms; }
    .dialog { width: min(560px, calc(100vw - 32px)); max-height: calc(100vh - 64px); display: flex; flex-direction: column; padding: 24px; border-radius: 28px; background: var(--surf);
      box-shadow: 0 4px 8px 3px rgba(0,0,0,.15), 0 1px 3px rgba(0,0,0,.3); animation: pop-in 220ms var(--ease); }
    .dialog h2 { margin: 0 0 16px; font: 400 24px/32px "Google Sans", Roboto, Arial, sans-serif; }
    .dialog p { margin: 0 0 16px; color: var(--muted); }
    .dialog textarea.in { min-height: 220px; flex: 1; }
    .dialog .in + .in { margin-top: 8px; }
    .dialog .acts { display: flex; justify-content: flex-end; gap: 8px; margin-top: 24px; }

    /* Controls in the side panel (outside the screen share): nothing of ours on the page but the work itself. */
    .root.presenting .bar, .root.presenting .pop, .root.presenting .snack, .root.presenting .tip, .root.presenting .bubble { display: none !important; }
    /* Minimized: the toolbar becomes a floating bubble (and back), with a morphing animation. */
    .bubble { all: unset; position: fixed; z-index: 1; width: 56px; height: 56px; display: grid; place-items: center; border-radius: 28px; background: var(--bg); color: var(--primary); cursor: pointer; pointer-events: auto;
      box-shadow: 0 4px 8px 3px rgba(0,0,0,.15), 0 1px 3px rgba(0,0,0,.3); transition: background-color 150ms var(--ease), transform 200ms var(--ease); }
    .bubble:hover { background: #2a2b2d; transform: scale(1.06); }
    .bubble.dragging { cursor: grabbing; transform: scale(1.1); box-shadow: 0 8px 12px 6px rgba(0,0,0,.15), 0 4px 4px rgba(0,0,0,.3); transition: transform 150ms var(--ease); }
    .bubble.settling { transition: left 320ms cubic-bezier(.2,0,0,1), top 320ms cubic-bezier(.2,0,0,1), transform 200ms var(--ease); }
    .bubble:focus-visible { outline: 2px solid var(--primary); outline-offset: 3px; }
    .bubble svg { width: 26px; height: 26px; }
    .bubble[hidden], .bar[hidden] { display: none !important; }
    .morph { position: fixed; z-index: 1; display: grid; place-items: center; overflow: hidden; background: var(--bg); color: var(--primary); pointer-events: none;
      box-shadow: 0 4px 8px 3px rgba(0,0,0,.15), 0 1px 3px rgba(0,0,0,.3); }
    .morph svg { width: 26px; height: 26px; }
    @keyframes bar-in { from { opacity: 0; transform: translateY(12px) scale(.98); } }
    @keyframes pop-in { from { opacity: 0; transform: scale(.94); } }
    @keyframes panel-in { from { opacity: 0; transform: translateX(16px); } }
    @keyframes snack-in { from { opacity: 0; transform: translateY(12px); } }
    @keyframes fade { from { opacity: 0; } }
    @media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation: none !important; transition: none !important; } }
  `;

  // ---------- Shell ----------
  let host = null, root = null, els = {};
  function build() {
    host = document.createElement('div');
    host.setAttribute('data-pe-own', 'ui');
    host.setAttribute('popover', 'manual');
    host.style.cssText = 'all:initial;position:fixed;inset:0;width:100vw;height:100vh;max-width:none;max-height:none;margin:0;padding:0;border:0;background:transparent;overflow:visible;pointer-events:none;z-index:2147483647;color-scheme:dark;display:block';
    const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = CSS + (PE.panelCSS || '');
    root = h('div', { class: 'root' });
    els.surface = h('div', { class: 'surface' });
    els.spot = h('div', { class: 'spot', hidden: true });
    els.laser = h('canvas', { class: 'laser' });
    els.overlay = h('div', { class: 'overlay' });
    els.layer = h('div', {}); // context bar, panel, popovers
    root.append(els.surface, els.spot, els.laser, els.overlay, els.layer);
    shadow.append(style, root);
    U.shadow = shadow; U.root = root; U.els = els;
    buildToolbar();
    wireSurface();
    wireTooltips(shadow);
  }

  // ---------- Toolbar ----------
  const TOOLS = [
    ['browse', 'touch_app', 'Interact with the page', 'M'],
    ['select', 'arrow_selector_tool', 'Select and move', 'V'],
    ['spotlight', 'flashlight_on', 'Spotlight', 'F', true],
    '|',
    ['pen', 'stylus', 'Pen', 'P', true],
    ['highlighter', 'ink_highlighter', 'Highlighter', 'H', true],
    ['text', 'title', 'Text', 'T', true],
    ['shape', 'shapes', 'Graphics', 'G', true],
    ['insert', 'add_box', 'Insert element', 'I', true],
    ['style', 'palette', 'Style', 'Y'],
    ['eraser', 'ink_eraser', 'Eraser', 'E'],
    '|',
  ];
  const isMac = /Mac/.test(navigator.platform);
  const mod = isMac ? '⌘' : 'Ctrl+';
  function buildToolbar() {
    const bar = els.bar = h('div', { class: 'bar', role: 'toolbar', 'aria-label': 'Page editor' });
    const handle = h('div', { class: 'handle', 'data-tip': 'Drag to move, click for positions' }, icon('drag_indicator'));
    bar.append(handle);
    els.tools = {};
    for (const t of TOOLS) {
      if (t === '|') { bar.append(h('div', { class: 'sep' })); continue; }
      const [name, ic, label, key, menu] = t;
      const b = h('button', { class: `btn${menu ? ' menu' : ''}`, type: 'button', 'aria-label': label, 'aria-pressed': 'false', 'data-tip': label, 'data-key': key,
        onclick: () => { if (S.tool === name && menu) togglePopover(name, b); else U.setTool(name); } }, icon(ic));
      if (name === 'pen' || name === 'highlighter') b.append(h('span', { class: 'dot' }));
      els.tools[name] = b;
      bar.append(b);
    }
    els.undo = h('button', { class: 'btn', type: 'button', 'aria-label': 'Undo', 'data-tip': 'Undo', 'data-key': `${mod}Z`, onclick: () => PE.undo() }, icon('undo'));
    els.redo = h('button', { class: 'btn', type: 'button', 'aria-label': 'Redo', 'data-tip': 'Redo', 'data-key': `${mod}Shift+Z`, onclick: () => PE.redo() }, icon('redo'));
    els.clear = h('button', { class: 'btn menu', type: 'button', 'aria-label': 'Clear', 'data-tip': 'Clear', onclick: () => togglePopover('clear', els.clear) }, icon('delete_sweep'));
    els.reset = h('button', { class: 'btn', type: 'button', 'aria-label': 'Reset page', 'data-tip': 'Restore the original page', onclick: () => resetPage() }, icon('restart_alt'));
    els.collab = h('button', { class: 'btn menu', type: 'button', 'aria-label': 'Collaborate', 'data-tip': 'Edit together in your meeting', onclick: () => togglePopover('collab', els.collab) }, icon('group'));
    els.save = h('button', { class: 'btn menu', type: 'button', 'aria-label': 'Save and export', 'data-tip': 'Save and export', onclick: () => togglePopover('save', els.save) }, icon('download'));
    els.min = h('button', { class: 'btn', type: 'button', 'aria-label': 'Minimize', 'data-tip': 'Minimize to a bubble (every tab)', onclick: () => U.setMinimized(true) }, icon('collapse_content'));
    els.close = h('button', { class: 'btn', type: 'button', 'aria-label': 'Close editor', 'data-tip': 'Close editor in every tab (edits stay)', 'data-key': 'Alt+Shift+E', onclick: () => U.close({ reason: 'user' }) }, icon('close'));
    bar.append(els.undo, els.redo, h('div', { class: 'sep' }), els.clear, els.reset, els.collab, els.save, h('div', { class: 'sep' }), els.min, els.close);
    els.layer.append(bar);
    dragBar(handle);
  }

  // ---------- Toolbar positions ----------
  // bottom (default) and top: horizontal, centered; left and right: vertical, against the edge;
  // free: horizontal where it was dropped. Drag the handle (an edge shows where it docks) or click
  // it for the list. Saved for every page.
  const DOCKS = { bottom: ['splitscreen_bottom', 'Bottom'], top: ['keyboard_arrow_up', 'Top'], left: ['chevron_left', 'Left side'], right: ['chevron_right', 'Right side'], free: ['open_with', 'Floating'] };
  U.dock = 'bottom';
  function placeToolbar() {
    const bar = els.bar;
    if (!DOCKS[U.dock]) U.dock = 'bottom';
    const vertical = U.dock === 'left' || U.dock === 'right';
    bar.classList.toggle('vertical', vertical);
    const r = bar.getBoundingClientRect();
    const w = r.width || (vertical ? 56 : 760), hh = r.height || (vertical ? 700 : 56);
    let x, y;
    if (U.dock === 'left') { x = 8; y = (innerHeight - hh) / 2; }
    else if (U.dock === 'right') { x = innerWidth - w - 8; y = (innerHeight - hh) / 2; }
    else if (U.dock === 'top') { x = (innerWidth - w) / 2; y = 8; }
    else if (U.dock === 'free' && Number.isFinite(U.barPos?.x)) { x = U.barPos.x; y = U.barPos.y; }
    else { x = (innerWidth - w) / 2; y = innerHeight - hh - 24; }
    x = Math.min(Math.max(8, x), Math.max(8, innerWidth - w - 8));
    y = Math.min(Math.max(8, y), Math.max(8, innerHeight - hh - 8));
    bar.style.left = `${Math.round(x)}px`; bar.style.top = `${Math.round(y)}px`;
    if (U.dock === 'free') U.barPos = { x, y };
    placeBubble();
  }

  // ---------- Minimized: a floating bubble ----------
  // The toolbar collapses into a bubble where it was docked and grows back from it (a morphing
  // animation: the same dark shape changes size and corners). Global: minimizing in one tab
  // minimizes every tab, and new tabs open minimized ("peToolbarMin").
  S.min = false;
  const BUBBLE = 56;
  // Where the person left the bubble (dragged, then stuck to the nearest side), for every tab.
  U.bubblePos = null; // { side: 'left' | 'right', y: fraction of the height }
  function bubbleRect() {
    let x, y;
    if (U.bubblePos && (U.bubblePos.side === 'left' || U.bubblePos.side === 'right') && Number.isFinite(U.bubblePos.y)) {
      x = U.bubblePos.side === 'left' ? 12 : innerWidth - BUBBLE - 12;
      y = U.bubblePos.y * innerHeight - BUBBLE / 2;
    } else if (U.dock === 'left') { x = 8; y = innerHeight / 2 - BUBBLE / 2; }
    else if (U.dock === 'right') { x = innerWidth - BUBBLE - 8; y = innerHeight / 2 - BUBBLE / 2; }
    else if (U.dock === 'top') { x = innerWidth / 2 - BUBBLE / 2; y = 8; }
    else if (U.dock === 'free' && Number.isFinite(U.barPos?.x)) { x = U.barPos.x; y = U.barPos.y; }
    else { x = innerWidth / 2 - BUBBLE / 2; y = innerHeight - BUBBLE - 24; }
    x = Math.min(Math.max(8, x), innerWidth - BUBBLE - 8); y = Math.min(Math.max(8, y), innerHeight - BUBBLE - 8);
    return new DOMRect(x, y, BUBBLE, BUBBLE);
  }
  function ensureBubble() {
    if (!els.bubble) {
      els.bubble = h('button', { class: 'bubble', type: 'button', 'aria-label': 'Open the editor toolbar', 'data-tip': 'Click to open, drag to move', hidden: true }, icon('stylus_note'));
      els.layer.append(els.bubble);
      dragBubble(els.bubble);
    }
    return els.bubble;
  }
  // Drag the bubble anywhere; released, it settles against the nearest side. A click opens the toolbar.
  function dragBubble(bubble) {
    bubble.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); U.setMinimized(false); } });
    bubble.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const r = bubble.getBoundingClientRect();
      const dx = e.clientX - r.left, dy = e.clientY - r.top, start = { x: e.clientX, y: e.clientY };
      let moved = false;
      bubble.setPointerCapture(e.pointerId);
      const move = (ev) => {
        if (!moved && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 5) return;
        if (!moved) { moved = true; bubble.classList.remove('settling'); bubble.classList.add('dragging'); }
        bubble.style.left = `${Math.min(Math.max(4, ev.clientX - dx), innerWidth - BUBBLE - 4)}px`;
        bubble.style.top = `${Math.min(Math.max(4, ev.clientY - dy), innerHeight - BUBBLE - 4)}px`;
      };
      const up = () => {
        bubble.removeEventListener('pointermove', move); bubble.removeEventListener('pointerup', up); bubble.removeEventListener('pointercancel', up);
        bubble.classList.remove('dragging');
        if (!moved) { U.setMinimized(false); return; }
        const now = bubble.getBoundingClientRect();
        const center = now.top + BUBBLE / 2;
        U.bubblePos = { side: now.left + BUBBLE / 2 < innerWidth / 2 ? 'left' : 'right', y: Math.min(Math.max(BUBBLE / 2 + 8, center), innerHeight - BUBBLE / 2 - 8) / innerHeight };
        bubble.classList.add('settling');
        placeBubble();
        setTimeout(() => bubble.classList.remove('settling'), 360);
        try { void chrome.storage.local.set({ peBubblePos: U.bubblePos }); } catch {}
      };
      bubble.addEventListener('pointermove', move); bubble.addEventListener('pointerup', up); bubble.addEventListener('pointercancel', up);
    });
  }
  function placeBubble() {
    if (!els.bubble) return;
    const r = bubbleRect();
    els.bubble.style.left = `${r.left}px`; els.bubble.style.top = `${r.top}px`;
  }
  const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  function morph(from, to, toBubble) {
    const shape = h('div', { class: 'morph' }, icon('stylus_note'));
    els.layer.append(shape);
    const at = (r, radius) => ({ left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, borderRadius: radius });
    const bar = U.dock === 'left' || U.dock === 'right' ? '28px' : '20px';
    const grow = shape.animate([at(from, toBubble ? bar : '28px'), at(to, toBubble ? '28px' : bar)], { duration: 380, easing: 'cubic-bezier(.2,0,0,1)', fill: 'forwards' });
    shape.firstChild.animate(toBubble ? [{ opacity: 0, transform: 'scale(.5) rotate(-30deg)' }, { opacity: 1, transform: 'none' }] : [{ opacity: 1 }, { opacity: 0, transform: 'scale(.6)' }],
      { duration: toBubble ? 260 : 140, delay: toBubble ? 140 : 0, easing: 'cubic-bezier(.2,0,0,1)', fill: 'forwards' });
    return grow.finished.catch(() => {}).then(() => shape.remove());
  }
  let morphRun = 0;
  async function applyMinimized(animate) {
    if (!els.bar || !S.open) return;
    const bubble = ensureBubble();
    const run = ++morphRun;
    if (S.min) {
      if (els.bar.hidden) { placeBubble(); bubble.hidden = false; return; }
      closePopover();
      if (S.tool !== 'browse') U.setTool('browse');
      const from = els.bar.getBoundingClientRect(), to = bubbleRect();
      placeBubble();
      els.bar.hidden = true;
      if (animate && !reducedMotion()) { bubble.hidden = true; await morph(from, to, true); }
      if (run === morphRun && S.min) bubble.hidden = false;
    } else {
      if (!els.bar.hidden) { bubble.hidden = true; return; }
      const from = bubble.hidden ? bubbleRect() : bubble.getBoundingClientRect();
      bubble.hidden = true;
      els.bar.style.animation = 'none';
      els.bar.hidden = false;
      placeToolbar();
      const to = els.bar.getBoundingClientRect();
      if (animate && !reducedMotion()) {
        els.bar.style.visibility = 'hidden';
        await morph(from, to, false);
        if (run !== morphRun) return;
        els.bar.style.visibility = '';
        els.bar.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' });
      }
    }
  }
  U.setMinimized = (on) => {
    S.min = !!on;
    try { void chrome.storage.local.set({ peToolbarMin: S.min }); } catch {}
    void applyMinimized(true);
  };
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && 'peBubblePos' in changes) { U.bubblePos = changes.peBubblePos.newValue || null; placeBubble(); }
    if (area !== 'local' || !('peToolbarMin' in changes) || !S.open) return;
    const next = !!changes.peToolbarMin.newValue;
    if (next === S.min) return;
    S.min = next;
    void applyMinimized(!document.hidden);
  });
  U.setDock = (dock, pos) => {
    if (!DOCKS[dock]) return;
    U.dock = dock;
    if (pos) U.barPos = pos;
    closePopover();
    placeToolbar();
    try { void chrome.storage.local.set({ peToolbarDock: { dock, pos: U.barPos || null } }); } catch {}
  };
  const EDGE = 56;
  function zoneAt(x, y) {
    if (x < EDGE) return 'left';
    if (x > innerWidth - EDGE) return 'right';
    if (y < EDGE) return 'top';
    if (y > innerHeight - EDGE) return 'bottom';
    return null;
  }
  function hintRect(zone) {
    if (zone === 'left') return [8, innerHeight * 0.12, 60, innerHeight * 0.76];
    if (zone === 'right') return [innerWidth - 68, innerHeight * 0.12, 60, innerHeight * 0.76];
    if (zone === 'top') return [innerWidth * 0.2, 8, innerWidth * 0.6, 60];
    return [innerWidth * 0.2, innerHeight - 84, innerWidth * 0.6, 60];
  }
  function dragBar(handle) {
    handle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const bar = els.bar;
      const start = { x: e.clientX, y: e.clientY };
      let moving = false, dx = 0, dy = 0, zone = null, hint = null;
      handle.setPointerCapture(e.pointerId);
      const move = (ev) => {
        if (!moving) {
          if (Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 5) return;
          moving = true;
          closePopover();
          // While dragged it is the horizontal toolbar, held by its handle.
          bar.classList.remove('vertical');
          const r = bar.getBoundingClientRect();
          dx = 12; dy = r.height / 2;
          bar.classList.add('dragging');
          hint = h('div', { class: 'dockhint', hidden: true });
          els.layer.prepend(hint);
        }
        const r = bar.getBoundingClientRect();
        const x = Math.min(Math.max(8, ev.clientX - dx), innerWidth - r.width - 8);
        const y = Math.min(Math.max(8, ev.clientY - dy), innerHeight - r.height - 8);
        bar.style.left = `${x}px`; bar.style.top = `${y}px`;
        zone = zoneAt(ev.clientX, ev.clientY);
        hint.hidden = !zone;
        if (zone) { const [hx, hy, hw, hh] = hintRect(zone); Object.assign(hint.style, { left: `${hx}px`, top: `${hy}px`, width: `${hw}px`, height: `${hh}px` }); }
      };
      const up = () => {
        handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', up); handle.removeEventListener('pointercancel', up);
        if (!moving) { togglePopover('dock', handle); return; }
        bar.classList.remove('dragging');
        hint?.remove();
        const r = bar.getBoundingClientRect();
        U.setDock(zone || 'free', zone ? null : { x: r.left, y: r.top });
      };
      handle.addEventListener('pointermove', move); handle.addEventListener('pointerup', up); handle.addEventListener('pointercancel', up);
    });
  }
  function makeDraggable(handle, target, onEnd) {
    handle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      closePopover();
      const r = target.getBoundingClientRect();
      const dx = e.clientX - r.left, dy = e.clientY - r.top;
      handle.setPointerCapture(e.pointerId);
      target.classList.add('dragging');
      const move = (ev) => {
        const x = Math.min(Math.max(8, ev.clientX - dx), innerWidth - r.width - 8);
        const y = Math.min(Math.max(8, ev.clientY - dy), innerHeight - r.height - 8);
        target.style.left = `${x}px`; target.style.top = `${y}px`; target.style.right = 'auto';
        if (target === els.bar) U.barPos = { x, y };
      };
      const up = () => {
        handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', up); handle.removeEventListener('pointercancel', up);
        target.classList.remove('dragging');
        const nr = target.getBoundingClientRect();
        onEnd?.({ x: nr.left, y: nr.top });
      };
      handle.addEventListener('pointermove', move); handle.addEventListener('pointerup', up); handle.addEventListener('pointercancel', up);
    });
  }
  U.makeDraggable = makeDraggable;

  function updateToolbar() {
    U.pushState?.();
    if (!els.bar) return;
    for (const [name, b] of Object.entries(els.tools)) b.setAttribute('aria-pressed', String(S.tool === name));
    els.tools.pen.style.setProperty('--swatch', S.color);
    els.tools.highlighter.style.setProperty('--swatch', S.hlColor);
    els.undo.disabled = !PE.canUndo();
    els.redo.disabled = !PE.canRedo();
    els.reset.disabled = !PE.hasPageChanges();
    els.collab.querySelector('.live')?.remove();
    if (PE.collab?.session || PE.stream?.id) els.collab.append(h('span', { class: 'live' }));
  }
  U.updateToolbar = updateToolbar;

  // ---------- Tooltips ----------
  function wireTooltips(shadow) {
    const tip = h('div', { class: 'tip', role: 'tooltip' });
    root.append(tip);
    let timer = 0, current = null;
    const hide = () => { clearTimeout(timer); tip.classList.remove('show'); current = null; };
    shadow.addEventListener('pointerover', (e) => {
      const target = e.target.closest?.('[data-tip]');
      if (target === current) return;
      hide();
      if (!target || target.getAttribute('aria-expanded') === 'true') return;
      current = target;
      timer = setTimeout(() => {
        tip.replaceChildren(target.dataset.tip, ...(target.dataset.key ? [h('kbd', {}, target.dataset.key)] : []));
        const r = target.getBoundingClientRect();
        tip.style.left = '0px'; tip.style.top = '0px';
        const tr = tip.getBoundingClientRect();
        const vbar = target.closest('.bar.vertical');
        if (vbar) {
          const br = vbar.getBoundingClientRect(), toRight = br.left < innerWidth / 2;
          tip.style.left = `${toRight ? br.right + 10 : br.left - tr.width - 10}px`;
          tip.style.top = `${r.top + r.height / 2 - tr.height / 2}px`;
        } else {
          const above = r.top > innerHeight / 2;
          tip.style.left = `${Math.min(Math.max(8, r.left + r.width / 2 - tr.width / 2), innerWidth - tr.width - 8)}px`;
          tip.style.top = `${above ? r.top - tr.height - 8 : r.bottom + 8}px`;
        }
        tip.classList.add('show');
      }, 450);
    });
    shadow.addEventListener('pointerout', (e) => { if (!e.relatedTarget || !current?.contains(e.relatedTarget)) hide(); });
    shadow.addEventListener('pointerdown', hide, true);
  }

  // ---------- Snackbar ----------
  let snackTimer = 0;
  let toastAction = null;
  U.toast = (text, { action, onAction, ms = 5000 } = {}) => {
    if (U.panelPort) {
      toastAction = onAction || null;
      try { U.panelPort.postMessage({ type: 'toast', text, action: action || null }); } catch {}
      if (root?.classList.contains('presenting')) return;
    }
    if (!root) return;
    els.snack?.remove();
    clearTimeout(snackTimer);
    const s = els.snack = h('div', { class: 'snack', role: 'status' }, h('span', {}, text));
    if (action) s.append(h('button', { type: 'button', onclick: () => { s.remove(); onAction?.(); } }, action));
    s.append(h('button', { type: 'button', 'aria-label': 'Dismiss', style: 'padding:0 8px;color:#444746;display:grid;place-items:center', onclick: () => s.remove() }, icon('close', 20)));
    root.append(s);
    snackTimer = setTimeout(() => s.remove(), ms);
  };

  // ---------- Popovers (tool options and menus) ----------
  let popover = null;
  function closePopover() {
    if (!popover) return;
    popover.anchor?.setAttribute('aria-expanded', 'false');
    popover.el.remove();
    popover = null;
  }
  U.closePopover = closePopover;
  function togglePopover(name, anchor) {
    if (popover?.name === name) { closePopover(); return; }
    openPopover(name, anchor);
  }
  function openPopover(name, anchor, at) {
    closePopover();
    const make = U.menus[name];
    if (!make) return;
    const el = make();
    if (!el) return;
    el.classList.add('pop');
    els.layer.append(el);
    popover = { name, anchor, el };
    anchor?.setAttribute('aria-expanded', 'true');
    positionPopover(el, anchor, at);
  }
  U.openPopover = openPopover;
  function positionPopover(el, anchor, at) {
    const pr = el.getBoundingClientRect();
    let x, y, origin;
    if (at) { x = at.x; y = at.y; origin = '0 0'; }
    else if (anchor.closest?.('.bar.vertical')) {
      const r = anchor.getBoundingClientRect(), br = anchor.closest('.bar').getBoundingClientRect();
      const toRight = br.left < innerWidth / 2;
      x = toRight ? br.right + 12 : br.left - pr.width - 12;
      y = r.top + r.height / 2 - pr.height / 2;
      origin = toRight ? '0 50%' : '100% 50%';
    } else {
      const r = anchor.getBoundingClientRect();
      const below = r.top < innerHeight / 2;
      x = r.left + r.width / 2 - pr.width / 2;
      y = below ? r.bottom + 12 : r.top - pr.height - 12;
      origin = below ? '50% 0' : '50% 100%';
    }
    x = Math.min(Math.max(8, x), innerWidth - pr.width - 8);
    y = Math.min(Math.max(8, y), innerHeight - pr.height - 8);
    el.style.left = `${x}px`; el.style.top = `${y}px`; el.style.setProperty('--origin', origin);
  }
  U.refreshPopover = () => { if (popover) { const { name, anchor } = popover; const at = popover.el.style.left && !anchor ? { x: parseFloat(popover.el.style.left), y: parseFloat(popover.el.style.top) } : null; openPopover(name, anchor, at); } };
  U.menus = {};
  U.menus.dock = () => {
    const menu = h('div', { role: 'menu' });
    menu.append(h('p', { class: 'note' }, 'Toolbar position. You can also drag it to an edge.'));
    for (const [key, [ic, label]] of Object.entries(DOCKS)) {
      const item = U.mi(ic, label, () => U.setDock(key, key === 'free' ? U.barPos || { x: (innerWidth - 760) / 2, y: innerHeight / 2 } : null));
      if (U.dock === key) item.append(h('span', { class: 'k' }, icon('check', 18)));
      menu.append(item);
    }
    return menu;
  };
  /** A menu item. */
  U.mi = (ic, label, onClick, { key, danger, disabled } = {}) => h('button', { class: `mi${danger ? ' danger' : ''}`, type: 'button', disabled: !!disabled,
    onclick: () => { closePopover(); onClick(); } }, ic ? icon(ic) : null, h('span', {}, label), key ? h('span', { class: 'k' }, key) : null);

  // ---------- Dialogs ----------
  U.dialog = ({ title, text, body, okLabel = 'Apply', onOk, cancelLabel = 'Cancel' }) => {
    const scrim = h('div', { class: 'scrim' });
    const close = () => { scrim.remove(); U.dialogOpen = false; };
    const ok = h('button', { class: 'fbtn', type: 'button', onclick: () => { if (onOk?.() !== false) close(); } }, okLabel);
    const dlg = h('div', { class: 'dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('h2', {}, title), text ? h('p', {}, text) : null, body || null,
      h('div', { class: 'acts' }, h('button', { class: 'tbtn', type: 'button', onclick: close }, cancelLabel), ok));
    scrim.append(dlg);
    scrim.addEventListener('pointerdown', (e) => { if (e.target === scrim) close(); });
    scrim.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
    root.append(scrim);
    U.dialogOpen = true;
    setTimeout(() => (dlg.querySelector('textarea,input,select') || ok).focus(), 30);
    return { close };
  };

  // ---------- Hit testing ----------
  /** The page element under a viewport point, never ours. */
  U.elementAt = (x, y) => {
    for (const el of document.elementsFromPoint(x, y)) {
      if (PE.isOwn(el) || el === document.documentElement) continue;
      return el;
    }
    return null;
  };
  const distToSeg = (px, py, ax, ay, bx, by) => {
    const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  };
  /** The annotation under a page point (topmost first). */
  U.annotAt = (px, py, tol = 6) => {
    const items = [...PE.annots.values()].reverse();
    for (const it of items) {
      if (it.hidden) continue;
      const node = PE.annotNode(it.id);
      const r = node ? node.getBoundingClientRect() : null;
      const x = r ? r.left + scrollX : it.x, y = r ? r.top + scrollY : it.y, w = r ? r.width : it.w, hh = r ? r.height : it.h;
      const pad = tol + (it.width || 0) / 2;
      if (px < x - pad || px > x + w + pad || py < y - pad || py > y + hh + pad) continue;
      if ((it.type === 'pen' || it.type === 'hl' || it.type === 'line' || it.type === 'arrow') && it.pts?.length) {
        const pts = it.pts.map(([nx, ny]) => [x + nx * w, y + ny * hh]);
        if (pts.length === 1) { if (Math.hypot(px - pts[0][0], py - pts[0][1]) <= pad) return it.id; continue; }
        for (let i = 1; i < pts.length; i++) if (distToSeg(px, py, ...pts[i - 1], ...pts[i]) <= pad) return it.id;
        continue;
      }
      return it.id;
    }
    return null;
  };

  // ---------- Selection ----------
  // A target is { el } (page element) or { id } (annotation).
  const sameTarget = (a, b) => (a.el && a.el === b.el) || (a.id && a.id === b.id);
  U.rectOf = (t) => (t.el ? t.el.getBoundingClientRect() : PE.annotRect(t.id));
  U.label = (t) => {
    if (t.id) { const it = PE.annots.get(t.id); return it ? ({ pen: 'Drawing', hl: 'Highlight', rect: 'Rectangle', ellipse: 'Ellipse', line: 'Line', arrow: 'Arrow', text: 'Text', note: 'Sticky note', image: 'Image', icon: 'Icon', badge: 'Number', emoji: 'Emoji' })[it.type] : ''; }
    const el = t.el;
    let s = el.localName;
    if (el.id && el.id.length < 24) s += `#${el.id}`;
    else { const cls = [...el.classList].find((c) => c.length < 24 && !/\d{3}/.test(c)); if (cls) s += `.${cls}`; }
    return s;
  };
  function groupOf(t) {
    if (t.el) return t.el.getAttribute('data-pe-group');
    return PE.annots.get(t.id)?.group || null;
  }
  function expandGroup(t) {
    const g = groupOf(t);
    if (!g) return [t];
    const out = [...document.querySelectorAll(`[data-pe-group="${CSS.escape(g)}"]`)].filter((el) => !PE.isOwn(el)).map((el) => ({ el }));
    for (const it of PE.annots.values()) if (it.group === g) out.push({ id: it.id });
    return out;
  }
  U.select = (targets, { add = false, toggle = false } = {}) => {
    let next = add || toggle ? [...S.sel] : [];
    for (const t of targets.flatMap(expandGroup)) {
      const i = next.findIndex((s) => sameTarget(s, t));
      if (i >= 0) { if (toggle) next.splice(i, 1); }
      else next.push(t);
    }
    // A page element and its ancestor are not selected together: keep the last chosen.
    next = next.filter((t, i) => !t.el || !next.some((o, j) => j > i && o.el && (o.el.contains(t.el) || t.el.contains(o.el)) && o.el !== t.el));
    S.sel = next;
    PE.emit('selection', S.sel);
    renderCtx();
  };
  U.isSelected = (t) => S.sel.some((s) => sameTarget(s, t));
  U.clearSelection = () => { if (S.sel.length) { S.sel = []; PE.emit('selection', S.sel); renderCtx(); } };
  function pruneSelection() {
    const before = S.sel.length;
    S.sel = S.sel.filter((t) => (t.el ? t.el.isConnected : PE.annots.has(t.id)));
    if (S.sel.length !== before) { PE.emit('selection', S.sel); renderCtx(); }
  }
  U.unionRect = (targets = S.sel) => {
    let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
    for (const tg of targets) { const rc = U.rectOf(tg); if (!rc) continue; l = Math.min(l, rc.left); t = Math.min(t, rc.top); r = Math.max(r, rc.right); b = Math.max(b, rc.bottom); }
    return l === Infinity ? null : new DOMRect(l, t, r - l, b - t);
  };

  // ---------- Overlay (every frame while open) ----------
  const pool = { boxes: [], handles: [], guides: [] };
  const take = (list, cls, i) => {
    if (!list[i]) { list[i] = h('div', { class: cls }); els.overlay.append(list[i]); }
    const el = list[i]; el.className = cls; el.style.display = '';
    return el;
  };
  const place = (el, r) => { el.style.left = `${r.left}px`; el.style.top = `${r.top}px`; el.style.width = `${r.width}px`; el.style.height = `${r.height}px`; };
  const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
  U.guides = []; // [{ x } | { y }, from, to]
  U.drop = null; // { rect, vertical } | { inside: rect }
  U.draft = null; // element used by tools for a temporary preview
  let looping = false;
  U.kick = () => { if (S.open && !looping) { looping = true; requestAnimationFrame(frame); } };
  function frame() {
    if (!S.open) { looping = false; return; }
    if (S.tool === 'browse' && !S.sel.length && !U.spot?.active() && !S.editing) {
      looping = false;
      for (const list of [pool.boxes, pool.handles, pool.guides]) for (const el of list) el.style.display = 'none';
      els.ctx?.remove(); els.ctx = null;
      return;
    }
    requestAnimationFrame(frame);
    pruneSelection();
    let bi = 0;
    // Hover
    const hov = S.hover && !U.isSelected(S.hover) && (S.hover.el ? S.hover.el.isConnected : PE.annots.has(S.hover.id)) ? S.hover : null;
    if (hov) {
      const r = U.rectOf(hov);
      if (r) {
        const box = take(pool.boxes, 'box hover', bi++); place(box, r);
        let tag = box.firstChild;
        if (!tag) { tag = h('div', { class: 'tag' }); box.append(tag); }
        tag.textContent = `${U.label(hov)}  ${Math.round(r.width)}×${Math.round(r.height)}`;
        tag.classList.toggle('below', r.top < 26);
        tag.style.display = '';
      }
    }
    // Selection
    for (const t of S.sel) {
      const r = U.rectOf(t); if (!r) continue;
      const box = take(pool.boxes, S.sel.length > 1 ? 'box member' : 'box', bi++); place(box, r);
      if (box.firstChild) box.firstChild.style.display = 'none';
    }
    const union = S.sel.length ? U.unionRect() : null;
    if (union && S.sel.length > 1) { const box = take(pool.boxes, 'box', bi++); place(box, union); if (box.firstChild) box.firstChild.style.display = 'none'; }
    // Text being edited
    if (S.editing?.node?.isConnected) { const r = S.editing.node.getBoundingClientRect(); const box = take(pool.boxes, 'box edit', bi++); place(box, new DOMRect(r.left - 4, r.top - 4, r.width + 8, r.height + 8)); if (box.firstChild) box.firstChild.style.display = 'none'; }
    // Insert/reorder drop target
    if (U.drop?.inside) { const box = take(pool.boxes, 'box target', bi++); place(box, U.drop.inside); if (box.firstChild) box.firstChild.style.display = 'none'; }
    for (let i = bi; i < pool.boxes.length; i++) pool.boxes[i].style.display = 'none';
    // Handles (one target, tools that move things)
    const showHandles = union && S.sel.length === 1 && !S.editing && (S.tool === 'select' || S.tool === 'style') && !U.dragging;
    HANDLES.forEach((dir, i) => {
      const hd = take(pool.handles, 'hd', i);
      if (!showHandles) { hd.style.display = 'none'; return; }
      const x = dir.includes('w') ? union.left : dir.includes('e') ? union.right : union.left + union.width / 2;
      const y = dir.includes('n') ? union.top : dir.includes('s') ? union.bottom : union.top + union.height / 2;
      hd.style.left = `${x}px`; hd.style.top = `${y}px`;
      hd.style.cursor = `${dir}-resize`;
      hd.dataset.dir = dir;
    });
    // Guides
    U.guides.forEach((g, i) => {
      const el = take(pool.guides, 'guide', i);
      if (g.x != null) { el.style.left = `${g.x}px`; el.style.top = `${g.from}px`; el.style.width = '1px'; el.style.height = `${g.to - g.from}px`; }
      else { el.style.left = `${g.from}px`; el.style.top = `${g.y}px`; el.style.height = '1px'; el.style.width = `${g.to - g.from}px`; }
    });
    for (let i = U.guides.length; i < pool.guides.length; i++) pool.guides[i].style.display = 'none';
    // Drop line
    if (!els.drop) { els.drop = h('div', { class: 'drop' }); els.overlay.append(els.drop); }
    if (U.drop?.line) {
      const l = U.drop.line;
      els.drop.className = l.vertical ? 'drop v' : 'drop';
      els.drop.style.display = '';
      els.drop.style.left = `${l.x}px`; els.drop.style.top = `${l.y}px`;
      if (l.vertical) { els.drop.style.height = `${l.size}px`; els.drop.style.width = ''; } else { els.drop.style.width = `${l.size}px`; els.drop.style.height = ''; }
    } else els.drop.style.display = 'none';
    // Context bar follows the selection
    positionCtx(union);
    // Holes in the surface: the text being edited takes the pointer.
    updateSurfaceHole();
    U.tick?.();
  }

  function updateSurfaceHole() {
    const node = S.editing?.node;
    if (!node?.isConnected) { els.surface.style.clipPath = ''; return; }
    const r = node.getBoundingClientRect();
    const W = innerWidth, H = innerHeight;
    els.surface.style.clipPath = `path(evenodd, "M0 0H${W}V${H}H0Z M${r.left - 2} ${r.top - 2}h${r.width + 4}v${r.height + 4}h${-(r.width + 4)}Z")`;
  }

  // Resize handles: the drag itself is in tools.js (U.startResize).
  function wireHandles() {
    els.overlay.addEventListener('pointerdown', (e) => {
      const hd = e.target.closest?.('.hd');
      if (!hd || e.button !== 0) return;
      e.preventDefault(); e.stopPropagation();
      closePopover();
      U.startResize?.(e, hd.dataset.dir, hd);
    });
  }

  // ---------- Context bar ----------
  function ctxButton(ic, label, fn, { key, pressed } = {}) {
    return h('button', { class: 'btn', type: 'button', 'aria-label': label, 'data-tip': label, 'data-key': key, 'aria-pressed': pressed == null ? null : String(pressed), onclick: (e) => fn(e) }, icon(ic));
  }
  U.ctxButton = ctxButton;
  function renderCtx() {
    els.ctx?.remove(); els.ctx = null;
    if (!S.open || !S.sel.length || S.editing || !(S.tool === 'select' || S.tool === 'style')) return;
    const items = U.ctxItems?.(S.sel) || [];
    if (!items.length) return;
    const bar = els.ctx = h('div', { class: 'ctx', role: 'toolbar', 'aria-label': 'Selection' });
    const label = S.sel.length === 1 ? U.label(S.sel[0]) : `${S.sel.length} selected`;
    bar.append(h('span', { class: 'label', title: label }, label));
    for (const it of items) bar.append(it === '|' ? h('div', { class: 'sep' }) : it);
    els.layer.append(bar);
    positionCtx(U.unionRect());
  }
  U.renderCtx = renderCtx;
  function positionCtx(union) {
    const bar = els.ctx;
    if (!bar) return;
    if (!union || U.dragging) { bar.style.visibility = 'hidden'; return; }
    bar.style.visibility = '';
    const w = bar.offsetWidth, hh = bar.offsetHeight;
    let x = union.left + union.width / 2 - w / 2;
    let y = union.top - hh - 34;
    if (y < 8) y = union.bottom + 14;
    if (y + hh > innerHeight - 8) y = Math.min(Math.max(8, union.top + 8), innerHeight - hh - 8);
    // Stay clear of the main toolbar.
    const br = els.bar.getBoundingClientRect();
    if (y < br.bottom + 4 && y + hh > br.top - 4 && x < br.right && x + w > br.left) y = br.top > innerHeight / 2 ? br.top - hh - 8 : br.bottom + 8;
    x = Math.min(Math.max(8, x), innerWidth - w - 8);
    bar.style.left = `${Math.round(x)}px`; bar.style.top = `${Math.round(y)}px`;
  }

  // ---------- Surface events → tools ----------
  const pt = (e) => ({ x: e.clientX, y: e.clientY, px: e.clientX + scrollX, py: e.clientY + scrollY, shift: e.shiftKey, alt: e.altKey, mod: e.ctrlKey || e.metaKey, e });
  U.pt = pt;
  function wireSurface() {
    const s = els.surface;
    let active = false;
    s.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      closePopover();
      // A click outside the text being edited only finishes the edit.
      if (S.editing) { U.endEdit(); return; }
      active = true;
      try { s.setPointerCapture(e.pointerId); } catch {}
      PE.tools[S.tool]?.down?.(pt(e));
    });
    s.addEventListener('pointermove', (e) => {
      const p = pt(e);
      PE.collab?.pointer(p.px, p.py, S.tool === 'spotlight' && S.spotMode === 'laser');
      const tool = PE.tools[S.tool];
      if (active) tool?.move?.(p); else tool?.hover?.(p);
    });
    const end = (e) => { if (!active) return; active = false; PE.tools[S.tool]?.up?.(pt(e)); };
    s.addEventListener('pointerup', end);
    s.addEventListener('pointercancel', end);
    s.addEventListener('pointerleave', () => { if (!active) { S.hover = null; } });
    s.addEventListener('dblclick', (e) => PE.tools[S.tool]?.dbl?.(pt(e)));
    s.addEventListener('contextmenu', (e) => { e.preventDefault(); PE.tools[S.tool]?.context?.(pt(e)); });
    // The page under the surface still scrolls.
    s.addEventListener('wheel', (e) => {
      const factor = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1;
      let node = U.elementAt(e.clientX, e.clientY);
      const dx = e.deltaX * factor, dy = (e.shiftKey && !e.deltaX ? 0 : e.deltaY) * factor, sx = e.shiftKey && !e.deltaX ? e.deltaY * factor : dx;
      while (node && node !== document.body && node !== document.documentElement) {
        const cs = getComputedStyle(node);
        const canY = /(auto|scroll|overlay)/.test(cs.overflowY) && node.scrollHeight > node.clientHeight + 1;
        const canX = /(auto|scroll|overlay)/.test(cs.overflowX) && node.scrollWidth > node.clientWidth + 1;
        if ((dy && canY && !(dy < 0 ? node.scrollTop <= 0 : node.scrollTop + node.clientHeight >= node.scrollHeight - 1)) || (sx && canX)) { node.scrollBy({ left: sx, top: dy, behavior: 'instant' }); return; }
        node = node.parentElement;
      }
      (document.scrollingElement || document.documentElement).scrollBy({ left: sx, top: dy, behavior: 'instant' });
    }, { passive: true });
  }
  U.setCursor = (c) => { els.surface.style.cursor = c || 'default'; };

  // ---------- Tools ----------
  PE.tools = PE.tools || {};
  U.setTool = (name) => {
    if (!PE.tools[name]) return;
    closePopover();
    const prev = PE.tools[S.tool];
    if (S.tool !== name) prev?.deactivate?.();
    U.endEdit?.();
    S.tool = name;
    // Picking a tool makes an auto-opened toolbar the person's own: the end of the call leaves it open.
    if (name !== 'browse') S.auto = false;
    S.hover = null;
    U.guides = []; U.drop = null;
    const tool = PE.tools[name];
    if (tool.pass) els.surface.setAttribute('data-pass', ''); else els.surface.removeAttribute('data-pass');
    U.setCursor(tool.cursor);
    tool.activate?.();
    if (!(name === 'select' || name === 'style')) { U.clearSelection(); U.closePanel?.(); }
    updateToolbar();
    renderCtx();
    U.kick();
  };

  // ---------- Keyboard ----------
  const typingTarget = (e) => {
    const n = e.composedPath()[0];
    return !!(n && (n.isContentEditable || /^(input|textarea|select)$/i.test(n.localName || '')));
  };
  function onKey(e) {
    if (!S.open || U.dialogOpen) return;
    // Interact mode: the keyboard belongs to the page (its shortcuts, its own undo).
    if (S.tool === 'browse' && !S.editing) return;
    if (S.editing) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); U.endEdit(); }
      else e.stopPropagation(); // the page's own shortcuts stay out of the text being edited
      return;
    }
    if (typingTarget(e)) return;
    const k = e.key, modKey = e.ctrlKey || e.metaKey;
    let handled = true;
    if (modKey && !e.altKey && k.toLowerCase() === 'z') { if (e.shiftKey) PE.redo(); else PE.undo(); }
    else if (modKey && k.toLowerCase() === 'y') PE.redo();
    else if (k === 'Escape') { if (popover) closePopover(); else if (U.drop || U.dragging) U.cancelDrag?.(); else if (S.sel.length) U.clearSelection(); else if (U.spot?.active()) U.spot.clear(); else U.setTool('select'); }
    else if (U.keys?.(e)) { /* selection shortcuts (tools.js) */ }
    else if (!modKey && !e.altKey) {
      const tool = Object.values(TOOLS).find((t) => Array.isArray(t) && t[3].toLowerCase() === k.toLowerCase());
      if (tool) U.setTool(tool[0]); else handled = false;
    } else handled = false;
    if (handled) { e.preventDefault(); e.stopPropagation(); }
  }

  // ---------- Reset ----------
  function resetPage() {
    if (!PE.resetPage()) { U.toast('The page has no changes to restore.'); return; }
    U.toast('Original page restored. Annotations were kept.', { action: 'Undo', onAction: () => PE.undo() });
  }
  U.resetPage = resetPage;

  // ---------- Open / close ----------
  let topLayerTimer = 0;
  const seenTop = new WeakSet();
  /** auto: opened by itself during a Meet call (Interact mode, at the bottom, no greeting). */
  U.open = async ({ join, auto = false } = {}) => {
    if (S.open) { if (join) PE.collab?.join(join); return; }
    S.auto = auto;
    if (!host) { build(); wireHandles(); }
    try {
      const v = await chrome.storage.local.get(['peToolPrefs', 'peToolbarPos', 'peToolbarDock', 'peAutosave', 'peToolbarMin', 'peBubblePos']);
      S.min = !!v.peToolbarMin;
      U.bubblePos = v.peBubblePos || null;
      Object.assign(S, Object.fromEntries(Object.entries(v.peToolPrefs || {}).filter(([k]) => PREFS.includes(k))));
      PE.autosave = v.peAutosave ?? true;
      const saved = v.peToolbarDock || (v.peToolbarPos ? { dock: 'free', pos: v.peToolbarPos } : null);
      if (saved && DOCKS[saved.dock]) { U.dock = saved.dock; U.barPos = saved.pos || null; }
    } catch {}
    document.documentElement.append(host);
    try { host.showPopover(); } catch {}
    S.open = true;
    // Opened by itself during a call: the saved side or top/bottom, never a loose spot.
    if (auto && U.dock === 'free') U.dock = 'bottom';
    placeToolbar();
    U.setTool(auto || S.min ? 'browse' : S.tool === 'browse' ? 'select' : S.tool);
    void applyMinimized(false);
    addEventListener('keydown', onKey, true);
    addEventListener('resize', onResize);
    U.kick();
    // Dialogs and popovers the page opens later go above ours: bring the editor back on top.
    topLayerTimer = setInterval(() => {
      for (const el of document.querySelectorAll(':modal, :popover-open')) {
        if (PE.isOwn(el) || seenTop.has(el)) continue;
        seenTop.add(el);
        try { host.hidePopover(); host.showPopover(); } catch {}
      }
    }, 800);
    // The meeting room is joined on demand (Collaborate menu, a live session), not by every auto-opened tab.
    if (!auto) PE.collab?.connect();
    if (join) PE.collab?.join(join);
    const restored = await PE.restoreSaved();
    if (restored?.applied) U.toast(`${restored.applied} saved change${restored.applied > 1 ? 's' : ''} restored on this page.`, { action: 'Undo all', onAction: () => { while (PE.canUndo()) PE.undo(); } });
    else if (!join && !auto) U.toast('Editing this page. Your changes stay in this browser only.', { ms: 3500 });
    refreshPresenting();
    updateToolbar();
    PE.emit('open');
  };
  /** reason 'user': the person closed it, so the meeting does not open it again in this tab. */
  U.close = ({ reason = 'api' } = {}) => {
    if (!S.open) return;
    if (reason === 'user') { try { void chrome.runtime.sendMessage({ type: 'PE_DISMISSED' }).catch(() => {}); } catch {} }
    U.endEdit?.();
    PE.tools[S.tool]?.deactivate?.();
    closePopover();
    U.clearSelection();
    U.closePanel?.();
    S.open = false;
    clearInterval(topLayerTimer);
    removeEventListener('keydown', onKey, true);
    removeEventListener('resize', onResize);
    try { host.hidePopover(); } catch {}
    host.remove();
    if (PE.autosave) void PE.save();
    PE.emit('close');
  };
  U.toggle = () => (S.open ? U.close() : U.open());
  function onResize() { placeToolbar(); }

  PE.on('change', () => { if (S.open) { updateToolbar(); pruneSelection(); renderCtx(); U.refreshPanel?.(); } });
  PE.on('collab', () => { if (S.open) { updateToolbar(); if (popover?.name === 'collab') U.refreshPopover(); } });
  PE.on('stream', () => { if (S.open) { updateToolbar(); if (popover?.name === 'collab') U.refreshPopover(); } });
  PE.on('collab-ended', ({ name }) => U.toast(`${name || 'The host'} stopped sharing this page.`));
  PE.on('collab-synced', (r) => U.toast(r.missing ? `Joined. ${r.missing} change${r.missing > 1 ? 's' : ''} could not be applied on your copy of the page.` : 'Joined. You see the same edits as the meeting, live.'));
  PE.on('collab-dropped', () => U.toast('An image was too large to share live with the meeting (48 KB limit). It is saved on your device.'));

  // ---------- Side panel (page-editor/panel.html): the controls outside the shared tab ----------
  U.panelPort = null;
  const panelState = () => ({
    open: S.open, tool: S.tool, color: S.color, width: S.width, hlColor: S.hlColor, hlMode: S.hlMode, textSize: S.textSize, textKind: S.textKind,
    shape: S.shape, fill: S.fill, spotMode: S.spotMode, canUndo: PE.canUndo(), canRedo: PE.canRedo(), pageChanges: PE.hasPageChanges(),
    annots: PE.annots.size, marks: PE.marks.size, host: location.hostname, connected: !!PE.collab?.connected,
    stream: PE.stream ? { on: !!PE.stream.id, edits: !!PE.stream.edits, viewers: [...PE.stream.viewers].map(([id, v]) => ({ name: v.name, color: PE.collab.colorFor(id) })) } : null,
  });
  let stateTimer = 0;
  U.pushState = () => {
    if (!U.panelPort || stateTimer) return;
    stateTimer = setTimeout(() => { stateTimer = 0; try { U.panelPort?.postMessage({ type: 'state', state: panelState() }); } catch {} }, 40);
  };
  const setPresenting = (on) => { root?.classList.toggle('presenting', on); if (on) closePopover(); };
  // Hidden from the page while the side panel has the controls or while Meet presents this tab.
  // A choice of the person wins over hiding for the share: closing the side panel, the shortcut or
  // the right-click menu bring the toolbar back (it is then in the video, as they asked). A new
  // share or the panel opening again hide it again.
  let sharedNow = false, shownByPerson = false;
  const refreshPresenting = () => setPresenting(!!U.panelPort || (sharedNow && !shownByPerson));
  U.setShared = (on) => { if (on && !sharedNow) shownByPerson = false; sharedNow = !!on; refreshPresenting(); };
  U.isHidden = () => !!root?.classList.contains('presenting');
  U.reveal = () => { shownByPerson = true; refreshPresenting(); updateToolbar(); };
  U.panelOpen = () => !!U.panelPort;
  function onPanelCommand(m) {
    switch (m?.cmd) {
      case 'tool': if (PE.tools[m.name]) U.setTool(m.name); break;
      case 'pref':
        if (!PREFS.includes(m.k)) break;
        if (m.k === 'hlMode' || m.k === 'spotMode') PE.tools[S.tool]?.deactivate?.();
        S[m.k] = m.v; savePrefs();
        if (m.k === 'hlMode' || m.k === 'spotMode') U.setTool(S.tool);
        break;
      case 'undo': PE.undo(); break;
      case 'redo': PE.redo(); break;
      case 'clearAnnotations': PE.clearAnnotations(); break;
      case 'clearMarks': PE.clearMarks(); break;
      case 'reset': resetPage(); break;
      case 'spotOff': U.spot?.clear(); break;
      case 'save': void PE.save().then((ok) => ok && U.toast('Saved on this device.', { ms: 2500 })); break;
      case 'streamEdits': PE.stream?.setEdits(!!m.v); break;
      case 'streamStop': PE.stream?.stop(); break;
      case 'toastAction': toastAction?.(); toastAction = null; break;
    }
    updateToolbar();
  }
  chrome.runtime.onConnect.addListener((port) => {
    if (port.name !== 'pe-panel' || port.sender?.id !== chrome.runtime.id || !String(port.sender?.url || '').startsWith(chrome.runtime.getURL('page-editor/panel.html'))) return;
    try { U.panelPort?.disconnect(); } catch {}
    U.panelPort = port;
    shownByPerson = false;
    port.onMessage.addListener(onPanelCommand);
    // The panel closed (its ✕ or Chrome's): the toolbar comes back on the page.
    port.onDisconnect.addListener(() => { if (U.panelPort !== port) return; U.panelPort = null; shownByPerson = true; refreshPresenting(); });
    // Opened by the panel (e.g. after the shared tab went to another page): Interact mode, like an automatic opening.
    void (S.open ? Promise.resolve() : U.open({ auto: true })).then(() => { if (U.panelPort === port) { refreshPresenting(); U.pushState(); } });
  });
  PE.on('stream', () => U.pushState());
  PE.on('collab', () => U.pushState());
  PE.on('change', () => U.pushState());

  // ---------- Messages from the extension (toolbar icon, shortcut, context menu) ----------
  chrome.runtime.onMessage.addListener((m, sender, respond) => {
    if (sender.id !== chrome.runtime.id) return;
    // Shortcut / toolbar icon: a toolbar hidden for the screen share is shown, not closed.
    if (m?.type === 'PE_TOGGLE') {
      const was = S.open;
      if (was && U.isHidden() && !U.panelPort) { U.reveal(); respond({ open: true }); return; }
      if (was && S.min) { U.setMinimized(false); respond({ open: true }); return; }
      if (was) U.close({ reason: 'user' }); else void U.open();
      respond({ open: !was });
    }
    else if (m?.type === 'PE_OPEN') {
      // Right-click "Edit this page" (not the automatic opening): show a hidden toolbar too.
      if (S.open && !m.auto && !m.join && U.isHidden() && !U.panelPort) U.reveal();
      if (S.open && !m.auto && !m.join && S.min) U.setMinimized(false);
      void U.open({ join: typeof m.join === 'string' ? m.join : undefined, auto: !!m.auto && !m.join });
      respond({ open: true });
    }
    else if (m?.type === 'PE_CLOSE') { if (S.open && (S.auto || m.reason === 'sync')) U.close({ reason: m.reason || 'api' }); respond({ open: S.open }); }
    else if (m?.type === 'PE_STATUS') { respond({ open: S.open, changes: PE.history.index, key: PE.pageKey() }); }
  });
})();
