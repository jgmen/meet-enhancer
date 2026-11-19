/* Page Editor core: the model behind the Visual Page Editor, shared by the editor UI (ui.js) and
   by the automatic restore on sites the person allowed. No UI here.

   Layers
   - DOM editing:   inline style, attributes, text content, insert/remove/move of real elements.
   - Annotations:   pen, highlighter, shapes, notes, images, icons, drawn in their own layer
                    (Shadow DOM, absolute in page coordinates, never receives the pointer).
   - Text marks:    highlights of page text, real <mark> elements found again by text offsets.
   - History:       one stack for all of them. Every change is data ("op") that can be applied,
                    inverted, saved, replayed on a later visit and sent to the meeting room.

   Elements are referenced by a CSS path the first time they are touched and stamped with
   data-pe-id, so later ops (and a replay) find them by that id. A replay that does not find a
   target (dynamic pages render late) retries as the page changes for a few seconds.

   Nothing leaves the browser except, when the person shares live, the ops sent to their own
   meeting room. HTML coming from ops is rebuilt from JSON with an allowlist (no scripts, no
   event handlers, no javascript: URLs), which also keeps it working under Trusted Types. */
(() => {
  'use strict';
  if (globalThis.PageEditor?.core) return;
  const PE = globalThis.PageEditor = globalThis.PageEditor || {};
  PE.core = true;

  const ATTR = 'data-pe-id';
  const MARK = 'data-pe-mark';
  const uid = () => Math.random().toString(36).slice(2, 10);
  PE.uid = uid;
  const listeners = new Map();
  PE.on = (type, fn) => { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); return () => listeners.get(type).delete(fn); };
  const emit = (type, detail) => { for (const fn of listeners.get(type) || []) { try { fn(detail); } catch (e) { console.warn('[Page Editor]', e); } } };
  PE.emit = emit;

  /** Our own nodes (UI host, annotation host) are never edited or referenced. */
  PE.isOwn = (node) => !!node?.closest?.('[data-pe-own]');

  // ---------- References ----------
  const tokenSelector = (id) => `[${ATTR}~="${id}"]`;
  const stableId = (id) => /^[A-Za-z][\w-]{0,63}$/.test(id) && !/\d{4,}/.test(id) && document.querySelectorAll('#' + CSS.escape(id)).length === 1;
  const fingerprint = (el) => (el.localName === 'body' || el.localName === 'html') ? '' : (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 48);
  const stamp = (el, id) => {
    const ids = (el.getAttribute(ATTR) || '').split(' ').filter(Boolean);
    if (!ids.includes(id)) el.setAttribute(ATTR, [...ids, id].join(' '));
  };
  PE.idOf = (el) => (el.getAttribute?.(ATTR) || '').split(' ').filter(Boolean)[0] || null;

  function cssPath(el) {
    const parts = [];
    let node = el;
    while (node && node.nodeType === 1 && node !== document.body && node !== document.documentElement) {
      const own = node !== el && PE.idOf(node);
      if (own) { parts.unshift(tokenSelector(own)); return parts.join(' > '); }
      if (node.id && stableId(node.id)) { parts.unshift('#' + CSS.escape(node.id)); return parts.join(' > '); }
      let i = 1, sib = node;
      while ((sib = sib.previousElementSibling)) if (sib.localName === node.localName) i++;
      parts.unshift(`${CSS.escape(node.localName)}:nth-of-type(${i})`);
      node = node.parentElement;
    }
    parts.unshift(node === document.documentElement ? 'html' : 'body');
    return parts.join(' > ');
  }

  // id -> the first reference made to that element (its path then). Every later reference carries
  // it too: in this visit the id finds the element; on a later visit (replay) the path does.
  const firstRef = new Map();
  /** A reference to a page element; stamps it so it is found exactly for the rest of the visit. */
  function refOf(el) {
    if (!el || el.nodeType !== 1) return null;
    if (el === document.body) return { s: 'body' };
    if (el === document.documentElement) return { s: 'html' };
    const own = PE.idOf(el);
    if (own) return firstRef.has(own) ? { ...firstRef.get(own) } : { s: tokenSelector(own), id: own };
    const id = uid();
    const ref = { s: cssPath(el), g: el.localName, t: fingerprint(el), id };
    firstRef.set(id, ref);
    stamp(el, id);
    return { ...ref };
  }
  PE.refOf = refOf;

  function resolve(ref) {
    if (!ref || typeof ref.s !== 'string') return null;
    let el = null;
    // Already stamped in this visit (exact even after the path changed); otherwise the path.
    if (ref.id) { try { el = document.querySelector(tokenSelector(CSS.escape(ref.id))); } catch {} if (el) return el; }
    try { el = document.querySelector(ref.s); } catch {}
    if (el && ref.t != null && ref.t !== '' && fingerprint(el) !== ref.t && ref.g) {
      // The path points elsewhere (the page changed): look for the same tag with the same text.
      for (const c of document.getElementsByTagName(ref.g)) if (!PE.isOwn(c) && fingerprint(c) === ref.t) { el = c; break; }
    } else if (!el && ref.g && ref.t) {
      for (const c of document.getElementsByTagName(ref.g)) if (!PE.isOwn(c) && fingerprint(c) === ref.t) { el = c; break; }
    }
    if (el && ref.id) {
      stamp(el, ref.id);
      if (!firstRef.has(ref.id) && ref.s !== tokenSelector(ref.id)) firstRef.set(ref.id, { s: ref.s, g: ref.g, t: ref.t, id: ref.id });
    }
    return el;
  }
  PE.resolve = resolve;

  // ---------- Safe (de)serialization of nodes ----------
  const DROP = new Set(['script', 'iframe', 'object', 'embed', 'frame', 'frameset', 'base', 'meta', 'link', 'noscript', 'template', 'portal', 'applet']);
  const URL_ATTR = /^(href|src|action|formaction|xlink:href|poster|background|cite|data|ping)$/i;
  const SVG_NS = 'http://www.w3.org/2000/svg';
  function safeAttr(name, value) {
    if (/^on/i.test(name) || name === 'srcdoc' || name === 'is') return false;
    if (URL_ATTR.test(name) && /^\s*(javascript|vbscript|data:(?!image\/(png|jpe?g|gif|webp|avif|svg\+xml)))/i.test(value)) return false;
    if (name === 'srcset' && /javascript:/i.test(value)) return false;
    if (name === 'style' && /expression\s*\(|javascript:/i.test(value)) return false;
    return true;
  }
  const MAX_NODES = 4000;
  /** Node -> JSON: text is a string, an element is [tag, attrs, children, svg?]. */
  function serialize(node, budget = { n: 0 }) {
    if (++budget.n > MAX_NODES) throw new RangeError('too large');
    if (node.nodeType === 3) return node.data;
    if (node.nodeType !== 1 || DROP.has(node.localName) || PE.isOwn(node)) return null;
    const attrs = {};
    for (const a of node.attributes) if (safeAttr(a.name, a.value)) attrs[a.name] = a.value;
    const kids = [];
    for (const c of node.childNodes) { const j = serialize(c, budget); if (j !== null) kids.push(j); }
    return node.namespaceURI === SVG_NS ? [node.localName, attrs, kids, 1] : [node.localName, attrs, kids];
  }
  function build(json, svg = false) {
    if (typeof json === 'string') return document.createTextNode(json);
    if (!Array.isArray(json) || typeof json[0] !== 'string') return null;
    const [tag, attrs = {}, kids = [], isSvg] = json;
    if (DROP.has(tag.toLowerCase()) || !/^[a-zA-Z][\w-]*$/.test(tag)) return null;
    const inSvg = svg || isSvg === 1;
    const el = inSvg ? document.createElementNS(SVG_NS, tag) : document.createElement(tag);
    for (const [name, value] of Object.entries(attrs)) {
      if (typeof value !== 'string' || !/^[a-zA-Z_:][\w:.-]*$/.test(name) || !safeAttr(name, value)) continue;
      try { el.setAttribute(name, value); } catch {}
    }
    for (const k of kids) { const c = build(k, inSvg && tag !== 'foreignObject'); if (c) el.append(c); }
    return el;
  }
  PE.serialize = (node) => { try { return serialize(node); } catch { return null; } };
  PE.serializeChildren = (el) => { try { const b = { n: 0 }; return [...el.childNodes].map((c) => serialize(c, b)).filter((j) => j !== null); } catch { return null; } };
  PE.build = build;

  /** Person-typed HTML -> sanitized JSON. Uses an inert document; null when the site forbids parsing. */
  PE.parseHTML = (html) => {
    let doc = null;
    try { doc = new DOMParser().parseFromString(String(html), 'text/html'); }
    catch {
      try {
        const policy = PE._policy ??= globalThis.trustedTypes?.createPolicy?.('meet-enhancer-page-editor', { createHTML: (s) => s });
        doc = new DOMParser().parseFromString(policy.createHTML(String(html)), 'text/html');
      } catch { return null; }
    }
    try { const b = { n: 0 }; return [...doc.body.childNodes].map((c) => serialize(c, b)).filter((j) => j !== null && !(typeof j === 'string' && !j.trim())); }
    catch { return null; }
  };

  // ---------- Styles ----------
  const readStyle = (el, prop) => {
    const v = el.style.getPropertyValue(prop);
    return v ? (el.style.getPropertyPriority(prop) ? `${v} !important` : v) : '';
  };
  const writeStyle = (el, prop, value) => {
    if (!value) { el.style.removeProperty(prop); return; }
    const important = /\s*!important\s*$/.test(value);
    el.style.setProperty(prop, value.replace(/\s*!important\s*$/, ''), important ? 'important' : '');
  };
  PE.readStyle = readStyle;
  PE.writeStyle = writeStyle;

  // ---------- Text marks (highlights of page text) ----------
  const marks = new Map(); // id -> { r, from, to, color }
  const SKIP_PARENTS = /^(table|thead|tbody|tfoot|tr|ul|ol|dl|select|colgroup|script|style|textarea|svg)$/;
  function offsetOf(container, node, offset) {
    const range = document.createRange();
    range.setStart(container, 0);
    range.setEnd(node, offset);
    return range.toString().length;
  }
  PE.textOffsets = (container, range) => ({ from: offsetOf(container, range.startContainer, range.startOffset), to: offsetOf(container, range.endContainer, range.endOffset) });
  function wrapText(container, from, to, color, id) {
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
    const pieces = [];
    let pos = 0, node;
    while ((node = walker.nextNode())) {
      const start = pos, end = pos + node.data.length;
      pos = end;
      if (end <= from) continue;
      if (start >= to) break;
      if (!node.data.trim() || SKIP_PARENTS.test(node.parentNode?.localName || '') || PE.isOwn(node.parentElement)) continue;
      pieces.push([node, Math.max(0, from - start), Math.min(node.data.length, to - start)]);
    }
    for (const [text, a, b] of pieces) {
      let target = text;
      if (a > 0) target = target.splitText(a);
      if (b - a < target.data.length) target.splitText(b - a);
      const mark = document.createElement('mark');
      mark.setAttribute(MARK, id);
      mark.style.cssText = `background:${color};color:inherit;padding:0;border-radius:2px;box-decoration-break:clone;-webkit-box-decoration-break:clone`;
      target.replaceWith(mark);
      mark.append(target);
    }
    return pieces.length > 0;
  }
  function unwrapMarks(id) {
    for (const mark of document.querySelectorAll(`mark[${MARK}="${CSS.escape(id)}"]`)) {
      const parent = mark.parentNode;
      mark.replaceWith(...mark.childNodes);
      parent?.normalize();
    }
  }
  PE.marks = marks;

  // ---------- Annotations ----------
  const annots = new Map(); // id -> item
  PE.annots = annots;
  let layer = null; // { host, root }
  function ensureLayer() {
    if (layer?.host.isConnected) return layer;
    const host = layer?.host || document.createElement('div');
    if (!layer) {
      host.setAttribute('data-pe-own', 'annotations');
      host.style.cssText = 'all:initial;position:absolute;left:0;top:0;width:0;height:0;overflow:visible;z-index:2147483646;pointer-events:none;contain:layout style';
      const root = host.attachShadow({ mode: 'open' });
      const style = document.createElement('style');
      style.textContent = ANNOT_CSS;
      root.append(style);
      layer = { host, root, nodes: new Map() };
    }
    document.documentElement.append(host);
    return layer;
  }
  PE.layer = () => ensureLayer();

  const ANNOT_CSS = `
    :host { all: initial; }
    .item { position: absolute; box-sizing: border-box; pointer-events: none; }
    .item svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
    .item[data-type="hl"] svg { mix-blend-mode: multiply; }
    .text { font: 400 var(--size, 20px)/1.35 "Google Sans", Roboto, Arial, sans-serif; color: var(--color); white-space: pre-wrap; overflow-wrap: anywhere; outline: none; min-width: 8px; }
    .text[contenteditable] { pointer-events: auto; cursor: text; caret-color: currentColor; }
    .note { padding: 12px 14px; border-radius: 12px; background: var(--fill, #fde293); color: #202124; box-shadow: 0 1px 2px #0000004d, 0 2px 6px 2px #00000026; font: 400 var(--size, 15px)/1.4 "Google Sans Text", Roboto, Arial, sans-serif; white-space: pre-wrap; overflow-wrap: anywhere; outline: none; }
    .note[contenteditable] { pointer-events: auto; cursor: text; }
    .badge { display: grid; place-items: center; border-radius: 50%; background: var(--color); color: #fff; font: 600 calc(var(--h) * .5)/1 "Google Sans", Roboto, Arial, sans-serif; box-shadow: 0 1px 3px #0000004d; }
    .emoji { display: grid; place-items: center; font-size: calc(var(--h) * .8); line-height: 1; }
    img.item { object-fit: fill; border-radius: 4px; }
    .cursor { position: absolute; pointer-events: none; transition: left 80ms linear, top 80ms linear; }
    .cursor svg { width: 18px; height: 18px; filter: drop-shadow(0 1px 1px #0006); }
    .cursor span { position: absolute; left: 14px; top: 16px; padding: 2px 8px; border-radius: 10px; color: #fff; font: 500 12px/18px "Google Sans", Roboto, Arial, sans-serif; white-space: nowrap; }
    .laser { position: absolute; width: 12px; height: 12px; margin: -6px 0 0 -6px; border-radius: 50%; background: #ea4335; box-shadow: 0 0 10px 4px #ea433599; pointer-events: none; }
    @keyframes pe-in { from { opacity: 0; transform: scale(.96); } }
    .item.fresh { animation: pe-in 160ms cubic-bezier(.2,0,0,1); }
    @media print { :host { display: none; } }
  `;

  function smoothPath(points) {
    if (!points.length) return '';
    if (points.length < 3) return `M${points[0][0]} ${points[0][1]}` + points.slice(1).map((p) => ` L${p[0]} ${p[1]}`).join('') + (points.length === 1 ? ` l0.01 0` : '');
    let d = `M${points[0][0]} ${points[0][1]}`;
    for (let i = 1; i < points.length - 1; i++) {
      const [x, y] = points[i], [nx, ny] = points[i + 1];
      d += ` Q${x} ${y} ${(x + nx) / 2} ${(y + ny) / 2}`;
    }
    const last = points[points.length - 1];
    return d + ` L${last[0]} ${last[1]}`;
  }
  const svgEl = (tag, attrs) => { const n = document.createElementNS(SVG_NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };

  /** Renders one item into a fresh element (pixel space, re-rendered on every update). */
  function renderItem(item) {
    const { type } = item;
    const w = Math.max(1, item.w), h = Math.max(1, item.h);
    let el;
    if (type === 'image') {
      el = document.createElement('img');
      el.src = /^(data:image\/|https?:|blob:)/.test(item.src || '') ? item.src : '';
      el.draggable = false; el.alt = '';
    } else if (type === 'text' || type === 'note') {
      el = document.createElement('div');
      el.className = type;
      el.textContent = item.text || '';
      if (type === 'note') el.style.setProperty('--fill', item.fill || '#fde293');
    } else if (type === 'badge') {
      el = document.createElement('div');
      el.className = 'badge';
      el.textContent = String(item.text ?? '1');
    } else if (type === 'emoji') {
      el = document.createElement('div');
      el.className = 'emoji';
      el.textContent = item.text || '⭐';
    } else {
      el = document.createElement('div');
      const svg = svgEl('svg', { viewBox: `0 0 ${w} ${h}`, 'aria-hidden': 'true' });
      const stroke = item.color || '#ea4335', sw = item.width || 4;
      const pts = (item.pts || []).map(([x, y]) => [+(x * w).toFixed(1), +(y * h).toFixed(1)]);
      if (type === 'pen' || type === 'hl') {
        svg.append(svgEl('path', { d: smoothPath(pts), fill: 'none', stroke, 'stroke-width': sw, 'stroke-linecap': type === 'hl' ? 'square' : 'round', 'stroke-linejoin': 'round', opacity: type === 'hl' ? 0.38 : (item.opacity ?? 1) }));
      } else if (type === 'rect' || type === 'ellipse') {
        const inset = sw / 2;
        const attrs = { fill: item.fill || 'none', stroke, 'stroke-width': sw, opacity: item.opacity ?? 1 };
        svg.append(type === 'rect'
          ? svgEl('rect', { x: inset, y: inset, width: Math.max(0, w - sw), height: Math.max(0, h - sw), rx: item.radius ?? 8, ...attrs })
          : svgEl('ellipse', { cx: w / 2, cy: h / 2, rx: Math.max(0, w / 2 - inset), ry: Math.max(0, h / 2 - inset), ...attrs }));
      } else if (type === 'line' || type === 'arrow') {
        const [[x1, y1], [x2, y2]] = pts.length >= 2 ? pts : [[0, 0], [w, h]];
        svg.append(svgEl('line', { x1, y1, x2, y2, stroke, 'stroke-width': sw, 'stroke-linecap': 'round' }));
        if (type === 'arrow') {
          const angle = Math.atan2(y2 - y1, x2 - x1), size = 6 + sw * 2.4;
          const a1 = angle + Math.PI * 0.85, a2 = angle - Math.PI * 0.85;
          svg.append(svgEl('path', { d: `M${x2 + Math.cos(a1) * size} ${y2 + Math.sin(a1) * size} L${x2} ${y2} L${x2 + Math.cos(a2) * size} ${y2 + Math.sin(a2) * size}`, fill: 'none', stroke, 'stroke-width': sw, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
        }
      } else if (type === 'icon') {
        const path = globalThis.PageEditorIcons?.[item.icon] || '';
        const icon = svgEl('svg', { viewBox: '0 -960 960 960', 'aria-hidden': 'true' });
        icon.append(svgEl('path', { d: path, fill: stroke }));
        el.append(icon);
      }
      if (type !== 'icon') el.append(svg);
    }
    el.classList.add('item');
    el.dataset.id = item.id;
    el.dataset.type = type;
    el.style.left = `${item.x}px`; el.style.top = `${item.y}px`;
    el.style.width = `${w}px`; el.style.height = type === 'text' || type === 'note' ? 'auto' : `${h}px`;
    if (type === 'text' || type === 'note') el.style.minHeight = `${h}px`;
    el.style.setProperty('--color', item.color || '#ea4335');
    el.style.setProperty('--size', `${item.size || (type === 'note' ? 15 : 20)}px`);
    el.style.setProperty('--h', `${h}px`);
    if (item.opacity != null && type !== 'pen') el.style.opacity = item.opacity;
    if (item.hidden) el.style.display = 'none';
    return el;
  }

  function setAnnot(id, item, { fresh = false } = {}) {
    const { root, nodes } = ensureLayer();
    const old = nodes.get(id);
    if (!item) { annots.delete(id); old?.remove(); nodes.delete(id); return; }
    const next = { ...item, id };
    annots.set(id, next);
    const el = renderItem(next);
    if (fresh) { el.classList.add('fresh'); setTimeout(() => el.classList.remove('fresh'), 200); }
    if (old) old.replaceWith(el); else root.append(el);
    nodes.set(id, el);
  }
  PE.annotNode = (id) => layer?.nodes.get(id) || null;
  /** Live preview without history (drawing, dragging). */
  PE.previewAnnot = (item) => setAnnot(item.id, item);
  PE.dropPreview = (id) => setAnnot(id, null);
  PE.setLayerVisible = (on) => { ensureLayer().host.style.display = on ? '' : 'none'; };
  PE.annotOf = (el) => { const id = el?.dataset?.id; return id && annots.get(id) ? id : null; };
  /** Updates the visual position of an annotation (scroll-independent: page coordinates). */
  PE.annotRect = (id) => {
    const item = annots.get(id); const el = layer?.nodes.get(id);
    if (!item) return null;
    if (el) return el.getBoundingClientRect();
    return new DOMRect(item.x - scrollX, item.y - scrollY, item.w, item.h);
  };

  // ---------- Ops: apply returns the inverse ----------
  const detached = new Map(); // first pe id -> removed element, reused by an undo in this visit
  class MissingTarget extends Error {}
  const need = (el) => { if (!el) throw new MissingTarget('target not found'); return el; };

  function applyData(op) {
    switch (op?.k) {
      case 'style': {
        const el = need(resolve(op.r));
        const before = {};
        for (const [prop, value] of Object.entries(op.p || {})) { before[prop] = readStyle(el, prop); writeStyle(el, prop, value); }
        return { k: 'style', r: refOf(el), p: before };
      }
      case 'attr': {
        const el = need(resolve(op.r));
        const before = {};
        for (const [name, value] of Object.entries(op.a || {})) {
          if (!/^[a-zA-Z_:][\w:.-]*$/.test(name) || /^on/i.test(name) || name === ATTR) continue;
          before[name] = el.getAttribute(name);
          if (value == null) el.removeAttribute(name);
          else if (safeAttr(name, String(value))) el.setAttribute(name, String(value));
        }
        return { k: 'attr', r: refOf(el), a: before };
      }
      case 'kids': {
        const el = need(resolve(op.r));
        const before = PE.serializeChildren(el);
        el.replaceChildren(...(op.c || []).map((j) => build(j)).filter(Boolean));
        return { k: 'kids', r: refOf(el), c: before || [] };
      }
      case 'insert': {
        const parent = need(resolve(op.r));
        const before = op.before ? resolve(op.before) : null;
        const id = op.node?.[1]?.[ATTR]?.split(' ')[0];
        let node = id && detached.get(id);
        if (node) detached.delete(id); else node = build(op.node);
        if (!node) throw new MissingTarget('nothing to insert');
        parent.insertBefore(node, before && before.parentNode === parent ? before : null);
        return { k: 'remove', r: refOf(node) };
      }
      case 'remove': {
        const el = need(resolve(op.r));
        const parent = el.parentElement;
        const inverse = { k: 'insert', r: refOf(parent), before: el.nextElementSibling ? refOf(el.nextElementSibling) : null, node: null };
        refOf(el);
        inverse.node = PE.serialize(el) || ['div', { [ATTR]: PE.idOf(el) }, []];
        detached.set(PE.idOf(el), el);
        el.remove();
        return inverse;
      }
      case 'move': {
        const el = need(resolve(op.r));
        const parent = need(resolve(op.to));
        const before = op.before ? resolve(op.before) : null;
        const inverse = { k: 'move', r: refOf(el), to: refOf(el.parentElement), before: el.nextElementSibling ? refOf(el.nextElementSibling) : null };
        parent.insertBefore(el, before && before.parentNode === parent && before !== el ? before : null);
        return inverse;
      }
      case 'mark': {
        const container = need(resolve(op.r));
        if (!wrapText(container, op.from, op.to, op.color || '#fde293', op.id)) throw new MissingTarget('text not found');
        marks.set(op.id, { r: refOf(container), from: op.from, to: op.to, color: op.color });
        return { k: 'unmark', id: op.id };
      }
      case 'unmark': {
        const info = marks.get(op.id);
        unwrapMarks(op.id);
        marks.delete(op.id);
        return info ? { k: 'mark', id: op.id, ...info } : { k: 'batch', ops: [] };
      }
      case 'annot': {
        const prev = annots.get(op.id) || null;
        setAnnot(op.id, sanitizeItem(op.a), { fresh: !prev && !!op.a });
        return { k: 'annot', id: op.id, a: prev };
      }
      case 'batch': {
        const inverses = [];
        try { for (const sub of op.ops || []) inverses.unshift(applyData(sub)); }
        catch (error) { for (const inv of inverses) { try { applyData(inv); } catch {} } throw error; }
        return { k: 'batch', ops: inverses };
      }
      default: throw new TypeError(`unknown op ${op?.k}`);
    }
  }
  PE.MissingTarget = MissingTarget;

  const ITEM_TYPES = new Set(['pen', 'hl', 'rect', 'ellipse', 'line', 'arrow', 'text', 'note', 'image', 'icon', 'badge', 'emoji']);
  function sanitizeItem(item) {
    if (!item || typeof item !== 'object' || !ITEM_TYPES.has(item.type)) return null;
    const num = (v, d = 0) => (Number.isFinite(+v) ? +v : d);
    const color = (v) => (typeof v === 'string' && /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|[a-z]+)$/i.test(v) ? v : undefined);
    return {
      type: item.type, x: num(item.x), y: num(item.y), w: Math.max(1, num(item.w, 1)), h: Math.max(1, num(item.h, 1)),
      color: color(item.color), fill: color(item.fill) ?? (item.fill === 'none' ? 'none' : undefined), width: num(item.width, 4), opacity: item.opacity == null ? undefined : num(item.opacity, 1),
      size: item.size == null ? undefined : num(item.size, 20), radius: item.radius == null ? undefined : num(item.radius, 8),
      pts: Array.isArray(item.pts) ? item.pts.slice(0, 5000).map((p) => [num(p?.[0]), num(p?.[1])]) : undefined,
      text: typeof item.text === 'string' ? item.text.slice(0, 20000) : undefined,
      src: typeof item.src === 'string' && /^(data:image\/(png|jpe?g|gif|webp|avif);|https?:)/.test(item.src) ? item.src : undefined,
      icon: typeof item.icon === 'string' ? item.icon : undefined,
      group: typeof item.group === 'string' ? item.group : undefined,
      hidden: item.hidden ? true : undefined,
    };
  }

  // ---------- History ----------
  const history = { stack: [], index: 0 };
  PE.history = history;
  const now = () => performance.now();

  /** Applies an op and records it. key: consecutive ops with the same key (within 1 s) merge. */
  PE.run = (data, { key = null, label = '' } = {}) => {
    const inv = applyData(data);
    PE.record(data, inv, { key, label });
    return inv;
  };
  /** Records an op that is already applied (live previews), with its inverse. */
  PE.record = (data, inv, { key = null, label = '', remote = false } = {}) => {
    const top = history.stack[history.index - 1];
    if (key && top && top.key === key && now() - top.at < 1000 && history.index === history.stack.length) {
      top.data = data; top.at = now();
    } else {
      history.stack.length = history.index;
      history.stack.push({ data, inv, key, label, at: now() });
      history.index = history.stack.length;
      if (history.stack.length > 500) { history.stack.shift(); history.index--; }
    }
    if (!remote) emit('op', data);
    emit('change', { reason: 'record' });
  };
  PE.undo = () => {
    if (!history.index) return false;
    const entry = history.stack[history.index - 1];
    try { entry.data = applyData(entry.inv); } catch (e) { console.warn('[Page Editor] undo:', e.message); }
    history.index--;
    emit('op', entry.inv);
    emit('change', { reason: 'undo' });
    return true;
  };
  PE.redo = () => {
    if (history.index >= history.stack.length) return false;
    const entry = history.stack[history.index];
    // Applying returns the inverse of what was applied: it becomes the other direction.
    try { entry.inv = applyData(entry.data); } catch (e) { console.warn('[Page Editor] redo:', e.message); }
    history.index++;
    emit('op', entry.data);
    emit('change', { reason: 'redo' });
    return true;
  };
  PE.canUndo = () => history.index > 0;
  PE.canRedo = () => history.index < history.stack.length;
  /** Applies an op from someone else in the room: not part of this person's undo stack. */
  PE.applyRemote = (data) => { try { applyData(data); emit('change', { reason: 'remote' }); return true; } catch { return false; } };

  const touchesDom = (op) => op && (op.k === 'batch' ? op.ops.some(touchesDom) : op.k !== 'annot');
  PE.touchesDom = touchesDom;
  /** Restores the page's own elements: undoes every page change, keeps annotations. One undoable step. */
  PE.resetPage = () => {
    const applied = history.stack.slice(0, history.index).filter((e) => touchesDom(e.data));
    if (!applied.length) return false;
    const ops = applied.reverse().map((e) => e.inv);
    PE.run({ k: 'batch', ops }, { label: 'Reset page' });
    return true;
  };
  PE.clearAnnotations = () => {
    const ops = [...annots.keys()].map((id) => ({ k: 'annot', id, a: null }));
    if (!ops.length) return false;
    PE.run({ k: 'batch', ops }, { label: 'Clear annotations' });
    return true;
  };
  PE.clearMarks = () => {
    const ops = [...marks.keys()].map((id) => ({ k: 'unmark', id }));
    if (!ops.length) return false;
    PE.run({ k: 'batch', ops }, { label: 'Clear highlights' });
    return true;
  };
  PE.hasAnnotations = () => annots.size > 0;
  PE.hasMarks = () => marks.size > 0;
  PE.hasPageChanges = () => history.stack.slice(0, history.index).some((e) => touchesDom(e.data));

  // ---------- Persistence (this device) ----------
  const pageKey = () => `${location.origin}${location.pathname}${location.search}`;
  PE.pageKey = pageKey;
  const storeKey = () => `pe:page:${pageKey()}`;
  const appliedOps = () => history.stack.slice(0, history.index).map((e) => e.data);
  PE.appliedOps = appliedOps;
  let saveTimer = 0;
  PE.autosave = true;
  PE.save = async () => {
    clearTimeout(saveTimer);
    const ops = appliedOps();
    try {
      if (!ops.length) { await chrome.storage.local.remove(storeKey()); emit('saved', { at: Date.now(), empty: true }); return true; }
      await chrome.storage.local.set({ [storeKey()]: { v: 1, url: location.href, title: document.title.slice(0, 200), at: Date.now(), ops } });
      emit('saved', { at: Date.now() });
      return true;
    } catch (error) {
      emit('saved', { error: /QUOTA/i.test(String(error)) ? 'quota' : 'failed' });
      return false;
    }
  };
  PE.on('change', ({ reason }) => {
    if (!PE.autosave || reason === 'restore') return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => void PE.save(), 700);
  });
  PE.loadSaved = async () => {
    try { return (await chrome.storage.local.get(storeKey()))[storeKey()] || null; } catch { return null; }
  };

  /** Replays ops (a saved visit, an import, the room's state) into history. Retries missing targets as the page renders. */
  PE.replay = (ops, { reason = 'restore', timeout = 15000 } = {}) => new Promise((done) => {
    const pending = [...(ops || [])];
    let applied = 0;
    const step = () => {
      while (pending.length) {
        try {
          const inv = applyData(pending[0]);
          history.stack.length = history.index;
          history.stack.push({ data: pending[0], inv, key: null, label: reason, at: now() });
          history.index = history.stack.length;
          pending.shift(); applied++;
        } catch (error) {
          if (!(error instanceof MissingTarget)) { pending.shift(); continue; }
          return false; // wait for the page to render the target
        }
      }
      return true;
    };
    const finish = () => { observer?.disconnect(); clearTimeout(timer); emit('change', { reason }); done({ applied, missing: pending.length }); };
    if (step()) { finish(); return; }
    let scheduled = 0;
    const observer = new MutationObserver(() => {
      if (scheduled) return;
      scheduled = requestAnimationFrame(() => { scheduled = 0; if (step()) finish(); });
    });
    observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
    // Give up on the op that never appears; keep the rest (later ops may still apply).
    const timer = setTimeout(() => { observer.disconnect(); pending.shift(); while (pending.length) { if (!step()) pending.shift(); } finish(); }, timeout);
  });

  // Once per visit: the automatic restore and the editor opening may both ask for it.
  PE.restoreSaved = () => (PE._restored ??= (async () => {
    if (history.stack.length) return null;
    const saved = await PE.loadSaved();
    if (!saved?.ops?.length || history.stack.length) return null;
    return PE.replay(saved.ops, { reason: 'restore' });
  })());

  // Sites the person allowed get their saved edits back on every visit (background.js registers
  // this file on those sites only). The editor UI is not loaded for that.
  PE.autoRestore = async () => {
    try {
      const { peAutoApply = [] } = await chrome.storage.local.get('peAutoApply');
      if (!peAutoApply.includes(location.origin)) return;
      await PE.restoreSaved();
    } catch {}
  };
  void PE.autoRestore();

  // ---------- Exports ----------
  /** CSS for the style changes: the original paths of the elements, with the final values. */
  PE.cssOfChanges = () => {
    const finals = new Map(); // selector -> Map(prop -> value)
    const paths = new Map(); // pe id -> first path seen
    const walk = (op) => {
      if (!op) return;
      if (op.k === 'batch') { op.ops.forEach(walk); return; }
      if (op.r?.id) paths.set(op.r.id, op.r.s);
      if (op.k !== 'style') return;
      const token = op.r.s.match(/\[data-pe-id~="([^"]+)"\]$/)?.[1];
      const selector = token ? paths.get(token) || op.r.s : op.r.s;
      if (!finals.has(selector)) finals.set(selector, new Map());
      for (const [prop, value] of Object.entries(op.p)) finals.get(selector).set(prop, value);
    };
    appliedOps().forEach(walk);
    let css = '';
    for (const [selector, props] of finals) {
      const lines = [...props].filter(([, v]) => v).map(([p, v]) => `  ${p}: ${v.replace(/\s*!important$/, '')} !important;`);
      if (lines.length) css += `${selector} {\n${lines.join('\n')}\n}\n\n`;
    }
    return css.trim();
  };

  /** A static copy of the page as it looks now (scripts removed, URLs absolute, annotations inlined). */
  PE.snapshotHTML = () => {
    const clone = document.documentElement.cloneNode(true);
    for (const n of clone.querySelectorAll('[data-pe-own], script, noscript, iframe[src^="chrome-extension:"]')) n.remove();
    for (const n of clone.querySelectorAll('[contenteditable]')) n.removeAttribute('contenteditable');
    const abs = (v) => { try { return new URL(v, location.href).href; } catch { return v; } };
    for (const n of clone.querySelectorAll('[src]')) n.setAttribute('src', abs(n.getAttribute('src')));
    for (const n of clone.querySelectorAll('[href]')) n.setAttribute('href', abs(n.getAttribute('href')));
    for (const n of clone.querySelectorAll('[srcset]')) n.removeAttribute('srcset');
    for (const n of clone.querySelectorAll('*')) for (const a of [...n.attributes]) if (/^on/i.test(a.name)) n.removeAttribute(a.name);
    let annotations = '';
    if (layer && annots.size) {
      const css = ANNOT_CSS.replace(':host { all: initial; }', '');
      const items = [...layer.nodes.values()].map((n) => n.outerHTML).join('');
      annotations = `<div style="position:absolute;left:0;top:0;width:0;height:0;overflow:visible;z-index:2147483646;pointer-events:none"><style>${css.replace(/</g, '\\3c ')}</style>${items}</div>`;
    }
    const doctype = document.doctype ? `<!DOCTYPE ${document.doctype.name}>` : '<!DOCTYPE html>';
    const head = clone.querySelector('head');
    const base = `<base href="${location.href.replace(/"/g, '&quot;')}">`;
    let html = clone.outerHTML;
    html = head ? html.replace(/<head([^>]*)>/i, `<head$1>${base}`) : html;
    return `${doctype}\n${html.replace(/<\/html>\s*$/i, `${annotations}</html>`)}`;
  };
})();
