// Left dock on a page built like the real Meet (meet-shell-fixture.html): the window docked on the
// left lives in Meet's own left side panel and stays open next to Meet's panels on the right (chat,
// Meeting details, another window docked right). Meet's drawer keeps reserving its width, so Meet lays
// out the grid itself. Also: no renderer crash, no automatic clicks while idle, and a clean exit.
//   REA_PLAYWRIGHT_MODULE=... node tests/extension/left-dock-smoke.cjs
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), assert = require('node:assert/strict');
const { chromium } = require(process.env.REA_PLAYWRIGHT_MODULE || 'playwright-core');

(async () => {
  const ext = path.resolve(__dirname, '../../extension');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'meet-left-dock-'));
  const context = await chromium.launchPersistentContext(profile, {
    executablePath: process.env.CHROMIUM_EXECUTABLE || '/usr/bin/chromium', headless: false, viewport: { width: 1600, height: 900 },
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  });
  const results = [];
  const pass = (name) => results.push({ case: name, passed: true });
  try {
    context.setDefaultTimeout(10000);
    await context.route('https://meet.google.com/**', (r) => r.fulfill({ contentType: 'text/html', headers: { 'Content-Security-Policy': "require-trusted-types-for 'script'" }, body: fs.readFileSync(path.join(__dirname, 'meet-shell-fixture.html'), 'utf8') }));
    const page = await context.newPage();
    let crashed = false; page.on('crash', () => { crashed = true; });
    const settled = async () => { await page.waitForTimeout(800); assert.equal(crashed, false, 'the tab did not crash'); await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running')); await page.waitForTimeout(300); };
    await page.goto('https://meet.google.com/abc-defg-hij');
    const assistant = page.locator('#meet-enhancer-assistant').getByRole('region', { name: 'Assistant', exact: true });
    const canvas = page.locator('#meet-enhancer-support-launcher').getByRole('region', { name: 'Canvas', exact: true });
    const mode = async (win, name) => { await win.getByRole('button', { name: 'Window options' }).click(); await win.getByRole('menuitemradio', { name, exact: true }).click(); await settled(); };
    const measure = () => page.evaluate(() => {
      const r = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x, width: b.width, right: b.right }; };
      const main = document.querySelector('main'), right = document.querySelector('aside[data-shell-id="1"]'), left = document.querySelector('aside[data-shell-id="2"]');
      const host = (id) => document.getElementById(id);
      const flipped = []; for (const id of ['meet-enhancer-assistant', 'meet-enhancer-support-launcher']) for (let e = host(id); e; e = e.parentElement) if (/^matrix\(-/.test(getComputedStyle(e).transform)) flipped.push(id);
      const where = (id) => { const p = host(id)?.parentElement; return p === left ? 'left' : p === right ? 'right' : p?.tagName.toLowerCase(); };
      const expanded = Object.fromEntries([...document.querySelectorAll('button[data-panel-id]')].map((b) => [b.dataset.panelId, b.getAttribute('aria-expanded') === 'true']));
      return {
        width: innerWidth, main: r(main), tiles: [...main.querySelectorAll('[data-layout]')].map(r), right: r(right), left: r(left), expanded, flipped,
        assistant: where('meet-enhancer-assistant'), canvas: where('meet-enhancer-support-launcher'),
        assistantOpen: !host('meet-enhancer-assistant').shadowRoot.querySelector('section').hidden, canvasOpen: !host('meet-enhancer-support-launcher').shadowRoot.querySelector('section').hidden,
        marks: document.querySelectorAll('[data-meet-support-left-main],[data-meet-support-left-drawer],[data-meet-support-left-drawer-wrap],[data-meet-support-left-shell],[inert]').length,
        presses: window.__presses.length,
      };
    });
    const near = (a, b, label, tolerance = 2) => assert.ok(Math.abs(a - b) <= tolerance, `${label}: ${a} vs ${b}`);
    // The grid Meet lays out fits in main, between the left panel and whatever is on the right.
    const fits = (m, label) => { for (const t of m.tiles) assert.ok(t.x >= m.main.x - 1 && t.right <= m.main.right + 1, `${label}: tile ${t.x}..${t.right} inside main ${m.main.x}..${m.main.right}`); };
    const leftOpen = (m, label) => { assert.equal(m.assistant, 'left', `${label}: assistant in Meet's left side panel`); near(m.left.x, 16, `${label}: left panel x`); near(m.main.x, 16 + m.left.width + 16, `${label}: main starts after the left panel`); assert.deepEqual(m.flipped, [], `${label}: nothing mirrored`); };
    const rightClosed = (m, label) => { assert.ok(m.right.x >= m.width - 1, `${label}: right drawer out of sight`); near(m.main.right, m.width - 16, `${label}: main reaches Meet's right margin`); };

    await page.locator('span[data-meet-enhancer-owned="entry"]').getByRole('button', { name: 'Assistant', exact: true }).click();
    await assistant.waitFor(); await settled();
    await mode(assistant, 'Left side');
    let m = await measure();
    leftOpen(m, 'left'); rightClosed(m, 'left'); fits(m, 'left');
    assert.equal(m.expanded['10'], true, 'Meeting tools reserves the width, off-screen');
    pass('assistant docks in Meet\'s own left side panel; Meet lays out the grid beside it');

    await page.locator('button[data-panel-id="2"]').click(); await settled();
    m = await measure();
    assert.equal(m.expanded['2'], true, 'chat opens with one click');
    leftOpen(m, 'chat'); fits(m, 'chat');
    near(m.right.x, m.width - 16 - m.right.width, 'chat at its own place'); near(m.right.width, 360, 'chat at its own width');
    near(m.main.right, m.right.x - 16, 'main ends 16 px before chat');
    const hit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('aside, main')?.tagName ?? null, { x: m.main.right - 4, y: 300 });
    assert.equal(hit, 'MAIN', 'the videos next to chat still get clicks');
    pass('chat on the right and the assistant on the left at the same time');

    await page.locator('aside[data-shell-id="1"] button[aria-label="Close"]').first().click(); await settled();
    m = await measure();
    assert.equal(m.expanded['2'], false, 'chat closed');
    leftOpen(m, 'chat closed'); rightClosed(m, 'chat closed'); fits(m, 'chat closed');
    await page.locator('button[data-panel-id="5"]').click(); await settled();
    m = await measure(); assert.equal(m.expanded['5'], true); leftOpen(m, 'details'); fits(m, 'details');
    await page.locator('button[data-panel-id="5"]').click(); await settled();
    m = await measure(); assert.equal(m.expanded['5'], false); leftOpen(m, 'details closed'); rightClosed(m, 'details closed');
    pass('closing chat (X) and Meeting details (button) slides them out; the left panel stays');

    await page.locator('#meet-support-sidebar-entry').getByRole('button', { name: 'Canvas', exact: true }).click();
    await canvas.waitFor(); await settled();
    await mode(canvas, 'Right side');
    m = await measure();
    assert.equal(m.canvas, 'right', 'Canvas in Meet\'s right drawer'); leftOpen(m, 'two windows'); fits(m, 'two windows');
    near(m.main.right, m.right.x - 16, 'main ends before Canvas');
    pass('Canvas docked right and the assistant docked left together, without crashing the tab');

    await page.locator('button[data-panel-id="2"]').click(); await settled();
    m = await measure();
    assert.equal(m.expanded['2'], true, 'chat takes the right drawer'); assert.equal(m.canvasOpen, false, 'Canvas gives way, as with any Meet panel'); leftOpen(m, 'chat over Canvas'); fits(m, 'chat over Canvas');
    await page.locator('button[data-panel-id="2"]').click(); await settled();
    m = await measure(); leftOpen(m, 'chat closed again'); rightClosed(m, 'chat closed again');
    pass('a Meet panel replaces the right window; the left one stays');

    await mode(assistant, 'Right side');
    m = await measure();
    assert.equal(m.assistant, 'right', 'assistant moved to the right drawer'); assert.equal(m.expanded['10'], true, 'drawer open'); assert.ok(m.left.right <= 0, 'left panel closed');
    near(m.main.x, 16, 'main back at the left margin'); fits(m, 'assistant right');
    await mode(assistant, 'Left side');
    m = await measure(); leftOpen(m, 'back left'); rightClosed(m, 'back left'); fits(m, 'back left');
    pass('the assistant moves left -> right -> left with the drawer handed over');

    const before = (await measure()).presses; await page.waitForTimeout(3000);
    assert.equal((await measure()).presses, before, 'no automatic clicks while idle');
    pass('nothing keeps re-opening panels while idle');

    await assistant.getByRole('button', { name: 'Close window' }).click(); await settled(); await page.waitForTimeout(800);
    m = await measure();
    near(m.main.x, 16, 'main back at Meet\'s left'); rightClosed(m, 'closed'); assert.ok(m.left.right <= 0, 'left panel closed');
    assert.equal(m.expanded['10'], false, 'Meeting tools closed again'); assert.equal(m.marks, 0, 'no markers left on Meet\'s elements');
    pass('closing restores Meet\'s layout and closes the drawer the extension opened');

    fs.writeFileSync(path.join(__dirname, '../../artifacts/extension/left-dock-test-results.json'), JSON.stringify({ status: 'passed', scope: 'MV3 real; page built like the real Meet (two side-panel shells, drawer measured on open/switch, 500 ms limiter)', results }, null, 2) + '\n');
    console.log(JSON.stringify({ status: 'passed', cases: results.length }));
  } finally { await context.close(); fs.rmSync(profile, { recursive: true, force: true }); }
})().catch((e) => { console.error(e.stack || e); process.exitCode = 1; });
