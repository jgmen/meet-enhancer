/* Style panel: the CSS of the selected page elements, edited visually (typography, fill, size,
   spacing, border, effects, layout and free CSS). Values shown are the computed ones of the first
   element; a change is written inline with !important on every selected element, so the page's
   own rules can't override it, and is one undoable step per field (typing merges). An empty
   field removes the editor's value and the page's own comes back. */
(() => {
  'use strict';
  const PE = globalThis.PageEditor;
  if (PE.panelReady) return;
  PE.panelReady = true;
  const U = PE.U, S = U.state, h = U.h, icon = U.icon;

  const FONTS = [['', 'Page default'], ['"Google Sans", Roboto, Arial, sans-serif', 'Google Sans'], ['Roboto, Arial, sans-serif', 'Roboto'], ['Inter, system-ui, sans-serif', 'Inter'],
    ['system-ui, sans-serif', 'System'], ['Arial, Helvetica, sans-serif', 'Arial'], ['Georgia, serif', 'Georgia'], ['"Times New Roman", serif', 'Times'], ['"Courier New", monospace', 'Monospace'], ['"Comic Sans MS", cursive', 'Comic']];
  const SHADOWS = [['none', 'None'], ['0 1px 2px rgba(0,0,0,.3), 0 1px 3px 1px rgba(0,0,0,.15)', 'Level 1'], ['0 1px 2px rgba(0,0,0,.3), 0 2px 6px 2px rgba(0,0,0,.15)', 'Level 2'],
    ['0 4px 8px 3px rgba(0,0,0,.15), 0 1px 3px rgba(0,0,0,.3)', 'Level 3'], ['0 8px 12px 6px rgba(0,0,0,.15), 0 4px 4px rgba(0,0,0,.3)', 'Level 4'], ['0 0 0 4px rgba(26,115,232,.35)', 'Focus ring']];
  const opts = (list) => list.map((v) => (Array.isArray(v) ? v : [v, v]));
  const SECTIONS = [
    ['Typography', [
      { prop: 'font-family', type: 'select', options: FONTS, wide: true, label: 'Font' },
      { prop: 'font-size', type: 'len', label: 'Size' },
      { prop: 'font-weight', type: 'select', label: 'Weight', options: opts([['', 'Default'], ['300', 'Light'], ['400', 'Regular'], ['500', 'Medium'], ['600', 'Semibold'], ['700', 'Bold'], ['900', 'Black']]) },
      { prop: 'line-height', type: 'text', label: 'Line height' },
      { prop: 'letter-spacing', type: 'len', label: 'Letter spacing' },
      { prop: 'color', type: 'color', label: 'Color', wide: true },
      { type: 'textstyle', wide: true },
      { prop: 'text-transform', type: 'select', label: 'Case', options: opts([['', 'Default'], 'none', 'uppercase', 'lowercase', 'capitalize']) },
    ]],
    ['Fill', [
      { prop: 'background-color', type: 'color', label: 'Background', wide: true },
      { type: 'bgimage', wide: true },
    ]],
    ['Size', [
      { prop: 'width', type: 'len', label: 'Width' }, { prop: 'height', type: 'len', label: 'Height' },
      { prop: 'max-width', type: 'len', label: 'Max width' }, { prop: 'min-height', type: 'len', label: 'Min height' },
    ]],
    ['Spacing', [{ type: 'boxmodel' }]],
    ['Border', [
      { prop: 'border-width', type: 'len', label: 'Width' },
      { prop: 'border-style', type: 'select', label: 'Style', options: opts([['', 'Default'], 'none', 'solid', 'dashed', 'dotted', 'double']) },
      { prop: 'border-color', type: 'color', label: 'Color', wide: true },
      { prop: 'border-radius', type: 'len', label: 'Corner radius' },
    ]],
    ['Effects', [
      { prop: 'opacity', type: 'range', label: 'Opacity', wide: true, min: 0, max: 100, unit: '%' },
      { prop: 'box-shadow', type: 'select', label: 'Shadow', options: [['', 'Default'], ...SHADOWS], wide: true },
      { prop: 'filter', type: 'range', label: 'Blur', wide: true, min: 0, max: 20, unit: 'px', fn: 'blur' },
      { prop: 'rotate', type: 'text', label: 'Rotate', placeholder: '0deg' },
      { prop: 'z-index', type: 'text', label: 'Layer (z-index)' },
    ]],
    ['Layout', [
      { prop: 'display', type: 'select', label: 'Display', options: opts([['', 'Default'], 'block', 'inline-block', 'inline', 'flex', 'inline-flex', 'grid', 'none']) },
      { prop: 'flex-direction', type: 'select', label: 'Direction', options: opts([['', 'Default'], 'row', 'column', 'row-reverse', 'column-reverse']) },
      { prop: 'justify-content', type: 'select', label: 'Justify', options: opts([['', 'Default'], 'flex-start', 'center', 'flex-end', 'space-between', 'space-around']) },
      { prop: 'align-items', type: 'select', label: 'Align', options: opts([['', 'Default'], 'stretch', 'flex-start', 'center', 'flex-end', 'baseline']) },
      { prop: 'gap', type: 'len', label: 'Gap' },
      { prop: 'position', type: 'select', label: 'Position', options: opts([['', 'Default'], 'static', 'relative', 'absolute', 'fixed', 'sticky']) },
    ]],
    ['Custom CSS', [{ type: 'css', wide: true }]],
  ];

  const targets = () => S.sel.filter((t) => t.el && t.el.isConnected).map((t) => t.el);
  const keyOf = (els) => els.map((el) => PE.idOf(el) || '').join(',');
  /** Sets one property (or several) on every selected element; '' removes the editor's value. */
  function setProps(props, merge = true) {
    const els = targets();
    if (!els.length) return;
    const ops = els.map((el) => ({ k: 'style', r: PE.refOf(el), p: Object.fromEntries(Object.entries(props).map(([p, v]) => [p, v === '' || v == null ? '' : `${v} !important`])) }));
    PE.run(ops.length === 1 ? ops[0] : { k: 'batch', ops }, { key: merge ? `panel:${Object.keys(props).join('+')}:${keyOf(els)}` : null, label: 'Style' });
  }
  U.setStyleProps = setProps;

  const toHex = (c) => {
    const m = String(c).match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/);
    if (!m) return /^#[0-9a-f]{6}$/i.test(c) ? c : '#000000';
    return `#${[m[1], m[2], m[3]].map((n) => (+n).toString(16).padStart(2, '0')).join('')}`;
  };
  const lenValue = (v) => { const s = String(v).trim(); return /^-?\d+(\.\d+)?$/.test(s) ? `${s}px` : s; };

  let panel = null, body = null, open = new Set(['Typography', 'Fill', 'Spacing']);
  const inputs = []; // { read(cs, el), el } to refresh values
  U.openPanel = () => {
    S.panel = true;
    if (!panel) build();
    U.refreshPanel();
  };
  U.closePanel = () => { S.panel = false; panel?.remove(); panel = null; };
  PE.on('selection', () => { if (S.panel) U.refreshPanel(); });

  function build() {
    const title = h('h2', {}, 'Style', h('span', { class: 'sub' }, ''));
    const head = h('div', { class: 'phead' }, title,
      U.ctxButton('restart_alt', 'Remove the styles set here', () => resetStyles()),
      U.ctxButton('close', 'Close', () => U.closePanel()));
    body = h('div', { class: 'pbody' });
    panel = h('div', { class: 'panel', role: 'dialog', 'aria-label': 'Style' }, head, body);
    U.els.layer.append(panel);
    U.makeDraggable(head, panel, () => {});
    renderBody();
  }

  function renderBody() {
    inputs.length = 0;
    body.replaceChildren();
    for (const [name, fields] of SECTIONS) {
      const sec = h('details', { class: 'sec', open: open.has(name) }, h('summary', {}, name, icon('keyboard_arrow_down')));
      sec.addEventListener('toggle', () => { if (sec.open) open.add(name); else open.delete(name); });
      const grid = h('div', { class: 'fields' });
      for (const f of fields) grid.append(field(f));
      sec.append(grid);
      body.append(sec);
    }
  }

  function wrap(f, control) { return h('label', { class: `f${f.wide ? ' wide' : ''}` }, f.label ? h('span', {}, f.label) : null, control); }
  function field(f) {
    if (f.type === 'select') {
      const sel = h('select', { class: 'in' }, ...f.options.map(([v, l]) => h('option', { value: v }, l)));
      sel.addEventListener('change', () => setProps({ [f.prop]: sel.value }, false));
      inputs.push({ read: (cs, el) => { const inline = PE.readStyle(el, f.prop).replace(/\s*!important$/, ''); sel.value = f.options.some(([v]) => v === inline) ? inline : (f.options.some(([v]) => v === cs.getPropertyValue(f.prop)) && inline ? cs.getPropertyValue(f.prop) : ''); if (!inline) sel.value = ''; } });
      return wrap(f, sel);
    }
    if (f.type === 'len' || f.type === 'text') {
      const input = h('input', { class: 'in', type: 'text', placeholder: f.placeholder || '', spellcheck: 'false' });
      input.addEventListener('input', () => setProps({ [f.prop]: f.type === 'len' ? lenValue(input.value) : input.value.trim() }));
      input.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        const m = input.value.match(/^(-?\d+(?:\.\d+)?)(.*)$/);
        if (!m) return;
        e.preventDefault();
        input.value = `${+(+m[1] + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1)).toFixed(2)}${m[2] || 'px'}`;
        input.dispatchEvent(new Event('input'));
      });
      inputs.push({ el: input, read: (cs) => { input.value = cs.getPropertyValue(f.prop); } });
      return wrap(f, input);
    }
    if (f.type === 'color') {
      const picker = h('input', { type: 'color' });
      const text = h('input', { class: 'in', type: 'text', spellcheck: 'false' });
      picker.addEventListener('input', () => { text.value = picker.value; setProps({ [f.prop]: picker.value }); });
      text.addEventListener('change', () => setProps({ [f.prop]: text.value.trim() }, false));
      const clear = U.ctxButton('format_clear', 'Page default', () => setProps({ [f.prop]: '' }, false));
      clear.style.cssText = 'width:32px;height:32px;border-radius:8px';
      inputs.push({ el: text, read: (cs) => { const v = cs.getPropertyValue(f.prop); text.value = v; picker.value = toHex(v); } });
      return wrap(f, h('div', { class: 'color' }, picker, text, clear));
    }
    if (f.type === 'range') {
      const range = h('input', { type: 'range', min: String(f.min), max: String(f.max) });
      const out = h('output', {});
      range.addEventListener('input', () => {
        out.textContent = `${range.value}${f.unit}`;
        const v = f.fn ? (+range.value ? `${f.fn}(${range.value}px)` : '') : String(+range.value / 100);
        setProps({ [f.prop]: v });
      });
      inputs.push({ el: range, read: (cs) => {
        const v = cs.getPropertyValue(f.prop);
        const n = f.fn ? parseFloat(v.match(/blur\(([\d.]+)px\)/)?.[1] || '0') : Math.round(parseFloat(v || '1') * 100);
        range.value = String(n); out.textContent = `${n}${f.unit}`;
      } });
      return wrap(f, h('div', { class: 'range' }, range, out));
    }
    if (f.type === 'textstyle') {
      const make = (ic, label, prop, on, off) => {
        const b = h('button', { type: 'button', 'aria-label': label, 'data-tip': label, 'aria-pressed': 'false', onclick: () => setProps({ [prop]: b.getAttribute('aria-pressed') === 'true' ? off : on }, false) }, icon(ic));
        return b;
      };
      const bold = make('format_bold', 'Bold', 'font-weight', '700', '400');
      const italic = make('format_italic', 'Italic', 'font-style', 'italic', 'normal');
      const under = make('format_underlined', 'Underline', 'text-decoration-line', 'underline', 'none');
      const strike = make('strikethrough_s', 'Strikethrough', 'text-decoration-line', 'line-through', 'none');
      const align = ['left', 'center', 'right'].map((a) => h('button', { type: 'button', 'aria-label': `Align ${a}`, 'data-tip': `Align ${a}`, onclick: () => setProps({ 'text-align': a }, false) }, icon(`format_align_${a}`)));
      inputs.push({ read: (cs) => {
        bold.setAttribute('aria-pressed', String(+cs.fontWeight >= 600));
        italic.setAttribute('aria-pressed', String(cs.fontStyle === 'italic'));
        under.setAttribute('aria-pressed', String(cs.textDecorationLine.includes('underline')));
        strike.setAttribute('aria-pressed', String(cs.textDecorationLine.includes('line-through')));
        align.forEach((b, i) => b.setAttribute('aria-pressed', String(cs.textAlign === ['left', 'center', 'right'][i] || (i === 0 && cs.textAlign === 'start'))));
      } });
      return h('div', { class: 'f wide', style: 'flex-direction:row;gap:8px;flex-wrap:wrap' }, h('div', { class: 'tg' }, bold, italic, under, strike), h('div', { class: 'tg' }, ...align));
    }
    if (f.type === 'bgimage') {
      const choose = h('button', { class: 'tbtn', type: 'button', onclick: async () => { const img = await U.pickImage(); if (img) setProps({ 'background-image': `url("${img.src}")`, 'background-size': 'cover', 'background-position': 'center' }, false); } }, icon('image'), ' Image…');
      const remove = h('button', { class: 'tbtn', type: 'button', onclick: () => setProps({ 'background-image': 'none' }, false) }, 'Remove image');
      return h('div', { class: 'f wide', style: 'flex-direction:row;gap:4px' }, choose, remove);
    }
    if (f.type === 'boxmodel') {
      const sides = ['top', 'right', 'bottom', 'left'];
      const cls = { top: 't', right: 'r', bottom: 'b', left: 'l' };
      const make = (kind) => sides.map((side) => {
        const input = h('input', { class: cls[side], type: 'text', 'aria-label': `${kind} ${side}`, spellcheck: 'false' });
        input.addEventListener('input', () => setProps({ [`${kind}-${side}`]: lenValue(input.value) }));
        input.addEventListener('keydown', (e) => {
          if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
          e.preventDefault();
          input.value = String((parseFloat(input.value) || 0) + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1));
          input.dispatchEvent(new Event('input'));
        });
        inputs.push({ el: input, read: (cs) => { input.value = String(Math.round(parseFloat(cs.getPropertyValue(`${kind}-${side}`)) || 0)); } });
        return input;
      });
      return h('div', { class: 'boxmodel' }, h('span', { class: 'cap' }, 'Margin'), ...make('margin'),
        h('div', { class: 'inner' }, h('span', { class: 'cap' }, 'Padding'), ...make('padding'), h('div', { class: 'core' })));
    }
    if (f.type === 'css') {
      const area = h('textarea', { class: 'in', spellcheck: 'false', placeholder: 'outline: 2px solid red;\ntransform: skew(-4deg);' });
      const apply = h('button', { class: 'tbtn', type: 'button', onclick: () => {
        const props = {};
        for (const decl of area.value.split(';')) {
          const i = decl.indexOf(':');
          if (i < 1) continue;
          const prop = decl.slice(0, i).trim().toLowerCase(), value = decl.slice(i + 1).replace(/!important/g, '').trim();
          if (/^[a-z-]+$/.test(prop)) props[prop] = value;
        }
        if (Object.keys(props).length) { setProps(props, false); U.toast('CSS applied.', { ms: 2000 }); }
      } }, 'Apply');
      return h('div', { class: 'f wide' }, h('span', {}, 'Declarations for the selected elements'), area, h('div', { style: 'display:flex;justify-content:flex-end' }, apply));
    }
    return h('div');
  }

  U.refreshPanel = () => {
    if (!panel) return;
    const els = targets();
    const sub = panel.querySelector('.sub');
    sub.textContent = els.length === 1 ? U.label({ el: els[0] }) : els.length ? `${els.length} elements` : '';
    let empty = body.querySelector('.empty');
    if (!els.length) {
      for (const sec of body.querySelectorAll('.sec')) sec.hidden = true;
      if (!empty) body.prepend(h('p', { class: 'note empty', style: 'margin:4px 0 8px' }, S.sel.length ? 'Annotations are styled from the color button above them.' : 'Click an element on the page to style it. Shift + click adds more.'));
      return;
    }
    empty?.remove();
    for (const sec of body.querySelectorAll('.sec')) sec.hidden = false;
    const cs = getComputedStyle(els[0]);
    const focused = U.shadow.activeElement;
    for (const i of inputs) if (!i.el || i.el !== focused) i.read(cs, els[0]);
  };

  /** Removes every style the editor set on the selected elements (one undoable step). */
  function resetStyles() {
    const els = targets();
    if (!els.length) return;
    const ids = new Set(els.map((el) => PE.idOf(el)).filter(Boolean));
    const first = new Map(); // id -> { prop -> original value }
    const walk = (data, inv) => {
      if (data?.k === 'batch') { data.ops.forEach((d, i) => walk(d, inv?.ops?.[inv.ops.length - 1 - i])); return; }
      if (data?.k !== 'style' || !inv) return;
      const token = (inv.r?.s || '').match(/\[data-pe-id~="([^"]+)"\]$/)?.[1] || data.r?.id;
      if (!ids.has(token)) return;
      if (!first.has(token)) first.set(token, {});
      const orig = first.get(token);
      for (const [p, v] of Object.entries(inv.p || {})) if (!(p in orig)) orig[p] = v;
    };
    for (const e of PE.history.stack.slice(0, PE.history.index)) walk(e.data, e.inv);
    const ops = [];
    for (const el of els) { const orig = first.get(PE.idOf(el)); if (orig && Object.keys(orig).length) ops.push({ k: 'style', r: PE.refOf(el), p: orig }); }
    if (!ops.length) { U.toast('No styles were set on this element here.'); return; }
    PE.run({ k: 'batch', ops }, { label: 'Reset styles' });
    U.toast('Styles removed.', { action: 'Undo', onAction: () => PE.undo(), ms: 3000 });
  }
})();
