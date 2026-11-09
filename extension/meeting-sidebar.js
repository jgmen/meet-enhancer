/* A local entry in Meet's native side-panel slot; no private panel controller calls. */
(() => {
  'use strict';
  // moveBefore keeps the host's state (an iframe would otherwise reload) when both ends are connected.
  const moveInto=(parent,node)=>{if(node.isConnected&&parent.isConnected&&parent.moveBefore){try{parent.moveBefore(node,null);return;}catch{}}parent.append(node);};
  globalThis.MeetSupportMove=moveInto;
  // leftShortcut: also show a mirrored entry at the bottom-left that docks the window on the left.
  function create({host,icon,label='Window',onToggle,onNativeOpen,schedule,refresh,leftShortcut=false}) {
    const key=`support-${crypto.randomUUID()}`;
    for(const stale of document.querySelectorAll('#meet-support-sidebar-entry'))stale.remove();
    const entry=document.createElement('span');entry.id='meet-support-sidebar-entry';
    const shadow=entry.attachShadow({mode:'open'}),style=document.createElement('style');
    style.textContent=':host{display:inline-flex;align-items:center;justify-content:center;flex:0 0 48px;width:48px;height:48px;align-self:center}button{all:unset;box-sizing:border-box;display:grid;place-items:center;width:44px;height:44px;border-radius:50%;color:#e8eaed;cursor:pointer}button:hover{background:#ffffff14}button[data-open="true"]{background:#c2e7ff;color:#17344b}button:focus-visible{outline:3px solid #a8c7fa;outline-offset:1px}svg{width:24px;height:24px;pointer-events:none}';
    const button=document.createElement('button');button.type='button';button.title=label;button.setAttribute('aria-label',label);button.setAttribute('aria-expanded','false');button.append(icon.cloneNode(true));shadow.append(style,button);
    for(const stale of document.querySelectorAll('#meet-support-left-nav'))stale.remove();
    const leftNav=document.createElement('nav');leftNav.id='meet-support-left-nav';leftNav.dataset.meetEnhancerOwned='left-nav';leftNav.setAttribute('aria-label',`${label}: left shortcuts`);
    const leftShadow=leftNav.attachShadow({mode:'open'}),leftStyle=document.createElement('style');
    leftStyle.textContent=style.textContent.replace(':host{',':host{position:fixed;z-index:2147483000;box-sizing:border-box;')+':host([hidden]){display:none!important}';
    const leftButton=button.cloneNode(true);leftButton.setAttribute('aria-label',`${label} (left)`);leftButton.title=`${label} (left)`;leftShadow.append(leftStyle,leftButton);
    let activeSide='right',nativeLeft=16,closingTimer=null,wrapperMove=null;
    const closingSheet=document.createElement('style');let closingNodes=[];
    const resizeSheet=document.createElement('style');let preview=null,resizeFrame=null;
    const sheet=document.createElement('style');
    const fitSheet=document.createElement('style');
    let aside=null,wrapper=null,main=null,active=false,nativeWidth=360,bootstrap=null;
    const saved=new Map();
    let nativeRequested=false,nativeDriving=false,nativeControl=null,nativeStarted=0,lastNativeWidth=0,readyFrame=null,readyTimeout=null;
    const nativeMounts=new MutationObserver(()=>{
      if(nativeRequested&&readyFrame===null)readyFrame=requestAnimationFrame(()=>{readyFrame=null;if(nativeRequested)(refresh||schedule)();});
    });
    const toolsControl=()=>{const control=document.querySelector('button[data-panel-id="10"]');return control&&!control.disabled&&control.getAttribute('aria-disabled')!=='true'?control:null;};
    function drive(control){nativeDriving=true;try{control.click();}finally{nativeDriving=false;}}
    let watchedMain=null,watchedTiles=[];
    const nativeChanges=new MutationObserver(()=>schedule());
    const nativeSizes=new ResizeObserver(()=>schedule());
    const rect=e=>{const r=e.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height};};
    function mark(e,name,value){if(!saved.has(e))saved.set(e,new Map());if(!saved.get(e).has(name))saved.get(e).set(name,e.getAttribute(name));e.setAttribute(name,value);}
    function locate(){
      const panel=document.querySelector('div[data-panel-id="2"],div[data-panel-id="10"]');
      // Meet mounts panel content lazily. An empty right-hand aside is a valid slot.
      const known=panel?.closest('aside');
      const found=known&&rect(known).height>120?known:[...document.querySelectorAll('aside')].find(e=>{
        if(e.hasAttribute('data-meet-support-owned-sidebar'))return false;
        const r=rect(e);return r.width>=220&&r.width<=640&&r.height>120&&r.x>=innerWidth/2;
      });
      const anchor=document.querySelector('button[data-panel-id="2"],button[data-panel-id="10"],button[aria-label="Chat with everyone"],button[aria-label="Conversar com todos"]');
      const nav=anchor?.closest('nav,[role="navigation"]');
      if(nav){const parent=[...nav.children].find(e=>getComputedStyle(e).display.includes('flex'))||nav;if(entry.parentElement!==parent)parent.append(entry);
        let previous=entry;for(const extra of extras){if(previous.nextElementSibling!==extra)previous.after(extra);previous=extra;}}
      else{entry.remove();for(const extra of extras)extra.remove();}
      const leave=[...document.querySelectorAll('button[aria-label="Leave call"],button[aria-label="Sair da chamada"],button[aria-label="Sair da ligação"]')].find(e=>rect(e).width>0);
      if(leftShortcut&&nav&&leave){
        const r=rect(nav),appearance=getComputedStyle(nav),height=r.height||56,width=48+(parseFloat(appearance.paddingLeft)||4)+(parseFloat(appearance.paddingRight)||4);
        const x=Math.max(8,innerWidth-r.x-r.width);let y=r.y;
        const controls=leave.closest('[role="region"]');if(controls){const c=rect(controls);if(c.x<x+width+8&&c.x+c.width>x&&c.y<y+height&&c.y+c.height>y)y=c.y-height-8;}
        const values={left:`${x}px`,top:`${Math.max(8,y)}px`,width:`${width}px`,height:`${height}px`,background:appearance.backgroundColor,borderRadius:appearance.borderRadius,padding:'4px'};
        for(const [name,value] of Object.entries(values))if(leftNav.style[name]!==value)leftNav.style[name]=value;
        if(leftNav.parentElement!==(document.fullscreenElement||document.body))(document.fullscreenElement||document.body).append(leftNav);
        leftNav.hidden=false;
      }else{leftNav.hidden=true;}
      return found;
    }
    // Resolved from Meet's own aside (runtime capture: native-drawer-motion.json).
    const observedMotion={transitionProperty:'transform, height',transitionDuration:'0.5s, 0.5s',transitionDelay:'0s, 0s',transitionTimingFunction:'cubic-bezier(0.4, 0, 0.2, 1), cubic-bezier(0.4, 0, 0.2, 1)'};
    function nativeMotion(){
      const source=[...document.querySelectorAll('aside')].find(e=>!e.hasAttribute('data-meet-support-owned-sidebar')&&getComputedStyle(e).transitionProperty.split(',').some(p=>p.trim()==='transform'));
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
    function clearClosing(){
      clearTimeout(closingTimer);closingTimer=null;closingSheet.remove();
      for(const node of closingNodes){node.removeAttribute('data-meet-support-left-exit-wrap');node.removeAttribute('data-meet-support-left-exit-main');}
      closingNodes=[];
    }
    function mirrorCSS(reserve=null){
      main=[...document.querySelectorAll('main,[role="main"]')].find(e=>e.querySelector('[data-layout]'));
      if(!main||!wrapper)return '';
      const first=!saved.get(main)?.has('data-meet-support-left-main');
      if(first)nativeLeft=parseFloat(main.style.left)||parseFloat(getComputedStyle(main).left)||16;
      const left=reserve!==null?reserve+nativeLeft:(parseFloat(main.style.right)||nativeLeft);
      const right=parseFloat(main.style.left)||nativeLeft;
      mark(wrapper,'data-meet-support-left-wrap',key);mark(main,'data-meet-support-left-main',key);
      return `[data-meet-support-left-wrap="${key}"]{left:0!important;right:auto!important;transform:scaleX(-1)!important;transform-origin:center!important} [data-meet-support-left-wrap="${key}"] #meet-enhancer-support-launcher{transform:scaleX(-1)!important} [data-meet-support-left-main="${key}"]{left:${left}px!important;right:${right}px!important}`;
    }
    function leftEntrance(previousSide,first){
      if(activeSide!=='left'||(!first&&previousSide==='left')||!wrapper)return;
      // When native transform is already animating, reflecting its parent reverses it.
      if(aside.getAnimations().some(a=>a.transitionProperty==='transform'&&a.playState==='running'))return;
      const style=getComputedStyle(aside),properties=style.transitionProperty.split(',').map(p=>p.trim()),i=Math.max(0,properties.indexOf('transform'));
      const durations=style.transitionDuration.split(','),delays=style.transitionDelay.split(','),curves=style.transitionTimingFunction.match(/(?:cubic-bezier|steps)\([^)]*\)|[a-z-]+/g);
      const ms=v=>parseFloat(v)*(v.trim().endsWith('ms')?1:1000);
      wrapperMove?.cancel();wrapperMove=wrapper.animate([{translate:`-${rect(wrapper).width}px 0`},{translate:'none'}],{duration:matchMedia('(prefers-reduced-motion: reduce)').matches?0:ms(durations[i%durations.length]),delay:ms(delays[i%delays.length]),easing:curves[i%curves.length]});
    }
    function preserveLeftClose(){
      if(activeSide!=='left'||!active||!wrapper||!main)return;
      clearClosing();wrapper.setAttribute('data-meet-support-left-exit-wrap',key);main.setAttribute('data-meet-support-left-exit-main',key);closingNodes=[wrapper,main];
      closingSheet.textContent=`[data-meet-support-left-exit-wrap="${key}"]{left:0!important;right:auto!important;transform:scaleX(-1)!important} [data-meet-support-left-exit-main="${key}"]{left:${nativeLeft}px!important;right:${nativeLeft}px!important} [data-meet-support-left-exit-wrap="${key}"] div[data-panel-id="10"]{visibility:hidden!important}`;
      document.head.append(closingSheet);
      const duration=Math.max(...getComputedStyle(aside).transitionDuration.split(',').map(v=>parseFloat(v)*(v.trim().endsWith('ms')?1:1000)));
      closingTimer=setTimeout(clearClosing,duration+50);
    }
    function clearPreview(){
      if(resizeFrame!==null)cancelAnimationFrame(resizeFrame);resizeFrame=null;resizeSheet.remove();preview=null;
      for(const [element,attributes] of saved)for(const name of ['data-meet-support-live-resize','data-meet-support-resize-tile','data-meet-support-resize-unclip'])if(attributes.has(name)){
        const value=attributes.get(name);if(value===null)element.removeAttribute(name);else element.setAttribute(name,value);
        attributes.delete(name);if(!attributes.size)saved.delete(element);
      }
    }
    function startPreview(){
      if(preview)return;
      const root=[...document.querySelectorAll('main,[role="main"]')].find(e=>e.querySelector('[data-layout]'));
      if(!root)return;
      const tiles=[...root.querySelectorAll('[data-layout]')].filter(e=>!e.parentElement?.closest('[data-layout]')).filter(e=>{const r=rect(e);return r.width>0&&r.height>0&&!e.closest('[aria-hidden="true"]')&&getComputedStyle(e).visibility!=='hidden';});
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
      preview={root,area,items,width:rect(aside).width,nativeRight:parseFloat(root.style.right)||parseFloat(getComputedStyle(root).right)||0,phase:'dragging'};
      document.head.append(resizeSheet);
    }
    function renderPreview(){
      if(!preview||preview.phase==='restoring')return;
      const {area,items,root}=preview,delta=rect(aside).width-preview.width;
      const target={x:area.x+(activeSide==='left'?delta:0),y:area.y,width:Math.max(0,area.width-delta),height:area.height};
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
      resizeFrame=requestAnimationFrame(()=>{
        resizeFrame=null;if(!preview)return;
        commitSize();signature=nativeLayoutSignature();
        function settle(){
          resizeFrame=null;if(!preview)return;
          const control=toolsControl(),desired=preview.nativeRight+rect(aside).width-preview.width,elapsed=performance.now()-preview.started;
          const opened=control?.getAttribute('aria-expanded')==='true'&&Math.abs((parseFloat(preview.root.style.right)||0)-desired)<2;
          const frames=quiet();
          if((opened&&frames>=3&&(changed||fitsTarget()||elapsed>600))||elapsed>1500){
            // Remove preview geometry while native transitions stay disabled, so
            // Meet's final inline layout applies instantly instead of tweening.
            preview.phase='restoring';preview.restored=performance.now();resizeSheet.textContent=guard;
            for(const animation of preview.root.getAnimations({subtree:true}))if(animation instanceof CSSTransition)animation.finish();
            stable=0;signature=nativeLayoutSignature();
            resizeFrame=requestAnimationFrame(restore);
          }else{
            if(control?.getAttribute('aria-expanded')!=='true'&&performance.now()-(preview.lastOpenAttempt||0)>100){preview.lastOpenAttempt=performance.now();drive(control||nativeControl);}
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
      clearPreview();
      wrapperMove?.cancel();wrapperMove=null;
      if(aside&&host.parentElement===aside)moveInto(document.fullscreenElement||document.body,host);
      active=false;button.setAttribute('aria-expanded','false');leftButton.setAttribute('aria-expanded','false');button.removeAttribute('aria-busy');
      nativeChanges.disconnect();nativeSizes.disconnect();watchedMain=null;watchedTiles=[];
      if(bootstrap?.contains(aside)){bootstrap.remove();bootstrap=null;}
      if(sheet.textContent)sheet.textContent='';sheet.remove();if(fitSheet.textContent)fitSheet.textContent='';fitSheet.remove();
      for(const[e,attrs]of saved)for(const[name,value]of attrs){if(value===null)e.removeAttribute(name);else e.setAttribute(name,value);}saved.clear();
    }
    function release({keepNative=false}={}){
      const control=nativeControl,owned=nativeRequested;
      const restoreWidth=owned&&keepNative&&aside&&Math.abs(rect(aside).width-nativeWidth)>.5;
      nativeRequested=false;nativeMounts.disconnect();clearTimeout(readyTimeout);readyTimeout=null;if(readyFrame!==null)cancelAnimationFrame(readyFrame);readyFrame=null;
      // Close through the same public control before exposing its underlying content.
      if(owned&&!keepNative&&control?.isConnected&&control.getAttribute('aria-expanded')==='true'){preserveLeftClose();drive(control);}
      clearLayout();
      if(restoreWidth&&control?.isConnected&&control.getAttribute('aria-expanded')==='true'){nativeDriving=true;try{control.click();control.click();}finally{nativeDriving=false;}}
    }
    function commitSize(){
      if(preview?.phase==='dragging')return false;
      if(!nativeRequested||!nativeControl||!aside||nativeControl.getAttribute('aria-expanded')!=='true')return false;
      const width=rect(aside).width;if(Math.abs(width-lastNativeWidth)<.5)return false;
      // Meet measures the drawer on activation; a same-task refresh preserves its own layout engine.
      nativeDriving=true;try{nativeControl.click();nativeControl.click();}finally{nativeDriving=false;}
      lastNativeWidth=width;return true;
    }
    function beginNativeRequest(){
      if(nativeRequested)return;
      release();nativeRequested=true;nativeControl=null;nativeStarted=performance.now();button.setAttribute('aria-expanded','true');button.setAttribute('aria-busy','true');
      mark(document.documentElement,'data-meet-support-native-sidebar',key);
      nativeMounts.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['aria-expanded']});
      sheet.textContent=`html[data-meet-support-native-sidebar="${key}"] div[data-panel-id="10"]{visibility:hidden!important;pointer-events:none!important}`;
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
      const tool=document.querySelector('div[data-panel-id="10"]'),container=tool?.closest('aside')||(preview&&aside?.isConnected?aside:null);
      if((!tool&&!preview)||!container||rect(container).height<120)return {pending:true,nativeHost:true,rect:{x:innerWidth-376,y:64,width:358,height:Math.max(180,innerHeight-156)},source:'meeting-sidebar-native-host'};
      aside=container;wrapper=aside.parentElement;
      const first=!active,previousSide=aside.getAttribute('data-meet-support-left-host')==='true'?'left':'right';
      if(first){nativeWidth=rect(aside).width||360;lastNativeWidth=nativeWidth;}
      mark(aside,'data-meet-support-native-host',key);if(tool)mark(tool,'inert','');
      if(resizing)startPreview();
      let css=`html[data-meet-support-native-sidebar="${key}"] div[data-panel-id="10"]{visibility:hidden!important;pointer-events:none!important}`;
      if(width!==null){
        const size=Math.max(220,Math.min(width,innerWidth-32));mark(wrapper,'data-meet-support-native-host-wrap',key);
        css+=`[data-meet-support-native-host="${key}"]{width:${size}px!important;min-width:0!important;max-width:none!important}[data-meet-support-native-host-wrap="${key}"]{box-sizing:border-box!important;width:${size+16}px!important;right:0!important;left:auto!important}`;
      }
      if(activeSide==='left')css+=mirrorCSS();
      mark(aside,'data-meet-support-left-host',String(activeSide==='left'));
      if(sheet.textContent!==css)sheet.textContent=css;
      active=true;clearTimeout(readyTimeout);readyTimeout=null;button.setAttribute('aria-expanded',String(activeSide==='right'));leftButton.setAttribute('aria-expanded',String(activeSide==='left'));button.removeAttribute('aria-busy');
      if(host.parentElement!==aside)moveInto(aside,host);
      leftEntrance(previousSide,first);
      const outer=rect(aside),style=getComputedStyle(aside),n=p=>(parseFloat(p)||0);
      const left=n(style.borderLeftWidth)+n(style.paddingLeft),right=n(style.borderRightWidth)+n(style.paddingRight),top=n(style.borderTopWidth)+n(style.paddingTop),bottom=n(style.borderBottomWidth)+n(style.paddingBottom);
      if(preview){renderPreview();if(!resizing)finishPreview();}
      else if((first&&width!==null)||(width===null&&Math.abs(lastNativeWidth-nativeWidth)>.5))commitSize();
      return {nativeHost:true,rect:{x:outer.x+left,y:outer.y+top,width:outer.width-left-right,height:outer.height-top-bottom},radius:Math.max(0,n(style.borderTopLeftRadius)-Math.max(left,top)),source:activeSide==='left'?'meeting-sidebar-native-left-host':'meeting-sidebar-native-host'};
    }
    function closeNativePanels(){
      const container=locate();if(!container)return;
      for(const control of document.querySelectorAll('button[data-panel-id]')) {
        if(control.getAttribute('aria-expanded')==='true'&&container.querySelector(`div[data-panel-id="${CSS.escape(control.getAttribute('data-panel-id'))}"]`)){control.click();return;}
      }
      for(const panel of container.querySelectorAll('div[data-panel-id]')) {
        if(panel.getBoundingClientRect().width<200)continue;
        const close=panel.querySelector('button[aria-label="Close"],button[aria-label="Fechar"]');
        if(close){close.click();return;}
      }
    }
    button.addEventListener('click',()=>{if(!active&&!nativeRequested&&!toolsControl())closeNativePanels();onToggle((active||nativeRequested)&&activeSide==='right','right');});
    leftButton.addEventListener('click',()=>onToggle((active||nativeRequested)&&activeSide==='left','left'));
    function onClick(event){
      if(nativeDriving)return;
      const control=event.composedPath().find(e=>e instanceof Element&&e.matches('button[data-panel-id]'));
      if(nativeRequested&&control&&['2','10'].includes(control.getAttribute('data-panel-id'))){
        const tools=control.getAttribute('data-panel-id')==='10'&&control.getAttribute('aria-expanded')==='true';
        release({keepNative:true});onNativeOpen();
        if(tools){event.preventDefault();event.stopImmediatePropagation();}
        return;
      }
      if(active&&control){release();onNativeOpen();}
    }
    document.addEventListener('click',onClick,true);
    function syncFallback({enabled,width=null}){
      main=[...document.querySelectorAll('main,[role="main"]')].find(e=>e.querySelector('[data-layout]'));
      const found=locate()||(enabled&&main?prepareSlot():null);
      if(aside!==found){release();aside=found;wrapper=aside?.parentElement;if(aside)nativeWidth=rect(aside).width||360;}
      if(!enabled||!aside||!wrapper){release();return null;}
      if(active&&[...document.querySelectorAll('button[data-panel-id]')].some(control=>control.getAttribute('aria-expanded')==='true'&&aside.querySelector(`div[data-panel-id="${CSS.escape(control.getAttribute('data-panel-id'))}"]`))){release();onNativeOpen();return null;}
      if(!main){release();return null;}
      const size=Math.max(220,Math.min(width||nativeWidth,innerWidth-32));
      const reserve=size+16,canReserve=innerWidth-reserve-32>=220;
      mark(aside,'data-meet-support-sidebar',key);mark(wrapper,'data-meet-support-sidebar-wrap',key);mark(main,'data-meet-support-sidebar-main',key);
      let css=`[data-meet-support-sidebar="${key}"]{transform:none!important;translate:none!important;width:${size}px!important;min-width:0!important;max-width:none!important;visibility:visible!important;opacity:1!important;pointer-events:auto!important;}[data-meet-support-sidebar-wrap="${key}"]{box-sizing:border-box!important;width:${reserve}px!important;left:auto!important;right:0!important;} ${canReserve?`[data-meet-support-sidebar-main="${key}"]{width:calc(100% - ${reserve+32}px)!important;max-width:calc(100% - ${reserve+32}px)!important;right:${reserve+16}px!important;transition:none!important;}`:''}`;
      if(activeSide==='left')css+=mirrorCSS(reserve);
      if(sheet.textContent!==css)sheet.textContent=css;
      if(!sheet.isConnected)document.head.append(sheet);
      // Meet may continue calculating camera sizes from its internal closed-panel state.
      // Fit its existing visual groups into the reserved main area without changing media.
      if(fitSheet.sheet)fitSheet.sheet.disabled=true;
      const groups=[...main.children].filter(e=>e.matches('[data-layout]')||e.querySelector('[data-layout]')).map(element=>({element,...rect(element)})).filter(r=>r.width>0&&r.height>0);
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
      active=true;button.setAttribute('aria-expanded',String(activeSide==='right'));leftButton.setAttribute('aria-expanded',String(activeSide==='left'));
      if(host.parentElement!==aside)moveInto(aside,host);
      const tiles=[...main.querySelectorAll('[data-layout]')];
      if(watchedMain!==main||tiles.length!==watchedTiles.length||tiles.some((e,i)=>e!==watchedTiles[i])){
        nativeChanges.disconnect();nativeSizes.disconnect();watchedMain=main;watchedTiles=tiles;
        nativeChanges.observe(main,{subtree:true,childList:true,attributes:true,attributeFilter:['style','class','data-layout','hidden','aria-hidden']});
        nativeSizes.observe(main);for(const tile of tiles)nativeSizes.observe(tile);
      }
      // Match the chat's visible content box; the aside supplies the outer border.
      const outer=rect(aside),appearance=getComputedStyle(aside);
      const inset={left:(parseFloat(appearance.borderLeftWidth)||0)+(parseFloat(appearance.paddingLeft)||0),right:(parseFloat(appearance.borderRightWidth)||0)+(parseFloat(appearance.paddingRight)||0),top:(parseFloat(appearance.borderTopWidth)||0)+(parseFloat(appearance.paddingTop)||0),bottom:(parseFloat(appearance.borderBottomWidth)||0)+(parseFloat(appearance.paddingBottom)||0)};
      const visual={x:outer.x+inset.left,y:outer.y+inset.top,width:outer.width-inset.left-inset.right,height:outer.height-inset.top-inset.bottom};
      return {rect:visual,radius:Math.max(0,(parseFloat(appearance.borderTopLeftRadius)||0)-Math.max(inset.left,inset.top)),source:aside.hasAttribute('data-meet-support-owned-sidebar')?'meeting-sidebar-bootstrap':'meeting-sidebar-slot'};
    }
    function sync(input){
      if(input.enabled){clearClosing();activeSide=input.side||'right';}
      locate();const raw=document.querySelector('button[data-panel-id="10"]'),control=toolsControl();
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
    return {sync,release,commitSize,setOpen,addEntry,setHost(next){host=next;},mount:()=>active?aside:null,destroy(){release();clearClosing();wrapperMove?.cancel();entry.remove();for(const extra of extras)extra.remove();leftNav.remove();document.removeEventListener('click',onClick,true);}};
  }
  globalThis.MeetSupportSidebar={create};
})();
