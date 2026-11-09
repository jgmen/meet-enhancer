// Two browser profiles in the same (fixture) meeting share the Canvas through a local rooms
// Worker: text co-editing, concurrent typing, pages, Excalidraw both ways, and catching up
// after being away.
//   REA_PLAYWRIGHT_MODULE=... node tests/extension/canvas-sync-smoke.cjs
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { chromium } = require(process.env.REA_PLAYWRIGHT_MODULE || 'playwright-core');

const ext = path.resolve(__dirname, '../../extension');
const serverDir = path.resolve(__dirname, '../../server');
const fixture = fs.readFileSync(path.join(__dirname, 'sidebar-fixture.html'), 'utf8');
const PORT = 18900 + Math.floor(Math.random() * 300);
const SERVER = `http://127.0.0.1:${PORT}`;
const MEETING = 'lkj-hgfd-sap';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const state = fs.mkdtempSync(path.join(os.tmpdir(), 'canvas-sync-state-'));
let dev;

async function startServer() {
  dev = spawn('npx', ['wrangler', 'dev', '--port', String(PORT), '--persist-to', state, '--show-interactive-dev-session=false'], { cwd: serverDir, stdio: 'ignore', detached: true });
  for (let i = 0; i < 160; i++) { try { if ((await fetch(`${SERVER}/health`)).ok) return; } catch {} await sleep(250); }
  throw new Error('wrangler dev did not start');
}

async function browser(name) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), `canvas-sync-${name}-`));
  const context = await chromium.launchPersistentContext(profile, {
    executablePath: process.env.CHROMIUM_EXECUTABLE || '/usr/bin/chromium', headless: false, viewport: { width: 1440, height: 850 },
    // The local Worker is on 127.0.0.1: skip Chrome's "local network access" prompt, which
    // nobody clicks in an automated run (with a deployed https Worker there is no prompt).
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--disable-features=LocalNetworkAccessChecks'],
  });
  context.setDefaultTimeout(15000);
  await context.route('https://meet.google.com/**', (r) => r.fulfill({ contentType: 'text/html', headers: { 'Content-Security-Policy': "require-trusted-types-for 'script'" }, body: fixture }));
  const sw = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  await sw.evaluate((server) => chrome.storage.local.set({ meetRoomServer: server }), SERVER);
  return { name, context, profile, extensionId: new URL(sw.url()).host };
}

// Opens the meeting, waits for the room, opens the Canvas floating (see canvas-smoke.cjs).
async function join(b, url) {
  const page = b.page || (b.page = await b.context.newPage());
  if (!b.logging) { b.logging = true; page.on('pageerror', (e) => console.error(`[${b.name} pageerror]`, e.message)); page.on('console', (m) => { if (m.type() === 'error') console.error(`[${b.name} console]`, m.text().slice(0, 400)); }); }
  await page.goto(url);
  const cdp = await b.context.newCDPSession(page);
  const worlds = [];
  cdp.on('Runtime.executionContextCreated', (e) => worlds.push(e.context));
  await cdp.send('Runtime.enable');
  const room = async (expr) => {
    const world = worlds.find((w) => w.origin === `chrome-extension://${b.extensionId}` || w.name === 'Meet Enhancer');
    if (!world) return undefined;
    const r = await cdp.send('Runtime.evaluate', { contextId: world.id, expression: `(async () => (${expr}))()`, awaitPromise: true, returnByValue: true });
    return r.exceptionDetails ? undefined : r.result.value;
  };
  for (let i = 0; i < 150 && (await room('MeetRoom.current()?.state')) !== 'connected'; i++) await sleep(100);
  assert.equal(await room('MeetRoom.current()?.state'), 'connected', `${b.name} connected to the room`);

  await page.locator('#meet-support-sidebar-entry').getByRole('button', { name: 'Canvas', exact: true }).click();
  const win = page.locator('#meet-enhancer-support-launcher').getByRole('region', { name: 'Canvas', exact: true });
  await win.waitFor();
  await win.getByRole('button', { name: 'Window options' }).click();
  await win.getByRole('menuitemradio', { name: 'Floating window', exact: true }).click();
  await page.waitForTimeout(900);
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
  const app = win.frameLocator('iframe[title="Canvas"]');
  const frame = () => page.frames().find((f) => f.url().includes('/canvas/meet.html'));
  await app.locator('.ProseMirror, .excalidraw').first().waitFor();
  // Editor text without the other participants' caret labels (CollaborationCaret).
  await frame().evaluate(() => {
    window.__text = () => {
      const editor = document.querySelector('.ProseMirror');
      if (!editor) return '';
      const copy = editor.cloneNode(true);
      for (const caret of copy.querySelectorAll('.collaboration-carets__caret')) caret.remove();
      return [...copy.querySelectorAll('p')].map((p) => p.textContent).join('\n').trim();
    };
  });
  const until = async (fn, arg, what, ms = 10000) => {
    const end = Date.now() + ms; let last;
    while (Date.now() < end) { last = await frame().evaluate(fn, arg).catch((e) => e.message); if (last === true) return; await sleep(100); }
    throw new Error(`${b.name}: timed out waiting for ${what} (last: ${JSON.stringify(last)})`);
  };
  return { page, app, frame, room, until };
}

