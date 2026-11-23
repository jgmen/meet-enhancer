/* Captions from Meet Enhancer's live transcription.

   Meet's captions stay the master switch: its CC button, the C key and its tray turn them on and
   off, and the size and color chosen in Meet apply. What changes is who writes them, a preference
   kept in chrome.storage.local (meetCaptions.provider):
   - 'meet': Meet's own captions, untouched;
   - 'enhancer': the transcript of meet-transcript-ui.js (local Whisper). It needs the transcription
     running; while it is stopped Meet's own captions show. Starting the transcription chooses it.
   Ours do not use the tall area Meet reserves under the stage: that area is folded away and the
   captions float, compact, over the bottom of the stage, on a plate, like video subtitles. They step
   aside while one of Meet's menus or trays is open over them.
   The choice is made only in the extension's settings popup (content.js answers MEET_CAPTIONS_*);
   Meet's captions tray is left as Meet made it.

   Measured in a real call on 2026-11-22: Meet's caption sizes are 20, 22, 24 (default), 28, 32 and
   48 px; colors are plain white, black, blue, green, red, yellow, cyan and magenta. */
(() => {
  'use strict';
  const STORE = 'meetCaptions';
  const STYLE_STORE = 'meetCaptionsStyle';
  // A caption stays this long after its last words, like Meet's.
  const HOLD_MS = 8000;
  const MAX_BLOCKS = 2;
  const MAX_LINES = 2;
  const NAME_SCALE = 0.6;
  const HIDE_ATTR = 'data-meet-enhancer-captions';
  const AREA_ATTR = 'data-meet-enhancer-captions-area';
  const DEFAULT_STYLE = { fontSize: 24, color: 'rgb(255, 255, 255)', fontFamily: 'Roboto, Arial, sans-serif' };
  // The plates the captions sit on: dark, or light for text that would not read on dark.
  const PLATE_DARK = 'rgb(32, 33, 36)';

  // ---- Pure parts (tests/extension/captions.test.cjs) --------------------------------------------
  /** Which captions show: Meet Enhancer's only while the transcription runs. */
  function effective({ provider, running }) { return provider === 'enhancer' && running ? 'enhancer' : 'meet'; }

  /** Recent transcript entries ({ id, speaker, self, text, final, start, seenAt }) as caption blocks:
      consecutive words of the same person in one block, the last `max` blocks, nothing older than
      `hold` ms since it last changed. */
  function blocks(entries, { now = Date.now(), hold = HOLD_MS, max = MAX_BLOCKS } = {}) {
    const fresh = entries.filter((e) => e?.text && now - (e.seenAt ?? 0) <= hold).sort((a, b) => a.start - b.start);
    const out = [];
    for (const e of fresh) {
      const key = `${e.self ? 'self' : 'call'}:${e.speaker || ''}`;
      const last = out[out.length - 1];
      if (last?.key === key) {
        last.text += ` ${e.text}`;
        last.final = last.final && !!e.final;
        last.seenAt = Math.max(last.seenAt, e.seenAt ?? 0);
        last.ids.push(e.id);
      } else {
        out.push({ key, name: e.speaker || null, self: !!e.self, text: e.text, final: !!e.final, seenAt: e.seenAt ?? 0, ids: [e.id] });
      }
    }
    return out.slice(-max);
  }

  /** 'rgb(1, 2, 3)' / 'rgba(1, 2, 3, .5)' / '#123456' -> [r, g, b, a] or null. */
  function parseColor(value) {
    const v = String(value || '').trim();
    let m = v.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/i);
    if (m) { const a = m[4] == null ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : +m[4]; return [+m[1], +m[2], +m[3], a]; }
    m = v.match(/^#([\da-f]{6})$/i);
    if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)).concat(1);
    return null;
  }
  function luminance(rgb) {
    const [r, g, b] = rgb.slice(0, 3).map((c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  /** WCAG contrast ratio of two colors (1 to 21). */
  function contrast(a, b) {
    const x = luminance(a), y = luminance(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  }
  /** A plate behind the text when its color would not read on what is behind: 'dark', 'light' or null. */
  function plateFor(text, behind) {
    const t = parseColor(text), b = parseColor(behind);
    if (!t || !b) return null;
    if (contrast(t, b) >= 3) return null;
    return luminance(t) > 0.4 ? 'dark' : 'light';
  }
  /** The plate under captions floating over video: dark, unless the text would not read on it. */
  const plateOf = (text) => (plateFor(text, PLATE_DARK) === 'light' ? 'light' : 'dark');

  const api = { effective, blocks, parseColor, contrast, plateFor, plateOf, HOLD_MS, MAX_BLOCKS, NAME_SCALE };
  if (typeof module === 'object' && module.exports) { module.exports = api; return; }

  // ---- In Meet ------------------------------------------------------------------------------------
  const PT = /^pt(?:-|$)/i.test(document.documentElement.lang || navigator.language);
  const tr = (en, pt) => (PT ? pt : en);
  const CSS = `
    :host { all: initial; position: fixed; z-index: 2147483646; display: block; pointer-events: none; transition: opacity 120ms; }
    :host([hidden]) { display: none; }
    :host([data-covered]) { opacity: 0; }
    * { box-sizing: border-box; }
    [hidden] { display: none !important; }
    /* One plate for everyone speaking, as wide as the longest line. */
    .area { width: fit-content; max-width: min(100%, 38em); margin: 0 auto; display: flex; flex-direction: column; gap: .3em; padding: .3em .65em .4em; border-radius: .5em;
      font-size: var(--size); }
    .area:empty { display: none; }
    .area.plate-dark { background: rgba(32, 33, 36, .82); }
    .area.plate-light { background: rgba(255, 255, 255, .9); }
    .block { color: var(--color); font-family: var(--family); line-height: 1.3; }
    .name { font-size: ${NAME_SCALE}em; font-weight: 500; line-height: 1.4; opacity: .8; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    /* The last lines only; older ones leave at the top. */
    .text { max-height: calc(1.3em * ${MAX_LINES}); overflow: hidden; display: flex; flex-direction: column; justify-content: flex-end; overflow-wrap: anywhere; }
    .chip { display: flex; align-items: center; width: fit-content; max-width: 100%; margin: 0 auto; padding: 6px 14px; border-radius: 16px;
      background: rgba(32, 33, 36, .88); color: #e3e3e3; font: 400 13px/20px "Google Sans Text", Roboto, Arial, sans-serif; }
    .chip span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  `;
  function el(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (value === undefined || value === false || value === null) continue;
      if (key === 'class') node.className = value;
      else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value === true ? '' : value);
    }
    node.append(...children.filter((c) => c != null && c !== false));
    return node;
  }
  const nameOf = (block) => block.name || (block.self ? tr('You', 'Você') : tr('Participant', 'Participante'));
  const overlap = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

  function start({ transcriber }) {
    let provider = 'enhancer', style = { ...DEFAULT_STYLE };
    // 'starting': starting the transcription from the settings popup.
    let pending = null;
    let wasRunning = transcriber.running();
    const seenAt = new Map();
    void chrome.storage.local.get([STORE, STYLE_STORE]).then((stored) => {
      if (stored?.[STORE]?.provider === 'meet') provider = 'meet';
      if (stored?.[STYLE_STORE] && typeof stored[STYLE_STORE] === 'object') style = { ...style, ...stored[STYLE_STORE] };
      schedule(true);
    }).catch(() => {});
    function onStorage(changes, area) {
      if (area !== 'local' || !changes[STORE]) return;
      provider = changes[STORE].newValue?.provider === 'meet' ? 'meet' : 'enhancer';
      schedule(true);
    }
    chrome.storage.onChanged.addListener(onStorage);

    function save(next) {
      provider = next; schedule(true);
      return chrome.storage.local.set({ [STORE]: { provider } }).catch(() => {});
    }
    /** Sets the source. Meet Enhancer needs the transcription running. */
    async function choose(next) {
      next = next === 'enhancer' ? 'enhancer' : 'meet';
      if (next === 'enhancer' && !transcriber.running()) return { ok: false, error: 'needs-transcription' };
      pending = null;
      await save(next);
      return { ok: true };
    }
    /** Starts the transcription (with the Transcribe window's settings), then uses its captions. */
    async function startAndChoose() {
      if (pending === 'starting') return { ok: false, error: 'busy' };
      pending = 'starting';
      const ok = await transcriber.start().catch(() => false);
      if (!ok) { pending = null; return { ok: false, error: 'start-failed' }; }
      return choose('enhancer');
    }

    // The transcript, with when each entry last changed here.
    const unsubscribe = transcriber.subscribe((change) => {
      const now = Date.now();
      if (change.t === 'entry') seenAt.set(change.entry.id, now);
      else if (change.t === 'remove') seenAt.delete(change.id);
      else if (change.t === 'status') {
        const running = transcriber.running();
        // Starting the transcription, from anywhere, makes its captions the ones shown.
        if (running && !wasRunning) { pending = null; if (provider !== 'enhancer') void save('enhancer'); }
        wasRunning = running;
        schedule(true);
        return;
      } else if (change.t !== 'snapshot') return;
      schedule();
    });

    // ---- Meet's captions area: folded away while ours show ----
    const sheet = el('style', {}, `html[${HIDE_ATTR}] [${AREA_ATTR}] { display: none !important; }`);
    document.head.append(sheet);
    // The box Meet reserves for its captions: the outermost one around the captions region that holds
    // neither the stage, a tile nor the call controls, and is not most of the window's height.
    let areaNode = null;
    function meetArea(region) {
      if (!region) return null;
      // Found once while it shows: folded, its ancestors measure differently.
      if (areaNode?.isConnected && areaNode.contains(region)) return areaNode;
      const stage = MeetMap.stage(), leave = MeetMap.leave();
      let found = region.parentElement || region;
      for (let p = found.parentElement; p && p !== document.body; p = p.parentElement) {
        if ((stage && p.contains(stage)) || (leave && p.contains(leave)) || p.querySelector(MeetMap.SEL.tile)) break;
        if (p.getBoundingClientRect().height > innerHeight * 0.5) break;
        found = p;
      }
      return found;
    }
    function markArea(node) {
      if (node === areaNode) return;
      areaNode?.removeAttribute(AREA_ATTR);
      areaNode = node;
      areaNode?.setAttribute(AREA_ATTR, '');
    }

    // Meet's size, color and font, from its own caption blocks (also while hidden), kept for when
    // no one has spoken yet.
    let saveStyle = 0;
    function readMeetStyle(region) {
      const text = MeetMap.captions.blocks(region)[0]?.lastElementChild;
      if (!text) return;
      const cs = getComputedStyle(text);
      const next = { fontSize: parseFloat(cs.fontSize) || DEFAULT_STYLE.fontSize, color: cs.color || DEFAULT_STYLE.color, fontFamily: cs.fontFamily || DEFAULT_STYLE.fontFamily };
      if (next.fontSize === style.fontSize && next.color === style.color && next.fontFamily === style.fontFamily) return;
      style = next;
      clearTimeout(saveStyle);
      saveStyle = setTimeout(() => { void chrome.storage.local.set({ [STYLE_STORE]: style }).catch(() => {}); }, 1000);
    }

    // ---- Our captions, floating over the bottom of the stage ----
    const host = el('meet-enhancer-captions', { hidden: true });
    const shadow = host.attachShadow({ mode: 'open' });
    const area = el('div', { class: 'area', role: 'region', 'aria-label': tr('Captions by Meet Enhancer', 'Legendas do Meet Enhancer'), 'aria-live': 'polite' });
    const chip = el('div', { class: 'chip', hidden: true, role: 'status' });
    shadow.append(el('style', {}, CSS), area);
    area.after(chip);
    document.body.append(host);

    function chipText() {
      const m = transcriber.status().model || {};
      if (m.state === 'loading') {
        return m.total ? tr(`Captions: downloading the speech model · ${Math.floor(m.progress || 0)}%`, `Legendas: baixando o modelo de fala · ${Math.floor(m.progress || 0)}%`)
          : tr('Captions: preparing the speech model…', 'Legendas: preparando o modelo de fala…');
      }
      if (m.state === 'error') return tr('Captions: the speech model could not load. See Transcribe.', 'Legendas: o modelo de fala não carregou. Veja em Transcrever.');
      return '';
    }

    let drawn = '';
    function draw(now) {
      const list = blocks(transcriber.entries().map((e) => ({ ...e, seenAt: seenAt.get(e.id) ?? 0 })), { now });
      const plate = plateOf(style.color);
      const signature = JSON.stringify([plate, style, list.map((b) => [b.key, b.text])]);
      if (signature === drawn) return;
      drawn = signature;
      area.className = `area plate-${plate}`;
      host.style.setProperty('--size', `${style.fontSize}px`);
      host.style.setProperty('--color', style.color);
      host.style.setProperty('--family', style.fontFamily);
      area.replaceChildren(...list.map((b) => el('div', { class: 'block', 'data-self': b.self ? 'true' : null },
        el('div', { class: 'name' }, nameOf(b)),
        el('div', { class: 'text' }, el('span', {}, b.text)))));
    }
    // Centered on the stage, its bottom just above Meet's call controls.
    function place() {
      const stage = MeetMap.stage()?.getBoundingClientRect();
      const controls = MeetMap.REGIONS.controls()?.getBoundingClientRect();
      const left = stage?.width > 200 ? stage.left : 0, width = stage?.width > 200 ? stage.width : innerWidth;
      const bottom = Math.max(0, innerHeight - (controls?.height ? controls.top : innerHeight - 88)) + 12;
      const pad = Math.min(48, width * 0.05);
      Object.assign(host.style, { left: `${left + pad}px`, width: `${Math.max(120, width - 2 * pad)}px`, bottom: `${bottom}px`, top: 'auto' });
    }
    // Meet's menus and trays open over the call: the captions step aside under them.
    function covered() {
      const r = host.getBoundingClientRect();
      if (!r.height) return false;
      return MeetMap.popups().some((p) => overlap(p.getBoundingClientRect(), r));
    }

    // ---- Update ----
    let frame = 0, chipSaid = '';
    function update() {
      frame = 0;
      const on = MeetMap.captions.on();
      const region = MeetMap.captions.region();
      const ours = on && effective({ provider, running: transcriber.running() }) === 'enhancer';
      readMeetStyle(region);
      markArea(ours ? meetArea(region) : null);
      document.documentElement.toggleAttribute(HIDE_ATTR, ours && !!areaNode);
      if (!ours) { host.hidden = true; return; }
      place();
      draw(Date.now());
      const said = chipText();
      chip.hidden = !said || area.childElementCount > 0;
      if (said !== chipSaid) chip.replaceChildren(el('span', {}, said));
      chipSaid = said;
      host.hidden = !area.childElementCount && chip.hidden;
      host.toggleAttribute('data-covered', !host.hidden && covered());
    }
    function schedule(force = false) {
      if (force) drawn = '';
      if (!frame) frame = requestAnimationFrame(update);
    }
    // Captions expire and the stage moves with Meet's layout: a light check twice a second.
    const timer = setInterval(() => schedule(), 500);
    addEventListener('resize', onResize);
    function onResize() { schedule(); }
    // Meet's captions button and its menus change state between checks: follow them at once.
    const observer = new MutationObserver(() => schedule());
    observer.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['aria-pressed', 'aria-expanded'] });
    schedule();

    return {
      choose,
      startAndChoose,
      status() {
        const t = transcriber.status();
        return { provider, running: transcriber.running(), state: t.state, model: t.model?.state ?? 'none', queue: t.queue ?? 0,
          sources: (t.sources || []).map((x) => ({ kind: x.kind, name: x.name, talking: !!x.talking })),
          on: MeetMap.captions.on(), showing: effective({ provider, running: transcriber.running() }), inCall: !!MeetMap.leave() };
      },
      stop() {
        clearInterval(timer);
        clearTimeout(saveStyle);
        cancelAnimationFrame(frame);
        observer.disconnect();
        removeEventListener('resize', onResize);
        chrome.storage.onChanged.removeListener(onStorage);
        unsubscribe();
        document.documentElement.removeAttribute(HIDE_ATTR);
        markArea(null);
        sheet.remove(); host.remove();
      },
    };
  }

  globalThis.MeetCaptions = { ...api, start };
})();
