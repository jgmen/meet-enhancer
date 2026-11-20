'use strict';
// Side panel of the Page Editor (opened for one tab: panel.html?tab=<id>). A slim vertical
// toolbar against the page, with the options of the current tool or menu next to it. It remote-
// controls the editor in that tab; while it is connected the page shows none of the editor's
// controls (ui.js), so a shared tab shows only the page. Closing it puts the toolbar back.
const tabId = Number(new URLSearchParams(location.search).get('tab'));
const $ = (id) => document.getElementById(id);
const SVG = 'http://www.w3.org/2000/svg';
function icon(name) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 -960 960 960'); svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(SVG, 'path'); p.setAttribute('d', globalThis.PageEditorIcons?.[name] || ''); svg.append(p);
  return svg;
}
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'checked') el.checked = !!v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid);
  return el;
}

const TOOLS = [['browse', 'touch_app', 'Interact with the page'], ['select', 'arrow_selector_tool', 'Select and move'], ['spotlight', 'flashlight_on', 'Spotlight'], '|',
  ['pen', 'stylus', 'Pen'], ['highlighter', 'ink_highlighter', 'Highlighter'], ['text', 'title', 'Text'], ['shape', 'shapes', 'Graphics'], ['eraser', 'ink_eraser', 'Eraser']];
const TOOL_NAMES = Object.fromEntries(TOOLS.filter(Array.isArray).map(([k, , l]) => [k, l]));
const COLORS = ['#ea4335', '#fbbc04', '#34a853', '#4285f4', '#a142f4', '#ff6d01', '#ffffff', '#202124'];
const HL_COLORS = ['#fde293', '#a8dab5', '#aecbfa', '#f6aea9', '#fdcfe8', '#d7aefb'];
const SHAPES = [['rect', 'rectangle', 'Rectangle'], ['ellipse', 'circle', 'Ellipse'], ['line', 'horizontal_rule', 'Line'], ['arrow', 'arrow_right_alt', 'Arrow'],
  ['note', 'sticky_note_2', 'Sticky note'], ['badge', 'counter_1', 'Number'], ['icon', 'star', 'Icon'], ['emoji', 'add_reaction', 'Emoji']];

// Opens on the screen-share options (who is working on the tab, edit permission); a tool shows its own.
let port = null, state = null, view = 'share'; // 'tool' | 'clear' | 'share' | 'save'
const send = (cmd, extra = {}) => { try { port?.postMessage({ cmd, ...extra }); } catch {} };
function connect() {
  try { port = chrome.tabs.connect(tabId, { name: 'pe-panel', frameId: 0 }); } catch { waiting('This tab can’t be edited.'); return; }
  port.onMessage.addListener((m) => {
    if (m?.type === 'state') { attempts = 0; state = m.state; render(); }
    else if (m?.type === 'toast') toast(m.text, m.action);
  });
  port.onDisconnect.addListener(() => {
    const wasConnected = !!state;
    port = null; state = null;
    // The tab went to another page (or the editor is not there yet): keep trying, the editor
    // comes back on its own in a shared tab or during a call.
    if (wasConnected) { $('rail').replaceChildren(); waiting('Loading the page…'); }
    clearTimeout(retry);
    retry = setTimeout(connect, wasConnected ? 600 : 1500);
    if (!wasConnected && ++attempts === 4) waiting('Waiting for the editor on this page. Open it with Alt+Shift+E if it does not appear.');
  });
}
let retry = 0, attempts = 0;
function waiting(text) { $('side').replaceChildren(h('p', { class: 'waiting' }, text)); }

let snackTimer = 0;
function toast(text, action) {
  $('snack-text').textContent = text;
  $('snack-action').hidden = !action;
  $('snack-action').textContent = action || '';
  $('snack').hidden = false;
  clearTimeout(snackTimer);
  snackTimer = setTimeout(() => { $('snack').hidden = true; }, 5000);
}
$('snack-action').addEventListener('click', () => { send('toastAction'); $('snack').hidden = true; });

