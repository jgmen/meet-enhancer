/* Explicit target required; operates only the extension and restores native chat state. */
const {chromium}=require(process.env.REA_PLAYWRIGHT_MODULE||'playwright-core');
const fs=require('node:fs'),assert=require('node:assert/strict');
(async()=>{
 const b=await chromium.connectOverCDP('http://127.0.0.1:9222');const results=[];let session;let status='failed';
 try{
  let p;for(const q of b.contexts().flatMap(c=>c.pages())){const s=await q.context().newCDPSession(q);if((await s.send('Target.getTargetInfo')).targetInfo.targetId===process.argv[2]){p=q;session=s;break;}await s.detach();}assert.ok(p,'Authorized target required');p.setDefaultTimeout(7000);
  const host=p.locator('#meet-enhancer-support-launcher'),panel=host.getByRole('region',{name:'Janela',exact:true}),open=host.getByRole('button',{name:'Abrir janela',exact:true});
  if(!await panel.isVisible())await open.click();const modes=({selectOption:async v=>{await panel.getByRole('button',{name:'Opções da janela'}).click();await panel.getByRole('menuitemradio',{name:{docked:'Lateral direita','docked-left':'Lateral esquerda',floating:'Janela flutuante',stage:'Tela cheia da reunião'}[v],exact:true}).click()},inputValue:async()=>panel.locator('[role=menuitemradio][aria-checked=true]').getAttribute('data-value')});await modes.selectOption('floating');await p.waitForTimeout(350);
  const move=panel.getByRole('button',{name:'Mover janela',exact:true}),resize=panel.getByRole('button',{name:'Redimensionar janela',exact:true});

  await modes.selectOption('floating');await p.waitForTimeout(400);
  const before=await panel.boundingBox();let handle=await move.boundingBox();
  await p.mouse.move(handle.x+handle.width/2,handle.y+handle.height/2);await p.mouse.down();await p.mouse.move(handle.x+handle.width/2+110,handle.y+handle.height/2+50,{steps:8});await p.mouse.up();
  const moved=await panel.boundingBox();results.push({case:'real-call-pointer-move',before,after:moved});assert.ok(moved.x>before.x+90&&moved.y>before.y+35);
  handle=await resize.boundingBox();await p.mouse.move(handle.x+handle.width/2,handle.y+handle.height/2);await p.mouse.down();await p.mouse.move(handle.x+handle.width/2+60,handle.y+handle.height/2+20,{steps:6});await p.mouse.up();
  const resized=await panel.boundingBox();assert.ok(resized.width>moved.width+45);results.push({case:'real-call-pointer-resize',before:moved,after:resized});
  await move.focus();await p.keyboard.press('ArrowLeft');assert.ok((await panel.boundingBox()).x<resized.x-8);results.push({case:'real-call-keyboard-move',passed:true});
  const chat=p.locator('button[aria-label="Chat with everyone"],button[aria-label="Conversar com todos"]');
  if(await chat.count()&&await chat.first().isVisible()){const initial=await chat.first().getAttribute('aria-expanded');try{await chat.first().click();await p.waitForTimeout(900);const rect=await panel.boundingBox();const native=await p.evaluate(()=>[...document.querySelectorAll('div[data-panel-id]')].map(e=>{const r=e.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height}}).filter(r=>r.width>200&&r.height>120));if(rect)for(const r of native)assert.equal(require('../../extension/layout.js').overlap(rect,r,0),false);results.push({case:'real-call-chat-toggle',rect,native});}finally{if(await chat.first().getAttribute('aria-expanded')!==initial)await chat.first().click();}}
  await modes.selectOption('docked');assert.equal(await move.isVisible(),true,'Title bar stays draggable while docked');await modes.selectOption('floating');await p.waitForTimeout(350);await move.waitFor({state:'visible'});results.push({case:'real-call-dock-float-round-trip',passed:true});
  status='passed';
 }finally{
  fs.writeFileSync('artifacts/extension/floating-live-results.json',JSON.stringify({status,scope:'actual authorized Meet call; extension drag/resize/modes and native chat',results,media_actions:false,window_bounds_changed:false,floating_panel_left_open:status==='passed'},null,2)+'\n');console.log(JSON.stringify({status,cases:results.length}));if(session)await session.detach();await b.close();
 }
})().catch(e=>{console.error(e.message.replace(/https?:\/\/\S+/g,'[omitted]').slice(0,700));process.exitCode=1});
