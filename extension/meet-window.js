/* Generic in-call window chrome styled after Meet's dark surfaces.
   Presentational only: callers own layout/geometry and fill `body`.
   Built without HTML parsing because Meet enforces Trusted Types. */
(() => {
  'use strict';
  const SVG = 'http://www.w3.org/2000/svg';
  // Material Symbols-style glyphs on a 24px grid.
  const ICONS = {
    minimize: [['path', {d:'M6 17h12', stroke:'currentColor', 'stroke-width':1.8, 'stroke-linecap':'round'}]],
    maximize: [['rect', {x:5.5, y:5.5, width:13, height:13, rx:1.5, stroke:'currentColor', 'stroke-width':1.8, fill:'none'}]],
    restore: [['rect', {x:4.5, y:8.5, width:11, height:11, rx:1.5, stroke:'currentColor', 'stroke-width':1.8, fill:'none'}], ['path', {d:'M8.5 5.5h8.5a1.5 1.5 0 0 1 1.5 1.5v8.5', stroke:'currentColor', 'stroke-width':1.8, fill:'none'}]],
    back: [['path', {d:'M7.83 13l5.59 5.59L12 20l-8-8 8-8 1.41 1.41L7.83 11H20v2Z', fill:'currentColor'}]],
    close: [['path', {d:'M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12Z', fill:'currentColor'}]],
    check: [['path', {d:'M5 12.5l4.5 4.5L19 7.5', stroke:'currentColor', 'stroke-width':1.8, fill:'none', 'stroke-linecap':'round', 'stroke-linejoin':'round'}]],
  };
  function icon(name) {
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('fill', 'none');
    for (const [tag, attributes] of ICONS[name]) {
      const shape = document.createElementNS(SVG, tag);
      for (const [key, value] of Object.entries(attributes)) shape.setAttribute(key, String(value));
      svg.append(shape);
    }
    return svg;
  }
  // Meet's own dark palette (Material 3), measured on its side panel: surface-container #1e1f20 (panel
  // background), -high #282a2c, on-surface #e3e3e3, on-surface-variant #c4c7c5, outline-variant
  // #444746, primary #a8c7fa. ui.js replaces them with Meet's live values (MeetMap.theme()).
  const CSS = `
    .meet-window { --mw-surface:var(--me-1e1f20,#1e1f20); --mw-surface-raised:var(--me-282a2c,#282a2c); --mw-on-surface:var(--me-e3e3e3,#e3e3e3); --mw-muted:var(--me-c4c7c5,#c4c7c5); --mw-outline:var(--me-444746,#444746); --mw-hover:color-mix(in srgb,var(--mw-on-surface) 8%,transparent); --mw-pressed:color-mix(in srgb,var(--mw-on-surface) 12%,transparent); --mw-icon-hover:color-mix(in srgb,var(--mw-muted) 8%,transparent); --mw-icon-pressed:color-mix(in srgb,var(--mw-muted) 12%,transparent); --mw-focus:var(--me-a8c7fa,#a8c7fa); --mw-accent:var(--me-a8c7fa,#a8c7fa);
      position:fixed; box-sizing:border-box; display:flex; flex-direction:column; overflow:hidden; overscroll-behavior:contain;
      border:1px solid var(--me-panel-border,var(--mw-outline)); border-radius:16px; background:var(--mw-surface); color:var(--mw-on-surface);
      font:400 14px/20px "Google Sans",Roboto,Arial,sans-serif; box-shadow:var(--me-panel-shadow,0 4px 8px 3px #00000026,0 1px 3px #0000004d); }
    .meet-window[hidden] { display:none!important; }
    :where(.meet-window) :where(button) { all:unset; box-sizing:border-box; cursor:pointer; }
    .meet-window button:focus-visible { outline:2px solid var(--mw-focus); outline-offset:2px; }
    .meet-window svg { width:24px; height:24px; pointer-events:none; flex:none; }
    /* Like Meet's panel header: 40 px buttons 12 px from the edges, a 64 px band. */
    .meet-window-header { position:relative; flex:0 0 auto; display:flex; align-items:center; gap:4px; height:64px; padding:0 12px; box-sizing:border-box; background:var(--me-window-header-bg,transparent); box-shadow:inset 0 -1px var(--me-window-divider,transparent); }
    .meet-window-icon { display:grid; place-items:center; flex:none; width:var(--me-window-control-size,40px); height:var(--me-window-control-size,40px); border-radius:50%; color:var(--mw-muted); transition:background-color 120ms; }
    .meet-window-icon:hover { background:var(--mw-icon-hover); }
    .meet-window-icon:active { background:var(--mw-icon-pressed); }
    /* A tool of Meeting tools: back arrow, title and close, like Meet's Timer (2026-11-22). */
    .meet-window-back[hidden] { display:none!important; }
    .meet-window[data-tool][data-mode="docked"] .meet-window-header > .meet-window-icon:is(.meet-window-minimize,.meet-window-maximize) { display:none; }
    .meet-window[data-tool] .meet-window-drag { padding-inline-start:8px; }
    .meet-window-close-glyph {
      width:24px; height:24px; pointer-events:none;
      font:400 24px/1 "Google Material Icons"; font-feature-settings:"liga"; -webkit-font-smoothing:antialiased;
      letter-spacing:normal; text-transform:none; white-space:nowrap; direction:ltr;
    }
    .meet-window-drag { flex:1 1 auto; align-self:stretch; min-width:0; display:flex; align-items:center; padding:0 8px; border-radius:8px; font:var(--me-window-title-weight,400) 18px/24px "Google Sans",Roboto,Arial,sans-serif; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; touch-action:none; user-select:none; }
    .meet-window:not([data-mode="stage"]) .meet-window-drag { cursor:grab; }
    .meet-window[data-gesture="move"] .meet-window-drag { cursor:grabbing; }
    .meet-window-body { position:relative; flex:1 1 auto; min-height:0; overflow:auto; overscroll-behavior:contain; padding:0 16px 16px; }
    /* Like Meet's menus: 48 px items inset 4 px, 24 px icon, 16 px Roboto label. */
    .meet-window-menu { position:absolute; z-index:3; top:60px; left:12px; min-width:232px; padding:4px; border-radius:12px; background:var(--mw-surface-raised); box-shadow:0 2px 6px 2px #00000026,0 1px 2px #0000004d; }
    .meet-window-menu[hidden] { display:none!important; }
    .meet-window-menu button { display:flex; align-items:center; gap:16px; width:100%; height:48px; padding:0 12px; border-radius:4px; color:var(--mw-on-surface); font:400 16px/24px Roboto,Arial,sans-serif; }
    .meet-window-menu button:hover, .meet-window-menu button:focus-visible { background:var(--mw-hover); outline:none; }
    .meet-window-menu button svg { visibility:hidden; color:var(--mw-accent); }
    .meet-window-menu button[aria-checked="true"] svg { visibility:visible; }
    .meet-window-menu hr { margin:4px 0; border:0; border-top:1px solid var(--mw-outline); }
    .meet-window .edge-handle { position:absolute; z-index:2; padding:0; touch-action:none; user-select:none; transition:background-color 120ms; }
    .meet-window .edge-handle:hover, .meet-window .edge-handle:focus-visible { background:#a8c7fa40; outline:none; }
    .meet-window .edge-w { left:0; top:16px; bottom:16px; width:6px; cursor:ew-resize; }
    .meet-window .edge-e { right:0; top:16px; bottom:16px; width:6px; cursor:ew-resize; }
    .meet-window .edge-n { top:0; left:16px; right:16px; height:6px; cursor:ns-resize; }
    .meet-window .edge-s { bottom:0; left:16px; right:16px; height:6px; cursor:ns-resize; }
    .meet-window .resize-handle { display:none; position:absolute; z-index:2; right:0; bottom:0; width:16px; height:16px; cursor:nwse-resize; touch-action:none; user-select:none; border-bottom-right-radius:16px; }
    .meet-window .resize-handle:hover { background:radial-gradient(circle at 100% 100%,#a8c7fa66 0 6px,transparent 7px); }
    .meet-window[data-gesture] { user-select:none; }
    @media (prefers-reduced-motion:reduce) { .meet-window * { transition:none!important; } }
  `;
  function create({id = 'meet-window', label = 'Window', title = ''} = {}) {
    const style = document.createElement('style');
    style.textContent = CSS;
    const element = document.createElement('section');
    element.className = 'meet-window'; element.id = id; element.hidden = true;
    element.setAttribute('role', 'region'); element.setAttribute('aria-label', label);
    const iconButton = (name, text) => {
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'meet-window-icon'; button.title = text;
      button.setAttribute('aria-label', text); button.append(icon(name)); return button;
    };
    const header = document.createElement('div');
    header.className = 'meet-window-header';
    // The title opens the layout menu and also serves as the drag handle.
    const dragHandle = document.createElement('button');
    dragHandle.type = 'button'; dragHandle.className = 'meet-window-drag';
    dragHandle.setAttribute('aria-label', 'Window options');
    dragHandle.setAttribute('aria-haspopup', 'menu');
    dragHandle.setAttribute('aria-expanded', 'false');
    dragHandle.title = 'Window options. Drag to move or use the arrow keys when floating.';
    const heading = document.createElement('span');
    heading.textContent = title; dragHandle.append(heading);
    const minimize = iconButton('minimize', 'Minimize window');
    const maximize = iconButton('maximize', 'Maximize window');
    minimize.classList.add('meet-window-minimize'); maximize.classList.add('meet-window-maximize');
    const close = iconButton('close', 'Close window');
    // Shown for windows that are one of Meeting tools (setBack): returns to the tools list.
    const back = iconButton('back', 'Back');
    back.classList.add('meet-window-back'); back.hidden = true;
    function matchNativeCloseIcon() {
      const loaded = [...document.fonts].some(({ family, status }) =>
        status === 'loaded' && family.replace(/["']/g, '') === 'Google Material Icons');
      if (!loaded) return;
      for (const [button, name] of [[close, 'close'], [back, 'arrow_back']]) {
        const glyph = document.createElement('i');
        glyph.className = 'meet-window-close-glyph';
        glyph.setAttribute('aria-hidden', 'true');
        glyph.textContent = name;
        button.replaceChildren(glyph);
      }
      document.fonts.removeEventListener('loadingdone', matchNativeCloseIcon);
    }
    // Meet may finish loading its icon font after the extension creates its windows.
    document.fonts.addEventListener('loadingdone', matchNativeCloseIcon);
    matchNativeCloseIcon();
    const menu = document.createElement('div');
    menu.className = 'meet-window-menu'; menu.hidden = true;
    menu.setAttribute('role', 'menu'); menu.setAttribute('aria-label', 'Window options');
    menu.id = `${id}-menu`;
    dragHandle.setAttribute('aria-controls', menu.id);
    header.append(back, dragHandle, minimize, maximize, close, menu);
    const body = document.createElement('div');
    body.className = 'meet-window-body';
    const resizeHandle = document.createElement('button');
    resizeHandle.type = 'button'; resizeHandle.className = 'resize-handle';
    resizeHandle.setAttribute('aria-label', 'Resize window');
    resizeHandle.title = 'Drag to resize. Use the arrow keys.';
    element.append(header, body, resizeHandle);
    const edgeHandles = [];
    for (const [edge, name] of [['w','left'],['e','right'],['n','top'],['s','bottom']]) {
      const handle = document.createElement('button');
      handle.type = 'button'; handle.className = `edge-handle edge-${edge}`; handle.dataset.edge = edge;
      handle.setAttribute('aria-label', `Resize from ${name} edge`);
      handle.title = 'Drag to resize or use the arrow keys.';
      element.append(handle); edgeHandles.push(handle);
    }

    let onSelect = () => {};
    function items() { return [...menu.querySelectorAll('[role^="menuitem"]')]; }
    function setMenuOpen(open, focus = true) {
      if (menu.hidden === !open) return;
      menu.hidden = !open; dragHandle.setAttribute('aria-expanded', String(open));
      if (open && focus) (items().find(i => i.getAttribute('aria-checked') === 'true') || items()[0])?.focus({preventScroll:true});
      else if (!open && focus) dragHandle.focus({preventScroll:true});
    }
    /** entries: [{value,label,group?}] radio items, or {value,label,action:true} plain items, or 'separator'. */
    function setMenu(entries, select) {
      onSelect = select; menu.replaceChildren();
      for (const entry of entries) {
        if (entry === 'separator') { menu.append(document.createElement('hr')); continue; }
        const item = document.createElement('button');
        item.type = 'button'; item.tabIndex = -1; item.dataset.value = entry.value;
        item.setAttribute('role', entry.action ? 'menuitem' : 'menuitemradio');
        if (!entry.action) item.setAttribute('aria-checked', 'false');
        const text = document.createElement('span'); text.textContent = entry.label;
        item.append(icon('check'), text);
        item.addEventListener('click', () => { setMenuOpen(false); onSelect(entry.value); });
        menu.append(item);
      }
    }
    function setChecked(value) {
      for (const item of items()) if (item.getAttribute('role') === 'menuitemradio') item.setAttribute('aria-checked', String(item.dataset.value === value));
    }
    dragHandle.addEventListener('click', event => {
      if (!event.defaultPrevented && event.detail <= 1) setMenuOpen(menu.hidden);
    });
    menu.addEventListener('keydown', event => {
      const list = items(), index = list.indexOf(event.composedPath()[0]);
      const step = {ArrowDown:1, ArrowUp:-1}[event.key];
      if (step) { event.preventDefault(); list[(index + step + list.length) % list.length]?.focus(); }
      else if (event.key === 'Home' || event.key === 'End') { event.preventDefault(); list[event.key === 'Home' ? 0 : list.length - 1]?.focus(); }
      else if (event.key === 'Escape' || event.key === 'Tab') { event.preventDefault(); event.stopPropagation(); setMenuOpen(false); }
    });
    // Close the menu when interaction moves elsewhere (events retarget at the shadow host).
    function onOutside(event) { if (!menu.hidden && !event.composedPath().some(e => e === menu || e === dragHandle)) setMenuOpen(false, false); }
    document.addEventListener('pointerdown', onOutside, true);
    function setMaximized(value) {
      const text = value ? 'Restore window' : 'Maximize window';
      maximize.replaceChildren(icon(value ? 'restore' : 'maximize'));
      maximize.setAttribute('aria-label', text); maximize.title = text; maximize.setAttribute('aria-pressed', String(value));
    }
    setMaximized(false);
    return {
      element, style, header, body, menu, menuButton: dragHandle, dragHandle, minimize, maximize, close, resizeHandle, edgeHandles,
      setTitle(text) { heading.textContent = text; },
      /** Makes this window look like one of Meeting tools: a back arrow (run `onBack`) and no minimize/maximize while docked. */
      setBack(onBack, text = 'Back') {
        back.hidden = !onBack; back.onclick = onBack || null;
        back.setAttribute('aria-label', text); back.title = text;
        element.toggleAttribute('data-tool', !!onBack);
      },
      setMenu, setChecked, setMaximized, closeMenu: () => setMenuOpen(false, false),
      destroy() {
        document.removeEventListener('pointerdown', onOutside, true);
        document.fonts.removeEventListener('loadingdone', matchNativeCloseIcon);
      },
    };
  }
  globalThis.MeetWindow = { create };
})();
