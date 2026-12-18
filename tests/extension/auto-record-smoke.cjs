// Recording that starts by itself (extension/meet-auto-record.js) and its settings, on a Meet-like page
// with synthetic audio. Screenshots go to artifacts/extension/.
//   REA_PLAYWRIGHT_MODULE=... node tests/extension/auto-record-smoke.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { chromium } = require(process.env.REA_PLAYWRIGHT_MODULE || 'playwright-core');

const extension = path.resolve(__dirname, '../../extension'), artifacts = path.resolve(__dirname, '../../artifacts/extension');
const URL_ = 'https://meet.google.com/abc-defg-hij';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pass = (name) => console.log(`PASS ${name}`);

// Runs in the page: a call with one remote audio track and a microphone, and Chrome's tab dialog replaced.
function fakeCall() {
  const ctx = new AudioContext(), out = ctx.createMediaStreamDestination(), tone = ctx.createOscillator();
  tone.connect(out); tone.start();
  const track = () => out.stream.getAudioTracks()[0];
  window.__meetEnhancerAudioGraph ??= {};
  window.__meetEnhancerMedia = {
    receivers: () => (window.__left ? [] : [{ object: { getSynchronizationSources: () => [], getContributingSources: () => [] }, track: track() }]),
    senders: () => [{ track: track() }],
  };
  window.__dialogs = [];
  navigator.mediaDevices.__meetEnhancerHook = { original: async () => {
    window.__dialogs.push(navigator.userActivation.isActive);
    const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 360;
    const g = canvas.getContext('2d'); setInterval(() => { g.fillStyle = `hsl(${Date.now() / 20 % 360} 60% 50%)`; g.fillRect(0, 0, 640, 360); }, 100);
    return new MediaStream([canvas.captureStream(10).getVideoTracks()[0], track().clone()]);
  } };
}

// One browser per scenario, all at the same time: the settings are per browser.
async function scenario(run) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'meet-auto-record-'));
  const browser = await chromium.launchPersistentContext(path.join(directory, 'profile'), {
    executablePath: process.env.CHROMIUM_EXECUTABLE || '/usr/bin/chromium', viewport: { width: 1200, height: 800 },
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  try {
    browser.setDefaultTimeout(10000);
    const worker = browser.serviceWorkers()[0] || await browser.waitForEvent('serviceworker');
    const set = (values) => worker.evaluate((v) => chrome.storage.local.set(v), values);
    const inMeet = (func) => worker.evaluate(async (code) => {
      const [tab] = await chrome.tabs.query({ url: 'https://meet.google.com/*' });
      const run = { picker: () => { globalThis.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('picked', { create: true }); } }[code];
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: run });
    }, func);
    await set({ meetRoomServer: '' });
    const fixture = fs.readFileSync(path.join(__dirname, 'sidebar-fixture.html'), 'utf8');
    await browser.route('https://meet.google.com/**', (route) => route.fulfill({ contentType: 'text/html', body: fixture }));
    async function meeting() {
      const page = await browser.newPage();
      page.on('pageerror', (error) => console.error('page error', error.message));
      await page.goto(URL_);
      await page.locator('#meet-support-sidebar-entry').waitFor({ state: 'attached' });
      await page.evaluate(fakeCall);
      const state = () => page.evaluate(() => window.__meetEnhancerRecorder?.status() ?? { state: 'idle' });
      return {
        page, state,
        people: (n) => page.evaluate((count) => { document.querySelector('[jsname="ocqpFe"]').textContent = count; }, String(n)),
        inCall: (on) => page.evaluate((v) => { window.__left = !v; document.querySelector('button[aria-label="Leave call"]').style.display = v ? '' : 'none'; }, on),
        dialogs: () => page.evaluate(() => window.__dialogs),
        notice: page.locator('#meet-enhancer-room-notices .card'),
        async until(wanted) { for (let i = 0; i < 60; i++) { if ((await state()).state === wanted) return; await sleep(200); } assert.fail(`never ${wanted}`); },
      };
    }
    await run({ browser, worker, set, inMeet, meeting });
  } finally {
    await browser.close().catch(() => {});
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

async function settingsPage({ browser, worker, set, meeting }) {
  const settings = await browser.newPage();
  await settings.goto(`chrome-extension://${new URL(worker.url()).host}/options.html`);
  const toggle = settings.locator('#auto-record'), kind = (value) => settings.locator(`input[name="auto-record-kind"][value="${value}"]`);
  const stored = () => worker.evaluate(() => chrome.storage.local.get(['meetAutoRecord', 'meetAutoRecordKind']));
  assert.equal(await toggle.isChecked(), false);
  assert.ok(await kind('audio').isChecked() && await kind('audio').isDisabled());
  pass('off by default, with the choice disabled');

  const call = await meeting();
  await call.people(2); await sleep(3500);
  assert.equal((await call.state()).state, 'idle');
  await toggle.check();
  await settings.getByText('Saved', { exact: true }).waitFor();
  assert.deepEqual(await stored(), { meetAutoRecord: true });
  assert.equal(await kind('audio').isDisabled(), false);
  await sleep(3500);
  assert.equal((await call.state()).state, 'idle');
  assert.equal(await call.notice.count(), 0);
  await call.page.close();
  pass('off does nothing; turning it on mid-call waits for the next call');

  await kind('video').check();
  await settings.waitForFunction(() => chrome.storage.local.get('meetAutoRecordKind').then((v) => v.meetAutoRecordKind === 'video'));
  await set({ meetMode: 'off', meetUiLanguage: 'pt-BR' });
  await settings.locator('#auto-record-off').waitFor();
  assert.ok(await toggle.isDisabled() && await kind('video').isDisabled());
  await set({ meetMode: 'auto' });
  await settings.reload();
  await settings.getByText('Começar a gravar').waitFor();
  assert.ok(await kind('video').isChecked());
  await settings.screenshot({ path: path.join(artifacts, 'auto-record-settings.png') });
  pass('the choice is kept; Meet Enhancer off disables it; Portuguese texts');
}

async function audio({ set, inMeet, meeting }) {
  await set({ meetAutoRecord: true });
  const call = await meeting();
  await call.people(1); await sleep(3500);
  assert.equal((await call.state()).state, 'idle');
  pass('audio: alone in the call, waits');
  await call.people(2);
  await call.until('recording');
  const status = await call.state();
  assert.equal(status.audioProvider, 'streams'); assert.equal(status.video, false);
  assert.deepEqual(await call.dialogs(), []);
  await call.notice.getByText('Recording this meeting (audio only)').waitFor();
  await call.page.screenshot({ path: path.join(artifacts, 'auto-record-audio.png') });
  pass('audio: someone joins and it starts with no dialog, and says so');
  await call.notice.getByRole('button', { name: 'Stop recording' }).click();
  await call.until('idle');
  await call.notice.getByText('Recording saved in this browser').waitFor();
  await call.people(1); await sleep(1000); await call.people(3); await sleep(3500);
  assert.equal((await call.state()).state, 'idle');
  pass('audio: stopped by hand, does not start again in the same call');
  await call.inCall(false); await sleep(6000); await call.inCall(true);
  await call.until('recording');
  pass('audio: leaving and joining again is a new call');
  const { folder } = await call.state();
  await call.inCall(false);
  await call.until('idle');
  await sleep(400);
  await call.page.screenshot({ path: path.join(artifacts, 'auto-record-saved.png') });
  await inMeet('picker');
  await call.notice.getByRole('button', { name: 'Save to a folder…' }).click();
  await call.notice.getByText('Saved in the folder').waitFor();
  const files = await call.page.evaluate(async (name) => {
    const dir = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('picked')).getDirectoryHandle(name);
    const sizes = {}; for await (const [file, handle] of dir.entries()) sizes[file] = (await handle.getFile()).size; return sizes;
  }, folder);
  assert.ok(Object.entries(files).some(([name, size]) => name.startsWith('You (microphone)') && size > 500), JSON.stringify(files));
  pass(`audio: leaving ends it, and the notice saves the files after the call (${Object.keys(files).join(', ')})`);
}

