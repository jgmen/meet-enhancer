/* Annotate and edit through the screen share (viewer side). When someone in the room presents a
   tab with annotations allowed (page-editor/stream.js), an "Annotate" button appears in Meet's
   own control bar; it opens the tools right there: laser, pen, highlighter, arrow, rectangle,
   text and eraser, and, when they allow it, selecting and editing the page itself. Everything is
   applied by the presenter's extension on the real page, so all the call sees it in the video.

   The presentation video is the visible <video> whose shape matches the presenter's tab
   (announced width/height): that also confirms the shared tab is the one with the editor.
   Points are sent as fractions (0..1) of the video picture. While a stroke travels, a local
   copy is shown and fades once it is in the video. Built without HTML parsing (Trusted Types). */
(() => {
  'use strict';
  const COLORS = ['#ea4335', '#fbbc04', '#34a853', '#4285f4', '#a142f4', '#ffffff', '#202124'];
  const HL_COLORS = ['#fde293', '#a8dab5', '#aecbfa', '#f6aea9', '#fdcfe8', '#d7aefb'];
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const ICONS = () => globalThis.PageEditorIcons || {};

  const CSS = `
    :host { all: initial; }
    *, *::before, *::after { box-sizing: border-box; }
    .root { --bg: var(--me-1e1f20,#1e1f20); --surf: var(--me-2d2e31,#2d2e31); --on: var(--me-e3e3e3,#e3e3e3); --muted: var(--me-c4c7c5,#c4c7c5); --line: var(--me-444746,#444746); --primary: var(--me-a8c7fa,#a8c7fa); --on-primary: var(--me-062e6f,#062e6f); --tonal: var(--me-004a77,#004a77); --on-tonal: var(--me-c2e7ff,#c2e7ff);
      --hover: color-mix(in srgb,var(--on) 8%,transparent); --press: color-mix(in srgb,var(--on) 12%,transparent); --ease: cubic-bezier(.2,0,0,1);
      pointer-events: none; font: 400 14px/20px "Google Sans Text","Google Sans",Roboto,Arial,sans-serif; letter-spacing: .1px; color: var(--on); -webkit-font-smoothing: antialiased; }
    svg { fill: currentColor; flex: none; }
    .layer { position: fixed; pointer-events: none; overflow: hidden; }
    .layer.active { pointer-events: auto; }
    .layer svg.draw { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; fill: none; }
    .layer canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
    .fade { transition: opacity 600ms ease; }
    .sel { position: absolute; border: 2px solid #1a73e8; border-radius: 4px; box-shadow: 0 0 0 3px rgba(26,115,232,.2); pointer-events: none; }
    .sel.drag { border-style: dashed; }
    .textin { position: absolute; min-width: 160px; padding: 2px 4px; border: 1.5px dashed var(--me-a8c7fa,#a8c7fa); border-radius: 4px; background: rgba(32,33,36,.6); color: #fff; font: 400 18px/1.3 "Google Sans",Roboto,Arial,sans-serif; outline: none; pointer-events: auto; }
    /* The tools: the same toolbar as the Page Editor's own (page-editor/ui.js .bar). */
    .fbar { position: fixed; display: flex; align-items: center; gap: 2px; padding: 8px 10px 8px 4px; border-radius: 20px; background: var(--bg); pointer-events: auto; user-select: none; touch-action: none;
      box-shadow: 0 4px 8px 3px rgba(0,0,0,.15), 0 1px 3px rgba(0,0,0,.3); transform-origin: var(--origin, 50% 100%); animation: grow 220ms var(--ease); }
    .fbar.dragging { cursor: grabbing; }
    .handle { width: 22px; height: 40px; display: grid; place-items: center; color: var(--muted); cursor: grab; border-radius: 8px; }
    .handle:hover { background: var(--hover); }
    .handle svg { width: 20px; height: 20px; }
    .fbar .btn svg { width: 24px; height: 24px; }
    .btn:active { background: var(--press); }
    .btn[aria-expanded="true"]:not([aria-pressed="true"]) { background: var(--press); }
    .btn.menu::after { content: ""; position: absolute; right: 5px; bottom: 5px; width: 0; height: 0; border-left: 4px solid transparent; border-top: 4px solid transparent;
      border-right: 4px solid currentColor; border-bottom: 4px solid currentColor; border-radius: 0 0 2px 0; opacity: .55; transform: scale(.75); transform-origin: 100% 100%; }
    .fbar .sep { height: 24px; margin: 0 6px; }
    @keyframes grow { from { opacity: 0; transform: translateY(10px) scale(.9); } }
    .ctx, .pop, .dialog { position: fixed; pointer-events: auto; background: var(--bg); box-shadow: 0 4px 8px 3px rgba(0,0,0,.15), 0 1px 3px rgba(0,0,0,.3); }
    .ctx { display: flex; align-items: center; padding: 4px; border-radius: 14px; animation: in 140ms var(--ease); }
    .btn { all: unset; position: relative; flex: none; width: 40px; height: 40px; display: grid; place-items: center; border-radius: 20px; color: var(--on); cursor: pointer;
      transition: background-color 150ms var(--ease), color 150ms var(--ease), border-radius 250ms var(--ease); }
    .ctx .btn { width: 34px; height: 34px; border-radius: 10px; }
    .btn svg { width: 22px; height: 22px; }
    .ctx .btn svg { width: 20px; height: 20px; }
    .btn:hover { background: var(--hover); }
    .btn:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
    .btn[aria-pressed="true"] { background: var(--primary); color: var(--on-primary); border-radius: 12px; }
    .btn .dot { position: absolute; left: 50%; bottom: 3px; width: 14px; height: 3px; margin-left: -7px; border-radius: 2px; background: var(--c); }
    .btn[data-tip]:hover::after { content: attr(data-tip); position: absolute; bottom: calc(100% + 10px); left: 50%; transform: translateX(-50%); padding: 4px 8px; border-radius: 4px; background: var(--me-e3e3e3,#e3e3e3); color: var(--me-inverse-text,#1f1f1f);
      font: 500 12px/16px "Google Sans",Roboto,Arial,sans-serif; white-space: nowrap; pointer-events: none; }
    .sep { flex: none; width: 1px; height: 22px; margin: 0 4px; background: var(--line); }
    .label { padding: 0 10px 0 8px; color: var(--me-c4c7c5,#c4c7c5); font: 500 12px/34px "Google Sans Mono","Roboto Mono",monospace; max-width: 180px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .who { padding: 0 8px; color: var(--me-c4c7c5,#c4c7c5); font-size: 12px; white-space: nowrap; max-width: 160px; overflow: hidden; text-overflow: ellipsis; }
    /* Option sheets: as the Page Editor's menus (.pop.sheet). */
    .pop { min-width: 200px; padding: 12px 16px 14px; border-radius: 12px; background: var(--surf); animation: in 160ms var(--ease); }
    .pop h3 { margin: 4px 0 8px; color: var(--muted); font: 500 12px/16px "Google Sans",Roboto,Arial,sans-serif; letter-spacing: .3px; }
    .pop h3:not(:first-child) { margin-top: 14px; }
    .row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
    .sw { all: unset; position: relative; width: 28px; height: 28px; border-radius: 50%; cursor: pointer; box-shadow: inset 0 0 0 1px rgba(255,255,255,.18); transition: transform 150ms var(--ease); }
    .sw:hover { transform: scale(1.08); }
    .sw[aria-pressed="true"]::after { content: ""; position: absolute; inset: -4px; border-radius: 50%; border: 2px solid var(--primary); }
    .grid { display: flex; gap: 4px; }
    .seg { display: inline-flex; border: 1px solid var(--me-8e918f,#8e918f); border-radius: 20px; overflow: hidden; }
    .seg button { all: unset; display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 12px; color: var(--on); font: 500 13px/32px "Google Sans",Roboto,Arial,sans-serif; cursor: pointer; }
    .seg button + button { border-left: 1px solid var(--me-8e918f,#8e918f); }
    .seg button:hover { background: var(--hover); }
    .seg button[aria-pressed="true"] { background: var(--tonal); color: var(--on-tonal); }
    .seg button[disabled] { opacity: .38; cursor: default; background: none; }
    .seg svg { width: 18px; height: 18px; }
    .pop .note { max-width: 260px; margin: 8px 0 0; color: var(--muted); font-size: 12px; line-height: 16px; }
    .tile { all: unset; width: 44px; height: 44px; display: grid; place-items: center; border-radius: 12px; cursor: pointer; color: var(--on); }
    .tile svg { width: 24px; height: 24px; }
    .tile:hover { background: var(--hover); }
    .tile[aria-pressed="true"] { background: var(--tonal); color: var(--on-tonal); }
    .dialog { left: 50%; top: 50%; transform: translate(-50%, -50%); width: min(480px, calc(100vw - 32px)); padding: 20px; border-radius: 24px; background: var(--me-2d2e31,#2d2e31); }
    .dialog h2 { margin: 0 0 6px; font: 400 20px/28px "Google Sans",Roboto,Arial,sans-serif; }
    .dialog p { margin: 0 0 12px; color: var(--me-c4c7c5,#c4c7c5); font-size: 13px; }
    .dialog textarea { width: 100%; min-height: 140px; padding: 10px; border: 1px solid var(--me-8e918f,#8e918f); border-radius: 8px; background: transparent; color: var(--me-e3e3e3,#e3e3e3); font: 400 14px/20px "Google Sans Text",Roboto,Arial,sans-serif; resize: vertical; outline: none; }
    .dialog textarea:focus { border-color: var(--me-a8c7fa,#a8c7fa); box-shadow: inset 0 0 0 1px var(--me-a8c7fa,#a8c7fa); }
    .acts { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }
    .tbtn, .fbtn { all: unset; height: 36px; padding: 0 16px; border-radius: 18px; font: 500 14px/36px "Google Sans",Roboto,Arial,sans-serif; cursor: pointer; color: var(--me-a8c7fa,#a8c7fa); }
    .tbtn:hover { background: rgba(168,199,250,.08); }
    .fbtn { background: var(--me-a8c7fa,#a8c7fa); color: var(--me-062e6f,#062e6f); }
    @keyframes in { from { opacity: 0; transform: translateY(6px); } }
    @media (prefers-reduced-motion: reduce) { * { animation: none !important; transition: none !important; } }
  `;

  function h(tag, props = {}, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style') el.style.cssText = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid);
    return el;
  }
  function icon(name) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 -960 960 960');
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', ICONS()[name] || '');
    svg.append(p);
    return svg;
  }
  const svgEl = (tag, attrs) => { const n = document.createElementNS(SVG_NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };

  function start({ notify } = {}) {
    const host = h('div', { id: 'meet-enhancer-share-annotate', style: 'position:fixed;inset:0;z-index:2147483000;pointer-events:none;color-scheme:dark' });
    const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style'); style.textContent = CSS;
    const root = h('div', { class: 'root' });
    shadow.append(style, root);
    const layer = h('div', { class: 'layer' });
    const draw = svgEl('svg', { class: 'draw' });
    const laser = h('canvas', {});
    layer.append(laser, draw);
    root.append(layer);

    const streams = new Map(); // s -> { from, w, h, edits, name, title, at }
    const S = { open: false, tool: 'off', color: COLORS[0], shape: 'arrow', hlMode: 'text', hlColor: HL_COLORS[0], barPos: null, stream: null, view: null, sel: null, drag: null, name: '' };
    let connection = null, unsubscribe = [], raf = 0, ctx = null, pop = null, dialog = null;
    void chrome.storage.local.get('meetAccountName').then((v) => { S.name = String(v.meetAccountName || '').slice(0, 40); }).catch(() => {});

    const send = (body) => {
      const st = S.stream;
      if (!st || connection?.status !== 'open') return;
      try { connection.send({ ch: 'page-edit', body: { ...body, s: st.id, name: S.name } }, { to: st.from }); } catch {}
    };

    // ---------- Finding the presentation picture ----------
    function findView(st) {
      const want = st.w / st.h;
      let best = null;
      for (const video of document.querySelectorAll('video')) {
        if (!video.videoWidth || !video.videoHeight || host.contains(video)) continue;
        const ratio = video.videoWidth / video.videoHeight;
        if (Math.abs(ratio / want - 1) > 0.04) continue;
        const r = video.getBoundingClientRect();
        if (r.width < 120 || r.height < 80 || r.bottom < 0 || r.top > innerHeight || getComputedStyle(video).visibility === 'hidden') continue;
        const fit = getComputedStyle(video).objectFit;
        let cw = r.width, ch = r.height;
        if (fit === 'contain' || fit === 'cover' || fit === 'scale-down') {
          const s = (fit === 'cover' ? Math.max : Math.min)(r.width / video.videoWidth, r.height / video.videoHeight);
          cw = video.videoWidth * s; ch = video.videoHeight * s;
        }
        const content = new DOMRect(r.left + (r.width - cw) / 2, r.top + (r.height - ch) / 2, cw, ch);
        const area = r.width * r.height;
        if (!best || area > best.area) best = { video, box: r, content, area };
      }
      return best;
    }

    // ---------- Layout every frame while someone shares ----------
    function frame() {
      raf = 0;
      const now = Date.now();
      for (const [id, st] of streams) if (now - st.at > 14000) streams.delete(id);
      const st = [...streams.values()].sort((a, b) => b.at - a.at).find((s) => findView(s)) || null;
      if (st?.id !== S.stream?.id) {
        // The presentation this person was annotating ended (stopped, tab closed, page changed,
        // presenter left): they leave too, with a notice, and nothing stays switched on.
        if (S.stream && S.open) notify?.(`${S.stream.name || 'The presenter'} stopped presenting. Annotations closed.`);
        S.sel = null; S.drag = null;
        if (!st) { S.open = false; setTool('off'); dialog?.remove(); dialog = null; }
      }
      S.stream = st;
      S.view = st ? findView(st) : null;
      if (!S.view) { hideAll(); if (streams.size) raf = requestAnimationFrame(frame); return; }
      if (!host.isConnected) (document.body || document.documentElement).append(host);
      const { box, content } = S.view;
      layer.style.left = `${content.left}px`; layer.style.top = `${content.top}px`;
      layer.style.width = `${content.width}px`; layer.style.height = `${content.height}px`;
      // Only the part of the picture inside its tile.
      layer.style.clipPath = `inset(${Math.max(0, box.top - content.top)}px ${Math.max(0, content.right - box.right)}px ${Math.max(0, content.bottom - box.bottom)}px ${Math.max(0, box.left - content.left)}px)`;
      layer.style.display = '';
      renderChrome();
      renderSel();
      raf = requestAnimationFrame(frame);
    }
    const schedule = () => { if (!raf) raf = requestAnimationFrame(frame); };
    function hideAll() {
      layer.style.display = 'none';
      tray.remove(); trayKey = ''; fbar?.remove(); fbar = null; fbarKey = ''; ctx?.remove(); ctx = null; pop?.remove(); pop = null;
      if (!streams.size) host.remove();
    }

    // ---------- Tools in Meet's own control bar ----------
    // One "Annotate" button among Meet's buttons (before More options), shaped like them; pressed,
    // the tools open right there in a compact group. Only while an annotatable presentation is
    // on screen. Meet may redraw its bar: the button is put back on every frame.
    // Same icons and groups as the Page Editor's toolbar. [name, icon, label, has options]
    // 'shape' stands for the arrow and rectangle tools (S.shape), as the editor's Graphics button.
    const TOOLS = [['laser', 'flashlight_on', 'Laser pointer'], '|', ['pen', 'stylus', 'Pen', true], ['hl', 'ink_highlighter', 'Highlighter', true],
      ['text', 'title', 'Text', true], ['shape', 'shapes', 'Graphics', true], ['eraser', 'ink_eraser', 'Eraser']];
    const SHAPES = [['arrow', 'arrow_right_alt', 'Arrow'], ['rect', 'rectangle', 'Rectangle']];
    // Page text needs a presenter with a version that marks text (announced as hl).
    const hlText = () => S.hlMode === 'text' && !!S.stream?.hl;
    const toolOf = (name) => (name === 'shape' ? S.shape : name);
    const isActive = (name) => (name === 'shape' ? S.tool === 'arrow' || S.tool === 'rect' : S.tool === name);
    const TRAY_CSS = `
      :host { all: initial; display: inline-flex; align-items: center; gap: 12px; height: 48px; color-scheme: dark; }
      * { box-sizing: border-box; }
      svg { width: 24px; height: 24px; fill: currentColor; flex: none; }
      button { all: unset; position: relative; display: grid; place-items: center; cursor: pointer; color: var(--me-e3e3e3,#e3e3e3); transition: background-color 150ms cubic-bezier(.2,0,0,1), color 150ms, border-radius 250ms cubic-bezier(.2,0,0,1); }
      button:focus-visible { outline: 2px solid var(--me-a8c7fa,#a8c7fa); outline-offset: 2px; }
      .main { width: 56px; height: 48px; border-radius: 24px; background: var(--me-333537,#333537); }
      .main:hover { background: #3c3e40; }
      .main[aria-pressed="true"] { background: var(--me-a8c7fa,#a8c7fa); color: var(--me-062e6f,#062e6f); }
      .group { display: inline-flex; align-items: center; gap: 2px; height: 48px; padding: 0 6px; border-radius: 24px; background: var(--me-333537,#333537); animation: in 200ms cubic-bezier(.2,0,0,1); }
      .group[hidden] { display: none; }
      .t { width: 40px; height: 40px; border-radius: 20px; }
      .t svg { width: 22px; height: 22px; }
      .t:hover { background: rgba(227,227,227,.08); }
      .t[aria-pressed="true"] { background: var(--me-a8c7fa,#a8c7fa); color: var(--me-062e6f,#062e6f); border-radius: 12px; }
      .t .dot { position: absolute; left: 50%; bottom: 4px; width: 14px; height: 3px; margin-left: -7px; border-radius: 2px; background: var(--c); }
      .sep { width: 1px; height: 24px; margin: 0 4px; background: #5f6368; }
      button[data-tip]:hover::after { content: attr(data-tip); position: absolute; bottom: calc(100% + 12px); left: 50%; transform: translateX(-50%); padding: 4px 8px; border-radius: 4px;
        background: var(--me-e3e3e3,#e3e3e3); color: var(--me-inverse-text,#1f1f1f); font: 500 12px/16px "Google Sans", Roboto, Arial, sans-serif; white-space: nowrap; pointer-events: none; }
      @keyframes in { from { opacity: 0; transform: scaleX(.92); } }
      @media (prefers-reduced-motion: reduce) { * { animation: none !important; transition: none !important; } }
    `;
    const TRAY_INLINE = 'display:inline-flex;align-items:center';
    const tray = h('span', { 'data-meet-enhancer-owned': 'annotate', style: TRAY_INLINE });
    const trayRoot = tray.attachShadow({ mode: 'open' });
    let trayKey = '';
    function meetBar() {
      try {
        const leave = MeetMap.leave();
        let n = leave?.parentElement;
        while (n && n !== document.body && getComputedStyle(n).display !== 'grid') n = n.parentElement;
        if (!n || n === document.body) return null;
        let wrapper = leave; while (wrapper.parentElement !== n) wrapper = wrapper.parentElement;
        return { grid: n, before: wrapper.previousElementSibling || wrapper };
      } catch { return null; }
    }
    let fbar = null, fbarKey = '';
    function renderChrome() {
      const place = meetBar();
      if (place) {
        if (tray.parentElement !== place.grid || (tray.nextElementSibling !== place.before && place.before !== tray)) place.grid.insertBefore(tray, place.before);
        if (tray.style.position) tray.style.cssText = TRAY_INLINE;
      } else {
        // Meet's bar is not there (hidden, another layout, a language not in MeetMap): the button
        // waits at the bottom left of the presentation instead of disappearing.
        if (tray.parentElement !== root) root.append(tray);
        const { box } = S.view;
        tray.style.cssText = `${TRAY_INLINE};position:fixed;pointer-events:auto;left:${Math.round(Math.max(8, box.left + 12))}px;top:${Math.round(Math.max(8, Math.min(box.bottom, innerHeight) - 60))}px`;
      }
      const key = `${S.open}|${S.stream.name}`;
      if (key !== trayKey) {
        trayKey = key;
        const main = h('button', { class: 'main', type: 'button', 'aria-pressed': String(S.open), onclick: () => { S.open = !S.open; setTool(S.open ? 'pen' : 'off'); } }, icon('edit_note'));
        const label = S.open ? 'Stop annotating' : `Annotate ${S.stream.name ? `${S.stream.name}’s` : 'the'} shared tab`;
        main.setAttribute('aria-label', label); main.dataset.tip = label;
        const style = document.createElement('style'); style.textContent = TRAY_CSS;
        trayRoot.replaceChildren(style, main);
      }
      renderFloating(place);
    }
    // The tools float just above Meet's control bar, centered on it; the handle drags them anywhere
    // (until they are closed).
    function renderFloating(place) {
      if (!S.open) { fbar?.remove(); fbar = null; fbarKey = ''; S.barPos = null; return; }
      const key = `${!!S.stream.edits}|${!!S.stream.hl}|${S.tool}|${S.color}|${S.shape}|${S.hlMode}|${S.hlColor}`;
      if (key !== fbarKey || !fbar) {
        const fresh = !fbar;
        fbarKey = key;
        const btn = (ic, label, onclick, extra = {}) => h('button', { class: 'btn', type: 'button', 'aria-label': label, 'data-tip': label, onclick, ...extra }, icon(ic));
        const handle = h('div', { class: 'handle', 'data-tip': 'Drag to move' }, icon('drag_indicator'));
        const items = [handle];
        if (S.stream.edits) items.push(btn('arrow_selector_tool', 'Select and edit the page', () => setTool('select'), { 'aria-pressed': String(S.tool === 'select') }));
        for (const t of TOOLS) {
          if (t === '|') { items.push(h('div', { class: 'sep' })); continue; }
          const [name, ic, label, menu] = t;
          const b = btn(ic, label, () => { if (menu && isActive(name)) toolMenu(name, b); else setTool(toolOf(name)); }, { 'aria-pressed': String(isActive(name)) });
          if (menu) b.classList.add('menu');
          if (name === 'pen' || name === 'text' || name === 'shape') b.append(h('span', { class: 'dot', style: `--c:${S.color}` }));
          if (name === 'hl') b.append(h('span', { class: 'dot', style: `--c:${S.hlColor}` }));
          items.push(b);
        }
        items.push(h('div', { class: 'sep' }),
          btn('undo', 'Undo my last change', () => send({ t: 's-act', a: 'undo' })),
          h('div', { class: 'sep' }),
          btn('delete_sweep', 'Clear my annotations', () => send({ t: 's-clear' })),
          h('div', { class: 'sep' }),
          btn('close', 'Stop annotating', () => { S.open = false; setTool('off'); }));
        const next = h('div', { class: 'fbar', role: 'toolbar', 'aria-label': 'Annotate the presentation' }, ...items);
        if (fbar) { next.style.animation = 'none'; fbar.replaceWith(next); } else root.append(next);
        fbar = next;
        if (!fresh) fbar.style.animation = 'none';
        dragBar(handle);
      }
      if (S.barPos) {
        fbar.style.left = `${Math.round(Math.max(8, Math.min(S.barPos.x, innerWidth - fbar.offsetWidth - 8)))}px`;
        fbar.style.top = `${Math.round(Math.max(8, Math.min(S.barPos.y, innerHeight - fbar.offsetHeight - 8)))}px`;
        return;
      }
      const button = trayRoot.querySelector('.main');
      const br = button?.getBoundingClientRect();
      let top = (br?.top ?? innerHeight - 80) - fbar.offsetHeight - 14;
      try { const controls = MeetMap.REGIONS.controls(); if (controls) top = Math.min(top, controls.getBoundingClientRect().top - fbar.offsetHeight - 8); } catch {}
      // Centered on Meet's control bar: its visible box (the first ancestor of the buttons with a
      // background), or the buttons themselves; the grow animation still starts at the button.
      // Without Meet's bar: centered on the presentation, above the button.
      let box = place?.grid;
      for (let n = place?.grid; n && n !== document.body; n = n.parentElement) {
        const bg = getComputedStyle(n).backgroundColor;
        if (bg && bg !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(bg)) { box = n; break; }
      }
      const bx = box ? box.getBoundingClientRect() : S.view.box;
      const center = bx.width ? bx.left + bx.width / 2 : br ? br.left + br.width / 2 : innerWidth / 2;
      const buttonCenter = br ? br.left + br.width / 2 : center;
      const left = Math.round(Math.max(8, Math.min(center - fbar.offsetWidth / 2, innerWidth - fbar.offsetWidth - 8)));
      fbar.style.left = `${left}px`;
      fbar.style.top = `${Math.round(Math.max(8, top))}px`;
      fbar.style.setProperty('--origin', `${Math.round(buttonCenter - left)}px 100%`);
    }
    function dragBar(handle) {
      handle.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        const r = fbar.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
        handle.setPointerCapture(e.pointerId);
        fbar.classList.add('dragging');
        pop?.remove(); pop = null;
        const move = (ev) => { S.barPos = { x: ev.clientX - dx, y: ev.clientY - dy }; schedule(); };
        const up = () => { fbar?.classList.remove('dragging'); handle.removeEventListener('pointermove', move); };
        handle.addEventListener('pointermove', move);
        handle.addEventListener('pointerup', up, { once: true });
        handle.addEventListener('pointercancel', up, { once: true });
      });
    }
    // Options of the active tool, opened by clicking it again (as in the Page Editor).
    function toolMenu(name, anchor) {
      if (pop && pop.dataset.for === name) { pop.remove(); pop = null; anchor.setAttribute('aria-expanded', 'false'); return; }
      const sheet = [];
      if (name === 'hl') {
        // As the editor's highlighter: page text (real marks on the page) or freehand.
        const can = !!S.stream?.hl;
        const mode = (v, ic, label) => h('button', { type: 'button', 'aria-pressed': String((v === 'text' ? hlText() : !hlText())), disabled: v === 'text' && !can ? '' : null, onclick: () => { S.hlMode = v; fbarKey = ''; setTool('hl'); } }, icon(ic), label);
        sheet.push(h('h3', {}, 'Mode'), h('div', { class: 'seg', role: 'group' }, mode('text', 'text_fields', 'Page text'), mode('free', 'brush', 'Freehand')),
          h('p', { class: 'note' }, !can ? `${S.stream?.name || 'The presenter'} needs to update Meet Enhancer (reload it) to mark page text. Freehand works now.`
            : hlText() ? 'Drag over text in the presentation to mark it on the page.' : 'Draw over anything, like a marker pen.'),
          h('h3', {}, 'Color'), h('div', { class: 'row' }, ...HL_COLORS.map((c) =>
            h('button', { class: 'sw', type: 'button', 'aria-label': c, 'aria-pressed': String(S.hlColor === c), style: `background:${c}`, onclick: () => { S.hlColor = c; pop?.remove(); pop = null; fbarKey = ''; schedule(); } }))));
        openPop(anchor, sheet, name);
        return;
      }
      if (name === 'shape') {
        sheet.push(h('h3', {}, 'Graphic'), h('div', { class: 'grid' }, ...SHAPES.map(([k, ic, label]) =>
          h('button', { class: 'tile', type: 'button', 'aria-label': label, title: label, 'aria-pressed': String(S.shape === k), onclick: () => { S.shape = k; setTool(k); } }, icon(ic)))));
      }
      sheet.push(h('h3', {}, 'Color'), h('div', { class: 'row' }, ...COLORS.map((c) =>
        h('button', { class: 'sw', type: 'button', 'aria-label': c, 'aria-pressed': String(S.color === c), style: `background:${c}`, onclick: () => { S.color = c; pop?.remove(); pop = null; fbarKey = ''; schedule(); } }))));
      openPop(anchor, sheet, name);
    }
    function openPop(anchor, children, owner = '') {
      pop?.remove();
      pop = h('div', { class: 'pop', role: 'menu' }, ...children);
      pop.dataset.for = owner;
      root.append(pop);
      if (owner) anchor.setAttribute('aria-expanded', 'true');
      const r = anchor.getBoundingClientRect();
      pop.style.left = `${Math.max(8, Math.min(r.left + r.width / 2 - pop.offsetWidth / 2, innerWidth - pop.offsetWidth - 8))}px`;
      pop.style.top = `${r.top - pop.offsetHeight - 10 < 8 ? r.bottom + 10 : r.top - pop.offsetHeight - 10}px`;
    }
    function colors(anchor, pick, list = COLORS) {
      openPop(anchor, [h('h3', {}, 'Color'), h('div', { class: 'row' }, ...list.map((c) =>
        h('button', { class: 'sw', type: 'button', 'aria-label': c, style: c === 'transparent' ? 'background:repeating-conic-gradient(#8e918f 0 25%, #e3e3e3 0 50%) 0 0/10px 10px' : `background:${c}`, onclick: () => { pick(c); pop?.remove(); pop = null; } })))]);
    }
    function setTool(name) {
      S.tool = name;
      layer.classList.toggle('active', name !== 'off');
      layer.style.cursor = { laser: 'none', pen: 'crosshair', hl: hlText() ? 'text' : 'crosshair', arrow: 'crosshair', rect: 'crosshair', text: 'text', eraser: 'cell', select: 'default' }[name] || '';
      if (name !== 'select') { if (S.sel) send({ t: 's-act', a: 'deselect' }); S.sel = null; }
      pop?.remove(); pop = null;
      schedule();
    }

    // ---------- Pointer over the picture ----------
    const norm = (e) => { const c = S.view.content; return [(e.clientX - c.left) / c.width, (e.clientY - c.top) / c.height]; };
    const px = ([x, y]) => [x * S.view.content.width, y * S.view.content.height];
    let stroke = null, lastPointer = 0, lastErase = 0, laserBatch = [], laserFlush = 0;
    function flushLaser() {
      laserFlush = 0;
      if (!laserBatch.length) return;
      // At most ~40 points per message (thinned evenly), so a fast stroke stays small.
      const step = Math.max(1, Math.ceil(laserBatch.length / 40));
      const pts = laserBatch.filter((_, i) => i % step === 0 || i === laserBatch.length - 1);
      const last = pts.at(-1);
      laserBatch = [];
      send({ t: 's-pointer', x: last[0], y: last[1], laser: true, pts });
    }
    const trail = [];
    layer.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !S.view || S.tool === 'off') return;
      e.preventDefault(); e.stopPropagation();
      pop?.remove(); pop = null;
      const p = norm(e);
      if (S.tool === 'text') { textInput(p); return; }
      if (S.tool === 'select') {
        const r = S.sel?.rect;
        if (r && p[0] >= r.x && p[0] <= r.x + r.w && p[1] >= r.y && p[1] <= r.y + r.h) { S.drag = { start: p, now: p }; layer.setPointerCapture(e.pointerId); return; }
        send({ t: 's-pick', x: p[0], y: p[1] });
        return;
      }
      layer.setPointerCapture(e.pointerId);
      if (S.tool === 'eraser') { send({ t: 's-erase', x: p[0], y: p[1] }); stroke = { erase: true }; return; }
      if (S.tool === 'laser') return;
      // Page text: the presenter's page selects the text under the drag (seen in the video) and
      // marks it on release.
      if (S.tool === 'hl' && hlText()) { stroke = { hlText: true, a: p, b: p, sent: 0 }; send({ t: 's-hl', a: p, b: p }); return; }
      stroke = { tool: S.tool, pts: [p], color: S.tool === 'hl' ? S.hlColor : S.color, el: null };
      preview();
    });
    layer.addEventListener('pointermove', (e) => {
      if (!S.view || S.tool === 'off') return;
      const p = norm(e);
      const t = performance.now();
      if (S.tool === 'laser') {
        const [x, y] = px(p);
        trail.push({ x, y, t });
        drawLaser();
        // Every point the pointer goes through, sent in batches (~20 a second, within the room's limit).
        for (const ev of e.getCoalescedEvents?.() || [e]) { const q = norm(ev); laserBatch.push([+q[0].toFixed(4), +q[1].toFixed(4)]); }
        if (!laserFlush) laserFlush = setTimeout(flushLaser, 50);
        return;
      }
      if (t - lastPointer > 120) { lastPointer = t; send({ t: 's-pointer', x: p[0], y: p[1] }); }
      if (S.drag) { S.drag.now = p; renderSel(); return; }
      if (!stroke) return;
      if (stroke.erase) { if (t - lastErase > 50) { lastErase = t; send({ t: 's-erase', x: p[0], y: p[1] }); } return; }
      if (stroke.hlText) { stroke.b = p; if (t - stroke.sent > 60) { stroke.sent = t; send({ t: 's-hl', a: stroke.a, b: p }); } return; }
      if (stroke.tool === 'pen' || stroke.tool === 'hl') { for (const ev of e.getCoalescedEvents?.() || [e]) stroke.pts.push(norm(ev)); }
      else stroke.pts = [stroke.pts[0], p];
      preview();
    });
    const end = (e) => {
      if (S.drag) {
        const d = S.drag; S.drag = null;
        const dx = d.now[0] - d.start[0], dy = d.now[1] - d.start[1];
        if (Math.abs(dx) + Math.abs(dy) > 0.003) send({ t: 's-act', a: 'move', dx, dy });
        renderSel();
        return;
      }
      if (!stroke) return;
      const s = stroke; stroke = null;
      if (s.erase) return;
      if (s.hlText) { send({ t: 's-hl', a: s.a, b: e?.type === 'pointerup' ? norm(e) : s.b, done: true, color: S.hlColor }); return; }
      const item = toItem(s);
      if (item) send({ t: 's-annot', id: Math.random().toString(36).slice(2, 10), a: item });
      // The presenter's page draws it into the video; the local copy fades once it is there.
      const el = s.el;
      if (el) { setTimeout(() => { el.classList.add('fade'); el.style.opacity = '0'; setTimeout(() => el.remove(), 700); }, 1400); }
    };
    layer.addEventListener('pointerup', end);
    layer.addEventListener('pointercancel', end);
    layer.addEventListener('wheel', () => {}, { passive: true });

    function preview() {
      const s = stroke;
      if (!s.el) { s.el = svgEl('g', {}); draw.append(s.el); }
      s.el.replaceChildren();
      const pts = s.pts.map(px);
      const presenterPx = S.view.content.width / S.stream.w; // one presenter pixel, on this screen
      const sw = (s.tool === 'hl' ? 18 : 4) * presenterPx;
      const common = { stroke: s.color, 'stroke-width': sw, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', fill: 'none', opacity: s.tool === 'hl' ? 0.4 : 1 };
      if (s.tool === 'pen' || s.tool === 'hl') s.el.append(svgEl('path', { d: pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join(' ') + (pts.length === 1 ? ' l0.01 0' : ''), ...common }));
      else if (s.tool === 'rect') { const [[x1, y1], [x2, y2] = [x1, y1]] = pts; s.el.append(svgEl('rect', { x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1), rx: 8 * presenterPx, ...common })); }
      else if (s.tool === 'arrow') {
        const [[x1, y1], [x2, y2] = [x1, y1]] = pts;
        const a = Math.atan2(y2 - y1, x2 - x1), size = (6 + 4 * 2.4) * presenterPx;
        s.el.append(svgEl('path', { d: `M${x1} ${y1} L${x2} ${y2} M${x2 + Math.cos(a + 2.67) * size} ${y2 + Math.sin(a + 2.67) * size} L${x2} ${y2} L${x2 + Math.cos(a - 2.67) * size} ${y2 + Math.sin(a - 2.67) * size}`, ...common }));
      }
    }
    function toItem(s) {
      const pts = s.pts;
      let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
      for (const [x, y] of pts) { l = Math.min(l, x); t = Math.min(t, y); r = Math.max(r, x); b = Math.max(b, y); }
      const w = Math.max(0.001, r - l), hh = Math.max(0.001, b - t);
      const width = (s.tool === 'hl' ? 18 : 4) / S.stream.w;
      if ((s.tool === 'rect' || s.tool === 'arrow') && pts.length < 2) return null;
      const item = { type: s.tool, x: l, y: t, w, h: hh, color: s.color, width };
      if (s.tool === 'pen' || s.tool === 'hl' || s.tool === 'arrow') {
        // Thin the points, keeping at most ~600 (the room limits message size).
        const step = Math.max(1, Math.ceil(pts.length / 600));
        const kept = pts.filter((_, i) => i % step === 0 || i === pts.length - 1);
        item.pts = kept.map(([x, y]) => [+((x - l) / w).toFixed(4), +((y - t) / hh).toFixed(4)]);
      }
      return item;
    }
    function textInput(p) {
      const [x, y] = px(p);
      const input = h('div', { class: 'textin', contenteditable: 'plaintext-only', style: `left:${x}px;top:${y - 14}px;color:${S.color}` });
      layer.append(input);
      setTimeout(() => input.focus(), 0);
      const done = () => {
        const text = input.innerText.trim();
        input.remove();
        if (!text) return;
        const size = 22 / S.stream.w;
        send({ t: 's-annot', id: Math.random().toString(36).slice(2, 10), a: { type: 'text', x: p[0], y: Math.max(0, p[1] - (14 / S.view.content.height)), w: 0.3, h: (22 * 1.4) / S.stream.h, color: S.color, size, text } });
      };
      input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); input.blur(); } if (e.key === 'Escape') { input.textContent = ''; input.blur(); } });
      input.addEventListener('blur', done, { once: true });
    }
    let laserRaf = 0;
    function drawLaser() {
      if (laserRaf) return;
      const tick = () => {
        laserRaf = 0;
        const dpr = devicePixelRatio || 1, W = layer.clientWidth, H = layer.clientHeight;
        if (laser.width !== Math.round(W * dpr) || laser.height !== Math.round(H * dpr)) { laser.width = Math.round(W * dpr); laser.height = Math.round(H * dpr); }
        const c = laser.getContext('2d');
        c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
        const now = performance.now();
        while (trail.length && now - trail[0].t > 450) trail.shift();
        c.lineCap = 'round';
        for (let i = 1; i < trail.length; i++) {
          const life = 1 - (now - trail[i].t) / 450;
          c.strokeStyle = `rgba(234,67,53,${0.85 * life})`; c.lineWidth = 2 + 5 * life;
          c.beginPath(); c.moveTo(trail[i - 1].x, trail[i - 1].y); c.lineTo(trail[i].x, trail[i].y); c.stroke();
        }
        const last = trail.at(-1);
        if (last) {
          c.fillStyle = 'rgba(234,67,53,.2)'; c.beginPath(); c.arc(last.x, last.y, 12, 0, 7); c.fill();
          c.fillStyle = '#ea4335'; c.beginPath(); c.arc(last.x, last.y, 6, 0, 7); c.fill();
          c.strokeStyle = '#fff'; c.lineWidth = 1.5; c.stroke();
        }
        if (trail.length) laserRaf = requestAnimationFrame(tick);
      };
      laserRaf = requestAnimationFrame(tick);
    }

    // ---------- Remote selection (page edits) ----------
    let selBox = null;
    function renderSel() {
      if (!S.sel || S.tool !== 'select' || !S.view) { selBox?.remove(); selBox = null; ctx?.remove(); ctx = null; return; }
      const { content } = S.view;
      let { x, y, w, h: hh } = S.sel.rect;
      if (S.drag) { x += S.drag.now[0] - S.drag.start[0]; y += S.drag.now[1] - S.drag.start[1]; }
      if (!selBox) { selBox = h('div', { class: 'sel' }); layer.append(selBox); }
      selBox.classList.toggle('drag', !!S.drag);
      selBox.style.left = `${x * content.width - 3}px`; selBox.style.top = `${y * content.height - 3}px`;
      selBox.style.width = `${w * content.width + 6}px`; selBox.style.height = `${hh * content.height + 6}px`;
      if (!ctx) {
        const b = (ic, label, fn) => h('button', { class: 'btn', type: 'button', 'aria-label': label, 'data-tip': label, onclick: fn }, icon(ic));
        const act = (a, extra = {}) => send({ t: 's-act', a, ...extra });
        const colorBtn = b('format_color_fill', 'Text color', () => colors(colorBtn, (c) => act('style', { p: { color: c } })));
        const bgBtn = b('palette', 'Background', () => colors(bgBtn, (c) => act('style', { p: { 'background-color': c } }), [...COLORS, '#fde293', '#c2e7ff', 'transparent']));
        ctx = h('div', { class: 'ctx', role: 'toolbar', 'aria-label': 'Selection on the shared page' },
          h('span', { class: 'label' }, S.sel.label || 'Element'),
          b('north', 'Select parent', () => act('parent')),
          S.sel.text != null ? b('title', 'Edit text', () => editText()) : null,
          S.sel.text != null ? b('format_bold', 'Bold', () => act('style', { p: { 'font-weight': '700' } })) : null,
          S.sel.text != null ? b('unfold_more', 'Bigger text', () => act('size', { d: 2 })) : null,
          S.sel.text != null ? b('line_weight', 'Smaller text', () => act('size', { d: -2 })) : null,
          S.sel.text != null ? colorBtn : null, bgBtn,
          h('div', { class: 'sep' }),
          b('content_copy', 'Duplicate', () => act('duplicate')),
          b('visibility_off', 'Hide', () => act('style', { p: { display: 'none' } })),
          b('delete', 'Delete', () => act('delete')),
          b('close', 'Deselect', () => { act('deselect'); S.sel = null; renderSel(); }));
        root.append(ctx);
      }
      ctx.style.visibility = S.drag ? 'hidden' : '';
      const top = content.top + y * content.height - ctx.offsetHeight - 14;
      ctx.style.left = `${Math.round(Math.max(8, Math.min(content.left + (x + w / 2) * content.width - ctx.offsetWidth / 2, innerWidth - ctx.offsetWidth - 8)))}px`;
      ctx.style.top = `${Math.round(top < 8 ? content.top + (y + hh) * content.height + 14 : top)}px`;
    }
    function editText() {
      dialog?.remove();
      const area = h('textarea', { spellcheck: 'true' });
      area.value = S.sel?.text || '';
      const close = () => { dialog?.remove(); dialog = null; };
      dialog = h('div', { class: 'dialog', role: 'dialog', 'aria-label': 'Edit text' },
        h('h2', {}, 'Edit text'),
        h('p', {}, S.sel?.rich ? 'Links and formatting inside this element are replaced by plain text.' : `The change appears on ${S.stream?.name || 'the presenter'}’s page.`),
        area,
        h('div', { class: 'acts' }, h('button', { class: 'tbtn', type: 'button', onclick: close }, 'Cancel'),
          h('button', { class: 'fbtn', type: 'button', onclick: () => { send({ t: 's-act', a: 'text', text: area.value }); close(); } }, 'Apply')));
      area.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') close(); });
      root.append(dialog);
      setTimeout(() => area.focus(), 0);
    }

    // ---------- Room ----------
    function receive(from, m) {
      if (!m || typeof m.s !== 'string' || m.s.length > 40) return;
      if (m.t === 'stream' && +m.w > 0 && +m.h > 0) {
        const fresh = !streams.has(m.s);
        streams.set(m.s, { id: m.s, from, w: +m.w, h: +m.h, edits: !!m.edits, hl: !!m.hl, name: String(m.name || '').slice(0, 40), title: String(m.title || '').slice(0, 120), at: Date.now() });
        if (fresh || !raf) schedule();
      } else if (m.t === 'stream-end') {
        streams.delete(m.s); schedule();
      } else if (m.t === 's-sel' && m.s === S.stream?.id) {
        S.sel = m.none || !m.rect ? null : { rect: { x: +m.rect.x, y: +m.rect.y, w: +m.rect.w, h: +m.rect.h }, label: String(m.label || '').slice(0, 60), text: typeof m.text === 'string' ? m.text : null, rich: !!m.rich };
        ctx?.remove(); ctx = null;
        renderSel();
      }
    }
    function attach(next) {
      for (const off of unsubscribe) off();
      unsubscribe = [];
      connection = next;
      if (!next) return;
      unsubscribe = [
        next.on('message', ({ from, data }) => { if (data && data.ch === 'page-edit') receive(from, data.body); }),
        next.on('peer-left', (p) => { for (const [id, st] of streams) if (st.from === p.participantId) streams.delete(id); schedule(); }),
      ];
    }
    const offConnection = MeetRoom.onConnection(attach);
    attach(MeetRoom.current()?.connection ?? null);
    const onKey = (e) => { if (e.key === 'Escape' && S.open && !dialog) { S.open = false; setTool('off'); e.stopPropagation(); } };
    addEventListener('keydown', onKey, true);
    return { stop() { offConnection(); attach(null); cancelAnimationFrame(raf); removeEventListener('keydown', onKey, true); host.remove(); tray.remove(); } };
  }

  globalThis.MeetShareAnnotate = { start };
})();
