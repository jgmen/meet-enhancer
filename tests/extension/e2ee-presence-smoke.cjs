const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require(process.env.REA_PLAYWRIGHT_MODULE || 'playwright-core');

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE || '/usr/bin/chromium', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 640, height: 600 } });
    await page.clock.install();
    await page.setContent(`<!doctype html><html lang="pt-BR"><body>
      <button jsname="CQylAd">Sair da chamada</button><button jsname="ocqpFe">2</button>
      <button jsname="hNGZQc" aria-label="Compartilhar tela">Compartilhar tela</button>
      <button aria-label="Parar apresentação" hidden>Parar apresentação</button>
      <button aria-label="Presenter (Presenting)" hidden>Presenting</button>
    </body></html>`);
    await page.evaluate(() => {
      const noop = () => {};
      const connection = { status: 'open', peers: new Set(['peer']), on: () => noop };
      const video = { active: true, senders: 1, blocked: 0 };
      let mode = 'full';
      window.presence = { connection, video };
      window.MeetRoom = { current: () => ({ connection, meeting: 'test-call' }), meetingFromUrl: () => 'test-call', onState: () => noop, onConnection: () => noop };
      window.MeetMode = {
        follow: () => noop, trackCall: noop, get: async () => mode, setForCall: async (value) => { mode = value; },
      };
      window.MeetE2ee = {
        onKeys: () => noop, keys: () => ({ connected: connection.status === 'open', peers: connection.peers.size }),
        status: async () => ({ hooked: true, active: true, senders: 1, workerReady: true, sendKey: true, video: { ...video } }),
      };
    });
    for (const file of ['meet-map.js', 'room-ui.js', 'meet-call-mode.js', 'meet-full-offer.js', 'meet-secure-chip.js', 'meet-e2ee-ui.js']) {
      await page.addScriptTag({ path: path.resolve(__dirname, '../../extension', file) });
    }
    await page.evaluate(() => {
      const roomUI = MeetRoomUI.start();
      presence.notify = roomUI.notify;
      MeetE2eeUI.start({
        ui: { create({ content }) {
          content.id = 'test-encryption';
          document.body.append(content);
          return { body: content, destroy: () => content.remove() };
        } },
        recorder: { addTool: () => ({ remove() {}, setSubtitle() {} }) },
        chat: { status: () => ({ on: true, opened: 0 }), onChange: () => () => {} },
        notify: roomUI.notify,
      });
    });
    const badge = page.locator('[jsname="ocqpFe"]');
    const share = page.locator('[jsname="hNGZQc"]');
    const stop = page.locator('[aria-label="Parar apresentação"]');
    const presenter = page.locator('[aria-label="Presenter (Presenting)"]');
    const panel = page.locator('#test-encryption');
    const alert = panel.getByRole('alert');
    const toast = page.locator('#meet-enhancer-room-notices [data-notice]');
    const settle = () => page.clock.runFor(6500);
    const assertQuiet = async () => {
      assert.equal(await alert.isVisible(), false);
      assert.equal(await toast.count(), 0);
    };

    await settle();
    await assertQuiet();
    // The native badge includes the presentation. Several controls can refer to that same share.
    await badge.evaluate((el) => { el.textContent = '3'; });
    await share.evaluate((el) => el.setAttribute('aria-haspopup', 'menu'));
    await stop.evaluate((el) => { el.hidden = false; });
    await settle();
    assert.equal(await page.evaluate(() => MeetMap.callPeopleCount()), 2);
    await assertQuiet();

    // The viewer's presenter chip alone is enough when the toolbar is unavailable.
    await share.evaluate((el) => { el.hidden = true; });
    await stop.evaluate((el) => { el.hidden = true; });
    await presenter.evaluate((el) => { el.hidden = false; });
    await settle();
    await assertQuiet();

    await badge.evaluate((el) => { el.textContent = '4'; });
    await page.clock.runFor(2000);
    await assertQuiet();
    await settle();
    assert.match(await alert.innerText(), /conexão de 1 pessoa/);
    assert.match(await toast.innerText(), /conexão de 1 pessoa/);
    const actionsFit = await toast.evaluate((card) => {
      const box = card.getBoundingClientRect();
      return [...card.querySelectorAll('button')].every((button) => {
        const bounds = button.getBoundingClientRect();
        return bounds.right <= box.right && bounds.bottom <= box.bottom && button.scrollHeight <= button.clientHeight;
      });
    });
    assert.ok(actionsFit);
    assert.equal(await page.evaluate(() => MeetMode.get()), 'full');

    // A late room join removes both the panel warning and the still-active toast.
    await page.evaluate(() => presence.connection.peers.add('late-peer'));
    await page.clock.runFor(2000);
    await assertQuiet();
    await page.evaluate(() => { presence.connection.status = 'reconnecting'; });
    await settle();
    await assertQuiet();
    assert.match(await panel.getByRole('status').innerText(), /Conectando à sala/);

    // The share stops while the reconnect completes and one participant remains unconfirmed.
    await presenter.evaluate((el) => { el.hidden = true; });
    await badge.evaluate((el) => { el.textContent = '3'; });
    await page.evaluate(() => { presence.connection.status = 'open'; presence.connection.peers.delete('late-peer'); });
    await settle();
    assert.match(await alert.innerText(), /conexão de 1 pessoa/);
    await toast.getByRole('button', { name: 'Desativar proteção adicional da chamada' }).evaluate((button) => button.click());
    assert.equal(await page.evaluate(() => MeetMode.get()), 'auto');
    await page.clock.runFor(2000);
    await assertQuiet();
    assert.equal(await panel.getByText('Criptografia do Canvas ativada').isVisible(), true);
    assert.equal(await panel.getByText('Áudio e vídeo sem proteção adicional').isVisible(), true);
    assert.equal(await panel.getByRole('radiogroup').count(), 0);
    assert.equal(await panel.locator('[data-protection="limited"]').count(), 1);
    await panel.getByRole('button', { name: 'Ativar criptografia de ponta a ponta' }).click();
    await page.clock.runFor(2000);
    assert.equal(await page.evaluate(() => MeetMode.get()), 'full');
    assert.equal(await panel.locator('[data-protection="pending"]').count(), 1);
    await page.evaluate(() => { presence.video.blocked = 1; });
    await page.clock.runFor(2000);
    assert.equal(await panel.getByRole('button', { name: 'Recarregar e entrar de novo' }).isVisible(), true);
    assert.equal(await panel.getByText('Áudio, vídeo e chat protegidos').count(), 0);

    await page.evaluate(() => {
      presence.notify('Confirmação de criptografia', {
        label: 'Aceitar', dismiss: 'Recusar', run() { presence.accepted = true; }, onDismiss() { presence.rejected = true; },
      });
      presence.notify('Outro aviso');
    });
    assert.equal(await toast.count(), 2);
    await toast.getByRole('button', { name: 'Aceitar' }).evaluate((button) => button.click());
    assert.equal(await page.evaluate(() => presence.accepted), undefined);
    await toast.getByRole('button', { name: 'Recusar' }).click();
    assert.equal(await page.evaluate(() => presence.rejected), true);
    assert.equal(await toast.innerText(), 'Outro aviso');
    await page.evaluate(() => {
      presence.notify('Confirmação de criptografia', {
        label: 'Aceitar', run() { presence.accepted = true; }, onDismiss() {},
      });
    });
    await toast.getByRole('button', { name: 'Aceitar' }).press('Enter');
    assert.equal(await page.evaluate(() => presence.accepted), true);
    console.log('Encryption presence smoke passed');
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
