// Native tile replacement/duplication while Canvas occupies the meeting stage.
const path = require('node:path'), assert = require('node:assert/strict');
const { chromium } = require(process.env.REA_PLAYWRIGHT_MODULE || 'playwright-core');

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE || '/usr/bin/chromium', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    await page.route('http://localhost/**', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
    await page.goto('http://localhost/');
    await page.setContent(`<style>
      main{position:absolute;inset:64px 16px 100px;display:flex;gap:12px}
      .owner{width:240px;height:180px;flex-shrink:0}.tile{width:100%;height:100%}
      .hidden{visibility:hidden}
      </style><main>
      <div class="owner" data-participant-id="teacher" data-tile-media-id="camera"><div id="teacher" class="tile" data-layout="roi-crop"><video></video>Jessica</div></div>
      <div class="owner" data-participant-id="student" data-tile-media-id="camera"><div id="student" class="tile" data-layout="roi-crop">Joao</div></div>
      <div class="owner" data-participant-id="teacher" data-tile-media-id="camera"><div id="duplicate" class="tile" data-layout="roi-crop"><video></video>Jessica</div></div>
      <div class="owner hidden" data-participant-id="hidden" data-tile-media-id="camera"><div id="hidden" class="tile" data-layout="roi-crop">Hidden</div></div>
      </main>`);
    for (const file of ['meet-map.js', 'layout.js', 'presentation-layout.js']) {
      await page.addScriptTag({ path: path.resolve(__dirname, '../../extension', file) });
    }
    await page.evaluate(() => { window.presentation = MeetSupportPresentation.create(); });
    const sync = () => page.evaluate(() => {
      const state = presentation.sync({ width: innerWidth, height: innerHeight });
      return state?.elements.map(e => e.id) || [];
    });
    const visible = id => page.locator(`#${id}`).isVisible();
    assert.deepEqual(await sync(), ['teacher', 'student'], 'one tile per participant media');
    assert.equal(await visible('duplicate'), false, 'duplicate camera is suppressed');
    assert.equal(await visible('hidden'), false, 'native hidden ancestor stays hidden');
    assert.deepEqual(await sync(), ['teacher', 'student'], 'repeat sync keeps the same selection');

    // A live node becomes hidden and its replacement was already in the DOM.
    await page.locator('#teacher').evaluate(e => { e.parentElement.style.visibility = 'hidden'; });
    assert.deepEqual(await sync(), ['student', 'duplicate'], 'hidden record gives way to its replacement');
    assert.equal(await visible('teacher'), false);
    assert.equal(await visible('duplicate'), true);
    await page.locator('#duplicate').evaluate(e => { e.parentElement.style.display = 'none'; });
    assert.deepEqual(await sync(), ['student'], 'display:none retires an existing record');

    await page.locator('#teacher').evaluate(e => { e.parentElement.style.visibility = ''; });
    await page.evaluate(() => {
      const owner = document.querySelector('#teacher').parentElement.cloneNode(true);
      owner.dataset.tileMediaId = 'presentation';
      owner.querySelector('[data-layout]').id = 'screen';
      document.querySelector('main').append(owner);
    });
    assert.deepEqual(await sync(), ['teacher', 'student', 'screen'], 'camera and screen from the same person remain separate');

    // MediaStream wrappers can differ while carrying the same video track.
    await page.evaluate(() => {
      const stream = document.createElement('canvas').captureStream();
      document.querySelector('#teacher video').srcObject = stream;
      const owner = document.querySelector('#teacher').parentElement.cloneNode(true);
      owner.removeAttribute('data-tile-media-id');
      owner.querySelector('[data-layout]').id = 'stream-duplicate';
      owner.querySelector('video').srcObject = new MediaStream(stream.getVideoTracks());
      document.querySelector('main').append(owner);
    });
    assert.deepEqual(await sync(), ['teacher', 'student', 'screen'], 'same track in separate streams is deduplicated');
    assert.equal(await visible('stream-duplicate'), false);
    await page.locator('#stream-duplicate').evaluate(e => e.parentElement.remove());

    // Scrolling clips our own tiles, which must remain eligible on the next sync.
    await page.setViewportSize({ width: 560, height: 900 });
    assert.deepEqual(await sync(), ['teacher', 'student', 'screen']);
    await page.evaluate(() => document.dispatchEvent(new WheelEvent('wheel', { clientX: 100, clientY: 750, deltaY: 500, cancelable: true })));
    assert.deepEqual(await sync(), ['teacher', 'student', 'screen'], 'rail clipping does not retire native tiles');

    await page.evaluate(() => presentation.release({ animate: false }));
    assert.equal(await page.locator('[data-meet-support-rail],[data-meet-support-fill],[data-meet-support-unclip],[data-meet-support-duplicate]').count(), 0, 'release clears all overrides');
    await page.locator('#duplicate').evaluate(e => { e.parentElement.style.display = ''; });
    assert.equal(await visible('duplicate'), true, 'native duplicate visibility is restored after closing Canvas');
    console.log('Presentation regression checks passed.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
