(() => {
  'use strict';
  const KEY = '__meetEnhancerSupportController';
  const HOST_ID = 'meet-enhancer-support-launcher';
  const VERSION = '0.12.1';
  if (globalThis[KEY]?.version === VERSION) { globalThis[KEY].schedule(); return; }
  globalThis[KEY]?.destroy();

  for (const previous of document.querySelectorAll(`#${HOST_ID}`)) {
    if (previous.dataset.meetEnhancerOwned === 'launcher') previous.remove();
  }
  const host = document.createElement('div');
  host.id = HOST_ID;
  host.dataset.meetEnhancerOwned = 'launcher';
  const shadow = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = `
      :host { all:initial; position:fixed; inset:auto; z-index:2147483000; width:var(--support-size,44px); height:var(--support-size,44px); display:block; color-scheme:dark; }
      :host([data-sidebar="true"]) { position:absolute; inset:0; left:0!important; top:0!important; width:100%; height:100%; }
      :host([hidden]) { display:none!important; }
      button { all:unset; box-sizing:border-box; display:grid; place-items:center; width:100%; height:100%; border-radius:14px; background:#303134; color:#c2e7ff; border:1px solid #5f636855; cursor:pointer; box-shadow:0 2px 8px #0003; transition:background 120ms,box-shadow 120ms; }
      button[hidden] { display:none!important; }
      button:hover { background:#3c4043; box-shadow:0 3px 12px #0004; }
      button:focus-visible { outline:3px solid #a8c7fa; outline-offset:3px; }
      button:disabled { opacity:.55; cursor:wait; }
      svg { width:22px; height:22px; pointer-events:none; }
      .hint { position:absolute; right:0; bottom:calc(100% + 10px); width:max-content; max-width:220px; padding:10px 12px; border-radius:10px; background:#e3e3e3; color:#202124; font:12px/1.4 Arial,sans-serif; box-shadow:0 2px 8px #0003; }
      .hint[hidden] { display:none; }
      @media (prefers-reduced-motion:reduce) { button { transition:none; } }
      @media print { :host { display:none!important; } }
    `;
  const launcherButton = document.createElement('button');
  launcherButton.type = 'button';
  launcherButton.title = 'Abrir painel de apoio';
  launcherButton.setAttribute('aria-label', 'Abrir painel de apoio');
  launcherButton.disabled = true;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('aria-hidden', 'true');
  const shapes = [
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
  // Construct the in-call surface without HTML parsing (Meet enforces Trusted Types).
  const panel = document.createElement('section');
  panel.className = 'meeting-panel';
  panel.hidden = true;
  panel.setAttribute('role', 'region');
  panel.setAttribute('aria-label', 'Painel de apoio na reunião');
  panel.id = 'meeting-support-panel';
  const panelStyle = document.createElement('style');
  panelStyle.textContent = `
    .meeting-panel { position:fixed; box-sizing:border-box; overflow:auto; overscroll-behavior:contain; padding:18px; border:1px solid #5f636855; border-radius:20px; background:#202124; color:#e8eaed; font:14px/1.5 Arial,sans-serif; box-shadow:0 8px 32px #0005; }
    .meeting-panel[hidden] { display:none!important; }
    .panel-header { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-bottom:16px; }
    h2 { margin:0; font-size:16px; font-weight:500; }
    .meeting-panel button { all:unset; box-sizing:border-box; cursor:pointer; display:inline-grid; place-items:center; border-radius:10px; min-width:36px; min-height:36px; color:inherit; }
    .meeting-panel button:hover { background:#ffffff14; }
    .meeting-panel button:focus-visible { outline:3px solid #a8c7fa; outline-offset:2px; }
    .meeting-square { box-sizing:border-box; width:100%; aspect-ratio:1; padding:20px; border-radius:14px; background:#c2e7ff; color:#17344b; display:flex; align-items:end; font-size:clamp(18px,2vw,28px); line-height:1.2; }
    .panel-description { font-size:12px; color:#a8adb5; margin:14px 0; }
    fieldset { border:0; padding:0; margin:0; } legend { font-size:12px; color:#a8adb5; margin-bottom:8px; }
    .tones { display:flex; gap:12px; } .tones label { display:flex; align-items:center; justify-content:center; position:relative; width:36px; height:36px; cursor:pointer; }
    .tones input { position:absolute; opacity:0; width:100%; height:100%; margin:0; cursor:pointer; }
    .tone { width:24px; height:24px; border-radius:50%; outline:1px solid #ffffff33; outline-offset:3px; }
    .tones input:checked + .tone { outline:2px solid #e8eaed; } .tones input:focus-visible + .tone { outline:3px solid #a8c7fa; }
    .meeting-panel .native-panel { font-size:12px; margin-top:16px; padding:0 10px; border:1px solid #5f636855; }
  `;
  const header = document.createElement('div');
  header.className = 'panel-header';
  const heading = document.createElement('h2');
  heading.textContent = 'Painel de apoio';
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = '×';
  close.setAttribute('aria-label', 'Fechar painel de apoio');
  const expandButton = document.createElement('button');
  expandButton.type='button'; expandButton.textContent='⛶';
  expandButton.setAttribute('aria-label','Expandir para o palco da reunião');
  expandButton.title='Expandir para o palco da reunião';
  header.append(heading,expandButton,close);
  const square = document.createElement('div');
  square.className = 'meeting-square';
  square.setAttribute('role', 'img');
  square.setAttribute('aria-label', 'Quadrado demonstrativo azul');
  square.textContent = 'Um espaço para suas ideias.';
  const description = document.createElement('p');
  description.className = 'panel-description';
  description.textContent = 'Seu espaço de apoio dentro da reunião.';
  const fieldset = document.createElement('fieldset');
  const legend = document.createElement('legend');
  legend.textContent = 'Cor do espaço';
  const tones = document.createElement('div');
  tones.className = 'tones';
  for (const [name, color] of [['Azul','#c2e7ff'],['Verde','#c4eed0'],['Lilás','#e9d5ff']]) {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'radio'; input.name = 'meeting-tone'; input.value = name;
    input.setAttribute('aria-label', name); input.checked = name === 'Azul';
    const swatch = document.createElement('span');
    swatch.className = 'tone'; swatch.style.background = color;
    input.addEventListener('change', () => {
      if (!input.checked) return;
      square.style.background = color;
      square.setAttribute('aria-label', `Quadrado demonstrativo ${name.toLocaleLowerCase('pt-BR')}`);
    });
    label.append(input, swatch); tones.append(label);
  }
  fieldset.append(legend, tones);
  const nativeButton = document.createElement('button');
  nativeButton.type = 'button';
  nativeButton.className = 'native-panel';
  nativeButton.textContent = 'Abrir na lateral do navegador';
  const modeLabel = document.createElement('label');
  modeLabel.className = 'layout-control';
  modeLabel.textContent = 'Disposição';
  const modeSelect = document.createElement('select');
  modeSelect.setAttribute('aria-label', 'Disposição do painel');
  for (const [value, text] of [['docked','Lateral direita'],['docked-left','Lateral esquerda'],['floating','Janela flutuante'],['stage','Tela cheia da reunião']]) {
    const option = document.createElement('option');
    option.value = value; option.textContent = text; modeSelect.append(option);
  }
  modeLabel.append(modeSelect);
  const moveHandle = document.createElement('button');
  moveHandle.type = 'button'; moveHandle.className = 'move-handle';
  moveHandle.textContent = '⠿';
  moveHandle.setAttribute('aria-label', 'Mover janela');
  moveHandle.title = 'Arraste para mover. Use as setas no teclado.';
  const resizeHandle = document.createElement('button');
  resizeHandle.type = 'button'; resizeHandle.className = 'resize-handle';
  resizeHandle.textContent = '◢';
  resizeHandle.setAttribute('aria-label', 'Redimensionar janela');
  resizeHandle.title = 'Arraste para redimensionar. Use as setas no teclado.';
  header.prepend(moveHandle);
  const content = document.createElement('div');
  content.className = 'panel-content';
  content.append(square, description, fieldset, nativeButton);
  panel.append(header, modeLabel, content, resizeHandle);
  const edgeHandles = [];
  for (const [edge,label] of [['w','esquerda'],['e','direita'],['n','superior'],['s','inferior']]) {
    const handle = document.createElement('button');
    handle.type = 'button'; handle.className = `edge-handle edge-${edge}`;
    handle.setAttribute('aria-label', `Redimensionar pela borda ${label}`);
    handle.title = 'Arraste para redimensionar ou use as setas.';
    handle.dataset.edge = edge; panel.append(handle); edgeHandles.push(handle);
  }
  const snapPreview = document.createElement('div');
  snapPreview.className = 'snap-preview'; snapPreview.hidden = true;
  snapPreview.setAttribute('aria-hidden','true');
  shadow.append(snapPreview);
  const floatStyle = document.createElement('style');
  floatStyle.textContent = `
    .meeting-panel { display:flex; flex-direction:column; overflow:hidden; }
    .panel-header { flex:0 0 auto; gap:8px; } .panel-header h2 { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .panel-content { flex:1 1 auto; min-height:0; overflow:auto; overscroll-behavior:contain; padding:3px; }
    .layout-control { display:flex; flex:0 0 auto; align-items:center; justify-content:space-between; gap:8px; margin-bottom:14px; color:#a8adb5; font-size:11px; }
    select { min-width:0; max-width:70%; padding:7px; border:1px solid #5f6368; border-radius:8px; background:#303134; color:#e8eaed; font:12px Arial,sans-serif; }
    select:focus-visible { outline:2px solid #a8c7fa; }
    .meeting-panel .move-handle { display:inline-grid; cursor:grab; touch-action:none; user-select:none; }
    .meeting-panel .resize-handle { display:none; position:absolute; right:2px; bottom:2px; min-width:28px; min-height:28px; width:28px; height:28px; color:#a8adb5; cursor:nwse-resize; touch-action:none; user-select:none; background:#202124; }
    .meeting-panel[data-mode="floating"] .move-handle, .meeting-panel[data-mode="floating"] .resize-handle { display:inline-grid; }
    .meeting-panel[data-mode="floating"] { padding-bottom:26px; }
    .meeting-panel .edge-handle { position:absolute; z-index:2; min-width:0; min-height:0; margin:0; padding:0; border:0; background:transparent; border-radius:0; touch-action:none; user-select:none; box-shadow:none; }
    .meeting-panel .edge-handle:hover, .meeting-panel .edge-handle:focus-visible { background:#a8c7fa55; }
    .meeting-panel .edge-w { left:0; top:18px; bottom:18px; width:8px!important; height:auto!important; cursor:ew-resize!important; }
    .meeting-panel .edge-e { right:0; top:18px; bottom:30px; width:8px!important; height:auto!important; cursor:ew-resize!important; }
    .meeting-panel .edge-n { top:0; left:18px; right:18px; height:8px!important; width:auto!important; cursor:ns-resize!important; }
    .meeting-panel .edge-s { bottom:0; left:18px; right:30px; height:8px!important; width:auto!important; cursor:ns-resize!important; }
    .meeting-panel[data-mode="docked"] .edge-n, .meeting-panel[data-mode="docked"] .edge-s { display:none; }
    .meeting-panel[data-mode="docked"][data-side="right"] .edge-e, .meeting-panel[data-mode="docked"][data-side="left"] .edge-w { display:none; }
    .meeting-panel[data-mode="stage"] .edge-handle, .meeting-panel[data-mode="stage"] .resize-handle, .meeting-panel[data-mode="stage"] .move-handle { display:none; }
    .meeting-panel[data-sidebar="true"] { position:absolute; left:0!important; top:0!important; width:100%!important; height:100%!important; max-height:100%!important; border:0; border-radius:var(--sidebar-radius,19px); box-shadow:none; }
    .meeting-panel[data-mode="stage"] { border-radius:12px; }
    .meeting-panel[data-mode="stage"] .panel-content { display:grid; grid-template-columns:minmax(0,1fr) 180px; grid-template-rows:auto 1fr auto; gap:16px; align-items:start; }
    .meeting-panel[data-mode="stage"] .meeting-square { grid-column:1; grid-row:1 / 4; justify-self:center; align-self:center; width:min(100%,var(--stage-square,600px)); }
    .meeting-panel[data-mode="stage"] .panel-description { grid-column:2; margin:0; }
    .meeting-panel[data-mode="stage"] fieldset, .meeting-panel[data-mode="stage"] .native-panel { grid-column:2; }
    .meeting-panel[data-mode="stage"][data-compact="true"] .panel-content { display:flex; flex-direction:column; }
    .meeting-panel[data-mode="stage"][data-compact="true"] .meeting-square { flex:0 0 auto; }
    .snap-preview { position:fixed; box-sizing:border-box; pointer-events:none; border:2px solid #a8c7fa; border-radius:20px; background:#a8c7fa26; }
    .snap-preview[hidden] { display:none!important; }
    .meeting-panel[data-gesture] { user-select:none; }
    .meeting-panel[data-gesture="move"] .move-handle { cursor:grabbing; }
  `;
  shadow.append(floatStyle);
  shadow.append(panelStyle, panel);
  launcherButton.setAttribute('aria-controls', panel.id);
  launcherButton.setAttribute('aria-expanded', 'false');
  const button = launcherButton;
  const hint = shadow.querySelector('.hint');
  let timer = null;
  let hintTimer = null;
  let alive = true;
  let ready = false;
  let panelOpen = false;
  let panelMode = 'docked';
  let dockSide = 'right';
  let dockWidth = 320;
  let sidebarWidth = null;
  let preferred = {x:80,y:96,width:340,height:500};
  let gesture = null,gestureFrame=null;
  let pendingSnap = null;
  let layoutInput = null;
  let previousMode = 'docked';
  let stageTransitionFrame=null,stageStartRect=null;
  let observedStage = null;
  let observedTiles = [];
  const presentationLayout=MeetSupportPresentation.create();
  const meetingSidebar=MeetSupportSidebar.create({host,icon:svg,schedule,refresh:reconcile,
    onToggle(wasOpen,side='right'){if(wasOpen){setPanelOpen(false);}else{sidebarWidth=null;applyMode(side==='left'?'docked-left':'docked');setPanelOpen(true);}reconcile();if(!wasOpen)close.focus({preventScroll:true});},
    onNativeOpen(){setPanelOpen(false,false);schedule();},
  });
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
    if(value === 'stage' && panelMode !== 'stage') previousMode = modeSelect.value === 'stage' ? (panelMode === 'floating' ? 'floating' : dockSide === 'left' ? 'docked-left' : 'docked') : modeSelect.value;
    panelMode = value === 'stage' || value === 'floating' ? value : 'docked';
    if(value !== 'stage') dockSide = value === 'docked-left' ? 'left' : 'right';
    modeSelect.value=value;
    panel.dataset.mode=panelMode;
    const expanded=panelMode==='stage';
    expandButton.setAttribute('aria-label',expanded?'Restaurar tamanho anterior':'Expandir para o palco da reunião');
    expandButton.title=expandButton.getAttribute('aria-label');
    expandButton.textContent=expanded?'❐':'⛶';
    expandButton.setAttribute('aria-pressed',String(expanded));
    if(fromNativeSidebar){
      // Let Meet commit closing its drawer before choosing the stage destination.
      // One frame is enough; waiting for its 500ms transition would serialize both moves.
      meetingSidebar.release();host.dataset.sidebar='false';panel.dataset.sidebar='false';
      Object.assign(panel.style,{left:`${start.x}px`,top:`${start.y}px`,width:`${start.width}px`,height:`${start.height}px`,maxHeight:`${start.height}px`});
      stageStartRect=start;
      stageTransitionFrame=requestAnimationFrame(()=>{stageTransitionFrame=null;if(alive&&panelOpen&&panelMode==='stage')reconcile();});
      return;
    }
    reconcile();
  }
  expandButton.addEventListener('click',()=>applyMode(panelMode==='stage'?previousMode:'stage'));
  heading.title='Duplo clique para expandir ou restaurar';
  heading.addEventListener('dblclick',()=>applyMode(panelMode==='stage'?previousMode:'stage'));
  panel.dataset.mode = panelMode;
  modeSelect.addEventListener('change',()=>applyMode(modeSelect.value));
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
      modeSelect.value = side === 'left' ? 'docked-left' : 'docked';
    }
    const resized=gesture.type!=='move';
    if(resized)reconcile();
    endGesture();
    reconcile();
    // The sidebar confirms the final native size after pointerup dispatch ends.
  }
  function startGesture(event, type, handle) {
    if (panelMode === 'stage' || event.button !== 0 || gesture) return;
    event.preventDefault();event.stopPropagation();
    const rect = box(panel);
    if (type === 'move' && panelMode === 'docked') {
      panelMode = 'floating'; panel.dataset.mode = panelMode; modeSelect.value = 'floating';
      // Move the host out of the drawer before capturing the pointer for undocking.
      meetingSidebar.release();
    }
    gesture = {id:event.pointerId,handle,type,startX:event.clientX,startY:event.clientY,rect};
    if (panelMode === 'floating') preferred = {...rect};
    handle.setPointerCapture(event.pointerId);
    panel.dataset.gesture = type;
    handle.focus({preventScroll:true});
    reconcile();
  }
  const handles = [[moveHandle,'move'],[resizeHandle,'se'],...edgeHandles.map(h=>[h,h.dataset.edge])];
  function updateGeometry(type, rect, dx, dy) {
    if (panelMode === 'docked') {
      // The outside edge stays anchored; dragging either vertical border changes width.
      const direction = type === 'w' ? -1 : 1;
      dockWidth = Math.max(260,rect.width+dx*direction);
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
      if(type!=='move'&&panelMode==='docked')meetingSidebar.commitSize();
    });
  }

  function visible(element) {
    if (element.closest('[aria-hidden="true"]')) return false;
    const r = element.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(element).visibility !== 'hidden';
  }
  const box = (e) => { const r = e.getBoundingClientRect(); return { x:r.x, y:r.y, width:r.width, height:r.height }; };
  function findNativeStage() {
    const tiles=[...document.querySelectorAll('[data-layout]')].filter(visible).map(element=>({element,...box(element)})).filter(r=>r.width>=48&&r.height>=40).sort((a,b)=>b.width*b.height-a.width*a.height);
    const mains=[...document.querySelectorAll('main,[role="main"]')].filter(visible).filter(e=>e.querySelector('[data-layout],video')&&!e.querySelector('button[aria-label="Leave call"],button[aria-label="Sair da chamada"],button[aria-label="Sair da ligação"]')).sort((a,b)=>{const x=box(a),y=box(b);return y.width*y.height-x.width*x.height;});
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
        if(parent.querySelector('button[aria-label="Leave call"],button[aria-label="Sair da chamada"],button[aria-label="Sair da ligação"]')) break;
        element=parent;rect=candidate;
        if(parent===main) break;
      }
      return {element,rect,root:main||element,neighbors:others,source:tiles[1]&&primary.width*primary.height<=tiles[1].width*tiles[1].height*1.35?'native-tile-slot':'dominant-tile-container'};
    }
    if(main) return {element:main,root:main,rect:box(main),neighbors:[],source:'native-main'};
    return {element:null,rect:null,source:'available-space-fallback'};
  }
  function reconcile() {
    if (!alive||stageTransitionFrame!==null) return;
    // Chrome can leave an old content-script observer alive after an unpacked reload.
    try { if (!chrome.runtime?.id) { destroy(); return; } chrome.runtime.getManifest(); } catch { destroy(); return; }
    const panelBefore=stageStartRect||(panelOpen&&panelMode==='stage'&&!panel.hidden?box(panel):null);
    stageStartRect=null;
    const fullscreen = document.fullscreenElement;
    if (fullscreen?.matches('video,canvas,iframe')) { presentationLayout.release(); meetingSidebar.release(); host.hidden = true; return; }
    const parent = meetingSidebar.mount() || fullscreen || document.body;
    if (!parent) return;
    if (host.parentElement !== parent) parent.append(host);
    const leave = [...document.querySelectorAll('button[aria-label="Leave call"],button[aria-label="Sair da chamada"],button[aria-label="Sair da ligação"]')].find(visible);
    const region = leave?.closest('[role="region"]');
    // A closing drawer remains visible while sliding out. It is not an obstacle
    // for the destination layout once its public control reports it closed.
    const panels = [...document.querySelectorAll('div[data-panel-id]')].filter(visible).filter(element=>{
      const control=[...document.querySelectorAll('button[data-panel-id]')].find(button=>button.dataset.panelId===element.dataset.panelId);
      return control?.getAttribute('aria-expanded')!=='false';
    }).map(box).filter(r => r.width > 200 && r.height > 120);
    if (!leave) setPanelOpen(false, false);
    if(panelMode!=='stage')presentationLayout.release();
    const sidebar=meetingSidebar.sync({enabled:panelOpen&&panelMode==='docked',side:dockSide,width:sidebarWidth,resizing:!!gesture&&gesture.type!=='move'});
    layoutInput = { width:innerWidth, height:innerHeight, controls:region ? box(region) : (leave ? box(leave) : null), panels, preferred, dockWidth, side:dockSide };
    const controlled=panelMode==='stage'&&panelOpen?presentationLayout.sync(layoutInput):null;
    if(!controlled) presentationLayout.release();
    const stage=controlled?{element:controlled.root,root:controlled.root,rect:controlled.rect,neighbors:controlled.elements.map(element=>({element})),source:controlled.source}:panelMode==='stage'?findNativeStage():{element:null,rect:null,source:''};
    const tilesToObserve=[stage.root,stage.element,...(stage.neighbors||[]).map(t=>t.element)].filter((e,i,list)=>e&&list.indexOf(e)===i);
    if(stage.root!==observedStage||tilesToObserve.length!==observedTiles.length||tilesToObserve.some((e,i)=>e!==observedTiles[i])) {
      stageObserver.disconnect();stageMutations.disconnect();observedStage=stage.root;observedTiles=tilesToObserve;
      for(const element of observedTiles) stageObserver.observe(element);
      if(observedStage) stageMutations.observe(observedStage,{subtree:true,childList:true,attributes:true,attributeFilter:['class','style','data-layout','hidden','aria-hidden']});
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
    panel.style.setProperty('--stage-square',`${Math.max(120,Math.min(560,dock.height-168))}px`);
    panel.hidden = !panelOpen || dock.hidden;
    panel.dataset.side = dockSide;
    panel.style.left = `${dock.x}px`;
    panel.style.top = `${dock.y}px`;
    panel.style.width = `${dock.width}px`;
    panel.style.maxHeight = `${dock.height}px`;
    panel.style.height = `${dock.height}px`;
    if(controlled)presentationLayout.syncSurface(panel,panelBefore,dock);
    snapPreview.hidden = !pendingSnap || !panelOpen;
    if (!snapPreview.hidden) {
      const preview = MeetSupportLayout.placePanel({...layoutInput,side:pendingSnap,dockWidth:dock.width});
      snapPreview.hidden = preview.hidden;
      Object.assign(snapPreview.style,{left:`${preview.x}px`,top:`${preview.y}px`,width:`${preview.width}px`,height:`${preview.height}px`});
    }
    const blockers = [...document.querySelectorAll('button,[role="button"],[role="dialog"]')].filter(visible).map(box);
    const p = MeetSupportLayout.placeLauncher({ width:innerWidth, height:innerHeight, controls:region ? box(region) : null, panels:[...panels, ...(!panel.hidden ? [box(panel)] : [])], blockers });
    launcherButton.hidden = !!sidebar || p.hidden;
    host.hidden = !!sidebar?.pending || (p.hidden && panel.hidden);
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
  async function connect() {
    try {
      const reply = await chrome.runtime.sendMessage({ type:'MEET_SUPPORT_READY' });
      ready = reply?.ready === true;
      button.disabled = false;
      if (!ready) showHint('Recarregue a aba para abrir o painel.');
    } catch {
      button.disabled = false;
      ready = false;
    }
  }
  function setPanelOpen(value, focus = true) {
    if (!value) { if(stageTransitionFrame!==null){cancelAnimationFrame(stageTransitionFrame);stageTransitionFrame=null;}stageStartRect=null;endGesture(); presentationLayout.release(); meetingSidebar.release(); host.dataset.sidebar='false'; launcherButton.hidden=false; }
    panelOpen = value;
    panel.hidden = !value;
    button.setAttribute('aria-expanded', String(value));
    if (focus) (value ? close : button).focus({ preventScroll:true });
  }
  button.addEventListener('click', () => {
    const leave = [...document.querySelectorAll('button[aria-label="Leave call"],button[aria-label="Sair da chamada"],button[aria-label="Sair da ligação"]')].find(visible);
    if (!leave) { showHint('O painel fica disponível depois de entrar na reunião.'); return; }
    if(!panelOpen&&panelMode==='docked'&&dockSide==='right')sidebarWidth=null;
    setPanelOpen(!panelOpen);
    reconcile();
    if (panelOpen && panel.hidden) showHint('Feche um painel do Meet para liberar espaço.');
  });
  close.addEventListener('click', () => { setPanelOpen(false); schedule(); });
  panel.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') { event.stopPropagation(); if(panelMode==='stage') { applyMode(previousMode); expandButton.focus({preventScroll:true}); } else { setPanelOpen(false); schedule(); } }
  });
  nativeButton.addEventListener('click', () => {
    if (!ready) { showHint('Recarregue a aba ou use o ícone da extensão.'); return; }
    chrome.runtime.sendMessage({ type:'MEET_SUPPORT_OPEN' }).then((reply) => {
      if (reply?.opened) { setPanelOpen(false); schedule(); }
      else showHint('Abra pelo ícone da extensão na barra do Chrome.');
    }).catch(() => showHint('Recarregue a aba para reconectar a extensão.'));
  });
  const observer = new MutationObserver(schedule);
  observer.observe(document.documentElement, { childList:true, subtree:true, attributes:true, attributeFilter:['aria-expanded','aria-hidden','hidden','data-panel-id'] });
  window.addEventListener('resize', schedule);
  window.visualViewport?.addEventListener('resize', schedule);
  document.addEventListener('fullscreenchange', schedule);
  document.addEventListener('transitionend', schedule, true);
  document.addEventListener('animationend', schedule, true);
  function onPageShow() { schedule(); void connect(); }
  window.addEventListener('pageshow', onPageShow);
  // On BFCache restore, pageshow re-registers the tab without retaining call state.
  function destroy() {
    if(stageTransitionFrame!==null)cancelAnimationFrame(stageTransitionFrame);stageTransitionFrame=null;stageStartRect=null;
    endGesture();
    alive = false;
    observer.disconnect();
    stageObserver.disconnect();
    stageMutations.disconnect();
    presentationLayout.destroy();
    meetingSidebar.destroy();
    clearTimeout(timer);
    clearTimeout(hintTimer);
    window.removeEventListener('resize', schedule);
    window.removeEventListener('pageshow', onPageShow);
    window.visualViewport?.removeEventListener('resize', schedule);
    document.removeEventListener('fullscreenchange', schedule);
    document.removeEventListener('transitionend', schedule, true);
    document.removeEventListener('animationend', schedule, true);
    host.remove();
    delete globalThis[KEY];
  }
  globalThis[KEY] = { version:VERSION, schedule, destroy };
  reconcile();
  void connect();
})();
