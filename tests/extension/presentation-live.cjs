// Exercise the local Canvas layout in an existing call; never reload or leave the meeting.
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { chromium } = require(process.env.REA_PLAYWRIGHT_MODULE || 'playwright-core');

(async () => {
  const browser = await chromium.connectOverCDP(process.env.CDP_URL || 'http://127.0.0.1:9222');
  let session, initial, evaluate;
  const mediaLive = process.env.MEDIA_LIVE === '1';
  const artifactPrefix = mediaLive ? 'presentation-active-media-live' : 'presentation-duplication-live';
  const results = [], errors = [];
  const output = path.resolve(__dirname, '../../artifacts/extension');
  fs.mkdirSync(output, { recursive: true });
  try {
    const pages = browser.contexts().flatMap(c => c.pages()).filter(p => /^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}/.test(p.url()));
    assert.equal(pages.length, 1, 'exactly one meeting tab must be open');
    const page = pages[0];
    page.on('pageerror', e => errors.push(e.message));
    session = await page.context().newCDPSession(page);
    const worlds = [];
    session.on('Runtime.executionContextCreated', e => worlds.push(e.context));
    await session.send('Runtime.enable');
    await page.waitForTimeout(200);
    const world = worlds.find(w => w.name === 'Meet Enhancer' && w.origin.startsWith('chrome-extension://'));
    assert.ok(world, 'Meet Enhancer must be loaded in the meeting');
    evaluate = async expression => {
      const result = await session.send('Runtime.evaluate', { contextId: world.id, expression, returnByValue: true, awaitPromise: true });
      if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
      return result.result.value;
    };
    initial = await evaluate('({mode:__meetEnhancerSupportController.window.getMode(),state:__meetEnhancerSupportController.window.getState()})');
    assert.equal(await evaluate('MeetHealth.check().ok'), true, 'native Meet compatibility');
    assert.equal(await evaluate('MeetSupportPresentation.create.toString().includes("nativeTiles")'), true, 'corrected layout is loaded');
    await evaluate('globalThis.__meetPresentationLiveProbe={videos:new WeakMap(),next:0}');
    const measure = () => evaluate(`(() => {
      const tiles=[...document.querySelectorAll(MeetMap.SEL.tile)].filter(e=>!e.parentElement?.closest(MeetMap.SEL.tile));
      const rect=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};};
      const visible=tiles.filter(e=>{const r=rect(e);return r.width>0&&r.height>0&&!e.closest('[aria-hidden="true"]')&&getComputedStyle(e).visibility!=='hidden';});
      const keys=visible.map(e=>MeetMap.tileMediaKey(e)).filter(Boolean);
      return {mode:__meetEnhancerSupportController.window.getMode(),state:__meetEnhancerSupportController.window.getState(),
        nativeTiles:tiles.length,visibleTiles:visible.length,distinctMedia:new Set(keys).size,
        duplicateMedia:keys.length-new Set(keys).size,railTiles:document.querySelectorAll('[data-meet-support-rail]').length,
        suppressed:document.querySelectorAll('[data-meet-support-duplicate]').length,
        marks:document.querySelectorAll('[data-meet-support-rail],[data-meet-support-fill],[data-meet-support-unclip],[data-meet-support-duplicate]').length,
        boxes:tiles.map(rect),inCall:!!MeetMap.leave(),videos:visible.flatMap(e=>[...e.querySelectorAll('video')].map(v=>{
          const probe=__meetPresentationLiveProbe;
          if(!probe.videos.has(v))probe.videos.set(v,++probe.next);
          const quality=v.getVideoPlaybackQuality?.();
          return {id:probe.videos.get(v),readyState:v.readyState,width:v.videoWidth,height:v.videoHeight,
            currentTime:v.currentTime,frames:quality?.totalVideoFrames??v.webkitDecodedFrameCount??null,
            droppedFrames:quality?.droppedVideoFrames??null,paused:v.paused,
            tracks:[...(v.srcObject?.getVideoTracks?.()||[])].map(t=>({state:t.readyState,muted:t.muted,enabled:t.enabled}))};
        })) };
    })()`);
    // Measure the native layout with Canvas closed, even if it was open before the test.
    await evaluate('__meetEnhancerSupportController.window.close()');
    await page.waitForTimeout(1500);
    const baseline = await measure();
    if (mediaLive) assert.ok(baseline.videos.filter(v=>v.readyState>=2&&!v.paused).length>=2, 'camera and shared video must both be active');
    const canvas = page.locator('#meet-enhancer-support-launcher').getByRole('region', { name: 'Canvas', exact: true });
    await page.locator('#meet-support-sidebar-entry').getByRole('button', { name: 'Canvas', exact: true }).click();
    await canvas.frameLocator('iframe[title="Canvas"]').locator('.ProseMirror').waitFor({ timeout: 15000 });
    const stages = ['stage', 'floating', 'stage', 'docked', 'stage'];
    let screenshotCaptured = false;
    for (const [phase, mode] of stages.entries()) {
      // Use the same public window API as the options menu, without touching call controls.
      await evaluate(`__meetEnhancerSupportController.window.setMode(${JSON.stringify(mode)})`);
      await page.waitForTimeout(1100);
      const samples = [];
      const count = mediaLive ? (phase === 0 ? Number(process.env.MEDIA_STAGE_SAMPLES || 60) : 12) : 8;
      for (let i = 0; i < count; i++) {
        const sample = await measure();
        assert.equal(sample.inCall, true, 'meeting remains connected');
        assert.equal(sample.duplicateMedia, 0, `${mode}: no repeated participant media`);
        if (mediaLive) {
          assert.equal(sample.videos.length, baseline.videos.length, `${mode}: camera and shared video remain mounted`);
          for (const video of sample.videos) {
            assert.ok(video.readyState>=2&&!video.paused&&video.width>0&&video.height>0, `${mode}: video ${video.id} is playing`);
            assert.ok(video.tracks.every(t=>t.state==='live'&&t.enabled&&!t.muted), `${mode}: live media tracks`);
          }
        }
        if (mode === 'stage') {
          assert.equal(sample.railTiles, baseline.visibleTiles, 'one thumbnail per original visible tile');
          assert.equal(sample.visibleTiles, baseline.visibleTiles, 'no extra visible native tiles');
        }
        samples.push(sample);
        await page.waitForTimeout(mediaLive ? 500 : 250);
      }
      if (mediaLive) for (const video of samples[0].videos) {
        const end = samples.at(-1).videos.find(v=>v.id===video.id);
        assert.ok(end, `${mode}: video node remains stable`);
        assert.ok(end.currentTime>video.currentTime, `${mode}: video clock advances`);
        assert.ok(end.frames>video.frames, `${mode}: decoded frames advance`);
      }
      results.push({ mode, samples });
      console.log(JSON.stringify({ mode, samples: samples.length, duplicateMedia: samples.at(-1).duplicateMedia }));
      if (mode === 'stage' && !screenshotCaptured) {
        const { data } = await session.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
        fs.writeFileSync(path.join(output, `${artifactPrefix}-stage.png`), Buffer.from(data, 'base64'));
        screenshotCaptured = true;
      }
    }
    await evaluate('__meetEnhancerSupportController.window.close()');
    await page.waitForTimeout(1500);
    const restored = await measure();
    assert.equal(restored.marks, 0, 'closing removes presentation overrides');
    assert.equal(restored.nativeTiles, baseline.nativeTiles);
    assert.equal(restored.visibleTiles, baseline.visibleTiles);
    const geometryError = Math.max(...restored.boxes.flatMap((box, i) => Object.keys(box).map(key => Math.abs(box[key] - baseline.boxes[i][key]))));
    const report = { status: geometryError < 2 && !errors.length ? 'passed' : 'failed-restoration-check', browser: browser.version(), baseline, results, restored, geometryError, errors,
      limitations: ['Existing participants only; no camera, microphone or screen-share controls changed.', 'No duplicate DOM nodes injected into the live call.'] };
    fs.writeFileSync(path.join(output, `${artifactPrefix}-results.json`), JSON.stringify(report, null, 2) + '\n');
    assert.ok(geometryError < 2, `native geometry restored: max error ${geometryError}px`);
    assert.equal(errors.length, 0, 'no page JavaScript errors during the test');
    console.log(JSON.stringify({ status: report.status, nativeTiles: baseline.nativeTiles, phases: stages.length, samples: results.reduce((n,r) => n+r.samples.length,0), geometryError, errors }));
  } finally {
    if (initial && evaluate) {
      await evaluate('delete globalThis.__meetPresentationLiveProbe').catch(() => {});
      await evaluate(`(() => { const win=__meetEnhancerSupportController.window;win.setMode(${JSON.stringify(initial.mode)});${initial.state === 'open' ? 'win.open()' : initial.state === 'minimized' ? 'win.open();win.minimize()' : 'win.close()'}; })()`).catch(e => console.error('Restore failed:', e.message));
    }
    await session?.detach();
    // Disconnect from the externally owned browser; leave all tabs open.
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
