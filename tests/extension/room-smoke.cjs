// Two browser profiles with the real extension in the same (fixture) meeting, talking through a
// local rooms Worker: auto-create, invite link, discovery, messages with ack/latency, isolation,
// reload, dropped socket, server restart and an uninvited third profile. Those run without the
// group's access key (the fallback flow); a last profile with the build's key enters directly.
//   REA_PLAYWRIGHT_MODULE=... node tests/extension/room-smoke.cjs
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { chromium } = require(process.env.REA_PLAYWRIGHT_MODULE || 'playwright-core');

const ext = path.resolve(__dirname, '../../extension');
const serverDir = path.resolve(__dirname, '../../server');
const fixture = fs.readFileSync(path.join(__dirname, 'sidebar-fixture.html'), 'utf8');
const PORT = 18600 + Math.floor(Math.random() * 300);
const SERVER = `http://127.0.0.1:${PORT}`;
const MEETING = 'qwe-rtyu-iop', OTHER = 'zxc-vbnm-asd';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const state = fs.mkdtempSync(path.join(os.tmpdir(), 'rooms-e2e-state-'));
let dev;

async function startServer() {
  dev = spawn('npx', ['wrangler', 'dev', '--port', String(PORT), '--persist-to', state, '--show-interactive-dev-session=false'], { cwd: serverDir, stdio: 'ignore', detached: true });
  for (let i = 0; i < 160; i++) { try { if ((await fetch(`${SERVER}/health`)).ok) return; } catch {} await sleep(250); }
  throw new Error('wrangler dev did not start');
}
function stopServer() { try { process.kill(-dev.pid, 'SIGKILL'); } catch {} }

// keyless: overrides the build's access key with '' so the profile uses the create / invite / ask flow.
async function browser(name, { keyless = true } = {}) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), `meet-room-${name}-`));
  const context = await chromium.launchPersistentContext(profile, {
    executablePath: process.env.CHROMIUM_EXECUTABLE || '/usr/bin/chromium', headless: false, viewport: { width: 1200, height: 800 },
    // The local Worker is on 127.0.0.1: skip Chrome's "local network access" prompt, which
    // nobody clicks in an automated run (with a deployed https Worker there is no prompt).
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--disable-features=LocalNetworkAccessChecks'],
  });
  context.setDefaultTimeout(10000);
  await context.route('https://meet.google.com/**', (r) => r.fulfill({ contentType: 'text/html', body: fixture }));
  const sw = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  await sw.evaluate((data) => chrome.storage.local.set(data), { meetRoomServer: SERVER, ...(keyless ? { meetRoomKey: '' } : {}) });
  return { name, context, profile, extensionId: new URL(sw.url()).host };
}