// ---------- The slim toolbar ----------
function rail(s) {
  const r = $('rail');
  const btn = (ic, label, onclick, extra = {}) => h('button', { class: 'rb', type: 'button', 'aria-label': label, 'data-tip': label, onclick, ...extra }, icon(ic));
  const items = [h('div', { class: 'rb brand', 'aria-hidden': 'true' }, h('img', { src: '../assets/icon-48.png', alt: '' })), h('div', { class: 'sep' })];
  for (const t of TOOLS) {
    if (t === '|') { items.push(h('div', { class: 'sep' })); continue; }
    const [name, ic, label] = t;
    const b = btn(ic, label, () => { view = 'tool'; send('tool', { name }); render(); }, { 'aria-pressed': String(s.tool === name) });
    if (name === 'pen') b.append(h('span', { class: 'dot', style: `--c:${s.color}` }));
    if (name === 'highlighter') b.append(h('span', { class: 'dot', style: `--c:${s.hlColor}` }));
    items.push(b);
  }
  const menu = (name, ic, label) => {
    const b = btn(ic, label, () => { view = view === name ? 'tool' : name; render(); }, { 'aria-expanded': String(view === name) });
    if (name === 'share' && s.stream?.on) b.append(h('span', { class: 'live' }));
    return b;
  };
  items.push(h('div', { class: 'sep' }),
    btn('undo', 'Undo', () => send('undo'), { disabled: !s.canUndo }),
    btn('redo', 'Redo', () => send('redo'), { disabled: !s.canRedo }),
    h('div', { class: 'sep' }),
    menu('clear', 'delete_sweep', 'Clear'), menu('share', 'group', 'Your screen share'), menu('save', 'download', 'Save'),
    h('div', { class: 'grow' }),
    btn('close', 'Put the toolbar back on the page', () => window.close()));
  r.replaceChildren(...items);
}

