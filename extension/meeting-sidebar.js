/* A local entry in Meet's native side-panel slot; no private panel controller calls. */
(() => {
  'use strict';
  // moveBefore keeps the host's state (an iframe would otherwise reload) when both ends are connected.
  const moveInto=(parent,node)=>{if(node.isConnected&&parent.isConnected&&parent.moveBefore){try{parent.moveBefore(node,null);return;}catch{}}parent.append(node);};
  globalThis.MeetSupportMove=moveInto;
  // Meet's own elements come from meet-map.js (MeetMap), the one place that names them.
  const SEL=MeetMap.SEL,PANEL=MeetMap.PANEL;
  // leftShortcut: also show an entry at the bottom-left that docks the window on the left.
  // scheduleLeft: asks the window docked on the left (syncLeft) for a new layout pass.
  // onLeftNativeOpen: Meet opened its own left side panel, so the window docked there gives way.
  function create({host,icon,label='Window',onToggle,onNativeOpen,onLeftNativeOpen,schedule,refresh,scheduleLeft,leftShortcut=false}) {
    const key=`support-${crypto.randomUUID()}`;
    for(const stale of document.querySelectorAll('#meet-support-sidebar-entry'))stale.remove();
    const entry=document.createElement('span');entry.id='meet-support-sidebar-entry';
    const shadow=entry.attachShadow({mode:'open'}),style=document.createElement('style');
    style.textContent=':host{display:inline-flex;align-items:center;justify-content:center;flex:0 0 48px;width:48px;height:48px;align-self:center}button{all:unset;box-sizing:border-box;display:grid;place-items:center;width:44px;height:44px;border-radius:50%;color:var(--me-e3e3e3,#e3e3e3);cursor:pointer;transition:background-color 120ms,color 120ms}button:hover{background:color-mix(in srgb,currentColor 8%,transparent)}button:is([data-open="true"],[aria-expanded="true"]){background:var(--me-a8c7fa,#a8c7fa);color:var(--me-062e6f,#062e6f)}button:is([data-open="true"],[aria-expanded="true"]):hover{background:color-mix(in srgb,var(--me-a8c7fa,#a8c7fa) 92%,var(--me-062e6f,#062e6f))}button:focus-visible{outline:3px solid var(--me-a8c7fa,#a8c7fa);outline-offset:1px}svg{width:24px;height:24px;pointer-events:none}';
    const button=document.createElement('button');button.type='button';button.title=label;button.setAttribute('aria-label',label);button.setAttribute('aria-expanded','false');button.append(icon.cloneNode(true));shadow.append(style,button);
    for(const stale of document.querySelectorAll('#meet-support-left-nav'))stale.remove();
    const leftNav=document.createElement('nav');leftNav.id='meet-support-left-nav';leftNav.dataset.meetEnhancerOwned='left-nav';leftNav.setAttribute('aria-label',`${label}: left shortcuts`);
    const leftShadow=leftNav.attachShadow({mode:'open'}),leftStyle=document.createElement('style');
    // The shortcut floats on its own: a pill in the theme's colors (the --me-* variables follow theme.js).
    leftStyle.textContent=style.textContent.replace(':host{',':host{position:fixed;z-index:2147483000;box-sizing:border-box;border-radius:28px;background:var(--me-2d2e31,#2d2e31);box-shadow:var(--me-panel-shadow,0 1px 3px #0000004d,0 4px 8px 3px #00000026);')+':host([hidden]){display:none!important}';
    const leftButton=button.cloneNode(true);leftButton.setAttribute('aria-label',`${label} (left)`);leftButton.title=`${label} (left)`;leftShadow.append(leftStyle,leftButton);
    const resizeSheet=document.createElement('style');let preview=null,resizeFrame=null;
    const sheet=document.createElement('style');
    const fitSheet=document.createElement('style');
    let aside=null,wrapper=null,main=null,active=false,nativeWidth=360,bootstrap=null;
    const saved=new Map();
    let nativeRequested=false,nativeDriving=false,nativeControl=null,nativeStarted=0,lastNativeWidth=0,readyFrame=null,readyTimeout=null;
    const nativeMounts=new MutationObserver(()=>{
      if(nativeRequested&&readyFrame===null)readyFrame=requestAnimationFrame(()=>{readyFrame=null;if(nativeRequested)(refresh||schedule)();});
    });
    const toolsControl=()=>MeetMap.toolsButton();
    function drive(control){nativeDriving=true;try{control.click();}finally{nativeDriving=false;}lastActivation=performance.now();}
    // Meet measures its drawer when a panel opens or switches. Closing and reopening the open panel in one
    // task makes it measure again, but Meet drops a press that comes within ~500 ms of the last one and the
    // panel then stays closed. So: only after that interval; false means "too soon", and callers retry.
    let lastActivation=0;
    const reopenWait=()=>Math.max(0,650-(performance.now()-lastActivation));
    function reopen(control){
      if(reopenWait()>0||control?.getAttribute('aria-expanded')!=='true')return false;
      nativeDriving=true;try{control.click();control.click();}finally{nativeDriving=false;}
      lastActivation=performance.now();return true;
    }
    let watchedMain=null,watchedTiles=[];
    const nativeChanges=new MutationObserver(()=>schedule());
    const nativeSizes=new ResizeObserver(()=>schedule());
    const rect=e=>{const r=e.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height};};
    function mark(e,name,value){if(!saved.has(e))saved.set(e,new Map());if(!saved.get(e).has(name))saved.get(e).set(name,e.getAttribute(name));e.setAttribute(name,value);}
    function locate(){
      const panel=document.querySelector(SEL.panelContent(PANEL.chat,PANEL.tools));
      // Meet mounts panel content lazily. An empty right-hand aside is a valid slot.
      const known=panel?.closest(SEL.aside);
      const found=known&&rect(known).height>120?known:[...document.querySelectorAll(SEL.aside)].find(e=>{
        if(e.hasAttribute('data-meet-support-owned-sidebar'))return false;
        const r=rect(e);return r.width>=220&&r.width<=640&&r.height>120&&r.x>=innerWidth/2;
      });
      const nav=MeetMap.REGIONS.panelNav();
      if(nav){const parent=[...nav.children].find(e=>getComputedStyle(e).display.includes('flex'))||nav;if(entry.parentElement!==parent)parent.append(entry);
        let previous=entry;for(const extra of extras){if(previous.nextElementSibling!==extra)previous.after(extra);previous=extra;}}
      else{entry.remove();for(const extra of extras)extra.remove();}
      const leave=MeetMap.leave();
      if(leftShortcut&&nav&&leave){
        const r=rect(nav),appearance=getComputedStyle(nav),height=r.height||56,width=48+(parseFloat(appearance.paddingLeft)||4)+(parseFloat(appearance.paddingRight)||4);
        const x=Math.max(8,innerWidth-r.x-r.width);let y=r.y;
        const controls=leave.closest(SEL.region);if(controls){const c=rect(controls);if(c.x<x+width+8&&c.x+c.width>x&&c.y<y+height&&c.y+c.height>y)y=c.y-height-8;}
        const values={left:`${x}px`,top:`${Math.max(8,y)}px`,width:`${width}px`,height:`${height}px`,padding:'4px'};
        for(const [name,value] of Object.entries(values))if(leftNav.style[name]!==value)leftNav.style[name]=value;
        if(leftNav.parentElement!==(document.fullscreenElement||document.body))(document.fullscreenElement||document.body).append(leftNav);
        leftNav.hidden=false;
      }else{leftNav.hidden=true;}
      return found;
    }
    // Resolved from Meet's own aside (runtime capture: native-drawer-motion.json).
    const observedMotion={transitionProperty:'transform, height',transitionDuration:'0.5s, 0.5s',transitionDelay:'0s, 0s',transitionTimingFunction:'cubic-bezier(0.4, 0, 0.2, 1), cubic-bezier(0.4, 0, 0.2, 1)'};
    function nativeMotion(){
      const source=[...document.querySelectorAll(SEL.aside)].find(e=>!e.hasAttribute('data-meet-support-owned-sidebar')&&getComputedStyle(e).transitionProperty.split(',').some(p=>p.trim()==='transform'));
      if(!source)return matchMedia('(prefers-reduced-motion: reduce)').matches?{...observedMotion,transitionDuration:'0s, 0s'}:observedMotion;
      const style=getComputedStyle(source);return Object.fromEntries(Object.keys(observedMotion).map(name=>[name,style[name]]));
    }
    function prepareSlot(){
      if(!bootstrap?.isConnected){
        bootstrap=document.createElement('div');bootstrap.id='meet-support-sidebar-bootstrap';
        const slot=document.createElement('aside');slot.setAttribute('data-meet-support-owned-sidebar','true');
        Object.assign(slot.style,{position:'relative',width:'360px',height:'100%',overflow:'hidden',display:'flex',borderRadius:'20px',border:'1px solid #5f636855',boxSizing:'border-box',transform:'translateX(376px)',...nativeMotion()});
        bootstrap.append(slot);document.body.append(bootstrap);
      }
      const area=rect(main);
      Object.assign(bootstrap.style,{position:'fixed',top:`${area.y}px`,height:`${area.height}px`,right:'0',width:'376px',paddingRight:'16px',boxSizing:'border-box'});
      return bootstrap.firstElementChild;
    }
    const PREVIEW_MARKS=['data-meet-support-live-resize','data-meet-support-resize-tile','data-meet-support-resize-unclip'];
    function clearPreview(){
      if(resizeFrame!==null)cancelAnimationFrame(resizeFrame);resizeFrame=null;resizeSheet.remove();preview=null;
      for(const [element,attributes] of saved)for(const name of PREVIEW_MARKS)if(attributes.has(name)){
        const value=attributes.get(name);if(value===null)element.removeAttribute(name);else element.setAttribute(name,value);
        attributes.delete(name);if(!attributes.size)saved.delete(element);
      }
    }
    // Live resize, for both docks: while the edge is dragged, the tiles are pinned and laid out in the
    // new main area every frame; on release Meet measures again and the preview goes once it settled.
    // side 'right': Meet's drawer grows, main shrinks from the right. 'left': our left panel grows,
    // main shrinks from the left.
    function startPreview(side='right'){
      if(preview)return;
      const root=MeetMap.stage();
      if(!root)return;
      const tiles=[...root.querySelectorAll(SEL.tile)].filter(e=>!e.parentElement?.closest(SEL.tile)).filter(e=>{const r=rect(e);return r.width>0&&r.height>0&&!e.closest('[aria-hidden="true"]')&&getComputedStyle(e).visibility!=='hidden';});
      const area=rect(root),items=[];
      for(const [index,tile] of tiles.entries()){
        let wrapper=tile;
        for(let parent=tile.parentElement;parent&&parent!==root;parent=parent.parentElement){
          if(tiles.some(other=>other!==tile&&parent.contains(other)))break;
          const r=rect(parent);if(r.width>0&&r.height>0)wrapper=parent;
        }
        const r=rect(wrapper),floating=r.width<area.width*.35&&r.height<area.height*.4&&tiles.some(other=>other!==tile&&MeetSupportLayout.overlap(r,rect(other),0));
        const token=`${key}-${index}`;mark(wrapper,'data-meet-support-resize-tile',token);
        for(let parent=wrapper.parentElement;parent;parent=parent.parentElement){mark(parent,'data-meet-support-resize-unclip',key);if(parent===root)break;}
        items.push({element:wrapper,token,rect:r,floating});
      }
      mark(root,'data-meet-support-live-resize',key);
      preview={side,root,area,items,width:side==='left'?leftCommitted:rect(aside).width,nativeRight:parseFloat(root.style.right)||parseFloat(getComputedStyle(root).right)||0,phase:'dragging'};
      document.head.append(resizeSheet);
    }
    function renderPreview(){
      if(!preview||preview.phase==='restoring')return;
      const {area,items,root}=preview,left=preview.side==='left',delta=(left?leftWidth:rect(aside).width)-preview.width;
      const target={x:area.x+(left?delta:0),y:area.y,width:Math.max(0,area.width-delta),height:area.height};
      const css=[`[data-meet-support-live-resize="${key}"]{left:${target.x}px!important;top:${target.y}px!important;right:auto!important;bottom:auto!important;width:${target.width}px!important;height:${target.height}px!important}`,
        `[data-meet-support-live-resize="${key}"],[data-meet-support-live-resize="${key}"] *{transition:none!important}`,
        `[data-meet-support-resize-unclip="${key}"]{contain:none!important;transform:none!important;overflow:visible!important}`];
      for(const item of items){
        const r=item.rect;let x,w;
        if(item.floating){w=r.width;x=target.x+target.width-(area.x+area.width-r.x-r.width)-w;}
        else{x=target.x+(r.x-area.x)*target.width/area.width;w=r.width*target.width/area.width;}
        css.push(`[data-meet-support-resize-tile="${item.token}"]{position:fixed!important;inset:auto!important;left:${x}px!important;top:${r.y}px!important;width:${w}px!important;height:${r.height}px!important;min-width:0!important;max-width:none!important;margin:0!important;transform:none!important;translate:none!important;scale:none!important;box-sizing:border-box!important;transition:none!important}`);
      }
      const value=css.join('\n');if(resizeSheet.textContent!==value)resizeSheet.textContent=value;
    }
    // Meet writes tile geometry inline from its own async layout pass (with 0.5s
    // width/left transitions). Track those writes so the guard outlives them.
    const nativeLayoutSignature=()=>preview?[preview.root.style.cssText,...preview.items.map(item=>item.element.style.cssText),...[...preview.root.children].map(e=>e.style.cssText)].join('|'):'';
    function fitsTarget(){
      // Every native (inline) tile box must lie inside the committed main width.
      const width=rect(preview.root).width;
      return preview.items.every(item=>{const s=item.element.style,left=parseFloat(s.left),w=parseFloat(s.width);return !Number.isFinite(left)||!Number.isFinite(w)||left+w<=width+2;});
    }
    function finishPreview(){
      if(!preview||preview.phase!=='dragging')return;
      preview.phase='settling';preview.started=performance.now();
      const guard=`[data-meet-support-live-resize="${key}"],[data-meet-support-live-resize="${key}"] *{transition:none!important}`;
      let signature=null,stable=0,changed=false;
      // Counts consecutive frames without any native inline-geometry write.
      function quiet(){const next=nativeLayoutSignature();if(signature!==null&&next!==signature)changed=true;stable=next===signature?stable+1:0;signature=next;return stable;}
      const left=preview.side==='left';
      resizeFrame=requestAnimationFrame(()=>{
        resizeFrame=null;if(!preview)return;
        // Commit: the right drawer refreshes its host; the left panel makes Meet measure its new reserve.
        if(left){const d=openDrawer();if(d&&!measuredNow(d))leftRemeasure(d);}else commitSize();
        signature=nativeLayoutSignature();
        function settle(){
          resizeFrame=null;if(!preview)return;
          const elapsed=performance.now()-preview.started,frames=quiet();
          const control=left?null:toolsControl(),desired=preview.nativeRight+(left?0:rect(aside).width-preview.width);
          const opened=left||(control?.getAttribute('aria-expanded')==='true'&&Math.abs((parseFloat(preview.root.style.right)||0)-desired)<2);
          if((opened&&frames>=3&&(changed||(!left&&fitsTarget())||elapsed>(left?700:600)))||elapsed>1500){
            // Remove preview geometry while native transitions stay disabled, so
            // Meet's final inline layout applies instantly instead of tweening.
            preview.phase='restoring';preview.restored=performance.now();resizeSheet.textContent=guard;
            for(const animation of preview.root.getAnimations({subtree:true}))if(animation instanceof CSSTransition)animation.finish();
            stable=0;signature=nativeLayoutSignature();
            resizeFrame=requestAnimationFrame(restore);
          }else{
            if(!left&&control?.getAttribute('aria-expanded')!=='true'&&performance.now()-(preview.lastOpenAttempt||0)>100){preview.lastOpenAttempt=performance.now();drive(control||nativeControl);}
            resizeFrame=requestAnimationFrame(settle);
          }
        }
        function restore(){
          // Release the guard only after Meet stops rewriting tile geometry.
          resizeFrame=null;if(!preview)return;
          if(quiet()>=4||performance.now()-preview.restored>1000){clearPreview();(refresh||schedule)();}
          else resizeFrame=requestAnimationFrame(restore);
        }
        resizeFrame=requestAnimationFrame(settle);
      });
    }
    function clearLayout(){
      if(preview?.side!=='left')clearPreview();
      if(aside&&host.parentElement===aside)moveInto(document.fullscreenElement||document.body,host);
      active=false;button.setAttribute('aria-expanded','false');button.removeAttribute('aria-busy');
      nativeChanges.disconnect();nativeSizes.disconnect();watchedMain=null;watchedTiles=[];
      if(bootstrap?.contains(aside)){bootstrap.remove();bootstrap=null;}
      if(sheet.textContent)sheet.textContent='';sheet.remove();if(fitSheet.textContent)fitSheet.textContent='';fitSheet.remove();
      // A live resize of the left dock keeps its marks: this runs whenever the right dock is idle.
      const keep=preview?.side==='left'?PREVIEW_MARKS:[];
      for(const[e,attrs]of saved){for(const[name,value]of attrs){if(keep.includes(name))continue;if(value===null)e.removeAttribute(name);else e.setAttribute(name,value);attrs.delete(name);}if(!attrs.size)saved.delete(e);}
    }
    function release({keepNative=false}={}){
      const control=nativeControl,owned=nativeRequested;
      const restoreWidth=owned&&keepNative&&aside&&Math.abs(bare(()=>rect(aside).width)-nativeWidth)>.5;
      nativeRequested=false;nativeMounts.disconnect();clearTimeout(readyTimeout);readyTimeout=null;if(readyFrame!==null)cancelAnimationFrame(readyFrame);readyFrame=null;
      // Close through the same public control before exposing its underlying content.
      // With the left dock open, Meet's drawer stays open (off-screen) to keep reserving its width.
      const closing=owned&&!keepNative&&control?.isConnected&&control.getAttribute('aria-expanded')==='true';
      if(closing){if(leftOn)leftSpacer=true;else drive(control);}
      clearLayout();
      if(owned&&!keepNative&&leftOn)updateLeft();
      if(restoreWidth&&control?.isConnected)reopen(control);
    }
    let commitTimer=null;
    function commitSize(){
      if(preview?.phase==='dragging'&&preview.side==='right')return false;
      if(!nativeRequested||!nativeControl||!aside||nativeControl.getAttribute('aria-expanded')!=='true')return false;
      const width=bare(()=>rect(aside).width);if(Math.abs(width-lastNativeWidth)<.5)return false;
      // Meet measures the drawer on activation; a same-task refresh preserves its own layout engine.
      if(!reopen(nativeControl)){clearTimeout(commitTimer);commitTimer=setTimeout(()=>{if(commitSize())(refresh||schedule)();},reopenWait()+20);return false;}
      lastNativeWidth=width;if(leftOn)leftMeasured={aside,width:rect(wrapper).width};return true;
    }
    function beginNativeRequest(){
      if(nativeRequested)return;
      release();nativeRequested=true;nativeControl=null;nativeStarted=performance.now();button.setAttribute('aria-expanded','true');button.setAttribute('aria-busy','true');
      mark(document.documentElement,'data-meet-support-native-sidebar',key);
      nativeMounts.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['aria-expanded']});
      sheet.textContent=`html[data-meet-support-native-sidebar="${key}"] ${SEL.panelContent(PANEL.tools)}{visibility:hidden!important;pointer-events:none!important}`;
      document.head.append(sheet);
      readyTimeout=setTimeout(()=>{if(nativeRequested&&!active){release({keepNative:true});onNativeOpen();}},5000);
    }
    const pendingNative=()=>({pending:true,nativeHost:true,rect:{x:innerWidth-376,y:64,width:358,height:Math.max(180,innerHeight-156)},source:'meeting-sidebar-native-host'});
    function syncNative({enabled,width=null,resizing=false},control){
      locate();
      if(!enabled){release();return null;}
      beginNativeRequest();
      if(!nativeControl){nativeControl=control;if(control.getAttribute('aria-expanded')!=='true')drive(control);}
      nativeControl=control;
      if(control.getAttribute('aria-expanded')!=='true'&&!(preview&&active)){
        if(active||performance.now()-nativeStarted>5000){release({keepNative:true});onNativeOpen();return null;}
        return {pending:true,nativeHost:true,rect:{x:innerWidth-376,y:64,width:358,height:Math.max(180,innerHeight-156)},source:'meeting-sidebar-native-host'};
      }
      const tool=MeetMap.panelContent(PANEL.tools),container=tool?.closest(SEL.aside)||(preview&&aside?.isConnected?aside:null);
      if((!tool&&!preview)||!container||rect(container).height<120)return {pending:true,nativeHost:true,rect:{x:innerWidth-376,y:64,width:358,height:Math.max(180,innerHeight-156)},source:'meeting-sidebar-native-host'};
      aside=container;wrapper=aside.parentElement;
      const first=!active;
      if(first){nativeWidth=bare(()=>rect(aside).width)||360;lastNativeWidth=nativeWidth;}
      mark(aside,'data-meet-support-native-host',key);if(tool)mark(tool,'inert','');
      if(resizing)startPreview('right');
      let css=`html[data-meet-support-native-sidebar="${key}"] ${SEL.panelContent(PANEL.tools)}{visibility:hidden!important;pointer-events:none!important}`;
      // Chromium 156 crashes when a window holding an iframe is moved into one of Meet's panels whose
      // size we changed: the move happens at Meet's own size, and ours comes back on the next pass.
      const moving=host.parentElement!==aside;
      if(width!==null&&!moving){
        const range=limits('right'),size=Math.round(Math.max(range.min,Math.min(width,range.max)));mark(wrapper,'data-meet-support-native-host-wrap',key);
        css+=`[data-meet-support-native-host="${key}"]{--panel-width:${size}px!important;width:${size}px!important}[data-meet-support-native-host-wrap="${key}"]{box-sizing:border-box!important;width:${size+16}px!important;right:0!important;left:auto!important}`;
      }
      if(sheet.textContent!==css)sheet.textContent=css;
      active=true;clearTimeout(readyTimeout);readyTimeout=null;button.setAttribute('aria-expanded','true');button.removeAttribute('aria-busy');
      if(moving){moveInto(aside,host);if(width!==null)requestAnimationFrame(()=>(refresh||schedule)());}
      if(first&&leftOn)(scheduleLeft||schedule)();
      const outer=rect(aside),style=getComputedStyle(aside),n=p=>(parseFloat(p)||0);
      const left=n(style.borderLeftWidth)+n(style.paddingLeft),right=n(style.borderRightWidth)+n(style.paddingRight),top=n(style.borderTopWidth)+n(style.paddingTop),bottom=n(style.borderBottomWidth)+n(style.paddingBottom);
      if(preview?.side==='right'){renderPreview();if(!resizing)finishPreview();}
      else if((first&&width!==null)||(width===null&&Math.abs(lastNativeWidth-nativeWidth)>.5))commitSize();
      return {nativeHost:true,rect:{x:outer.x+left,y:outer.y+top,width:outer.width-left-right,height:outer.height-top-bottom},radius:Math.max(0,n(style.borderTopLeftRadius)-Math.max(left,top)),source:'meeting-sidebar-native-host'};
    }
    function closeNativePanels(){
      const container=locate();if(!container)return;
      for(const control of document.querySelectorAll(SEL.panelButton())) {
        if(control.getAttribute('aria-expanded')==='true'&&container.querySelector(SEL.panelContent(CSS.escape(MeetMap.panelId(control))))){control.click();return;}
      }
      for(const panel of container.querySelectorAll(SEL.panelContent())) {
        if(panel.getBoundingClientRect().width<200)continue;
        const close=panel.querySelector(SEL.panelClose);
        if(close){close.click();return;}
      }
    }
    button.addEventListener('click',()=>{if(!active&&!nativeRequested&&!toolsControl())closeNativePanels();onToggle(active||nativeRequested,'right');});
    leftButton.addEventListener('click',()=>onToggle(leftOn,'left'));
    function onClick(event){
      if(nativeDriving)return;
      const path=event.composedPath(),control=path.find(e=>e instanceof Element&&e.matches(SEL.panelButton()));
      if(control&&!leftOn)lastActivation=performance.now();
      if(leftOn&&leftIntercept(event,control,path))return;
      if(nativeRequested&&control&&[PANEL.chat,PANEL.tools].includes(MeetMap.panelId(control))){
        const tools=MeetMap.panelId(control)===PANEL.tools&&control.getAttribute('aria-expanded')==='true';
        release({keepNative:true});onNativeOpen();
        if(tools){event.preventDefault();event.stopImmediatePropagation();}
        return;
      }
      if(active&&control){release();onNativeOpen();}
    }
    document.addEventListener('click',onClick,true);
    function syncFallback({enabled,width=null}){
      main=MeetMap.stage();
      const found=locate()||(enabled&&main?prepareSlot():null);
      if(aside!==found){release();aside=found;wrapper=aside?.parentElement;if(aside)nativeWidth=rect(aside).width||360;}
      if(!enabled||!aside||!wrapper){release();return null;}
      if(active&&[...document.querySelectorAll(SEL.panelButton())].some(control=>control.getAttribute('aria-expanded')==='true'&&aside.querySelector(SEL.panelContent(CSS.escape(MeetMap.panelId(control)))))){release();onNativeOpen();return null;}
      if(!main){release();return null;}
      const size=Math.max(220,Math.min(width||nativeWidth,innerWidth-32));
      const reserve=size+16,canReserve=innerWidth-reserve-32>=220;
      mark(aside,'data-meet-support-sidebar',key);mark(wrapper,'data-meet-support-sidebar-wrap',key);mark(main,'data-meet-support-sidebar-main',key);
      let css=`[data-meet-support-sidebar="${key}"]{transform:none!important;translate:none!important;width:${size}px!important;min-width:0!important;max-width:none!important;visibility:visible!important;opacity:1!important;pointer-events:auto!important;}[data-meet-support-sidebar-wrap="${key}"]{box-sizing:border-box!important;width:${reserve}px!important;left:auto!important;right:0!important;} ${canReserve?`[data-meet-support-sidebar-main="${key}"]{width:calc(100% - ${reserve+32}px)!important;max-width:calc(100% - ${reserve+32}px)!important;right:${reserve+16}px!important;transition:none!important;}`:''}`;
      if(sheet.textContent!==css)sheet.textContent=css;
      if(!sheet.isConnected)document.head.append(sheet);
      // Meet may continue calculating camera sizes from its internal closed-panel state.
      // Fit its existing visual groups into the reserved main area without changing media.
      if(fitSheet.sheet)fitSheet.sheet.disabled=true;
      const groups=[...main.children].filter(e=>e.matches(SEL.tile)||e.querySelector(SEL.tile)).map(element=>({element,...rect(element)})).filter(r=>r.width>0&&r.height>0);
      if(fitSheet.sheet)fitSheet.sheet.disabled=false;
      const liveGroups=new Set(groups.map(r=>r.element));
      for(const[element,attrs]of saved)if(attrs.has('data-meet-support-sidebar-fit')&&!liveGroups.has(element)){
        const original=attrs.get('data-meet-support-sidebar-fit');if(original===null)element.removeAttribute('data-meet-support-sidebar-fit');else element.setAttribute('data-meet-support-sidebar-fit',original);
        attrs.delete('data-meet-support-sidebar-fit');if(!attrs.size)saved.delete(element);
      }
      const area=rect(main),fit=[];
      if(groups.length){
        const left=Math.min(...groups.map(r=>r.x)),top=Math.min(...groups.map(r=>r.y));
        const naturalWidth=Math.max(...groups.map(r=>r.x+r.width))-left,naturalHeight=Math.max(...groups.map(r=>r.y+r.height))-top;
        const scale=Math.min(1,Math.max(0,area.width-8)/naturalWidth,Math.max(0,area.height-8)/naturalHeight);
        const originX=area.x+(area.width-naturalWidth*scale)/2,originY=area.y+(area.height-naturalHeight*scale)/2;
        for(const [index,r]of groups.entries()){
          const token=`${key}-${index}`;mark(r.element,'data-meet-support-sidebar-fit',token);
          fit.push(`[data-meet-support-sidebar-fit="${token}"]{position:fixed!important;inset:auto!important;left:${originX+(r.x-left)*scale}px!important;top:${originY+(r.y-top)*scale}px!important;width:${r.width}px!important;height:${r.height}px!important;transform:scale(${scale})!important;transform-origin:0 0!important;translate:none!important;scale:none!important;transition:none!important;animation:none!important;}`);
        }
      }
      const fitCss=fit.join('\n');if(fitSheet.textContent!==fitCss)fitSheet.textContent=fitCss;if(!fitSheet.isConnected)document.head.append(fitSheet);
      active=true;button.setAttribute('aria-expanded','true');
      if(host.parentElement!==aside)moveInto(aside,host);
      const tiles=[...main.querySelectorAll(SEL.tile)];
      if(watchedMain!==main||tiles.length!==watchedTiles.length||tiles.some((e,i)=>e!==watchedTiles[i])){
        nativeChanges.disconnect();nativeSizes.disconnect();watchedMain=main;watchedTiles=tiles;
        nativeChanges.observe(main,{subtree:true,childList:true,attributes:true,attributeFilter:['style','class',MeetMap.ATTR.tile,'hidden','aria-hidden']});
        nativeSizes.observe(main);for(const tile of tiles)nativeSizes.observe(tile);
      }
      // Match the chat's visible content box; the aside supplies the outer border.
      const outer=rect(aside),appearance=getComputedStyle(aside);
      const inset={left:(parseFloat(appearance.borderLeftWidth)||0)+(parseFloat(appearance.paddingLeft)||0),right:(parseFloat(appearance.borderRightWidth)||0)+(parseFloat(appearance.paddingRight)||0),top:(parseFloat(appearance.borderTopWidth)||0)+(parseFloat(appearance.paddingTop)||0),bottom:(parseFloat(appearance.borderBottomWidth)||0)+(parseFloat(appearance.paddingBottom)||0)};
      const visual={x:outer.x+inset.left,y:outer.y+inset.top,width:outer.width-inset.left-inset.right,height:outer.height-inset.top-inset.bottom};
      return {rect:visual,radius:Math.max(0,(parseFloat(appearance.borderTopLeftRadius)||0)-Math.max(inset.left,inset.top)),source:aside.hasAttribute('data-meet-support-owned-sidebar')?'meeting-sidebar-bootstrap':'meeting-sidebar-slot'};
    }
    // ---- Left dock: the window docked on the left lives in Meet's own left side panel
    // (aside[data-shell-id="2"], which Meet keeps closed with a transform). Opening it only cancels that
    // transform, so Meet's own transition slides it in. It stays open next to any panel on the right.
    // Meet sizes main only from its right-hand drawer, measured when a panel opens or switches. So that
    // drawer also carries the left panel's width: Meet measures the drawer's container (which ignores
    // the pointer), so a shown panel (chat, people, our right window) keeps its size and only that container
    // gets the left panel's width as padding; with no panel, Meeting tools stays open off-screen at the left
    // panel's width. Meet then computes main at the right width; we only move main to the right,
    // and main's own left/right transition animates it.
    const leftSheet=document.createElement('style'),leftSlideSheet=document.createElement('style'),leftMainSheet=document.createElement('style'),leftShellSheet=document.createElement('style'),leftSaved=new Map();
    let leftDock=null,leftNative=false,leftHost=null,leftOn=false,leftInput=null,leftWidth=360,leftCommitted=360,leftLook=null,leftGeo=null,leftHideTimer=null;
    // leftSpacer: Meet's drawer stays open but slid out, only reserving width. leftMeasured: the drawer width Meet last measured.
    let leftSpacer=false,leftSpacerAt=0,leftMeasured=null,leftTimer=null,leftWatched=null,leftCheck=false;
    const leftWatch=new MutationObserver(()=>(scheduleLeft||schedule)());
    const px=v=>{const n=parseFloat(v);return Number.isFinite(n)?n:null;};
    const findMain=MeetMap.stage;
    const rightOwns=()=>nativeRequested||active;
    const leftReserve=()=>leftCommitted+16;
    // Resize limits, also used by the window's drag (ui.js) so its edge stops where the layout does:
    // never narrower than Meet's own panels (the chat), and never so wide that the videos between the
    // two sides get less than MIN_STAGE px, counting whatever the other side holds.
    const MIN_STAGE=320;
    function limits(side){
      const min=MeetMap.panelWidth(),main=findMain();
      let max;
      if(side==='left'){
        // From the panels' own widths, not Meet's inset: that one passes through other values while a
        // panel opens or switches, and would shrink the left for good.
        const geo=main?mainGeo(main):{left:16},d=openDrawer();
        const right=active&&aside?.isConnected?rect(aside).width+32:d&&!(leftSpacer&&!rightOwns())?rect(d.aside).width+32:16;
        max=innerWidth-geo.left-16-right-MIN_STAGE;
        // The left panel runs down beside Meet's bottom bar (microphone, camera...): its edge stops 16 px
        // before the bar's first button, Meet's own gap.
        const bar=[...(MeetMap.REGIONS.controls()?.querySelectorAll('button')||[])].filter(MeetMap.visible).map(b=>b.getBoundingClientRect().x);
        if(bar.length)max=Math.min(max,Math.min(...bar)-16-geo.left);
      }else max=innerWidth-(leftGeo?.left??16)-(leftOn?leftReserve():0)-32-MIN_STAGE;
      return {min,max:Math.max(min,Math.floor(max))};
    }
    // Sizes without the left dock's drawer rules (they only change width/border, which Meet does not animate).
    function bare(fn){const was=leftSheet.disabled;leftSheet.disabled=true;try{return fn();}finally{leftSheet.disabled=was;}}
    function leftMark(e,name,value){if(!leftSaved.has(e))leftSaved.set(e,new Map());if(!leftSaved.get(e).has(name))leftSaved.get(e).set(name,e.getAttribute(name));if(e.getAttribute(name)!==value)e.setAttribute(name,value);}
    function leftUnmark(e,name){const attrs=leftSaved.get(e);if(!attrs?.has(name))return;const value=attrs.get(name);if(value===null)e.removeAttribute(name);else e.setAttribute(name,value);attrs.delete(name);if(!attrs.size)leftSaved.delete(e);}
    function leftRestore(){for(const[e,attrs]of leftSaved)for(const[name,value]of attrs){if(value===null)e.removeAttribute(name);else e.setAttribute(name,value);}leftSaved.clear();}
    // The Meet panel currently open in the right-hand drawer.
    function openDrawer(){
      for(const control of document.querySelectorAll(SEL.panelButton())){
        if(control.getAttribute('aria-expanded')!=='true')continue;
        const id=MeetMap.panelId(control),found=document.querySelector(SEL.panelContent(CSS.escape(id)))?.closest(SEL.aside);
        if(found?.parentElement&&found.getAttribute(MeetMap.ATTR.shellId)!==MeetMap.SHELL_ID.left)return {control,id,aside:found,wrapper:found.parentElement};
      }
      return null;
    }
    // What Meet measures: the container's width (+16 px).
    const drawerWidth=d=>rect(d.wrapper).width;
    const measuredNow=d=>!!leftMeasured&&leftMeasured.aside===d.aside&&Math.abs(leftMeasured.width-drawerWidth(d))<=.5;
    function leftLater(){if(leftTimer===null)leftTimer=setTimeout(()=>{leftTimer=null;if(leftOn){updateLeft();(scheduleLeft||schedule)();}},reopenWait()+20);}
    function leftRemeasure(d){
      if(reopen(d.control)){leftMeasured={aside:d.aside,width:drawerWidth(d)};if(d.aside===aside&&nativeRequested)lastNativeWidth=bare(()=>rect(aside).width);}
      else leftLater();
    }
    function readLook(){
      const native=[...document.querySelectorAll(SEL.aside)].find(e=>!e.hasAttribute('data-meet-support-owned-sidebar')&&getComputedStyle(e).transitionProperty.split(',').some(p=>p.trim()==='transform'));
      // Observed on Meet's aside (left-sidebar-native-reference.json) when no drawer is in the page yet.
      if(!native)return {background:'rgb(32, 33, 36)',radius:'20px',border:'0.909091px solid rgba(0, 0, 0, 0)',shadow:'none',width:360,z:''};
      const s=getComputedStyle(native);
      return {background:s.backgroundColor,radius:s.borderTopLeftRadius,border:`${s.borderTopWidth} ${s.borderTopStyle} ${s.borderTopColor}`,shadow:s.boxShadow,width:Math.max(260,bare(()=>rect(native).width)||360),z:native.parentElement?getComputedStyle(native.parentElement).zIndex:''};
    }
    // The aside's own transform transition (the drawer's motion), also applied to top/bottom like main's.
    function leftMotion(){
      const m=nativeMotion(),props=m.transitionProperty.split(',').map(p=>p.trim()),i=Math.max(0,props.indexOf('transform'));
      const pick=value=>{const list=value.split(/,(?![^(]*\))/).map(v=>v.trim());return list[i%list.length];};
      const duration=pick(m.transitionDuration),curve=pick(m.transitionTimingFunction),delay=pick(m.transitionDelay);
      return {transition:['transform','top','bottom'].map(p=>`${p} ${duration} ${curve} ${delay}`).join(', '),ms:(parseFloat(duration)||0)*(duration.endsWith('ms')?1:1000)};
    }
    // Meet's own main geometry (inline values); main's left/right are cached before we override them.
    function mainGeo(main){
      const s=getComputedStyle(main);
      leftGeo??={left:px(main.style.left)??px(s.left)??16,right:px(main.style.right)??px(s.right)??16};
      return {left:px(main.style.left)??leftGeo.left,right:px(main.style.right)??leftGeo.right,top:px(main.style.top)??px(s.top)??0,bottom:px(main.style.bottom)??px(s.bottom)??0};
    }
    function drawerSelectors(d){
      leftMark(d.aside,'data-meet-support-left-drawer',key);leftMark(d.wrapper,'data-meet-support-left-drawer-wrap',key);
      return [`html [data-meet-support-left-drawer="${key}"]`,`html [data-meet-support-left-drawer-wrap="${key}"]`];
    }
    // Slid out exactly like Meet's closed drawer; Meet measures its container, so that container takes the
    // left panel's width and the aside keeps its own. Changing the aside's size (min/max-width, and also a
    // different --panel-width) made Chromium 156 crash when a window holding an iframe was moved into it.
    function spacerCSS(d){
      const [A,W]=drawerSelectors(d);
      return [`${W}{box-sizing:border-box!important;width:${leftCommitted+16}px!important;pointer-events:none!important}${A}{pointer-events:none!important}`,
        `${A}{transform:translateX(${leftCommitted+16}px)!important}${A} ${SEL.panelContent(PANEL.tools)}{visibility:hidden!important}`];
    }
    // Shown at its own size; only the container grows by the left panel's width, as padding on its left.
    // (Not clip-path or a wider border on the aside: clip-path on an aside holding our iframe window crashes
    // the Chromium 156 renderer, and a wider aside would catch clicks meant for the videos.)
    // `only`: the panel to show (Meet may still be rendering the previous one while it switches).
    function showCSS(d,only){
      const [A,W]=drawerSelectors(d);
      return [`${W}{width:auto!important;padding-inline-start:${leftReserve()}px!important;pointer-events:none!important}${A}{pointer-events:auto!important}`,
        only?`${A} ${SEL.panelContent()}:not(${SEL.panelContent(CSS.escape(only))}){visibility:hidden!important}`:''];
    }
    function setSheet(style,css){if(style.textContent!==css)style.textContent=css;if(css&&!style.isConnected)document.head.append(style);}
    function applyDrawer(d,spacer,only){const [geometry,slide]=spacer?spacerCSS(d):showCSS(d,only);setSheet(leftSheet,geometry);setSheet(leftSlideSheet,slide);if(spacer)leftMark(d.aside,'inert','');else leftUnmark(d.aside,'inert');}
    // Meet's left side panel when present (the real Meet); otherwise a drawer of our own beside main.
    function placeDock(main,geo){
      const shell=document.querySelector(MeetMap.SHELLS.left);
      if(shell){
        if(leftDock&&leftDock!==shell&&!leftNative)leftDock.remove();
        leftDock=shell;leftNative=true;leftMark(shell,'data-meet-support-left-shell',key);
        const S=`html [data-meet-support-left-shell="${key}"]`;
        const width=leftHost&&leftHost.parentElement!==shell?MeetMap.panelWidth():leftWidth;
        setSheet(leftShellSheet,`${S}{transform:none!important;--panel-width:${width}px!important}${S}>:not([data-meet-enhancer-owned]){display:none!important}`);
        return;
      }
      leftNative=false;
      const entering=!leftDock?.isConnected;
      clearTimeout(leftHideTimer);leftHideTimer=null;
      if(!leftDock){leftDock=document.createElement('div');leftDock.id='meet-support-left-dock';leftDock.dataset.meetEnhancerOwned='left-dock';}
      const parent=main.parentElement||document.body;
      if(leftDock.parentElement!==parent){if(entering)parent.append(leftDock);else moveInto(parent,leftDock);}
      const motion=leftMotion(),look=leftLook,s=leftDock.style;
      Object.assign(s,{position:'absolute',boxSizing:'border-box',overflow:'hidden',display:'block',margin:'0',left:`${geo.left}px`,top:`${geo.top}px`,bottom:`${geo.bottom}px`,width:`${leftWidth}px`,background:look.background,borderRadius:look.radius,border:look.border,boxShadow:look.shadow,zIndex:look.z||''});
      const away=`translateX(${-(leftWidth+geo.left)}px)`;
      if(entering||s.transform===away){s.transition='none';s.transform=away;leftDock.getBoundingClientRect();}
      if(s.transition!==motion.transition)s.transition=motion.transition;if(s.transform!=='none')s.transform='none';
    }
    function updateLeft(){
      if(!leftOn||!leftInput)return null;
      const main=findMain();if(!main)return null;
      const geo=mainGeo(main);
      // While the right side is being resized the left keeps its width: the dragged side is the one that stops.
      const range=limits('left');leftWidth=preview?.side==='right'?leftCommitted:Math.round(Math.max(range.min,Math.min(leftInput.width??leftLook.width,range.max)));
      if(!leftInput.resizing)leftCommitted=leftWidth;
      // Meet opened its own left panel: it owns that space now.
      const shell=document.querySelector(MeetMap.SHELLS.left);
      if(shell&&!shell.classList.contains('qdulke')&&onLeftNativeOpen){closeLeft();onLeftNativeOpen();return null;}
      placeDock(main,geo);
      // Meet's right-hand drawer carries the reservation.
      let d=openDrawer();
      if(!d&&!rightOwns()){
        const tools=toolsControl();
        if(tools&&tools.getAttribute('aria-expanded')!=='true'){
          if(reopenWait()>0||performance.now()-leftSpacerAt<1500)leftLater();
          else{
            // Size the closed drawer first: Meet measures it as it opens, so no second measure is needed.
            leftSpacer=true;leftSpacerAt=performance.now();
            const closed=locate();
            if(closed?.parentElement)applyDrawer({aside:closed,wrapper:closed.parentElement},true);
            drive(tools);
            leftMeasured=closed?{aside:closed,width:drawerWidth({wrapper:closed.parentElement})}:null;
            d=openDrawer();
          }
        }
      }
      if(d){
        const spacer=leftSpacer&&!rightOwns();
        applyDrawer(d,spacer,rightOwns()?null:d.id);
        // A panel the person closed waits off-screen; Meeting tools takes its place (a switch, measured by Meet).
        if(spacer&&d.id!=='10'&&reopenWait()===0){const tools=toolsControl();if(tools){drive(tools);leftMeasured={aside:d.aside,width:drawerWidth(d)};}}
        // Decided once this task's changes are done: when a window moves from the right drawer to the left
        // one, the drawer passes through "shown" before it settles; measuring then would make Meet redo it twice.
        if(!leftInput.resizing&&!preview&&!measuredNow(d)&&!leftCheck){leftCheck=true;queueMicrotask(()=>{leftCheck=false;const now=leftOn&&leftInput&&!leftInput.resizing&&!preview?openDrawer():null;if(now&&!measuredNow(now))leftRemeasure(now);});}
      }else{setSheet(leftSheet,'');setSheet(leftSlideSheet,'');}
      // Live resize like the right dock: tiles follow the edge while it is dragged.
      if(leftInput.resizing){startPreview('left');if(preview?.side==='left')renderPreview();}
      else if(preview?.side==='left'&&preview.phase==='dragging')queueMicrotask(finishPreview);
      // Main keeps the width Meet computed and moves right by the left panel.
      const now=mainGeo(main),reserve=leftReserve();
      leftMark(main,'data-meet-support-left-main',key);
      setSheet(leftMainSheet,`[data-meet-support-left-main="${key}"]{left:${now.left+reserve}px!important;right:${d?Math.max(0,now.right-reserve):now.right}px!important}`);
      if(leftWatched!==main){leftWatch.disconnect();leftWatched=main;leftWatch.observe(main,{attributes:true,attributeFilter:['style']});if(shell)leftWatch.observe(shell,{attributes:true,attributeFilter:['class']});}
      const outer=rect(leftDock),style=getComputedStyle(leftDock),n=v=>px(v)||0;
      const inset={left:n(style.borderLeftWidth),right:n(style.borderRightWidth),top:n(style.borderTopWidth),bottom:n(style.borderBottomWidth)};
      return {nativeHost:true,rect:{x:outer.x+inset.left,y:outer.y+inset.top,width:outer.width-inset.left-inset.right,height:outer.height-inset.top-inset.bottom},radius:Math.max(0,n(style.borderTopLeftRadius)-Math.max(inset.left,inset.top)),source:leftNative?'meeting-left-side-panel':'meeting-left-dock'};
    }
    function closeLeft(){
      if(!leftOn)return;
      if(preview?.side==='left')clearPreview();
      leftOn=false;leftInput=null;clearTimeout(leftTimer);leftTimer=null;leftButton.setAttribute('aria-expanded','false');
      leftWatch.disconnect();leftWatched=null;
      const d=openDrawer(),spacer=leftSpacer&&!rightOwns();leftSpacer=false;leftGeo=null;leftMeasured=null;
      // Meet's transitions take main back and slide the left panel out.
      setSheet(leftMainSheet,'');setSheet(leftShellSheet,'');
      if(leftHost&&leftDock?.contains(leftHost))moveInto(document.fullscreenElement||document.body,leftHost);
      leftHost=null;
      if(leftDock&&!leftNative&&leftDock.isConnected){
        const dock=leftDock;dock.style.transform=`translateX(${-(dock.getBoundingClientRect().width+(px(dock.style.left)??16))}px)`;
        leftHideTimer=setTimeout(()=>{if(!leftOn)dock.remove();},leftMotion().ms+50);
      }
      // Hand the right-hand drawer back: close the Meeting tools kept only for the reservation (still out of
      // sight until then), or let Meet measure the shown panel again without the left panel's width.
      const finish=()=>{setSheet(leftSheet,'');setSheet(leftSlideSheet,'');leftRestore();};
      if(d&&spacer){
        const close=()=>{leftTimer=null;if(leftOn)return;const now=openDrawer();if(!now){finish();return;}if(reopenWait()>0){leftTimer=setTimeout(close,reopenWait()+20);return;}finish();drive(now.control);};
        close();
      }else{
        finish();
        const again=()=>{leftTimer=null;if(leftOn)return;const now=openDrawer();if(now&&!reopen(now.control))leftTimer=setTimeout(again,reopenWait()+20);};
        if(d)again();
      }
    }
    // A window docked on the left: {enabled, width, resizing, host}. Returns its content box, like sync().
    function syncLeft(input){
      if(!input.enabled){closeLeft();return null;}
      if(!leftOn){
        if(!findMain())return null;clearTimeout(leftTimer);leftTimer=null;leftOn=true;leftLook=readLook();leftGeo=null;leftSpacer=false;
        // What Meet measured when the open panel opened (none of our rules on it yet): no need to measure that again.
        const open=openDrawer();leftMeasured=open?{aside:open.aside,width:drawerWidth(open)}:null;
      }
      leftInput=input;
      if(leftHost!==input.host){if(leftHost&&leftDock?.contains(leftHost))moveInto(document.fullscreenElement||document.body,leftHost);leftHost=input.host;}
      const result=updateLeft();
      if(result&&leftHost&&leftHost.parentElement!==leftDock){moveInto(leftDock,leftHost);if(leftNative&&leftWidth!==MeetMap.panelWidth())(scheduleLeft||schedule)();}
      leftButton.setAttribute('aria-expanded',String(!!result));
      return result;
    }
    // Meet's panel buttons while the left dock is open.
    function leftIntercept(event,control,path){
      const d=openDrawer();
      const stop=()=>{event.preventDefault();event.stopImmediatePropagation();updateLeft();return true;};
      // The drawer must stay open to keep reserving the width: "close" slides the panel out (Meet's
      // transition) and Meeting tools takes its place, a switch Meet measures as it happens.
      const hide=()=>{
        leftSpacer=true;applyDrawer(d,true);
        const tools=toolsControl();
        if(d.id!=='10'&&tools&&reopenWait()===0){drive(tools);leftMeasured={aside:d.aside,width:drawerWidth(d)};}
        return stop();
      };
      if(control&&d&&!rightOwns()&&MeetMap.panelId(control)===d.id){
        if(leftSpacer){leftSpacer=false;return stop();}
        return hide();
      }
      if(!control&&d&&!leftSpacer&&!rightOwns()){
        const pressed=path.find(e=>e instanceof Element&&e.matches('button,[role="button"]'));
        if(pressed&&d.aside.contains(pressed)&&/^(close|fechar)\b/i.test(pressed.getAttribute('aria-label')||''))return hide();
      }
      if(control){
        // Meet opens this panel (or switches to it) and measures the drawer as it does: size it first.
        lastActivation=performance.now();leftSpacer=false;
        const closed=d?null:locate(),target=d||(closed?.parentElement?{aside:closed,wrapper:closed.parentElement}:null);
        if(target&&!rightOwns()){applyDrawer(target,false,MeetMap.panelId(control));leftMeasured={aside:target.aside,width:drawerWidth(target)};}
        setTimeout(()=>{if(leftOn)updateLeft();(scheduleLeft||schedule)();});
      }
      return false;
    }
    function sync(input){
      locate();const raw=MeetMap.panelButton(PANEL.tools),control=toolsControl();
      if(control)return syncNative(input,control);
      if(!raw){
        if(!input.enabled){release();return null;}
        beginNativeRequest();return pendingNative();
      }
      if(nativeRequested){if(!input.enabled){release();return null;}return pendingNative();}
      // Explicitly disabled Tools is an unsupported-host case; preserve the local fallback.
      return syncFallback(input);
    }

    // The native slot is shared; MeetUI hands it to whichever window owns it.
    // Lit while the window is open in any mode (stage and floating do not use the native drawer).
    function setOpen(value){button.dataset.open=String(!!value);}
    // More entries in Meet's toolbar, right after this one, for other windows (e.g. the assistant).
    const extras=[];
    function addEntry({icon:entryIcon,label:entryLabel,onClick:click}){
      const extra=document.createElement('span');extra.dataset.meetEnhancerOwned='entry';
      const extraShadow=extra.attachShadow({mode:'open'}),extraStyle=document.createElement('style');extraStyle.textContent=style.textContent;
      const extraButton=document.createElement('button');extraButton.type='button';extraButton.title=entryLabel;extraButton.setAttribute('aria-label',entryLabel);
      extraButton.append(entryIcon.cloneNode(true));extraButton.addEventListener('click',()=>click());extraShadow.append(extraStyle,extraButton);
      extras.push(extra);
      return {setOpen(value){extraButton.dataset.open=String(!!value);},remove(){extra.remove();const i=extras.indexOf(extra);if(i>=0)extras.splice(i,1);}};
    }
    return {sync,syncLeft,limits,release,commitSize,setOpen,addEntry,setHost(next){host=next;},mount:()=>active?aside:null,mountLeft:()=>leftOn?leftDock:null,
      destroy(){release();closeLeft();clearTimeout(leftHideTimer);if(!leftNative)leftDock?.remove();leftDock=null;clearTimeout(commitTimer);for(const s of [leftSheet,leftSlideSheet,leftMainSheet,leftShellSheet])s.remove();entry.remove();for(const extra of extras)extra.remove();leftNav.remove();document.removeEventListener('click',onClick,true);}};
  }
  globalThis.MeetSupportSidebar={create};
})();
