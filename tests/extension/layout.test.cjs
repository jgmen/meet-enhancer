const assert=require('node:assert/strict');
const {placeLauncher,overlap}=require('../../extension/layout.js');
const cases=[
 {name:'wide toolbar',width:1440,height:900,controls:{x:400,y:820,width:640,height:64},panels:[],blockers:[{x:400,y:820,width:640,height:64}]},
 {name:'chat open',width:1164,height:1166,controls:{x:268,y:1086,width:628,height:80},panels:[{x:789,y:65,width:358,height:1013}],blockers:[{x:268,y:1086,width:628,height:80}]},
 {name:'narrow window',width:780,height:494,controls:{x:12,y:410,width:610,height:64},panels:[{x:405,y:65,width:358,height:340}],blockers:[{x:12,y:410,width:610,height:64}]},
 {name:'mobile-width fallback',width:320,height:640,panels:[],blockers:[{x:0,y:560,width:320,height:80}]},
];
for(const c of cases){const p=placeLauncher(c);assert.equal(p.hidden,false,c.name);assert.ok(p.x>=12&&p.y>=12,c.name);assert.ok(p.x+p.size<=c.width-12&&p.y+p.size<=c.height-12,c.name);for(const b of [...c.panels,...c.blockers])assert.equal(overlap({...p,width:p.size,height:p.size},b),false,c.name);}
assert.equal(placeLauncher({width:180,height:180,panels:[{x:0,y:0,width:180,height:180}]}).hidden,true,'full modal yields browser-action fallback');
console.log('Geometry: 5 cases passed');

const {placePanel}=require('../../extension/layout.js');
for(const [width,height] of [[1440,900],[1024,768],[800,600],[360,640]]) {
 const dock=placePanel({width,height});
 if(!dock.hidden && (dock.x<0 || dock.x+dock.width>width || dock.y+dock.height>height-80)) throw Error('Dock out of bounds');
}
const dock=placePanel({width:1024,height:768,panels:[{x:654,y:64,width:358,height:604}]});
if(dock.hidden || dock.x+dock.width>642) throw Error('Dock must avoid native chat');
if(!placePanel({width:480,height:640,panels:[{x:110,y:64,width:358,height:480}]}).hidden) throw Error('Insufficient dock space must be hidden');
console.log('In-call panel: 6 geometry cases passed');

const {placeFloating}=require('../../extension/layout.js');
for(const [width,height] of [[1440,900],[800,600],[360,640]]) {
 for(const preferred of [{x:-100,y:-100,width:340,height:500},{x:2000,y:1500,width:900,height:1000}]) {
  const r=placeFloating({width,height,preferred});
  if(!r.hidden && (r.x<12 || r.y<64 || r.x+r.width>width-12 || r.y+r.height>height-92)) throw Error('Floating window must stay inside safe bounds');
 }
}
const floatChat=placeFloating({width:1024,height:768,panels:[{x:654,y:64,width:358,height:604}],preferred:{x:600,y:100,width:400,height:400}});
if(floatChat.hidden || floatChat.x+floatChat.width>642) throw Error('Floating window must be clamped before chat');
console.log('Floating window: 7 geometry cases passed');

const {resizeRect,snapSide}=require('../../extension/layout.js');
const source={x:100,y:100,width:340,height:400};
const west=resizeRect(source,'w',1000,0);if(west.width!==260 || west.x+west.width!==440) throw Error('West resize must keep right edge fixed at minimum');
const north=resizeRect(source,'n',0,1000);if(north.height!==240 || north.y+north.height!==500) throw Error('North resize must keep bottom fixed');
if(snapSide(10,1000)!=='left'||snapSide(990,1000)!=='right'||snapSide(500,1000)!==null) throw Error('Snap thresholds');
const leftDock=require('../../extension/layout.js').placePanel({width:1000,height:800,dockWidth:450,side:'left'});if(leftDock.x!==12||leftDock.width!==450)throw Error('Resizable left dock');
console.log('Edge resize and snapping: 4 cases passed');

const {placeStage}=require('../../extension/layout.js');
const stage={x:16,y:90,width:900,height:600};
const full=placeStage({width:1200,height:850,stage});if(JSON.stringify({...full,hidden:undefined})!==JSON.stringify(stage)) throw Error('Native stage geometry must be preserved');
const clipped=placeStage({width:1200,height:850,stage,panels:[{x:800,y:60,width:380,height:650}]});if(clipped.x+clipped.width>788)throw Error('Stage must avoid native panel');
const fallbackStage=placeStage({width:1200,height:850});if(fallbackStage.hidden||fallbackStage.width<1000)throw Error('Stage fallback must expand beyond dock');
if(!placeStage({width:200,height:200,stage:{x:12,y:64,width:100,height:80}}).hidden)throw Error('Stage must hide when too small');
console.log('Native stage: 4 cases passed');

const camera={x:106,y:64,width:2115,height:1071},selfView={x:2060,y:987,width:235,height:132};
const noSharing=placeStage({width:2327,height:1223,stage:camera,protectedTiles:[selfView]});
if(noSharing.hidden||require('../../extension/layout.js').overlap(noSharing,selfView,0)||noSharing.width<1400)throw Error('No-sharing stage must preserve floating self-view');
const movedSelf={x:120,y:80,width:235,height:132};
const movedStage=placeStage({width:2327,height:1223,stage:camera,protectedTiles:[movedSelf]});
if(movedStage.hidden||require('../../extension/layout.js').overlap(movedStage,movedSelf,0))throw Error('Moved self-view must remain clear');
const blockedStage=placeStage({width:1000,height:800,stage:{x:16,y:64,width:960,height:600},protectedTiles:[{x:16,y:64,width:960,height:600}]});
if(!blockedStage.hidden)throw Error('Fully blocked stage must hide');
console.log('No-sharing stage: 3 cases passed');

const {placePresentation}=require('../../extension/layout.js');
for(const count of [1,2,3,8]) {
 const plan=placePresentation({width:1600,height:900,stage:{x:16,y:64,width:1568,height:736},count});
 if(plan.hidden||plan.panel.width<plan.rail.width*2)throw Error('Presentation panel must dominate');
 for(const tile of plan.tiles)if(tile.x<plan.panel.x+plan.panel.width+12)throw Error('Every native tile belongs in right rail');
 if(count>3&&plan.scrollHeight<=plan.rail.height)throw Error('Many participants need scrolling');
}
console.log('Controlled presentation: 4 cases passed');

for(const count of [1,2,6]) {
 const plan=placePresentation({width:560,height:850,stage:{x:16,y:64,width:528,height:686},count});
 assert.equal(plan.hidden,false);assert.equal(plan.axis,'x');
 assert.equal(plan.panel.width,528);assert.ok(plan.rail.y>=plan.panel.y+plan.panel.height+12);
 assert.ok(plan.tiles.every(t=>t.y===plan.rail.y));
 if(count===6)assert.ok(plan.scrollWidth>plan.rail.width);
}
console.log('Responsive bottom filmstrip: 3 cases passed');
