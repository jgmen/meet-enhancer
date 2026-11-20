// Excalidraw in the Canvas look: Meet's Material 3 dark tokens (canvas.css) instead of
// Excalidraw's purple theme, the Canvas font, and Material Symbols instead of its icons.
// Colors and fonts go through Excalidraw's own CSS variables. Icons have no public API: the
// original SVG is hidden and a Material Symbol is painted with a CSS mask on the same button,
// so behavior, tooltips and accessibility stay Excalidraw's.
import help from '@material-symbols/svg-400/rounded/help.svg?raw'
import search from '@material-symbols/svg-400/rounded/search.svg?raw'
import trash from '@material-symbols/svg-400/rounded/delete.svg?raw'
import share from '@material-symbols/svg-400/rounded/ios_share.svg?raw'

const W = ':is(.lc-whiteboard .excalidraw, .excalidraw-modal-container)'
const url = (svg: string) => `url("data:image/svg+xml,${encodeURIComponent(svg)}")`
const paint = (svg: string, extra = '') =>
  `content:"";display:block;width:20px;height:20px;background:currentColor;-webkit-mask:${url(svg)} center/contain no-repeat;mask:${url(svg)} center/contain no-repeat;${extra}`

// Main menu items (CanvasMenu in Whiteboard.tsx).
const MENU: [string, string][] = [
  ['image-export-button', share], ['search-menu-button', search], ['help-menu-item', help], ['clear-canvas-button', trash],
]

const ICONS = MENU.map(([id, svg]) => `${W} [data-testid="${id}"] .dropdown-menu-item__icon svg{display:none}
${W} [data-testid="${id}"] .dropdown-menu-item__icon::after{${paint(svg, 'width:18px;height:18px;')}}`).join('\n')

// Canvas tokens (canvas.css) mapped onto Excalidraw's theme variables.
const COLORS = `${W}, ${W}.theme--dark {
  --ui-font: var(--lc-font);
  --color-primary: var(--lc-accent); --color-primary-darker: var(--lc-on-accent-container); --color-primary-darkest: #d3e3fd;
  --color-primary-hover: var(--lc-on-accent-container); --color-primary-light: var(--lc-accent-container); --color-primary-light-darker: #0b57d0;
  --color-brand-hover: var(--lc-on-accent-container); --color-brand-active: #d3e3fd;
  --color-surface-primary-container: var(--lc-accent-container); --color-on-primary-container: var(--lc-on-accent-container);
  --color-surface-lowest: var(--lc-surface); --color-surface-low: var(--lc-surface); --color-surface-mid: var(--lc-surface-high); --color-surface-high: var(--lc-surface-highest);
  --color-on-surface: var(--lc-text); --text-primary-color: var(--lc-text); --icon-fill-color: var(--lc-text);
  --color-border-outline: var(--lc-outline); --color-border-outline-variant: var(--lc-line);
  --color-gray-80: var(--lc-line); --color-gray-85: var(--lc-surface-high); --color-gray-90: var(--lc-surface); --color-gray-100: var(--lc-surface);
  --island-bg-color: var(--lc-surface-high); --popup-bg-color: var(--lc-menu-surface,var(--lc-surface-highest)); --popup-secondary-bg-color: var(--lc-menu-surface,var(--lc-surface-highest)); --popup-text-color: var(--lc-text);
  --sidebar-bg-color: var(--lc-surface); --sidebar-border-color: var(--lc-line); --dialog-border-color: var(--lc-line); --default-border-color: var(--lc-line);
  --default-bg-color: var(--lc-surface); --overlay-bg-color: rgba(0, 0, 0, .4);
  --input-bg-color: var(--lc-surface); --input-border-color: var(--lc-line); --input-hover-bg-color: var(--lc-surface-high); --input-label-color: var(--lc-text);
  --button-hover-bg: var(--lc-hover); --button-active-bg: var(--lc-pressed); --button-active-border: var(--lc-accent);
  --button-gray-1: var(--lc-surface-highest); --button-gray-2: var(--lc-surface-high); --button-gray-3: var(--lc-surface);
  --focus-highlight-color: var(--lc-accent); --select-highlight-color: var(--lc-accent); --link-color: var(--lc-accent); --color-selection: #7cacf8;
  --keybinding-color: var(--lc-text-muted); --scrollbar-thumb: var(--lc-line); --scrollbar-thumb-hover: var(--lc-outline);
  --color-slider-track: var(--lc-line); --color-slider-thumb: var(--lc-accent);
  --border-radius-md: 8px; --border-radius-lg: 12px;
  --shadow-island: var(--lc-shadow);
  --modal-shadow: 0 4px 8px 3px rgba(0, 0, 0, .15), 0 1px 3px rgba(0, 0, 0, .3);
  --library-dropdown-shadow: var(--shadow-island); --sidebar-shadow: var(--modal-shadow);
  --RadioGroup-choice-color-on: var(--lc-on-accent);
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
/* Tools come from the Canvas toolbar: hide Excalidraw's (desktop and mobile) and its undo/redo. */
${W} .App-toolbar-container, ${W} .App-toolbar--mobile, ${W} .undo-button-container, ${W} .redo-button-container,
${W} [data-testid="button-undo"], ${W} [data-testid="button-redo"] { display: none !important; }`

// Engine chrome is represented in the Canvas header. Keep it mounted for native
// history/zoom actions, shortcuts and the confirmation flows in CanvasMenu.
const UNIFIED = `
${W} .zoom-actions, ${W} .help-icon, ${W} .default-sidebar-trigger, ${W} .main-menu-trigger { display:none!important; }
${W} .dropdown-menu {
  position:fixed!important; left:var(--lc-board-menu-left,8px)!important; top:var(--lc-board-menu-top,56px)!important;
  width:280px; max-width:calc(100vw - 16px); max-height:calc(100vh - var(--lc-board-menu-top,56px) - 8px); overflow:auto; z-index:1000;
}
${W} .dropdown-menu-container, ${W} .context-menu {
  background:var(--lc-menu-surface,var(--lc-surface-highest)); color:var(--lc-text);
  border:1px solid var(--lc-line); border-radius:8px; box-shadow:var(--lc-shadow); padding:4px;
}
${W} .context-menu-item, ${W} .dropdown-menu-item { min-height:40px; padding:8px 12px; border-radius:4px; font:400 14px/20px var(--lc-font); }
${W} .context-menu-item:hover, ${W} .context-menu-item:focus-visible, ${W} .dropdown-menu-item:hover {
  background:var(--lc-hover); color:var(--lc-text); outline:none;
}
${W} .context-menu-item.dangerous .context-menu-item__label { color:var(--lc-error); }
${W} .context-menu-item-separator { border:0; border-top:1px solid var(--lc-line); margin:4px 0; }
${W} .dropdown-menu-item__shortcut, ${W} .context-menu-item__shortcut { color:var(--lc-text-muted); opacity:1; }
`

let injected = false
/** Adds the Canvas look for Excalidraw to the document once. */
export function applyExcalidrawTheme() {
  if (injected) return
  injected = true
  const style = document.createElement('style')
  style.dataset.lcExcalidrawTheme = ''
  style.textContent = `${COLORS}\n${ICONS}\n${UNIFIED}`
  document.head.append(style)
}
