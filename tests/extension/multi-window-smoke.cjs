// Several MeetUI windows on one page: shared drawer/stage ownership, modes and lifecycle events.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), assert = require('node:assert/strict');
const { chromium } = require(process.env.REA_PLAYWRIGHT_MODULE || 'playwright-core');

(async () => {
  const ext = path.resolve(__dirname, '../../extension');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'meet-multi-window-'));
  const context = await chromium.launchPersistentContext(profile, {
    executablePath: process.env.CHROMIUM_EXECUTABLE || '/usr/bin/chromium', headless: false, viewport: { width: 1440, height: 850 },
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  });
  const results = [];
  try {
    context.setDefaultTimeout(8000);
    await context.route('https://meet.google.com/**', (r) => r.fulfill({ contentType: 'text/html', body: fs.readFileSync(path.join(__dirname, 'sidebar-fixture.html'), 'utf8') }));
    const page = await context.newPage();
    await page.goto('https://meet.google.com/multi-window');
    await page.locator('#meet-support-sidebar-entry').waitFor();

    // Run code in the extension's isolated world, where MeetUI lives.
    const cdp = await context.newCDPSession(page);
    const worlds = []; cdp.on('Runtime.executionContextCreated', (e) => worlds.push(e.context)); await cdp.send('Runtime.enable');
    const extensionId = new URL((context.serviceWorkers()[0] || await context.waitForEvent('serviceworker')).url()).host;
    const isolated = worlds.find((w) => w.origin === `chrome-extension://${extensionId}` || w.name === 'Meet Enhancer');
    assert.ok(isolated, 'Extension isolated world must be discoverable');
    async function run(body) {
      const r = await cdp.send('Runtime.evaluate', { contextId: isolated.id, expression: `(async () => { ${body} })()`, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    }
    const settle = (ms = 900) => page.waitForTimeout(ms);
    const info = () => run(`return [...(globalThis.__test?.all || [])].map((w) => ({ id: w.id, state: w.getState(), mode: w.getMode(), docked: w.element.dataset.sidebar === 'true', anchor: w.element.dataset.anchor, hidden: w.element.hidden, z: Number(w.element.getRootNode().host.style.zIndex || 0) }));`);
    const events = () => run(`return globalThis.__test.log.splice(0);`);

    // A = main window (content.js); B = notes, C = assistant: created through the public API.
    await run(`
      const ui = globalThis.__meetEnhancerSupportController.ui, a = globalThis.__meetEnhancerSupportController.window;
      const log = [], all = [a];
      const watch = (w, name) => { for (const t of ['open','minimize','close','mode','destroy']) w.on(t, (d) => log.push([name, t, d.reason ?? d.mode ?? null])); };
      const notes = document.createElement('textarea'); notes.placeholder = 'Notes';
      const b = ui.create({ label:'Notes', title:'Notes', content:notes, mode:'docked' });
      const c = ui.create({ label:'Assistant', title:'Assistant', mode:'floating', width:420, height:360 });
      all.push(b, c); watch(a, 'A'); watch(b, 'B'); watch(c, 'C');
      globalThis.__test = { a, b, c, all, log };
    `);

    await run(`__test.a.open();`); await settle();
    let s = await info();
    assert.equal(s[0].docked, true, 'A docks first');
    results.push({ case: 'main window docks', s });

    await run(`__test.b.open();`); await settle(1500);
    s = await info();
    assert.equal(s[1].docked, true, 'B takes the native drawer');
    assert.equal(s[0].mode, 'floating'); assert.equal(s[0].state, 'open'); assert.equal(s[0].hidden, false, 'A stays visible as floating');
    assert.deepEqual(await events(), [['A','open','api'],['B','open','api'],['A','mode','floating']]);
    results.push({ case: 'second docked window moves the previous owner to floating', s });

    await run(`__test.c.open();`); await settle();
    s = await info();
    assert.equal(s[2].state, 'open'); assert.equal(s[2].mode, 'floating'); assert.equal(s[2].hidden, false);
    assert.ok(s[2].z > s[0].z, 'last opened window is on top');
    const [ra, rc] = await run(`return [__test.a.element.getBoundingClientRect().toJSON(), __test.c.element.getBoundingClientRect().toJSON()];`);
    assert.equal(Math.round(rc.width), 420, 'width option applies to floating');
    assert.notDeepEqual([ra.x, ra.y], [rc.x, rc.y], 'floating windows cascade');
    await events();
    results.push({ case: 'two floating windows coexist, cascade and stack', s });

    await run(`__test.c.setMode('stage');`); await settle(1500);
    s = await info();
    assert.equal(s[2].anchor, 'controlled-presentation-layout', 'C owns the stage');
    await run(`__test.a.setMode('stage');`); await settle(1500);
    s = await info();
    assert.equal(s[0].anchor, 'controlled-presentation-layout', 'A takes the stage');
    assert.equal(s[2].mode, 'floating', 'C returns to its previous mode');
    assert.equal(s[1].docked, true, 'B keeps the drawer');
    assert.deepEqual(await events(), [['C','mode','stage'],['A','mode','stage'],['C','mode','floating']]);
    results.push({ case: 'stage ownership moves between windows; previous owner restores its mode', s });

    await run(`__test.a.setMode('docked');`); await settle(1500);
    await run(`__test.a.minimize();`); await settle();
    await run(`__test.a.open();`); await settle(1500);
    s = await info();
    assert.equal(s[0].mode, 'docked'); assert.equal(s[0].docked, true, 'minimize keeps the docked mode');
    assert.equal(s[1].mode, 'floating', 'B was displaced again');
    await run(`__test.a.close();`); await settle();
    assert.equal((await info())[0].mode, 'docked');
    await run(`__test.c.setMode('stage');`); await settle(1200);
    await run(`__test.c.close();`); await settle();
    s = await info();
    assert.equal(s[2].state, 'closed'); assert.equal(s[2].mode, 'floating', 'close resets C to its initial mode');
    assert.deepEqual(await events(), [
      ['A','mode','docked'],['B','mode','floating'],['A','minimize','api'],['A','open','api'],
      ['A','close','api'],['C','mode','stage'],['C','mode','floating'],['C','close','api'],
    ]);
    results.push({ case: 'minimize keeps mode and geometry; close resets to the creation options', s });

    // UI paths emit the same events, with their reason.
    await run(`__test.b.open();`); await settle(); await events();
    const b = page.locator('#meet-enhancer-window-2').getByRole('region', { name: 'Notes', exact: true });
    await b.getByRole('button', { name: 'Minimize window' }).click(); await settle(400);
    await run(`__test.b.open();`); await settle(400);
    await b.getByRole('textbox').focus(); await page.keyboard.press('Escape'); await settle(400);
    await run(`__test.b.open();`); await settle(400);
    await b.getByRole('button', { name: 'Close window' }).click(); await settle(400);
    await run(`__test.b.open();`); await settle(400);
    await page.locator('#leave').evaluate((e) => { e.hidden = true; }); await settle(600);
    await page.locator('#leave').evaluate((e) => { e.hidden = false; }); await settle(400);
    assert.deepEqual(await events(), [
      ['B','minimize','user'],['B','open','api'],['B','minimize','user'],['B','open','api'],
      ['B','mode','docked'],['B','close','user'],['B','open','api'],['B','minimize','call-unavailable'],
    ]);
    results.push({ case: 'buttons, Escape and leaving the call all emit lifecycle events with a reason', passed: true });

    await run(`__test.b.open(); __test.b.setContent(null); return true;`); await settle();
    assert.equal(await run(`return __test.b.body.childElementCount;`), 0);
    await run(`globalThis.__meetEnhancerSupportController.ui.destroyAll();`); await settle(400);
    assert.deepEqual((await events()).filter(([, t]) => t === 'destroy').map(([w]) => w).sort(), ['A','B','C']);
    assert.equal(await page.locator('#meet-enhancer-support-launcher,#meet-enhancer-window-2,#meet-enhancer-window-3').count(), 0, 'hosts removed');
    results.push({ case: 'destroyAll tears every window down', passed: true });

    fs.writeFileSync(path.join(__dirname, '../../artifacts/extension/multi-window-test-results.json'), JSON.stringify({ status: 'passed', scope: 'MV3 real; sidebar fixture; windows created through MeetUI in the extension isolated world', results }, null, 2) + '\n');
    console.log(JSON.stringify({ status: 'passed', cases: results.length }));
  } finally { await context.close(); fs.rmSync(profile, { recursive: true, force: true }); }
})().catch((e) => { console.error(e.stack || e); process.exitCode = 1; });
