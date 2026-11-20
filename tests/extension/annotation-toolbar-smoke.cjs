// Actual host injection and participant toolbar with a local presentation fixture.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const{chromium}=require(process.env.REA_PLAYWRIGHT_MODULE||'playwright-core');
(async()=>{
 const ext=path.resolve(__dirname,'../../extension'),profile=fs.mkdtempSync(path.join(os.tmpdir(),'annotation-ui-'));
 const ctx=await chromium.launchPersistentContext(profile,{executablePath:process.env.CHROMIUM_EXECUTABLE||'/usr/bin/chromium',headless:true,viewport:{width:1400,height:900},args:[`--disable-extensions-except=${ext}`,`--load-extension=${ext}`]});
 try {
  const sw=ctx.serviceWorkers()[0]||await ctx.waitForEvent('serviceworker');
  await sw.evaluate(()=>chrome.storage.local.set({meetLightTheme:true,peToolbarMin:false,peToolbarDock:{dock:'bottom'},peAutosave:false}));
  await ctx.route('http://127.0.0.1/**',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><style>body{margin:0;background:rgb(250,240,230);color:rgb(10,20,30)}video{display:block;width:960px;height:540px;margin:30px auto;object-fit:contain}h1{margin:40px}</style><h1>Annotation fixture</h1><video id="shared"></video>'}));
  const host=await ctx.newPage();await host.goto('http://127.0.0.1/host');
  const tabId=await sw.evaluate(async()=> (await chrome.tabs.query({})).find(t=>t.url==='http://127.0.0.1/host').id);
  // Exercise the same loader as the popup/keyboard shortcut, including toolbar.js.
  assert((await sw.evaluate(tabId=>openEditor(tabId,{toggle:false}),tabId)).ok);
  const hostBar=host.getByRole('toolbar',{name:'Page editor',exact:true});await hostBar.waitFor();
  const labels=bar=>bar.locator('button[aria-label]').evaluateAll(es=>es.map(e=>e.getAttribute('aria-label')));
  assert.deepEqual((await labels(hostBar)).slice(0,6),['Undo','Redo','Select','Interact with the page','Shapes','Draw']);
  assert.equal(await host.locator('body').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(250, 240, 230)');
  assert.equal(await host.locator('html').getAttribute('data-meet-theme'),null);
  await hostBar.getByRole('button',{name:'Draw',exact:true}).click();
  assert.equal(await hostBar.getByRole('button',{name:'Draw',exact:true}).getAttribute('aria-pressed'),'true');
  const peer=await ctx.newPage();await peer.goto('http://127.0.0.1/participant');
  const peerId=await sw.evaluate(async()=> (await chrome.tabs.query({})).find(t=>t.url==='http://127.0.0.1/participant').id);
  await sw.evaluate(async tabId=>{
   await chrome.scripting.executeScript({target:{tabId},files:['page-editor/icons.js','page-editor/toolbar.js','share-annotate.js']});
   await chrome.scripting.executeScript({target:{tabId},func:()=>{
    const v=document.querySelector('video');Object.defineProperties(v,{videoWidth:{value:1280},videoHeight:{value:720}});
    const listeners={};globalThis.__annotationMessages=[];
    const connection={status:'open',send:m=>{__annotationMessages.push(m);document.documentElement.dataset.sent=String(__annotationMessages.length)},on:(type,fn)=>{listeners[type]=fn;return ()=>delete listeners[type]}};
    globalThis.MeetRoom={onConnection:()=>()=>{},current:()=>({connection})};globalThis.MeetMap={leave:()=>null,REGIONS:{controls:()=>null}};
    globalThis.__annotationInstance=MeetShareAnnotate.start();
    listeners.message({from:'host',data:{ch:'page-edit',body:{t:'stream',s:'fixture',w:1280,h:720,edits:true,hl:true,name:'Host'}}});
   }});
  },peerId);
  await peer.getByRole('button',{name:'Annotate Host’s shared tab',exact:true}).click();
  const peerBar=peer.getByRole('toolbar',{name:'Annotate the presentation',exact:true});await peerBar.waitFor();
  const common=['Select','Shapes','Draw','Text','Highlighter','Eraser'];
  assert.deepEqual((await labels(hostBar)).filter(s=>common.includes(s)),common);
  assert.deepEqual((await labels(peerBar)).filter(s=>common.includes(s)),common);
  assert.equal((await labels(peerBar))[0],'Undo my last change');
  assert.equal(await hostBar.locator('.dot').count(),await peerBar.locator('.dot').count());
  for(const bar of [hostBar,peerBar]) {
    const draw=bar.getByRole('button',{name:'Draw',exact:true});
    await draw.click();
    assert.equal(await draw.evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(194, 231, 255)');
    assert.equal(await draw.evaluate(e=>getComputedStyle(e).borderRadius),'50%');
    assert.equal(await draw.locator('svg').evaluate(e=>getComputedStyle(e).width),'20px');
    assert.equal(await bar.evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(249, 250, 251)');
  }
  // Both Shapes commands use the exact Canvas rectangle glyph, not the old mixed-shapes icon.
  const shapePaths=await Promise.all([hostBar,peerBar].map(b=>b.getByRole('button',{name:'Shapes',exact:true}).locator('path').getAttribute('d')));
  assert(shapePaths[0]&&shapePaths[0]===shapePaths[1]);
  await hostBar.getByRole('button',{name:'Shapes',exact:true}).click();await hostBar.getByRole('button',{name:'Shapes',exact:true}).click();
  assert.equal(await host.locator('[data-pe-own=ui] .pop').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(255, 255, 255)');
  await peerBar.getByRole('button',{name:'Shapes',exact:true}).click();await peerBar.getByRole('button',{name:'Shapes',exact:true}).click();
  assert.equal(await peer.locator('#meet-enhancer-share-annotate .pop').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(255, 255, 255)');
  await peer.getByRole('button',{name:'Rectangle',exact:true}).click();
  const layer=peer.locator('#meet-enhancer-share-annotate .layer');const box=await layer.boundingBox();
  await peer.mouse.move(box.x+100,box.y+100);await peer.mouse.down();await peer.mouse.move(box.x+230,box.y+200,{steps:6});await peer.mouse.up();
  await peer.waitForFunction(()=>Number(document.documentElement.dataset.sent)>0);
  await peerBar.getByRole('button',{name:'Undo my last change',exact:true}).click();
  const sent=await sw.evaluate(async tabId=>(await chrome.scripting.executeScript({target:{tabId},func:()=>__annotationMessages}))[0].result,peerId);
  assert(sent.some(m=>m.body.t==='s-annot'&&m.body.a.type==='rect'));assert(sent.some(m=>m.body.t==='s-act'&&m.body.a==='undo'));
  if(process.env.ANNOTATION_SCREENSHOT_DIR){fs.mkdirSync(process.env.ANNOTATION_SCREENSHOT_DIR,{recursive:true});for(const [bar,name] of [[hostBar,'host'],[peerBar,'participant']])await bar.screenshot({path:path.join(process.env.ANNOTATION_SCREENSHOT_DIR,`annotation-${name}-light.png`)});}
  await sw.evaluate(()=>chrome.storage.local.set({meetLightTheme:false}));
  for(const bar of [hostBar,peerBar])await bar.evaluate(e=>new Promise((resolve,reject)=>{setTimeout(()=>reject(new Error('Toolbar did not switch theme')),5000);const check=()=>getComputedStyle(e).backgroundColor==='rgb(40, 42, 44)'?resolve():requestAnimationFrame(check);check()}));
  assert.equal(await host.locator('body').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(250, 240, 230)');
  if(process.env.ANNOTATION_SCREENSHOT_DIR)for(const [bar,name] of [[hostBar,'host'],[peerBar,'participant']])await bar.screenshot({path:path.join(process.env.ANNOTATION_SCREENSHOT_DIR,`annotation-${name}-dark.png`)});
  await sw.evaluate(()=>chrome.storage.local.set({meetLightTheme:true}));
  await host.waitForFunction(()=>document.querySelector('[data-pe-own=ui]').getAttribute('data-annotation-theme')==='light');
  await host.setViewportSize({width:520,height:850});assert(await hostBar.evaluate(e=>e.scrollWidth<=e.clientWidth));
  console.log('PASS: actual host loader, shared tool order/icons, Canvas active styling, local theme switching, unchanged webpage colors, participant drawing and undo, compact layout');
 }finally{await ctx.close();fs.rmSync(profile,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1});
