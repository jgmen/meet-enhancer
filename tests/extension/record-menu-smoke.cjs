const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require(process.env.REA_PLAYWRIGHT_MODULE || 'playwright-core');

const locales = [
  { lang: 'en', options: 'More options', leave: 'Leave call', unavailable: 'Recording unavailable', replacement: 'Record with Meet Enhancer', window: 'Record' },
  { lang: 'pt-BR', options: 'Mais opções', leave: 'Sair da chamada', unavailable: 'Gravação indisponível', replacement: 'Gravar com o Meet Enhancer', window: 'Gravar' },
  { lang: 'ja', options: 'その他のオプション', leave: '通話から退出', unavailable: '録画できません', replacement: 'Record with Meet Enhancer', window: 'Record' },
];

(async () => {
  const extension = path.resolve(__dirname, '../../extension');
  const shell = fs.readFileSync(path.join(__dirname, 'meet-shell-fixture.html'), 'utf8');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'meet-record-menu-'));
  const context = await chromium.launchPersistentContext(profile, {
    executablePath: process.env.CHROMIUM_EXECUTABLE || '/usr/bin/chromium',
    headless: true,
    viewport: { width: 1280, height: 900 },
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  try {
    context.setDefaultTimeout(8000);
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    await worker.evaluate(() => chrome.storage.local.set({ meetRoomServer: '' }));
    for (const locale of locales) {
      const page = await context.newPage();
      await page.route('https://meet.google.com/**', (route) => route.fulfill({
        contentType: 'text/html',
        body: shell.replace('lang="en"', `lang="${locale.lang}"`),
      }));
      await page.addInitScript((locale) => document.addEventListener('DOMContentLoaded', () => {
        const leave = document.getElementById('leave');
        leave.setAttribute('jsname', 'CQylAd');
        leave.setAttribute('aria-label', locale.leave);
        const opener = document.createElement('button');
        opener.setAttribute('jsname', 'NakZHc');
        opener.setAttribute('aria-label', locale.options);
        opener.setAttribute('aria-haspopup', 'menu');
        opener.setAttribute('aria-expanded', 'false');
        opener.textContent = locale.options;
        leave.before(opener);

        const menu = document.createElement('ul');
        menu.id = 'test-call-menu';
        menu.tabIndex = -1;
        menu.hidden = true;
        menu.setAttribute('role', 'menu');
        Object.assign(menu.style, { position: 'fixed', zIndex: '100', left: '50%', bottom: '120px', width: '320px', background: '#25282c' });
        for (const [id, glyph, name] of [['native-recording', 'radio_button_checked', locale.unavailable], ['other-disabled', 'dashboard', 'Other unavailable action']]) {
          const item = document.createElement('li');
          item.id = id;
          item.tabIndex = -1;
          item.setAttribute('role', 'menuitem');
          item.setAttribute('aria-disabled', 'true');
          const icon = document.createElement('i');
          icon.setAttribute('aria-hidden', 'true');
          icon.textContent = glyph;
          item.append(icon, name);
          menu.append(item);
        }
        document.body.append(menu);
        opener.onclick = () => {
          menu.hidden = !menu.hidden;
          opener.setAttribute('aria-expanded', String(!menu.hidden));
          if (!menu.hidden) menu.focus();
        };
      }), locale);
      await page.goto('https://meet.google.com/abc-defg-hij');
      await page.locator('#meet-support-sidebar-entry').waitFor();
      const opener = page.getByRole('button', { name: locale.options, exact: true });
      const native = page.locator('#native-recording');
      const own = page.getByRole('menuitem', { name: locale.replacement, exact: true });
      await opener.click();
      await own.waitFor();
      assert.equal(await native.isVisible(), false);
      assert.equal(await page.locator('#other-disabled').isVisible(), true);

      // A live change to the native control restores it and removes the replacement.
      await native.evaluate((item) => item.removeAttribute('aria-disabled'));
      await own.waitFor({ state: 'detached' });
      assert.equal(await native.isVisible(), true);
      await native.evaluate((item) => item.setAttribute('aria-disabled', 'true'));
      await own.waitFor();
      assert.equal(await own.count(), 1);

      if (locale.lang === 'ja') {
        await page.keyboard.press('ArrowDown');
        assert.equal(await own.evaluate((item) => document.activeElement === item), true);
        await page.keyboard.press('Enter');
      } else await own.click();
      await page.locator('#meet-enhancer-recorder').getByRole('region', { name: locale.window, exact: true }).waitFor();
      assert.equal(await opener.getAttribute('aria-expanded'), 'false');
      await page.close();
    }
    console.log('PASS: disabled item replaced in English, Portuguese and Japanese; enabled and unrelated items remain; mouse and keyboard open Record.');
  } finally {
    await context.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
