// Real MV3 storage propagation through the popup, two Meet tabs, Shadow DOM and extension frames.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), assert = require('node:assert/strict');
const { chromium } = require(process.env.REA_PLAYWRIGHT_MODULE || 'playwright-core');
(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'meet-theme-'));
  const ext = path.resolve(__dirname, '../../extension');
  const context = await chromium.launchPersistentContext(profile, {
    executablePath: process.env.CHROMIUM_EXECUTABLE || '/usr/bin/chromium', headless: true,
    viewport: { width: 1500, height: 900 }, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  });
  try {
    const sw = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    await sw.evaluate(() => chrome.storage.local.set({ meetRoomServer: '' }));
    const id = new URL(sw.url()).host;
    await context.route('https://meet.google.com/**', r => r.fulfill({contentType:'text/html',headers:{'Content-Security-Policy':"require-trusted-types-for 'script'"},body:fs.readFileSync(path.join(__dirname,'meet-shell-fixture.html'),'utf8')}));
    const meet = await context.newPage(); await meet.goto('https://meet.google.com/abc-defg-hij');
    await meet.locator('#meet-enhancer-support-launcher').waitFor({state:'attached'});
    assert.equal(await meet.locator('html').getAttribute('data-meet-theme'), null);
    const settings = await context.newPage(); await settings.goto(`chrome-extension://${id}/settings.html`);
    await settings.locator('#light-theme').check(); await settings.getByRole('button',{name:'Save',exact:true}).click();
    await meet.locator('html[data-meet-theme="light"]').waitFor();
    await settings.locator('html[data-meet-theme="light"]').waitFor();
    // Reinitializing in an open call refreshes stale CSS without duplicate IDs
    // or another preference listener (the appearance controller is retained).
    await meet.evaluate(()=>{document.getElementById('meet-enhancer-theme').textContent='/* stale stylesheet */';});
    await sw.evaluate(async()=>{
      const tab=(await chrome.tabs.query({url:'https://meet.google.com/*'})).find(t=>t.url.endsWith('/abc-defg-hij'));
      await chrome.scripting.executeScript({target:{tabId:tab.id},files:['theme.js']});
    });
    assert.equal(await meet.locator('#meet-enhancer-theme').count(),1);
    assert(await meet.locator('#meet-enhancer-theme').evaluate(e=>e.textContent.includes('.G70CKc')));

    await meet.locator('span[data-meet-enhancer-owned="entry"]').getByRole('button',{name:'Assistant',exact:true}).click();
    const win=meet.locator('#meet-enhancer-assistant').getByRole('region',{name:'Assistant',exact:true}); await win.waitFor();
    assert.equal(await win.evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(255, 255, 255)');
    assert.equal(await win.evaluate(e=>getComputedStyle(e).color),'rgb(31, 31, 31)');
    const frame = meet.frameLocator('#meet-enhancer-assistant iframe');
    await frame.locator('html[data-meet-theme="light"]').waitFor();
    assert.equal(await frame.locator('.lc-root').evaluate(e=>getComputedStyle(e).getPropertyValue('--lc-text').trim()),'#1f1f1f');
    // The brand SVG must be centered in its slot, independently of its size.
    const logo = await frame.locator('.as-brand').evaluate(e=>{
      const badge=e.getBoundingClientRect(), svg=e.querySelector('svg').getBoundingClientRect();
      return {dx:Math.abs(badge.x+badge.width/2-svg.x-svg.width/2),dy:Math.abs(badge.y+badge.height/2-svg.y-svg.height/2)};
    });
    assert(logo.dx<1 && logo.dy<1, 'ChatGPT logo is centered in both axes');
    // Legacy device callouts use fixed colors and border-based arrows, even
    // when inserted after the preference changed. CSS captured from live Meet.
    await meet.evaluate(() => {
      const style = document.createElement('style');
      style.textContent = '.P9KVBf .TZFSLb.TzAhtb{background-color:rgb(60,64,67);border-color:rgb(60,64,67);color:#fff}.P9KVBf .TZFSLb.TzAhtb .Ssc6Id{border-color:rgb(60,64,67)}.TZFSLb.EZxqsf{background:linear-gradient(#3c4043,#3c4043cc);color:#fff}.gqItuf{background:#202124;color:#fff}.gqItuf .Dx8PDb{border-color:#202124}.P9KVBf .VfPpkd-xl07Ob-XxIAqe{background:#202124;color:var(--mdc-theme-on-surface,#fff)}';
      document.head.append(style);
      const scope=document.createElement('div'); scope.className='P9KVBf'; scope.id='legacy-popups';
      for(const cls of ['TZFSLb TzAhtb','TZFSLb EZxqsf','gqItuf','VfPpkd-xl07Ob-XxIAqe']) {
        const popup=document.createElement('div'); popup.className=cls;
        const text=document.createElement('p');text.textContent='Camera not found';popup.append(text);
        const arrow=document.createElement('span');arrow.className=cls==='gqItuf'?'Dx8PDb':'Ssc6Id';popup.append(arrow);
        scope.append(popup);
      }
      document.body.append(scope);
    });
    for(const popup of await meet.locator('#legacy-popups > div').all()) {
      assert.equal(await popup.evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(255, 255, 255)');
      assert.equal(await popup.locator('p').evaluate(e=>getComputedStyle(e).color),'rgb(31, 31, 31)');
    }
    assert.equal(await meet.locator('#legacy-popups .TzAhtb .Ssc6Id').evaluate(e=>getComputedStyle(e).borderBottomColor),'rgb(255, 255, 255)');
    assert.equal(await meet.locator('#legacy-popups .gqItuf .Dx8PDb').evaluate(e=>getComputedStyle(e).borderBottomColor),'rgb(255, 255, 255)');
    // The real People panel uses the legacy Hotlane palette for names/counts
    // and subtitles, even when its surrounding GM3 shell is already light.
    await meet.evaluate(() => {
      const style=document.createElement('style');
      style.textContent='.P9KVBf{--hotlane-on-background-color:#e8eaed;--hotlane-on-surface-variant-color:#9aa0a6}.jKwXVe,.V6tdP,.MKVSQd{color:var(--hotlane-on-background-color)}.d93U2d,.rB1pjd{color:var(--hotlane-on-surface-variant-color)}.aHij0b-WsjYwc{border:1px solid var(--gm3-card-outlined-outline-color,#c4c7c5)}';
      document.head.append(style);
      const panel=document.createElement('div');panel.className='P9KVBf';panel.dataset.panelId='1';panel.id='people-theme-fixture';
      for(const [cls,text] of [['jKwXVe','Participant'],['V6tdP','Contributors'],['MKVSQd','2'],['d93U2d','Meeting host'],['rB1pjd','In the meeting'],['aHij0b-WsjYwc','Group']]) {
        const el=document.createElement('div');el.className=cls;el.textContent=text;panel.append(el);
      }
      document.body.append(panel);
    });
    for(const cls of ['jKwXVe','V6tdP','MKVSQd'])assert.equal(await meet.locator('#people-theme-fixture .'+cls).evaluate(e=>getComputedStyle(e).color),'rgb(31, 31, 31)');
    for(const cls of ['d93U2d','rB1pjd'])assert.equal(await meet.locator('#people-theme-fixture .'+cls).evaluate(e=>getComputedStyle(e).color),'rgb(68, 71, 70)');
    assert.equal(await meet.locator('#people-theme-fixture .aHij0b-WsjYwc').evaluate(e=>getComputedStyle(e).borderColor),'rgb(229, 231, 235)');
    // Meet's nested media tokens and white labels must retain their contrast.
    await meet.evaluate(() => {
      const stage = document.querySelector('main');
      const tile = document.createElement('div');
      tile.className = 'FKJK2b'; tile.id = 'theme-media';
      const bg = document.createElement('div'); bg.className = 'T4q2od';
      bg.style.backgroundColor = 'var(--tile-background)';
      const label = document.createElement('span'); label.className = 'XEazBc'; label.textContent = 'Participant';
      const name = document.createElement('div'); name.className = 'OFfHfd'; name.append(label);
      const badge = document.createElement('div'); badge.className = 'ns17te'; badge.style.backgroundColor = 'rgb(179, 38, 30)';
      const controls=document.createElement('div'); controls.className='HNwH4d G70CKc';
      const effects=document.createElement('button'); effects.setAttribute('aria-label','Backgrounds and effects'); controls.append(effects);
      const tooltip=document.createElement('span'); tooltip.setAttribute('role','tooltip'); tooltip.textContent='Backgrounds and effects';
      controls.append(tooltip);
      tile.append(bg, name, badge, controls); stage.append(tile);
      const style = document.createElement('style');
      style.textContent = '.FKJK2b { --tile-background:#333537; }.G70CKc{height:44px;background:#202124}.G70CKc button{color:var(--gm3-sys-color-on-surface,#fff)}#theme-media [role=tooltip]{background:#3c4043;color:#fff}'; document.head.append(style);
    });
    assert.equal(await meet.locator('#theme-media .T4q2od').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(51, 53, 55)');
    assert.equal(await meet.locator('#theme-media .XEazBc').evaluate(e=>getComputedStyle(e).backgroundColor),'rgba(0, 0, 0, 0.6)');
    assert.equal(await meet.locator('#theme-media .ns17te').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(179, 38, 30)');
    assert.equal(await meet.locator('#theme-media .G70CKc').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(255, 255, 255)');
    assert.equal(await meet.locator('#theme-media .G70CKc button').evaluate(e=>getComputedStyle(e).color),'rgb(31, 31, 31)');
    assert.equal(await meet.locator('#theme-media [role=tooltip]').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(255, 255, 255)');
    assert.equal(await meet.locator('#theme-media [role=tooltip]').evaluate(e=>getComputedStyle(e).color),'rgb(31, 31, 31)');
    // Primary buttons must retain white text on hover, including narrow Assistant frames.
    const signin = frame.locator('.as-signin');
    await signin.hover();
    assert.equal(await signin.evaluate(e=>getComputedStyle(e).color),'rgb(255, 255, 255)');
    const hoverBg = await signin.evaluate(e=>getComputedStyle(e).backgroundColor);
    assert.notEqual(hoverBg, 'rgb(181, 208, 251)');
    await signin.evaluate(e=>{e.disabled=true;});
    assert.notEqual(await signin.evaluate(e=>getComputedStyle(e).color),'rgb(255, 255, 255)');
    await signin.evaluate(e=>{e.disabled=false;});
    await frame.locator('.as-root').evaluate(e=>{
      const error=document.createElement('p'); error.className='as-field__error'; error.textContent='Theme contrast check'; e.append(error);
    });
    assert.equal(await frame.locator('.as-field__error').evaluate(e=>getComputedStyle(e).color),'rgb(179, 38, 30)');
    await frame.locator('.as-field__error').evaluate(e=>e.remove());
    // Canvas and a newly opened tab both load the saved preference.
    const canvas = await context.newPage(); await canvas.goto(`chrome-extension://${id}/canvas/meet.html`);
    await canvas.locator('html[data-meet-theme="light"] .lc-root').waitFor();
    assert.equal(await canvas.locator('.lc-editor-scroll').evaluate(e=>getComputedStyle(e).backgroundColor),'rgba(0, 0, 0, 0)');
    assert.equal(await canvas.locator('.lc-root').evaluate(e=>getComputedStyle(e).getPropertyValue('--lc-surface').trim()),'#fff');
    await canvas.getByRole('button', {name:'Add page',exact:true}).click();
    await canvas.getByRole('menuitem', {name:'Whiteboard',exact:true}).click();
    await canvas.locator('.excalidraw:not(.theme--dark)').waitFor();
    assert.equal(await canvas.locator('.excalidraw').evaluate(e=>getComputedStyle(e).getPropertyValue('--color-on-surface').trim()), '#1f1f1f');
    const another = await context.newPage(); await another.goto('https://meet.google.com/xyz-abcd-efg');
    await another.locator('html[data-meet-theme="light"]').waitFor();
    // Menus created after the change inherit the light palette.
    await win.getByRole('button',{name:'Window options'}).click();
    assert.equal(await win.locator('[role="menu"]').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(243, 244, 246)');
    await win.getByRole('button',{name:'Window options'}).click();
    await settings.locator('#light-theme').uncheck(); await settings.getByRole('button',{name:'Save',exact:true}).click();
    await meet.waitForFunction(()=>!document.documentElement.hasAttribute('data-meet-theme'));
    await canvas.waitForFunction(()=>!document.documentElement.hasAttribute('data-meet-theme'));
    await canvas.locator('.excalidraw.theme--dark').waitFor();
    assert.equal(await meet.locator('#people-theme-fixture .jKwXVe').evaluate(e=>getComputedStyle(e).color),'rgb(232, 234, 237)');
    assert.equal(await meet.locator('#people-theme-fixture .d93U2d').evaluate(e=>getComputedStyle(e).color),'rgb(154, 160, 166)');
    assert.equal(await meet.locator('#theme-media .G70CKc').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(32, 33, 36)');
    assert.equal(await meet.locator('#theme-media [role=tooltip]').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(60, 64, 67)');
    assert.equal(await meet.locator('#legacy-popups .TzAhtb').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(60, 64, 67)');
    assert.equal(await meet.locator('#legacy-popups .TzAhtb p').evaluate(e=>getComputedStyle(e).color),'rgb(255, 255, 255)');
    assert.equal(await win.evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(30, 31, 32)');
    assert.equal(await frame.locator('.lc-root').evaluate(e=>getComputedStyle(e).getPropertyValue('--lc-text').trim()),'#e3e3e3');
    // Removing the preference restores the original theme too.
    await sw.evaluate(()=>chrome.storage.local.set({meetLightTheme:true}));
    await meet.locator('html[data-meet-theme="light"]').waitFor();
    await sw.evaluate(()=>chrome.storage.local.remove('meetLightTheme'));
    await another.waitForFunction(()=>!document.documentElement.hasAttribute('data-meet-theme'));
    console.log('PASS: People names/counts/subtitles and legacy palette, tile hover controls and tooltips, legacy callouts, arrows, menus and dark restoration, media backgrounds, labels, badge states, primary hover, white Canvas, popup save, live windows, late menus, Canvas/Assistant frames, new tabs, disable and preference deletion');
  } finally { await context.close(); fs.rmSync(profile,{recursive:true,force:true}); }
})().catch(e=>{console.error(e);process.exitCode=1});
