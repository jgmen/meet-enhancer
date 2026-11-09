// The Canvas app opens in the main window, edits, survives mode switches and keeps notes per meeting.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), assert = require('node:assert/strict');
const { chromium } = require(process.env.REA_PLAYWRIGHT_MODULE || 'playwright-core');

(async () => {
  const ext = path.resolve(__dirname, '../../extension');
  assert.ok(fs.existsSync(path.join(ext, 'canvas/meet.html')), 'Build the canvas first: npm --prefix canvas-clone run build:extension');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'meet-canvas-'));
  const context = await chromium.launchPersistentContext(profile, {
    executablePath: process.env.CHROMIUM_EXECUTABLE || '/usr/bin/chromium', headless: false, viewport: { width: 1440, height: 850 },
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  });
  const results = [];
  try {
    context.setDefaultTimeout(10000);
    await context.route('https://meet.google.com/**', (r) => r.fulfill({ contentType: 'text/html', headers: { 'Content-Security-Policy': "require-trusted-types-for 'script'" }, body: fs.readFileSync(path.join(__dirname, 'sidebar-fixture.html'), 'utf8') }));
    const page = await context.newPage();
    const open = async () => {
      await page.goto('https://meet.google.com/abc-defg-hij');
      await page.locator('#meet-support-sidebar-entry').getByRole('button', { name: 'Canvas', exact: true }).click();
      const win = page.locator('#meet-enhancer-support-launcher').getByRole('region', { name: 'Canvas', exact: true });
      await win.waitFor();
      const editor = win.frameLocator('iframe[title="Canvas"]').locator('.ProseMirror');
      await editor.waitFor();
      return { win, editor, frame: () => page.frames().find((f) => f.url().includes('/canvas/meet.html')) };
    };

    let { win, editor, frame } = await open();
    assert.match(frame().url(), /canvas\/meet\.html\?meeting=abc-defg-hij$/);
    assert.equal(await win.getAttribute('data-sidebar'), 'true', 'Canvas opens docked on the right');
    results.push({ case: 'canvas loads lazily in the docked main window, keyed by meeting code', passed: true });

    // Key input goes through the locator: page.keyboard does not reach out-of-process extension frames here.
    await editor.click();
    await editor.pressSequentially('Agenda ');
    await win.frameLocator('iframe').getByRole('button', { name: 'Bold' }).click();
    await editor.pressSequentially('decisions');
    assert.equal(await editor.innerHTML(), '<p>Agenda <strong>decisions</strong></p>');
    results.push({ case: 'typing and formatting inside the Meet window', passed: true });

    await frame().evaluate(() => { window.__marker = 'alive'; });
    for (const mode of ['Floating window', 'Meeting full screen', 'Right side']) {
      await win.getByRole('button', { name: 'Window options' }).click();
      await win.getByRole('menuitemradio', { name: mode, exact: true }).click();
      await page.waitForTimeout(900);
      assert.equal(await frame().evaluate(() => window.__marker ?? null), 'alive', `iframe kept its state after "${mode}"`);
    }
    results.push({ case: 'mode switches move the window without reloading the editor', passed: true });

    await page.waitForTimeout(600); // debounced save
    ({ win, editor, frame } = await open());
    await editor.locator('strong').waitFor();
    assert.equal(await editor.innerText(), 'Agenda decisions');
    results.push({ case: 'notes persist across page reloads for the same meeting', passed: true });

    fs.writeFileSync(path.join(__dirname, '../../artifacts/extension/canvas-test-results.json'), JSON.stringify({ status: 'passed', scope: 'MV3 real; sidebar fixture with Trusted Types CSP; canvas iframe from the extension', results }, null, 2) + '\n');
    console.log(JSON.stringify({ status: 'passed', cases: results.length }));
  } finally { await context.close(); fs.rmSync(profile, { recursive: true, force: true }); }
})().catch((e) => { console.error(e.stack || e); process.exitCode = 1; });
