/* Local presentation layout: keep the native tile nodes and their event handlers. */
(() => {
  'use strict';
  // Meet's own elements come from meet-map.js (MeetMap), the one place that names them.
  const SEL=MeetMap.SEL;
  function create() {
    const scope = `support-${crypto.randomUUID()}`;
    const records = new Map();
    const mediaSnapshots=new Map();
    let generation=0;
    const markers = new Map();
    const sheet = document.createElement('style');
    // The backdrop lives inside Meet's main, whose children Meet's renderer patches. A plain
    // <div> there was adopted as a new tile root (presentation start): Meet stripped our
    // attributes and from then on release() removed Meet's tile and the next open re-inserted
    // that stale tile as an empty thumbnail. A tag of our own never matches a Meet node.
    const rail = document.createElement('meet-support-rail');
    rail.setAttribute('role','region');
    rail.setAttribute('aria-label','Meeting thumbnails');
    rail.tabIndex = 0;
    let active = false, current = null, offset = 0, motion = null;
    const exits = new Map();
    const moves=new Map(),surfaces=new Map(),railStyleValues=new Map();
    const exitSheet=document.createElement('style');
    exitSheet.textContent=`[data-meet-support-restoring="${scope}"]{transition:none!important}`;
    function finishExit(root,animation){
      if(exits.get(root)!==animation)return;
      exits.delete(root);
      if(root.getAttribute('data-meet-support-restoring')===scope)root.removeAttribute('data-meet-support-restoring');
      if(!exits.size)exitSheet.remove();
    }
    // Geometry transition observed in Meet. Prefer the current app's computed values.
    const observedMotion={transition:'top 0.5s cubic-bezier(0.4, 0, 0.2, 1), left 0.5s cubic-bezier(0.4, 0, 0.2, 1), width 0.5s cubic-bezier(0.4, 0, 0.2, 1), height 0.5s cubic-bezier(0.4, 0, 0.2, 1)',duration:500,easing:'cubic-bezier(0.4, 0, 0.2, 1)',delay:0,source:'recorded-meet-geometry'};
    function nativeMotion(main) {
      for(const element of [main,...main.children]) {
        const s=getComputedStyle(element),properties=s.transitionProperty.split(',').map(p=>p.trim());
        const index=properties.indexOf('width');
        if(index<0)continue;
        const time=v=>parseFloat(v)*(v.trim().endsWith('ms')?1:1000);
        const durations=s.transitionDuration.split(','),easings=s.transitionTimingFunction.match(/(?:cubic-bezier|steps)\([^)]*\)|[a-z-]+/g),delays=s.transitionDelay.split(',');
        const duration=time(durations[index%durations.length]);
        if(duration>0)return {transition:s.transition,duration,easing:easings[index%easings.length].trim(),delay:time(delays[index%delays.length]),source:'computed-meet-geometry'};
      }
      return {...observedMotion};
    }
    const reduced=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
    function cancelExits(){for(const [root,animation] of [...exits]){animation.cancel();finishExit(root,animation);}exitSheet.remove();}
    const box = e => { const r=e.getBoundingClientRect(); return {x:r.x,y:r.y,width:r.width,height:r.height}; };
    function targetBox(element) {
      const result=box(element),style=getComputedStyle(element),deltas={};
      // Meet animates its main's edges. Use the destination, not intermediate frames,
      // so our tiles do not chase a moving rectangle and restart their transition.
      for(const animation of element.getAnimations()) {
        const property=animation.transitionProperty;
        if(!['left','top','right','bottom','width','height'].includes(property))continue;
        const frames=animation.effect?.getKeyframes(),value=frames?.at(-1)?.[property];
        if(typeof value!=='string'||!value.endsWith('px'))continue;
        const destination=parseFloat(value),present=parseFloat(style[property]);
        if(Number.isFinite(destination)&&Number.isFinite(present))deltas[property]=destination-present;
      }
      result.x+=deltas.left||0;result.y+=deltas.top||0;
      result.width+=(deltas.width??(-(deltas.left||0)-(deltas.right||0)));
      result.height+=(deltas.height??(-(deltas.top||0)-(deltas.bottom||0)));
      return result;
    }
    function mark(element, attribute, value) {
      if(!markers.has(element)) markers.set(element,new Map());
      const saved=markers.get(element);
      if(!saved.has(attribute)) { const previous=element.getAttribute(attribute); saved.set(attribute,previous?.startsWith(scope)?null:previous); }
      if(element.getAttribute(attribute)!==value) element.setAttribute(attribute,value);
    }
    function rememberMedia(tile) {
      for(const video of tile.querySelectorAll('video'))for(let node=video;node&&node!==tile;node=node.parentElement){
        if(mediaSnapshots.has(node))continue;
        const properties=['width','height','left','top','right','bottom','transform'].map(name=>[name,node.style.getPropertyValue(name),node.style.getPropertyPriority(name)]);
        mediaSnapshots.set(node,{tile,width:tile.offsetWidth,height:tile.offsetHeight,properties});
      }
    }
    function cancelMoves(){for(const animation of moves.values())animation.cancel();moves.clear();surfaces.clear();}
    function animateVisual(element,from,to,timing){
      moves.get(element)?.cancel();moves.delete(element);
      if(reduced()||!from||from.width<1||from.height<1||to.width<1||to.height<1)return;
      const animation=element.animate([
        {translate:`${from.x-to.x}px ${from.y-to.y}px`,scale:`${from.width/to.width} ${from.height/to.height}`,transformOrigin:'0 0'},
        {translate:'none',scale:'none',transformOrigin:'0 0'}
      ],{duration:timing.duration,easing:timing.easing,delay:timing.delay});
      animation.id=`meet-support-move-${scope}`;
      moves.set(element,animation);
      const finish=()=>{if(moves.get(element)===animation)moves.delete(element);};
      animation.finished.then(finish).catch(finish);
    }
    function syncSurface(element,from,to){
      const signature=JSON.stringify([to.x,to.y,to.width,to.height]);
      if(surfaces.get(element)===signature)return;
      surfaces.set(element,signature);animateVisual(element,from,to,motion||observedMotion);
    }
    function release({animate=true}={}) {
      if(!active&&!markers.size)return;
      const before=animate&&!reduced()?[...records.values()].filter(r=>r.root.isConnected).map(r=>({root:r.root,rect:box(r.root)})):[];
      cancelMoves();
      const timing=motion||observedMotion,media=[...mediaSnapshots],releaseGeneration=++generation;
      const restoreMedia=()=>{
        if(active||generation!==releaseGeneration)return;
        for(const [node,snapshot] of media){
          if(!node.isConnected||!snapshot.tile.contains(node))continue;
          const sx=snapshot.width?snapshot.tile.offsetWidth/snapshot.width:1,sy=snapshot.height?snapshot.tile.offsetHeight/snapshot.height:1;
          for(const [name,original,priority] of snapshot.properties){
            let value=original;
            if(/^-?[\d.]+px$/.test(value))value=`${parseFloat(value)*(['width','left','right'].includes(name)?sx:sy)}px`;
            if(value){if(node.style.getPropertyValue(name)!==value||node.style.getPropertyPriority(name)!==priority)node.style.setProperty(name,value,priority);}
            else node.style.removeProperty(name);
          }
        }
      };
      // Suppress native dimension transitions while removing our overrides. The native
      // content boxes must recover immediately, before any visual exit effect.
      if(before.length){document.head.append(exitSheet);for(const {root} of before)root.setAttribute('data-meet-support-restoring',scope);}
      active=false; current=null; offset=0;
      if(sheet.textContent) sheet.textContent='';
      sheet.remove(); rail.remove();
      for(const [element,attributes] of markers) for(const [name,value] of attributes) {
        if(value===null) element.removeAttribute(name); else element.setAttribute(name,value);
      }
      records.clear(); markers.clear();mediaSnapshots.clear();
      restoreMedia();
      for(const {root,rect} of before) {
        const target=box(root);
        if(target.width<1||target.height<1||getComputedStyle(root).transform!=='none') {
          root.removeAttribute('data-meet-support-restoring');continue;
        }
        // FLIP changes visual geometry only. Position/insets/content dimensions already
        // belong to Meet; physical content widths do not interpolate during the exit.
        const transform=`translate(${rect.x-target.x}px,${rect.y-target.y}px) scale(${rect.width/target.width},${rect.height/target.height})`;
        const animation=root.animate([{transform,transformOrigin:'0 0'},{transform:'none',transformOrigin:'0 0'}],{duration:timing.duration,easing:timing.easing,delay:timing.delay});
        exits.get(root)?.cancel();exits.set(root,animation);
        animation.finished.then(()=>{finishExit(root,animation);restoreMedia();}).catch(()=>finishExit(root,animation));
      }
      if(!exits.size)exitSheet.remove();
    }
    function render() {
      if(!active||!current) return;
      const {plan,items}=current;
      offset=Math.max(0,Math.min(offset,plan.axis==='x'?plan.scrollWidth-plan.rail.width:plan.scrollHeight-plan.rail.height));
      const css=[`[data-meet-support-duplicate="${scope}"]{display:none!important}`],pendingMoves=[];
      const railStyles={display:'block',position:'fixed',left:`${plan.rail.x}px`,top:`${plan.rail.y}px`,width:`${plan.rail.width}px`,height:`${plan.rail.height}px`,zIndex:'2147482800',borderRadius:'12px',background:'#202124',outlineOffset:'-3px'};
      for(const [name,value] of Object.entries(railStyles))if(railStyleValues.get(name)!==value){rail.style[name]=value;railStyleValues.set(name,value);}
      rail.setAttribute('aria-description',plan.axis==='x'?'Thumbnails below the stage. Use the wheel or the horizontal arrow keys to scroll.':'Thumbnails beside the stage. Use the wheel or the vertical arrow keys to scroll.');
      for(let i=0;i<items.length;i++) {
        const record=items[i],r=plan.tiles[i];
        const top=r.y-(plan.axis==='x'?0:offset),left=r.x-(plan.axis==='x'?offset:0);
        const cutTop=Math.max(0,plan.rail.y-top),cutBottom=Math.max(0,top+r.height-plan.rail.y-plan.rail.height);
        const cutLeft=Math.max(0,plan.rail.x-left),cutRight=Math.max(0,left+r.width-plan.rail.x-plan.rail.width);
        const hidden=cutTop>=r.height||cutBottom>=r.height||cutLeft>=r.width||cutRight>=r.width;
        const destination={x:left,y:top,width:r.width,height:r.height},signature=JSON.stringify(destination);
        if(record.destination!==signature){
          const from=record.destination?box(record.root):record.start;
          pendingMoves.push({element:record.root,from,to:destination});record.destination=signature;
        }
        css.push(`[data-meet-support-rail="${record.key}"]{position:fixed!important;inset:auto!important;left:${left}px!important;top:${top}px!important;width:${r.width}px!important;height:${r.height}px!important;min-width:0!important;min-height:0!important;max-width:none!important;max-height:none!important;margin:0!important;transform:none!important;translate:none;scale:none;transition:none!important;box-sizing:border-box!important;overflow:hidden!important;border-radius:12px!important;z-index:2147482900!important;clip-path:inset(${cutTop}px ${cutRight}px ${cutBottom}px ${cutLeft}px round 12px)!important;visibility:${hidden?'hidden':'visible'}!important;pointer-events:${hidden?'none':'auto'}!important;}`);
      }
      css.push(`[data-meet-support-fill="${scope}"]{position:absolute!important;inset:0!important;width:100%!important;height:100%!important;min-width:0!important;min-height:0!important;max-width:none!important;max-height:none!important;margin:0!important;transform:none!important;translate:none!important;scale:none!important;transition:none!important;animation:none!important;box-sizing:border-box!important;}`);
      css.push(`[data-meet-support-fill="${scope}"] video,[data-meet-support-rail^="${scope}-"] video{inset:0!important;width:100%!important;height:100%!important;object-fit:contain!important;}`);
      css.push(`[data-meet-support-unclip="${scope}"]{overflow:visible!important;transform:none!important;contain:none!important;}`);
      const value=css.join('\n');
      // All measurements precede writes. Dimensions reach their destination once;
      // only translate/scale interpolate, avoiding per-frame media layout updates.
      for(const {element} of pendingMoves){moves.get(element)?.cancel();moves.delete(element);}
      if(sheet.textContent!==value) sheet.textContent=value;
      for(const move of pendingMoves)animateVisual(move.element,move.from,move.to,motion);
    }
    function sync(input) {
      const roots=[...document.querySelectorAll(SEL.main)].filter(e=>e.getBoundingClientRect().width>220&&e.getBoundingClientRect().height>180&&e.querySelector(SEL.tile)&&!e.querySelector(SEL.leave));
      const main=roots.sort((a,b)=>{const x=box(a),y=box(b);return y.width*y.height-x.width*x.height;})[0];
      if(!main) { release({animate:false}); return null; }
      // Read native eligibility without our fixed sizes, forced visibility or duplicate
      // suppression. Otherwise a tile Meet retires stays eligible through records.has(),
      // and a hidden replacement can be promoted into an extra thumbnail.
      let nativeTiles;
      sheet.disabled=true;
      try {
        nativeTiles=[...main.querySelectorAll(SEL.tile)].filter(e=>!e.parentElement?.closest(SEL.tile)).filter(e=>{
          const r=box(e);
          return !e.closest('[aria-hidden="true"]')&&r.width>=48&&r.height>=40&&getComputedStyle(e).visibility!=='hidden';
        });
      } finally { sheet.disabled=false; }
      const candidates=[],duplicates=[],media=new Set(),tracks=new Set();
      for(const tile of nativeTiles) {
        const key=MeetMap.tileMediaKey(tile);
        // Separate MediaStream objects can still carry the same camera track.
        const ids=[...tile.querySelectorAll('video')].flatMap(video=>
          [...(video.srcObject?.getVideoTracks?.()||[])].filter(track=>track.readyState!=='ended').map(track=>track.id));
        if((key&&media.has(key))||ids.some(id=>tracks.has(id)))duplicates.push(tile);
        else candidates.push(tile);
        if(key)media.add(key);
        for(const id of ids)tracks.add(id);
      }
      if(!candidates.length) { release({animate:false}); return null; }
      const resuming=new Map([...exits.keys()].map(root=>[root,box(root)]));
      if(!active) {cancelExits();generation++;motion=nativeMotion(main);}
      let plan=MeetSupportLayout.placePresentation({...input,stage:targetBox(main),count:candidates.length});
      const previous=current?.plan;
      const closeRect=(a,b)=>['x','y','width','height'].every(k=>Math.abs(a[k]-b[k])<.5);
      // Computed transition edges round differently from DOMRects. Subpixel noise
      // is not a new destination; restarting a 500ms animation for it adds a tail.
      if(previous&&previous.axis===plan.axis&&previous.tiles.length===plan.tiles.length&&closeRect(previous.panel,plan.panel)&&closeRect(previous.rail,plan.rail)&&previous.tiles.every((r,i)=>closeRect(r,plan.tiles[i])))plan=previous;
      if(plan.hidden) { release(); return null; }
      // Refresh topology when Meet mounts/unmounts a tile; do not move its DOM nodes.
      const same=duplicates.length===(current?.duplicates.length||0)&&duplicates.every(e=>current?.duplicates.includes(e))&&candidates.length===records.size&&candidates.every(e=>records.has(e)&&records.get(e).root.isConnected&&records.get(e).root.contains(e)&&main.contains(records.get(e).root));
      if(!same) {
        const starts=new Map([...records].map(([tile,r])=>[tile,box(r.root)])),previousOffset=offset;
        release({animate:false});offset=previousOffset;
        for(const [index,tile] of candidates.entries()) {
          let root=tile;
          for(let parent=root.parentElement;parent&&parent!==main;parent=parent.parentElement) {
            if(nativeTiles.some(other=>other!==tile&&parent.contains(other))) break;
            root=parent;
          }
          const key=`${scope}-${index}`;
          rememberMedia(tile);
          records.set(tile,{tile,root,key,start:resuming.get(root)||starts.get(tile)||box(root)}); mark(root,'data-meet-support-rail',key);
          for(let node=tile;node&&node!==root;node=node.parentElement) mark(node,'data-meet-support-fill',scope);
          for(const video of tile.querySelectorAll('video')) for(let node=video.parentElement;node&&node!==tile;node=node.parentElement) mark(node,'data-meet-support-fill',scope);
          for(let node=root.parentElement;node&&node!==main.parentElement;node=node.parentElement) mark(node,'data-meet-support-unclip',scope);
        }
      }
      for(const tile of duplicates)mark(tile,'data-meet-support-duplicate',scope);
      // Native renderers may replace inner wrappers while retaining the tile/root.
      for(const tile of candidates) {
        rememberMedia(tile);
        const {root}=records.get(tile);
        for(let node=tile;node&&node!==root;node=node.parentElement) mark(node,'data-meet-support-fill',scope);
        for(const video of tile.querySelectorAll('video')) for(let node=video.parentElement;node&&node!==tile;node=node.parentElement) mark(node,'data-meet-support-fill',scope);
      }
      if(current&&current.plan.axis!==plan.axis)offset=0;
      active=true; current={plan,items:candidates.map(e=>records.get(e)),duplicates};
      if(!sheet.isConnected) document.head.append(sheet);
      // Share the native main's stacking context so this backdrop never covers its tiles.
      if(rail.parentElement!==main) main.append(rail);
      render();
      return {motion,axis:plan.axis,rect:plan.panel,root:main,elements:candidates,rail:plan.rail,source:'controlled-presentation-layout'};
    }
    function scroll(delta) {
      if(!active||!current||(current.plan.axis==='x'?current.plan.scrollWidth<=current.plan.rail.width:current.plan.scrollHeight<=current.plan.rail.height)) return false;
      offset+=delta; render(); return true;
    }
    function onWheel(event) {
      if(!active||!current) return;
      const r=current.plan.rail;
      if(event.clientX<r.x||event.clientX>r.x+r.width||event.clientY<r.y||event.clientY>r.y+r.height) return;
      if(scroll((Math.abs(event.deltaX)>Math.abs(event.deltaY)?event.deltaX:event.deltaY)*(event.deltaMode===1?20:event.deltaMode===2?r.height:1))) event.preventDefault();
    }
    rail.addEventListener('keydown',event=>{
      const extent=current?.plan.axis==='x'?current?.plan.rail.width:current?.plan.rail.height;
      const delta={ArrowDown:80,ArrowUp:-80,ArrowRight:80,ArrowLeft:-80,PageDown:extent,PageUp:-extent}[event.key];
      if(delta&&scroll(delta)) event.preventDefault();
    });
    document.addEventListener('wheel',onWheel,{capture:true,passive:false});
    return {sync,syncSurface,release,destroy(){cancelMoves();cancelExits();release({animate:false});document.removeEventListener('wheel',onWheel,true);}};
  }
  globalThis.MeetSupportPresentation={create};
})();
