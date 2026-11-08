/* Compare support-first and chat-afterwards in every native view; restore original view. */
const {chromium}=require(process.env.REA_PLAYWRIGHT_MODULE||'playwright-core');
const fs=require('node:fs'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.connectOverCDP('http://127.0.0.1:9222');
 let page,session,original,status='failed',restored=false;const results=[];
 try{
  for(const p of browser.contexts().flatMap(c=>c.pages())){const s=await p.context().newCDPSession(p);if((await s.send('Target.getTargetInfo')).targetInfo.targetId===process.argv[2]){page=p;session=s;break;}await s.detach();}
  assert.ok(page,'Explicit authorized target required');page.setDefaultTimeout(10000);await page.bringToFront();
  const panel=page.locator('#meet-enhancer-support-launcher').getByRole('region',{name:'Painel de apoio na reunião'});
  const entry=page.locator('#meet-support-sidebar-entry').getByRole('button',{name:'Painel de apoio',exact:true});
  async function close(){if(await panel.isVisible())await panel.getByRole('button',{name:'Fechar painel de apoio'}).click();for(const id of ['2','10']){const control=page.locator(`button[data-panel-id="${id}"]`);for(let i=0;i<2&&await control.getAttribute('aria-expanded')==='true';i++)await control.click();}await page.waitForTimeout(750);}
  async function dialog(){await close();const d=page.getByRole('dialog').filter({hasText:'Adjust view'});if(!await d.isVisible()){await page.locator('button[aria-label="More options"]').click();await page.getByRole('menuitem').filter({hasText:'Adjust view'}).click();}await d.waitFor({state:'visible'});return d;}
  original=await(await dialog()).locator('input[name="preferences"]:checked').inputValue();
  async function choose(value){const d=await dialog();await d.locator(`input[name="preferences"][value="${value}"]`).check();await d.getByRole('button',{name:'Close',exact:true}).click();await page.waitForTimeout(750);}
  async function capture(kind){return page.evaluate(async kind=>{
    const main=[...document.querySelectorAll('main')].find(e=>e.querySelector('[data-layout]'));
    const box=e=>{const r=e.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height}};
    const state=()=>({main:box(main),tiles:[...main.querySelectorAll('[data-layout]')].filter(e=>!e.closest('[aria-hidden="true"]')&&getComputedStyle(e).visibility!=='hidden').map(box).filter(r=>r.width>=48&&r.height>=40).sort((a,b)=>a.x-b.x||a.y-b.y)});
    const before=state(),frames=[],effects=[],start=performance.now();
    if(kind==='support')document.querySelector('#meet-support-sidebar-entry').shadowRoot.querySelector('button').click();else document.querySelector('button[data-panel-id="2"]').click();
    await new Promise(resolve=>{function frame(){const t=performance.now()-start;frames.push({t,...state()});for(const a of main.getAnimations({subtree:true})){if(!['left','width','top','height'].includes(a.transitionProperty))continue;const e={property:a.transitionProperty,timing:a.effect.getTiming(),keyframes:a.effect.getKeyframes().map(f=>Object.fromEntries(Object.entries(f).filter(([k])=>['offset','easing','left','width','top','height'].includes(k))))};if(!effects.some(x=>JSON.stringify(x)===JSON.stringify(e)))effects.push(e);}if(t<900)requestAnimationFrame(frame);else resolve();}requestAnimationFrame(frame);});
    return{before,after:state(),frames,effects,chatExpanded:document.querySelector('button[data-panel-id="2"]').getAttribute('aria-expanded'),toolsExpanded:document.querySelector('button[data-panel-id="10"]').getAttribute('aria-expanded'),manualMainMarkers:document.querySelectorAll('[data-meet-support-sidebar-main],[data-meet-support-sidebar-fit]').length};
  },kind);}
  for(const[value,label]of Object.entries({XHgP6b:'Auto (dynamic)',ObfsIf:'Tiled (legacy)',mvZqyf:'Spotlight',PvRhvb:'Sidebar'})){
   await choose(value);const support=await capture('support');assert.equal(support.chatExpanded,'false');assert.equal(support.toolsExpanded,'true');assert.equal(support.manualMainMarkers,0);await close();const chat=await capture('chat');assert.equal(support.after.tiles.length,chat.after.tiles.length);
   let error=0;for(let i=0;i<chat.after.tiles.length;i++)for(const k of ['x','y','width','height'])error=Math.max(error,Math.abs(chat.after.tiles[i][k]-support.after.tiles[i][k]));assert.ok(error<1,`${label}: native tile geometry differs by ${error}px`);
   const geometryAnimations=chat.effects.filter(e=>['left','width','top','height'].includes(e.property));for(const native of geometryAnimations){assert.ok(support.effects.some(own=>own.property===native.property&&own.timing.duration===native.timing.duration&&own.timing.easing===native.timing.easing&&JSON.stringify(own.keyframes)===JSON.stringify(native.keyframes)),`${label}: missing matching ${native.property} animation`);}
   results.push({layout:label,maxTileGeometryError:error,supportOpenedBeforeChat:true,support,chat});await close();
  }
  await choose(original);restored=true;await entry.click();await panel.waitFor({state:'visible'});status='passed';
 }finally{
  if(page&&original&&!restored){try{const own=page.locator('#meet-enhancer-support-launcher').getByRole('region',{name:'Painel de apoio na reunião'});if(await own.isVisible())await own.getByRole('button',{name:'Fechar painel de apoio'}).click();let d=page.getByRole('dialog').filter({hasText:'Adjust view'});if(!await d.isVisible()){await page.locator('button[aria-label="More options"]').click();await page.getByRole('menuitem').filter({hasText:'Adjust view'}).click();}await d.locator(`input[name="preferences"][value="${original}"]`).check();await d.getByRole('button',{name:'Close',exact:true}).click();restored=true;}catch{}}
  fs.writeFileSync('artifacts/extension/native-layout-matrix-live-results.json',JSON.stringify({status,scope:'actual authorized Meet; support-first native host vs chat in all four view layouts',originalMeetLayoutRestored:restored,results,mediaOrParticipantActions:false},null,2)+'\n');console.log(JSON.stringify({status,layouts:results.length,maxTileGeometryError:Math.max(...results.map(r=>r.maxTileGeometryError)),originalMeetLayoutRestored:restored}));if(session)await session.detach();await browser.close();
 }
})().catch(e=>{console.error(e.message.slice(0,900));process.exitCode=1});