const text = () => window.__text();
const scene = () => (window.__excalidrawAPI?.getSceneElements() ?? []).map((e) => e.type).sort();

(async () => {
  const results = [], browsers = [];
  try {
    await startServer();
    const A = await browser('A'), B = await browser('B');
    browsers.push(A, B);

    const a = await join(A, `https://meet.google.com/${MEETING}`);
    // B only opens the same meeting: it asks to join, and A allows it after comparing codes.
    B.page = await B.context.newPage();
    const joiningB = join(B, `https://meet.google.com/${MEETING}`);
    const codeB = await B.page.locator('#meet-enhancer-room-notices [data-waiting] .code').textContent();
    const request = a.page.locator('#meet-enhancer-room-notices [data-request]');
    assert.equal(await request.locator('.code').textContent(), codeB, 'A sees the code shown to B');
    await a.page.waitForTimeout(400); // entrance animation
    await a.page.screenshot({ path: path.resolve(__dirname, '../../artifacts/extension/canvas-join-request-preview.png') });
    await B.page.screenshot({ path: path.resolve(__dirname, '../../artifacts/extension/canvas-join-waiting-preview.png') });
    const tAllow = Date.now();
    await request.getByRole('button', { name: 'Allow' }).click();
    const b = await joiningB;
    await B.page.locator('#meet-enhancer-room-notices [data-notice]').waitFor();
    await request.waitFor({ state: 'detached' });
    results.push({ case: 'second participant asks to join from the meeting code; first allows after matching codes', code: codeB, canvasOpenAfterAllowMs: Date.now() - tAllow });
    assert.equal(await a.app.locator('.lc-thumb').count(), 1);
    assert.equal(await b.app.locator('.lc-thumb').count(), 1);
    results.push({ case: 'two empty canvases join without contributing two blank pages', pages: 1 });

    // Text: A types, B sees it; B appends, A sees it.
    const t0 = Date.now();
    await a.app.locator('.ProseMirror').click();
    await a.app.locator('.ProseMirror').pressSequentially('Agenda from A');
    await b.until((s) => window.__text().includes(s), 'Agenda from A', 'A text on B');
    const textMs = Date.now() - t0;
    await b.app.locator('.ProseMirror').click();
    await b.app.locator('.ProseMirror').press('End');
    await b.app.locator('.ProseMirror').pressSequentially(', notes from B');
    await a.until((s) => window.__text().includes(s), 'Agenda from A, notes from B', 'B text on A');
    results.push({ case: 'text page edits flow both ways', firstEditVisibleAfterMs: textMs });

    // Concurrent typing on the same page converges to the same text containing both edits.
    await a.app.locator('.ProseMirror').press('Enter');
    await a.until(() => document.querySelectorAll('.ProseMirror p').length === 2, null, 'second paragraph on A');
    await b.until(() => document.querySelectorAll('.ProseMirror p').length === 2, null, 'second paragraph on B');
    await b.app.locator('.ProseMirror p').nth(1).click();
    await Promise.all([
      a.app.locator('.ProseMirror').pressSequentially('alpha alpha alpha', { delay: 15 }),
      b.app.locator('.ProseMirror').pressSequentially('bravo bravo bravo', { delay: 15 }),
    ]);
    await a.until((s) => window.__text().includes(s[0]) && window.__text().includes(s[1]), ['alpha alpha alpha', 'bravo bravo bravo'], 'both edits on A');
    await sleep(500);
    const [ta, tb] = [await a.frame().evaluate(text), await b.frame().evaluate(text)];
    assert.equal(ta, tb, 'both canvases converge');
    assert.ok(tb.includes('alpha alpha alpha') && tb.includes('bravo bravo bravo'));
    results.push({ case: 'concurrent typing on one page converges with both edits', text: tb });

    // Pages: A adds a whiteboard; B sees the page and opens it.
    await a.app.getByRole('button', { name: 'Add page' }).click();
    await a.app.getByRole('menuitem', { name: 'Whiteboard' }).click();
    await a.app.locator('.excalidraw canvas.interactive').waitFor();
    await b.until(() => document.querySelectorAll('.lc-thumb').length === 2, null, 'second page on B');
    await b.app.locator('.lc-thumb').nth(1).click();
    await b.app.locator('.excalidraw canvas.interactive').waitFor();
    results.push({ case: 'new whiteboard page appears for the other participant' });

    // Whiteboard: A draws a rectangle, B an ellipse; both scenes end with both.
    const draw = async (who, tool, dx) => {
      // Tools are in the Canvas toolbar (Excalidraw's own toolbar is hidden since 0.27).
      const label = { rectangle: 'Rectangle (R)', ellipse: 'Ellipse (O)', diamond: 'Diamond (D)' }[tool];
      await who.app.getByRole('button', { name: label, exact: true }).click();
      const box = await who.app.locator('canvas.interactive').boundingBox();
      await who.page.mouse.move(box.x + dx, box.y + 140); await who.page.mouse.down();
      await who.page.mouse.move(box.x + dx + 120, box.y + 240, { steps: 8 }); await who.page.mouse.up();
    };
    const t1 = Date.now();
    await draw(a, 'rectangle', 60);
    await b.until((t) => JSON.stringify((window.__excalidrawAPI?.getSceneElements() ?? []).map((e) => e.type)) === JSON.stringify(t), ['rectangle'], 'rectangle on B');
    const drawMs = Date.now() - t1;
    await draw(b, 'ellipse', 260);
    await a.until((t) => JSON.stringify((window.__excalidrawAPI?.getSceneElements() ?? []).map((e) => e.type).sort()) === JSON.stringify(t), ['ellipse', 'rectangle'], 'ellipse on A');
    results.push({ case: 'Excalidraw drawings sync both ways', firstShapeVisibleAfterMs: drawMs });

    // Moving a shape updates it on the other side (same element, newer version).
    const before = await b.frame().evaluate(() => window.__excalidrawAPI.getSceneElements().find((e) => e.type === 'rectangle').y);
    await a.app.getByRole('button', { name: 'Select (V)', exact: true }).click();
    const box = await a.app.locator('canvas.interactive').boundingBox();
    await a.page.mouse.move(box.x + 61, box.y + 190); await a.page.mouse.down();
    await a.page.mouse.move(box.x + 61, box.y + 330, { steps: 8 }); await a.page.mouse.up();
    await b.until((x) => Math.abs(window.__excalidrawAPI.getSceneElements().find((e) => e.type === 'rectangle').y - x) > 50 || null, before, 'moved rectangle on B');
    await b.until(() => window.__excalidrawAPI.getSceneElements().length === 2, null, 'still two elements on B');
    results.push({ case: 'moving a shape updates the same element remotely' });

    // Catching up: B leaves; A edits the board and adds a text page; B comes back and opens the Canvas.
    await b.page.goto('about:blank');
    await sleep(500);
    await draw(a, 'diamond', 110);
    await a.until(() => { const t = (window.__excalidrawAPI?.getSceneElements() ?? []).map((e) => e.type).sort(); return t.includes('diamond') || JSON.stringify(t); }, null, 'diamond on A');
    await a.app.getByRole('button', { name: 'Add page' }).click();
    await a.app.getByRole('menuitem', { name: 'Text page' }).click();
    await a.app.locator('.ProseMirror').click();
    await a.app.locator('.ProseMirror').pressSequentially('Written while B was away');
    await sleep(800);
    const back = await join(B, `https://meet.google.com/${MEETING}`);
    await back.until(() => document.querySelectorAll('.lc-thumb').length === 3, null, 'three pages after catching up');
    await back.app.locator('.lc-thumb').nth(2).click();
    await back.until((s) => window.__text().includes(s), 'Written while B was away', 'text written while away');
    await back.app.locator('.lc-thumb').nth(1).click();
    await back.until((t) => { const got = JSON.stringify((window.__excalidrawAPI?.getSceneElements() ?? []).map((e) => e.type).sort()); const doc = JSON.stringify([...window.__canvasCollab.doc.share.keys()].filter((k) => k.startsWith('board:')).map((k) => [...window.__canvasCollab.doc.getMap(k).values()].filter((e) => !e.isDeleted).map((e) => e.type).sort())); return got === JSON.stringify(t) || `scene ${got} doc ${doc}`; }, ['diamond', 'ellipse', 'rectangle'], 'board drawn while away');
    results.push({ case: 'a participant who was away catches up on reopening the Canvas' });

    // Deleting a page removes it for everyone.
    // In the compact (narrow) layout only the active page chip shows its actions button.
    await back.app.locator('.lc-thumb').nth(2).click();
    await back.app.locator('.lc-thumb').nth(2).getByRole('button', { name: 'Page actions' }).click();
    await back.app.getByRole('menuitem', { name: 'Delete page' }).click();
    await a.until(() => document.querySelectorAll('.lc-thumb').length === 2, null, 'page deleted on A');
    results.push({ case: 'deleting a page removes it for the other participant' });

    // Both documents are identical, and stored per meeting.
    await sleep(800);
    const docs = await Promise.all([a, back].map((s) => s.frame().evaluate(async (m) => {
      const pages = (await chrome.storage.local.get(`canvas:${m}`))[`canvas:${m}`];
      return { stored: !!(await chrome.storage.local.get(`canvas-doc:${m}`))[`canvas-doc:${m}`], pages: pages.map((p) => [p.kind, p.kind === 'whiteboard' ? p.scene.elements.map((e) => e.type).sort() : JSON.stringify(p.content).length > 40]) };
    }, MEETING)));
    assert.deepEqual(docs[0], docs[1]);
    assert.equal(docs[0].stored, true);
    results.push({ case: 'both participants store the same canvas', pages: docs[0].pages });

    const out = { ok: true, chromium: browsers[0].context.browser()?.version() ?? null, results };
    fs.writeFileSync(path.resolve(__dirname, '../../artifacts/extension/canvas-sync-test-results.json'), JSON.stringify(out, null, 2) + '\n');
    console.log(JSON.stringify(out, null, 2));
  } catch (error) {
    console.error(JSON.stringify({ ok: false, results }, null, 2));
    const shots = process.env.FAILURE_SCREENSHOTS;
    if (shots) for (const b of browsers) await b.page?.screenshot({ path: path.join(shots, `canvas-sync-${b.name}.png`) }).catch(() => {});
    throw error;
  } finally {
    for (const b of browsers) { await b.context.close().catch(() => {}); fs.rmSync(b.profile, { recursive: true, force: true }); }
    try { process.kill(-dev.pid, 'SIGKILL'); } catch {}
    fs.rmSync(state, { recursive: true, force: true });
  }
})().catch((e) => { console.error(e); process.exit(1); });
