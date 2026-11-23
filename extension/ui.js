/* Window controller: MeetWindow instances placed in Meet (docked in the native
   drawer, floating or expanded over the stage), with lifecycle and launcher.
   Extension messaging stays in content.js and comes in through options.

   Several windows can coexist. Meet has one native drawer (right), we add one on the
   left, and there is one stage; each has a single owner: a window that takes a drawer
   moves the previous owner to floating; a window that takes the stage returns the
   previous one to its prior mode. The left drawer stays open next to Meet's panels.

   Lifecycle: "closed" -> open() -> "open" -> minimize() -> "minimized" -> open() ...
   minimize keeps mode and geometry; close() also resets them to the initial options.
   Every transition, whatever triggers it, emits an event (see `on`). */
(() => {
  'use strict';
  const DEFAULT_ID = 'meet-enhancer-support-launcher';
  const MODES = ['docked','docked-left','floating','stage'];
  const shared = { windows:new Set(), sidebar:null, presentation:null, dock:null, leftDock:null, stage:null, toolbar:null, z:0, count:0 };
  // Meet's own elements come from meet-map.js (MeetMap), the one place that names them.
  const SEL = MeetMap.SEL;
  /**
   * @param {object} [options]
   * @param {string} [options.id] Shadow host id (unique per window; generated when omitted).
   * @param {string} [options.label] Accessible name, also used by the Meet toolbar entries.
   * @param {string} [options.title] Text shown in the title bar.
   * @param {Node} [options.content] Initial body content.
   * @param {'docked'|'docked-left'|'floating'|'stage'} [options.mode] Initial mode (default 'docked'); close() returns to it.
   * @param {number} [options.width] Floating width (default 340).
   * @param {number} [options.height] Floating height (default 500).
   * @param {boolean} [options.launcher] Show the floating launcher button for this window.
   * @param {string} [options.iconPath] SVG path for the launcher and Meet toolbar entry (Material Symbols by default).
   * @param {string} [options.iconViewBox] viewBox for iconPath (default '0 -960 960 960', Material Symbols).
   * @param {boolean} [options.toolbar] Meet toolbar entries toggle this window (first one wins).
   * @param {() => void} [options.onBack] Shows a back arrow (like Meet's own tools) that runs this.
   * @param {string} [options.backLabel] Accessible name of that arrow.
   * @param {() => void} [options.onOpenNative] Adds "Open in browser side panel" to the menu.
   * @param {() => boolean} [options.isValid] Checked on every layout pass; false destroys the window.
   * @param {() => void} [options.onDestroy]
   */
  function create({ id, label = 'Window', title = '', content = null, mode = 'docked', width, height, launcher = false, toolbar = false, iconPath = null, iconViewBox = '0 -960 960 960', onOpenNative, onBack, backLabel, isValid, onDestroy } = {}) {
    if (!MODES.includes(mode)) throw new TypeError(`Unknown window mode: ${mode}`);
    id ??= [...shared.windows].some(w => w.id === DEFAULT_ID) ? `meet-enhancer-window-${shared.count + 1}` : DEFAULT_ID;
    const cascade = 32 * (shared.count++ % 8);
    const initialRect = {x:80 + cascade, y:96 + cascade, width:width ?? 340, height:height ?? 500};
    for (const previous of document.querySelectorAll(`#${CSS.escape(id)}`)) {
      if (previous.dataset.meetEnhancerOwned === 'launcher') previous.remove();
    }
    const host = document.createElement('div');
    host.id = id;
    host.dataset.meetEnhancerOwned = 'launcher';
    const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = `
        :host { all:initial; position:fixed; inset:auto; z-index:2147483000; width:var(--support-size,44px); height:var(--support-size,44px); display:block; color-scheme:var(--me-color-scheme,dark); }
        :host([data-sidebar="true"]) { position:absolute; inset:0; left:0!important; top:0!important; width:100%; height:100%; }
        :host([hidden]) { display:none!important; }
        .launcher { all:unset; box-sizing:border-box; display:grid; place-items:center; width:100%; height:100%; border-radius:14px; background:var(--me-303134,#303134); color:var(--me-c2e7ff,#c2e7ff); border:1px solid #5f636855; cursor:pointer; box-shadow:0 2px 8px #0003; transition:background 120ms,box-shadow 120ms; }
        .launcher[hidden] { display:none!important; }
        .launcher:hover { background:var(--me-3c4043,#3c4043); box-shadow:0 3px 12px #0004; }
        .launcher:focus-visible { outline:3px solid var(--me-a8c7fa,#a8c7fa); outline-offset:3px; }
        .launcher:disabled { opacity:.55; cursor:wait; }
        svg { width:22px; height:22px; pointer-events:none; }
        .hint { position:absolute; right:0; bottom:calc(100% + 10px); width:max-content; max-width:220px; padding:10px 12px; border-radius:10px; background:var(--me-e3e3e3,#e3e3e3); color:var(--me-202124,#202124); font:12px/1.4 Arial,sans-serif; box-shadow:0 2px 8px #0003; }
        .hint[hidden] { display:none; }
        @media (prefers-reduced-motion:reduce) { .launcher { transition:none; } }
        @media print { :host { display:none!important; } }
      `;
    const launcherButton = document.createElement('button');
    launcherButton.type = 'button';
    launcherButton.className = 'launcher';
    launcherButton.title = `Open ${label.toLowerCase()}`;
    launcherButton.setAttribute('aria-label', launcherButton.title);
    launcherButton.disabled = true;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('aria-hidden', 'true');
    if (iconPath) svg.setAttribute('viewBox', iconViewBox);
    const shapes = iconPath ? [['path', {d:iconPath, fill:'currentColor'}]] : [
      ['rect', {x:3,y:4,width:18,height:16,rx:3,stroke:'currentColor','stroke-width':1.7}],
      ['path', {d:'M15 4v16',stroke:'currentColor','stroke-width':1.7}],
      ['rect', {x:5.5,y:7,width:6.5,height:6.5,rx:1.5,fill:'currentColor',opacity:.7}],
    ];
    for (const [tag, attributes] of shapes) {
      const shape = document.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [key, value] of Object.entries(attributes)) shape.setAttribute(key, String(value));
      svg.append(shape);
    }
    launcherButton.append(svg);
    const status = document.createElement('span');
    status.className = 'hint';
    status.setAttribute('role', 'status');
    status.hidden = true;
    shadow.append(style, launcherButton, status);
    // Generic window chrome (meet-window.js); its body is an empty slot for future content.
    const meetWindow = MeetWindow.create({ id:id === DEFAULT_ID ? 'meet-window' : `${id}-window`, label, title });
    // A window that is one of Meeting tools: back arrow to the tools list, like Meet's Timer.
    if (onBack) meetWindow.setBack(onBack, backLabel);
    const panel = meetWindow.element;
    const { close, minimize, maximize:expandButton, dragHandle:moveHandle, resizeHandle, edgeHandles } = meetWindow;
    const LAYOUTS = [['docked','Right side'],['docked-left','Left side'],['floating','Floating window'],['stage','Meeting full screen']];
    let layoutValue = mode;
    function setLayoutValue(value) {
      const previous = layoutValue; layoutValue = value; meetWindow.setChecked(value);
      if (previous !== value) emit('mode', {mode:value, previous});
    }
    meetWindow.setMenu([...LAYOUTS.map(([value,text])=>({value,label:text})),...(onOpenNative?['separator',{value:'native',label:'Open in browser side panel',action:true}]:[])],value=>value==='native'?onOpenNative():applyMode(value));
    meetWindow.setChecked(mode);
    const snapPreview = document.createElement('div');
    snapPreview.className = 'snap-preview'; snapPreview.hidden = true;
    snapPreview.setAttribute('aria-hidden','true');
    const layoutStyle = document.createElement('style');
    layoutStyle.textContent = `
      .meet-window[data-mode="docked"] .edge-n, .meet-window[data-mode="docked"] .edge-s { display:none; }
      .meet-window[data-mode="docked"][data-side="right"] .edge-e, .meet-window[data-mode="docked"][data-side="left"] .edge-w { display:none; }
      .meet-window[data-mode="floating"] .resize-handle { display:block; }
      .meet-window[data-mode="stage"] .edge-handle, .meet-window[data-mode="stage"] .resize-handle { display:none; }
      .meet-window[data-sidebar="true"] { position:absolute; left:0!important; top:0!important; width:100%!important; height:100%!important; max-height:100%!important; border:0; border-radius:var(--sidebar-radius,16px); box-shadow:none; }
      .meet-window[data-mode="stage"] { border-radius:12px; }
      .snap-preview { position:fixed; box-sizing:border-box; pointer-events:none; border:2px solid var(--me-a8c7fa,#a8c7fa); border-radius:16px; background:#a8c7fa26; }
      .snap-preview[hidden] { display:none!important; }
      /* While dragging, the content (an iframe) must not take the pointer: Chromium then sends the moves and
         the release into the iframe and the drag never ends (seen in Meet when narrowing a docked window). */
      .meet-window[data-gesture] .meet-window-body { pointer-events:none; }
    `;
    shadow.append(meetWindow.style, layoutStyle, snapPreview, panel);
    launcherButton.setAttribute('aria-controls', panel.id);
    launcherButton.setAttribute('aria-expanded', 'false');
    const button = launcherButton;
    const hint = shadow.querySelector('.hint');
    let timer = null;
    let hintTimer = null;
    let alive = true;
    let state = 'closed';
    let panelOpen = false;
    let panelMode = 'docked';
    let dockSide = 'right';
    let dockWidth = 320;
    let sidebarWidth = null;
    let preferred = {...initialRect};
    let gesture = null,gestureFrame=null;
    let titleDragged = false;
    let pendingSnap = null;
    let layoutInput = null;
    let previousMode = 'docked';
    let stageTransitionFrame=null,stageStartRect=null;
    let observedStage = null;
    let observedTiles = [];
    // Internal handle the shared resources use to reach this window.
    const self = {
      id, host, schedule:() => schedule(), reconcile:() => reconcile(),
      toolbarToggle(side) {
        if (side === 'left') {
          if (state === 'open' && layoutValue === 'docked-left') { transition('minimized','user'); reconcile(); return; }
          sidebarWidth = null; applyMode('docked-left'); transition('open','user'); reconcile(); return;
        }
        // The Meet toolbar entry opens the window in its creation mode, hides it when open,
        // and brings a minimized window back as it was.
        if (state === 'open') { transition('minimized','user'); reconcile(); return; }
        if (state === 'closed') { sidebarWidth = null; applyMode(mode); }
        transition('open','user'); reconcile();
      },
      nativeOpened() { transition('minimized','meet-panel',false); schedule(); },
      // Leaving the drawer to another window: float beside it at the docked width (not the 340x500
      // default, which cut tool contents), at most 640 px high; placeFloating clamps it to the room.
      yieldDock() {
        const x = parseFloat(panel.style.left), y = parseFloat(panel.style.top), w = parseFloat(panel.style.width), h = parseFloat(panel.style.height);
        if ([x,y,w,h].every(Number.isFinite) && w >= 260) {
          const left = dockSide === 'left';
          preferred = { x: left ? x + w + 16 : x - w - 16, y, width: w, height: Math.min(h, 640) };
        }
        host.dataset.sidebar = 'false'; panel.dataset.sidebar = 'false'; applyMode('floating');
      },
      yieldStage() { applyMode(previousMode === 'stage' ? 'floating' : previousMode); },
      destroy:() => destroy(),
    };
    shared.windows.add(self);
    if (toolbar && !shared.toolbar) shared.toolbar = self;
    shared.presentation ??= MeetSupportPresentation.create();
    shared.sidebar ??= MeetSupportSidebar.create({host,icon:svg,label,
      schedule:() => shared.dock?.schedule(), refresh:() => shared.dock?.reconcile(), scheduleLeft:() => shared.leftDock?.schedule(),
      onToggle:(wasOpen,side='right') => shared.toolbar?.toolbarToggle(side),
      onNativeOpen:() => shared.dock?.nativeOpened(), onLeftNativeOpen:() => shared.leftDock?.nativeOpened(),
    });
    // Further windows with toolbar:true get their own entry next to the first one's.
    const toolbarEntry = toolbar && shared.toolbar !== self ? shared.sidebar.addEntry({icon:svg,label,onClick:() => self.toolbarToggle('right')}) : null;
    function claimDock() {
      if (shared.dock === self) return;
      const previous = shared.dock;
      // Hand the open drawer over instead of closing it: Meet closes its panel
      // asynchronously, and a close/reopen pair would race with the new owner.
      shared.dock = self; shared.sidebar.setHost(host);
      if (previous) { MeetSupportMove(document.fullscreenElement || document.body, previous.host); previous.yieldDock(); }
    }
    function releaseDock() {
      if (shared.dock !== self) return;
      shared.sidebar.release(); shared.dock = null; host.dataset.sidebar = 'false';
    }
    function claimLeftDock() {
      if (shared.leftDock === self) return;
      const previous = shared.leftDock;
      shared.leftDock = self;
      if (previous) { MeetSupportMove(document.fullscreenElement || document.body, previous.host); previous.yieldDock(); }
    }
    function releaseLeftDock() {
      if (shared.leftDock !== self) return;
      shared.sidebar.syncLeft({enabled:false}); shared.leftDock = null; host.dataset.sidebar = 'false';
    }
    function claimStage() {
      if (shared.stage === self) return;
      const previous = shared.stage;
      if (previous) { shared.presentation.release(); shared.stage = null; previous.yieldStage(); }
      shared.stage = self;
    }
    function releaseStage() {
      if (shared.stage !== self) return;
      shared.presentation.release(); shared.stage = null;
    }
    function emit(type, detail = {}) { panel.dispatchEvent(new CustomEvent(`meet-window-${type}`, {detail:{window:api, ...detail}})); }
    function raise() { if (host.style.zIndex !== String(2147483000 + shared.z)) host.style.zIndex = String(2147483000 + ++shared.z); }
    host.addEventListener('pointerdown', raise, true);
    // Single entry point for open/minimize/close, so every path emits its event.
    // Meet's live palette on our window (meet-window.js keeps the measured values as defaults).
    function applyTheme() {
      const t = MeetMap.theme();
      if (!t) {
        for (const name of ['surface','surface-raised','on-surface','muted','outline','focus','accent']) panel.style.removeProperty(`--mw-${name}`);
        for (const name of [...panel.style]) if (name.startsWith('--gm3-')) panel.style.removeProperty(name);
        return;
      }
      // GM3 tokens too: the tool contents (Record, Transcribe) read them, and a floating window sits on
      // Meet's <body>, whose tokens stay light in a dark call; docked it inherits the shell's.
      const vars = { '--mw-surface':t.surface, '--mw-surface-raised':t.raised, '--mw-on-surface':t.onSurface, '--mw-muted':t.muted, '--mw-outline':t.outline, '--mw-focus':t.accent, '--mw-accent':t.accent, ...t.tokens };
      for (const [name, value] of Object.entries(vars)) if (panel.style.getPropertyValue(name) !== value) panel.style.setProperty(name, value);
    }
    globalThis.addEventListener('meet-theme-change', applyTheme);
    function transition(next, reason, focus = true) {
      if (next === state) return;
      const from = state;
      state = next;
      if (next === 'open') applyTheme();
      setPanelOpen(next === 'open', focus);
      if (next === 'open') raise();
      if (next === 'closed') resetLayout();
      if (shared.toolbar === self) shared.sidebar.setOpen(next === 'open');
      toolbarEntry?.setOpen(next === 'open');
      emit(next === 'open' ? 'open' : next === 'minimized' ? 'minimize' : 'close', {reason, from});
    }
    // Back to the creation options; runs on close() so the next open() starts fresh.
    function resetLayout() {
      endGesture();
      panelMode = mode === 'stage' || mode === 'floating' ? mode : 'docked';
      dockSide = mode === 'docked-left' ? 'left' : 'right';
      previousMode = mode === 'stage' ? 'floating' : mode;
      sidebarWidth = null; dockWidth = 320; preferred = {...initialRect};
      panel.dataset.mode = panelMode; meetWindow.setMaximized(panelMode === 'stage');
      if (layoutValue !== mode) setLayoutValue(mode);
    }
    const stageObserver = new ResizeObserver(schedule);
    const stageMutations = new MutationObserver(changes=>{
      if(changes.some(change=>change.target!==host&&!host.contains(change.target))) schedule();
    });
    function applyMode(value) {
      const fromNativeSidebar=value==='stage'&&panelMode!=='stage'&&panelOpen&&host.dataset.sidebar==='true';
      const start=fromNativeSidebar?box(panel):null;
      if(stageTransitionFrame!==null){cancelAnimationFrame(stageTransitionFrame);stageTransitionFrame=null;}
      stageStartRect=null;
      endGesture();
      if(value==='docked'||value==='docked-left')sidebarWidth=null;
      if(value === 'stage' && panelMode !== 'stage') previousMode = layoutValue === 'stage' ? (panelMode === 'floating' ? 'floating' : dockSide === 'left' ? 'docked-left' : 'docked') : layoutValue;
      panelMode = value === 'stage' || value === 'floating' ? value : 'docked';
      if(value !== 'stage') dockSide = value === 'docked-left' ? 'left' : 'right';
      setLayoutValue(value);
      panel.dataset.mode=panelMode;
      meetWindow.setMaximized(panelMode==='stage');
      if(fromNativeSidebar){
        // Let Meet commit closing its drawer before choosing the stage destination.
        // One frame is enough; waiting for its 500ms transition would serialize both moves.
        releaseDock();releaseLeftDock();panel.dataset.sidebar='false';
        Object.assign(panel.style,{left:`${start.x}px`,top:`${start.y}px`,width:`${start.width}px`,height:`${start.height}px`,maxHeight:`${start.height}px`});
        stageStartRect=start;
        stageTransitionFrame=requestAnimationFrame(()=>{stageTransitionFrame=null;if(alive&&panelOpen&&panelMode==='stage')reconcile();});
        return;
      }
      reconcile();
    }
    expandButton.addEventListener('click',()=>applyMode(panelMode==='stage'?previousMode:'stage'));
    moveHandle.addEventListener('click', event => {
      if (event.detail && titleDragged) event.preventDefault();
    }, true);
    moveHandle.addEventListener('dblclick', () => {
      if (titleDragged) return;
      meetWindow.closeMenu();
      applyMode(panelMode === 'stage' ? previousMode : 'stage');
    });
    panel.dataset.mode = panelMode;
    function endGesture() {
      if(gestureFrame!==null){cancelAnimationFrame(gestureFrame);gestureFrame=null;}
      const old = gesture;
      gesture = null;
      if (old?.handle.hasPointerCapture(old.id)) old.handle.releasePointerCapture(old.id);
      pendingSnap = null;
      snapPreview.hidden = true;
      delete panel.dataset.gesture;
    }
    function finishGesture(event) {
      if (!gesture || event.pointerId !== gesture.id) return;
      if (event.type === 'pointerup') {
        updateGeometry(gesture.type,gesture.rect,event.clientX-gesture.startX,event.clientY-gesture.startY);
        pendingSnap = gesture.type === 'move' ? MeetSupportLayout.snapSide(event.clientX,innerWidth) : null;
        reconcile();
      }
      const side = event.type === 'pointerup' && gesture.type === 'move' ? pendingSnap : null;
      if (side) {
        dockWidth = box(panel).width;
        sidebarWidth=null;
        dockSide = side;
        panelMode = 'docked';
        panel.dataset.mode = panelMode;
        setLayoutValue(side === 'left' ? 'docked-left' : 'docked');
      }
      const resized=gesture.type!=='move';
      if(resized)reconcile();
      endGesture();
      reconcile();
      // The sidebar confirms the final native size after pointerup dispatch ends.
    }
    function startGesture(event, type, handle) {
      // A new press with the same pointer means the previous drag already ended, even if its release was lost.
      if (gesture && gesture.id === event.pointerId) endGesture();
      if (type === 'move' && event.button === 0) titleDragged = false;
      if (panelMode === 'stage' || event.button !== 0 || gesture) return;
      event.preventDefault();event.stopPropagation();
      const rect = box(panel);
      if (type === 'move') {
        // A click on the title opens the menu. Start moving only after the pointer travels.
        const startMode = panelMode;
        const id=event.pointerId,startX=event.clientX,startY=event.clientY;
        const cleanup=()=>{for(const name of ['pointermove','pointerup','pointercancel'])document.removeEventListener(name,listener,true);};
        const listener=e=>{
          if(e.pointerId!==id)return;
          if(e.type!=='pointermove'){cleanup();return;}
          if(Math.hypot(e.clientX-startX,e.clientY-startY)<5||gesture||!alive||panelMode!==startMode)return;
          cleanup();
          titleDragged = true;
          if (panelMode === 'docked') {
            panelMode = 'floating'; panel.dataset.mode = panelMode; setLayoutValue('floating');
            // Move the host out of the drawer before capturing the pointer for undocking.
            releaseDock();releaseLeftDock();
          }
          beginGesture(id,handle,type,startX,startY,rect);
        };
        for(const name of ['pointermove','pointerup','pointercancel'])document.addEventListener(name,listener,true);
        return;
      }
      beginGesture(event.pointerId,handle,type,event.clientX,event.clientY,rect);
    }
    function beginGesture(id,handle,type,startX,startY,rect) {
      meetWindow.closeMenu();
      gesture = {id,handle,type,startX,startY,rect};
      if (panelMode === 'floating') preferred = {...rect};
      handle.setPointerCapture(id);
      panel.dataset.gesture = type;
      handle.focus({preventScroll:true});
      reconcile();
    }
    const handles = [[moveHandle,'move'],[resizeHandle,'se'],...edgeHandles.map(h=>[h,h.dataset.edge])];
    function updateGeometry(type, rect, dx, dy) {
      if (panelMode === 'docked') {
        // The outside edge stays anchored; dragging either vertical border changes width.
        const direction = type === 'w' ? -1 : 1;
        // Limits from the side panel (meeting-sidebar.js): not narrower than Meet's own panels, and the
        // videos keep their minimum width. Past either one the edge stops.
        const range = shared.sidebar?.limits?.(dockSide) ?? {min:MeetMap.panelWidth(),max:Infinity};
        dockWidth = Math.min(range.max,Math.max(range.min,rect.width+dx*direction));
        sidebarWidth=dockWidth;
      } else {
        preferred = type === 'move' ? {...rect,x:rect.x+dx,y:rect.y+dy} : MeetSupportLayout.resizeRect(rect,type,dx,dy);
      }
    }
    for (const [handle,type] of handles) {
      handle.addEventListener('pointerdown',event=>startGesture(event,type,handle));
      handle.addEventListener('pointermove',event=>{
        if (!gesture || gesture.id !== event.pointerId) return;
        event.stopPropagation();
        updateGeometry(type,gesture.rect,event.clientX-gesture.startX,event.clientY-gesture.startY);
        pendingSnap = type === 'move' ? MeetSupportLayout.snapSide(event.clientX,innerWidth) : null;
        if(type==='move')reconcile();
        else if(gestureFrame===null)gestureFrame=requestAnimationFrame(()=>{gestureFrame=null;if(alive&&gesture)reconcile();});
      });
      for (const name of ['pointerup','pointercancel','lostpointercapture']) handle.addEventListener(name,finishGesture);
      handle.addEventListener('keydown',event=>{
        const delta = {ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[event.key];
        if (!delta) return;
        if (type === 'move' && panelMode !== 'floating') return;
        event.preventDefault(); event.stopPropagation();
        const step=event.shiftKey?40:10;
        updateGeometry(type,box(panel),delta[0]*step,delta[1]*step);
        reconcile();
        if(type!=='move'&&panelMode==='docked'&&shared.dock===self)shared.sidebar.commitSize();
      });
    }

    function visible(element) {
      if (element.closest('[aria-hidden="true"]')) return false;
      const r = element.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(element).visibility !== 'hidden';
    }
    const box = (e) => { const r = e.getBoundingClientRect(); return { x:r.x, y:r.y, width:r.width, height:r.height }; };
    function findNativeStage() {
      const tiles=[...document.querySelectorAll(SEL.tile)].filter(visible).map(element=>({element,...box(element)})).filter(r=>r.width>=48&&r.height>=40).sort((a,b)=>b.width*b.height-a.width*a.height);
      const mains=[...document.querySelectorAll(SEL.main)].filter(visible).filter(e=>e.querySelector(`${SEL.tile},video`)&&!e.querySelector(SEL.leave)).sort((a,b)=>{const x=box(a),y=box(b);return y.width*y.height-x.width*x.height;});
      const main=mains[0];
      const primary=tiles[0];
      if(primary) {
        let element=primary.element,rect=box(element);
        const others=tiles.slice(1).filter(t=>!primary.element.contains(t.element));
        // Expand through wrappers only while they exclude the neighboring filmstrip.
        for(let parent=element.parentElement,depth=0;parent && parent!==document.body && depth<10;parent=parent.parentElement,depth++) {
          const candidate=box(parent);
          if(candidate.width<rect.width-1||candidate.height<rect.height-1||candidate.width>innerWidth+1||candidate.height>innerHeight+1||candidate.height<1) break;
          if(others.some(t=>MeetSupportLayout.overlap(candidate,t,0))) break;
          if(parent.querySelector(SEL.leave)) break;
          element=parent;rect=candidate;
          if(parent===main) break;
        }
        return {element,rect,root:main||element,neighbors:others,source:tiles[1]&&primary.width*primary.height<=tiles[1].width*tiles[1].height*1.35?'native-tile-slot':'dominant-tile-container'};
      }
      if(main) return {element:main,root:main,rect:box(main),neighbors:[],source:'native-main'};
      return {element:null,rect:null,source:'available-space-fallback'};
    }
    let panelClip = '';
    function reconcile() {
      if (!alive||stageTransitionFrame!==null) return;
      if (isValid && !isValid()) { destroy(); return; }
      const panelBefore=stageStartRect||(panelOpen&&panelMode==='stage'&&!panel.hidden?box(panel):null);
      stageStartRect=null;
      const fullscreen = document.fullscreenElement;
      if (fullscreen?.matches('video,canvas,iframe')) { if(shared.stage===self)shared.presentation.release(); if(shared.dock===self)shared.sidebar.release(); if(shared.leftDock===self)shared.sidebar.syncLeft({enabled:false}); host.hidden = true; return; }
      const parent = (shared.dock === self && shared.sidebar.mount()) || (shared.leftDock === self && shared.sidebar.mountLeft()) || fullscreen || document.body;
      if (!parent) return;
      if (host.parentElement !== parent) MeetSupportMove(parent, host);
      const leave = [...document.querySelectorAll(SEL.leave)].find(visible);
      const region = leave?.closest(SEL.region);
      // A closing drawer remains visible while sliding out. It is not an obstacle
      // for the destination layout once its public control reports it closed.
      const panels = [...document.querySelectorAll(SEL.panelContent())].filter(visible).filter(element=>{
        const control=[...document.querySelectorAll(SEL.panelButton())].find(button=>MeetMap.panelId(button)===MeetMap.panelId(element));
        return control?.getAttribute('aria-expanded')!=='false';
      }).map(box).filter(r => r.width > 200 && r.height > 120);
      // Outside a call (or while Meet hides its controls) the window hides but keeps its state.
      if (!leave && state === 'open') transition('minimized', 'call-unavailable', false);
      const wantsStage = panelOpen && panelMode === 'stage';
      const wantsDock = panelOpen && panelMode === 'docked' && dockSide !== 'left', wantsLeft = panelOpen && panelMode === 'docked' && dockSide === 'left';
      const resizing = !!gesture && gesture.type !== 'move';
      if (wantsStage) claimStage(); else releaseStage();
      // The side being taken goes first, then the side being let go: Meet's drawer is shared, so when a
      // window moves between sides, the drawer is handed over while still open instead of closed and reopened.
      let left = null, right = null;
      const syncLeftSide = () => {
        if (wantsLeft) claimLeftDock();
        left = shared.leftDock === self ? shared.sidebar.syncLeft({enabled:wantsLeft,width:sidebarWidth,resizing,host}) : null;
        if (shared.leftDock === self && !wantsLeft) { shared.leftDock = null; host.dataset.sidebar = 'false'; }
      };
      const syncRightSide = () => {
        if (wantsDock) claimDock();
        // Whoever owns the drawer drives it; with no owner, the toolbar window keeps Meet's entries placed.
        const driver = shared.dock === self || (!shared.dock && shared.toolbar === self);
        right = driver ? shared.sidebar.sync({enabled:wantsDock,width:sidebarWidth,resizing}) : null;
        if (shared.dock === self && !wantsDock) { shared.dock = null; host.dataset.sidebar = 'false'; }
      };
      if (wantsDock) { syncRightSide(); syncLeftSide(); } else { syncLeftSide(); syncRightSide(); }
      const sidebar = wantsLeft ? left : wantsDock ? right : null;
      layoutInput = { width:innerWidth, height:innerHeight, controls:region ? box(region) : (leave ? box(leave) : null), panels, preferred, dockWidth, side:dockSide };
      const controlled = wantsStage ? shared.presentation.sync(layoutInput) : null;
      if (wantsStage && !controlled) shared.presentation.release();
      const stage=controlled?{element:controlled.root,root:controlled.root,rect:controlled.rect,neighbors:controlled.elements.map(element=>({element})),source:controlled.source}:panelMode==='stage'?findNativeStage():{element:null,rect:null,source:''};
      const tilesToObserve=[stage.root,stage.element,...(stage.neighbors||[]).map(t=>t.element)].filter((e,i,list)=>e&&list.indexOf(e)===i);
      if(stage.root!==observedStage||tilesToObserve.length!==observedTiles.length||tilesToObserve.some((e,i)=>e!==observedTiles[i])) {
        stageObserver.disconnect();stageMutations.disconnect();observedStage=stage.root;observedTiles=tilesToObserve;
        for(const element of observedTiles) stageObserver.observe(element);
        if(observedStage) stageMutations.observe(observedStage,{subtree:true,childList:true,attributes:true,attributeFilter:['class','style',MeetMap.ATTR.tile,'hidden','aria-hidden']});
      }
      const dock = sidebar?{...sidebar.rect,hidden:!!sidebar.pending}:panelMode==='stage' ? MeetSupportLayout.placeStage({...layoutInput,stage:stage.rect,protectedTiles:controlled?[]:stage.neighbors||[]}) : panelMode === 'floating' ? MeetSupportLayout.placeFloating(layoutInput) : MeetSupportLayout.placePanel(layoutInput);
      panel.dataset.anchor=sidebar?sidebar.source:stage.source;
      panel.dataset.engine=sidebar?.nativeHost?'meet':'local';
      panel.dataset.motion=controlled?.motion.source||'';
      panel.dataset.filmstrip=controlled?.axis||'';
      panel.style.transition='';
      panel.dataset.sidebar=String(!!sidebar);
      host.dataset.sidebar=String(!!sidebar);
      panel.style.setProperty('--sidebar-radius',`${sidebar?.radius||0}px`);
      panel.dataset.compact=String(dock.width<620);
      panel.hidden = !panelOpen || dock.hidden;
      panel.dataset.side = dockSide;
      panel.style.left = `${dock.x}px`;
      panel.style.top = `${dock.y}px`;
      panel.style.width = `${dock.width}px`;
      panel.style.maxHeight = `${dock.height}px`;
      panel.style.height = `${dock.height}px`;
      if(controlled)shared.presentation.syncSurface(panel,panelBefore,dock);
      // Meet's menus and trays (captions, More options…) open over the call: they show through this
      // window where they overlap it instead of staying hidden under it (clip-path lets clicks through too).
      const holes = !sidebar && !panel.hidden ? MeetMap.popups().filter(e => !e.contains(host)).map(box).filter(r => MeetSupportLayout.overlap(r, dock, 0)) : [];
      const clip = holes.length ? `path(evenodd,"M0 0H${dock.width}V${dock.height}H0Z${holes.map(r => `M${r.x - dock.x} ${r.y - dock.y}h${r.width}v${r.height}h${-r.width}Z`).join('')}")` : '';
      if (clip !== panelClip) { panelClip = clip; panel.style.clipPath = clip; }
      snapPreview.hidden = !pendingSnap || !panelOpen;
      if (!snapPreview.hidden) {
        const preview = MeetSupportLayout.placePanel({...layoutInput,side:pendingSnap,dockWidth:dock.width});
        snapPreview.hidden = preview.hidden;
        Object.assign(snapPreview.style,{left:`${preview.x}px`,top:`${preview.y}px`,width:`${preview.width}px`,height:`${preview.height}px`});
      }
      const blockers = [...document.querySelectorAll('button,[role="button"],[role="dialog"]')].filter(visible).map(box);
      const p = MeetSupportLayout.placeLauncher({ width:innerWidth, height:innerHeight, controls:region ? box(region) : null, panels:[...panels, ...(!panel.hidden ? [box(panel)] : [])], blockers });
      launcherButton.hidden = !launcher || !!sidebar || p.hidden;
      const hideHost = !!sidebar?.pending || (launcherButton.hidden && panel.hidden);
      if (host.hidden !== hideHost) host.hidden = hideHost;
      host.style.left = `${p.x}px`;
      host.style.top = `${p.y}px`;
      host.style.setProperty('--support-size', `${p.size}px`);
    }
    function schedule() {
      if (!alive || timer !== null) return;
      timer = setTimeout(() => { timer = null; reconcile(); }, 100);
    }
    function showHint(text) {
      clearTimeout(hintTimer);
      hint.textContent = text;
      hint.hidden = false;
      hintTimer = setTimeout(() => { hint.hidden = true; }, 6000);
    }
    function setPanelOpen(value, focus = true) {
      if (!value) { if(stageTransitionFrame!==null){cancelAnimationFrame(stageTransitionFrame);stageTransitionFrame=null;}stageStartRect=null;endGesture(); releaseStage(); releaseDock(); releaseLeftDock(); host.dataset.sidebar='false'; launcherButton.hidden=!launcher; }
      panelOpen = value;
      panel.hidden = !value;
      button.setAttribute('aria-expanded', String(value));
      if (focus) (value ? close : button).focus({ preventScroll:true });
    }
    button.addEventListener('click', () => {
      const leave = [...document.querySelectorAll(SEL.leave)].find(visible);
      if (!leave) { showHint('The window is available after you join the meeting.'); return; }
      if (state === 'open') transition('minimized', 'user');
      else { if(panelMode==='docked'&&dockSide==='right')sidebarWidth=null; transition('open', 'user'); }
      reconcile();
      if (panelOpen && panel.hidden) showHint('Close a Meet panel to free up space.');
    });
    close.addEventListener('click', () => { transition('closed', 'user'); schedule(); });
    minimize.addEventListener('click', () => { transition('minimized', 'user'); schedule(); });
    panel.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') { event.stopPropagation(); if(panelMode==='stage') { applyMode(previousMode); expandButton.focus({preventScroll:true}); } else { transition('minimized', 'user'); schedule(); } }
    });
    const observer = new MutationObserver(schedule);
    observer.observe(document.documentElement, { childList:true, subtree:true, attributes:true, attributeFilter:['aria-expanded','aria-hidden','hidden',MeetMap.ATTR.panelId] });
    window.addEventListener('resize', schedule);
    window.visualViewport?.addEventListener('resize', schedule);
    document.addEventListener('fullscreenchange', schedule);
    document.addEventListener('transitionend', schedule, true);
    document.addEventListener('animationend', schedule, true);
    function destroy() {
      globalThis.removeEventListener('meet-theme-change', applyTheme);
      if (!alive) return;
      transition('closed', 'destroy', false);
      if(stageTransitionFrame!==null)cancelAnimationFrame(stageTransitionFrame);stageTransitionFrame=null;stageStartRect=null;
      endGesture();
      alive = false;
      emit('destroy');
      shared.windows.delete(self);
      if (shared.toolbar === self) shared.toolbar = null;
      toolbarEntry?.remove();
      if (!shared.windows.size) {
        shared.presentation.destroy(); shared.sidebar.destroy();
        shared.presentation = shared.sidebar = shared.dock = shared.leftDock = shared.stage = null;
      }
      observer.disconnect();
      stageObserver.disconnect();
      stageMutations.disconnect();
      meetWindow.destroy();
      clearTimeout(timer);
      clearTimeout(hintTimer);
      window.removeEventListener('resize', schedule);
      window.visualViewport?.removeEventListener('resize', schedule);
      document.removeEventListener('fullscreenchange', schedule);
      document.removeEventListener('transitionend', schedule, true);
      document.removeEventListener('animationend', schedule, true);
      host.remove();
      onDestroy?.();
    }
    function setContent(node) { meetWindow.body.replaceChildren(...(node ? [node] : [])); }
    const api = {
      id, element:panel, body:meetWindow.body,
      open() { if (state !== 'open') { if(panelMode==='docked'&&dockSide==='right')sidebarWidth=null; transition('open', 'api', false); } reconcile(); },
      minimize() { if (state === 'open') { transition('minimized', 'api', false); schedule(); } },
      close() { transition('closed', 'api', false); schedule(); },
      /** Open <-> minimize; state is kept. */
      toggle() { state === 'open' ? api.minimize() : api.open(); },
      /** 'docked' | 'docked-left' | 'floating' | 'stage'. Applies now if open, otherwise on the next open(). */
      setMode(next) { if (!MODES.includes(next)) throw new TypeError(`Unknown window mode: ${next}`); applyMode(next); },
      getMode:() => layoutValue,
      /** 'open' | 'minimized' | 'closed' */
      getState:() => state,
      isOpen:() => state === 'open',
      /** Events: open, minimize, close ({reason, from}), mode ({mode, previous}), destroy. Returns an unsubscribe function. */
      on(type, handler) {
        const listener = (event) => handler(event.detail);
        panel.addEventListener(`meet-window-${type}`, listener);
        return () => panel.removeEventListener(`meet-window-${type}`, listener);
      },
      setTitle:meetWindow.setTitle, setContent, notify:showHint, enable(){ launcherButton.disabled = false; },
      schedule, destroy,
    };
    resetLayout();
    setContent(content);
    reconcile();
    return api;
  }
  /** Destroys every window created by this module (used when the extension unloads). */
  function destroyAll() { for (const w of [...shared.windows]) w.destroy(); }
  globalThis.MeetUI = { create, destroyAll };
})();