// Opens a Meet URL and returns a helper that evaluates code in the extension's isolated world.
async function open(b, url) {
  const page = await b.context.newPage();
  const cdp = await b.context.newCDPSession(page);
  let worlds = [];
  cdp.on('Runtime.executionContextCreated', (e) => worlds.push(e.context));
  cdp.on('Runtime.executionContextsCleared', () => { worlds = []; });
  await cdp.send('Runtime.enable');
  await page.goto(url);
  const run = async (body) => {
    for (let i = 0; i < 40; i++) {
      const world = [...worlds].reverse().find((w) => w.origin === `chrome-extension://${b.extensionId}` || w.name === 'Meet Enhancer');
      if (world) {
        const r = await cdp.send('Runtime.evaluate', { contextId: world.id, expression: `(async () => { ${body} })()`, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
        return r.result.value;
      }
      await sleep(100);
    }
    throw new Error('extension world not found');
  };
  const waitFor = async (expr, ms = 15000) => {
    const end = Date.now() + ms; let last;
    while (Date.now() < end) { last = await run(`return ${expr};`).catch((e) => e.message); if (last === true) return; await sleep(100); }
    const diag = await run('return { controller: !!globalThis.__meetEnhancerSupportController?.rooms, room: MeetRoom.current() && { state: MeetRoom.current().state, lastError: MeetRoom.current().lastError, failures: MeetRoom.current().failures, status: MeetRoom.current().connection?.status }, settings: await MeetRoom.settings(), url: location.href };').catch((e) => e.message);
    throw new Error(`${b.name}: timed out waiting for ${expr} (last: ${JSON.stringify(last)}; ${JSON.stringify(diag)})`);
  };
  // Record what this tab's connection sees, across reconnects.
  await waitFor('!!MeetRoom.current()?.connection || ["needs-invite","waiting-approval"].includes(MeetRoom.current()?.state)');
  await run(`
    globalThis.__log = [];
    let seen = null;
    const hook = () => {
      const c = MeetRoom.current()?.connection;
      if (!c || c === seen) return; seen = c;
      for (const t of ['open','message','peer-joined','peer-left','disconnected','closed','status']) c.on(t, (d) => __log.push({ t, d, at: Date.now() }));
    };
    hook(); setInterval(hook, 50);
  `);
  const events = (t) => run(`return __log.filter((e) => e.t === ${JSON.stringify(t)}).map((e) => e.d);`);
  return { page, run, waitFor, events };
}

(async () => {
  const results = [];
  const browsers = [];
  try {
    await startServer();
    const A = await browser('A'), B = await browser('B'), C = await browser('C');
    browsers.push(A, B, C);

    // 1. First instance creates the room automatically and connects as owner.
    const a = await open(A, `https://meet.google.com/${MEETING}`);
    await a.waitFor('MeetRoom.current()?.state === "connected"');
    const aSelf = await a.run('return MeetRoom.current().connection.self;');
    assert.equal(aSelf.role, 'owner');
    const link = await a.run('return MeetRoom.current().inviteLink();');
    assert.match(link, new RegExp(`^https://meet.google.com/${MEETING}#mex-invite=`));
    const setup = await a.run('return { failures: MeetRoom.current().failures, lastError: MeetRoom.current().lastError };');
    results.push({ case: 'first instance auto-creates and connects as owner', participant: aSelf.participantId, setup });

    // 2. Second participant opens the invite link: joins, connects, and the hash is removed.
    const b = await open(B, link);
    await b.waitFor('MeetRoom.current()?.state === "connected"');
    const bSelf = await b.run('return MeetRoom.current().connection.self;');
    assert.equal(bSelf.role, 'guest');
    assert.equal(await b.page.evaluate(() => location.hash), '', 'invite stripped from the address bar');
    assert.deepEqual(await b.run('return [...MeetRoom.current().connection.peers.keys()];'), [aSelf.participantId]);
    await a.waitFor(`[...MeetRoom.current().connection.peers.keys()].includes(${JSON.stringify(bSelf.participantId)})`);
    results.push({ case: 'second participant joins by invite link and both discover each other' });

    // Inside Meet's own panels (meet-panels.js): People lists the room, Meeting details shows the
    // connection and tests it.
    await a.page.locator('#people').click();
    const people = a.page.locator('#meet-enhancer-people');
    await people.getByText('Meet Enhancer · 2').waitFor();
    await people.getByText('(You)').waitFor();
    await a.page.locator('#details').click();
    const details = a.page.locator('#meet-enhancer-details');
    await details.getByText('1 participant connected').waitFor();
    await details.getByRole('button', { name: 'Test connection' }).click();
    const reach = await details.getByText(/Server reachable · \d+ ms/).textContent();
    await a.page.locator('#details').click();
    results.push({ case: 'People and Meeting details panels show the room and test the server', test: reach });

    // 3. Messages both ways, then acknowledged round trips for latency.
    await a.run(`MeetRoom.current().connection.send({ type:'test', message:'hello from A' });`);
    await b.waitFor(`__log.some((e) => e.t === 'message' && e.d.data?.message === 'hello from A' && e.d.from === ${JSON.stringify(aSelf.participantId)})`);
    await b.run(`MeetRoom.current().connection.send({ type:'test', message:'hello from B' }, { to: ${JSON.stringify(aSelf.participantId)} });`);
    await a.waitFor(`__log.some((e) => e.t === 'message' && e.d.data?.message === 'hello from B')`);
    const latency = async (from, to) => from.run(`
      const c = MeetRoom.current().connection, r = [];
      for (let i = 0; i < 20; i++) { r.push(await c.ping(${JSON.stringify(to)})); await new Promise((ok) => setTimeout(ok, 50)); }
      r.sort((x, y) => x - y);
      return { min: r[0], median: r[10], max: r[19] };`);
    const ab = await latency(a, bSelf.participantId), ba = await latency(b, aSelf.participantId);
    results.push({ case: 'bidirectional messages and acknowledged pings', latencyMs: { AtoB: ab, BtoA: ba } });

    // 4. Isolation: a second meeting in profile A is a different room; nothing crosses.
    const a2 = await open(A, `https://meet.google.com/${OTHER}`);
    await a2.waitFor('MeetRoom.current()?.state === "connected"');
    assert.equal(await a2.run('return MeetRoom.current().connection.peers.size;'), 0);
    await a.run(`MeetRoom.current().connection.send({ type:'test', message:'room one only' });`);
    await b.waitFor(`__log.some((e) => e.t === 'message' && e.d.data?.message === 'room one only')`);
    const crossed = await a2.run(`return __log.filter((e) => e.t === 'message').length;`);
    assert.equal(crossed, 0, 'no message from another room');
    const err = await b.run(`try { await MeetRoom.current().join(${JSON.stringify(link.replaceAll(MEETING, OTHER))}); return 'joined'; } catch (e) { return e.code; }`);
    assert.equal(err, 'invite_for_other_meeting', 'invite of one room is refused in another');
    assert.equal(await b.run('return MeetRoom.current().state;'), 'connected', 'a refused invite keeps the current connection');
    results.push({ case: 'rooms are isolated', crossed, otherRoomInviteReuse: err });

    // 5. Uninvited third profile asks to join on its own; A denies it from the prompt.
    const c = await open(C, `https://meet.google.com/${MEETING}`);
    await c.waitFor('MeetRoom.current()?.state === "waiting-approval" && !!MeetRoom.current().request');
    const codeC = await c.run('return MeetRoom.current().request.verification;');
    const prompt = a.page.locator('#meet-enhancer-room-notices [data-request]');
    assert.equal(await prompt.locator('.code').textContent(), codeC);
    await prompt.getByRole('button', { name: 'Deny' }).click();
    await c.waitFor('MeetRoom.current()?.state === "denied"');
    await c.page.locator('#meet-enhancer-room-notices [data-denied]').waitFor();
    await prompt.waitFor({ state: 'detached' });
    assert.equal(await c.run('return MeetRoom.current().connection;'), null);
    assert.equal(await a.run('return MeetRoom.current().connection.peers.size;'), 1);
    results.push({ case: 'uninvited instance asks to join and stays out when denied', code: codeC });

    // 6. Dropped socket on A: B sees leave/join, A reconnects on its own, messages flow again.
    await a.run('MeetRoom.current().connection.ws.close(4000, "test drop");');
    await b.waitFor(`__log.some((e) => e.t === 'peer-left' && e.d.participantId === ${JSON.stringify(aSelf.participantId)})`);
    await a.waitFor('MeetRoom.current()?.state === "connected"');
    await b.waitFor(`MeetRoom.current().connection.peers.has(${JSON.stringify(aSelf.participantId)})`);
    assert.equal((await a.run('return MeetRoom.current().connection.self.participantId;')), aSelf.participantId, 'same identity after reconnect');
    const rtt = await a.run(`return MeetRoom.current().connection.ping(${JSON.stringify(bSelf.participantId)});`);
    results.push({ case: 'dropped socket reconnects with the same identity', rttAfterMs: rtt });

    // 7. B reloads the tab: reconnects with its stored credential, no invite needed.
    await b.page.reload();
    await b.waitFor('MeetRoom.current()?.state === "connected"');
    assert.equal(await b.run('return MeetRoom.current().connection.self.participantId;'), bSelf.participantId);
    results.push({ case: 'reload reconnects from the stored credential' });

    // 8. Server outage: both back off and reconnect once the Worker returns (state persisted).
    stopServer();
    await a.waitFor('MeetRoom.current()?.state === "connecting"');
    await sleep(3000);
    const statuses = await a.run(`return __log.filter((e) => e.t === 'status').map((e) => e.d.status);`);
    // B reloads during the outage: it starts from the stored credential and keeps retrying.
    await b.page.reload();
    await b.waitFor('MeetRoom.current()?.state === "connecting"');
    await startServer();
    const t0 = Date.now();
    await a.waitFor('MeetRoom.current()?.state === "connected"', 40000);
    await b.waitFor('MeetRoom.current()?.state === "connected"', 40000);
    await a.waitFor(`MeetRoom.current().connection.peers.has(${JSON.stringify(bSelf.participantId)})`);
    const rttRestart = await b.run(`return MeetRoom.current().connection.ping(${JSON.stringify(aSelf.participantId)});`);
    results.push({ case: 'server restart: backoff and reconnect, including a tab reloaded during the outage', reconnectedAfterMs: Date.now() - t0, statuses: [...new Set(statuses)], rttAfterMs: rttRestart });

    // 9. The build's access key (server/.dev.vars ACCESS_KEYS here): straight in as an equal
    // member of the existing room, no invite and no approval prompt.
    const D = await browser('D', { keyless: false });
    browsers.push(D);
    const d = await open(D, `https://meet.google.com/${MEETING}`);
    await d.waitFor('MeetRoom.current()?.state === "connected"');
    const dSelf = await d.run('return MeetRoom.current().connection.self;');
    assert.equal(dSelf.role, 'member');
    await a.waitFor(`MeetRoom.current().connection.peers.has(${JSON.stringify(dSelf.participantId)})`);
    assert.equal(await a.page.locator('#meet-enhancer-room-notices [data-request]').count(), 0, 'no approval prompt');
    results.push({ case: 'access key enters the existing room directly as a member' });

    console.log(JSON.stringify({ ok: true, results }, null, 2));
    fs.writeFileSync(path.resolve(__dirname, '../../artifacts/extension/room-test-results.json'), JSON.stringify({ ok: true, chromium: browsers[0].context.browser()?.version() ?? null, results }, null, 2) + '\n');
  } catch (error) {
    console.error(JSON.stringify({ ok: false, results }, null, 2));
    throw error;
  } finally {
    for (const b of browsers) { await b.context.close().catch(() => {}); fs.rmSync(b.profile, { recursive: true, force: true }); }
    stopServer();
    fs.rmSync(state, { recursive: true, force: true });
  }
})().catch((e) => { console.error(e); process.exit(1); });
