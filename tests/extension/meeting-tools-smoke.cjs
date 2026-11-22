const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require(process.env.REA_PLAYWRIGHT_MODULE || 'playwright-core');

(async () => {
  const extension = path.resolve(__dirname, '../../extension');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'meet-tools-'));
  const fixture = fs.readFileSync(path.join(__dirname, 'meet-shell-fixture.html'), 'utf8')
    .replace('lang="en"', 'lang="pt-BR"');
  const browser = await chromium.launchPersistentContext(profile, {
    executablePath: process.env.CHROMIUM_EXECUTABLE || '/usr/bin/chromium',
    headless: true,
    viewport: { width: 1280, height: 900 },
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  try {
    browser.setDefaultTimeout(10000);
    const worker = browser.serviceWorkers()[0] || await browser.waitForEvent('serviceworker');
    await worker.evaluate(() => chrome.storage.local.set({ meetRoomServer: '' }));
    await browser.route('https://meet.google.com/**', (route) => route.fulfill({
      contentType: 'text/html',
      headers: { 'Content-Security-Policy': "require-trusted-types-for 'script'" },
      body: fixture,
    }));
    const page = await browser.newPage();
    await page.goto('https://meet.google.com/abc-defg-hij');
    await page.locator('#meet-support-sidebar-entry').waitFor();
    const tools = page.locator('div[data-panel-id="10"]');
    const nav = page.locator('button[data-panel-id="10"]');
    const record = tools.getByRole('button', { name: /Gravar com o Meet Enhancer/ });
    const disclosure = tools.getByRole('button', { name: 'Ferramentas do Meet' });
    const native = tools.locator('.native-tools-body');

    await nav.click();
    await record.waitFor();
    await tools.getByRole('button', { name: 'Close', exact: true }).waitFor();
    assert.equal(await disclosure.getAttribute('aria-expanded'), 'false');
    assert.equal(await native.isVisible(), false);
    assert.ok(await record.evaluate((button) => {
      const host = button.getRootNode().host;
      return host.previousElementSibling.querySelector('h2') && host.nextElementSibling.matches('.native-tools-body');
    }));

    await disclosure.press('Space');
    await native.waitFor();
    assert.equal(await disclosure.getAttribute('aria-expanded'), 'true');
    assert.equal(await native.getByRole('button', { name: 'Record', exact: true }).isDisabled(), true);
    await native.getByRole('tab', { name: 'Add-ons' }).click();
    const addons = native.getByRole('tabpanel', { name: 'Add-ons' });
    await addons.waitFor();
    await disclosure.click();
    await native.waitFor({ state: 'hidden' });
    await disclosure.click();
    await addons.waitFor();

    await native.getByRole('tab', { name: 'Tools' }).click();
    await disclosure.click();
    const opened = await worker.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ url: 'https://meet.google.com/*' });
      const [{ result }] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: async () => (await globalThis.MeetMap.open('timer')).dataset.panelId,
      });
      return result;
    });
    assert.equal(opened, '43');
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await native.getByRole('button', { name: 'Timer', exact: true }).waitFor();

    const pressesBeforeRecording = await page.evaluate(() => window.__presses.length);
    await record.click();
    await tools.waitFor({ state: 'hidden' });
    const recorder = page.locator('#meet-enhancer-recorder').getByRole('region', { name: 'Record', exact: true });
    await recorder.waitFor();
    assert.equal(await page.evaluate(() => window.__presses.length), pressesBeforeRecording);
    await worker.evaluate(() => chrome.storage.local.set({ meetLightTheme: true }));
    await page.locator('html[data-meet-theme="light"]').waitFor();
    const start = recorder.getByRole('button', { name: 'Start recording', exact: true });
    assert.deepEqual(await start.evaluate((button) => ({
      background: getComputedStyle(button).backgroundColor,
      label: getComputedStyle(button).color,
      icon: getComputedStyle(button.querySelector('svg')).color,
    })), { background: 'rgb(11, 87, 208)', label: 'rgb(255, 255, 255)', icon: 'rgb(255, 255, 255)' });
    const title = recorder.getByRole('button', { name: 'Window options', exact: true });
    assert.equal(await title.innerText(), 'Record');
    assert.equal(await title.locator('svg').count(), 0);
    await title.press('Enter');
    const layoutMenu = recorder.getByRole('menu', { name: 'Window options' });
    await layoutMenu.waitFor();
    await layoutMenu.getByRole('menuitemradio', { name: 'Right side' }).press('Escape');
    await layoutMenu.waitFor({ state: 'hidden' });
    await recorder.getByRole('button', { name: 'Close window' }).click();
    await recorder.waitFor({ state: 'hidden' });

    // On reopen, Meet can reuse the first element with the native body's tag.
    await nav.evaluate((button) => button.addEventListener('click', () => {
      const panel = document.querySelector('div[data-panel-id="10"]');
      const body = panel.querySelector('.native-tools-body');
      const nextBody = [...panel.children].slice(1).find((child) => child.localName === body.localName);
      if (!nextBody || nextBody === body) return;
      for (const attr of [...nextBody.attributes]) nextBody.removeAttribute(attr.name);
      nextBody.className = body.className;
      nextBody.replaceChildren(...body.childNodes);
      body.remove();
    }, { once: true }));
    await nav.click();
    await record.waitFor();
    await native.getByRole('button', { name: 'Timer', exact: true }).waitFor();
    assert.equal(await native.evaluate((body) => body.shadowRoot === null), true);

    // Meet can replace the panel and place the tabs and contents in separate wrappers.
    await tools.evaluate((panel) => {
      const replacement = panel.cloneNode(true);
      replacement.querySelector('#meet-enhancer-record-tool').remove();
      const header = replacement.querySelector('h2').parentElement;
      const tabs = replacement.querySelector('[role="tablist"]');
      const wrapper = document.createElement('div');
      header.before(wrapper);
      wrapper.append(header, tabs);
      panel.replaceWith(replacement);
    });
    await record.waitFor();
    assert.equal(await tools.locator('#meet-enhancer-record-tool').count(), 1);
    assert.equal(await disclosure.getAttribute('aria-expanded'), 'true');
    await disclosure.click();
    await native.waitFor({ state: 'hidden' });
    await tools.locator('[role="tablist"]').waitFor({ state: 'hidden' });

    console.log('PASS: branded recorder first, keyboard disclosure, native Tools/Add-ons and Timer, recorder close and tools reopen, remount');
  } finally {
    await browser.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
