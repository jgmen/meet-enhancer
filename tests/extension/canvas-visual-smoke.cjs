// Shared Canvas toolbar, native whiteboard actions and PDF viewport integration.
const fs=require('node:fs'), path=require('node:path'), os=require('node:os'), assert=require('node:assert/strict');
const {chromium}=require(process.env.REA_PLAYWRIGHT_MODULE||'playwright-core');
function pdf() {
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Contents 4 0 R >>','<< /Length 0 >>\nstream\n\nendstream'];
  let data='%PDF-1.4\n';const offsets=[0];
  objects.forEach((v,i)=>{offsets.push(Buffer.byteLength(data));data+=`${i+1} 0 obj\n${v}\nendobj\n`;});
  const xref=Buffer.byteLength(data);data+=`xref\n0 5\n0000000000 65535 f \n`+offsets.slice(1).map(o=>`${String(o).padStart(10,'0')} 00000 n \n`).join('');
  return Buffer.from(data+`trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
}
(async()=>{
 const profile=fs.mkdtempSync(path.join(os.tmpdir(),'canvas-visual-'));const ext=path.resolve(__dirname,'../../extension');
 const ctx=await chromium.launchPersistentContext(profile,{executablePath:process.env.CHROMIUM_EXECUTABLE||'/usr/bin/chromium',headless:true,viewport:{width:1500,height:950},args:[`--disable-extensions-except=${ext}`,`--load-extension=${ext}`]});
 try {
  const sw=ctx.serviceWorkers()[0]||await ctx.waitForEvent('serviceworker');const id=new URL(sw.url()).host;
  await sw.evaluate(()=>chrome.storage.local.set({meetLightTheme:true,meetRoomServer:''}));
  const p=await ctx.newPage(); await p.goto(`chrome-extension://${id}/canvas/meet.html?meeting=visual-audit`);
  await p.locator('.ProseMirror').waitFor();
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  const labels=async()=>p.locator('.lc-toolbar button[aria-label]').evaluateAll(es=>es.map(e=>e.getAttribute('aria-label')));
  assert.deepEqual((await labels()).slice(0,2),['Undo','Redo']);
  await p.locator('.ProseMirror').fill('Visual consistency');
  await p.getByRole('button',{name:'Bold',exact:true}).click();
  await p.getByRole('button',{name:'Add page',exact:true}).click();await p.getByRole('menuitem',{name:'Whiteboard',exact:true}).click();
  const board=p.locator('.excalidraw canvas.interactive');await board.waitFor();
  await p.getByRole('button',{name:'Hide pages',exact:true}).click();
  assert(await p.getByRole('button',{name:'Show pages',exact:true}).evaluate(e=>{const r=e.getBoundingClientRect();return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}));
  await p.getByRole('button',{name:'Show pages',exact:true}).click({timeout:5000});
  await p.getByRole('button',{name:'Hide pages',exact:true}).waitFor();
  assert.deepEqual((await labels()).slice(0,7),['Undo','Redo','Select (V)','Hand (H)','Rectangle (R)','Ellipse (O)','Line (L)']);
  const commonOrder=(await labels()).slice(0,9).map(s=>s.replace(/ \(.*$/, ''));
  for(const sel of ['.zoom-actions','.help-icon','.main-menu-trigger','.default-sidebar-trigger'])await p.locator('.excalidraw '+sel).first().waitFor({state:'hidden'});
  const reset=p.getByRole('button',{name:'Reset zoom to 100%',exact:true});
  await p.getByRole('button',{name:'Zoom in',exact:true}).click(); await p.waitForFunction(()=>document.querySelector('.lc-zoom__value').textContent!=='100%');
  await reset.click();await p.waitForFunction(()=>document.querySelector('.lc-zoom__value').textContent==='100%');
  await p.getByRole('button',{name:'Rectangle (R)',exact:true}).click();
  const box=await board.boundingBox();await p.mouse.move(box.x+500,box.y+250);await p.mouse.down();await p.mouse.move(box.x+650,box.y+350,{steps:8});await p.mouse.up();
  await p.waitForFunction(()=>!document.querySelector('.lc-toolbar button[aria-label=Undo]').disabled,{},{timeout:5000});
  await p.getByRole('button',{name:'Undo',exact:true}).click();await p.waitForFunction(()=>!document.querySelector('.lc-toolbar button[aria-label=Redo]').disabled);await p.getByRole('button',{name:'Redo',exact:true}).click();
  await p.getByRole('button',{name:'Fit content',exact:true}).click();
  await p.getByRole('button',{name:'Whiteboard options',exact:true}).click();await p.locator('[data-testid="dropdown-menu"]').waitFor();
  assert(await p.locator('[data-testid="dropdown-menu"]').evaluate(e=>{const r=e.getBoundingClientRect();return r.x>=0&&r.right<=innerWidth&&r.y>=0&&r.bottom<=innerHeight}));
  await p.getByRole('button',{name:'Whiteboard options',exact:true}).click();
  await p.locator('[data-testid=dropdown-menu]').waitFor({state:'hidden'});
  await p.getByRole('button',{name:'Whiteboard options',exact:true}).click();
  await p.getByRole('button',{name:'Library',exact:true}).click();await p.locator('.sidebar').waitFor();
  await p.keyboard.press('Escape');
  await p.getByRole('button',{name:'Whiteboard options',exact:true}).click();await p.locator('[data-testid="help-menu-item"]').click();
  await p.locator('.excalidraw-modal-container .Dialog').waitFor();
  assert.equal(await p.locator('.excalidraw-modal-container').evaluate(e=>getComputedStyle(e).getPropertyValue('--lc-text').trim()),'#1f1f1f');
  await p.keyboard.press('Escape');
  await board.click({button:'right',position:{x:500,y:250}});await p.locator('.context-menu').waitFor();
  assert.equal(await p.locator('.context-menu').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(255, 255, 255)');
  await p.keyboard.press('Escape');
  if(process.env.CANVAS_SCREENSHOT_DIR){fs.mkdirSync(process.env.CANVAS_SCREENSHOT_DIR,{recursive:true});await p.screenshot({path:path.join(process.env.CANVAS_SCREENSHOT_DIR,'whiteboard-unified.png')});}
  await p.setViewportSize({width:360,height:850});
  assert(await p.locator('.lc-toolbar').evaluate(e=>e.scrollWidth<=e.clientWidth));
  await reset.click();
  await p.waitForFunction(()=>document.querySelector('.lc-zoom__value').textContent==='100%');
  await p.getByRole('button',{name:'Zoom in',exact:true}).click();
  await p.waitForFunction(()=>document.querySelector('.lc-zoom__value').textContent!=='100%',{}, {timeout:5000});
  await p.getByRole('button',{name:'Whiteboard options',exact:true}).click();
  await p.locator('[data-testid=dropdown-menu]').waitFor();
  assert(await p.locator('[data-testid=dropdown-menu]').evaluate(e=>{const r=e.getBoundingClientRect();return r.x>=0&&r.right<=innerWidth&&r.bottom<=innerHeight}));
  await p.keyboard.press('Escape');
  await p.setViewportSize({width:1500,height:950});
  await p.locator('input[accept="application/pdf,.pdf"]').setInputFiles({name:'visual.pdf',mimeType:'application/pdf',buffer:pdf()});
  await p.getByRole('toolbar',{name:'PDF tools'}).waitFor({timeout:30000});
  assert.deepEqual((await labels()).slice(0,7),['Undo','Redo','Select','Hand','Rectangle','Ellipse','Line']);
  assert.deepEqual((await labels()).slice(0,9),commonOrder);
  await reset.click();assert.equal(await reset.textContent(),'100%');await p.getByRole('button',{name:'Zoom in',exact:true}).click();
  await p.waitForFunction(()=>document.querySelector('.lc-zoom__value').textContent!=='100%');await p.getByRole('button',{name:'Fit page',exact:true}).click();
  for(const name of ['Hand','Rectangle','Ellipse','Line']) assert(await p.getByRole('button',{name,exact:true}).locator('svg').evaluate(e=>getComputedStyle(e).display!=='none'&&e.getBoundingClientRect().width>0));
  if(process.env.CANVAS_SCREENSHOT_DIR){await p.screenshot({path:path.join(process.env.CANVAS_SCREENSHOT_DIR,'pdf-unified.png')});await p.locator('.lc-toolbar').screenshot({path:path.join(process.env.CANVAS_SCREENSHOT_DIR,'pdf-toolbar-unified.png')});}
  await p.setViewportSize({width:360,height:850});
  assert(await p.locator('.lc-toolbar').evaluate(e=>e.scrollWidth<=e.clientWidth));
  await sw.evaluate(()=>chrome.storage.local.set({meetLightTheme:false}));await p.waitForFunction(()=>!document.documentElement.hasAttribute('data-meet-theme'));
  await p.setViewportSize({width:1500,height:950});
  await p.locator('.lc-thumb').nth(1).click();await p.locator('.excalidraw.theme--dark').waitFor();
  await p.locator('.excalidraw canvas.interactive').click({button:'right',position:{x:500,y:300}});
  await p.locator('.context-menu').waitFor();
  assert.equal(await p.locator('.context-menu').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(55, 57, 59)');
  await p.keyboard.press('Escape');
  await p.locator('.lc-thumb').first().click();await p.locator('.ProseMirror').waitFor();
  assert.equal(await p.locator('.ProseMirror').innerText(),'Visual consistency');
  assert.deepEqual(errors,[]);console.log('PASS: toolbar order, whiteboard zoom/history/fit/options/library/help/context menu, portal theme, PDF zoom and narrow layout');
 } catch(e) {const p=ctx.pages().find(p=>p.url().includes('/canvas/meet.html'));if(p){console.log(await p.locator('.lc-toolbar').innerText());console.log(await p.locator('[data-testid=button-undo]').evaluateAll(es=>es.map(e=>({disabled:e.disabled,html:e.outerHTML.slice(0,400)}))));await p.screenshot({path:'/tmp/canvas-visual-failure.png'});}throw e;} finally {await ctx.close();fs.rmSync(profile,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1});