async function video({ set, meeting }) {
  await set({ meetAutoRecord: true, meetAutoRecordKind: 'video' });
  let call = await meeting();
  await call.people(2);
  await call.notice.getByText('Record this meeting?').waitFor();
  assert.deepEqual(await call.dialogs(), []);
  await sleep(800);
  const apart = await call.page.evaluate(() => {
    const [notice, editor] = ['meet-enhancer-room-notices', 'meet-enhancer-page-edit-invites'].map((id) => document.getElementById(id)?.shadowRoot.querySelector('.stack').getBoundingClientRect());
    return editor?.height > 0 && notice.bottom <= editor.top;
  });
  await call.page.screenshot({ path: path.join(artifacts, 'auto-record-video.png') });
  assert.ok(apart, 'the notice is above the page editor card');
  await call.notice.getByRole('button', { name: 'Record', exact: true }).click();
  await call.until('recording');
  const status = await call.state();
  assert.equal(status.audioProvider, 'host'); assert.equal(status.video, true);
  assert.deepEqual(await call.dialogs(), [true]);
  assert.equal(await call.notice.count(), 0);
  pass('video: asks, and one click opens the tab dialog inside the click');
  await call.page.close();
  call = await meeting();
  await call.people(2);
  await call.notice.getByRole('button', { name: 'Not now' }).click();
  await sleep(3500);
  assert.equal(await call.notice.count(), 0);
  assert.equal((await call.state()).state, 'idle');
  pass('video: "Not now" is respected for the whole call');
}

(async () => {
  fs.mkdirSync(artifacts, { recursive: true });
  const ended = await Promise.allSettled([settingsPage, audio, video].map(scenario));
  for (const { reason } of ended) if (reason) console.error('FAIL', reason);
  process.exit(ended.some(({ status }) => status === 'rejected') ? 1 : 0);
})();
