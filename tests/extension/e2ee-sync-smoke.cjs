const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const { chromium } = require(process.env.REA_PLAYWRIGHT_MODULE || 'playwright-core');
const { WebSocketServer } = require('../../server/node_modules/ws');

const extension = path.resolve(__dirname, '../../extension');
const agreementMeeting = 'mno-pqrs-tuv';
const fixture = fs.readFileSync(path.join(__dirname, 'sidebar-fixture.html'), 'utf8')
  .replace('aria-label="Participants">1', 'aria-label="Participants">3')
  .replace('<header>', '<script>window.mediaAtLoad = window.__meetEnhancerE2ee.status();</script><header>')
  .replace('</main>', '</main><textarea hidden jsname="YPqjbf" placeholder="Send a message"></textarea>')
  .replace('</html>', `<script>
    if (location.pathname === '/${agreementMeeting}') {
      document.querySelector('[jsname="ocqpFe"]').textContent = '2';
      addEventListener('message', ({ data }) => {
        if (data?.__meetEnhancerE2ee === 'media' && data.active) window.fullStartedAt ??= Date.now();
      });
    }
    if (location.search === '?lobby') {
      const leave = document.getElementById('leave');
      leave.hidden = true;
      const lobby = document.createElement('section');
      lobby.id = 'test-lobby';
      lobby.style.cssText = 'position:relative;z-index:1;width:max-content;margin:0 auto';
      lobby.innerHTML = '<h1>Pronto para participar?</h1><button>Participar agora</button>';
      lobby.querySelector('button').onclick = () => { lobby.remove(); leave.hidden = false; };
      document.body.append(lobby);
    }
  </script></html>`);
const meeting = 'abc-defg-hij';
const otherMeeting = 'klm-nopq-rst';
const rooms = new Map();
const browsers = [];

function connect(meeting, peer, ws) {
  if (!rooms.has(meeting)) rooms.set(meeting, new Map());
  const clients = rooms.get(meeting);
  const send = (socket, message) => socket.send(JSON.stringify(message));
  ws.on('message', (data) => {
    const raw = data.toString();
    if (raw === 'ping') return ws.send('pong');
    const frame = JSON.parse(raw);
    if (frame.type !== 'msg') return;
    for (const [id, client] of clients) {
      if (id !== peer.participantId && (!frame.to || frame.to === id)) {
        send(client.ws, { ...frame, from: peer.participantId });
      }
    }
  });
  ws.on('close', () => {
    if (clients.get(peer.participantId)?.ws !== ws) return;
    clients.delete(peer.participantId);
    for (const client of clients.values()) send(client.ws, { type: 'peer-left', peer });
  });
  send(ws, { type: 'welcome', self: peer, peers: [...clients.values()].map((client) => client.peer), meeting });
  for (const client of clients.values()) send(client.ws, { type: 'peer-joined', peer });
  clients.set(peer.participantId, { ws, peer });
}

