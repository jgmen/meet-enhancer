/* Local appearance preference shared by Meet, extension windows and Canvas frames.
 * Native token scope (.P9KVBf) and legacy surfaces measured in the live Meet via REA.
 * No filters: video, screen sharing and document colors retain their original pixels. */
(() => {
  'use strict';
  if (globalThis.MeetTheme) return;
  const KEY = 'meetLightTheme', ATTR = 'data-meet-theme';
  const palette = {
    background:'#f8fafd', surface:'#f8fafd', 'surface-dim':'#e0e3e7', 'surface-bright':'#ffffff',
    'surface-container-lowest':'#ffffff', 'surface-container-low':'#f0f4f9', 'surface-container':'#ffffff',
    'surface-container-high':'#edf2fa', 'surface-container-highest':'#e3e9f1', 'surface-variant':'#e1e3e1',
    'on-background':'#1f1f1f', 'on-surface':'#1f1f1f', 'on-surface-variant':'#444746', outline:'#747775', 'outline-variant':'#c4c7c5',
    primary:'#0b57d0', 'on-primary':'#ffffff', 'primary-container':'#d3e3fd', 'on-primary-container':'#0842a0',
    secondary:'#00639b', 'on-secondary':'#ffffff', 'secondary-container':'#c2e7ff', 'on-secondary-container':'#004a77',
    tertiary:'#146c2e', 'on-tertiary':'#ffffff', 'tertiary-container':'#c4eed0', 'on-tertiary-container':'#0f5223',
    error:'#b3261e', 'on-error':'#ffffff', 'error-container':'#f9dedc', 'on-error-container':'#8c1d18',
    'inverse-surface':'#303030', 'inverse-on-surface':'#f2f2f2', 'inverse-primary':'#a8c7fa', 'surface-tint':'#0b57d0',
  };
  // CSS-only literals in our Shadow DOM styles use these inherited variables with dark fallbacks.
  const colors = {
    '131314':'#f8fafd', '1e1f20':'#ffffff', '202124':'#ffffff', '282a2c':'#edf2fa', '292a2d':'#edf2fa',
    '2d2e31':'#ffffff', '303134':'#edf2fa', '333537':'#e3e9f1', '37393b':'#e3e9f1', '3c4043':'#e3e9f1',
    'e3e3e3':'#1f1f1f', 'e8eaed':'#1f1f1f', 'c4c7c5':'#444746', '9aa0a6':'#5f6368',
    '444746':'#c4c7c5', '8e918f':'#747775', 'a8c7fa':'#0b57d0', 'c2e7ff':'#004a77', '062e6f':'#ffffff',
    '004a77':'#c2e7ff', 'b9d3fb':'#0842a0', '81c995':'#146c2e', 'fdd663':'#8a5100', 'f28b82':'#b3261e',
  };
  const light = `html[${ATTR}="light"]`;
  const tokens = Object.entries(palette).map(([name, hex]) => {
    const rgb = hex.slice(1).match(/../g).map(v => parseInt(v, 16)).join(',');
    return `--gm3-sys-color-${name}:${hex}!important;--gm3-sys-color-${name}-rgb:${rgb}!important;`;
  }).join('');
  const custom = Object.entries(colors).map(([key,value])=>`--me-${key}:${value};`).join('');
  const css = `
    ${light} {
      ${custom} --me-color-scheme:light; --me-inverse-text:#f2f2f2; color-scheme:light;
      --me-panel-border:#c4c7c5;
      --me-panel-shadow:0 4px 8px 3px #00000026,0 1px 3px #0000004d;
    }
    ${light}, ${light} body, ${light} .P9KVBf { ${tokens} color-scheme:light; }
    /* Legacy call shell and sidebars do not all use GM3 tokens. */
    ${light} body, ${light} .XGLgCc { color:#1f1f1f; }
    ${light} meet-support-rail { background-color:#fff!important; color:#1f1f1f; }
    ${light} :is(aside[data-shell-id],aside[data-meet-support-owned-sidebar],.R3Gmyc,#meet-support-left-dock) {
      background-color:#fff!important; color:#1f1f1f;
      border:1px solid var(--me-panel-border)!important;
      box-shadow:var(--me-panel-shadow)!important;
    }
    ${light} .SSPGKf { background-color:#f8fafd!important; }
    /* Media tiles keep their native backgrounds (including avatar colors and
       letterboxing). Their labels are white, regardless of the shell theme.
       Badge backgrounds also carry state and must not be painted over. */
    ${light} .FKJK2b {
      --gm3-sys-color-on-surface:#e3e3e3; --gm3-sys-color-on-surface-rgb:227,227,227;
      --gm3-sys-color-surface-container:#1e1f20; --gm3-sys-color-surface-container-rgb:30,31,32;
      --gm3-sys-color-surface-container-high:#282a2c; --gm3-sys-color-surface-container-high-rgb:40,42,44;
    }
    ${light} .FKJK2b .OFfHfd:not(.QJ6T5b) .XEazBc {
      color:#fff; background:rgba(0,0,0,.6); border-radius:4px;
      padding:2px 6px; text-shadow:none;
    }
    ${light} :is(.lc-root,.lc-root-portal) {
      --lc-surface:#fff; --lc-surface-high:#f0f4f9; --lc-surface-highest:#e3e9f1;
      --lc-text:#1f1f1f; --lc-text-muted:#444746; --lc-line:#c4c7c5; --lc-outline:#747775;
      --lc-hover:rgba(31,31,31,.08); --lc-pressed:rgba(31,31,31,.12);
      --lc-accent:#0b57d0; --lc-on-accent:#fff; --lc-accent-container:#c2e7ff; --lc-on-accent-container:#004a77;
      --lc-error:#b3261e; --lc-error-container:#f9dedc;
      --lc-inverse-surface:#303030; --lc-inverse-text:#f2f2f2;
      color-scheme:light;
    }
    ${light} {
      --surface:#f8fafd; --container:#fff; --card:#fff; --on-surface:#1f1f1f; --text:#1f1f1f;
      --muted:#444746; --outline:#747775; --line:#c4c7c5; --primary:#0b57d0; --on-primary:#fff;
      --state-hover:rgba(11,87,208,.08); --ok:#146c2e; --warn:#8a5100; --bad:#b3261e; --neutral:#747775;
    }
  `;
  const sheet = document.createElement('style'); sheet.id = 'meet-enhancer-theme'; sheet.textContent = css;
  (document.head || document.documentElement).append(sheet);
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
