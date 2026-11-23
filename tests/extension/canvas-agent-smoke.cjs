// Real MV3 extension, two isolated Chromium profiles, local rooms Worker and deterministic
// OAuth/Responses fixtures. No personal account, external inference or live Meet call needed.
// REA_PLAYWRIGHT_MODULE=/path/to/playwright-core node tests/extension/canvas-agent-smoke.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { chromium } = require(process.env.REA_PLAYWRIGHT_MODULE || 'playwright-core');

const root = path.resolve(__dirname, '../..');
const ext = path.join(root, 'extension');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'meet-agent-test-'));
const port = 19100 + Math.floor(Math.random() * 900);
const server = 'http://127.0.0.1:' + port;
const meeting = 'abc-abcd-abc';
const meet = 'https://meet.google.com/' + meeting;
const fixture = fs.readFileSync(path.join(__dirname, 'sidebar-fixture.html'), 'utf8');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const contexts = [];
const requests = [];
const replies = [];
let worker;
const text = (s) => ({ text: s });
const call = (name, args) => ({ output: [{ type: 'function_call', namespace: 'canvas', name, arguments: JSON.stringify(args), call_id: 'call_' + crypto.randomUUID() }] });

async function openBrowser(name, credential, extension = ext) {
  const ctx = await chromium.launchPersistentContext(path.join(tmp, name), {
    executablePath: process.env.CHROMIUM_EXECUTABLE || '/usr/bin/chromium', headless: true,
    viewport: { width: 1480, height: 960 },
    args: ['--disable-extensions-except=' + extension, '--load-extension=' + extension, '--disable-features=LocalNetworkAccessChecks'],
  });
  contexts.push(ctx);
  ctx.setDefaultTimeout(9000);
  await ctx.route('https://meet.google.com/**', (r) => r.fulfill({ contentType: 'text/html', body: fixture,
    headers: { 'Content-Security-Policy': "require-trusted-types-for 'script'" } }));
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
  await sw.evaluate((data) => chrome.storage.local.set(data), { meetRoomServer: server,
    ['meetRoom:' + server + '|' + meeting]: credential, assistantPlanNoticeSeen: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error(name, e.message));
  await page.goto(meet);
  return { ctx, page, sw };
}

async function modelFixture({ ctx, sw }) {
  // Exercise the real login, token sealing and lookup with an isolated, non-secret fixture token.
  assert.equal(await sw.evaluate(async () => (await ChatGPTAuth.status()).signedIn), false);
  await sw.evaluate(() => {
    const real = fetch;
    globalThis.fetch = (url, init) => String(url) === 'https://auth.openai.com/api/accounts/oauth/token'
      ? Promise.resolve(Response.json({ access_token: 'fixture-only', refresh_token: 'fixture', expires_in: 3600, scope: 'chatgpt.tokens.use.direct' }))
      : real(url, init);
  });
  await ctx.route('https://auth.openai.com/**', (r) => r.fulfill({ body: 'Fixture authorization' }));
  await ctx.route('http://127.0.0.1:1455/auth/callback?**', (r) => r.fulfill({ body: 'Fixture sign-in complete' }));
  await ctx.route('https://api.openai.com/v1/models', (r) => r.fulfill({ json: { models: [{ slug: 'fixture', visibility: 'list' }] } }));
  await ctx.route('https://api.openai.com/v1/responses', async (r) => {
    assert.equal(r.request().headers().authorization, 'Bearer fixture-only');
    const req = r.request().postDataJSON();
    requests.push(req);
    assert.equal(req.store, false); assert.equal(req.stream, true); assert.equal(req.model, 'fixture');
    const reply = replies.shift();
    if (!reply) return r.fulfill({ status: 400, json: { error: { message: 'Unexpected model request' } } });
    if (reply.rejectTools) return r.fulfill({ status: 400, json: { error: { param: 'tools', message: 'Unsupported namespace' } } });
    const events = [];
    if (reply.text) events.push({ type: 'response.output_text.delta', delta: reply.text });
    events.push({ type: reply.incomplete ? 'response.incomplete' : 'response.completed', response: { output: reply.output || [] } });
    return r.fulfill({ contentType: 'text/event-stream', body: events.map((e) => 'data: ' + JSON.stringify(e) + '\r\n\r\n').join('') });
  });
}

async function openFrame(page, title, entry) {
  const button = page.getByRole('button', { name: title, exact: true }).first();
  if (!page.frames().some((f) => f.url().includes(entry))) await button.click();
  const frame = page.frameLocator('iframe[title="' + title + '"]');
  const get = () => page.frames().find((f) => f.url().includes(entry));
  await frame.locator('#root > *').first().waitFor({ state: 'attached' });
  return { frame, get };
}

async function main() {
  worker = spawn(path.join(root, 'server/node_modules/.bin/wrangler'), ['dev', '--port', String(port), '--persist-to', path.join(tmp, 'rooms'), '--show-interactive-dev-session=false'],
    { cwd: path.join(root, 'server'), stdio: ['ignore', 'ignore', 'pipe'], detached: true, env: { ...process.env, WRANGLER_SEND_METRICS: 'false', XDG_CONFIG_HOME: tmp } });
  let workerError = '';
  worker.stderr.on('data', (d) => { workerError = (workerError + d).slice(-2500); });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(server + '/health')).ok) break; } catch {}
    if (worker.exitCode !== null) throw new Error('Fixture Worker failed: ' + workerError);
    await sleep(200);
  }
  const post = async (suffix, body) => {
    const r = await fetch(server + '/rooms/' + meeting + suffix, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    assert.ok(r.ok); return r.json();
  };
  const owner = await post('', {}), peer = await post('/join', { invite: owner.invite });
  const a = await openBrowser('A', owner), b = await openBrowser('B', peer);
  await modelFixture(a);
  const c = await openFrame(a.page, 'Canvas', '/canvas/meet.html');
  const pageTwo = 'Active exercise 7 + 3';
  const hidden = 'HIDDEN_ORBIT_PAGE_ONE';
  await c.frame.locator('.ProseMirror').fill(hidden);
  const add = async (kind) => {
    await c.frame.getByRole('button', { name: 'Add page' }).dispatchEvent('click');
    await c.frame.getByRole('menuitem', { name: kind, exact: true }).dispatchEvent('click');
  };
  await add('Text page');
  await c.frame.locator('.ProseMirror').fill(pageTwo);
  const peerCanvas = await openFrame(b.page, 'Canvas', '/canvas/meet.html');
  const assistant = await openFrame(a.page, 'Assistant', '/canvas/assistant.html');
  const chat = assistant.frame;
  const authTab = a.ctx.waitForEvent('page');
  await chat.getByRole('button', { name: 'Continue with ChatGPT' }).dispatchEvent('click');
  await authTab;
  await a.sw.evaluate(async () => {
    let pending;
    for (let i = 0; i < 100 && !pending; i++) {
      pending = (await chrome.storage.session.get('chatgptPending')).chatgptPending;
      if (!pending) await new Promise((r) => setTimeout(r, 20));
    }
    await chrome.tabs.update(pending.tabId, { url: 'http://127.0.0.1:1455/auth/callback?code=fixture&state=' + pending.state });
  });
  const composer = chat.getByRole('textbox', { name: 'Message ChatGPT' });
  const submit = async (prompt, ...responses) => {
    replies.push(...responses);
    await composer.fill(prompt);
    await chat.getByRole('button', { name: 'Send', exact: true }).dispatchEvent('click');
  };
  const done = async () => {
    await chat.getByRole('button', { name: 'Send', exact: true }).waitFor({ state: 'attached' });
    const alerts = await chat.getByRole('alert').allTextContents();
    assert.deepEqual(alerts, []);
    assert.equal(replies.length, 0);
  };
  const confirm = () => chat.getByRole('button', { name: 'Confirm edit' }).click();
  const select = async (canvas, n) => { await canvas.frame.locator('.lc-thumb').nth(n - 1).dispatchEvent('click'); };
  // The page reaches the model only when it calls view_active_page; the reply to that call is the snapshot.
  const look = () => call('view_active_page', {});
  const snap = (req = requests.at(-1)) => {
    const views = new Set(req.input.filter((m) => m.type === 'function_call' && m.name === 'view_active_page').map((m) => m.call_id));
    return JSON.parse(req.input.findLast((m) => m.type === 'function_call_output' && views.has(m.call_id)).output);
  };
  // Before any look, the model only gets a one-line note about the active page.
  const note = (req = requests.at(-1)) => req.input.find((m) => typeof m.content === 'string' && m.content.startsWith('Canvas note:')).content;
  const pictures = () => requests.at(-1).input.flatMap((i) => Array.isArray(i.content) ? i.content.filter((p) => p.type === 'input_image') : [])
  const visible = async (canvas, s) => canvas.get().waitForFunction((s) => document.querySelector('.ProseMirror')?.textContent.includes(s), s);
  await submit('O que tem na página atual?', look(), text(pageTwo));
  await done();
  assert.deepEqual([snap().page.number, snap().page.kind, snap().content], [2, 'text', pageTwo]);
  assert.ok(!JSON.stringify(requests.at(-1)).includes(hidden));
  assert.equal(requests.at(-1).tools[0].type, 'namespace');
  console.log('PASS active text snapshot and isolation');

  const body = '<strong>literal & shared</strong>';
  await submit('Acrescente uma explicação', call('append_text', { target: 'active', text: body }));
  assert.equal(await chat.locator('.as-review pre').textContent(), body);
  assert.ok(!(await c.frame.locator('.ProseMirror').textContent()).includes(body));
  await chat.getByRole('button', { name: 'Cancel', exact: true }).click(); await done();
  assert.ok(!(await c.frame.locator('.ProseMirror').textContent()).includes(body));
  await submit('Acrescente a explicação', call('append_text', { target: 'active', text: body }));
  await confirm(); await done(); await visible(c, body);
  await select(peerCanvas, 2); await visible(peerCanvas, body);
  assert.equal(await c.frame.locator('.ProseMirror strong').count(), 0);
  console.log('PASS preview, cancel, confirmed literal TipTap insertion and peer sync');

  await submit('O que mudou desde que abri a página?', call('read_page_history', {}), text('The explanation was added.'));
  await done();
  const textHistory = JSON.parse(requests.at(-1).input.at(-1).output);
  assert.ok(!textHistory.versions[0].content.includes(body));
  assert.match(textHistory.versions.at(-1).content, /literal & shared/);
  assert.ok(!JSON.stringify(requests.at(-1)).includes(hidden));
  console.log('PASS text change history begins on opening and stays scoped to the active page');

  await submit('Leia a página 1', call('read_page', { target: 'page 1' }), text('Read the orbit note.'));
  await chat.getByRole('button', { name: 'Allow read' }).waitFor();
  assert.ok(!JSON.stringify(requests.at(-1)).includes(hidden));
  await chat.getByRole('button', { name: 'Allow read' }).click(); await done();
  assert.match(requests.at(-1).input.at(-1).output, /HIDDEN_ORBIT/);
  assert.equal(requests.at(-1).input.at(-1).type, 'function_call_output');

  await submit('Busque ORBIT nas outras páginas', call('search_pages', { query: 'ORBIT' }), text('Found in page 1.'));
  await chat.getByRole('button', { name: 'Allow search' }).click(); await done();
  const results = JSON.parse(requests.at(-1).input.at(-1).output);
  assert.deepEqual(results.excerpts.map((x) => x.page.number), [1]);
  console.log('PASS scoped read authorization and relevant search excerpts');

  await submit('Resuma em uma nova página', call('create_text_page', { text: 'Summary\nTen' }));
  assert.equal(await c.frame.locator('.lc-thumb').count(), 2);
  await confirm(); await done(); await visible(c, 'Ten'); await select(peerCanvas, 3); await visible(peerCanvas, 'Summary');
  // Chat-style Markdown: a single newline is a line break inside the paragraph.
  assert.match(await peerCanvas.frame.locator('.ProseMirror p').first().innerHTML(), /^Summary<br>Ten/);
  await add('Whiteboard');
  await c.frame.locator('.excalidraw').waitFor({ state: 'attached' });
  await submit('Adicione um título ao quadro', call('add_board_text', { target: 'active', text: 'Board exercise\n7 + 3' }));
  await confirm(); await done();
  await select(peerCanvas, 4);
  const sceneHas = (s) => window.__excalidrawAPI?.getSceneElements().some((e) => e.type === 'text' && e.text === s);
  await peerCanvas.get().waitForFunction(sceneHas, 'Board exercise\n7 + 3');
  await c.get().waitForFunction(sceneHas, 'Board exercise\n7 + 3');
  await submit('Explique o exercício no quadro', look(), text('Seven plus three equals ten.'));
  await done();
  assert.equal(pictures().length, 1); assert.match(pictures()[0].image_url, /^data:image\/jpeg;base64,/);
  assert.equal(snap().page.kind, 'whiteboard'); assert.match(snap().content, /Board exercise/);
  assert.ok(!JSON.stringify(requests.at(-1)).includes(pageTwo));
  assert.ok(!JSON.stringify(requests.at(-1)).includes(hidden));
  console.log('PASS new text page and Excalidraw element visible on both participants; no previous-page context');

  await submit('O que mudou no quadro?', call('read_page_history', {}), text('The exercise was added.'));
  await done();
  const boardHistory = JSON.parse(requests.at(-1).input.at(-1).output);
  assert.equal(boardHistory.versions[0].content, '');
  assert.match(boardHistory.versions.at(-1).content, /Board exercise/);
  assert.ok(!JSON.stringify(requests.at(-1)).includes(pageTwo));
  console.log('PASS whiteboard history preserves the opening snapshot');
  // Freehand annotations carry no readable text. Check there are pixels even if
  // Excalidraw cannot export the full scene.
  await c.frame.getByRole('button', { name: 'Draw (P)', exact: true }).dispatchEvent('click');
  const drawing = await c.frame.locator('.excalidraw canvas.interactive').boundingBox();
  await a.page.mouse.move(drawing.x + 110, drawing.y + 110);
  await a.page.mouse.down();
  await a.page.mouse.move(drawing.x + 145, drawing.y + 165, { steps: 8 });
  await a.page.mouse.move(drawing.x + 220, drawing.y + 85, { steps: 8 });
  await a.page.mouse.up();
  await c.get().waitForFunction(() => window.__excalidrawAPI.getSceneElements().some((e) => e.type === 'freedraw'));
  await submit('O que significa essa anotação à mão?', look(), text('The annotation is a check mark.')); await done();
  assert.match(snap().content, /freedraw/);
  assert.equal(pictures().length, 1);
  assert.equal(pictures()[0].detail, 'high');
  const activity = chat.locator('.as-activity').last();
  await activity.locator('summary').click();
  await activity.getByText('Whiteboard image included', { exact: true }).waitFor();
  await activity.locator('summary').click();
  assert.ok(!JSON.stringify(requests.at(-1)).includes(hidden));

  await c.get().evaluate(() => {
    window.__originalToBlob = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = () => { throw new Error('Fixture export failure'); };
  });
  try {
    await submit('Pode ver o traço?', look(), text('I see the drawing in the visible area.')); await done();
    assert.deepEqual(snap().limitations, ['The image shows the visible area of the board.']);
    assert.equal(pictures().length, 1);
    const darkPixels = await c.get().evaluate(async (url) => {
      const image = new Image(); image.src = url; await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
      const context = canvas.getContext('2d');
      context.drawImage(image, 0, 0);
      const rgba = context.getImageData(0, 0, canvas.width, canvas.height).data;
      let dark = 0;
      for (let i = 0; i < rgba.length; i += 4) if (rgba[i] < 160 && rgba[i + 1] < 160 && rgba[i + 2] < 160) dark++;
      return dark;
    }, pictures()[0].image_url);
    assert.ok(darkPixels > 50, 'Expected visible strokes, got ' + darkPixels + ' dark pixels');
  } finally {
    await c.get().evaluate(() => { HTMLCanvasElement.prototype.toBlob = window.__originalToBlob; });
  }
  console.log('PASS high-detail handwriting capture and viewport fallback when scene export fails');


  // Explicit inactive destination. Reject guesses, choose the page locally, then preview.
  await submit('Adicione uma frase nas anotações', call('append_text', { target: 'notes', text: 'Chosen destination' }));
  await chat.getByRole('button', { name: 'Page 2 (text)', exact: true }).click();
  await confirm(); await done(); await select(peerCanvas, 2); await visible(peerCanvas, 'Chosen destination');
  await submit('Edite o quadro', call('add_board_text', { target: 'active', text: 'stale write' }));
  await chat.locator('.as-review pre').waitFor();
  await select(c, 2); await visible(c, 'Chosen destination');
  await confirm();
  await chat.getByRole('alert').filter({ hasText: /destination changed/i }).waitFor();
  console.log('PASS explicit inactive target, clarification and stale preview rejection');

  await submit('Adicione texto com um modelo sem tools', { rejectTools: true }, text(JSON.stringify({ tool: 'append_text', args: { target: 'active', text: 'Fallback text' } })));
  await confirm(); await done(); await visible(peerCanvas, 'Fallback text');
  assert.equal(requests.at(-1).tools, undefined);
  await submit('Validação', call('append_text', { target: 'active', text: 'bad', extraneous: true }));
  await chat.getByRole('alert').filter({ hasText: /Invalid Canvas tool arguments/ }).waitFor();
  assert.equal(await chat.locator('.as-review').count(), 0);
  await submit('Stream parcial', { ...call('create_text_page', { text: 'bad' }), incomplete: true });
  await done(); assert.equal(await c.frame.locator('.lc-thumb').count(), 4);
  console.log('PASS compatible text protocol, strict arguments and incomplete stream');

  // Insert a real image node using the existing editor's file picker.
  await c.frame.locator('input[type=file][accept^="image"]').setInputFiles({ name: 'pixel.png', mimeType: 'image/png', buffer: fs.readFileSync(path.join(ext, 'assets/icon-16.png')) });
  await c.frame.locator('.ProseMirror img').waitFor({ state: 'attached' });
  await submit('Descreva a página com imagem', look(), text('Image pixels were not read.')); await done();
  assert.equal(pictures().length, 1, JSON.stringify(snap()));
  assert.ok(!JSON.stringify(snap()).includes('data:image'));
  await c.frame.locator('.ProseMirror').fill('Q'.repeat(13000));
  await submit('Resumo parcial', look(), text('The page was truncated.')); await done();
  assert.equal(pictures().length, 0); assert.equal(snap().truncated, true); assert.equal(snap().content.length, 12000);
  await c.frame.locator('input[type=file][accept*="pdf"]').setInputFiles({ name: 'worksheet.pdf', mimeType: 'application/pdf', buffer: require('./pdf-fixture.cjs')(true) });
  await c.get().waitForFunction(() => document.querySelector('.lc-thumb[data-active=true] .lc-thumb__footer p')?.ariaLabel.includes('PDF'));
  await c.frame.getByRole('toolbar', { name: 'PDF tools' }).waitFor({ state: 'attached' });
  await submit('O que contém este PDF?', look(), text('FIRST_PDF_PAGE_SENTINEL')); await done();
  assert.equal(snap().page.kind, 'pdf'); assert.equal(pictures().length, 1); assert.deepEqual(snap().limitations, []);
  assert.match(snap().content, /PDF page 1/); assert.ok(!JSON.stringify(requests.at(-1)).includes('QQQQ'));
  const firstImage = pictures()[0].image_url;
  await c.frame.getByRole('button', { name: 'Next page' }).dispatchEvent('click');
  await c.get().waitForFunction(() => document.querySelector('.lc-pdf-nav__input')?.value === '2');
  await submit('E nesta página?', look(), text('Second PDF page.')); await done();
  assert.equal(snap().pdfPage, 2); assert.equal(pictures().length, 1);
  assert.notEqual(pictures()[0].image_url, firstImage);
  assert.ok(!JSON.stringify(requests.at(-1)).includes('FIRST_PDF_PAGE_SENTINEL'));
  await select(c, 2); await visible(c, 'QQQQ');
  await submit('O que mudou desde que voltei a esta página?', call('read_page_history', {}), text('No changed versions in this visit.'));
  await done();
  const reopenedHistory = JSON.parse(requests.at(-1).input.at(-1).output);
  assert.equal(reopenedHistory.versions.length, 1);
  assert.equal(reopenedHistory.versions[0].truncated, true);

  const studyTitle = 'Practice with the active page';
  const exercise = { type: 'exercise', prompt: 'What is 7 + 3?', choices: ['9', '10', '11'], correctIndex: 1, explanation: 'Adding three to seven gives ten.' };
  const flashcard = { type: 'flashcard', prompt: 'What operation combines two quantities?', answer: 'Addition' };
  const study = { title: studyTitle, placement: 'new_page', blocks: [exercise, flashcard] };
  const toolName = 'create_interactive_study_page';
  const chooseStudy = async () => {
    // Study material is asked for in the chat (the Study material button was removed).
    await submit('Crie exercícios interativos de múltipla escolha sobre a página ativa em uma nova página.', call(toolName, study));
    const preview = await chat.locator('.as-review pre').textContent();
    for (const literal of [studyTitle, exercise.prompt, '2. 10', exercise.explanation, flashcard.prompt, flashcard.answer]) {
      assert.ok(preview.includes(literal));
    }
    assert.equal(await c.frame.locator('.lc-thumb').count(), 5);
  };
  await chooseStudy();
  await chat.getByRole('button', { name: 'Cancel', exact: true }).click(); await done();
  await chooseStudy();
  await confirm(); await done();
  await c.frame.getByRole('heading', { name: studyTitle }).waitFor();
  await peerCanvas.frame.locator('.lc-thumb').nth(5).waitFor({ state: 'attached' });
  await select(peerCanvas, 6);
  await peerCanvas.frame.getByRole('heading', { name: studyTitle }).waitFor();
  const localStudy = c.frame.getByRole('region', { name: 'Study mode' });
  const peerStudy = peerCanvas.frame.getByRole('region', { name: 'Study mode' });
  await localStudy.waitFor();
  const peerOpen = peerCanvas.frame.getByRole('button', { name: `Open ${studyTitle}`, exact: true });
  await peerOpen.waitFor();
  assert.equal(await peerCanvas.frame.locator('.ProseMirror .lc-study-preview').count(), 1);
  assert.equal(await peerCanvas.frame.locator('.ProseMirror [data-lc-study]:visible').count(), 0);
  await peerOpen.click();
  await localStudy.getByRole('button', { name: /^A\. 9$/ }).click();
  await localStudy.getByRole('status').filter({ hasText: 'Not quite' }).waitFor();
  await localStudy.getByText(exercise.explanation, { exact: true }).waitFor();
  await localStudy.getByRole('button', { name: 'Next', exact: true }).click();
  await peerStudy.getByRole('button', { name: 'Next', exact: true }).click();
  const cardName = `${flashcard.prompt}. Reveal the answer`;
  await localStudy.getByRole('button', { name: cardName, exact: true }).click();
  await localStudy.getByRole('button', { name: `Answer: ${flashcard.answer}. Show the question`, exact: true }).waitFor();
  await localStudy.getByRole('button', { name: 'Got it', exact: true }).click();
  await localStudy.getByText('Session complete', { exact: true }).waitFor();
  await localStudy.getByText('1 correct', { exact: true }).waitFor();
  await peerStudy.getByRole('button', { name: cardName, exact: true }).waitFor();
  assert.equal(await peerStudy.locator('.lc-score--right').textContent(), '0');
  await localStudy.getByRole('button', { name: 'Review', exact: true }).click();
  await localStudy.getByRole('status').filter({ hasText: 'Not quite' }).waitFor();
  await submit('Leia os flashcards e exercícios desta página.', look(), text('There are two study blocks.')); await done();
  assert.match(snap().content, /What is 7 \+ 3/);
  assert.ok(snap().content.includes(flashcard.answer));
  await localStudy.getByRole('button', { name: 'Close study mode' }).click();
  await c.frame.getByRole('button', { name: `Open ${studyTitle}`, exact: true }).waitFor();
  await peerStudy.getByRole('button', { name: 'Close study mode' }).click();
  console.log('PASS study mode automatic opening, navigation, reveal and independent progress');

  await submit('Proposta inválida', call(toolName, { ...study, blocks: [{ ...exercise, correctIndex: 8 }] }));
  await chat.getByRole('alert').filter({ hasText: /interactive study proposal is invalid/ }).waitFor();
  assert.equal(await chat.locator('.as-review').count(), 0);

  const extra = { type: 'flashcard', prompt: 'What is the resulting total?', answer: 'Ten' };
  await submit('Adicione um flashcard nesta página', call(toolName, { title: 'Extra review', placement: 'active_page', blocks: [extra] }));
  await chat.getByRole('button', { name: 'Confirm edit' }).waitFor();
  assert.ok(requests.at(-1).tools[0].tools.some((tool) => tool.name === toolName));
  assert.ok(!requests.at(-1).tools[0].tools.some((tool) => tool.name === 'create_text_page' || tool.name === 'create_study_page'));
  await confirm(); await done();
  assert.equal(await c.frame.locator('.lc-thumb').count(), 6);
  await localStudy.getByRole('button', { name: `${extra.prompt}. Reveal the answer`, exact: true }).waitFor();
  await peerCanvas.frame.getByRole('button', { name: 'Open Extra review', exact: true }).waitFor();
  console.log('PASS invalid payload rejection and insertion into the existing text page');

  if (process.env.MEET_LEGACY_EXTENSION) {
    const legacyCredential = await post('/join', { invite: owner.invite });
    const legacy = await openBrowser('legacy', legacyCredential, process.env.MEET_LEGACY_EXTENSION);
    const legacyCanvas = await openFrame(legacy.page, 'Canvas', '/canvas/meet.html');
    await legacyCanvas.frame.locator('.lc-thumb').nth(5).waitFor({ state: 'attached' });
    await select(legacyCanvas, 6);
    await visible(legacyCanvas, exercise.prompt);
    await visible(legacyCanvas, flashcard.answer);
    assert.equal(await legacyCanvas.frame.getByRole('radio').count(), 0);
    await c.frame.getByRole('region', { name: 'Study mode' }).waitFor();
    console.log('PASS older editor displays the shared study blocks as text');
  }


  // Open the persisted state again on the second participant.
  await peerCanvas.get().waitForFunction(async (key) => (await chrome.storage.local.get(key))[key]?.some((p) => p.scene?.elements?.some((e) => e.text?.startsWith('Board exercise'))), 'canvas:' + meeting);
  await b.page.reload();
  const restored = await openFrame(b.page, 'Canvas', '/canvas/meet.html');
  await select(restored, 4); await restored.get().waitForFunction(sceneHas, 'Board exercise\n7 + 3');
  await select(restored, 6);
  await restored.frame.getByRole('button', { name: 'Open Extra review', exact: true }).waitFor();
  console.log('PASS truncation, PDF limitation, storage and reload including interactive blocks');

  await select(c, 2);
  await submit('Abra uma página com estes pares de notas', call('create_text_page', {
    text: 'Notas antigas\n1. Frente: O que é o bojo?\nVerso: Região central densa.\n\n2. Frente: Onde estamos?\nVerso: No disco galáctico.',
  }));
  await confirm(); await done();
  const oldDeck = c.frame.getByRole('region', { name: 'Study mode' });
  const legacyOpen = c.frame.getByRole('button', { name: 'Open Flashcards', exact: true });
  await legacyOpen.click();
  await oldDeck.getByRole('button', { name: 'O que é o bojo?. Reveal the answer', exact: true }).click();
  await oldDeck.getByRole('button', { name: 'Answer: Região central densa.. Show the question', exact: true }).waitFor();
  await oldDeck.getByRole('button', { name: 'Got it', exact: true }).click();
  await oldDeck.getByRole('button', { name: 'Onde estamos?. Reveal the answer', exact: true }).waitFor();
  await oldDeck.getByRole('button', { name: 'Close study mode' }).click();
  await legacyOpen.waitFor();
  // Markdown keeps the numbered pairs as an ordered list.
  await c.frame.locator('.ProseMirror ol.lc-study-source li').first().filter({ hasText: 'Frente: O que é o bojo?' }).waitFor({ state: 'attached' });
  console.log('PASS legacy Frente/Verso deck opens from its preview and preserves the original text');

  await add('Text page');
  await c.frame.locator('.lc-thumb[data-active="true"]').last().waitFor();
  await c.get().waitForFunction(() => document.querySelector('.ProseMirror')?.textContent === '');
  const grammar = {
    title: 'Sleep versus slept', placement: 'new_page',
    blocks: [{ type: 'exercise', prompt: 'Yesterday I ___ for eight hours.', choices: ['sleep', 'slept'], correctIndex: 1, explanation: 'Yesterday calls for the past tense.' }],
  };
  await submit('Crie exercícios de múltipla escolha sobre sleep vs slept em inglês.', call(toolName, grammar));
  await chat.getByRole('button', { name: 'Confirm edit' }).waitFor();
  assert.match(note(), /is empty\.$/);
  await confirm(); await done();
  const grammarMode = c.frame.getByRole('region', { name: 'Study mode' });
  await grammarMode.getByRole('heading', { name: grammar.title }).waitFor();
  await grammarMode.getByRole('button', { name: /^B\. slept$/ }).click();
  await grammarMode.getByRole('status').filter({ hasText: 'Correct!' }).waitFor();
  console.log('PASS explicit study topic works with a blank Canvas');


}
main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(async () => {
  for (const ctx of contexts) await ctx.close().catch(() => {});
  try { process.kill(-worker.pid, 'SIGTERM'); } catch {}
  fs.rmSync(tmp, { recursive: true, force: true });
});
