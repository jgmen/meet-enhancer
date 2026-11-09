// Settings popup: server address saved from the UI (no console), validation, the Meet tab's
// room status, the connection test made from the Meet tab, and the invite link.
//   REA_PLAYWRIGHT_MODULE=... node tests/extension/settings-smoke.cjs
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { chromium } = require(process.env.REA_PLAYWRIGHT_MODULE || 'playwright-core');

const ext = path.resolve(__dirname, '../../extension');
const PORT = 19300 + Math.floor(Math.random() * 300), SERVER = `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const state = fs.mkdtempSync(path.join(os.tmpdir(), 'settings-state-'));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'settings-profile-'));
  const dev = spawn('npx', ['wrangler', 'dev', '--port', String(PORT), '--persist-to', state, '--show-interactive-dev-session=false'], { cwd: path.resolve(__dirname, '../../server'), stdio: 'ignore', detached: true });
  const results = [];
  const context = await chromium.launchPersistentContext(profile, {
    executablePath: process.env.CHROMIUM_EXECUTABLE || '/usr/bin/chromium', headless: false, viewport: { width: 1200, height: 800 },
    // Local Worker on 127.0.0.1: skip Chrome's local network prompt (nobody clicks it here).
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--disable-features=LocalNetworkAccessChecks'],
  });
  try {
    for (let i = 0; i < 160; i++) { try { if ((await fetch(`${SERVER}/health`)).ok) break; } catch {} await sleep(250); }
    context.setDefaultTimeout(10000);
    await context.route('https://meet.google.com/**', (r) => r.fulfill({ contentType: 'text/html', body: fs.readFileSync(path.join(__dirname, 'sidebar-fixture.html'), 'utf8') }));
    const sw = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const id = new URL(sw.url()).host;
    const manifest = await sw.evaluate(() => chrome.runtime.getManifest());
    assert.equal(manifest.action.default_popup, 'settings.html', 'the toolbar icon opens the settings');

    const meet = await context.newPage();
    await meet.goto('https://meet.google.com/pop-upse-tts');
    await meet.locator('#meet-support-sidebar-entry').waitFor();
    const settings = await context.newPage();
    await settings.goto(`chrome-extension://${id}/settings.html`);
    const status = settings.locator('#state-text');
    await settings.getByText('Sharing is off: set a server above.').waitFor();
    assert.equal(await settings.locator('#meeting').innerText(), 'Meeting pop-upse-tts');
    results.push({ case: 'without a server, the popup says sharing is off for the Meet tab' });

    await settings.getByLabel('Rooms server address').fill('http://example.com');
    await settings.getByRole('button', { name: 'Save' }).click();
    await settings.getByText('Use an https:// address').waitFor();
    assert.equal(await sw.evaluate(() => chrome.storage.local.get('meetRoomServer')).then((v) => v.meetRoomServer), undefined);
    results.push({ case: 'plain http to another machine is refused' });

    await settings.getByLabel('Rooms server address').fill(`${SERVER}/`);
    await settings.getByRole('button', { name: 'Save' }).click();
    await settings.getByText('Saved. Meet tabs reconnect now.').waitFor();
    assert.equal(await settings.getByLabel('Rooms server address').inputValue(), SERVER);
    await settings.getByText('Connected as owner · 0 other participants.').waitFor({ timeout: 15000 });
    results.push({ case: 'saving the address connects the open Meet tab, no reload', status: await status.innerText() });
    // Meet compatibility check (meet-health.js) runs on the fixture's Meet-like page during the call.
    await settings.getByText('Meet compatibility: all parts found').waitFor();
    results.push({ case: 'popup shows the Meet compatibility check' });

    await settings.getByRole('button', { name: 'Test connection' }).click();
    await settings.getByText('The Meet tab reaches the server.').waitFor();
    // Record what is copied (the test cannot grant clipboard access to an extension page).
    await settings.evaluate(() => { navigator.clipboard.writeText = async (text) => { window.__copied = text; }; });
    await settings.getByRole('button', { name: 'Copy invite link' }).click();
    await settings.getByText('Invite link copied.').waitFor();
    const link = await settings.evaluate(() => window.__copied);
    assert.match(link, /^https:\/\/meet\.google\.com\/pop-upse-tts#mex-invite=pop-upse-tts\./);
    results.push({ case: 'connection test from the Meet tab and invite link copy' });
    await settings.setViewportSize({ width: 360, height: 600 });
    await settings.screenshot({ path: path.resolve(__dirname, '../../artifacts/extension/settings-popup-preview.png'), fullPage: true });

    // Server down: the status turns into an error and the test explains it.
    process.kill(-dev.pid, 'SIGKILL');
    await settings.getByRole('button', { name: 'Test connection' }).click();
    await settings.getByText('Chrome blocked the Meet tab from reaching this computer', { exact: false }).waitFor();
    results.push({ case: 'unreachable local server is explained' });

    await settings.getByLabel('Rooms server address').fill('');
    await settings.getByRole('button', { name: 'Save' }).click();
    await settings.getByText('Sharing is off: set a server above.').waitFor();
    results.push({ case: 'clearing the address turns sharing off' });

    fs.writeFileSync(path.resolve(__dirname, '../../artifacts/extension/settings-test-results.json'), JSON.stringify({ ok: true, results }, null, 2) + '\n');
    console.log(JSON.stringify({ ok: true, results }, null, 2));
  } catch (error) {
    console.error(JSON.stringify({ ok: false, results }, null, 2));
    throw error;
  } finally {
    await context.close();
    try { process.kill(-dev.pid, 'SIGKILL'); } catch {}
    fs.rmSync(profile, { recursive: true, force: true }); fs.rmSync(state, { recursive: true, force: true });
  }
})().catch((e) => { console.error(e); process.exit(1); });
