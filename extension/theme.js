/* Local appearance preference shared by Meet, extension windows and Canvas frames.
 * Native token scope (.P9KVBf) and legacy surfaces measured in the live Meet via REA.
 * No filters: video, screen sharing and document colors retain their original pixels. */
(() => {
  'use strict';
  const KEY = 'meetLightTheme', ATTR = 'data-meet-theme';
  const palette = {
    background:'#f6f7f9', surface:'#f6f7f9', 'surface-dim':'#e0e3e7', 'surface-bright':'#ffffff',
    'surface-container-lowest':'#ffffff', 'surface-container-low':'#f9fafb', 'surface-container':'#ffffff',
    'surface-container-high':'#f3f4f6', 'surface-container-highest':'#e5e7eb', 'surface-variant':'#e1e3e1',
    'on-background':'#1f1f1f', 'on-surface':'#1f1f1f', 'on-surface-variant':'#444746', outline:'#747775', 'outline-variant':'#c4c7c5',
    primary:'#0b57d0', 'on-primary':'#ffffff', 'primary-container':'#d3e3fd', 'on-primary-container':'#0842a0',
    secondary:'#00639b', 'on-secondary':'#ffffff', 'secondary-container':'#c2e7ff', 'on-secondary-container':'#004a77',
    tertiary:'#146c2e', 'on-tertiary':'#ffffff', 'tertiary-container':'#c4eed0', 'on-tertiary-container':'#0f5223',
    error:'#b3261e', 'on-error':'#ffffff', 'error-container':'#f9dedc', 'on-error-container':'#8c1d18',
    'inverse-surface':'#303030', 'inverse-on-surface':'#f2f2f2', 'inverse-primary':'#a8c7fa', 'surface-tint':'#0b57d0',
  };
  // CSS-only literals in our Shadow DOM styles use these inherited variables with dark fallbacks.
  const colors = {
    '131314':'#f6f7f9', '1e1f20':'#ffffff', '202124':'#ffffff', '282a2c':'#f3f4f6', '292a2d':'#f3f4f6',
    '2d2e31':'#ffffff', '303134':'#f3f4f6', '333537':'#e5e7eb', '37393b':'#e5e7eb', '3c4043':'#e5e7eb',
    'e3e3e3':'#1f1f1f', 'e8eaed':'#1f1f1f', 'c4c7c5':'#444746', '9aa0a6':'#5f6368',
    '444746':'#c4c7c5', '8e918f':'#747775', 'a8c7fa':'#0b57d0', 'c2e7ff':'#004a77', '062e6f':'#ffffff',
    '004a77':'#c2e7ff', 'b9d3fb':'#0842a0', '81c995':'#146c2e', 'fdd663':'#8a5100', 'f28b82':'#b3261e',
  };
  const light = `html[${ATTR}="light"]`;
  const tokens = Object.entries(palette).map(([name, hex]) => {
    const rgb = hex.slice(1).match(/../g).map(v => parseInt(v, 16)).join(',');
    return `--gm3-sys-color-${name}:${hex}!important;--gm3-sys-color-${name}-rgb:${rgb}!important;`;
  }).join('');
  // Native people lists and other legacy panels still read Hotlane, not GM3.
  const hotlane = {
    'background-color':'#fff', 'on-background-color':'#1f1f1f', 'on-surface-color':'#1f1f1f',
    'on-surface-variant-color':'#444746', 'primary-color':'#0b57d0',
    'custom-background-color':'#f3f4f6', 'theme-background-color':'#f6f7f9',
    'surface-container-color':'#fff', 'error-color':'#b3261e',
    'legacy-green-on-surface-color':'#146c2e', 'legacy-purple-on-surface-color':'#6750a4',
    'legacy-yellow-on-surface-color':'#8a5100',
  };
  const legacyTokens = Object.entries(hotlane).map(([name,value])=>`--hotlane-${name}:${value}!important;`).join('');
  const custom = Object.entries(colors).map(([key,value])=>`--me-${key}:${value};`).join('');
  const css = `
    ${light} {
      ${custom} --me-color-scheme:light; --me-inverse-text:#f2f2f2; color-scheme:light;
      --me-panel-border:#e5e7eb;
      --me-window-control-size:44px; --me-window-title-weight:500;
      --me-window-header-bg:#fafbfc; --me-window-divider:#e5e7eb;
      --me-panel-shadow:0 1px 3px #1018280d,0 1px 2px #10182808;
    }
    ${light}, ${light} body, ${light} .P9KVBf { ${tokens} ${legacyTokens} color-scheme:light; }
    /* Older MDC menus and device-warning callouts predate the GM3 palette. */
    ${light}, ${light} .P9KVBf {
      --mdc-theme-surface:#fff; --mdc-theme-on-surface:#1f1f1f;
      --mdc-theme-primary:#0b57d0; --mdc-theme-text-primary-on-background:#1f1f1f;
      --mdc-theme-text-secondary-on-background:#444746;
      --mdc-list-list-item-label-text-color:#1f1f1f;
      --mdc-list-list-item-leading-icon-color:#444746;
    }
    ${light} :is(.TZFSLb.TzAhtb,.TZFSLb.EZxqsf,.gqItuf,.sfmbYb.P9KVBf,
      .VfPpkd-xl07Ob-XxIAqe,.P77izf,.VfPpkd-P5QLlc,.DUonjc,.DUonjc .VfPpkd-WLXbod,
      .AaN0Dd,.BKdRne,.f8F5Dd,.dmaMHc) {
      background:#fff!important; color:#1f1f1f!important;
      border-color:var(--me-panel-border)!important;
      box-shadow:var(--me-panel-shadow)!important;
    }
    /* These arrows are rotated borders, not a background-filled triangle. */
    ${light} :is(.TZFSLb.TzAhtb,.TZFSLb.EZxqsf) .Ssc6Id,
    ${light} .gqItuf .Dx8PDb { border-color:#fff!important; }
    ${light} :is(.TZFSLb.TzAhtb,.TZFSLb.EZxqsf,.gqItuf) :is(p,h1,h2,h3) { color:#1f1f1f!important; }
    ${light} :is(.TZFSLb.TzAhtb,.TZFSLb.EZxqsf,.gqItuf) button { color:#444746; }
    ${light} :is(.EY8ABd,.ziykHb) .VfPpkd-z59Tgd { background-color:#fff!important; }
    ${light} :is(.EY8ABd-OWXEXe-TAWMXe,.ziykHb [role="tooltip"]) { color:#1f1f1f!important; }
    /* Legacy call shell and sidebars do not all use GM3 tokens. */
    ${light} body, ${light} .XGLgCc { color:#1f1f1f; }
    ${light} meet-support-rail { background-color:#fff!important; color:#1f1f1f; }
    ${light} :is(aside[data-shell-id],aside[data-meet-support-owned-sidebar],.R3Gmyc,#meet-support-left-dock) {
      background-color:#fff!important; color:#1f1f1f;
      border:1px solid var(--me-panel-border)!important;
      box-shadow:var(--me-panel-shadow)!important;
    }
    ${light} .SSPGKf { background-color:#f6f7f9!important; }
    /* Meet's captions keep its dark-theme colors (white by default): on the light stage they get a
       dark plate, like Meet Enhancer's captions (meet-captions.js). */
    ${light} :is(.vNKgIf,[role="region"][jscontroller="KPn5nb"]) > div:has(img) { background-color:#202124!important; border-radius:12px; padding-top:8px!important; margin-bottom:6px; }
    ${light} :is(.vNKgIf,[role="region"][jscontroller="KPn5nb"]) > div:has(img) > :first-child :is(div,span) { background-color:#202124!important; }
    ${light} [data-panel-id="1"] {
      --gm3-card-outlined-container-color:#fff;
      --gm3-card-outlined-outline-color:#e5e7eb;
      --gm3-sys-color-outline-variant:#e5e7eb!important;
    }
    ${light} .u6vdEc { font-weight:600; letter-spacing:.01em; }
    ${light} .lc-toolbar { background:#f9fafb; }
    /* Only Meet's mirrored local camera preview; never change remote media. */
    ${light} video.Gv1mTb-PVLJEc { transform:none!important; }
    ${light} .aLTxue:is([aria-label="Send a reaction"],[aria-label="Captions and translation"],[aria-label^="Raise hand"],[aria-label="More options"],[aria-label="Enviar uma reação"],[aria-label^="Legendas"],[aria-label^="Levantar a mão"],[aria-label="Mais opções"]):not([aria-pressed="true"]):not([aria-expanded="true"]) {
      background-color:transparent!important;
    }
    ${light} .aLTxue:is([aria-label="Send a reaction"],[aria-label="Captions and translation"],[aria-label^="Raise hand"],[aria-label="More options"],[aria-label="Enviar uma reação"],[aria-label^="Legendas"],[aria-label^="Levantar a mão"],[aria-label="Mais opções"]):hover {
      background-color:#e5e7eb!important;
    }
    /* Media tiles keep their native backgrounds (including avatar colors and
       letterboxing). Their labels are white, regardless of the shell theme.
       Badge backgrounds also carry state and must not be painted over. */
    ${light} .FKJK2b {
      --hotlane-on-background-color:#e8eaed; --hotlane-on-surface-color:#e8eaed;
      --hotlane-on-surface-variant-color:#c4c7c5;
      --gm3-sys-color-on-surface:#e3e3e3; --gm3-sys-color-on-surface-rgb:227,227,227;
      --gm3-sys-color-surface-container:#1e1f20; --gm3-sys-color-surface-container-rgb:30,31,32;
      --gm3-sys-color-surface-container-high:#282a2c; --gm3-sys-color-surface-container-high-rgb:40,42,44;
    }
    /* The tile hover controls are UI, even though they sit inside dark media
       tokens. Meet paints this pill with a fixed #202124 background. */
    ${light} .G70CKc {
      ${tokens}
      box-sizing:border-box; background:#fff!important; color:#1f1f1f;
      border:1px solid var(--me-panel-border)!important;
      box-shadow:var(--me-panel-shadow)!important;
    }
    ${light} .G70CKc button:hover { background-color:#f3f4f6; }
    ${light} [role="tooltip"] {
      background-color:#fff!important; color:#1f1f1f!important;
      border:1px solid var(--me-panel-border); box-shadow:var(--me-panel-shadow);
    }
    ${light} .FKJK2b .OFfHfd:not(.QJ6T5b) .XEazBc {
      color:#fff; background:rgba(0,0,0,.6); border-radius:4px;
      padding:2px 6px; text-shadow:none;
    }
    ${light} :is(.lc-root,.lc-root-portal,.excalidraw-modal-container) {
      --lc-shadow:var(--me-panel-shadow); --lc-menu-surface:#fff; --lc-surface:#fff; --lc-surface-high:#f9fafb; --lc-surface-highest:#e5e7eb;
      --lc-tile:#efedec; --lc-quiz-success:#146c2e;
      --lc-text:#1f1f1f; --lc-text-muted:#444746; --lc-line:#e5e7eb; --lc-outline:#747775;
      --lc-hover:rgba(31,31,31,.08); --lc-pressed:rgba(31,31,31,.12);
      --lc-accent:#0b57d0; --lc-on-accent:#fff; --lc-accent-container:#c2e7ff; --lc-on-accent-container:#004a77;
      --lc-error:#b3261e; --lc-error-container:#f9dedc;
      --lc-inverse-surface:#303030; --lc-inverse-text:#f2f2f2;
      color-scheme:light;
    }
    ${light} .lc-root .lc-flash { --lc-flash-answer:#e4edf6; }
    ${light} {
      --surface:#f6f7f9; --container:#fff; --card:#fff; --on-surface:#1f1f1f; --text:#1f1f1f;
      --muted:#444746; --outline:#747775; --line:#c4c7c5; --primary:#0b57d0; --on-primary:#fff;
      --state-hover:rgba(11,87,208,.08); --ok:#146c2e; --warn:#8a5100; --bad:#b3261e; --neutral:#747775;
    }
  `;
  // Refresh the stylesheet even when initialization is repeated in an open call.
  // Reuse the old node after an unpacked reload instead of leaving duplicate IDs.
  const sheet = document.getElementById('meet-enhancer-theme') || document.createElement('style');
  sheet.id = 'meet-enhancer-theme'; sheet.textContent = css;
  if (!sheet.isConnected) (document.head || document.documentElement).append(sheet);
  if (globalThis.MeetTheme) return;
  let enabled = false, revision = 0;
  function apply(on) {
    enabled = on === true;
    if (enabled) document.documentElement.setAttribute(ATTR, 'light');
    else document.documentElement.removeAttribute(ATTR);
    globalThis.dispatchEvent(new CustomEvent('meet-theme-change', { detail: { light: enabled } }));
  }
  globalThis.MeetTheme = { get light() { return enabled; } };
  // Register before reading, so an initial read cannot overwrite a newer storage event.
  if (globalThis.chrome?.storage?.local) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes[KEY]) { revision++; apply(changes[KEY].newValue); }
    });
    const initial = revision;
    chrome.storage.local.get(KEY).then(values => { if (revision === initial) apply(values[KEY]); }).catch(() => {});
  }
})();