async function open(server, participantId, { portuguese = false, checkFactoryDefault = false } = {}) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'meet-full-sync-'));
  const browser = await chromium.launchPersistentContext(profile, {
    executablePath: process.env.CHROMIUM_EXECUTABLE || '/usr/bin/chromium',
    headless: true,
    viewport: { width: 1280, height: 800 },
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`, '--disable-features=LocalNetworkAccessChecks'],
  });
  browsers.push({ browser, profile });
  browser.setDefaultTimeout(8000);
  const body = portuguese ? fixture.replace('lang="en"', 'lang="pt-BR"') : fixture;
  await browser.route('https://meet.google.com/**', (route) => route.fulfill({ contentType: 'text/html', body }));
  const worker = browser.serviceWorkers()[0] || await browser.waitForEvent('serviceworker');
  if (checkFactoryDefault) {
    const settings = await browser.newPage();
    try {
      await settings.goto(new URL('settings.html', worker.url()).href);
      const radio = settings.locator('input[name="mode"]:checked');
      assert.equal(await radio.getAttribute('value'), 'auto');
      await settings.waitForFunction(async () => (await chrome.storage.local.get('meetMode')).meetMode === 'auto');
      const keys = ['meetE2eeAudio', 'meetE2eeVideo', 'meetE2eeChat'];
      const flags = await worker.evaluate((keys) => chrome.storage.local.get(keys), keys);
      assert.deepEqual(keys.map((key) => flags[key]), [false, false, false]);
    } finally { await settings.close(); }
  }
  await worker.evaluate(async ({ server, meetings, participantId }) => {
    const credential = { participantId, token: participantId, role: 'member' };
    const credentials = Object.fromEntries(meetings.map((meeting) => [`meetRoom:${server}|${meeting}`, credential]));
    await chrome.storage.local.set({ meetRoomServer: server, ...credentials });
  }, { server, meetings: [meeting, otherMeeting, agreementMeeting], participantId });
  const page = browser.pages()[0];
  await page.goto(`https://meet.google.com/${meeting}`);
  const state = () => worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ url: 'https://meet.google.com/*' });
    const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: async () => {
      const room = globalThis.MeetRoom?.current();
      return {
        status: room?.connection?.status, keys: globalThis.MeetE2ee?.keys().peers,
        preference: (await chrome.storage.local.get('meetMode')).meetMode, mode: await globalThis.MeetMode?.get(),
      };
    } });
    return result;
  });
  const confirmation = page.locator('#meet-enhancer-secure-call')
    .getByRole('status').filter({ hasText: portuguese ? 'Chamada segura com criptografia' : 'Call secured with encryption' });
  const panel = page.locator('#meet-enhancer-e2ee');
  async function select(mode) {
    if (!await panel.isVisible()) {
      await page.locator('#tools').click();
      await page.getByRole('button', { name: portuguese ? /^Criptografia/ : /^Encryption/ }).click();
    }
    const label = mode === 'full'
      ? (portuguese ? 'Ativar criptografia de ponta a ponta' : 'Enable end-to-end encryption')
      : (portuguese ? 'Desativar proteção adicional da chamada' : 'Turn off extra call protection');
    await panel.getByRole('button', { name: label }).click();
  }
  async function checkProtection(full) {
    await page.waitForFunction((full) => {
      const status = window.__meetEnhancerE2ee?.status();
      return status?.active === full && status.video?.active === full;
    }, full);
    const chatLabel = full ? (portuguese ? 'Mensagem criptografada' : 'Encrypted message') : 'Send a message';
    await page.locator(`textarea[placeholder="${chatLabel}"]`).waitFor({ state: 'attached' });
  }
  async function setDefault(mode) {
    const settings = await browser.newPage();
    try {
      await settings.goto(new URL('settings.html', worker.url()).href);
      await settings.locator(`input[name="mode"][value="${mode}"]`).check();
      await settings.waitForFunction(async (mode) => (await chrome.storage.local.get('meetMode')).meetMode === mode, mode);
      await settings.reload();
      await settings.locator(`input[name="mode"][value="${mode}"]:checked`).waitFor();
    } finally {
      await settings.close();
    }
  }
  return { page, state, confirmation, panel, select, checkProtection, setDefault };
}

