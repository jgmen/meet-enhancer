/* Canvas visual language for the page editor and the participant's annotation bar.
 * Theme is scoped to extension Shadow DOM hosts: never recolor the annotated site. */
(() => {
  'use strict';
  Object.assign(globalThis.PageEditorIcons, {"crop_square": "M180-120q-24 0-42-18t-18-42v-600q0-24 18-42t42-18h600q24 0 42 18t18 42v600q0 24-18 42t-42 18H180Zm0-60h600v-600H180v600Zm0 0v-600 600Z", "north_east": "M700-658 223-181q-9 9-21 9t-21-9q-9-9-9-21t9-21l477-477H394q-13 0-21.5-8.5T364-730q0-13 8.5-21.5T394-760h336q13 0 21.5 8.5T760-730v336q0 13-8.5 21.5T730-364q-13 0-21.5-8.5T700-394v-264Z", "stylus_laser_pointer": "M282-112q-32-32-32-78t32-78q32-32 78-32t78 32q32 32 32 78t-32 78q-32 32-78 32t-78-32Zm247-100q-6-46-33.5-81.5T427-346l132-134H226q-29 0-47.5-23T160-556q0-18 9-33t24-24l498-300q14-9 30.5-4.5T746-899q8 14 4.5 30.5T733-844L314-590h420q27 0 46.5 19.5T800-524q0 17-4 32.5T781-465L529-212Z"});
  Object.assign(globalThis.PageEditorIcons, { rectangle: globalThis.PageEditorIcons.crop_square, arrow_right_alt: globalThis.PageEditorIcons.north_east });
  if (globalThis.PageEditorToolbar) return;
  const commands = [
    ['select', 'select', 'arrow_selector_tool', 'Select', 'V'],
    ['browse', null, 'touch_app', 'Interact with the page', 'M'],
    '|',
    ['shape', 'shape', 'crop_square', 'Shapes', 'G', true],
    '|',
    ['pen', 'pen', 'stylus', 'Draw', 'P', true],
    ['text', 'text', 'title', 'Text', 'T', true],
    ['highlighter', 'hl', 'ink_highlighter', 'Highlighter', 'H', true],
    ['eraser', 'eraser', 'ink_eraser', 'Eraser', 'E'],
    '|',
    ['spotlight', 'laser', 'stylus_laser_pointer', 'Spotlight', 'F', true],
    ['insert', null, 'add_box', 'Insert element', 'I', true],
    ['style', null, 'palette', 'Style', 'Y'],
  ];
  const tools = role => commands.flatMap(c => {
    if (c === '|') return ['|'];
    const [host, participant, icon, label, key, menu] = c;
    const id = role === 'participant' ? participant : host;
    return id ? [[id, icon, id === 'laser' ? 'Laser pointer' : label, key, id === 'laser' ? false : menu]] : [];
  });
  const dark = {
    '131314':'#131314','1e1f20':'#1e1f20','202124':'#202124','282a2c':'#282a2c','292a2d':'#292a2d',
    '2d2e31':'#2d2e31','303134':'#303134','333537':'#333537','37393b':'#37393b','3c4043':'#3c4043',
    'e3e3e3':'#e3e3e3','e8eaed':'#e8eaed','c4c7c5':'#c4c7c5','9aa0a6':'#9aa0a6','444746':'#444746','8e918f':'#8e918f',
    'a8c7fa':'#a8c7fa','c2e7ff':'#c2e7ff','062e6f':'#062e6f','004a77':'#004a77','b9d3fb':'#b9d3fb','81c995':'#81c995','fdd663':'#fdd663','f28b82':'#f28b82',
  };
  const light = {
    '131314':'#f6f7f9','1e1f20':'#fff','202124':'#fff','282a2c':'#f9fafb','292a2d':'#f9fafb',
    '2d2e31':'#fff','303134':'#f3f4f6','333537':'#e5e7eb','37393b':'#e5e7eb','3c4043':'#e5e7eb',
    'e3e3e3':'#1f1f1f','e8eaed':'#1f1f1f','c4c7c5':'#444746','9aa0a6':'#5f6368','444746':'#e5e7eb','8e918f':'#747775',
    'a8c7fa':'#0b57d0','c2e7ff':'#004a77','062e6f':'#fff','004a77':'#c2e7ff','b9d3fb':'#0842a0','81c995':'#146c2e','fdd663':'#8a5100','f28b82':'#b3261e',
  };
  const vars = palette => Object.entries(palette).map(([key,value])=>`--me-${key}:${value};`).join('');
  const css = `
    :host { ${vars(dark)} --me-color-scheme:dark; --me-inverse-text:#1f1f1f;
      --at-bg:#282a2c; --at-menu:#333537; --at-shadow:0 2px 6px 2px #00000026,0 1px 2px #0000004d; }
    :host([data-annotation-theme="light"]) { ${vars(light)} --me-color-scheme:light; --me-inverse-text:#f2f2f2;
      --at-bg:#f9fafb; --at-menu:#fff; --at-shadow:0 1px 3px #1018280d,0 1px 2px #10182808; }
    .root { --bg:var(--at-bg); --surf:var(--at-menu); --surf-2:var(--me-37393b);
      font:400 14px/20px "Google Sans",Roboto,Arial,sans-serif; letter-spacing:normal; }
    .bar, .fbar { box-sizing:border-box; flex-wrap:wrap; gap:2px; padding:4px; max-width:calc(100vw - 16px);
      border:1px solid var(--line); border-radius:12px; background:var(--at-bg); box-shadow:var(--at-shadow); }
    .bar.vertical { flex-wrap:nowrap; max-height:calc(100vh - 16px); overflow:auto; }
    .bar .handle, .fbar .handle { flex:none; width:20px; height:40px; }
    .bar .handle svg, .fbar .handle svg { width:18px; height:18px; }
    .bar .btn, .fbar .btn { width:40px; height:40px; border-radius:50%; color:var(--on); transition:background-color 120ms ease; }
    .bar .btn svg, .fbar .btn svg { width:20px; height:20px; }
    .btn[aria-pressed="true"] { background:var(--tonal); color:var(--on-tonal); border-radius:50%; }
    .btn[aria-expanded="true"]:not([aria-pressed="true"]) { background:var(--press); }
    .bar .btn.menu::after, .fbar .btn.menu:not(:hover)::after { display:none; }
    .fbar .btn.menu:hover::after { display:block; width:auto; height:auto; right:auto; border:0; border-radius:4px;
      opacity:1; transform:translateX(-50%); transform-origin:center; }
    .tip kbd { color:inherit; opacity:.7; }
    .bar .btn .dot, .fbar .btn .dot { width:12px; height:2px; margin-left:-6px; bottom:3px; }
    .bar .sep, .fbar .sep { width:1px; height:20px; margin:0 4px; }
    .bar.vertical .sep { width:20px; height:1px; margin:4px 0; }
    .ctx, .pop, .dialog { border:1px solid var(--line); border-radius:8px; background:var(--at-menu); box-shadow:var(--at-shadow); }
    .pop .tile svg, .pop .mi svg { width:20px; height:20px; }
    .textin { background:var(--at-menu); color:var(--on); }
  `;
  const hosts = new Set(); let enabled = false, revision = 0;
  const apply = host => { host.setAttribute('data-annotation-theme', enabled ? 'light' : 'dark'); host.style.colorScheme = enabled ? 'light' : 'dark'; };
  const update = value => { enabled=value===true; for (const host of hosts) apply(host); };
  globalThis.PageEditorToolbar = { css, tools, attach(host) { hosts.add(host); apply(host); return () => hosts.delete(host); } };
  if (globalThis.chrome?.storage?.local) {
    chrome.storage.onChanged.addListener((changes,area)=>{if(area==='local'&&changes.meetLightTheme){revision++;update(changes.meetLightTheme.newValue);}});
    const initial=revision;
    chrome.storage.local.get('meetLightTheme').then(v=>{if(initial===revision)update(v.meetLightTheme);}).catch(()=>{});
  }
})();
