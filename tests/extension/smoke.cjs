const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {chromium}=require(process.env.REA_PLAYWRIGHT_MODULE||'playwright-core');
(async()=>{
 const root=path.resolve(__dirname,'../..'),ext=path.join(root,'extension'),art=path.join(root,'artifacts/extension');fs.mkdirSync(art,{recursive:true});
 const profile=fs.mkdtempSync(path.join(os.tmpdir(),'meet-support-test-'));
 const context=await chromium.launchPersistentContext(profile,{executablePath:process.env.CHROMIUM_EXECUTABLE||'/usr/bin/chromium',headless:false,viewport:null,args:[`--disable-extensions-except=${ext}`,`--load-extension=${ext}`,'--window-size=1440,1000']});
 const results=[];context.setDefaultTimeout(10000);console.log('MV3 test browser started');
 try{
  const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker',{timeout:15000});
  const extensionId=new URL(worker.url()).host;assert.ok(extensionId);
  const fixture=fs.readFileSync(path.join(__dirname,'fixture.html'),'utf8');
  await context.route('https://meet.google.com/**',r=>r.fulfill({status:200,contentType:'text/html',headers:{'Content-Security-Policy':"require-trusted-types-for 'script'"},body:fixture}));
  let page=await context.newPage();await page.goto('https://meet.google.com/extension-layout-test');
  let launcher=page.locator('#meet-enhancer-support-launcher');let open=launcher.getByRole('button',{name:'Open canvas'});
  await open.waitFor({state:'visible'});await page.waitForFunction(()=>{const b=document.querySelector('#meet-enhancer-support-launcher')?.shadowRoot?.querySelector('button');return b&&!b.disabled;});
  const initialBrowserCDP=await context.browser().newBrowserCDPSession();const pageCDP=await context.newCDPSession(page);const pageTarget=(await pageCDP.send('Target.getTargetInfo')).targetInfo.targetId;const initialWindow=await initialBrowserCDP.send('Browser.getWindowForTarget',{targetId:pageTarget});
  async function normalizeWindow(){await initialBrowserCDP.send('Browser.setWindowBounds',{windowId:initialWindow.windowId,bounds:{windowState:'normal'}});await initialBrowserCDP.send('Browser.setWindowBounds',{windowId:initialWindow.windowId,bounds:{width:1800,height:1000}});await page.waitForTimeout(450);for(let i=0;i<6;i++){const bounds=(await initialBrowserCDP.send('Browser.getWindowBounds',{windowId:initialWindow.windowId})).bounds;if(bounds.width===1800&&bounds.height===1000)break;await initialBrowserCDP.send('Browser.setWindowBounds',{windowId:initialWindow.windowId,bounds:{width:1800,height:1000}});await page.waitForTimeout(350);}}
  await normalizeWindow();await page.setViewportSize({width:1440,height:850});let before,outerBefore;
  await open.click();
  let inCall = launcher.getByRole('region',{name:'Canvas',exact:true});
  await inCall.waitFor({state:'visible'});
  // Overlay behavior is tested in floating mode; native right docking has dedicated suites.
  await ({selectOption:async v=>{await inCall.getByRole('button',{name:'Window options'}).click();await inCall.getByRole('menuitemradio',{name:{docked:'Right side','docked-left':'Left side',floating:'Floating window',stage:'Meeting full screen'}[v],exact:true}).click()},inputValue:async()=>inCall.locator('[role=menuitemradio][aria-checked=true]').getAttribute('data-value')}).selectOption('floating');
  const pageWidth = await page.evaluate(()=>innerWidth);
  for(const mode of ['auto','tiled','spotlight','sidebar']) {
    await page.locator('#layout').selectOption(mode);await page.waitForTimeout(180);
    assert.ok(await inCall.isVisible());
    assert.equal(await page.evaluate(()=>innerWidth),pageWidth);
  }
  for(const name of ['Window options','Minimize window','Maximize window','Close window'])assert.ok(await inCall.getByRole('button',{name,exact:true}).isVisible(),name);
  await page.locator('#chat').click();await page.waitForFunction(()=>{const p=document.querySelector('#meet-enhancer-support-launcher').shadowRoot.querySelector('.meet-window').getBoundingClientRect(),c=document.querySelector('#native-chat').getBoundingClientRect();return p.right<=c.left;});
  const dock=await inCall.boundingBox(),chatBox=await page.locator('#native-chat').boundingBox();
  assert.equal(require('../../extension/layout.js').overlap(dock,chatBox,0),false);
  await page.screenshot({path:path.join(art,'in-call-panel-preview.png')});
  await inCall.getByRole('button',{name:'Close window'}).click();
  assert.equal(await inCall.isVisible(),false);
  await open.click();await inCall.getByRole('button',{name:'Close window'}).focus();
  await page.keyboard.press('Escape');assert.equal(await inCall.isVisible(),false);
  await open.click();await page.locator('#leave').evaluate(e=>e.hidden=true);await page.waitForTimeout(250);
  assert.equal(await inCall.isVisible(),false);
  await page.locator('#leave').evaluate(e=>e.hidden=false);await page.waitForTimeout(180);
  await page.locator('#chat').click();await page.waitForTimeout(180);
  results.push({case:'in-call Shadow DOM panel: four layouts, chat collision, window chrome, close/Escape and exit cleanup',passed:true});
  await open.click();
  const arrangement=({selectOption:async v=>{await inCall.getByRole('button',{name:'Window options'}).click();await inCall.getByRole('menuitemradio',{name:{docked:'Right side','docked-left':'Left side',floating:'Floating window',stage:'Meeting full screen'}[v],exact:true}).click()},inputValue:async()=>inCall.locator('[role=menuitemradio][aria-checked=true]').getAttribute('data-value')});
  await arrangement.selectOption('floating');
  const move=inCall.getByRole('button',{name:'Move window',exact:true});
  const resize=inCall.getByRole('button',{name:'Resize window',exact:true});
  await move.waitFor({state:'visible'});
  const floatingBefore=await inCall.boundingBox();
  let handle=await move.boundingBox();
  await page.mouse.move(handle.x+handle.width/2,handle.y+handle.height/2);await page.mouse.down();
  await page.mouse.move(handle.x+handle.width/2+120,handle.y+handle.height/2+60,{steps:8});await page.mouse.up();
  let floatingAfter=await inCall.boundingBox();assert.ok(floatingAfter.x>floatingBefore.x+100);assert.ok(floatingAfter.y>floatingBefore.y+40);
  handle=await resize.boundingBox();
  await page.mouse.move(handle.x+handle.width/2,handle.y+handle.height/2);await page.mouse.down();
  await page.mouse.move(handle.x+handle.width/2+80,handle.y+handle.height/2+35,{steps:8});await page.mouse.up();
  const resized=await inCall.boundingBox();assert.ok(resized.width>floatingAfter.width+60);assert.ok(resized.height>floatingAfter.height+20);
  await move.focus();await page.keyboard.press('ArrowLeft');
  const keyboardMoved=await inCall.boundingBox();assert.ok(keyboardMoved.x<resized.x-8);
  await resize.focus();await page.keyboard.press('ArrowRight');
  assert.ok((await inCall.boundingBox()).width>keyboardMoved.width+8);
  await move.focus();await page.keyboard.press('Shift+ArrowRight');
  await page.locator('#chat').click();await page.waitForTimeout(350);
  const floatedWithChat=await inCall.boundingBox(),nativeWithFloat=await page.locator('#native-chat').boundingBox();
  assert.equal(require('../../extension/layout.js').overlap(floatedWithChat,nativeWithFloat,0),false);
  await page.locator('#chat').click();await page.waitForTimeout(250);
  await page.screenshot({path:path.join(art,'floating-panel-preview.png')});
  await arrangement.selectOption('docked');assert.equal(await inCall.getAttribute('data-mode'),'docked');
  assert.ok((await inCall.boundingBox()).width>356&&(await inCall.boundingBox()).width<=360);
  await arrangement.selectOption('floating');assert.ok((await inCall.boundingBox()).width>400);
  results.push({case:'floating mode: pointer drag/resize, keyboard movement/resize, chat bounds, dock/float round trip',passed:true});
  async function drag(element,dx,dy) {
    const r=await element.boundingBox();await page.mouse.move(r.x+r.width/2,r.y+r.height/2);await page.mouse.down();await page.mouse.move(r.x+r.width/2+dx,r.y+r.height/2+dy,{steps:8});await page.mouse.up();
  }
  const floatBeforeEdge=await inCall.boundingBox();
  await drag(inCall.getByRole('button',{name:'Resize from right edge',exact:true}),45,0);
  assert.ok((await inCall.boundingBox()).width>floatBeforeEdge.width+35);
  const beforeWest=await inCall.boundingBox();
  await drag(inCall.getByRole('button',{name:'Resize from left edge',exact:true}),-35,0);
  const afterWest=await inCall.boundingBox();assert.ok(afterWest.width>beforeWest.width+25);assert.ok(Math.abs(afterWest.x+afterWest.width-beforeWest.x-beforeWest.width)<2);
  const beforeNorth=await inCall.boundingBox();await drag(inCall.getByRole('button',{name:'Resize from top edge',exact:true}),0,-20);
  const afterNorth=await inCall.boundingBox();assert.ok(afterNorth.height>beforeNorth.height+15,JSON.stringify({beforeNorth,afterNorth}));
  async function snap(side){
    const r=await move.boundingBox();await page.mouse.move(r.x+r.width/2,r.y+r.height/2);await page.mouse.down();
    await page.mouse.move(side==='left'?4:(await page.evaluate(()=>innerWidth))-4,150,{steps:10});
    assert.equal(await inCall.getAttribute('data-mode'),'floating');
    assert.equal(await launcher.locator('.snap-preview').isVisible(),true);
    await page.mouse.up();assert.equal(await inCall.getAttribute('data-mode'),'docked');
    assert.equal(await inCall.getAttribute('data-side'),side);
    await page.waitForFunction(()=>[...document.querySelectorAll('aside')].every(e=>!e.getAnimations().some(a=>a.playState==='running')));
  }
  await snap('left');
  const leftDock=await inCall.boundingBox();assert.ok(leftDock.x<20);
  await drag(inCall.getByRole('button',{name:'Resize from right edge',exact:true}),40,0);
  const leftResized=await inCall.boundingBox();assert.ok(leftResized.width>leftDock.width+30);assert.ok(Math.abs(leftResized.x-leftDock.x)<1);
  await arrangement.selectOption('floating');await snap('right');
  const rightDock=await inCall.boundingBox();await drag(inCall.getByRole('button',{name:'Resize from left edge',exact:true}),-40,0);
  const rightResized=await inCall.boundingBox();assert.ok(rightResized.width>rightDock.width+30);assert.ok(Math.abs(rightResized.x+rightResized.width-rightDock.x-rightDock.width)<2);
  // Pulling a docked window by its handle restores free movement.
  await drag(move,-100,30);assert.equal(await inCall.getAttribute('data-mode'),'floating');
  results.push({case:'edge resize in floating and both dock sides; left/right snap preview and release; drag to undock',passed:true});
  await page.locator('#layout').selectOption('auto');
  const originalTiles=await page.locator('#stage .tile').evaluateAll(elements=>elements.map(e=>{const r=e.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height}}));
  await inCall.getByRole('button',{name:'Maximize window'}).click();
  async function presentationLayout(){
    await page.waitForFunction(()=>{const p=document.querySelector('#meet-enhancer-support-launcher').shadowRoot.querySelector('.meet-window').getBoundingClientRect(),main=document.querySelector('#stage').getBoundingClientRect(),tiles=[...document.querySelectorAll('#stage .tile')].map(e=>e.getBoundingClientRect());return p.width>main.width*.65&&tiles.every(t=>t.left>=p.right+10&&t.width<main.width*.33)&&tiles.every((t,i)=>i===0||Math.abs(t.x-tiles[0].x)<1);});
  }
  await presentationLayout();assert.equal(await inCall.getAttribute('data-anchor'),'controlled-presentation-layout');
  await page.locator('#stage .tile').first().evaluate(e=>{window.__tileClicks=0;e.addEventListener('click',()=>window.__tileClicks++);});
  await page.locator('#stage .tile').first().click();assert.equal(await page.evaluate(()=>window.__tileClicks),1);
  await page.screenshot({path:path.join(art,'controlled-presentation-preview.png')});
  await page.locator('#chat').click();await presentationLayout();await page.locator('#chat').click();await presentationLayout();
  await page.locator('#present').click();await presentationLayout();await page.locator('#present').click();await presentationLayout();
  // Meet can update styles while the extension owns the visual arrangement.
  await page.locator('#stage .tile').first().evaluate(e=>e.style.outline='2px solid red');
  await inCall.getByRole('button',{name:'Restore window'}).click();
  assert.equal(await inCall.getAttribute('data-mode'),'floating');assert.equal(await page.locator('[data-meet-support-rail]').count(),0);
  assert.equal(await page.locator('#stage .tile').first().evaluate(e=>e.style.outline),'red solid 2px');
  await page.waitForFunction(()=>[...document.querySelectorAll('#stage .tile')].every(e=>e.getAnimations().every(a=>a.playState!=='running')));
  const restoredTiles=await page.locator('#stage .tile').evaluateAll(elements=>elements.map(e=>{const r=e.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height}}));
  for(let i=0;i<originalTiles.length;i++)for(const k of ['x','y','width','height'])assert.ok(Math.abs(originalTiles[i][k]-restoredTiles[i][k])<1);
  await page.locator('#stage .tile').first().evaluate(e=>e.style.outline='');
  await arrangement.selectOption('stage');
  await page.locator('#stage .tile').first().evaluate(e=>e.style.cssText='position:absolute;inset:0;');
  await page.locator('#stage .tile').nth(1).evaluate(e=>e.style.cssText='position:absolute;right:16px;bottom:16px;width:235px;height:132px;');
  await presentationLayout();
  // Additional native tiles are admitted to the same rail, with scrolling above three.
  await page.locator('#stage').evaluate(e=>{for(let i=0;i<3;i++){const tile=document.createElement('div');tile.className='tile extra';tile.dataset.layout='roi-crop';tile.textContent='Synthetic extra '+i;e.append(tile);}});
  await page.waitForFunction(()=>document.querySelectorAll('[data-meet-support-rail]').length===5);
  const rail=page.getByRole('region',{name:'Meeting thumbnails',exact:true});await rail.focus();await page.keyboard.press('PageDown');
  await page.waitForFunction(()=>(()=>{const tile=[...document.querySelectorAll('#stage .extra')].at(-1);return tile&&getComputedStyle(tile).visibility==='visible';})());
  await page.locator('#stage .extra').evaluateAll(elements=>elements.forEach(e=>e.remove()));
  await presentationLayout();
  await inCall.getByRole('button',{name:'Restore window'}).focus();await page.keyboard.press('Escape');
  assert.equal(await page.locator('[data-meet-support-rail],[data-meet-support-fill],[data-meet-support-unclip]').count(),0);
  await page.locator('#stage .tile').evaluateAll(elements=>elements.forEach(e=>e.style.cssText=''));
  // Minimize keeps the mode: reopening returns to the stage.
  await arrangement.selectOption('stage');await presentationLayout();await inCall.getByRole('button',{name:'Minimize window'}).click();
  assert.equal(await page.locator('[data-meet-support-rail]').count(),0);
  await open.click();await presentationLayout();
  // Close resets to the initial mode: reopening starts docked again.
  await inCall.getByRole('button',{name:'Close window'}).click();assert.equal(await page.locator('[data-meet-support-rail]').count(),0);
  await open.click();await page.waitForFunction(()=>document.querySelector('#meet-enhancer-support-launcher').shadowRoot.querySelector('.meet-window').dataset.mode==='docked');
  results.push({case:'controlled presentation arrangement without sharing: large stage, native rail, chat, sharing transitions, handlers, style restoration, scroll, join/leave, minimize keeps mode and close resets it',passed:true});
  // A fresh tab has native sizing; keep emulated gesture tests separate from browser UI geometry.
  page=await context.newPage();await page.goto('https://meet.google.com/extension-native-panel-test');await page.bringToFront();
  launcher=page.locator('#meet-enhancer-support-launcher');open=launcher.getByRole('button',{name:'Open canvas',exact:true});
  inCall=launcher.getByRole('region',{name:'Canvas',exact:true});
  await open.waitFor({state:'visible'});await page.waitForFunction(()=>!document.querySelector('#meet-enhancer-support-launcher').shadowRoot.querySelector('button').disabled);
  await normalizeWindow();await page.waitForFunction(()=>innerWidth>=1750);before=await page.evaluate(()=>({width:innerWidth,height:innerHeight}));outerBefore=(await initialBrowserCDP.send('Browser.getWindowBounds',{windowId:initialWindow.windowId})).bounds;
  await open.click();
  await inCall.getByRole('button',{name:'Window options'}).click().then(()=>inCall.getByRole('menuitem',{name:'Open in browser side panel'}).click());await page.waitForTimeout(1200);await normalizeWindow();const after=await page.evaluate(()=>({width:innerWidth,height:innerHeight}));const outerAfter=(await initialBrowserCDP.send('Browser.getWindowBounds',{windowId:initialWindow.windowId})).bounds;
  console.log('Native side panel viewport:',JSON.stringify({before,after,outerBefore,outerAfter}));
  assert.equal(outerBefore.width,outerAfter.width);assert.equal(outerBefore.height,outerAfter.height);
  assert.ok(after.width<before.width,`Native side panel must reserve page space at the same window size (${before.width} -> ${after.width})`);results.push({case:'native sidePanel opens from content gesture and shrinks Meet viewport at fixed outer bounds',before,after,outerBefore,outerAfter});
  await pageCDP.detach();await initialBrowserCDP.detach();
  const browserCDP=await context.browser().newBrowserCDPSession();const infos=await browserCDP.send('Target.getTargets');assert.ok(infos.targetInfos.some(t=>t.url===`chrome-extension://${extensionId}/panel.html`));await browserCDP.detach();
  for(const mode of ['auto','tiled','spotlight','sidebar']){await page.locator('#layout').selectOption(mode);await page.waitForTimeout(200);assert.equal(await launcher.count(),1);assert.equal(await open.isVisible(),true);results.push({case:'controlled fixture layout '+mode,launcher_count:1});}
  const sizeSession=await context.browser().newBrowserCDPSession();await sizeSession.send('Browser.setWindowBounds',{windowId:initialWindow.windowId,bounds:{width:1800,height:1000}});await sizeSession.detach();await page.waitForFunction(()=>innerWidth>1000);await page.locator('#chat').click();await page.waitForTimeout(300);
  async function assertClear(){const boxes=await page.evaluate(()=>{const l=document.querySelector('#meet-enhancer-support-launcher').getBoundingClientRect(),p=document.querySelector('#native-chat');const r=p.getBoundingClientRect();return{launcher:{x:l.x,y:l.y,width:l.width,height:l.height},panel:p.hidden?null:{x:r.x,y:r.y,width:r.width,height:r.height},width:innerWidth,height:innerHeight}});const{overlap}=require('../../extension/layout.js');assert.ok(boxes.launcher.x>=0&&boxes.launcher.y>=0);assert.ok(boxes.launcher.x+boxes.launcher.width<=boxes.width);if(boxes.panel)assert.equal(overlap(boxes.launcher,boxes.panel,0),false);return boxes;}
  results.push({case:'native Meet-style chat collision avoidance',geometry:await assertClear()});
  await page.locator('#present').click();await page.waitForTimeout(200);assert.equal(await open.isVisible(),true);results.push({case:'presentation button remount/label independent',passed:true});
  // Browser window resize, rather than emulated viewport, while the native panel is open.
  const cdp=await context.newCDPSession(page);const target=(await cdp.send('Target.getTargetInfo')).targetInfo.targetId;const browser=await context.browser().newBrowserCDPSession();const win=await browser.send('Browser.getWindowForTarget',{targetId:target});
  for(const [w,h]of [[1440,900],[1024,768],[800,600]]){await browser.send('Browser.setWindowBounds',{windowId:win.windowId,bounds:{width:w,height:h}});await page.waitForTimeout(350);results.push({case:`window ${w}x${h} with native side panel`,geometry:await assertClear()});}
  await browser.send('Browser.setWindowBounds',{windowId:win.windowId,bounds:{width:1440,height:1000}});await page.waitForTimeout(250);
  await page.evaluate(()=>document.querySelector('#meet-enhancer-support-launcher').remove());await page.waitForTimeout(300);assert.equal(await launcher.count(),1);results.push({case:'host removed by renderer and remounted once',passed:true});
  const worlds=[];cdp.on('Runtime.executionContextCreated',e=>worlds.push(e.context));await cdp.send('Runtime.enable');
  const isolated=worlds.find(w=>w.origin===`chrome-extension://${extensionId}`||w.name=== 'Meet Enhancer'||w.name.includes(extensionId));
  assert.ok(isolated,'Extension isolated execution context must be discoverable');
  const reinjection=await cdp.send('Runtime.evaluate',{contextId:isolated.id,expression:`(() => { const original=globalThis.__meetEnhancerSupportController; ${fs.readFileSync(path.join(ext,'content.js'),'utf8')} ;return original === globalThis.__meetEnhancerSupportController; })()`,returnByValue:true});
  assert.equal(reinjection.result.value,true);assert.equal(await launcher.count(),1);results.push({case:'same-world reinjection preserves one controller and one launcher under Trusted Types CSP',passed:true});
  await worker.evaluate(() => initialize());await page.waitForTimeout(300);assert.equal(await launcher.count(),1);assert.equal(await open.isEnabled(),true);results.push({case:'installation/startup seeding of existing Meet documents without reload',passed:true});
  const upgrade=await cdp.send('Runtime.evaluate',{contextId:isolated.id,expression:`(() => { const old=globalThis.__meetEnhancerSupportController; old.version='0.2.0'; ${fs.readFileSync(path.join(ext,'content.js'),'utf8')} ;return old !== globalThis.__meetEnhancerSupportController && globalThis.__meetEnhancerSupportController.version===${JSON.stringify(JSON.parse(fs.readFileSync(path.join(ext,'manifest.json'),'utf8')).version)}; })()`,returnByValue:true});
  assert.equal(upgrade.result.value,true);await page.waitForTimeout(300);assert.equal(await launcher.count(),1);
  await open.click();await ({selectOption:async v=>{await inCall.getByRole('button',{name:'Window options'}).click();await inCall.getByRole('menuitemradio',{name:{docked:'Right side','docked-left':'Left side',floating:'Floating window',stage:'Meeting full screen'}[v],exact:true}).click()},inputValue:async()=>inCall.locator('[role=menuitemradio][aria-checked=true]').getAttribute('data-value')}).selectOption('floating');
  await inCall.getByRole('button',{name:'Move window',exact:true}).waitFor({state:'visible'});
  results.push({case:'prior controller version is replaced without duplicate hosts in same isolated world',passed:true});
  await page.screenshot({path:path.join(art,'fixture-with-chat.png'),animations:'disabled'});
  const panel=await context.newPage();await panel.goto(`chrome-extension://${extensionId}/panel.html`);await panel.getByRole('heading',{name:'Meet Enhancer'}).waitFor();
  for(const [width,height]of [[280,640],[360,800],[520,900]]){await panel.setViewportSize({width,height});const geometry=await panel.locator('#preview').boundingBox();assert.ok(Math.abs(geometry.width-geometry.height)<1);assert.equal(await panel.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);results.push({case:`square panel ${width}x${height}`,square:geometry});}
  await panel.getByRole('radio',{name:'Green'}).check();assert.equal(await panel.locator('#preview').getAttribute('aria-label'),'Sample square, green');
  await panel.getByRole('radio',{name:'Purple'}).check();assert.equal(await panel.locator('#preview').getAttribute('aria-label'),'Sample square, purple');
  await panel.getByRole('radio',{name:'Blue'}).check();await panel.setViewportSize({width:360,height:800});await panel.screenshot({path:path.join(art,'panel-preview.png')});results.push({case:'color choices and accessible labels',passed:true});
  await browser.detach();await cdp.detach();
  fs.writeFileSync(path.join(art,'test-results.json'),JSON.stringify({status:'passed',browser:context.browser().version(),extension_loaded:true,real_meet_call_tested:false,scope:'real MV3 and native browser sidePanel against a controlled synthetic Meet-origin fixture, not the real Meet application',results},null,2)+'\n');
  console.log(JSON.stringify({status:'passed',cases:results.length,browser:context.browser().version()},null,2));
 }finally{await context.close();fs.rmSync(profile,{recursive:true,force:true});}
})().catch(e=>{console.error(e.stack);process.exitCode=1});