// ---------- What shows next to it ----------
function swatches(list, current, key) {
  return h('div', { class: 'row' }, list.map((c) => h('button', { class: 'sw', type: 'button', 'aria-label': c, 'aria-pressed': String(c === current), style: `background:${c}`, onclick: () => send('pref', { k: key, v: c }) })));
}
function seg(options, current, key) {
  return h('div', { class: 'seg', role: 'group' }, options.map(([v, label]) => h('button', { type: 'button', 'aria-pressed': String(v === current), onclick: () => send('pref', { k: key, v }) }, label)));
}
const card = (...kids) => h('div', { class: 'card' }, ...kids);
function toolView(s) {
  const out = [h('h1', {}, TOOL_NAMES[s.tool] || 'Page editor'), h('p', { class: 'sub' }, s.host || '')];
  if (s.tool === 'pen') out.push(card(h('h2', {}, 'Color'), swatches(COLORS, s.color, 'color'), h('h2', {}, 'Thickness'), seg([[2, 'S'], [4, 'M'], [8, 'L'], [14, 'XL']], s.width, 'width')));
  else if (s.tool === 'highlighter') out.push(card(h('h2', {}, 'Mode'), seg([['text', 'Page text'], ['free', 'Freehand']], s.hlMode, 'hlMode'), h('h2', {}, 'Color'), swatches(HL_COLORS, s.hlColor, 'hlColor')));
  else if (s.tool === 'text') out.push(card(h('h2', {}, 'New text'), seg([['text', 'Text'], ['note', 'Sticky note']], s.textKind, 'textKind'), h('h2', {}, 'Color'), swatches(COLORS, s.color, 'color'), h('h2', {}, 'Size'), seg([[14, 'S'], [20, 'M'], [28, 'L'], [40, 'XL']], s.textSize, 'textSize')));
  else if (s.tool === 'shape') out.push(card(h('h2', {}, 'Graphic'), h('div', { class: 'tiles' }, SHAPES.map(([k, ic, label]) => h('button', { class: 'tile', type: 'button', 'aria-label': label, title: label, 'aria-pressed': String(s.shape === k), onclick: () => send('pref', { k: 'shape', v: k }) }, icon(ic)))),
    h('h2', {}, 'Color'), swatches(COLORS, s.color, 'color'), h('h2', {}, 'Fill'), seg([[false, 'Outline'], [true, 'Tinted']], s.fill, 'fill')));
  else if (s.tool === 'spotlight') out.push(card(h('h2', {}, 'Mode'), seg([['region', 'Area'], ['element', 'Element'], ['focus', 'Focus'], ['laser', 'Laser']], s.spotMode, 'spotMode'),
    h('div', { class: 'end', style: 'margin-top:8px' }, h('button', { class: 'tbtn', type: 'button', onclick: () => send('spotOff') }, 'Turn off spotlight'))));
  else out.push(h('p', { class: 'muted' }, { browse: 'The page works as usual. Pick a tool to draw or edit.', select: 'Click an element on the page to select, move or resize it.', eraser: 'Drag over annotations and highlights to erase them.' }[s.tool] || ''));
  out.push(h('div', { class: 'note' }, icon('visibility_off'), h('span', {}, 'Not shown in your screen share. Close this panel (✕ at the bottom) to put the toolbar back on the page.')));
  return out;
}
function clearView(s) {
  const mi = (ic, label, cmd, disabled) => h('button', { class: 'mi', type: 'button', disabled: !!disabled, onclick: () => send(cmd) }, icon(ic), label);
  return [h('h1', {}, 'Clear'), h('p', { class: 'sub' }, s.host || ''),
    card(mi('ink_eraser', `Clear annotations${s.annots ? ` (${s.annots})` : ''}`, 'clearAnnotations', !s.annots),
      mi('ink_highlighter', `Clear text highlights${s.marks ? ` (${s.marks})` : ''}`, 'clearMarks', !s.marks),
      mi('flashlight_on', 'Turn off spotlight', 'spotOff'),
      mi('restart_alt', 'Restore the original page', 'reset', !s.pageChanges))];
}
function shareView(s) {
  const st = s.stream;
  const out = [h('h1', {}, 'Your screen share'), h('p', { class: 'sub' }, s.host || '')];
  const edits = h('input', { type: 'checkbox', role: 'switch', checked: !!st?.edits });
  edits.addEventListener('change', () => { if (st?.on) send('streamEdits', { v: edits.checked }); });
  if (st?.on) {
    const c = card(h('p', { class: 'muted' }, st.viewers.length ? 'Working on your shared tab:' : 'The people watching can annotate this tab over your presentation.'));
    if (st.viewers.length) c.append(h('div', { class: 'people' }, st.viewers.map((v) => h('span', { class: 'chip' }, h('b', { style: `background:${v.color}` }, (v.name || 'P').slice(0, 1).toUpperCase()), v.name || 'Participant'))));
    c.append(h('label', { class: 'switch' }, h('span', {}, 'Let them edit the page too', h('small', {}, 'Select, change text and style, move, hide, delete')), edits),
      h('div', { class: 'end' }, h('button', { class: 'tbtn', type: 'button', onclick: () => send('streamStop') }, 'Stop')));
    out.push(c);
  } else {
    out.push(card(h('p', { class: 'muted' }, 'Present this tab in Meet (Present now → A tab): the people watching can annotate it right away.'),
      h('label', { class: 'switch' }, h('span', {}, 'Let them edit the page too'), edits),
      h('div', { class: 'end' }, h('button', { class: 'fbtn', type: 'button', disabled: !s.connected, onclick: () => send('streamStart', { v: edits.checked }) }, icon('screen_share'), 'Allow now'))));
  }
  return out;
}
function saveView(s) {
  return [h('h1', {}, 'Save'), h('p', { class: 'sub' }, s.host || ''),
    card(h('p', { class: 'muted' }, 'Changes are saved on this device as you edit, and come back when you open the editor on this page again.'),
      h('button', { class: 'mi', type: 'button', onclick: () => send('save') }, icon('save'), 'Save now'),
      h('button', { class: 'mi', type: 'button', onclick: () => { window.close(); } }, icon('download'), 'More exports on the page toolbar'))];
}

function render() {
  const s = state;
  if (!s) return;
  rail(s);
  const views = { tool: toolView, clear: clearView, share: shareView, save: saveView };
  $('side').replaceChildren(...(views[view] || toolView)(s));
}

if (Number.isInteger(tabId)) { waiting('Connecting to the page…'); connect(); } else waiting('Open this panel from the page editor.');
