/* Map of Meet's interface: every surface Meet shows (side panels, dialogs, trays, menus) and the fixed
   regions around them, with one common way to find, open and close each. Measured in a real call on
   2026-11-10 (Meet build boq-rtc.MeetingsDesktopUi, Chromium 156, English UI); see
   meet-research/map/README.md. Other extension code can treat any of them as "a window of ours"
   through this interface; MeetMap.check() reports parts that disappeared and parts Meet added.

   Prefer identifiers that do not depend on the UI language: data-panel-id, data-shell-id, Material
   icon names. Labels are English (with Portuguese where the extension already used it) and only used
   when Meet offers nothing else. */
(() => {
  'use strict';
  const visible = (e) => { if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 2 && r.height > 2 && r.right > 0 && r.x < innerWidth && getComputedStyle(e).visibility !== 'hidden' && !e.closest('[aria-hidden="true"]'); };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const text = (e) => (e?.getAttribute('aria-label') || e?.innerText || '').trim().replace(/\s+/g, ' ');

  // ---- Meet's vocabulary. Every selector of Meet's own elements the extension uses lives here; the
  // other files take it from MeetMap instead of keeping copies, so a Meet change is fixed once.
  const ATTR = { panelId: 'data-panel-id', shellId: 'data-shell-id', tile: 'data-layout' };
  const PANEL = { people: '1', chat: '2', details: '5', tools: '10', effects: '17', timer: '43' };
  const SHELL_ID = { right: '1', left: '2' };
  const ids = (prefix, list) => list.length ? list.map((id) => `${prefix}[${ATTR.panelId}="${id}"]`).join(',') : `${prefix}[${ATTR.panelId}]`;
  const SEL = {
    leave: 'button[jsname="CQylAd"],button[aria-label="Leave call"],button[aria-label="Sair da chamada"],button[aria-label="Sair da ligação"]',
    main: 'main,[role="main"]',
    tile: `[${ATTR.tile}]`,
    tileIdentity: '[data-participant-id],[data-tile-media-id]',
    // A participant's tile (camera or presentation; both carry the same participant id).
    participant: '[data-participant-id]',
    // The voice indicator in a tile: its class changes with the person's voice level, several
    // times a second while they speak, and stays put while they are silent (measured 2026-11-20).
    speaking: '[jsname="QgSmzd"]',
    // Icons only this computer's own tile has (Reframe, Backgrounds and effects): Material icon
    // names, the same in every language.
    selfTileIcons: ['frame_person', 'visual_effects'],
    // Icons only a presentation's tile has (its sound, and the note on the presenter's own one);
    // a person's tile has a microphone instead (measured 2026-12-18).
    presentationTileIcons: ['volume_up', 'volume_off', 'present_to_all'],
    // The menu a tile has, except this computer's own presentation (present_to_all does not tell it:
    // someone else's shows it too for a moment).
    tileMenuIcon: 'more_vert',
    // The participant's name inside a tile (the first one with text; measured 2026-11-22). Meet's
    // icons are .notranslate too (<i class="google-symbols notranslate">keep_outline</i>, the pin,
    // comes before the name once there are several people), so icons are left out.
    participantName: '.notranslate:not(i):not([aria-hidden="true"])',
    region: '[role="region"]',
    nav: 'nav,[role="navigation"]',
    aside: 'aside',
    heading: '[role="heading"]',
    chatByLabel: 'button[aria-label="Chat with everyone"],button[aria-label="Conversar com todos"]',
    // The chat's message box and its send button (Meet keeps the panel in the page once opened).
    chatInput: 'textarea[jsname="YPqjbf"],textarea[aria-label="Send a message"],textarea[aria-label="Enviar uma mensagem"]',
    chatSend: 'button[jsname="SoqoBf"],button[aria-label="Send a message"],button[aria-label="Enviar uma mensagem"]',
    chatMessageAction: 'button[data-message-id]',
    panelClose: 'button[aria-label="Close"],button[aria-label="Fechar"]',
    // The share control becomes a menu while a presentation is active. Meet can also show
    // a separate control in the header, as it does on the presenter's screen. While someone else
    // presents, the share control is a plain button labelled "<name> está apresentando" (measured
    // 2026-11-27; the English "<name> is presenting" follows Meet's wording, not measured).
    activePresentation: [
      'button[jsname="hNGZQc"][aria-haspopup="menu"]',
      'button[jsname="hNGZQc"][aria-label$=" está apresentando" i]',
      'button[jsname="hNGZQc"][aria-label$=" is presenting" i]',
      'button[aria-label="Stop presenting" i]',
      'button[aria-label="Parar apresentação" i]',
      'button[aria-label$=" (Presenting)" i]',
      'button[aria-label$=", apresentando)" i]',
    ].join(','),
    callOptionsButton: 'button[jsname="NakZHc"][aria-haspopup="menu"],button[aria-label="More options"],button[aria-label="Mais opções"]',
    callOptionsMenu: 'ul[role="menu"]',
    menuItem: '[role^="menuitem"]',
    disabled: ':disabled,[aria-disabled="true"]',
    // Panel buttons and panel contents, all of them or the given ids: panelButton(2, 10).
    panelButton: (...list) => ids('button', list),
    panelContent: (...list) => ids('div', list),
    shell: (side) => side ? `aside[${ATTR.shellId}="${SHELL_ID[side]}"]` : `aside[${ATTR.shellId}]`,
    // Captions (measured 2026-11-22, pt-BR UI). The toolbar button opens a tray with "Turn on
    // captions"; while they are on the button is aria-pressed="true". The captions are a region in a
    // scrolling area Meet reserves under the stage; each speaker block in it holds the avatar <img>,
    // the name (the first <span>) and the text (its last child). Meet's size and color choices are
    // classes on the block, so the computed style of a block is what Meet shows.
    captionsButton: 'button[aria-label="Captions and translation"],button[aria-label="Legendas e tradução"],button:is([aria-label^="Turn on captions"],[aria-label^="Turn off captions"],[aria-label^="Ativar legendas"],[aria-label^="Desativar legendas"]):not([role="dialog"] *)',
    captionsTray: '[role="dialog"][aria-label="Captions and translation"],[role="dialog"][aria-label="Legendas e tradução"]',
    captionsRegion: '[role="region"][jscontroller="KPn5nb"],[role="region"][aria-label="Captions"],[role="region"][aria-label="Legendas"]',
    // Menus, trays and dialogs Meet opens over the call (its side panels are left out by popups()).
    popup: '[role="dialog"],[role="menu"],[role="listbox"]',
  };
  // Meet's two side-panel shells inside #ME4pNd. Closed: class "qdulke" (a transform off-screen).
  const SHELLS = { right: SEL.shell('right'), left: SEL.shell('left') };
  // Lookups shared by the extension (no visibility filter unless the name says so).
  const leave = () => [...document.querySelectorAll(SEL.leave)].find(visible) || null;
  // In the call, even while one of Meet's dialogs is open over it: Meet then marks everything behind
  // the dialog aria-hidden, so leave() finds nothing although the person never left.
  const inCall = () => [...document.querySelectorAll(SEL.leave)].some((e) => {
    const r = e.getBoundingClientRect();
    return r.width > 2 && r.height > 2 && getComputedStyle(e).visibility !== 'hidden';
  });
  const stage = () => [...document.querySelectorAll(SEL.main)].find((e) => e.querySelector(SEL.tile)) || null;
  // A participant can have both camera and presentation tiles. Never deduplicate by name
  // or participant alone; the media id distinguishes those two surfaces.
  function tileMediaKey(tile) {
    const owner = tile.closest(SEL.tileIdentity) || tile.querySelector(SEL.tileIdentity);
    const media = owner?.getAttribute('data-tile-media-id');
    return media ? JSON.stringify([owner.getAttribute('data-participant-id'), media]) : null;
  }
  const panelButtonOf = (id) => document.querySelector(SEL.panelButton(id));
  const panelContentOf = (id) => document.querySelector(SEL.panelContent(id));
  const panelIdOf = (e) => e?.getAttribute(ATTR.panelId) ?? null;
  // Meeting tools' button when Meet allows it (it can be present but disabled).
  const toolsButton = () => { const b = panelButtonOf(PANEL.tools); return b && !b.disabled && b.getAttribute('aria-disabled') !== 'true' ? b : null; };

  function meetingToolsPlacement(panel) {
    const heading = panel.querySelector('h1,h2,h3,[role="heading"]');
    const buttons = [...panel.querySelectorAll('button,[role="button"]')];
    const close = panel.querySelector(SEL.panelClose) || buttons.find((b) => b.textContent.trim() === 'close');
    if (!heading || !close) return null;

    const firstTool = panel.querySelector('[role="tablist"],[role="tab"]') ||
      buttons.find((b) => /^(Tools|Add-ons|Ferramentas|Complementos)$|^(Timer|Cronômetro|Temporizador)\b/i.test(text(b)));
    const follows = (node, other) => Boolean(other.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING);

    let container = panel;
    if (firstTool) {
      // The header and tabs may share a wrapper even when the tab content sits outside it.
      for (let parent = firstTool.parentElement; parent !== panel; parent = parent.parentElement) {
        if (parent !== heading && parent !== close && parent.contains(heading) && parent.contains(close)) {
          container = parent;
          break;
        }
      }
    } else {
      // Keep the recorder under the header while the native body is still loading.
      let header = close;
      while (header.parentElement !== panel && !header.contains(heading)) header = header.parentElement;
      if (header.contains(heading)) return { after: header, collapsible: false };
    }

    let titleBranch = heading, closeBranch = close;
    while (titleBranch.parentElement !== container) titleBranch = titleBranch.parentElement;
    while (closeBranch.parentElement !== container) closeBranch = closeBranch.parentElement;
    const after = follows(closeBranch, titleBranch) ? closeBranch : titleBranch;
    return { after, collapsible: Boolean(firstTool && !after.contains(firstTool) && follows(firstTool, after)) };
  }

  // Every panel id registered in Meet's code (its side-panel registry), with the panel it belongs to
  // ("group": Back goes there) and where it opens. Titles only where seen in a call.
  const PANEL_IDS = {
    1: { title: 'People', group: 23 }, 2: { title: 'In-call messages' }, 5: { title: 'Meeting details' }, 7: { group: 10, tool: true },
    8: { group: 10, tool: true }, 10: { title: 'Meeting tools' }, 11: { tool: true }, 16: { note: 'icon lock_person (host controls)' },
    17: { title: 'Backgrounds and effects' }, 19: {}, 20: {}, 21: {}, 23: {}, 24: {}, 25: { group: 23 }, 26: { group: 24 }, 29: { group: 23, tool: true },
    30: { group: 23, tool: true }, 31: { tool: true }, 33: { tool: true }, 34: { tool: true }, 37: { group: 5 }, 38: { group: 10 }, 39: { group: 17 },
    41: { side: 'left', note: 'the only panel Meet opens in its left shell' }, 42: { group: 23 }, 43: { title: 'Timer', tool: true }, 44: { group: 23 },
    45: { group: 23 }, 46: { group: 23 }, 47: {}, 50: { group: 23 }, 51: { group: 23 }, 52: { group: 23 }, 54: { group: 23 }, 55: { group: 23 }, 57: { group: 23 },
    58: { group: 57 }, 59: { tool: true }, 60: { group: 10 }, 61: { group: 23 }, 62: {}, 63: { group: 23 }, 65: { group: 23 }, 66: {}, 67: { group: 23 },
    70: { tool: true }, 71: { tool: true }, 72: { group: 10 }, 73: {}, 74: {}, 75: { group: 74 }, 76: {},
  };

  // Fixed parts of the call screen.
  const REGIONS = {
    stage,
    tiles: () => [...document.querySelectorAll(SEL.tile)].filter(visible),
    controls: () => leave()?.closest(SEL.region) || null,
    panelNav: () => document.querySelector(`${SEL.panelButton(PANEL.chat, PANEL.tools)},${SEL.chatByLabel}`)?.closest(SEL.nav) || null,
    featureBar: () => document.querySelector('[jsname="ocqpFe"]')?.closest(SEL.region) || null,
    rightShell: () => document.querySelector(SHELLS.right),
    leftShell: () => document.querySelector(SHELLS.left),
  };

  // Meet's menus, trays and dialogs open now over the call: what the extension's own layers (windows,
  // captions) must not cover. Side panels are not popups.
  const popups = () => [...document.querySelectorAll(SEL.popup)].filter((e) => visible(e) && !e.closest(`${SEL.aside},${SEL.panelContent()}`) && e.getBoundingClientRect().height < innerHeight * 0.8);

  // Meet's captions: on or off, the region and its speaker blocks, the tray.
  const captions = {
    button: () => [...document.querySelectorAll(SEL.captionsButton)].find(visible) || document.querySelector(SEL.captionsButton),
    on: () => captions.button()?.getAttribute('aria-pressed') === 'true',
    region: () => document.querySelector(SEL.captionsRegion),
    blocks: (region = captions.region()) => region ? [...region.children].filter((b) => b.querySelector('img')) : [],
    tray: () => [...document.querySelectorAll(SEL.captionsTray)].find(visible) || null,
  };

  const panelButton = panelButtonOf;
  const peopleButton = () => [...document.querySelectorAll('[jsname="ocqpFe"]')].find((b) => /^\d+$/.test((b.innerText || '').trim()));
  const peopleCount = () => Number((peopleButton()?.innerText || '').trim()) || null;
  // Meet gives every presentation a participant id of its own, a new one each time someone shares.
  // The ids of the presentations on screen now, from their tiles.
  function presentations() {
    const ids = new Set();
    for (const tile of document.querySelectorAll(SEL.participant)) {
      if (tile.getAttribute('role') === 'listitem') continue; // a People panel row
      if ([...tile.querySelectorAll('i')].some((i) => SEL.presentationTileIcons.includes(i.textContent.trim()))) ids.add(tile.getAttribute('data-participant-id'));
    }
    return ids;
  }
  // Meet's badge also counts the presentation as a separate entry. See S08 in meet-research. The tile
  // tells first: the share button can take 3 s more than the badge to change (measured 2026-12-18 on
  // an encrypted call), long enough to take the presentation for a person without Meet Enhancer.
  function callPeopleCount() {
    const total = peopleCount();
    if (!total) return null;
    const presenting = [...document.querySelectorAll(SEL.activePresentation)].some(visible);
    return Math.max(1, total - Math.max(presentations().size, Number(presenting)));
  }
  const geminiButton = () => [...document.querySelectorAll('[jsname="ocqpFe"]')].find((b) => /pen_spark/.test(b.innerText || ''));
  // The screen before joining ("Ready to join?"): its heading, its join button and the column with
  // both (Meet's own classes change, so it is found by its texts). Null in a call or elsewhere.
  const JOIN = /^(Join now|Ask to join|Participar agora|Pedir para participar|Switch here|Mudar para cá|Mudar para este dispositivo|Join here too|Participar aqui também)$/;
  const READY = /^(Ready to join\?|Pronto para participar\?|Get ready|Prepare-se)$/;
  function prejoin() {
    if (leave()) return null;
    const join = [...document.querySelectorAll('button')].find((b) => JOIN.test((b.textContent || '').trim()) && visible(b));
    if (!join) return null;
    const heading = [...document.querySelectorAll('h1,h2,[role="heading"],div[jsname]')].find((d) => READY.test((d.textContent || '').trim()) && visible(d));
    let column = join.parentElement;
    if (heading) while (column && !column.contains(heading)) column = column.parentElement;
    return { join, heading: heading || null, column: column && column !== document.body ? column : join.parentElement };
  }
  // Buttons only: Meet repeats some labels on the caption under the button (a <span aria-label>).
  async function hoverTile() {
    const tile = [...document.querySelectorAll(SEL.tile)].filter(visible).find((t) => t.querySelector('button[aria-label^="More options for "]'));
    if (!tile) return;
    const r = tile.getBoundingClientRect(), at = { bubbles: true, composed: true, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 };
    for (const type of ['pointerover', 'pointerenter', 'mouseover', 'mouseenter', 'pointermove', 'mousemove']) tile.dispatchEvent(new (type.startsWith('pointer') ? PointerEvent : MouseEvent)(type, at));
    await until(() => SURFACES.tileMenu.opener(), 800);
  }
  const byLabel = (labels, root = document) => [...root.querySelectorAll(labels.map((l) => `button[aria-label="${l}"],[role="button"][aria-label="${l}"]`).join(','))].find(visible) || null;
  const callOptionsButton = () => [...document.querySelectorAll(SEL.callOptionsButton)].find(visible) || null;
  const menuItem = (menu, name) => [...(menu?.querySelectorAll(SEL.menuItem) || [])].find((i) => visible(i) && text(i).includes(name)) || null;
  function unavailableRecordingOption() {
    const opener = callOptionsButton();
    if (opener?.getAttribute('aria-expanded') !== 'true') return null;
    for (const menu of document.querySelectorAll(SEL.callOptionsMenu)) {
      if (!visible(menu)) continue;
      const row = [...menu.querySelectorAll(SEL.menuItem)].find((item) =>
        item.matches(SEL.disabled) && [...item.querySelectorAll('[aria-hidden="true"]')]
          .some((icon) => icon.textContent.trim() === 'radio_button_checked'));
      if (row) return { menu, row, opener };
    }
    return null;
  }
  // A tool Meet lists as unavailable in Meeting tools (2026-11-10: a disabled button whose text is
  // the tool's name, then its description, e.g. "Polls Send polls to the audience"). A leading
  // Material icon name is allowed for tools that render one as text.
  // Titles of Meet's tools rows (the row's title line, without the icon ligature or description).
  const TOOL_NAMES = {
    record: /^(?:Record|Gravar|Grabar|Enregistrer|Aufzeichnen)$/i,
    transcribe: /^(?:Transcribe|Transcrever|Transcribir|Transcrire|Transkribieren)$/i,
    polls: /^(?:Polls|Enquetes|Encuestas|Sondages|Umfragen)$/i,
    qa: /^(?:Q&A|Perg e Resp|Perguntas e respostas|Preguntas y respuestas|Questions-réponses)$/i,
  };
  // The rows of Meet's Tools tab, in order, enabled or not (premium/unavailable ones are disabled).
  // A row is a button with a title and a description, so tabs, Close and links are left out. Read
  // with textContent: the rows may sit in a hidden subtree, where innerText has no line structure.
  // Measured 2026-11-23: <div role="button"> > <i class="google-symbols">timer</i>, title, description,
  // <i>chevron_right</i>.
  function toolRows(panel) {
    if (!panel) return [];
    const tab = panel.querySelector('[role="tab"]');
    const tabPanel = tab?.getAttribute('aria-controls');
    const scope = (tabPanel && panel.querySelector(`#${CSS.escape(tabPanel)}`)) || panel;
    const rows = [];
    for (const button of scope.querySelectorAll('button,[role="button"]')) {
      if (button.matches(`[role="tab"],${SEL.panelClose}`) || button.closest('[role="tablist"]')) continue;
      const leaves = [...button.querySelectorAll('*')].filter((e) => !e.children.length && !e.closest('svg') && e.textContent.trim());
      // Meet's icon font writes the icon as a ligature word ("timer") before the title.
      const glyph = leaves.length > 2 && /^[a-z0-9_]+$/.test(leaves[0].textContent.trim()) ? leaves.shift() : null;
      if (leaves.length < 2) continue;
      rows.push({ button, title: leaves[0].textContent.trim(), subtitle: leaves[1].textContent.trim(), disabled: button.matches(SEL.disabled),
        glyph, svg: button.querySelector('svg'), img: button.querySelector('img') });
    }
    return rows;
  }
  // Tools Meet offers in this call (e.g. Timer).
  const availableTools = (panel) => toolRows(panel).filter((row) => !row.disabled);
  // Meet's own row for one of TOOL_NAMES, enabled or not.
  const nativeTool = (panel, tool) => toolRows(panel).find((row) => TOOL_NAMES[tool].test(row.title)) || null;
  const openPanel = (id) => [...document.querySelectorAll(SEL.panelContent(id))].find((p) => visible(p) && !p.classList.contains('qdulke')) || null;
  const visibleDialog = (test) => [...document.querySelectorAll('[role="dialog"],[role="alertdialog"],[role="menu"]')].find((d) => visible(d) && test(d)) || null;

  // A surface: kind (panel | dialog | tray | menu | popover), where it lives, how to reach it.
  //   find(): the open element or null   open(): resolves with it   close(): resolves when gone
  // open/close click Meet's own controls. Meet ignores a panel opened within ~500 ms of the previous
  // one, so panel steps wait for that. `unsafe`: do not open from automation (reason given).
  const SURFACES = {
    people: { kind: 'panel', panelId: '1', side: 'right', opener: peopleButton, title: 'People' },
    chat: { kind: 'panel', panelId: '2', side: 'right', opener: () => panelButton(2), title: 'In-call messages' },
    meetingDetails: { kind: 'panel', panelId: '5', side: 'right', opener: () => panelButton(5), title: 'Meeting details' },
    meetingTools: { kind: 'panel', panelId: '10', side: 'right', opener: () => panelButton(10), title: 'Meeting tools',
      tools: ['Timer', 'Record', 'Transcribe', 'Live streaming', 'Breakout rooms', 'Polls', 'Q&A'] },
    effects: { kind: 'panel', panelId: '17', side: 'right', via: { menu: 'Backgrounds and effects' }, title: 'Backgrounds and effects' },
    timer: { kind: 'panel', panelId: '43', side: 'right', via: { tool: 'Timer' }, title: 'Timer' },
    moreOptions: { kind: 'menu', label: 'Call options', opener: callOptionsButton,
      items: ['Recording', 'Adjust view', 'Full screen', 'picture-in-picture', 'Backgrounds and effects', 'Report a problem', 'Report abuse', 'Troubleshooting & help', 'Settings'] },
    // A participant's tile menu. Its button only shows while the pointer is over the tile: prepare() hovers it.
    tileMenu: { kind: 'menu', labelPrefix: 'More options for ', optional: true, prepare: hoverTile, opener: () => [...document.querySelectorAll('button[aria-label^="More options for "]')].find(visible) || null },
    settings: { kind: 'dialog', label: 'Settings', via: { menu: 'Settings' } },
    adjustView: { kind: 'dialog', title: 'Adjust view', via: { menu: 'Adjust view' } },
    troubleshooting: { kind: 'dialog', label: 'Troubleshooting & help', via: { menu: 'Troubleshooting' } },
    reportProblem: { kind: 'dialog', title: 'Feedback', via: { menu: 'Report a problem' }, unsafe: 'dismissing it leaves Google\'s feedback iframe over the whole page, swallowing clicks' },
    audioSettings: { kind: 'tray', label: 'Audio settings', opener: () => byLabel(['Audio settings', 'Configurações de áudio']) },
    videoSettings: { kind: 'tray', label: 'Video settings', opener: () => byLabel(['Video settings', 'Configurações de vídeo']) },
    reactions: { kind: 'tray', label: 'Send a reaction', opener: () => byLabel(['Send a reaction', 'Enviar uma reação']) },
    captions: { kind: 'tray', label: 'Captions and translation', opener: () => byLabel(['Captions and translation', 'Legendas e tradução']) },
    // Meet only opens this on a real pointer click (synthetic events are ignored); find() still sees it.
    geminiNotes: { kind: 'popover', label: 'More information about Smart Notes.', opener: geminiButton, optional: true, needsRealClick: true },
  };

  function find(name) {
    const s = SURFACES[name];
    if (!s) throw new Error(`Unknown Meet surface: ${name}`);
    if (s.kind === 'panel') return openPanel(s.panelId);
    return visibleDialog((d) => {
      const label = d.getAttribute('aria-label') || '', heading = d.querySelector('h1,h2,h3,[role="heading"]')?.textContent.trim() || '';
      return (s.label && label === s.label) || (s.labelPrefix && label.startsWith(s.labelPrefix)) || (s.title && heading === s.title);
    });
  }
  async function until(fn, ms = 2500) { const end = performance.now() + ms; for (;;) { const v = fn(); if (v || performance.now() > end) return v || null; await sleep(80); } }
  let lastPanelPress = 0;
  async function press(button) {
    if (!button) throw new Error('control not found');
    const wait = 650 - (performance.now() - lastPanelPress); if (wait > 0) await sleep(wait);
    button.click(); lastPanelPress = performance.now();
  }
  async function open(name) {
    const s = SURFACES[name];
    if (find(name)) return find(name);
    if (s.needsRealClick) throw new Error(`${name} only opens on a real pointer click`);
    await s.prepare?.();
    if (s.via?.menu) {
      await press(SURFACES.moreOptions.opener());
      const item = await until(() => menuItem(find('moreOptions'), s.via.menu), 1500);
      if (!item) throw new Error(`menu item "${s.via.menu}" not found`);
      item.click();
    } else if (s.via?.tool) {
      const tools = await open('meetingTools');
      const item = await until(() => {
        tools.querySelector('#meet-enhancer-record-tool')?.shadowRoot?.querySelector('button[aria-expanded="false"]:not([hidden])')?.click();
        return [...tools.querySelectorAll('button,[role="button"]')].find((b) => visible(b) && text(b).startsWith(s.via.tool));
      }, 1500);
      if (!item) throw new Error(`tool "${s.via.tool}" not found`);
      if (item.disabled || item.getAttribute('aria-disabled') === 'true') throw new Error(`tool "${s.via.tool}" is unavailable in this meeting`);
      await press(item);
    } else await press(s.opener?.());
    const el = await until(() => find(name));
    if (!el) throw new Error(`${name} did not open`);
    return el;
  }
  async function close(name) {
    const s = SURFACES[name], el = find(name);
    if (!el) return;
    if (s.kind === 'panel') {
      // The panel's own Close (icon "close"); Escape would go Back for panels opened from another one.
      const button = [...el.querySelectorAll('button,[role="button"]')].find((b) => visible(b) && (/^(Close|Fechar)$/.test(b.getAttribute('aria-label') || '') || (b.innerText || '').trim() === 'close'));
      await press(button || s.opener?.());
    } else {
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true, composed: true }));
      if (s.kind !== 'menu' && await until(() => !find(name), 600) === null) {
        const button = [...el.querySelectorAll('button,[role="button"]')].find((b) => visible(b) && /^(Close|Close dialog|Fechar)$/.test(b.getAttribute('aria-label') || ''));
        if (button) button.click(); else s.opener?.()?.click();
      }
    }
    await until(() => !find(name));
  }
  const surface = (name) => ({ name, ...SURFACES[name], find: () => find(name), isOpen: () => !!find(name), open: () => open(name), close: () => close(name) });

  // Passive check, no clicks: required parts present, and anything Meet added that the map lacks.
  // Meet's live dark palette (Material 3 variables on its side-panel shell), for our windows to match.
  // Null outside a call or if Meet stops exposing them; callers keep their measured defaults then.
  const THEME_VARS = { surface: 'surface-container', raised: 'surface-container-high', onSurface: 'on-surface', muted: 'on-surface-variant', outline: 'outline-variant', accent: 'primary' };
  const THEME_TOKENS = ['primary','on-primary','secondary-container','on-secondary-container','surface','surface-container','surface-container-high',
    'on-surface','on-surface-variant','outline','outline-variant','error','on-error','error-container','on-error-container'];
  function theme() {
    const shell = document.querySelector(SHELLS.right) || document.querySelector(SHELLS.left);
    if (!shell) return null;
    const s = getComputedStyle(shell), out = {};
    for (const [key, name] of Object.entries(THEME_VARS)) { const v = s.getPropertyValue(`--gm3-sys-color-${name}`).trim(); if (!v) return null; out[key] = v; }
    // The shell's own GM3 tokens, for windows outside it: Meet's <body> keeps the light ones in a call.
    out.tokens = {};
    for (const name of THEME_TOKENS) { const v = s.getPropertyValue(`--gm3-sys-color-${name}`).trim(); if (v) out.tokens[`--gm3-sys-color-${name}`] = v; }
    return out;
  }
  // Default width of Meet's side panels (chat, People, ...): Meet's :root --panel-width, 360 px when
  // measured. Read from the root: the extension overrides it on the panels it resizes. Our docked
  // windows never get narrower than that.
  function panelWidth() {
    const v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--panel-width'));
    return Number.isFinite(v) && v >= 200 ? v : 360;
  }
  // How many cards Meet's chat shows above its conversation: 2 for a host ("Let participants send
  // messages" switch + the continuous-chat card), 1 otherwise; null before the chat was ever opened.
  // Meet keeps the panel in the page once opened, hidden, so this works with the chat closed.
  function chatCards() {
    const chat = panelContentOf(PANEL.chat);
    if (!chat) return null;
    return chat.querySelector('button[role="switch"]') ? 2 : 1;
  }
  // Names shown in the popup's Meet compatibility.
  const NAMES = { stage: 'Video area', tiles: 'Video tiles', controls: 'Call controls bar', panelNav: 'Panel buttons bar', featureBar: 'Top-right buttons',
    rightShell: 'Right side panel', leftShell: 'Left side panel', people: 'People', chat: 'Chat', meetingDetails: 'Meeting details', meetingTools: 'Meeting tools',
    moreOptions: 'More options', audioSettings: 'Audio settings', videoSettings: 'Video settings', reactions: 'Reactions', captions: 'Captions', geminiNotes: 'Gemini notes', tileMenu: 'Tile menu' };
  function check() {
    const results = [], add = (id, label, ok, detail, needed = true) => results.push({ id, label, status: ok ? 'ok' : needed ? 'fail' : 'skip', detail });
    const inCall = !!REGIONS.controls();
    if (!inCall) return { inCall, results, unknown: [] };
    for (const [id, get] of Object.entries(REGIONS)) { const v = get(); add(`region:${id}`, NAMES[id] || id, Array.isArray(v) ? v.length > 0 : !!v, 'meet-map.js REGIONS'); }
    for (const [id, s] of Object.entries(SURFACES)) if (s.opener && !s.via) add(`opener:${id}`, `${NAMES[id] || id} button`, !!s.opener(), `meet-map.js SURFACES.${id}`, !s.optional);
    for (const [id, s] of Object.entries(SURFACES)) if (find(id) && s.side) add(`side:${id}`, `${NAMES[id] || id} in the ${s.side} side panel`, !!find(id).closest(SHELLS[s.side]), 'meet-map.js SHELLS');
    // Unknown: panel ids or panel buttons Meet shows that are not in the map (a new Meet panel).
    const unknown = [];
    for (const e of document.querySelectorAll(`[${ATTR.panelId}]`)) { const id = e.getAttribute(ATTR.panelId); if (!(id in PANEL_IDS) && !unknown.some((u) => u.id === id)) unknown.push({ id, element: e.tagName.toLowerCase(), label: text(e).slice(0, 60) }); }
    for (const a of document.querySelectorAll(SEL.shell())) if (!Object.values(SHELL_ID).includes(a.getAttribute(ATTR.shellId))) unknown.push({ shell: a.getAttribute(ATTR.shellId) });
    add('unknown', unknown.length ? `New in Meet, not in the map: ${unknown.map((u) => u.id ?? `shell ${u.shell}`).join(', ')}` : 'Nothing new that the map lacks', unknown.length === 0, unknown.length ? JSON.stringify(unknown) : 'meet-map.js PANEL_IDS', false);
    return { inCall, results, unknown };
  }

  globalThis.MeetMap = { ATTR, PANEL, SHELL_ID, SEL, SHELLS, PANEL_IDS, REGIONS, SURFACES, leave, inCall, prejoin, peopleCount, callPeopleCount, presentations, stage, tileMediaKey, captions, popups, panelButton: panelButtonOf, panelContent: panelContentOf, panelId: panelIdOf, toolsButton, meetingToolsPlacement, availableTools, nativeTool, unavailableRecordingOption, visible, theme, chatCards, panelWidth, surface, names: () => Object.keys(SURFACES), find, open, close, check };
})();
