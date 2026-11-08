/* Local presentation layout: keep the native tile nodes and their event handlers. */
(() => {
  'use strict';
  function create() {
    const scope = `support-${crypto.randomUUID()}`;
    const records = new Map();
    const markers = new Map();
    const sheet = document.createElement('style');
    const rail = document.createElement('div');
    rail.setAttribute('role','region');
    rail.setAttribute('aria-label','Miniaturas da reunião');
    rail.tabIndex = 0;
    let active = false, current = null, offset = 0;
    const box = e => { const r=e.getBoundingClientRect(); return {x:r.x,y:r.y,width:r.width,height:r.height}; };
    function mark(element, attribute, value) {
      if(!markers.has(element)) markers.set(element,new Map());
      const saved=markers.get(element);
      if(!saved.has(attribute)) { const previous=element.getAttribute(attribute); saved.set(attribute,previous?.startsWith(scope)?null:previous); }
      if(element.getAttribute(attribute)!==value) element.setAttribute(attribute,value);
    }
    function release() {
      active=false; current=null; offset=0;
      if(sheet.textContent) sheet.textContent='';
      sheet.remove(); rail.remove();
      for(const [element,attributes] of markers) for(const [name,value] of attributes) {
        if(value===null) element.removeAttribute(name); else element.setAttribute(name,value);
      }
      records.clear(); markers.clear();
    }
    function render() {
      if(!active||!current) return;
      const {plan,items}=current;
      offset=Math.max(0,Math.min(offset,plan.scrollHeight-plan.rail.height));
      const css=[];
      Object.assign(rail.style,{position:'fixed',left:`${plan.rail.x}px`,top:`${plan.rail.y}px`,width:`${plan.rail.width}px`,height:`${plan.rail.height}px`,zIndex:'2147482800',borderRadius:'12px',background:'#202124',outlineOffset:'-3px'});
      rail.setAttribute('aria-description',items.length>3?'Use a roda do mouse ou as setas para percorrer as miniaturas.':'Miniaturas nativas ao lado do painel de apoio.');
      for(let i=0;i<items.length;i++) {
        const record=items[i],r=plan.tiles[i];
        const top=r.y-offset,cutTop=Math.max(0,plan.rail.y-top),cutBottom=Math.max(0,top+r.height-plan.rail.y-plan.rail.height);
        const hidden=cutTop>=r.height||cutBottom>=r.height;
        css.push(`[data-meet-support-rail="${record.key}"]{position:fixed!important;inset:auto!important;left:${r.x}px!important;top:${top}px!important;width:${r.width}px!important;height:${r.height}px!important;min-width:0!important;min-height:0!important;max-width:none!important;max-height:none!important;margin:0!important;transform:none!important;translate:none!important;scale:none!important;transition:none!important;animation:none!important;box-sizing:border-box!important;overflow:hidden!important;border-radius:12px!important;z-index:2147482900!important;clip-path:inset(${cutTop}px 0 ${cutBottom}px 0 round 12px)!important;visibility:${hidden?'hidden':'visible'}!important;pointer-events:${hidden?'none':'auto'}!important;}`);
      }
      css.push(`[data-meet-support-fill="${scope}"]{position:absolute!important;inset:0!important;width:100%!important;height:100%!important;min-width:0!important;min-height:0!important;max-width:none!important;max-height:none!important;margin:0!important;transform:none!important;translate:none!important;scale:none!important;transition:none!important;animation:none!important;box-sizing:border-box!important;}`);
      css.push(`[data-meet-support-fill="${scope}"] video,[data-meet-support-rail^="${scope}-"] video{inset:0!important;width:100%!important;height:100%!important;object-fit:contain!important;}`);
      css.push(`[data-meet-support-unclip="${scope}"]{overflow:visible!important;transform:none!important;contain:none!important;}`);
      const value=css.join('\n');
      if(sheet.textContent!==value) sheet.textContent=value;
    }
    function sync(input) {
      const roots=[...document.querySelectorAll('main,[role="main"]')].filter(e=>e.getBoundingClientRect().width>220&&e.getBoundingClientRect().height>180&&e.querySelector('[data-layout]')&&!e.querySelector('button[aria-label="Leave call"],button[aria-label="Sair da chamada"],button[aria-label="Sair da ligação"]'));
      const main=roots.sort((a,b)=>{const x=box(a),y=box(b);return y.width*y.height-x.width*x.height;})[0];
      if(!main) { release(); return null; }
      const candidates=[...main.querySelectorAll('[data-layout]')].filter(e=>!e.parentElement?.closest('[data-layout]')).filter(e=>{
        const r=box(e);
        return !e.closest('[aria-hidden="true"]')&&(records.has(e)||(r.width>=48&&r.height>=40&&getComputedStyle(e).visibility!=='hidden'));
      });
      if(!candidates.length) { release(); return null; }
      const plan=MeetSupportLayout.placePresentation({...input,stage:box(main),count:candidates.length});
      if(plan.hidden) { release(); return null; }
      // Refresh topology when Meet mounts/unmounts a tile; do not move its DOM nodes.
      const same=candidates.length===records.size&&candidates.every(e=>records.has(e)&&records.get(e).root.isConnected&&records.get(e).root.contains(e)&&main.contains(records.get(e).root));
      if(!same) {
        release();
        for(const [index,tile] of candidates.entries()) {
          let root=tile;
          for(let parent=root.parentElement;parent&&parent!==main;parent=parent.parentElement) {
            if(candidates.some(other=>other!==tile&&parent.contains(other))) break;
            root=parent;
          }
          const key=`${scope}-${index}`;
          records.set(tile,{tile,root,key}); mark(root,'data-meet-support-rail',key);
          for(let node=tile;node&&node!==root;node=node.parentElement) mark(node,'data-meet-support-fill',scope);
          for(const video of tile.querySelectorAll('video')) for(let node=video.parentElement;node&&node!==tile;node=node.parentElement) mark(node,'data-meet-support-fill',scope);
          for(let node=root.parentElement;node&&node!==main.parentElement;node=node.parentElement) mark(node,'data-meet-support-unclip',scope);
        }
      }
      // Native renderers may replace inner wrappers while retaining the tile/root.
      for(const tile of candidates) {
        const {root}=records.get(tile);
        for(let node=tile;node&&node!==root;node=node.parentElement) mark(node,'data-meet-support-fill',scope);
        for(const video of tile.querySelectorAll('video')) for(let node=video.parentElement;node&&node!==tile;node=node.parentElement) mark(node,'data-meet-support-fill',scope);
      }
      active=true; current={plan,items:candidates.map(e=>records.get(e))};
      if(!sheet.isConnected) document.head.append(sheet);
      // Share the native main's stacking context so this backdrop never covers its tiles.
      if(rail.parentElement!==main) main.append(rail);
      render();
      return {rect:plan.panel,root:main,elements:candidates,rail:plan.rail,source:'controlled-presentation-layout'};
    }
    function scroll(delta) {
      if(!active||!current||current.plan.scrollHeight<=current.plan.rail.height) return false;
      offset+=delta; render(); return true;
    }
    function onWheel(event) {
      if(!active||!current) return;
      const r=current.plan.rail;
      if(event.clientX<r.x||event.clientX>r.x+r.width||event.clientY<r.y||event.clientY>r.y+r.height) return;
      if(scroll(event.deltaY*(event.deltaMode===1?20:event.deltaMode===2?r.height:1))) event.preventDefault();
    }
    rail.addEventListener('keydown',event=>{
      const delta={ArrowDown:80,ArrowUp:-80,PageDown:current?.plan.rail.height,PageUp:-current?.plan.rail.height}[event.key];
      if(delta&&scroll(delta)) event.preventDefault();
    });
    document.addEventListener('wheel',onWheel,{capture:true,passive:false});
    return {sync,release,destroy(){release();document.removeEventListener('wheel',onWheel,true);}};
  }
  globalThis.MeetSupportPresentation={create};
})();
