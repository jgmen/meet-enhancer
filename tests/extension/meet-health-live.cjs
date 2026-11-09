// Meet compatibility, in the real Meet: connects to a Chromium you started with remote debugging,
// finds your Meet tab in a call, and runs the extension's own check (extension/meet-health.js).
// Read-only: it never clicks or changes anything. Exit 0 = all parts found, 1 = Meet changed,
// 2 = no usable tab, 3 = the tab is not in a call.
//
//   chromium --remote-debugging-port=9222        # your usual profile, extension loaded, join a call
//   REA_PLAYWRIGHT_MODULE=... node tests/extension/meet-health-live.cjs
//   CDP_URL=http://127.0.0.1:9222 MEET_TARGET_ID=<id> ...   # optional: which browser / which tab
const { chromium } = require(process.env.REA_PLAYWRIGHT_MODULE || 'playwright-core');

(async () => {
  const browser = await chromium.connectOverCDP(process.env.CDP_URL || 'http://127.0.0.1:9222');
  const pages = browser.contexts().flatMap((c) => c.pages()).filter((p) => /^https:\/\/meet\.google\.com\/./.test(p.url()));
  let page = null;
  if (process.env.MEET_TARGET_ID) {
    for (const p of pages) {
      const session = await p.context().newCDPSession(p);
      const { targetInfo } = await session.send('Target.getTargetInfo');
      await session.detach();
      if (targetInfo.targetId === process.env.MEET_TARGET_ID) page = p;
    }
  } else if (pages.length === 1) page = pages[0];
  if (!page) {
    console.error(pages.length ? 'Several Meet tabs are open; choose one with MEET_TARGET_ID:' : 'No Meet tab found. Join a call first.');
    for (const p of pages) {
      const session = await p.context().newCDPSession(p);
      console.error(`  ${(await session.send('Target.getTargetInfo')).targetInfo.targetId}  ${p.url()}`);
      await session.detach();
    }
    process.exit(2);
  }

  // The check lives in the extension's isolated world.
  const session = await page.context().newCDPSession(page);
  const worlds = [];
  session.on('Runtime.executionContextCreated', (e) => worlds.push(e.context));
  await session.send('Runtime.enable');
  await new Promise((r) => setTimeout(r, 300));
  const world = worlds.find((w) => w.name === 'Meet Enhancer' && w.origin.startsWith('chrome-extension://'));
  if (!world) { console.error('The extension is not running in this tab (reload it after loading the extension).'); process.exit(2); }
  const r = await session.send('Runtime.evaluate', { contextId: world.id, expression: 'MeetHealth.check()', returnByValue: true });
  // Only detach: never close the user's browser.
  await session.detach();
  const health = r.result?.value;
  if (!health) { console.error('Could not run the check:', r.exceptionDetails?.exception?.description || 'unknown error'); process.exit(2); }

  console.log(`Meet compatibility — ${page.url()}`);
  for (const item of health.results) console.log(`  ${{ ok: '✓', fail: '✗', skip: '·' }[item.status]} ${item.label}${item.status === 'fail' ? `   (${item.detail})` : ''}`);
  if (!health.inCall) { console.log('Not in a call: join the call and run again.'); process.exit(3); }
  console.log(health.ok ? 'All parts found.' : 'Meet changed: the parts marked ✗ are missing.');
  process.exit(health.ok ? 0 : 1);
})().catch((e) => { console.error(e.message || e); process.exit(2); });
