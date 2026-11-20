/* Editing through the screen share (presenter side). While this tab is shared in the Meet call,
   the people watching annotate and edit it over the presentation video (share-annotate.js, in
   their Meet tab); what they do is applied here, on the real page, and reaches everyone through
   the video itself.

   Room messages (channel "page-edit", via collab.js):
     presenter -> all     stream { s, w, h, edits, name, title } every few seconds; stream-end { s }
     viewer -> presenter  s-annot { id, a }   an annotation, in viewport fractions (0..1)
                          s-erase { x, y } · s-clear · s-pointer { x, y, laser }
                          s-pick { x, y } · s-act { a, ... }   page edits (only when allowed)
     presenter -> viewer  s-sel { rect, label, text, kind } | s-sel { none }
   Coordinates are fractions of this tab's viewport (innerWidth × innerHeight), which is what a
   tab share sends. Everything a viewer does goes into this person's undo history. */
(() => {
  'use strict';
  const PE = globalThis.PageEditor;
  if (PE.stream) return;
  const C = PE.collab;
  const ST = PE.stream = { id: null, edits: false, viewers: new Map() }; // viewer id -> { name, sel, ops: [] }
  // Where the controls go while this tab is presented (settings popup): 'page' (default) or 'panel'.
  ST.controls = 'page';
  void chrome.storage.local.get('peShareControls').then((v) => { ST.controls = v.peShareControls === 'panel' ? 'panel' : 'page'; }).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && 'peShareControls' in changes) ST.controls = changes.peShareControls.newValue === 'panel' ? 'panel' : 'page'; });
  const changed = () => PE.emit('stream', ST);
  let timer = 0;

  function announce(to) {
    if (!ST.id) return;
    // hl: this version marks page text from the viewers' highlighter (s-hl).
    C.send({ t: 'stream', s: ST.id, w: innerWidth, h: innerHeight, edits: ST.edits, hl: 1, name: C.name, title: document.title.slice(0, 120) }, to);
  }
  const onResize = () => announce();
  ST.start = ({ edits = false, panel = true } = {}) => {
    // The controls move to Chrome's side panel, which is not part of the tab share. Asked first,
    // while this still runs in the person's click (Chrome opens the side panel only on a click).
    if (panel && ST.controls === 'panel' && !PE.U?.panelOpen?.()) { try { void chrome.runtime.sendMessage({ type: 'PE_PANEL_OPEN' }).catch(() => {}); } catch {} }
    C.connect();
    ST.id ??= PE.uid();
    ST.edits = edits;
    clearInterval(timer);
    timer = setInterval(() => announce(), 4000);
    addEventListener('resize', onResize);
    announce();
    changed();
  };
  ST.setEdits = (on) => { ST.edits = !!on; if (!on) for (const v of ST.viewers.values()) v.sel = null; announce(); changed(); };
  ST.stop = () => {
    if (!ST.id) return;
    C.send({ t: 'stream-end', s: ST.id });
    clearInterval(timer);
    removeEventListener('resize', onResize);
    for (const id of ST.viewers.keys()) C.removeCursor(id);
    ST.viewers.clear(); ST.id = null; ST.edits = false;
    drawBoxes();
    changed();
  };
  PE.on('collab', () => { if (ST.id && C.connected) announce(); });
  // Closing the tab or going to another page ends it for the people watching right away.
  addEventListener('pagehide', () => { if (ST.id) ST.stop(); });

  // Meet is presenting this tab (background.js recognised it by its Capture Handle): the people
  // watching can annotate right away, and the toolbar leaves the page so it is not in the video.
  // When the share stops, everything goes back as it was (a share started by hand stays on).
  chrome.runtime.onMessage.addListener((m, sender, respond) => {
    if (sender.id !== chrome.runtime.id || m?.type !== 'PE_SHARED') return;
    if (m.on) {
      // m.edits: the presenter's answer in Meet, just before choosing the tab.
      const edits = typeof m.edits === 'boolean' ? m.edits : ST.edits;
      if (!ST.id) { ST.auto = true; ST.start({ edits, panel: false }); }
      else if (edits !== ST.edits) ST.setEdits(edits);
      PE.U?.setShared?.(ST.controls === 'panel');
    } else {
      PE.U?.setShared?.(false);
      if (ST.auto) { ST.auto = false; ST.stop(); }
    }
    respond({ ok: true });
  });

  // ---------- Coordinates ----------
  const clamp = (n) => Math.min(1, Math.max(0, +n || 0));
  const toClient = (x, y) => [clamp(x) * innerWidth, clamp(y) * innerHeight];
  const toPage = (x, y) => { const [cx, cy] = toClient(x, y); return [cx + scrollX, cy + scrollY]; };
  const fraction = (r) => ({ x: r.left / innerWidth, y: r.top / innerHeight, w: r.width / innerWidth, h: r.height / innerHeight });

  // ---------- Viewers ----------
  function viewer(from, name) {
    let v = ST.viewers.get(from);
    if (!v) {
      v = { name: '', sel: null, ops: [], greeted: false };
      ST.viewers.set(from, v);
    }
    if (name) v.name = String(name).slice(0, 40);
    if (!v.greeted) { v.greeted = true; PE.U?.toast?.(`${v.name || 'A participant'} is annotating your shared tab.`, { ms: 3500 }); changed(); }
    return v;
  }
  function run(v, data, label) {
    const inv = PE.run(data, { label: `${label} (${v.name || 'meeting'})` });
    v.ops.push({ data, inv });
    if (v.ops.length > 200) v.ops.shift();
  }

  const ANNOT_TYPES = new Set(['pen', 'hl', 'rect', 'ellipse', 'line', 'arrow', 'text']);
  function annotFrom(a, color) {
    if (!a || !ANNOT_TYPES.has(a.type)) return null;
    const [x, y] = toPage(a.x, a.y);
    const item = {
      type: a.type, x, y, w: Math.max(1, clamp(a.w) * innerWidth), h: Math.max(1, clamp(a.h) * innerHeight),
      color: typeof a.color === 'string' ? a.color : color, width: Math.max(1, Math.min(60, (+a.width || 0.003) * innerWidth)),
      pts: Array.isArray(a.pts) ? a.pts.slice(0, 3000).map((p) => [clamp(p?.[0]), clamp(p?.[1])]) : undefined,
    };
    if (a.fill) item.fill = a.fill;
    if (a.type === 'text') { item.text = String(a.text || '').slice(0, 2000); item.size = Math.max(10, Math.min(120, (+a.size || 0.012) * innerWidth)); }
    return item;
  }

  // ---------- What the viewers selected (drawn on the page, so it is in the video too) ----------
  let boxes = null, raf = 0;
  function drawBoxes() {
    cancelAnimationFrame(raf);
    const root = PE.layer().root;
    boxes ??= new Map();
    for (const [id, b] of boxes) if (!ST.viewers.get(id)?.sel?.isConnected) { b.remove(); boxes.delete(id); }
    let any = false;
    for (const [id, v] of ST.viewers) {
      if (!v.sel?.isConnected) continue;
      any = true;
      let b = boxes.get(id);
      if (!b) {
        const color = C.colorFor(id);
        b = document.createElement('div');
        b.style.cssText = `position:absolute;pointer-events:none;border:2px solid ${color};border-radius:4px;box-shadow:0 0 0 3px ${color}33`;
        const tag = document.createElement('span');
        tag.style.cssText = `position:absolute;left:-2px;bottom:calc(100% + 4px);padding:1px 8px;border-radius:4px;background:${color};color:#fff;font:500 12px/18px "Google Sans",Roboto,Arial,sans-serif;white-space:nowrap`;
        b.append(tag);
        root.append(b);
        boxes.set(id, b);
      }
      b.firstChild.textContent = v.name || 'Participant';
      const r = v.sel.getBoundingClientRect();
      b.style.left = `${r.left + scrollX - 3}px`; b.style.top = `${r.top + scrollY - 3}px`;
      b.style.width = `${r.width + 6}px`; b.style.height = `${r.height + 6}px`;
    }
    if (any) raf = requestAnimationFrame(drawBoxes);
  }

  function reply(from, v) {
    const el = v.sel;
    if (!el?.isConnected) { C.send({ t: 's-sel', s: ST.id, none: true }, from); drawBoxes(); return; }
    const hasText = !!el.textContent.trim() && !/^(img|video|canvas|svg|iframe|input|select)$/.test(el.localName);
    C.send({ t: 's-sel', s: ST.id, rect: fraction(el.getBoundingClientRect()), label: PE.U?.label?.({ el }) || el.localName,
      text: hasText ? el.innerText.slice(0, 4000) : null, rich: hasText && !!el.querySelector('*'), image: el.localName === 'img' }, from);
    drawBoxes();
  }

  const STYLE_OK = new Set(['color', 'background-color', 'font-size', 'font-weight', 'font-style', 'text-decoration-line', 'text-align', 'display', 'border-radius', 'opacity']);
  function act(from, v, m) {
    if (m.a === 'undo') {
      const last = v.ops.pop();
      if (last) { try { PE.run(last.inv, { label: `Undo (${v.name || 'meeting'})` }); } catch {} }
      reply(from, v);
      return;
    }
    if (m.a === 'deselect') { v.sel = null; reply(from, v); return; }
    const el = v.sel;
    if (!el?.isConnected) { reply(from, v); return; }
    const ref = () => PE.refOf(el);
    try {
      if (m.a === 'parent') {
        let p = el.parentElement;
        while (p && PE.isOwn(p)) p = p.parentElement;
        if (p && p !== document.documentElement) v.sel = p;
      } else if (m.a === 'delete') {
        if (el === document.body) return;
        run(v, { k: 'remove', r: ref() }, 'Delete');
        v.sel = null;
      } else if (m.a === 'duplicate') {
        const clone = el.cloneNode(true);
        for (const n of [clone, ...clone.querySelectorAll('[id],[data-pe-id]')]) { n.removeAttribute('id'); n.removeAttribute('data-pe-id'); }
        const id = PE.uid();
        clone.setAttribute('data-pe-id', id);
        const json = PE.serialize(clone);
        if (json) run(v, { k: 'insert', r: PE.refOf(el.parentElement), before: el.nextElementSibling ? PE.refOf(el.nextElementSibling) : null, node: json }, 'Duplicate');
      } else if (m.a === 'text' && typeof m.text === 'string') {
        run(v, { k: 'kids', r: ref(), c: [m.text.slice(0, 20000)] }, 'Edit text');
      } else if (m.a === 'style' && m.p && typeof m.p === 'object') {
        const p = {};
        for (const [k, val] of Object.entries(m.p)) if (STYLE_OK.has(k) && typeof val === 'string' && val.length < 80 && !/url\(|expression/i.test(val)) p[k] = val ? `${val} !important` : '';
        if (Object.keys(p).length) run(v, { k: 'style', r: ref(), p }, 'Style');
      } else if (m.a === 'size') {
        const now = parseFloat(getComputedStyle(el).fontSize) || 16;
        const next = Math.max(8, Math.min(160, Math.round(now + Math.sign(+m.d || 0) * Math.max(2, now * 0.12))));
        run(v, { k: 'style', r: ref(), p: { 'font-size': `${next}px !important` } }, 'Text size');
      } else if (m.a === 'move') {
        const cs = getComputedStyle(el);
        const [bx, by] = cs.translate && cs.translate !== 'none' ? cs.translate.split(' ').map((n) => parseFloat(n) || 0) : [0, 0];
        const dx = (+m.dx || 0) * innerWidth, dy = (+m.dy || 0) * innerHeight;
        const p = { translate: `${Math.round(bx + dx)}px ${Math.round((by || 0) + dy)}px !important` };
        if (cs.display === 'inline') p.display = 'inline-block !important';
        run(v, { k: 'style', r: ref(), p }, 'Move');
      }
    } catch (error) { console.warn('[Page Editor] stream:', error.message); }
    reply(from, v);
  }

  // ---------- Highlighting page text ----------
  // A viewer drags over the text in the video (s-hl, points as fractions): while they drag the
  // page shows it as a real text selection, so they see it in the video; on release it becomes a
  // mark, as with the editor's own highlighter (page text mode).
  const HL_OK = /^#[0-9a-f]{6}$/i;
  let hlStyle = null, hlTimer = 0;
  function caretAt(x, y) {
    // The editor's own layers (toolbar, drawing surface, cursors) would catch the point.
    const own = [...document.querySelectorAll(':root > [data-pe-own], body > [data-pe-own]')];
    const saved = own.map((el) => [el.style.getPropertyValue('pointer-events'), el.style.getPropertyPriority('pointer-events')]);
    for (const el of own) el.style.setProperty('pointer-events', 'none', 'important');
    try { return document.caretRangeFromPoint?.(x, y) || null; }
    finally { own.forEach((el, i) => { if (saved[i][0]) el.style.setProperty('pointer-events', saved[i][0], saved[i][1]); else el.style.removeProperty('pointer-events'); }); }
  }
  function textRange(m) {
    if (!Array.isArray(m.a) || !Array.isArray(m.b)) return null;
    const a = caretAt(...toClient(m.a[0], m.a[1])), b = caretAt(...toClient(m.b[0], m.b[1]));
    if (!a || !b || PE.isOwn(a.startContainer.parentElement) || PE.isOwn(b.startContainer.parentElement)) return null;
    const range = document.createRange();
    const before = a.compareBoundaryPoints(Range.START_TO_START, b) <= 0;
    const [first, last] = before ? [a, b] : [b, a];
    try { range.setStart(first.startContainer, first.startOffset); range.setEnd(last.startContainer, last.startOffset); } catch { return null; }
    return range.collapsed ? null : range;
  }
  function endHighlight() {
    clearTimeout(hlTimer);
    hlStyle?.remove(); hlStyle = null;
    getSelection().removeAllRanges();
  }
  function highlight(v, m) {
    if (!hlStyle) {
      // Text can be selected even where the site turns selection off (as the editor's highlighter).
      hlStyle = document.createElement('style');
      hlStyle.setAttribute('data-pe-own', 'style');
      hlStyle.textContent = '*{-webkit-user-select:text!important;user-select:text!important}';
      document.documentElement.append(hlStyle);
    }
    // A drag that never ends (the viewer left) does not leave the selection on the page.
    clearTimeout(hlTimer);
    hlTimer = setTimeout(endHighlight, 4000);
    const range = textRange(m);
    const sel = getSelection();
    if (!m.done) { sel.removeAllRanges(); if (range) sel.addRange(range); return; }
    endHighlight();
    if (!range) return;
    let container = range.commonAncestorContainer;
    if (container.nodeType === 3) container = container.parentElement;
    if (!container || PE.isOwn(container) || container.closest('[contenteditable]')) return;
    const { from, to } = PE.textOffsets(container, range);
    if (to <= from) return;
    try { run(v, { k: 'mark', r: PE.refOf(container), from, to, color: HL_OK.test(m.color || '') ? m.color : '#fde293', id: PE.uid() }, 'Highlight text'); }
    catch (error) { console.warn('[Page Editor] stream highlight:', error.message); }
  }

  // ---------- Incoming ----------
  PE.on('collab-message', ({ from, body: m }) => {
    if (!ST.id || m?.s !== ST.id || typeof m.t !== 'string' || !m.t.startsWith('s-')) return;
    const v = viewer(from, m.name);
    const color = C.colorFor(from);
    if (m.t === 's-pointer') {
      const [x, y] = toPage(m.x, m.y);
      // A laser comes as a batch of the points the pointer went through (share-annotate.js).
      // While it is a laser, its head shows where they point: no arrow and name next to it.
      if (m.laser) { C.laserPoints(from, (Array.isArray(m.pts) ? m.pts.slice(0, 60) : [[m.x, m.y]]).map((q) => toPage(q?.[0], q?.[1]))); C.removeCursor(from); }
      else C.showCursor(from, v.name, x, y, false);
    } else if (m.t === 's-annot') {
      const item = annotFrom(m.a, color);
      if (item) run(v, { k: 'annot', id: `v${String(m.id || PE.uid()).replace(/\W/g, '').slice(0, 16)}`, a: item }, 'Annotation');
    } else if (m.t === 's-erase') {
      const [x, y] = toPage(m.x, m.y);
      const id = PE.U?.annotAt?.(x, y, 10);
      if (id) run(v, { k: 'annot', id, a: null }, 'Erase');
    } else if (m.t === 's-hl') {
      highlight(v, m);
    } else if (m.t === 's-clear') {
      // Their text highlights go too (undone, newest first).
      const marks = v.ops.filter((o) => o.data.k === 'mark');
      for (const o of marks.reverse()) { try { PE.run(o.inv, { label: `Clear (${v.name || 'meeting'})` }); } catch {} }
      if (marks.length) v.ops = v.ops.filter((o) => o.data.k !== 'mark');
      const mine = v.ops.filter((o) => o.data.k === 'annot' && o.data.a).map((o) => o.data.id).filter((id) => PE.annots.has(id));
      if (mine.length) run(v, { k: 'batch', ops: mine.map((id) => ({ k: 'annot', id, a: null })) }, 'Clear');
    } else if (m.t === 's-pick' && ST.edits) {
      const [cx, cy] = toClient(m.x, m.y);
      const el = PE.U?.elementAt?.(cx, cy) ?? document.elementFromPoint(cx, cy);
      v.sel = el && el !== document.body && el !== document.documentElement && !PE.isOwn(el) ? el : null;
      reply(from, v);
    } else if (m.t === 's-act' && ST.edits) {
      act(from, v, m);
    } else if (m.t === 's-act' && m.a === 'undo') {
      act(from, v, m);
    } else if (m.t === 's-hello') {
      announce(from);
    }
  });
  // Selections follow the page (scroll, layout): the viewers get the new box.
  let refreshTimer = 0;
  const refreshSelections = () => {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => { for (const [id, v] of ST.viewers) if (v.sel) reply(id, v); }, 120);
  };
  addEventListener('scroll', refreshSelections, { passive: true, capture: true });
  addEventListener('resize', refreshSelections);
})();
