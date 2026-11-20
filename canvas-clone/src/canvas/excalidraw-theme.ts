// Excalidraw in the Canvas look: Meet's Material 3 dark tokens (canvas.css) instead of
// Excalidraw's purple theme, the Canvas font, and Material Symbols instead of its icons.
// Colors and fonts go through Excalidraw's own CSS variables. Icons have no public API: the
// original SVG is hidden and a Material Symbol is painted with a CSS mask on the same button,
// so behavior, tooltips and accessibility stay Excalidraw's.
import menu from '@material-symbols/svg-400/rounded/menu.svg?raw'
import add from '@material-symbols/svg-400/rounded/add.svg?raw'
import remove from '@material-symbols/svg-400/rounded/remove.svg?raw'
import library from '@material-symbols/svg-400/rounded/book_2.svg?raw'
import help from '@material-symbols/svg-400/rounded/help.svg?raw'
import search from '@material-symbols/svg-400/rounded/search.svg?raw'
import trash from '@material-symbols/svg-400/rounded/delete.svg?raw'
import share from '@material-symbols/svg-400/rounded/ios_share.svg?raw'

const W = '.lc-whiteboard .excalidraw'
const url = (svg: string) => `url("data:image/svg+xml,${encodeURIComponent(svg)}")`
const paint = (svg: string, extra = '') =>
  `content:"";display:block;width:20px;height:20px;background:currentColor;-webkit-mask:${url(svg)} center/contain no-repeat;mask:${url(svg)} center/contain no-repeat;${extra}`

// The tools, undo/redo and lock live in the Canvas toolbar (WhiteboardToolbar.tsx); Excalidraw's
// own toolbar is hidden below. Zoom buttons render their icon inside .ToolIcon__icon.
const BUTTONS: [string, string][] = [['.zoom-in-button', add], ['.zoom-out-button', remove]]
// Buttons whose SVG is a direct child.
const BARE: [string, string][] = [
  ['.main-menu-trigger', menu],
  ['.sidebar-trigger', library], ['.help-icon', help],
]

// Main menu items (CanvasMenu in Whiteboard.tsx).
const MENU: [string, string][] = [
  ['image-export-button', share], ['search-menu-button', search], ['help-menu-item', help], ['clear-canvas-button', trash],
]

const ICONS = [
  ...MENU.map(([id, svg]) => `${W} [data-testid="${id}"] .dropdown-menu-item__icon svg{display:none}
${W} [data-testid="${id}"] .dropdown-menu-item__icon::after{${paint(svg, 'width:18px;height:18px;')}}`),
  ...BUTTONS.map(([sel, svg]) => `${W} ${sel} .ToolIcon__icon > svg{display:none}
${W} ${sel} .ToolIcon__icon::after{${paint(svg)}}`),
  ...BARE.map(([sel, svg]) => `${W} ${sel} svg{display:none}
${W} ${sel}:not(:has(.ToolIcon__icon))::before{${paint(svg, 'flex:none;')}}`),
].join('\n')

