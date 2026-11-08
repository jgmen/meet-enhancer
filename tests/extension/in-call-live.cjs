/* Explicit authorized target only. No media, admission, messaging or participant actions. */
const {chromium}=require(process.env.REA_PLAYWRIGHT_MODULE||'playwright-core');
const fs=require('node:fs'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.connectOverCDP('http://127.0.0.1:9222');let page,session,cdp,win,original;const results=[];
 try{
  for(const p of browser.contexts().flatMap(c=>c.pages())){const s=await p.context().newCDPSession(p);if((await s.send('Target.getTargetInfo')).targetInfo.targetId===process.argv[2]){page=p;session=s;break;}await s.detach();}
  assert.ok(page,'Explicit authorized target required');page.setDefaultTimeout(7000);
  cdp=await browser.newBrowserCDPSession();win=await cdp.send('Browser.getWindowForTarget',{targetId:process.argv[2]});original=(await cdp.send('Browser.getWindowBounds',{windowId:win.windowId})).bounds;
  const host=page.locator('#meet-enhancer-support-launcher'),open=host.getByRole('button',{name:'Abrir janela',exact:true}),panel=host.getByRole('region',{name:'Janela',exact:true});
  if(!await panel.isVisible())await open.click();await panel.waitFor({state:'visible'});
  async function record(name){await page.waitForTimeout(800);const data=await page.evaluate(()=>{const host=document.querySelector('#meet-enhancer-support-launcher'),panel=host.shadowRoot.querySelector('.meet-window');const box=e=>{const r=e.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height}};return{viewport:{width:innerWidth,height:innerHeight},count:document.querySelectorAll('#meet-enhancer-support-launcher').length,hidden:panel.hidden,panel:box(panel),square:box(host.shadowRoot.querySelector('.meet-window-body')),native_panels:[...document.querySelectorAll('div[data-panel-id]')].map(box).filter(r=>r.width>200&&r.height>120)}});results.push({case:name,...data});assert.equal(data.count,1);if(!data.hidden){assert.ok(data.panel.x>=0&&data.panel.y>=0&&data.panel.x+data.panel.width<=data.viewport.width);assert.ok(data.panel.y+data.panel.height<=data.viewport.height-70);assert.ok(Math.abs(data.square.width-data.square.height)<1);for(const p of data.native_panels)assert.equal(require('../../extension/layout.js').overlap(data.panel,p,0),false);}}
  await record('open-in-real-call');await panel.getByRole('radio',{name:'Lilás',exact:true}).check();await panel.getByRole('img',{name:'Quadrado demonstrativo lilás'}).waitFor();await panel.getByRole('radio',{name:'Azul',exact:true}).check();
  const chat=page.locator('button[aria-label="Chat with everyone"],button[aria-label="Conversar com todos"]');
  if(await chat.count()&&await chat.first().isVisible()){const state=await chat.first().getAttribute('aria-expanded');try{await chat.first().click();await record('real-chat-toggle');}finally{if(await chat.first().getAttribute('aria-expanded')!==state)await chat.first().click();}}
  await cdp.send('Browser.setWindowBounds',{windowId:win.windowId,bounds:{windowState:'normal'}});
  for(const[width,height]of[[1440,900],[1024,768],[800,600]]){await cdp.send('Browser.setWindowBounds',{windowId:win.windowId,bounds:{width,height}});await page.waitForTimeout(350);await record(`real-window-${width}x${height}`);}
  await panel.getByRole('button',{name:'Fechar janela'}).click();assert.equal(await panel.isVisible(),false);await open.click();await panel.waitFor({state:'visible'});await record('reopened-in-call');
 }finally{
  let restored=false;if(cdp&&original){await cdp.send('Browser.setWindowBounds',{windowId:win.windowId,bounds:{windowState:'normal'}});await cdp.send('Browser.setWindowBounds',{windowId:win.windowId,bounds:{left:original.left,top:original.top,width:original.width,height:original.height}});if(original.windowState!=='normal')await cdp.send('Browser.setWindowBounds',{windowId:win.windowId,bounds:{windowState:original.windowState}});await page.waitForTimeout(500);const final=(await cdp.send('Browser.getWindowBounds',{windowId:win.windowId})).bounds;restored=['left','top','width','height','windowState'].every(k=>final[k]===original[k]);}
  const data={scope:'actual authorized Meet call, in-page extension panel',cases:results,original_window_restored:restored,panel_left_open:true};fs.writeFileSync('artifacts/extension/in-call-live-results.json',JSON.stringify(data,null,2)+'\n');console.log(JSON.stringify({cases:results.length,original_window_restored:restored}));if(session)await session.detach();if(cdp)await cdp.detach();await browser.close();
 }
})().catch(e=>{console.error(e.message.replace(/https?:\/\/\S+/g,'[omitted]').slice(0,600));process.exitCode=1});
