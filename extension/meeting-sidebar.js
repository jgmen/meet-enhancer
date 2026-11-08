/* A local entry in Meet's native side-panel slot; no private panel controller calls. */
(() => {
  'use strict';
  function create({host,icon,onToggle,onNativeOpen,schedule,refresh}) {
    const key=`support-${crypto.randomUUID()}`;
    const entry=document.createElement('span');entry.id='meet-support-sidebar-entry';
    const shadow=entry.attachShadow({mode:'open'}),style=document.createElement('style');
    style.textContent=':host{display:inline-flex;align-items:center;justify-content:center;flex:0 0 48px;width:48px;height:48px;align-self:center}button{all:unset;box-sizing:border-box;display:grid;place-items:center;width:44px;height:44px;border-radius:50%;color:#e8eaed;cursor:pointer}button:hover{background:#ffffff14}button[aria-expanded="true"]{background:#c2e7ff;color:#17344b}button:focus-visible{outline:3px solid #a8c7fa;outline-offset:1px}svg{width:24px;height:24px;pointer-events:none}';
    const button=document.createElement('button');button.type='button';button.title='Painel de apoio';button.setAttribute('aria-label','Painel de apoio');button.setAttribute('aria-expanded','false');button.append(icon.cloneNode(true));shadow.append(style,button);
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
      if(nav){const parent=[...nav.children].find(e=>getComputedStyle(e).display.includes('flex'))||nav;if(entry.parentElement!==parent)parent.append(entry);}
      else entry.remove();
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
    function clearLayout(){
      if(aside&&host.parentElement===aside)(document.fullscreenElement||document.body).append(host);
      active=false;button.setAttribute('aria-expanded','false');button.removeAttribute('aria-busy');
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
      if(owned&&!keepNative&&control?.isConnected&&control.getAttribute('aria-expanded')==='true')drive(control);
      clearLayout();
      if(restoreWidth&&control?.isConnected&&control.getAttribute('aria-expanded')==='true'){nativeDriving=true;try{control.click();control.click();}finally{nativeDriving=false;}}
    }
    function commitSize(){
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
    function syncNative({enabled,width=null},control){
      locate();
      if(!enabled){release();return null;}
      beginNativeRequest();
      if(!nativeControl){nativeControl=control;if(control.getAttribute('aria-expanded')!=='true')drive(control);}
      nativeControl=control;
      if(control.getAttribute('aria-expanded')!=='true'){
        if(active||performance.now()-nativeStarted>5000){release({keepNative:true});onNativeOpen();return null;}
        return {pending:true,nativeHost:true,rect:{x:innerWidth-376,y:64,width:358,height:Math.max(180,innerHeight-156)},source:'meeting-sidebar-native-host'};
      }
      const tool=document.querySelector('div[data-panel-id="10"]'),container=tool?.closest('aside');
      if(!tool||!container||rect(container).height<120)return {pending:true,nativeHost:true,rect:{x:innerWidth-376,y:64,width:358,height:Math.max(180,innerHeight-156)},source:'meeting-sidebar-native-host'};
      aside=container;wrapper=aside.parentElement;
      const first=!active;
      if(first){nativeWidth=rect(aside).width||360;lastNativeWidth=nativeWidth;}
      mark(aside,'data-meet-support-native-host',key);mark(tool,'inert','');
      let css=`html[data-meet-support-native-sidebar="${key}"] div[data-panel-id="10"]{visibility:hidden!important;pointer-events:none!important}`;
      if(width!==null){
        const size=Math.max(220,Math.min(width,innerWidth-32));mark(wrapper,'data-meet-support-native-host-wrap',key);
        css+=`[data-meet-support-native-host="${key}"]{width:${size}px!important;min-width:0!important;max-width:none!important}[data-meet-support-native-host-wrap="${key}"]{box-sizing:border-box!important;width:${size+16}px!important;right:0!important;left:auto!important}`;
      }
      if(sheet.textContent!==css)sheet.textContent=css;
      active=true;clearTimeout(readyTimeout);readyTimeout=null;button.setAttribute('aria-expanded','true');button.removeAttribute('aria-busy');
      if(host.parentElement!==aside)aside.append(host);
      const outer=rect(aside),style=getComputedStyle(aside),n=p=>(parseFloat(p)||0);
      const left=n(style.borderLeftWidth)+n(style.paddingLeft),right=n(style.borderRightWidth)+n(style.paddingRight),top=n(style.borderTopWidth)+n(style.paddingTop),bottom=n(style.borderBottomWidth)+n(style.paddingBottom);
      if(first&&width!==null)commitSize();
      return {nativeHost:true,rect:{x:outer.x+left,y:outer.y+top,width:outer.width-left-right,height:outer.height-top-bottom},radius:Math.max(0,n(style.borderTopLeftRadius)-Math.max(left,top)),source:'meeting-sidebar-native-host'};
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
    button.addEventListener('click',()=>{if(!active&&!nativeRequested&&!toolsControl())closeNativePanels();onToggle(active||nativeRequested);});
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
      const css=`[data-meet-support-sidebar="${key}"]{transform:none!important;translate:none!important;width:${size}px!important;min-width:0!important;max-width:none!important;visibility:visible!important;opacity:1!important;pointer-events:auto!important;}[data-meet-support-sidebar-wrap="${key}"]{box-sizing:border-box!important;width:${reserve}px!important;left:auto!important;right:0!important;} ${canReserve?`[data-meet-support-sidebar-main="${key}"]{width:calc(100% - ${reserve+32}px)!important;max-width:calc(100% - ${reserve+32}px)!important;right:${reserve+16}px!important;transition:none!important;}`:''}`;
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
      active=true;button.setAttribute('aria-expanded','true');
      if(host.parentElement!==aside)aside.append(host);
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

    return {sync,release,commitSize,mount:()=>active?aside:null,destroy(){release();entry.remove();document.removeEventListener('click',onClick,true);}};
  }
  globalThis.MeetSupportSidebar={create};
})();