(async () => {
  const relay = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  try {
    await once(relay, 'listening');
    relay.on('connection', (socket, request) => {
      const protocol = request.headers['sec-websocket-protocol'].split(/,\s*/).find((value) => value.startsWith('auth.'));
      const participantId = protocol.slice('auth.'.length);
      const call = request.url.split('/')[2];
      connect(call, { participantId, role: 'member', connectionId: participantId }, socket);
    });
    const server = `http://127.0.0.1:${relay.address().port}`;
    const a = await open(server, 'participant-a', { checkFactoryDefault: true });
    const b = await open(server, 'participant-b');
    const c = await open(server, 'participant-c', { portuguese: true });
    const deadline = Date.now() + 8000;
    const states = () => Promise.all([a.state(), b.state(), c.state()]);
    let roomStates = await states();
    while (Date.now() < deadline && roomStates.some((state) => state.keys !== 2)) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      roomStates = await states();
    }
    assert.deepEqual(roomStates.map((state) => state.keys), [2, 2, 2], JSON.stringify(roomStates));
    assert.deepEqual(roomStates.map((state) => state.mode), ['auto', 'auto', 'auto']);
    assert.equal(await b.confirmation.count(), 0);

    await a.select('full');
    await Promise.all([a.confirmation.waitFor(), b.confirmation.waitFor(), c.confirmation.waitFor()]);
    const opening = await c.confirmation.evaluate((pill) => ({
      duration: pill.getAnimations()[0].effect.getTiming().duration,
      lock: pill.querySelector('.shackle').getAnimations()[0].effect.getKeyframes().map(({ transform }) => transform),
    }));
    assert.deepEqual(opening, { duration: 833, lock: ['rotate(35deg)', 'rotate(0deg)'] });
    assert.equal(await b.panel.isVisible(), false);
    await a.panel.getByText('Audio, video and chat protected', { exact: true }).waitFor();
    assert.equal(await a.panel.locator('[data-protection="protected"]').count(), 2);
    const securityCode = a.panel.locator('.code-value');
    await securityCode.waitFor();
    assert.match(await securityCode.innerText(), /^\d{3} \d{3}$/);
    await Promise.all([a.checkProtection(true), b.checkProtection(true), c.checkProtection(true)]);
    roomStates = await states();
    assert.deepEqual(roomStates.map((state) => state.mode), ['full', 'full', 'full']);
    assert.deepEqual(roomStates.map((state) => state.preference), ['auto', 'auto', 'auto']);

    await b.page.reload();
    assert.equal(await b.page.evaluate(() => window.mediaAtLoad.active), true);
    await b.checkProtection(true);
    await b.select('auto');
    await b.checkProtection(false);
    await b.page.reload();
    await b.checkProtection(false);
    assert.equal((await b.state()).mode, 'auto');
    await c.checkProtection(true);

    // Leaving clears the temporary mode, even when Meet keeps the same URL.
    await c.page.locator('#leave').evaluate((button) => { button.click(); button.hidden = true; });
    await c.checkProtection(false);
    assert.equal((await c.state()).mode, 'auto');
    await c.page.locator('#leave').evaluate((button) => { button.hidden = false; });
    await c.checkProtection(true);

    await c.page.goto(`https://meet.google.com/${otherMeeting}`);
    assert.equal(await c.page.evaluate(() => window.mediaAtLoad.active), false);
    await c.checkProtection(false);
    assert.equal((await c.state()).mode, 'auto');

    const lobby = c.page.locator('#test-lobby');
    const checkbox = lobby.getByRole('checkbox', { name: 'Desativar o Meet Enhancer nesta reunião' });
    const toggle = () => Promise.all([c.page.waitForEvent('load'), checkbox.press('Space')]);
    await c.page.goto(`https://meet.google.com/${otherMeeting}?lobby`);
    await checkbox.waitFor();
    assert.equal(await lobby.getByRole('checkbox').count(), 1);
    assert.equal(await lobby.getByRole('radiogroup').count(), 0);
    assert.equal(await checkbox.isChecked(), false);

    await toggle();
    assert.equal(await checkbox.isChecked(), true);
    assert.equal((await c.state()).mode, 'off');
    assert.equal(await c.page.evaluate(() => window.mediaAtLoad.armed), false);
    assert.equal((await c.state()).preference, 'auto');
    await c.page.reload();
    assert.equal(await checkbox.isChecked(), true);

    await c.setDefault('full');
    assert.equal((await c.state()).preference, 'full');
    assert.equal(await checkbox.isChecked(), true);
    await toggle();
    assert.equal(await checkbox.isChecked(), false);
    assert.equal(await c.page.evaluate(() => window.mediaAtLoad.active), true);
    await c.page.emulateMedia({ reducedMotion: 'reduce' });
    await c.page.locator('[jsname="ocqpFe"]').evaluate((badge) => { badge.textContent = '1'; });
    await lobby.getByRole('button', { name: 'Participar agora' }).click();
    await checkbox.waitFor({ state: 'detached' });
    await c.checkProtection(true);
    await c.confirmation.waitFor();
    assert.equal(await c.confirmation.evaluate((pill) => pill.getAnimations({ subtree: true }).length), 0);
    await c.confirmation.waitFor({ state: 'detached' });

    await c.page.locator('[jsname="ocqpFe"]').evaluate((badge) => { badge.textContent = '2'; });
    await b.page.goto(`https://meet.google.com/${otherMeeting}`);
    await b.page.locator('[jsname="ocqpFe"]').evaluate((badge) => { badge.textContent = '2'; });
    await b.confirmation.waitFor();
    await b.checkProtection(true);
    assert.equal((await b.state()).preference, 'auto');
    console.log('Full mode stays local to the meeting, and the prejoin checkbox leaves the default intact');

    const agreementUrl = `https://meet.google.com/${agreementMeeting}`;
    await Promise.all([a.page.goto(agreementUrl), b.page.goto(agreementUrl)]);
    const buttons = [a, b].map(({ page }) => page.getByRole('button', { name: 'Agree', exact: true }));
    await Promise.all(buttons.map((button) => button.waitFor({ timeout: 40000 })));
    await buttons[0].click();
    await a.page.getByText('Waiting for the other person to agree.', { exact: true }).waitFor();
    assert.deepEqual((await Promise.all([a.state(), b.state()])).map((state) => state.mode), ['auto', 'auto']);
    await buttons[1].click();
    await Promise.all([a.checkProtection(true), b.checkProtection(true)]);
    await Promise.all([a.confirmation.waitFor(), b.confirmation.waitFor()]);
    const [startedA, startedB] = await Promise.all([a, b].map(({ page }) => page.evaluate(() => window.fullStartedAt)));
    assert.ok(Number.isFinite(startedA) && Number.isFinite(startedB) && Math.abs(startedA - startedB) < 250);
    assert.deepEqual((await Promise.all([a.state(), b.state()])).map((state) => state.preference), ['auto', 'auto']);
    console.log(`Both participants agreed and switched to Full ${Math.abs(startedA - startedB)} ms apart`);
  } finally {
    for (const { browser, profile } of browsers) {
      await browser.close();
      fs.rmSync(profile, { recursive: true, force: true });
    }
    relay.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
