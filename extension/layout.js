/* Pure geometry; shared with the browser tests. No Meet content is read here. */
((root) => {
  'use strict';
  const overlap = (a, b, gap = 6) => a.x < b.x + b.width + gap && a.x + a.width + gap > b.x && a.y < b.y + b.height + gap && a.y + a.height + gap > b.y;
  function placeLauncher({ width, height, controls = null, panels = [], blockers = [] }) {
    const size = width < 480 ? 40 : 44;
    const margin = 12;
    const candidates = [];
    if (controls) {
      const y = controls.y + (controls.height - size) / 2;
      candidates.push({ x: controls.x - size - 12, y }, { x: controls.x + controls.width + 12, y });
    }
    const right = panels.reduce((edge, p) => p.x > width / 2 ? Math.min(edge, p.x - 12) : edge, width - margin);
    candidates.push({ x: right - size, y: height - 100 - size }, { x: right - size, y: 76 }, { x: margin, y: 76 }, { x: margin, y: height - 100 - size });
    // Additional edge positions handle dialog, chat and small-window combinations.
    for (const y of [132, 188, Math.round(height / 2), height - 64]) {
      candidates.push({ x: margin, y }, { x: right - size, y });
    }
    for (const p of candidates) {
      const box = { ...p, width: size, height: size };
      if (p.x < margin || p.y < margin || p.x + size > width - margin || p.y + size > height - margin) continue;
      if ([...panels, ...blockers].some((b) => overlap(box, b))) continue;
      return { x: Math.round(p.x), y: Math.round(p.y), size, hidden: false };
    }
    // Keep the browser action available rather than covering a blocked control.
    return { x: margin, y: margin, size, hidden: true };
  }
  function placePanel({width, height, controls = null, panels = [], dockWidth = 320, side = 'right'}) {
    const margin = 12;
    const top = 64;
    const bottom = Math.min(height - 92, controls ? controls.y - 12 : height - 92);
    const right = panels.reduce((edge, p) => p.x > width / 2 ? Math.min(edge, p.x - margin) : edge, width - margin);
    const panelWidth = Math.min(Math.max(260,dockWidth), right - margin);
    const panelHeight = Math.max(0, bottom - top);
    const rect = {x:side === 'left' ? margin : right - panelWidth, y:top, width:panelWidth, height:panelHeight};
    return {...rect, hidden:panelWidth < 220 || panelHeight < 180 || panels.some(p => overlap(rect, p, 0))};
  }
  function placeFloating({width, height, controls = null, panels = [], preferred = {x:80,y:96,width:340,height:500}}) {
    const area = placePanel({width,height,controls,panels});
    const left = 12, top = area.y;
    const right = area.x + area.width;
    const maxWidth = Math.max(0,right-left), maxHeight = area.height;
    const w = Math.min(Math.max(260,preferred.width),maxWidth);
    const h = Math.min(Math.max(240,preferred.height),maxHeight);
    const x = Math.max(left,Math.min(preferred.x,right-w));
    const y = Math.max(top,Math.min(preferred.y,top+maxHeight-h));
    const rect = {x,y,width:w,height:h};
    return {...rect,hidden:area.hidden || panels.some(p=>overlap(rect,p,0))};
  }
  function resizeRect(rect, edge, dx, dy) {
    const next = {...rect};
    if (edge.includes('e')) next.width = Math.max(260,rect.width+dx);
    if (edge.includes('s')) next.height = Math.max(240,rect.height+dy);
    if (edge.includes('w')) { next.width=Math.max(260,rect.width-dx); next.x=rect.x+rect.width-next.width; }
    if (edge.includes('n')) { next.height=Math.max(240,rect.height-dy); next.y=rect.y+rect.height-next.height; }
    return next;
  }
  function snapSide(x, width, threshold = 28) {
    return x <= threshold ? 'left' : x >= width-threshold ? 'right' : null;
  }
  function placeStage({width,height,controls=null,panels=[],stage=null,protectedTiles=[]}) {
    const fallback=placePanel({width,height,controls,panels});
    const raw=stage || {x:12,y:fallback.y,width:fallback.x+fallback.width-12,height:fallback.height};
    const x=Math.max(0,raw.x),y=Math.max(0,raw.y);
    let right=Math.min(width,raw.x+raw.width),bottom=Math.min(height,raw.y+raw.height,controls?controls.y-8:height);
    for(const p of panels) if(p.x>x && p.y<bottom && p.y+p.height>y) right=Math.min(right,p.x-12);
    let rect={x,y,width:Math.max(0,right-x),height:Math.max(0,bottom-y)};
    // An expanded camera tile may have a floating self-view overlapping it.
    // Keep the largest usable rectangle that excludes every neighboring tile.
    for(const tile of protectedTiles) {
      if(!overlap(rect,tile,8)) continue;
      const edgeX=rect.x+rect.width,edgeY=rect.y+rect.height;
      const options=[
        {...rect,width:Math.max(0,tile.x-12-rect.x)},
        {x:tile.x+tile.width+12,y:rect.y,width:Math.max(0,edgeX-tile.x-tile.width-12),height:rect.height},
        {...rect,height:Math.max(0,tile.y-12-rect.y)},
        {x:rect.x,y:tile.y+tile.height+12,width:rect.width,height:Math.max(0,edgeY-tile.y-tile.height-12)},
      ].filter(r=>r.width>=220&&r.height>=180&&!overlap(r,tile,8));
      options.sort((a,b)=>b.width*b.height-a.width*a.height);
      rect=options[0]||{...rect,width:0,height:0};
    }
    return {...rect,hidden:rect.width<220||rect.height<180||[...panels,...protectedTiles].some(p=>overlap(rect,p,0))};
  }
  function placePresentation(input) {
    const area=placeStage(input),gap=16;
    const horizontal=area.width<620;
    const railWidth=Math.min(560,Math.max(150,area.width*.26));
    const railHeight=Math.min(180,Math.max(100,area.height*.25));
    const panel={x:area.x,y:area.y,width:horizontal?area.width:area.width-railWidth-gap,height:horizontal?area.height-railHeight-gap:area.height};
    const rail=horizontal?{x:area.x,y:panel.y+panel.height+gap,width:area.width,height:railHeight}:{x:panel.x+panel.width+gap,y:area.y,width:railWidth,height:area.height};
    const rows=Math.min(3,input.count),tileGap=12;
    const tileHeight=horizontal?rail.height:(rail.height-tileGap*(rows-1))/Math.max(1,rows);
    const tileWidth=horizontal?Math.min(rail.width,rail.height*16/9):rail.width;
    const tiles=Array.from({length:input.count},(_,i)=>({x:rail.x+(horizontal?i*(tileWidth+tileGap):0),y:rail.y+(horizontal?0:i*(tileHeight+tileGap)),width:tileWidth,height:tileHeight}));
    return {panel,rail,tiles,axis:horizontal?'x':'y',scrollWidth:horizontal?input.count*(tileWidth+tileGap)-tileGap:rail.width,scrollHeight:horizontal?rail.height:input.count*(tileHeight+tileGap)-tileGap,hidden:area.hidden||panel.width<220||panel.height<180||tileHeight<80};
  }
  const api = { placeLauncher, placePanel, placeFloating, placeStage, placePresentation, resizeRect, snapSide, overlap };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MeetSupportLayout = api;
})(globalThis);
