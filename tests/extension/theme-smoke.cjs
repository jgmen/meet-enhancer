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
    await meet.locator('span[data-meet-enhancer-owned="entry"]').getByRole('button',{name:'Assistant',exact:true}).click();
    const win=meet.locator('#meet-enhancer-assistant').getByRole('region',{name:'Assistant',exact:true}); await win.waitFor();
    assert.equal(await win.evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(255, 255, 255)');
    assert.equal(await win.evaluate(e=>getComputedStyle(e).color),'rgb(31, 31, 31)');
    const frame = meet.frameLocator('#meet-enhancer-assistant iframe');
    await frame.locator('html[data-meet-theme="light"]').waitFor();
    assert.equal(await frame.locator('.lc-root').evaluate(e=>getComputedStyle(e).getPropertyValue('--lc-text').trim()),'#1f1f1f');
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
      tile.append(bg, name, badge); stage.append(tile);
      const style = document.createElement('style');
      style.textContent = '.FKJK2b { --tile-background:#333537; }'; document.head.append(style);
    });
    assert.equal(await meet.locator('#theme-media .T4q2od').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(51, 53, 55)');
    assert.equal(await meet.locator('#theme-media .XEazBc').evaluate(e=>getComputedStyle(e).backgroundColor),'rgba(0, 0, 0, 0.6)');
    assert.equal(await meet.locator('#theme-media .ns17te').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(179, 38, 30)');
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
    assert.equal(await win.locator('[role="menu"]').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(237, 242, 250)');
    await win.getByRole('button',{name:'Window options'}).click();
    await settings.locator('#light-theme').uncheck(); await settings.getByRole('button',{name:'Save',exact:true}).click();
    await meet.waitForFunction(()=>!document.documentElement.hasAttribute('data-meet-theme'));
    await canvas.waitForFunction(()=>!document.documentElement.hasAttribute('data-meet-theme'));
    await canvas.locator('.excalidraw.theme--dark').waitFor();
    assert.equal(await win.evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(30, 31, 32)');
    assert.equal(await frame.locator('.lc-root').evaluate(e=>getComputedStyle(e).getPropertyValue('--lc-text').trim()),'#e3e3e3');
    // Removing the preference restores the original theme too.
    await sw.evaluate(()=>chrome.storage.local.set({meetLightTheme:true}));
    await meet.locator('html[data-meet-theme="light"]').waitFor();
    await sw.evaluate(()=>chrome.storage.local.remove('meetLightTheme'));
    await another.waitForFunction(()=>!document.documentElement.hasAttribute('data-meet-theme'));
    console.log('PASS: media backgrounds, labels, badge states, primary hover, white Canvas, popup save, live windows, late menus, Canvas/Assistant frames, new tabs, disable and preference deletion');
  } finally { await context.close(); fs.rmSync(profile,{recursive:true,force:true}); }
})().catch(e=>{console.error(e);process.exitCode=1});
