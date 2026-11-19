/* Page Editor tools: what each toolbar button does with the pointer and keyboard, the selection
   actions (context bar, shortcuts) and the menus. Every change goes through core.js (PE.run /
   PE.record), so it can be undone, saved and shared. */
(() => {
  'use strict';
  const PE = globalThis.PageEditor;
  if (PE.toolsReady) return;
  PE.toolsReady = true;
  const U = PE.U, S = U.state, h = U.h, icon = U.icon;
  const ATTR = 'data-pe-id';
  const T = PE.tools;

  const COLORS = ['#ea4335', '#fbbc04', '#34a853', '#4285f4', '#a142f4', '#ff6d01', '#ffffff', '#202124'];
  const HL_COLORS = ['#fde293', '#a8dab5', '#aecbfa', '#f6aea9', '#fdcfe8', '#d7aefb'];
  const WIDTHS = [2, 4, 8, 14];
  const ICON_CHOICES = ['star', 'favorite', 'check_circle', 'cancel', 'error', 'warning', 'info', 'help', 'lightbulb', 'thumb_up', 'bolt', 'rocket_launch', 'label', 'chat_bubble', 'flashlight_on'];
  const EMOJI = ['👍', '✅', '❌', '⭐', '🔥', '💡', '❓', '🎉', '👀', '❤️', '🚀', '⚠️', '📌', '👉', '😀'];
  const isInline = (el) => getComputedStyle(el).display === 'inline';
  const parseTranslate = (el) => {
    const v = getComputedStyle(el).translate;
    if (!v || v === 'none') return [0, 0];
    const [x = '0', y = '0'] = v.split(' ');
    return [parseFloat(x) || 0, parseFloat(y) || 0];
  };
  const own = (el) => PE.isOwn(el);
  const fresh = () => PE.uid();

  // ---------- Hit testing helpers ----------
  function targetAt(p, { annots = true } = {}) {
    if (annots) { const id = U.annotAt(p.px, p.py); if (id) return { id }; }
    const el = U.elementAt(p.x, p.y);
    if (!el || el === document.body || el === document.documentElement) return null;
    return { el };
  }
  U.targetAt = targetAt;
  const TEXT_TAGS = /^(p|h[1-6]|span|a|li|td|th|button|label|blockquote|figcaption|dt|dd|em|strong|b|i|u|small|code|pre|q|cite|summary|caption|legend|mark|time|abbr|sup|sub|div)$/;
  const hasOwnText = (el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim());
  function textElementAt(p) {
    let el = U.elementAt(p.x, p.y);
    for (let i = 0; el && i < 3; i++, el = el.parentElement) {
      if (el === document.body || el === document.documentElement || own(el)) return null;
      if (/^(img|video|canvas|svg|iframe|input|textarea|select|picture)$/.test(el.localName)) return null;
      if (hasOwnText(el) && TEXT_TAGS.test(el.localName)) return el;
      if (hasOwnText(el)) return el;
    }
    return null;
  }

  // ---------- Images ----------
  /** File picker -> downscaled data URL (webp), or null. */
  U.pickImage = (max = 1600) => new Promise((resolve) => {
    const input = h('input', { type: 'file', accept: 'image/*', style: 'display:none' });
    U.root.append(input);
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      input.remove();
      if (!file) { resolve(null); return; }
      try {
        const bitmap = await createImageBitmap(file);
        const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale);
        canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        resolve({ src: canvas.toDataURL('image/webp', 0.85), width: canvas.width, height: canvas.height });
      } catch { U.toast('This image could not be opened.'); resolve(null); }
    }, { once: true });
    input.addEventListener('cancel', () => { input.remove(); resolve(null); }, { once: true });
    input.click();
  });

  // ---------- Text editing (page text and text annotations) ----------
  let fmtBar = null;
  U.startEdit = (t, p) => {
    U.endEdit();
    if (t.id) {
      const item = PE.annots.get(t.id);
      if (!item || !(item.type === 'text' || item.type === 'note')) return false;
      const node = PE.annotNode(t.id);
      beginAnnotEdit(node, { annot: t.id, before: { ...item } });
      return true;
    }
    const el = t.el;
    if (!el || el === document.body || el === document.documentElement) return false;
    const ref = PE.refOf(el);
    const before = PE.serializeChildren(el);
    if (before == null) { U.toast('This element is too large to edit as text.'); return false; }
    const prevCE = el.getAttribute('contenteditable');
    el.setAttribute('contenteditable', 'true');
    S.editing = { node: el, el, ref, before, prevCE };
    el.focus({ preventScroll: true });
    // Caret where the person clicked, or select everything.
    const sel = getSelection();
    const range = p ? document.caretRangeFromPoint?.(p.x, p.y) : null;
    sel.removeAllRanges();
    if (range && el.contains(range.startContainer)) sel.addRange(range);
    else { const r = document.createRange(); r.selectNodeContents(el); sel.addRange(r); }
    showFormatBar(el);
    U.renderCtx(); U.updateToolbar();
    return true;
  };
  function beginAnnotEdit(node, info) {
    node.setAttribute('contenteditable', 'plaintext-only');
    S.editing = { node, ...info };
    node.focus({ preventScroll: true });
    const r = document.createRange(); r.selectNodeContents(node);
    const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
    if (info.created) r.collapse(false);
    U.renderCtx();
  }
  U.endEdit = () => {
    const ed = S.editing;
    if (!ed) return;
    S.editing = null;
    fmtBar?.remove(); fmtBar = null;
    try { getSelection()?.removeAllRanges(); } catch {}
    if (ed.annot) {
      const text = ed.node.innerText.replace(/\n$/, '');
      ed.node.removeAttribute('contenteditable');
      const item = PE.annots.get(ed.annot);
      if (ed.created) {
        if (!text.trim()) PE.dropPreview(ed.annot);
        else {
          const next = { ...ed.item, text };
          PE.previewAnnot(next);
          PE.record({ k: 'annot', id: ed.annot, a: next }, { k: 'annot', id: ed.annot, a: null }, { label: 'Add text' });
        }
      } else if (item && text !== (ed.before.text || '')) {
        if (!text.trim() && item.type === 'text') PE.run({ k: 'annot', id: ed.annot, a: null });
        else { const next = { ...item, text }; PE.previewAnnot(next); PE.record({ k: 'annot', id: ed.annot, a: next }, { k: 'annot', id: ed.annot, a: ed.before }); }
      } else if (item) PE.previewAnnot(item);
    } else {
      const el = ed.el;
      if (ed.prevCE == null) el.removeAttribute('contenteditable'); else el.setAttribute('contenteditable', ed.prevCE);
      const after = PE.serializeChildren(el);
      if (after && JSON.stringify(after) !== JSON.stringify(ed.before)) {
        PE.record({ k: 'kids', r: ed.ref, c: after }, { k: 'kids', r: PE.refOf(el), c: ed.before }, { label: 'Edit text' });
      }
    }
    U.renderCtx(); U.updateToolbar();
  };

  function exec(cmd, value) {
    try { document.execCommand('styleWithCSS', false, true); document.execCommand(cmd, false, value); } catch {}
  }
  function fontSizeStep(delta) {
    const sel = getSelection();
    if (!sel.rangeCount || sel.isCollapsed) { U.toast('Select some text first.'); return; }
    const anchor = sel.anchorNode?.nodeType === 3 ? sel.anchorNode.parentElement : sel.anchorNode;
    const current = parseFloat(getComputedStyle(anchor).fontSize) || 16;
    const next = Math.max(8, Math.round(current + delta));
    exec('fontSize', '7');
    for (const f of S.editing?.el.querySelectorAll('font[size="7"], span[style*="xxx-large"]') || []) {
      const span = document.createElement('span');
      span.style.fontSize = `${next}px`;
      span.append(...f.childNodes);
      f.replaceWith(span);
    }
  }
  function showFormatBar(el) {
    const keep = (b) => { b.addEventListener('mousedown', (e) => e.preventDefault()); b.addEventListener('pointerdown', (e) => e.stopPropagation()); return b; };
    const btn = (ic, label, fn, key) => keep(U.ctxButton(ic, label, fn, { key }));
    const colorBtn = (ic, label, cmd) => {
      const b = btn(ic, label, () => U.openPopover('fmtColor', b));
      b.dataset.cmd = cmd;
      return b;
    };
    fmtBar = h('div', { class: 'ctx', role: 'toolbar', 'aria-label': 'Text formatting' },
      btn('format_bold', 'Bold', () => exec('bold'), `${isMacKey()}B`),
      btn('format_italic', 'Italic', () => exec('italic'), `${isMacKey()}I`),
      btn('format_underlined', 'Underline', () => exec('underline'), `${isMacKey()}U`),
      btn('strikethrough_s', 'Strikethrough', () => exec('strikeThrough')),
      h('div', { class: 'sep' }),
      colorBtn('format_color_fill', 'Text color', 'foreColor'),
      colorBtn('ink_highlighter', 'Highlight color', 'hiliteColor'),
      btn('unfold_more', 'Bigger text', () => fontSizeStep(2)),
      btn('line_weight', 'Smaller text', () => fontSizeStep(-2)),
      btn('link', 'Link', () => { const url = prompt('Link address', 'https://'); if (url && /^(https?:|mailto:|#|\/)/i.test(url)) exec('createLink', url); }),
      btn('format_align_left', 'Align left', () => exec('justifyLeft')),
      btn('format_align_center', 'Center', () => exec('justifyCenter')),
      h('div', { class: 'sep' }),
      btn('check', 'Done', () => U.endEdit(), 'Esc'));
    U.els.layer.append(fmtBar);
    placeFmtBar();
  }
  const isMacKey = () => (/Mac/.test(navigator.platform) ? '⌘' : 'Ctrl+');
  function placeFmtBar() {
    if (!fmtBar || !S.editing?.el) return;
    const r = S.editing.el.getBoundingClientRect();
    const w = fmtBar.offsetWidth, hh = fmtBar.offsetHeight;
    let y = r.top - hh - 14; if (y < 8) y = Math.min(r.bottom + 14, innerHeight - hh - 8);
    fmtBar.style.left = `${Math.min(Math.max(8, r.left + r.width / 2 - w / 2), innerWidth - w - 8)}px`;
    fmtBar.style.top = `${Math.max(8, y)}px`;
  }
  U.menus.fmtColor = () => {
    const cmd = U.els.layer.querySelector('[data-cmd][aria-expanded="true"]')?.dataset.cmd || 'foreColor';
    const colors = cmd === 'hiliteColor' ? [...HL_COLORS, 'transparent'] : COLORS;
    const pop = h('div', { class: 'sheet' }, h('h3', {}, cmd === 'hiliteColor' ? 'Highlight' : 'Text color'));
    pop.append(swatches(colors, null, (c) => { exec(cmd, c); U.closePopover(); }));
    pop.addEventListener('mousedown', (e) => { if (e.target.localName !== 'input') e.preventDefault(); });
    return pop;
  };

  // ---------- Shared option controls ----------
  function swatches(colors, current, pick, { custom = true } = {}) {
    const row = h('div', { class: 'row' });
    for (const c of colors) {
      row.append(h('button', { class: 'sw', type: 'button', 'aria-label': c, 'aria-pressed': String(c === current), style: `background:${c === 'transparent' ? 'repeating-conic-gradient(#888 0 25%, #ccc 0 50%) 0 0/10px 10px' : c}`,
        onclick: () => { pick(c); row.querySelectorAll('.sw').forEach((s) => s.setAttribute('aria-pressed', String(s.getAttribute('aria-label') === c))); } }));
    }
    if (custom) {
      const input = h('input', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(current || '') ? current : '#4285f4', 'aria-label': 'Custom color' });
      input.addEventListener('input', () => pick(input.value));
      row.append(h('label', { class: 'sw custom', 'data-tip': 'Custom color' }, input));
    }
    return row;
  }
  U.swatches = swatches;
  function widths(current, pick, list = WIDTHS) {
    const row = h('div', { class: 'row' });
    for (const w of list) {
      const b = h('button', { class: 'wd', type: 'button', 'aria-label': `${w} px`, 'data-tip': `${w} px`, 'aria-pressed': String(w === current),
        onclick: () => { pick(w); row.querySelectorAll('.wd').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); } },
      h('i', { style: `width:${Math.min(22, w + 2)}px;height:${Math.min(22, w + 2)}px` }));
      row.append(b);
    }
    return row;
  }
  function segmented(options, current, pick) {
    const seg = h('div', { class: 'seg', role: 'group' });
    for (const [value, label, ic] of options) {
      const b = h('button', { type: 'button', 'aria-pressed': String(value === current), onclick: () => { pick(value); seg.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); } }, ic ? icon(ic) : null, label);
      seg.append(b);
    }
    return seg;
  }
  const setPref = (k, v) => { S[k] = v; U.savePrefs(); U.updateToolbar(); };

  // ---------- Browse: the page works as usual, annotations stay ----------
  T.browse = { pass: true, cursor: 'default' };

  // ---------- Select (and Style) ----------
  let drag = null;
  U.dragging = false;
  function snapshot(t) {
    if (t.id) return { t, item: { ...PE.annots.get(t.id) } };
    const el = t.el;
    return { t, el, translate: PE.readStyle(el, 'translate'), display: PE.readStyle(el, 'display'), inline: isInline(el), base: parseTranslate(el) };
  }
  function snapCandidates(targets) {
    const rects = [];
    const exclude = new Set(targets.filter((t) => t.el).map((t) => t.el));
    const first = targets.find((t) => t.el)?.el;
    const add = (el) => { if (!el || exclude.has(el) || own(el)) return; for (const x of exclude) if (x.contains(el) || el.contains(x) && el !== first?.parentElement) return; const r = el.getBoundingClientRect(); if (r.width && r.height && r.bottom > 0 && r.top < innerHeight) rects.push(r); };
    if (first?.parentElement) { add(first.parentElement); let i = 0; for (const s of first.parentElement.children) { if (i++ > 80) break; add(s); } }
    for (const it of PE.annots.values()) if (!targets.some((t) => t.id === it.id)) { const r = PE.annotRect(it.id); if (r) rects.push(r); }
    rects.push(new DOMRect(0, 0, innerWidth, innerHeight));
    return rects;
  }
  function snap(rect, candidates, disabled) {
    if (disabled) return { dx: 0, dy: 0, guides: [] };
    const TH = 6;
    const xs = [rect.left, rect.left + rect.width / 2, rect.right], ys = [rect.top, rect.top + rect.height / 2, rect.bottom];
    let bx = null, by = null;
    for (const c of candidates) {
      const cx = [c.left, c.left + c.width / 2, c.right], cy = [c.top, c.top + c.height / 2, c.bottom];
      for (const m of xs) for (const v of cx) { const d = v - m; if (Math.abs(d) <= TH && (!bx || Math.abs(d) < Math.abs(bx.d))) bx = { d, v, c }; }
      for (const m of ys) for (const v of cy) { const d = v - m; if (Math.abs(d) <= TH && (!by || Math.abs(d) < Math.abs(by.d))) by = { d, v, c }; }
    }
    const guides = [];
    const r = new DOMRect(rect.left + (bx?.d || 0), rect.top + (by?.d || 0), rect.width, rect.height);
    if (bx) guides.push({ x: bx.v, from: Math.min(r.top, bx.c.top), to: Math.max(r.bottom, bx.c.bottom) });
    if (by) guides.push({ y: by.v, from: Math.min(r.left, by.c.left), to: Math.max(r.right, by.c.right) });
    return { dx: bx?.d || 0, dy: by?.d || 0, guides };
  }
  function previewMove(snaps, dx, dy) {
    for (const s of snaps) {
      if (s.item) { PE.previewAnnot({ ...s.item, x: s.item.x + dx, y: s.item.y + dy }); continue; }
      if (s.inline) PE.writeStyle(s.el, 'display', 'inline-block');
      PE.writeStyle(s.el, 'translate', `${Math.round(s.base[0] + dx)}px ${Math.round(s.base[1] + dy)}px`);
    }
  }
  function commitMove(snaps, label = 'Move', key = null) {
    const ops = [], invs = [];
    for (const s of snaps) {
      if (s.item) {
        const now = PE.annots.get(s.item.id);
        ops.push({ k: 'annot', id: s.item.id, a: now }); invs.unshift({ k: 'annot', id: s.item.id, a: s.item });
        continue;
      }
      const ref = PE.refOf(s.el);
      const p = { translate: PE.readStyle(s.el, 'translate') }, b = { translate: s.translate };
      if (s.inline) { p.display = PE.readStyle(s.el, 'display'); b.display = s.display; }
      ops.push({ k: 'style', r: ref, p }); invs.unshift({ k: 'style', r: { s: ref.id ? `[${ATTR}~="${ref.id}"]` : ref.s }, p: b });
    }
    if (ops.length) PE.record({ k: 'batch', ops }, { k: 'batch', ops: invs }, { label, key });
  }
  // Reordering in the page's own layout (Alt + drag, and the Insert tool).
  function dropAt(p, exclude = []) {
    let el = U.elementAt(p.x, p.y);
    while (el && exclude.some((x) => x === el || x.contains(el))) el = el.parentElement;
    if (!el || el === document.documentElement) return null;
    if (el === document.body) return { parent: document.body, before: null, line: null, inside: document.body.getBoundingClientRect() };
    if (p.shift && !/^(img|input|br|hr|video|canvas|svg|iframe)$/.test(el.localName)) {
      const r = el.getBoundingClientRect();
      return { parent: el, before: null, inside: r };
    }
    const parent = el.parentElement;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(parent);
    const horizontal = (/flex/.test(cs.display) && cs.flexDirection.startsWith('row')) || /^inline/.test(getComputedStyle(el).display) || (/grid/.test(cs.display) && cs.gridAutoFlow.startsWith('column'));
    const before = horizontal ? p.x < r.left + r.width / 2 : p.y < r.top + r.height / 2;
    const line = horizontal
      ? { vertical: true, x: before ? r.left : r.right, y: r.top, size: r.height }
      : { vertical: false, x: r.left, y: before ? r.top : r.bottom, size: r.width };
    return { parent, before: before ? el : el.nextElementSibling, line };
  }
  U.cancelDrag = () => {
    if (drag?.snaps && drag.moved && !drag.reorder) restoreSnaps(drag.snaps);
    drag = null; U.dragging = false; U.guides = []; U.drop = null;
  };
  function restoreSnaps(snaps) {
    for (const s of snaps) {
      if (s.item) PE.previewAnnot(s.item);
      else { PE.writeStyle(s.el, 'translate', s.translate); if (s.inline) PE.writeStyle(s.el, 'display', s.display); }
    }
  }

  T.select = {
    cursor: 'default',
    hover(p) { S.hover = targetAt(p); },
    down(p) {
      const t = targetAt(p);
      if (!t) { if (!p.shift) U.clearSelection(); return; }
      if (p.shift) { U.select([t], { toggle: true }); return; }
      const insideSelected = t.el && S.sel.some((s) => s.el && s.el !== t.el && s.el.contains(t.el));
      if (!U.isSelected(t) && !insideSelected) U.select([t]);
      drag = { start: p, moved: false, reorder: p.alt && S.sel.every((s) => s.el), hit: t, drill: insideSelected };
    },
    move(p) {
      if (!drag) return;
      if (!drag.moved) {
        if (Math.hypot(p.x - drag.start.x, p.y - drag.start.y) < 4) return;
        drag.moved = true; U.dragging = true; S.hover = null;
        drag.snaps = S.sel.map(snapshot);
        drag.rect = U.unionRect();
        drag.candidates = drag.reorder ? null : snapCandidates(S.sel);
      }
      if (drag.reorder) { U.drop = dropAt(p, S.sel.map((s) => s.el)); return; }
      let dx = p.x - drag.start.x, dy = p.y - drag.start.y;
      if (p.shift) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      const r = drag.rect;
      const s = snap(new DOMRect(r.left + dx, r.top + dy, r.width, r.height), drag.candidates, p.mod);
      U.guides = s.guides;
      previewMove(drag.snaps, dx + s.dx, dy + s.dy);
    },
    up(p) {
      const d = drag; drag = null; U.dragging = false; U.guides = [];
      if (!d) return;
      if (!d.moved) { if (d.drill) U.select([d.hit]); return; }
      if (d.reorder) {
        const target = U.drop; U.drop = null;
        if (target) moveInto(S.sel.map((s) => s.el), target.parent, target.before);
        return;
      }
      commitMove(d.snaps);
    },
    dbl(p) { const t = targetAt(p); if (t) U.startEdit(t, p); },
    context(p) {
      const t = targetAt(p);
      if (t && !U.isSelected(t)) U.select([t]);
      if (S.sel.length) U.openPopover('more', null, { x: p.x, y: p.y });
    },
  };
  T.style = { ...T.select, activate() { U.openPanel?.(); }, deactivate() { } };

  function moveInto(els, parent, before) {
    els = els.filter((el) => el !== parent && !el.contains(parent));
    if (!els.length) return;
    els.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    const ops = els.map((el) => ({ k: 'move', r: PE.refOf(el), to: PE.refOf(parent), before: before && !els.includes(before) ? PE.refOf(before) : null }));
    PE.run({ k: 'batch', ops }, { label: 'Reorder' });
    U.toast('Moved in the page layout.', { action: 'Undo', onAction: () => PE.undo(), ms: 3000 });
  }

  // Resize from the handles (one target).
  U.startResize = (e, dir, handle) => {
    const t = S.sel[0];
    if (!t) return;
    const r0 = U.rectOf(t);
    const snapRef = snapshot(t);
    let cssW = 0, cssH = 0, before = {};
    if (t.el) {
      const cs = getComputedStyle(t.el);
      cssW = parseFloat(cs.width) || r0.width; cssH = parseFloat(cs.height) || r0.height;
      for (const prop of ['width', 'height', 'max-width', 'max-height', 'min-width', 'min-height', 'translate', 'display', 'flex-shrink']) before[prop] = PE.readStyle(t.el, prop);
    }
    const ratio = r0.width / Math.max(1, r0.height);
    U.dragging = true;
    try { handle.setPointerCapture(e.pointerId); } catch {}
    const move = (ev) => {
      let dx = ev.clientX - e.clientX, dy = ev.clientY - e.clientY;
      let left = r0.left, top = r0.top, w = r0.width, hh = r0.height;
      if (dir.includes('e')) w = r0.width + dx;
      if (dir.includes('w')) { w = r0.width - dx; }
      if (dir.includes('s')) hh = r0.height + dy;
      if (dir.includes('n')) { hh = r0.height - dy; }
      const keep = ev.shiftKey || (t.el && t.el.localName === 'img' && dir.length === 2);
      if (keep && dir.length === 2) { if (Math.abs(w - r0.width) > Math.abs(hh - r0.height) * ratio) hh = w / ratio; else w = hh * ratio; }
      w = Math.max(4, w); hh = Math.max(4, hh);
      if (dir.includes('w')) left = r0.right - w;
      if (dir.includes('n')) top = r0.bottom - hh;
      const horizontal = /[ew]/.test(dir), vertical = /[ns]/.test(dir) || (keep && dir.length === 2);
      if (t.id) {
        const it = snapRef.item;
        PE.previewAnnot({ ...it, x: it.x + (left - r0.left), y: it.y + (top - r0.top), w: horizontal || keep ? w : it.w, h: vertical || keep ? hh : it.h });
      } else {
        const el = t.el;
        if (snapRef.inline) PE.writeStyle(el, 'display', 'inline-block');
        if (horizontal || keep) { PE.writeStyle(el, 'width', `${Math.round(cssW + (w - r0.width))}px`); PE.writeStyle(el, 'max-width', 'none'); PE.writeStyle(el, 'min-width', '0px'); PE.writeStyle(el, 'flex-shrink', '0'); }
        if (vertical || keep) { PE.writeStyle(el, 'height', `${Math.round(cssH + (hh - r0.height))}px`); PE.writeStyle(el, 'max-height', 'none'); PE.writeStyle(el, 'min-height', '0px'); }
        if (left !== r0.left || top !== r0.top) PE.writeStyle(el, 'translate', `${Math.round(snapRef.base[0] + left - r0.left)}px ${Math.round(snapRef.base[1] + top - r0.top)}px`);
      }
    };
    const up = () => {
      handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', up); handle.removeEventListener('pointercancel', up);
      U.dragging = false;
      if (t.id) { const now = PE.annots.get(t.id); PE.record({ k: 'annot', id: t.id, a: now }, { k: 'annot', id: t.id, a: snapRef.item }, { label: 'Resize' }); return; }
      const ref = PE.refOf(t.el), after = {}, inv = {};
      for (const prop of Object.keys(before)) { const v = PE.readStyle(t.el, prop); if (v !== before[prop]) { after[prop] = v; inv[prop] = before[prop]; } }
      if (Object.keys(after).length) PE.record({ k: 'style', r: ref, p: after }, { k: 'style', r: PE.refOf(t.el), p: inv }, { label: 'Resize' });
    };
    handle.addEventListener('pointermove', move); handle.addEventListener('pointerup', up); handle.addEventListener('pointercancel', up);
  };

  // ---------- Selection actions ----------
  const pageEls = () => S.sel.filter((t) => t.el).map((t) => t.el);
  const annIds = () => S.sel.filter((t) => t.id).map((t) => t.id);
  U.deleteSelection = () => {
    const ops = [
      ...pageEls().filter((el) => el !== document.body).map((el) => ({ k: 'remove', r: PE.refOf(el) })),
      ...annIds().map((id) => ({ k: 'annot', id, a: null })),
    ];
    if (!ops.length) return;
    U.clearSelection();
    PE.run({ k: 'batch', ops }, { label: 'Delete' });
  };
  U.duplicateSelection = () => {
    const ops = [], next = [];
    for (const el of pageEls()) {
      const clone = el.cloneNode(true);
      for (const n of [clone, ...clone.querySelectorAll('[id],[' + ATTR + ']')]) { n.removeAttribute('id'); n.removeAttribute(ATTR); }
      const id = fresh();
      clone.setAttribute(ATTR, id);
      const json = PE.serialize(clone);
      if (!json) { U.toast('This element is too large to duplicate.'); continue; }
      ops.push({ k: 'insert', r: PE.refOf(el.parentElement), before: el.nextElementSibling ? PE.refOf(el.nextElementSibling) : null, node: json });
      next.push({ token: id });
    }
    for (const aid of annIds()) {
      const it = PE.annots.get(aid); const id = fresh();
      ops.push({ k: 'annot', id, a: { ...it, x: it.x + 20, y: it.y + 20, group: undefined } });
      next.push({ id });
    }
    if (!ops.length) return;
    PE.run({ k: 'batch', ops }, { label: 'Duplicate' });
    U.select(next.map((n) => (n.id ? { id: n.id } : { el: document.querySelector(`[${ATTR}~="${n.token}"]`) })).filter((t) => t.id || t.el));
  };
  U.groupSelection = () => {
    if (S.sel.length < 2) { U.toast('Select two or more items to group them (Shift + click).'); return; }
    const g = fresh();
    const ops = [...pageEls().map((el) => ({ k: 'attr', r: PE.refOf(el), a: { 'data-pe-group': g } })), ...annIds().map((id) => ({ k: 'annot', id, a: { ...PE.annots.get(id), group: g } }))];
    PE.run({ k: 'batch', ops }, { label: 'Group' });
    U.toast('Grouped: they are now selected and moved together.', { ms: 3000 });
    U.renderCtx();
  };
  U.ungroupSelection = () => {
    const ops = [...pageEls().filter((el) => el.hasAttribute('data-pe-group')).map((el) => ({ k: 'attr', r: PE.refOf(el), a: { 'data-pe-group': null } })),
      ...annIds().filter((id) => PE.annots.get(id)?.group).map((id) => ({ k: 'annot', id, a: { ...PE.annots.get(id), group: undefined } }))];
    if (ops.length) PE.run({ k: 'batch', ops }, { label: 'Ungroup' });
    U.renderCtx();
  };
  const isGrouped = () => S.sel.some((t) => (t.el ? t.el.hasAttribute('data-pe-group') : PE.annots.get(t.id)?.group));
  U.hideSelection = () => {
    const ops = pageEls().map((el) => ({ k: 'style', r: PE.refOf(el), p: { display: 'none !important' } }));
    const anns = annIds().map((id) => ({ k: 'annot', id, a: { ...PE.annots.get(id), hidden: true } }));
    if (!ops.length && !anns.length) return;
    U.clearSelection();
    PE.run({ k: 'batch', ops: [...ops, ...anns] }, { label: 'Hide' });
    U.toast('Hidden. Undo or Restore the original page to show it again.', { action: 'Undo', onAction: () => PE.undo(), ms: 4000 });
  };
  U.selectParent = () => {
    const el = pageEls()[0];
    let parent = el?.parentElement;
    while (parent && own(parent)) parent = parent.parentElement;
    if (parent && parent !== document.documentElement) U.select([{ el: parent }]);
  };
  U.reorder = (dir) => {
    const el = pageEls()[0];
    if (!el) return;
    let sib = dir < 0 ? el.previousElementSibling : el.nextElementSibling;
    while (sib && own(sib)) sib = dir < 0 ? sib.previousElementSibling : sib.nextElementSibling;
    if (!sib) { U.toast(dir < 0 ? 'Already the first in its container.' : 'Already the last in its container.'); return; }
    const before = dir < 0 ? sib : sib.nextElementSibling;
    PE.run({ k: 'move', r: PE.refOf(el), to: PE.refOf(el.parentElement), before: before ? PE.refOf(before) : null }, { label: 'Reorder' });
  };
  U.zOrder = (front) => {
    const ids = annIds(); if (!ids.length) return;
    // Annotations are drawn in insertion order: remove and add again at the end (front) or start (back).
    const all = [...PE.annots.values()];
    const moving = all.filter((it) => ids.includes(it.id));
    const rest = all.filter((it) => !ids.includes(it.id));
    const order = front ? [...rest, ...moving] : [...moving, ...rest];
    const ops = [...all.map((it) => ({ k: 'annot', id: it.id, a: null })), ...order.map((it) => ({ k: 'annot', id: it.id, a: it }))];
    PE.run({ k: 'batch', ops }, { label: front ? 'Bring to front' : 'Send to back' });
  };
  U.nudge = (dx, dy) => {
    const snaps = S.sel.map(snapshot);
    previewMove(snaps, dx, dy);
    commitMove(snaps, 'Nudge', `nudge:${S.sel.map((t) => t.id || PE.idOf(t.el) || '').join(',')}`);
  };
  U.replaceImage = async () => {
    const el = pageEls()[0];
    if (!el) return;
    const img = await U.pickImage();
    if (!img) return;
    if (el.localName === 'img') {
      const ops = [{ k: 'attr', r: PE.refOf(el), a: { src: img.src, srcset: null, sizes: null } }];
      if (el.parentElement?.localName === 'picture') for (const s of el.parentElement.querySelectorAll('source')) ops.push({ k: 'attr', r: PE.refOf(s), a: { srcset: null } });
      PE.run({ k: 'batch', ops }, { label: 'Replace image' });
    } else {
      PE.run({ k: 'style', r: PE.refOf(el), p: { 'background-image': `url("${img.src}") !important`, 'background-size': 'cover !important', 'background-position': 'center !important' } }, { label: 'Replace image' });
    }
  };
  U.editLink = () => {
    const el = pageEls()[0]?.closest('a');
    if (!el) return;
    const input = h('input', { class: 'in', type: 'url', value: el.getAttribute('href') || '', placeholder: 'https://' });
    U.dialog({ title: 'Edit link', body: input, okLabel: 'Save', onOk: () => {
      const v = input.value.trim();
      if (v && !/^(https?:|mailto:|tel:|#|\/)/i.test(v)) { U.toast('Use an address starting with https://, mailto: or /.'); return false; }
      PE.run({ k: 'attr', r: PE.refOf(el), a: { href: v || null } }, { label: 'Edit link' });
    } });
  };
  U.editHTML = () => {
    const el = pageEls()[0];
    if (!el) return;
    const area = h('textarea', { class: 'in', spellcheck: 'false' });
    area.value = el.outerHTML.replace(/ data-pe-id="[^"]*"/g, '');
    U.dialog({ title: 'Edit HTML', text: 'Scripts and event handlers are removed. The change stays in this browser.', body: area, okLabel: 'Apply', onOk: () => {
      const nodes = PE.parseHTML(area.value);
      if (!nodes) { U.toast('This site does not allow HTML to be parsed. Use the other tools instead.'); return false; }
      const elements = nodes.filter((n) => Array.isArray(n));
      if (!elements.length) { U.toast('There is no element in this HTML.'); return false; }
      const root = elements.length === 1 && nodes.length === 1 ? elements[0] : ['div', {}, nodes];
      const id = fresh();
      root[1] = { ...root[1], [ATTR]: id };
      PE.run({ k: 'batch', ops: [
        { k: 'insert', r: PE.refOf(el.parentElement), before: PE.refOf(el), node: root },
        { k: 'remove', r: PE.refOf(el) },
      ] }, { label: 'Edit HTML' });
      const next = document.querySelector(`[${ATTR}~="${id}"]`);
      if (next) U.select([{ el: next }]);
    } });
  };
  U.wrapSelection = () => {
    const list = pageEls();
    if (!list.length) return;
    const parent = list[0].parentElement;
    if (list.some((el) => el.parentElement !== parent)) { U.toast('Select items that are next to each other in the same container.'); return; }
    list.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    const id = fresh();
    const ops = [{ k: 'insert', r: PE.refOf(parent), before: PE.refOf(list[0]), node: ['div', { [ATTR]: id }, []] }];
    for (const el of list) ops.push({ k: 'move', r: PE.refOf(el), to: { s: `[${ATTR}~="${id}"]` }, before: null });
    PE.run({ k: 'batch', ops }, { label: 'Wrap in container' });
    const wrapper = document.querySelector(`[${ATTR}~="${id}"]`);
    if (wrapper) U.select([{ el: wrapper }]);
  };
  let clip = null;
  U.copySelection = () => {
    const els = pageEls(), ids = annIds();
    if (!els.length && !ids.length) return false;
    clip = { els: els.map((el) => PE.serialize(el)).filter(Boolean), annots: ids.map((id) => ({ ...PE.annots.get(id) })) };
    if (els.length) { try { void navigator.clipboard.writeText(els.map((el) => el.outerHTML.replace(/ data-pe-id="[^"]*"/g, '')).join('\n')); } catch {} }
    U.toast(`Copied ${els.length + ids.length} item${els.length + ids.length > 1 ? 's' : ''}.`, { ms: 2000 });
    return true;
  };
  U.paste = () => {
    if (!clip) return false;
    const anchor = pageEls().at(-1);
    const ops = [], next = [];
    for (const json of clip.els) {
      const copy = structuredClone(json);
      const strip = (n) => { if (!Array.isArray(n)) return; delete n[1].id; delete n[1][ATTR]; n[2].forEach(strip); };
      strip(copy);
      const id = fresh(); copy[1][ATTR] = id;
      const parent = anchor?.parentElement || document.body;
      ops.push({ k: 'insert', r: PE.refOf(parent), before: anchor?.nextElementSibling ? PE.refOf(anchor.nextElementSibling) : null, node: copy });
      next.push({ token: id });
    }
    for (const it of clip.annots) { const id = fresh(); ops.push({ k: 'annot', id, a: { ...it, x: it.x + 24, y: it.y + 24, group: undefined } }); next.push({ id }); }
    if (!ops.length) return false;
    PE.run({ k: 'batch', ops }, { label: 'Paste' });
    U.select(next.map((n) => (n.id ? { id: n.id } : { el: document.querySelector(`[${ATTR}~="${n.token}"]`) })).filter((t) => t.id || t.el));
    return true;
  };

  // Context bar for the selection.
  U.ctxItems = (sel) => {
    const b = U.ctxButton;
    const els = sel.filter((t) => t.el).map((t) => t.el);
    const ids = sel.filter((t) => t.id);
    const items = [];
    if (els.length === 1 && !ids.length) {
      const el = els[0];
      items.push(b('north', 'Select parent', () => U.selectParent(), { key: 'Shift+Enter' }));
      if (hasOwnText(el) || el.textContent.trim()) items.push(b('title', 'Edit text', () => U.startEdit({ el }), { key: 'Enter' }));
      if (el.localName === 'img' || getComputedStyle(el).backgroundImage !== 'none') items.push(b('image', 'Replace image', () => U.replaceImage()));
      if (el.closest('a')) items.push(b('link', 'Edit link', () => U.editLink()));
    }
    if (ids.length && !els.length) {
      const it = PE.annots.get(ids[0].id);
      const sw = b('palette', 'Color', () => U.openPopover('annotStyle', sw));
      sw.style.color = it?.color || '#ea4335';
      items.push(sw);
      if (ids.length === 1 && (it?.type === 'text' || it?.type === 'note')) items.push(b('title', 'Edit text', () => U.startEdit(ids[0]), { key: 'Enter' }));
    }
    if (els.length) items.push(b('palette', 'Style', () => U.openPanel()));
    items.push('|');
    items.push(b('content_copy', 'Duplicate', () => U.duplicateSelection(), { key: `${isMacKey()}D` }));
    if (els.length === 1 && !ids.length) {
      items.push(b('arrow_upward', 'Move before the previous item', () => U.reorder(-1)));
      items.push(b('arrow_downward', 'Move after the next item', () => U.reorder(1)));
    }
    if (ids.length && !els.length) {
      items.push(b('flip_to_front', 'Bring to front', () => U.zOrder(true), { key: `${isMacKey()}]` }));
      items.push(b('flip_to_back', 'Send to back', () => U.zOrder(false), { key: `${isMacKey()}[` }));
    }
    if (isGrouped()) items.push(b('group_off', 'Ungroup', () => U.ungroupSelection(), { key: `${isMacKey()}Shift+G` }));
    else if (sel.length > 1) items.push(b('group', 'Group', () => U.groupSelection(), { key: `${isMacKey()}G` }));
    items.push(b('visibility_off', 'Hide', () => U.hideSelection()));
    items.push(b('delete', 'Delete', () => U.deleteSelection(), { key: 'Delete' }));
    const more = b('more_vert', 'More', () => U.openPopover('more', more));
    items.push(more);
    return items;
  };

  U.menus.more = () => {
    const els = pageEls();
    const menu = h('div', { role: 'menu' });
    if (els.length === 1) {
      menu.append(U.mi('code', 'Edit HTML…', () => U.editHTML()));
      menu.append(U.mi('content_copy', 'Copy HTML', () => U.copySelection(), { key: `${isMacKey()}C` }));
    } else menu.append(U.mi('content_copy', 'Copy', () => U.copySelection(), { key: `${isMacKey()}C` }));
    menu.append(U.mi('content_paste', 'Paste', () => U.paste(), { key: `${isMacKey()}V`, disabled: !clip }));
    if (els.length) menu.append(U.mi('select', 'Wrap in a container', () => U.wrapSelection()));
    if (els.length === 1) {
      menu.append(U.mi('flashlight_on', 'Spotlight this', () => U.spot.element(els[0])));
      menu.append(U.mi('data_object', 'Copy CSS selector', () => { try { void navigator.clipboard.writeText(PE.refOf(els[0]).s); U.toast('Selector copied.', { ms: 2000 }); } catch {} }));
    }
    menu.append(h('div', { class: 'msep' }));
    if (S.sel.length > 1) menu.append(U.mi('group', 'Group', () => U.groupSelection(), { key: `${isMacKey()}G` }));
    menu.append(U.mi('visibility_off', 'Hide', () => U.hideSelection()));
    menu.append(U.mi('delete', 'Delete', () => U.deleteSelection(), { key: 'Delete', danger: true }));
    return menu;
  };
  U.menus.annotStyle = () => {
    const ids = annIds();
    const first = PE.annots.get(ids[0]);
    const apply = (patch, key) => {
      const ops = ids.map((id) => ({ k: 'annot', id, a: { ...PE.annots.get(id), ...patch } }));
      PE.run({ k: 'batch', ops }, { key: `annot-style:${key}:${ids.join(',')}` });
    };
    const pop = h('div', { class: 'sheet' }, h('h3', {}, 'Color'));
    pop.append(swatches(first?.type === 'hl' ? HL_COLORS : COLORS, first?.color, (c) => apply({ color: c }, 'color')));
    if (['pen', 'rect', 'ellipse', 'line', 'arrow'].includes(first?.type)) { pop.append(h('h3', {}, 'Thickness')); pop.append(widths(first.width, (w) => apply({ width: w }, 'width'))); }
    if (['rect', 'ellipse'].includes(first?.type)) { pop.append(h('h3', {}, 'Fill')); pop.append(segmented([['none', 'None'], ['tint', 'Tint'], ['solid', 'Solid']], first.fill && first.fill !== 'none' ? (first.fill.length === 9 ? 'tint' : 'solid') : 'none', (v) => apply({ fill: v === 'none' ? 'none' : v === 'tint' ? `${toHex(first.color)}33` : toHex(first.color) }, 'fill'))); }
    if (['text', 'note'].includes(first?.type)) { pop.append(h('h3', {}, 'Size')); pop.append(widths(first.size, (s) => apply({ size: s }, 'size'), [14, 20, 28, 40])); }
    if (first?.type === 'note') { pop.append(h('h3', {}, 'Note color')); pop.append(swatches(['#fde293', '#ccff90', '#cbf0f8', '#fdcfe8', '#ffffff'], first.fill, (c) => apply({ fill: c }, 'fill'), { custom: false })); }
    pop.append(h('h3', {}, 'Opacity'));
    const range = h('input', { type: 'range', min: '10', max: '100', value: String(Math.round((first?.opacity ?? 1) * 100)) });
    const out = h('output', {}, `${range.value}%`);
    range.addEventListener('input', () => { out.textContent = `${range.value}%`; apply({ opacity: +range.value / 100 }, 'opacity'); });
    pop.append(h('div', { class: 'range' }, range, out));
    return pop;
  };
  const toHex = (c) => (/^#[0-9a-f]{6}$/i.test(c || '') ? c : '#ea4335');

  // Keyboard shortcuts on the selection (called by ui.js; true = handled).
  U.keys = (e) => {
    const k = e.key, m = e.ctrlKey || e.metaKey;
    if (m && k.toLowerCase() === 'c' && S.sel.length) { if (getSelection()?.toString()) return false; return U.copySelection(); }
    if (m && k.toLowerCase() === 'v') return U.paste();
    if (!S.sel.length) return false;
    if (k === 'Delete' || k === 'Backspace') { U.deleteSelection(); return true; }
    if (m && k.toLowerCase() === 'd') { U.duplicateSelection(); return true; }
    if (m && k.toLowerCase() === 'g') { if (e.shiftKey) U.ungroupSelection(); else U.groupSelection(); return true; }
    if (m && k === ']') { U.zOrder(true); return true; }
    if (m && k === '[') { U.zOrder(false); return true; }
    if (k === 'Enter' && e.shiftKey) { U.selectParent(); return true; }
    if (k === 'Enter') { return U.startEdit(S.sel[0]); }
    const step = e.shiftKey ? 10 : 1;
    const arrows = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (arrows[k] && !m) { U.nudge(...arrows[k]); return true; }
    return false;
  };

  // ---------- Pen and freehand highlighter ----------
  function simplify(points, tolerance = 0.8) {
    if (points.length < 3) return points;
    const out = [points[0]];
    for (let i = 1; i < points.length - 1; i++) {
      const [x, y] = points[i], [lx, ly] = out[out.length - 1];
      if (Math.hypot(x - lx, y - ly) >= tolerance * 2) out.push(points[i]);
    }
    out.push(points[points.length - 1]);
    return out;
  }
  function strokeItem(id, type, abs, color, width) {
    let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
    for (const [x, y] of abs) { l = Math.min(l, x); t = Math.min(t, y); r = Math.max(r, x); b = Math.max(b, y); }
    const w = Math.max(1, r - l), hh = Math.max(1, b - t);
    return { id, type, x: l, y: t, w, h: hh, color, width, pts: abs.map(([x, y]) => [+((x - l) / w).toFixed(4), +((y - t) / hh).toFixed(4)]) };
  }
  function freehand(type) {
    let stroke = null;
    return {
      cursor: 'crosshair',
      down(p) { stroke = { id: fresh(), pts: [[p.px, p.py]] }; draw(); },
      move(p) {
        if (!stroke) return;
        const events = p.e.getCoalescedEvents?.() || [p.e];
        for (const ev of events) stroke.pts.push([ev.clientX + scrollX, ev.clientY + scrollY]);
        draw();
      },
      up() {
        if (!stroke) return;
        const s = stroke; stroke = null;
        const item = strokeItem(s.id, type, simplify(s.pts), type === 'hl' ? S.hlColor : S.color, type === 'hl' ? 18 : S.width);
        PE.previewAnnot(item);
        PE.record({ k: 'annot', id: s.id, a: item }, { k: 'annot', id: s.id, a: null }, { label: type === 'hl' ? 'Highlight' : 'Draw' });
      },
    };
    function draw() { PE.previewAnnot(strokeItem(stroke.id, type, stroke.pts, type === 'hl' ? S.hlColor : S.color, type === 'hl' ? 18 : S.width)); }
  }
  T.pen = freehand('pen');
  U.menus.pen = () => {
    const pop = h('div', { class: 'sheet' }, h('h3', {}, 'Color'));
    pop.append(swatches(COLORS, S.color, (c) => setPref('color', c)));
    pop.append(h('h3', {}, 'Thickness'), widths(S.width, (w) => setPref('width', w)));
    return pop;
  };

  // ---------- Highlighter: page text (real <mark>) or freehand ----------
  const hlFree = freehand('hl');
  let hlStyle = null;
  const blockLinks = (e) => { if (S.open && S.tool === 'highlighter' && S.hlMode === 'text' && !PE.isOwn(e.target) && e.target.closest?.('a,button,[role=button],label')) { e.preventDefault(); e.stopPropagation(); } };
  function onTextSelected(e) {
    if (!S.open || S.tool !== 'highlighter' || S.hlMode !== 'text' || PE.isOwn(e.target)) return;
    setTimeout(() => {
      const sel = getSelection();
      if (!sel.rangeCount || sel.isCollapsed) return;
      const range = sel.getRangeAt(0);
      let container = range.commonAncestorContainer;
      if (container.nodeType === 3) container = container.parentElement;
      if (!container || own(container) || container.closest('[contenteditable]')) return;
      const { from, to } = PE.textOffsets(container, range);
      if (to <= from) return;
      const id = fresh();
      try { PE.run({ k: 'mark', r: PE.refOf(container), from, to, color: S.hlColor, id }, { label: 'Highlight text' }); }
      catch { U.toast('This text could not be highlighted.'); }
      sel.removeAllRanges();
    }, 0);
  }
  T.highlighter = {
    get pass() { return S.hlMode === 'text'; },
    get cursor() { return S.hlMode === 'text' ? 'text' : 'crosshair'; },
    activate() {
      if (S.hlMode !== 'text') return;
      // Text can be selected even where the site turns selection off; links don't navigate.
      hlStyle = document.createElement('style');
      hlStyle.setAttribute('data-pe-own', 'style');
      hlStyle.textContent = '*{-webkit-user-select:text!important;user-select:text!important}a,img{-webkit-user-drag:none!important}';
      document.documentElement.append(hlStyle);
      document.addEventListener('click', blockLinks, true);
      document.addEventListener('pointerup', onTextSelected, true);
      document.addEventListener('keyup', onTextSelected, true);
    },
    deactivate() {
      hlStyle?.remove(); hlStyle = null;
      document.removeEventListener('click', blockLinks, true);
      document.removeEventListener('pointerup', onTextSelected, true);
      document.removeEventListener('keyup', onTextSelected, true);
    },
    down: (p) => hlFree.down(p), move: (p) => hlFree.move(p), up: (p) => hlFree.up(p),
  };
  U.menus.highlighter = () => {
    const pop = h('div', { class: 'sheet' }, h('h3', {}, 'Mode'));
    pop.append(segmented([['text', 'Page text', 'text_fields'], ['free', 'Freehand', 'brush']], S.hlMode, (v) => { T.highlighter.deactivate(); setPref('hlMode', v); U.setTool('highlighter'); }));
    pop.append(h('p', { class: 'note' }, S.hlMode === 'text' ? 'Select text on the page to mark it. The marks are part of the page and can be saved.' : 'Draw over anything, like a marker pen.'));
    pop.append(h('h3', {}, 'Color'), swatches(HL_COLORS, S.hlColor, (c) => setPref('hlColor', c)));
    return pop;
  };

  // ---------- Text ----------
  T.text = {
    cursor: 'text',
    hover(p) {
      const id = U.annotAt(p.px, p.py);
      if (id && ['text', 'note'].includes(PE.annots.get(id)?.type)) { S.hover = { id }; return; }
      const el = p.shift ? null : textElementAt(p);
      S.hover = el ? { el } : null;
    },
    down(p) {
      const id = U.annotAt(p.px, p.py);
      if (id && U.startEdit({ id })) return;
      if (!p.shift) { const el = textElementAt(p); if (el) { U.startEdit({ el }, p); return; } }
      createTextItem(S.textKind, p);
    },
  };
  function createTextItem(kind, p) {
    const note = kind === 'note';
    const size = note ? 15 : S.textSize;
    const item = { id: fresh(), type: note ? 'note' : 'text', x: Math.round(p.px), y: Math.round(p.py - (note ? 0 : size * 0.7)), w: note ? 220 : 320, h: note ? 120 : Math.round(size * 1.4), color: note ? '#202124' : S.color, size, text: '' };
    if (note) item.fill = '#fde293';
    PE.previewAnnot(item);
    const node = PE.annotNode(item.id);
    beginAnnotEdit(node, { annot: item.id, item, created: true });
  }
  U.menus.text = () => {
    const pop = h('div', { class: 'sheet' }, h('h3', {}, 'New text'));
    pop.append(segmented([['text', 'Text', 'title'], ['note', 'Sticky note', 'sticky_note_2']], S.textKind, (v) => setPref('textKind', v)));
    pop.append(h('p', { class: 'note' }, 'Click text on the page to edit it. Click elsewhere (or Shift + click) to add new text.'));
    pop.append(h('h3', {}, 'Color'), swatches(COLORS, S.color, (c) => setPref('color', c)));
    pop.append(h('h3', {}, 'Size'), widths(S.textSize, (s) => setPref('textSize', s), [14, 20, 28, 40]));
    return pop;
  };

  // ---------- Graphics: shapes, arrows, notes, numbers, icons, emoji, images ----------
  const DRAWN = new Set(['rect', 'ellipse', 'line', 'arrow']);
  let shape = null;
  function shapeItem(kind, a, b, constrain) {
    let [x1, y1] = a, [x2, y2] = b;
    if (constrain) {
      if (kind === 'line' || kind === 'arrow') {
        const ang = Math.round(Math.atan2(y2 - y1, x2 - x1) / (Math.PI / 4)) * (Math.PI / 4), len = Math.hypot(x2 - x1, y2 - y1);
        x2 = x1 + Math.cos(ang) * len; y2 = y1 + Math.sin(ang) * len;
      } else { const s = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1)); x2 = x1 + Math.sign(x2 - x1 || 1) * s; y2 = y1 + Math.sign(y2 - y1 || 1) * s; }
    }
    const l = Math.min(x1, x2), t = Math.min(y1, y2), w = Math.max(1, Math.abs(x2 - x1)), hh = Math.max(1, Math.abs(y2 - y1));
    const item = { type: kind, x: l, y: t, w, h: hh, color: S.color, width: S.width };
    if (kind === 'line' || kind === 'arrow') item.pts = [[(x1 - l) / w, (y1 - t) / hh], [(x2 - l) / w, (y2 - t) / hh]];
    else item.fill = S.fill ? `${toHex(S.color)}33` : 'none';
    return item;
  }
  T.shape = {
    cursor: 'crosshair',
    async down(p) {
      const kind = S.shape;
      if (DRAWN.has(kind)) { shape = { id: fresh(), a: [p.px, p.py] }; PE.previewAnnot({ id: shape.id, ...shapeItem(kind, shape.a, shape.a) }); return; }
      const id = fresh();
      let item = null;
      if (kind === 'note') { createTextItem('note', p); return; }
      if (kind === 'badge') { const n = nextBadge(); item = { type: 'badge', x: p.px - 16, y: p.py - 16, w: 32, h: 32, color: S.color, text: String(n) }; }
      if (kind === 'icon') item = { type: 'icon', icon: S.icon, x: p.px - 24, y: p.py - 24, w: 48, h: 48, color: S.color };
      if (kind === 'emoji') item = { type: 'emoji', text: S.emoji, x: p.px - 24, y: p.py - 24, w: 48, h: 48 };
      if (kind === 'image') {
        const img = await U.pickImage(1200);
        if (!img) return;
        const scale = Math.min(1, 480 / img.width);
        item = { type: 'image', src: img.src, x: p.px, y: p.py, w: Math.round(img.width * scale), h: Math.round(img.height * scale) };
      }
      if (!item) return;
      PE.run({ k: 'annot', id, a: item }, { label: 'Add graphic' });
      if (kind !== 'badge') { U.setTool('select'); U.select([{ id }]); }
    },
    move(p) { if (shape) PE.previewAnnot({ id: shape.id, ...shapeItem(S.shape, shape.a, [p.px, p.py], p.shift) }); },
    up(p) {
      if (!shape) return;
      const s = shape; shape = null;
      let item = shapeItem(S.shape, s.a, [p.px, p.py], p.shift);
      if (Math.hypot(p.px - s.a[0], p.py - s.a[1]) < 6) {
        // A click: a default size at that point.
        item = S.shape === 'line' || S.shape === 'arrow' ? shapeItem(S.shape, s.a, [s.a[0] + 160, s.a[1]]) : shapeItem(S.shape, [s.a[0] - 80, s.a[1] - 50], [s.a[0] + 80, s.a[1] + 50]);
      }
      item.id = s.id;
      PE.previewAnnot(item);
      PE.record({ k: 'annot', id: s.id, a: item }, { k: 'annot', id: s.id, a: null }, { label: 'Add shape' });
    },
  };
  function nextBadge() { let max = 0; for (const it of PE.annots.values()) if (it.type === 'badge') max = Math.max(max, parseInt(it.text, 10) || 0); return max + 1; }
  U.menus.shape = () => {
    const pop = h('div', { class: 'sheet' }, h('h3', {}, 'Graphic'));
    const kinds = [['rect', 'rectangle', 'Rectangle'], ['ellipse', 'circle', 'Ellipse'], ['line', 'horizontal_rule', 'Line'], ['arrow', 'arrow_right_alt', 'Arrow'], ['note', 'sticky_note_2', 'Sticky note'],
      ['badge', 'counter_1', 'Number marker'], ['icon', 'star', 'Icon'], ['emoji', 'add_reaction', 'Emoji'], ['image', 'image', 'Image']];
    const grid = h('div', { class: 'grid' });
    for (const [k, ic, label] of kinds) grid.append(h('button', { class: 'tile', type: 'button', 'aria-label': label, 'data-tip': label, 'aria-pressed': String(S.shape === k), onclick: () => { setPref('shape', k); U.refreshPopover(); } }, icon(ic)));
    pop.append(grid);
    if (S.shape === 'icon') {
      pop.append(h('h3', {}, 'Icon'));
      const g = h('div', { class: 'grid' });
      for (const name of ICON_CHOICES) g.append(h('button', { class: 'tile', type: 'button', 'aria-label': name.replace(/_/g, ' '), 'aria-pressed': String(S.icon === name), onclick: () => { setPref('icon', name); U.refreshPopover(); } }, icon(name)));
      pop.append(g);
    }
    if (S.shape === 'emoji') {
      pop.append(h('h3', {}, 'Emoji'));
      const g = h('div', { class: 'grid' });
      for (const e of EMOJI) g.append(h('button', { class: 'tile', type: 'button', 'aria-label': e, 'aria-pressed': String(S.emoji === e), onclick: () => { setPref('emoji', e); U.refreshPopover(); } }, e));
      pop.append(g);
    }
    if (S.shape !== 'emoji' && S.shape !== 'image' && S.shape !== 'note') pop.append(h('h3', {}, 'Color'), swatches(COLORS, S.color, (c) => setPref('color', c)));
    if (DRAWN.has(S.shape)) pop.append(h('h3', {}, 'Thickness'), widths(S.width, (w) => setPref('width', w)));
    if (S.shape === 'rect' || S.shape === 'ellipse') pop.append(h('h3', {}, 'Fill'), segmented([[false, 'Outline'], [true, 'Tinted']], S.fill, (v) => setPref('fill', v)));
    pop.append(h('p', { class: 'note' }, DRAWN.has(S.shape) ? 'Drag to draw. Shift keeps it straight or square.' : S.shape === 'image' ? 'Click where the image goes, then choose a file.' : 'Click where it goes.'));
    return pop;
  };

  // ---------- Insert real elements in the page ----------
  const BLOCKS = {
    heading: ['Heading', 'title', () => ['h2', { style: 'margin:16px 0;font-size:32px;line-height:1.25;font-weight:600' }, ['New heading']]],
    paragraph: ['Paragraph', 'text_fields', () => ['p', { style: 'margin:12px 0;font-size:16px;line-height:1.6' }, ['Write something here.']]],
    button: ['Button', 'ads_click', () => ['a', { href: '#', role: 'button', style: 'display:inline-block;padding:10px 24px;border-radius:20px;background:#0b57d0;color:#fff;font:500 14px/20px "Google Sans",Roboto,Arial,sans-serif;text-decoration:none' }, ['Button']]],
    link: ['Link', 'link', () => ['a', { href: 'https://', style: 'color:#0b57d0;text-decoration:underline' }, ['Link text']]],
    image: ['Image', 'image', null],
    box: ['Container', 'crop_free', () => ['div', { style: 'min-height:96px;padding:24px;margin:16px 0;border-radius:16px;background:#e8f0fe;color:#1f1f1f' }, ['Container']]],
    callout: ['Callout', 'lightbulb', () => ['div', { style: 'display:flex;gap:12px;align-items:flex-start;padding:16px;margin:16px 0;border-radius:12px;background:#fef7e0;color:#1f1f1f;font-size:15px;line-height:1.5' }, ['💡', ['span', {}, ['Add a note for the reader.']]]]],
    quote: ['Quote', 'format_quote', () => ['blockquote', { style: 'margin:16px 0;padding:12px 20px;border-left:4px solid #0b57d0;background:#f8fafd;color:#1f1f1f;font-style:italic' }, ['A quote worth sharing.']]],
    divider: ['Divider', 'horizontal_rule', () => ['hr', { style: 'margin:24px 0;border:0;border-top:1px solid #c4c7c5' }, []]],
    html: ['Custom HTML…', 'code', null],
  };
  let pendingInsert = null; // { json }
  T.insert = {
    cursor: 'copy',
    activate() { if (!pendingInsert) setTimeout(() => U.openPopover('insert', U.els.tools.insert), 0); },
    deactivate() { pendingInsert = null; U.drop = null; },
    hover(p) { U.drop = pendingInsert ? dropAt(p) : null; },
    down(p) {
      if (!pendingInsert) { U.openPopover('insert', U.els.tools.insert); return; }
      const target = dropAt(p);
      U.drop = null;
      if (!target) return;
      const json = pendingInsert.json;
      const id = fresh();
      json[1] = { ...json[1], [ATTR]: id };
      PE.run({ k: 'insert', r: PE.refOf(target.parent), before: target.before ? PE.refOf(target.before) : null, node: json }, { label: 'Insert element' });
      pendingInsert = null;
      const el = document.querySelector(`[${ATTR}~="${id}"]`);
      U.setTool('select');
      if (el) { U.select([{ el }]); if (el.textContent.trim() && el.localName !== 'div') U.startEdit({ el }); }
    },
  };
  function arm(json) {
    pendingInsert = { json };
    if (S.tool !== 'insert') U.setTool('insert');
    U.toast('Click where it goes. Shift + click puts it inside the element.', { ms: 4000 });
  }
  U.menus.insert = () => {
    const menu = h('div', { role: 'menu' });
    menu.append(h('p', { class: 'note' }, 'Real elements, added to the page itself.'));
    for (const [key, [label, ic, make]] of Object.entries(BLOCKS)) {
      menu.append(U.mi(ic, label, async () => {
        if (key === 'image') {
          const img = await U.pickImage();
          if (img) arm(['img', { src: img.src, alt: '', style: `display:block;max-width:100%;width:${Math.min(img.width, 640)}px;height:auto;border-radius:8px` }, []]);
          return;
        }
        if (key === 'html') {
          const area = h('textarea', { class: 'in', spellcheck: 'false', placeholder: '<section>…</section>' });
          U.dialog({ title: 'Insert HTML', text: 'Scripts and event handlers are removed.', body: area, okLabel: 'Place', onOk: () => {
            const nodes = PE.parseHTML(area.value);
            if (!nodes) { U.toast('This site does not allow HTML to be parsed.'); return false; }
            if (!nodes.length) return false;
            arm(nodes.length === 1 && Array.isArray(nodes[0]) ? nodes[0] : ['div', {}, nodes]);
          } });
          return;
        }
        arm(make());
      }));
    }
    return menu;
  };

  // ---------- Eraser ----------
  let erasing = null;
  const ERASER_CURSOR = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><circle cx="12" cy="12" r="9" fill="rgba(255,255,255,.25)" stroke="#202124" stroke-width="1.5"/><circle cx="12" cy="12" r="10" fill="none" stroke="#fff" stroke-width=".8"/></svg>')}") 12 12, crosshair`;
  function eraseAt(p) {
    const id = U.annotAt(p.px, p.py, 9);
    if (id && !erasing.ids.has(id)) { erasing.ids.add(id); const n = PE.annotNode(id); if (n) n.style.opacity = '.15'; }
    for (const el of document.elementsFromPoint(p.x, p.y)) {
      const mark = el.closest?.('mark[data-pe-mark]');
      if (mark) {
        const mid = mark.getAttribute('data-pe-mark');
        if (!erasing.marks.has(mid)) { erasing.marks.add(mid); for (const m of document.querySelectorAll(`mark[data-pe-mark="${CSS.escape(mid)}"]`)) m.style.opacity = '.3'; }
      }
    }
  }
  T.eraser = {
    cursor: ERASER_CURSOR,
    hover(p) { const id = U.annotAt(p.px, p.py, 9); S.hover = id ? { id } : null; },
    down(p) { erasing = { ids: new Set(), marks: new Set() }; eraseAt(p); },
    move(p) { if (erasing) for (const ev of p.e.getCoalescedEvents?.() || [p.e]) eraseAt(U.pt(ev)); },
    up() {
      const e = erasing; erasing = null;
      if (!e) return;
      const ops = [...[...e.ids].map((id) => ({ k: 'annot', id, a: null })), ...[...e.marks].map((id) => ({ k: 'unmark', id }))];
      if (ops.length) PE.run({ k: 'batch', ops }, { label: 'Erase' });
    },
  };

  // ---------- Spotlight ----------
  const spot = { kind: null, rect: null, el: null, x: 0, y: 0 };
  const trail = [];
  let laserLoop = 0;
  U.spot = {
    active: () => !!spot.kind,
    clear() { spot.kind = null; spot.el = null; renderSpot(); },
    element(el) { spot.kind = 'el'; spot.el = el; renderSpot(); },
  };
  function renderSpot() {
    const node = U.els?.spot;
    if (!node) return;
    let r = null;
    if (spot.kind === 'el' && spot.el?.isConnected) { const b = spot.el.getBoundingClientRect(); r = new DOMRect(b.left - 10, b.top - 10, b.width + 20, b.height + 20); }
    else if (spot.kind === 'rect' && spot.rect) r = new DOMRect(spot.rect.x - scrollX, spot.rect.y - scrollY, spot.rect.w, spot.rect.h);
    else if (spot.kind === 'focus') r = new DOMRect(spot.x - 130, spot.y - 130, 260, 260);
    node.hidden = !r;
    node.classList.toggle('focus', spot.kind === 'focus');
    node.classList.toggle('live', !!spot.dragging || spot.kind === 'focus');
    if (r) { node.style.left = `${r.left}px`; node.style.top = `${r.top}px`; node.style.width = `${r.width}px`; node.style.height = `${r.height}px`; }
  }
  function drawLaser() {
    const canvas = U.els.laser;
    const dpr = devicePixelRatio || 1;
    if (canvas.width !== innerWidth * dpr || canvas.height !== innerHeight * dpr) { canvas.width = innerWidth * dpr; canvas.height = innerHeight * dpr; canvas.style.width = `${innerWidth}px`; canvas.style.height = `${innerHeight}px`; }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    const now = performance.now();
    while (trail.length && now - trail[0].t > 500) trail.shift();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (let i = 1; i < trail.length; i++) {
      const a = trail[i - 1], b = trail[i], life = 1 - (now - b.t) / 500;
      ctx.strokeStyle = `rgba(234,67,53,${0.85 * life})`; ctx.lineWidth = 2 + 6 * life;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    const last = trail.at(-1);
    if (last && S.tool === 'spotlight' && S.spotMode === 'laser') {
      ctx.shadowColor = 'rgba(234,67,53,.8)'; ctx.shadowBlur = 16;
      ctx.fillStyle = '#ea4335'; ctx.beginPath(); ctx.arc(last.x, last.y, 6, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
    }
    laserLoop = trail.length || (S.tool === 'spotlight' && S.spotMode === 'laser') ? requestAnimationFrame(drawLaser) : 0;
    if (!laserLoop) ctx.clearRect(0, 0, innerWidth, innerHeight);
  }
  T.spotlight = {
    get cursor() { return S.spotMode === 'laser' ? 'none' : S.spotMode === 'focus' ? 'none' : 'crosshair'; },
    activate() { if (S.spotMode === 'focus') { spot.kind = 'focus'; spot.x = innerWidth / 2; spot.y = innerHeight / 2; renderSpot(); } if (S.spotMode === 'laser' && !laserLoop) laserLoop = requestAnimationFrame(drawLaser); },
    deactivate() { if (spot.kind === 'focus') U.spot.clear(); },
    hover(p) {
      if (S.spotMode === 'element') { const t = targetAt(p, { annots: false }); S.hover = t; }
      else if (S.spotMode === 'focus') { spot.x = p.x; spot.y = p.y; renderSpot(); }
      else if (S.spotMode === 'laser') { trail.push({ x: p.x, y: p.y, t: performance.now() }); if (!laserLoop) laserLoop = requestAnimationFrame(drawLaser); }
    },
    down(p) {
      if (S.spotMode === 'region') { spot.drag = { x: p.px, y: p.py }; spot.kind = 'rect'; spot.dragging = true; spot.rect = { x: p.px, y: p.py, w: 0, h: 0 }; renderSpot(); }
      else if (S.spotMode === 'element') { const t = targetAt(p, { annots: false }); if (t) U.spot.element(t.el); else U.spot.clear(); S.hover = null; }
      else T.spotlight.hover(p);
    },
    move(p) {
      if (S.spotMode === 'region' && spot.drag) {
        spot.rect = { x: Math.min(p.px, spot.drag.x), y: Math.min(p.py, spot.drag.y), w: Math.abs(p.px - spot.drag.x), h: Math.abs(p.py - spot.drag.y) };
        renderSpot();
      } else T.spotlight.hover(p);
    },
    up() {
      if (spot.drag) {
        spot.drag = null; spot.dragging = false;
        if (spot.rect.w < 8 || spot.rect.h < 8) U.spot.clear(); else renderSpot();
      }
    },
  };
  U.menus.spotlight = () => {
    const pop = h('div', { class: 'sheet' }, h('h3', {}, 'Spotlight'));
    pop.append(segmented([['region', 'Area', 'crop_free'], ['element', 'Element', 'frame_inspect'], ['focus', 'Focus', 'filter_center_focus'], ['laser', 'Laser', 'near_me']], S.spotMode, (v) => {
      T.spotlight.deactivate(); setPref('spotMode', v); if (v !== 'element' && spot.kind === 'el') U.spot.clear(); T.spotlight.activate(); U.setCursor(T.spotlight.cursor);
    }));
    const notes = { region: 'Drag over an area to dim everything else.', element: 'Click an element to light it up. It is followed when the page scrolls.', focus: 'A circle of light follows your pointer.', laser: 'A laser pointer. In a live session the others see it too.' };
    pop.append(h('p', { class: 'note' }, notes[S.spotMode]));
    if (spot.kind) pop.append(h('button', { class: 'tbtn', type: 'button', onclick: () => { U.spot.clear(); U.closePopover(); } }, 'Turn off spotlight'));
    return pop;
  };

  // Per-frame work from ui.js.
  U.tick = () => { if (spot.kind === 'el' || spot.kind === 'rect') renderSpot(); placeFmtBar(); };

  // ---------- Clear ----------
  U.menus.clear = () => {
    const menu = h('div', { role: 'menu' });
    const nA = PE.annots.size, nM = PE.marks.size;
    menu.append(U.mi('ink_eraser', `Clear annotations${nA ? ` (${nA})` : ''}`, () => { PE.clearAnnotations() || U.toast('There are no annotations.'); }, { disabled: !nA }));
    menu.append(U.mi('ink_highlighter', `Clear text highlights${nM ? ` (${nM})` : ''}`, () => { PE.clearMarks() || U.toast('There are no highlights.'); }, { disabled: !nM }));
    menu.append(U.mi('flashlight_on', 'Turn off spotlight', () => U.spot.clear(), { disabled: !U.spot.active() }));
    menu.append(h('div', { class: 'msep' }));
    menu.append(U.mi('restart_alt', 'Restore the original page', () => U.resetPage(), { disabled: !PE.hasPageChanges() }));
    menu.append(U.mi('delete_sweep', 'Remove everything', () => {
      const ops = [];
      const applied = PE.history.stack.slice(0, PE.history.index).filter((e) => PE.touchesDom(e.data)).reverse().map((e) => e.inv);
      ops.push(...applied, ...[...PE.annots.keys()].map((id) => ({ k: 'annot', id, a: null })));
      if (!ops.length) return;
      PE.run({ k: 'batch', ops }, { label: 'Remove everything' });
      U.spot.clear();
      U.toast('Everything removed.', { action: 'Undo', onAction: () => PE.undo() });
    }, { danger: true }));
    return menu;
  };
})();