// Canvas tokens (canvas.css) mapped onto Excalidraw's theme variables.
const COLORS = `${W}, ${W}.theme--dark {
  --ui-font: var(--lc-font);
  --color-primary: var(--me-a8c7fa,#a8c7fa); --color-primary-darker: var(--me-c2e7ff,#c2e7ff); --color-primary-darkest: #d3e3fd;
  --color-primary-hover: var(--me-c2e7ff,#c2e7ff); --color-primary-light: var(--me-004a77,#004a77); --color-primary-light-darker: #0b57d0;
  --color-brand-hover: var(--me-c2e7ff,#c2e7ff); --color-brand-active: #d3e3fd;
  --color-surface-primary-container: var(--me-004a77,#004a77); --color-on-primary-container: var(--me-c2e7ff,#c2e7ff);
  --color-surface-lowest: var(--me-1e1f20,#1e1f20); --color-surface-low: var(--me-282a2c,#282a2c); --color-surface-mid: var(--me-333537,#333537); --color-surface-high: var(--me-37393b,#37393b);
  --color-on-surface: var(--me-e3e3e3,#e3e3e3); --text-primary-color: var(--me-e3e3e3,#e3e3e3); --icon-fill-color: var(--me-e3e3e3,#e3e3e3);
  --color-border-outline: var(--me-8e918f,#8e918f); --color-border-outline-variant: var(--me-444746,#444746);
  --color-gray-80: var(--me-444746,#444746); --color-gray-85: var(--me-333537,#333537); --color-gray-90: var(--me-282a2c,#282a2c); --color-gray-100: var(--me-1e1f20,#1e1f20);
  --island-bg-color: var(--me-333537,#333537); --popup-bg-color: var(--me-333537,#333537); --popup-secondary-bg-color: var(--me-37393b,#37393b); --popup-text-color: var(--me-e3e3e3,#e3e3e3);
  --sidebar-bg-color: var(--me-282a2c,#282a2c); --sidebar-border-color: var(--me-444746,#444746); --dialog-border-color: var(--me-444746,#444746); --default-border-color: var(--me-444746,#444746);
  --default-bg-color: var(--me-282a2c,#282a2c); --overlay-bg-color: rgba(0, 0, 0, .4);
  --input-bg-color: var(--me-1e1f20,#1e1f20); --input-border-color: var(--me-444746,#444746); --input-hover-bg-color: var(--me-333537,#333537); --input-label-color: var(--me-e3e3e3,#e3e3e3);
  --button-hover-bg: rgba(227, 227, 227, .08); --button-active-bg: rgba(227, 227, 227, .12); --button-active-border: var(--me-a8c7fa,#a8c7fa);
  --button-gray-1: var(--me-37393b,#37393b); --button-gray-2: var(--me-333537,#333537); --button-gray-3: var(--me-282a2c,#282a2c);
  --focus-highlight-color: var(--me-a8c7fa,#a8c7fa); --select-highlight-color: var(--me-a8c7fa,#a8c7fa); --link-color: var(--me-a8c7fa,#a8c7fa); --color-selection: #7cacf8;
  --keybinding-color: var(--me-c4c7c5,#c4c7c5); --scrollbar-thumb: var(--me-444746,#444746); --scrollbar-thumb-hover: var(--me-8e918f,#8e918f);
  --color-slider-track: var(--me-444746,#444746); --color-slider-thumb: var(--me-a8c7fa,#a8c7fa);
  --border-radius-md: 8px; --border-radius-lg: 12px;
  --shadow-island: 0 2px 6px 2px rgba(0, 0, 0, .15), 0 1px 2px rgba(0, 0, 0, .3);
  --modal-shadow: 0 4px 8px 3px rgba(0, 0, 0, .15), 0 1px 3px rgba(0, 0, 0, .3);
  --library-dropdown-shadow: var(--shadow-island); --sidebar-shadow: var(--modal-shadow);
  --RadioGroup-choice-color-on: var(--me-062e6f,#062e6f);
  font-family: var(--lc-font);
}
${W} { background: var(--lc-surface); }
${W} .Island { border-radius: 16px; }
${W} .ToolIcon__icon, ${W} .dropdown-menu-button, ${W} .sidebar-trigger, ${W} .help-icon { color: var(--icon-fill-color); }
${W} .ToolIcon_type_radio:checked + .ToolIcon__icon, ${W} .ToolIcon_type_checkbox:checked + .ToolIcon__icon { color: var(--color-on-primary-container); }
${W} .dropdown-menu-button, ${W} .sidebar-trigger { display: inline-flex; align-items: center; justify-content: center; gap: 6px; }
${W} .HintViewer, ${W} .layer-ui__wrapper, ${W} .dropdown-menu-container, ${W} .Stats { font-family: var(--lc-font); }
${W} .dropdown-menu-item, ${W} .dropdown-menu-item-base { font: 400 14px/20px var(--lc-font); }
${W} h1, ${W} h2, ${W} h3, ${W} .Dialog__title { font-family: var(--lc-font-display); }
/* Google (Canvas) style for Excalidraw's own controls, with the Canvas values (canvas.css):
   round icon buttons, accent-container selection, round swatches, outlined round/pill buttons. */
${W} .App-menu__left { border-radius: 16px; }
${W} .App-menu__left h3, ${W} .App-menu__left legend { margin: 0 0 8px; font: 500 12px/16px var(--lc-font-display); letter-spacing: .02em; color: var(--lc-text-muted); }
${W} .buttonList { gap: 4px; }
${W} .buttonList label { display: inline-flex; align-items: center; justify-content: center; width: 36px; height: 36px; padding: 0; border: 0 !important; border-radius: 50% !important;
  background: transparent !important; box-shadow: none !important; color: var(--lc-text); transition: background-color 120ms ease; }
${W} .buttonList label:hover { background: var(--lc-hover) !important; }
${W} .buttonList label.active { background: var(--lc-accent-container) !important; color: var(--lc-on-accent-container); }
${W} .buttonList label svg { width: 20px; height: 20px; }
${W} .color-picker__top-picks { gap: 4px; }
${W} .color-picker-container { gap: 4px; }
${W} .color-picker__button { width: 24px !important; height: 24px !important; border: 0 !important; border-radius: 50% !important; box-shadow: inset 0 0 0 1px rgba(227, 227, 227, .16); }
${W} .color-picker__button:hover { box-shadow: 0 0 0 2px var(--lc-surface-highest), 0 0 0 4px var(--lc-outline); }
${W} .color-picker__button-outline { border-radius: 50% !important; box-shadow: none !important; border: 0 !important; inset: 0 !important; }
${W} .color-picker__button.active .color-picker__button-outline { box-shadow: 0 0 0 2px var(--lc-surface-high), 0 0 0 4px var(--lc-accent) !important; }
${W} .main-menu-trigger, ${W} .help-icon { width: 40px !important; height: 40px !important; padding: 0 !important; border: 0 !important; border-radius: 50% !important;
  background: var(--lc-surface) !important; box-shadow: inset 0 0 0 1px var(--lc-outline) !important; color: var(--lc-text) !important; }
${W} .main-menu-trigger:hover, ${W} .help-icon:hover { background: var(--lc-surface-high) !important; }
${W} .default-sidebar-trigger { height: 40px !important; padding: 0 20px 0 14px !important; border: 1px solid var(--lc-outline) !important; border-radius: 20px !important;
  background: var(--lc-surface) !important; box-shadow: none !important; color: var(--lc-accent) !important; }
${W} .default-sidebar-trigger:hover { background: rgba(168, 199, 250, .08) !important; }
${W} .default-sidebar-trigger .sidebar-trigger__label { font: 500 14px/20px var(--lc-font-display); color: var(--lc-accent); }
${W} .zoom-actions .Stack_horizontal { padding: 2px; border-radius: 20px; background: var(--lc-surface); box-shadow: inset 0 0 0 1px var(--lc-outline); }
${W} .zoom-actions .Stack_horizontal > *, ${W} .zoom-actions .Island { background: transparent !important; box-shadow: none !important; }
${W} .zoom-actions button { height: 36px !important; border: 0 !important; background: transparent !important; box-shadow: none !important; color: var(--lc-text) !important; }
${W} .zoom-in-button, ${W} .zoom-out-button { width: 36px !important; border-radius: 50% !important; }
${W} .reset-zoom-button { border-radius: 18px !important; font: 500 13px/20px var(--lc-font-display) !important; }
${W} .zoom-actions button:hover { background: var(--lc-hover) !important; }
/* Tools come from the Canvas toolbar: hide Excalidraw's (desktop and mobile) and its undo/redo. */
${W} .App-toolbar-container, ${W} .App-toolbar--mobile, ${W} .undo-button-container, ${W} .redo-button-container,
${W} [data-testid="button-undo"], ${W} [data-testid="button-redo"] { display: none !important; }`

let injected = false
/** Adds the Canvas look for Excalidraw to the document once. */
export function applyExcalidrawTheme() {
  if (injected) return
  injected = true
  const style = document.createElement('style')
  style.dataset.lcExcalidrawTheme = ''
  style.textContent = `${COLORS}\n${ICONS}`
  document.head.append(style)
}
