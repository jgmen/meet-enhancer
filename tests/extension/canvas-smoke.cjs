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
    // The iframe slides with Meet's drawer; Playwright only checks stability inside the frame,
    // so wait for the drawer (and any window motion) to stop before clicking into it.
    const settled = () => page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
    const open = async () => {
      await page.goto('https://meet.google.com/abc-defg-hij');
      await page.locator('#meet-support-sidebar-entry').getByRole('button', { name: 'Canvas', exact: true }).click();
      const win = page.locator('#meet-enhancer-support-launcher').getByRole('region', { name: 'Canvas', exact: true });
      await win.waitFor();
      const editor = win.frameLocator('iframe[title="Canvas"]').locator('.ProseMirror');
      await editor.waitFor();
      await settled();
      return { win, editor, frame: () => page.frames().find((f) => f.url().includes('/canvas/meet.html')) };
    };

    let { win, editor, frame } = await open();
    assert.match(frame().url(), /canvas\/meet\.html\?meeting=abc-defg-hij$/);
    assert.equal(await win.getAttribute('data-mode'), 'stage', 'Canvas opens over the stage (Meeting full screen)');
    results.push({ case: 'canvas loads lazily in the main window over the stage, keyed by meeting code', passed: true });

    // Key input goes through the locator: page.keyboard does not reach out-of-process extension frames here.
    await editor.click();
    await editor.pressSequentially('Agenda ');
    await editor.press('Control+b');
    await editor.pressSequentially('decisions');
    assert.equal(await win.frameLocator('iframe').getByRole('button', { name: 'Bold' }).getAttribute('aria-pressed'), 'true');
    assert.equal(await editor.innerHTML(), '<p>Agenda <strong>decisions</strong></p>');
    results.push({ case: 'typing and formatting inside the Meet window', passed: true });

    await frame().evaluate(() => { window.__marker = 'alive'; });
    for (const mode of ['Meeting full screen', 'Right side', 'Floating window']) {
      await win.getByRole('button', { name: 'Window options' }).click();
      await win.getByRole('menuitemradio', { name: mode, exact: true }).click();
      await page.waitForTimeout(900); await settled();
      assert.equal(await frame().evaluate(() => window.__marker ?? null), 'alive', `iframe kept its state after "${mode}"`);
    }
    results.push({ case: 'mode switches move the window without reloading the editor', passed: true });

    // "+" offers a text page or an Excalidraw whiteboard, loaded on demand with bundled fonts.
    // Runs floating: in this synthetic drawer, clicks near the top of the docked iframe reach the
    // host page instead of the frame (not seen in real Meet, where the same menu opens docked).
    const external = [];
    context.on('request', (r) => { if (/esm\.sh|unpkg|jsdelivr/.test(r.url())) external.push(r.url()); });
    const app = win.frameLocator('iframe');
    await app.getByRole('button', { name: 'Add page' }).click();
    await app.getByRole('menuitem').first().waitFor();
    assert.deepEqual(await app.getByRole('menuitem').allInnerTexts(), ['Text page', 'Whiteboard', 'PDF']);
    await app.getByRole('menuitem', { name: 'Whiteboard' }).click();
    await app.locator('.excalidraw canvas.interactive').waitFor({ timeout: 15000 });
    // Tools are in the Canvas toolbar (Excalidraw's own toolbar is hidden since 0.27).
    await app.getByRole('button', { name: 'Rectangle (R)', exact: true }).click();
    const board = await app.locator('canvas.interactive').boundingBox();
    await page.mouse.move(board.x + 60, board.y + 120); await page.mouse.down();
    await page.mouse.move(board.x + 200, board.y + 240, { steps: 6 }); await page.mouse.up();
    await page.waitForTimeout(800);
    assert.deepEqual(await app.locator('body').evaluate(async () => {
      const all = await chrome.storage.local.get('canvas:abc-defg-hij');
      return all['canvas:abc-defg-hij'].map((p) => [p.kind ?? 'text', (p.scene?.elements ?? []).map((e) => e.type)]);
    }), [['text', []], ['whiteboard', ['rectangle']]]);
    assert.deepEqual(external, [], 'no CDN requests');
    results.push({ case: 'add page offers text or whiteboard; Excalidraw draws and saves to extension storage', passed: true });

    await page.waitForTimeout(600); // debounced save
    // Reopening lands on the last page (the whiteboard); both pages come back from storage.
    await page.goto('https://meet.google.com/abc-defg-hij');
    await page.locator('#meet-support-sidebar-entry').getByRole('button', { name: 'Canvas', exact: true }).click();
    const reopened = page.locator('#meet-enhancer-support-launcher').getByRole('region', { name: 'Canvas', exact: true }).frameLocator('iframe');
    await reopened.locator('.excalidraw canvas.interactive').waitFor({ timeout: 30000 });
    assert.deepEqual(await reopened.locator('body').evaluate(async () => {
      const [text, board] = (await chrome.storage.local.get('canvas:abc-defg-hij'))['canvas:abc-defg-hij'];
      return [JSON.stringify(text.content).includes('decisions'), board.scene.elements.length];
    }), [true, 1]);
    results.push({ case: 'text and whiteboard pages persist across page reloads for the same meeting', passed: true });

    fs.writeFileSync(path.join(__dirname, '../../artifacts/extension/canvas-test-results.json'), JSON.stringify({ status: 'passed', scope: 'MV3 real; sidebar fixture with Trusted Types CSP; canvas iframe from the extension', results }, null, 2) + '\n');
    console.log(JSON.stringify({ status: 'passed', cases: results.length }));
  } finally { await context.close(); fs.rmSync(profile, { recursive: true, force: true }); }
})().catch((e) => { console.error(e.stack || e); process.exitCode = 1; });
