/* Captions from Meet Enhancer's live transcription, drawn where Meet shows its own.

   Meet's captions stay the master switch: its CC button, the C key and its tray turn them on and
   off, Meet reserves the area under the stage for them, and the size and color chosen in Meet apply.
   What changes is who writes them, a preference kept in chrome.storage.local (meetCaptions.provider):
   - 'meet': Meet's own captions, untouched;
   - 'enhancer': Meet's text is hidden and the transcript of meet-transcript-ui.js (local Whisper) is
     drawn in the same area with the same look. It needs the transcription running: it can only be
     chosen then, and while the transcription is stopped Meet's own captions show again.
   The choice is offered under the buttons of Meet's captions tray and in the settings popup
   (content.js answers MEET_CAPTIONS_*).

   Measured in a real call on 2026-11-22: Meet's caption sizes are 20, 22, 24 (default), 28, 32 and
   48 px with the name at 0.67 of that; colors are plain white, black, blue, green, red, yellow, cyan
   and magenta. Meet's light theme (theme.js) puts the area on a light background, so a plate is
   added when the chosen color would not read on it. */
(() => {
  'use strict';
  const STORE = 'meetCaptions';
  const STYLE_STORE = 'meetCaptionsStyle';
  // A caption stays this long after its last words, like Meet's.
  const HOLD_MS = 8000;
  const MAX_BLOCKS = 2;
  const NAME_SCALE = 0.67;
  const HIDE_ATTR = 'data-meet-enhancer-captions';
  const DEFAULT_STYLE = { fontSize: 24, color: 'rgb(255, 255, 255)', fontFamily: 'Roboto, Arial, sans-serif' };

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

  const api = { effective, blocks, parseColor, contrast, plateFor, HOLD_MS, MAX_BLOCKS, NAME_SCALE };
  if (typeof module === 'object' && module.exports) { module.exports = api; return; }

  // ---- In Meet ------------------------------------------------------------------------------------
  const PT = /^pt(?:-|$)/i.test(document.documentElement.lang || navigator.language);
  const tr = (en, pt) => (PT ? pt : en);
  const CSS = `
    :host { all: initial; position: fixed; z-index: 1; display: block; pointer-events: none; }
    :host([hidden]) { display: none; }
    * { box-sizing: border-box; }
    [hidden] { display: none !important; }
    .area { position: absolute; inset: 0; padding: 0 16px; display: flex; flex-direction: column; justify-content: flex-end; overflow: hidden;
      -webkit-mask-image: linear-gradient(to bottom, transparent 0, #000 20px); mask-image: linear-gradient(to bottom, transparent 0, #000 20px); }
    .block { position: relative; flex: none; width: min(100%, 1680px); margin: 0 auto; padding: 0 8px 8px 52px;
      color: var(--color); font-family: var(--family); font-size: var(--size); line-height: 1.25; }
    .plate-dark .block, .plate-light .block { margin-bottom: 6px; padding: 8px 14px 10px 60px; border-radius: 12px; }
    .plate-dark .block { background: rgba(32, 33, 36, .92); }
    .plate-light .block { background: rgba(255, 255, 255, .94); }
    .avatar { position: absolute; left: 0; top: 0; width: 40px; height: 40px; display: grid; place-items: center; border-radius: 50%;
      background: #5f6368; color: #fff; font: 500 18px/1 "Google Sans", Roboto, Arial, sans-serif; }
    .plate-dark .avatar, .plate-light .avatar { left: 10px; top: 8px; }
    .name { font-size: calc(var(--size) * ${NAME_SCALE}); font-weight: 500; line-height: 1.2; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    /* The last lines that fit (--lines, up to three); older ones leave at the top, as in Meet. */
    .text { max-height: calc(var(--size) * 1.25 * var(--lines, 3)); overflow: hidden; display: flex; flex-direction: column; justify-content: flex-end; overflow-wrap: anywhere; }
    .chip { position: absolute; top: 0; right: 16px; display: flex; align-items: center; gap: 8px; max-width: calc(100% - 32px); padding: 4px 6px 4px 12px;
      border-radius: 16px; background: var(--gm3-sys-color-surface-container-high, #282a2c); color: var(--gm3-sys-color-on-surface, #e3e3e3);
      font: 400 13px/20px "Google Sans Text", Roboto, Arial, sans-serif; pointer-events: auto; box-shadow: 0 1px 3px rgba(0,0,0,.3); }
    .chip span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .chip:not(:has(button)) { padding-right: 12px; }
    button { all: unset; flex: none; padding: 2px 10px; border-radius: 12px; color: var(--gm3-sys-color-primary, #a8c7fa); font-weight: 500; cursor: pointer; }
    button:hover { background: color-mix(in srgb, currentColor 10%, transparent); }
    button:focus-visible { outline: 2px solid currentColor; }
    button:disabled { opacity: .5; cursor: default; }
  `;
  // Like the pills of Meet's tray above it (measured: 32 px high, 8 px apart, the selected one with
  // radius 12 and the others 16; then 40 px of settings button at the right).
  const TRAY_CSS = `
    :host { all: initial; display: block; font: 500 14px/20px "Google Sans", Roboto, Arial, sans-serif; }
    * { box-sizing: border-box; }
    .row { display: flex; gap: 8px; padding: 4px 60px 4px 12px; }
    .row button { all: unset; flex: 1 1 0; display: flex; align-items: center; justify-content: center; gap: 6px; min-width: 0; height: 32px; padding: 0 12px;
      border-radius: 16px; background: var(--gm3-sys-color-surface-container-highest, #333537); color: var(--gm3-sys-color-on-surface, #e3e3e3);
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis; cursor: pointer; transition: border-radius 120ms; }
    .row button[aria-checked="true"] { border-radius: 12px; background: var(--gm3-sys-color-secondary-container, #004a77); color: var(--gm3-sys-color-on-secondary-container, #c2e7ff); }
    .row button:hover { background-image: linear-gradient(color-mix(in srgb, currentColor 8%, transparent), color-mix(in srgb, currentColor 8%, transparent)); }
    .row button:focus-visible { outline: 2px solid var(--gm3-sys-color-primary, #a8c7fa); outline-offset: 2px; }
    .row svg { width: 18px; height: 18px; fill: currentColor; flex: none; }
    .row button[aria-checked="false"] svg { display: none; }
    .hint { display: flex; align-items: center; gap: 12px; margin: 4px 12px 8px; padding: 8px 8px 8px 14px; border-radius: 12px;
      background: var(--gm3-sys-color-surface-container-highest, #333537); color: var(--gm3-sys-color-on-surface, #e3e3e3); font: 400 13px/18px "Google Sans Text", Roboto, Arial, sans-serif; }
    .hint span { flex: 1; }
    .hint button { all: unset; flex: none; padding: 6px 14px; border-radius: 16px; background: var(--gm3-sys-color-primary, #a8c7fa); color: var(--gm3-sys-color-on-primary, #062e6f);
      font: 500 13px/20px "Google Sans", Roboto, Arial, sans-serif; cursor: pointer; }
    .hint button:disabled { opacity: .5; cursor: default; }
    .hint button:focus-visible { outline: 2px solid var(--gm3-sys-color-primary, #a8c7fa); outline-offset: 2px; }
  `;
  const CHECK = 'M382-240 154-468l57-57 171 171 367-367 57 57-424 424Z';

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
  function check() {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg'); svg.setAttribute('viewBox', '0 -960 960 960'); svg.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS(ns, 'path'); p.setAttribute('d', CHECK); svg.append(p);
    return svg;
  }
  const nameOf = (block) => block.name || (block.self ? tr('You', 'Você') : tr('Participant', 'Participante'));
  const initial = (name) => (String(name).trim().match(/\p{L}|\p{N}/u)?.[0] || '?').toUpperCase();

  function start({ transcriber }) {
    let provider = 'meet', style = { ...DEFAULT_STYLE };
    // 'start': the person picked Meet Enhancer with the transcription stopped; 'starting': starting it.
    let pending = null;
    const seenAt = new Map();
    void chrome.storage.local.get([STORE, STYLE_STORE]).then((stored) => {
      if (stored?.[STORE]?.provider === 'enhancer') provider = 'enhancer';
      if (stored?.[STYLE_STORE] && typeof stored[STYLE_STORE] === 'object') style = { ...style, ...stored[STYLE_STORE] };
      schedule(true);
    }).catch(() => {});
    function onStorage(changes, area) {
      if (area !== 'local' || !changes[STORE]) return;
      provider = changes[STORE].newValue?.provider === 'enhancer' ? 'enhancer' : 'meet';
      if (provider === 'enhancer') pending = null;
      schedule(true);
    }
    chrome.storage.onChanged.addListener(onStorage);

    /** Sets the source. Meet Enhancer needs the transcription running. */
    async function choose(next) {
      next = next === 'enhancer' ? 'enhancer' : 'meet';
      if (next === 'enhancer' && !transcriber.running()) { pending = 'start'; schedule(true); return { ok: false, error: 'needs-transcription' }; }
      provider = next; pending = null; schedule(true);
      await chrome.storage.local.set({ [STORE]: { provider } }).catch(() => {});
      return { ok: true };
    }
    /** Starts the transcription (with the Transcribe window's settings), then uses its captions. */
    async function startAndChoose() {
      if (pending === 'starting') return { ok: false, error: 'busy' };
      pending = 'starting'; schedule(true);
      const ok = await transcriber.start().catch(() => false);
      if (!ok) { pending = 'start'; schedule(true); return { ok: false, error: 'start-failed' }; }
      return choose('enhancer');
    }

    // The transcript, with when each entry last changed here.
    const unsubscribe = transcriber.subscribe((change) => {
      const now = Date.now();
      if (change.t === 'entry') seenAt.set(change.entry.id, now);
      else if (change.t === 'remove') seenAt.delete(change.id);
      else if (change.t === 'status' && change.was?.state !== transcriber.status().state) { if (transcriber.running() && pending === 'starting') pending = null; schedule(true); return; }
      else if (change.t !== 'snapshot') return;
      schedule();
    });

    // ---- Meet's captions: hidden while ours show ----
    const sheet = el('style', {}, `html[${HIDE_ATTR}] :is(${MeetMap.SEL.captionsRegion}) > div:has(img) { visibility: hidden !important; }`);
    document.head.append(sheet);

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
    // The color behind the captions area (the first ancestor with a background).
    function behind(node) {
      for (let e = node; e && e.nodeType === 1; e = e.parentElement) {
        const c = parseColor(getComputedStyle(e).backgroundColor);
        if (c && c[3] > 0.5) return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
      }
      return 'rgb(19, 19, 20)';
    }

    // ---- Our captions, over the area Meet reserves ----
    const host = el('meet-enhancer-captions', { hidden: true });
    const shadow = host.attachShadow({ mode: 'open' });
    const area = el('div', { class: 'area', role: 'region', 'aria-label': tr('Captions by Meet Enhancer', 'Legendas do Meet Enhancer'), 'aria-live': 'polite' });
    const chip = el('div', { class: 'chip', hidden: true, role: 'status' });
    shadow.append(el('style', {}, CSS), area, chip);
    document.body.append(host);

    function chipContent() {
      const status = transcriber.status();
      if (provider === 'enhancer' && !transcriber.running()) {
        return [el('span', {}, tr('Transcription stopped: showing Google Meet captions', 'Transcrição parada: mostrando as legendas do Google Meet')),
          el('button', { type: 'button', disabled: pending === 'starting', onclick: () => void startAndChoose() }, pending === 'starting' ? tr('Starting…', 'Iniciando…') : tr('Resume', 'Retomar'))];
      }
      const m = status.model || {};
      if (m.state === 'loading') {
        const text = m.total ? tr(`Captions: downloading the speech model · ${Math.floor(m.progress || 0)}%`, `Legendas: baixando o modelo de fala · ${Math.floor(m.progress || 0)}%`)
          : tr('Captions: preparing the speech model…', 'Legendas: preparando o modelo de fala…');
        return [el('span', {}, text)];
      }
      if (m.state === 'error') return [el('span', {}, tr('Captions: the speech model could not load. See Transcribe.', 'Legendas: o modelo de fala não carregou. Veja em Transcrever.'))];
      return null;
    }

    let drawn = '', anchor = null;
    function draw(shown, now) {
      const list = blocks(transcriber.entries().map((e) => ({ ...e, seenAt: seenAt.get(e.id) ?? 0 })), { now });
      const plate = plateFor(style.color, behind(anchor));
      const signature = JSON.stringify([shown, plate, style, list.map((b) => [b.key, b.text])]);
      if (signature === drawn) return;
      drawn = signature;
      area.className = `area${plate ? ` plate-${plate}` : ''}`;
      host.style.setProperty('--size', `${style.fontSize}px`);
      host.style.setProperty('--color', style.color);
      host.style.setProperty('--family', style.fontFamily);
      // As many lines as the area holds under a name, so the newest block always shows whole.
      const height = host.getBoundingClientRect().height, size = style.fontSize;
      const room = height - size * NAME_SCALE * 1.2 - (plate ? 24 : 8);
      host.style.setProperty('--lines', String(Math.max(1, Math.min(3, Math.floor(room / (size * 1.25))))));
      area.replaceChildren(...(shown ? list : []).map((b) => el('div', { class: 'block', 'data-self': b.self ? 'true' : null },
        el('span', { class: 'avatar', 'aria-hidden': 'true' }, initial(nameOf(b))),
        el('div', { class: 'name' }, nameOf(b)),
        el('div', { class: 'text' }, el('span', {}, b.text)))));
      // Older blocks that would be cut at the top leave (Meet scrolls them away).
      while (area.childElementCount > 1 && area.firstElementChild.offsetTop < 0) area.firstElementChild.remove();
    }

    // ---- The source picker, in Meet's captions tray ----
    const trayHost = el('meet-enhancer-captions-source');
    const trayShadow = trayHost.attachShadow({ mode: 'open' });
    const trayBody = el('div');
    trayShadow.append(el('style', {}, TRAY_CSS), trayBody);
    let trayDrawn = '';
    function drawTray() {
      const running = transcriber.running();
      const signature = JSON.stringify([provider, running, pending]);
      if (signature === trayDrawn) return;
      trayDrawn = signature;
      const option = (value, label) => el('button', {
        type: 'button', role: 'radio', 'aria-checked': String(provider === value),
        onclick: () => void choose(value),
      }, check(), label);
      let hint = null;
      if (pending === 'start' || pending === 'starting') {
        hint = el('p', { class: 'hint' }, el('span', {}, tr('Meet Enhancer captions come from the live transcription on this computer. Start it to use them.', 'As legendas do Meet Enhancer vêm da transcrição ao vivo deste computador. Inicie-a para usá-las.')),
          el('button', { type: 'button', disabled: pending === 'starting', onclick: () => void startAndChoose() }, pending === 'starting' ? tr('Starting…', 'Iniciando…') : tr('Start transcription', 'Iniciar transcrição')));
      } else if (provider === 'enhancer' && !running) {
        hint = el('p', { class: 'hint' }, el('span', {}, tr('Transcription stopped: Google Meet captions show until it runs again.', 'Transcrição parada: as legendas do Google Meet aparecem até ela voltar.')),
          el('button', { type: 'button', onclick: () => void startAndChoose() }, tr('Resume', 'Retomar')));
      }
      trayBody.replaceChildren(...[
        el('div', { class: 'row', role: 'radiogroup', 'aria-label': tr('Captions by', 'Legendas do') }, option('meet', tr('Google Meet captions', 'Legendas do Google Meet')), option('enhancer', tr('Meet Enhancer captions', 'Legendas do Meet Enhancer'))),
        hint].filter(Boolean));
    }
    function placeTray() {
      const tray = MeetMap.captions.tray();
      if (!tray) { trayHost.remove(); if (pending === 'start') pending = null; return; }
      drawTray();
      if (trayHost.parentElement === tray) return;
      // Before the tray's closing focus guard, so Tab reaches our buttons inside the tray.
      const guard = tray.lastElementChild;
      if (guard?.matches('[tabindex][aria-hidden="true"]')) guard.before(trayHost); else tray.append(trayHost);
    }

    // ---- Update ----
    let frame = 0;
    function update() {
      frame = 0;
      placeTray();
      const on = MeetMap.captions.on();
      const region = MeetMap.captions.region();
      const mode = effective({ provider, running: transcriber.running() });
      document.documentElement.toggleAttribute(HIDE_ATTR, on && mode === 'enhancer');
      readMeetStyle(region);
      anchor = on ? region?.parentElement : null;
      const rect = anchor?.getBoundingClientRect();
      if (!rect || rect.width < 40 || provider !== 'enhancer') { host.hidden = true; return; }
      host.hidden = false;
      Object.assign(host.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${Math.max(rect.height, 60)}px` });
      const now = Date.now();
      draw(mode === 'enhancer', now);
      const content = chipContent();
      chip.hidden = !content;
      const said = content ? content.map((n) => `${n.textContent}${n.disabled ? '/off' : ''}`).join('|') : '';
      if (content && said !== chipSaid) chip.replaceChildren(...content);
      chipSaid = said;
    }
    let chipSaid = '';
    function schedule(force = false) {
      if (force) { drawn = ''; trayDrawn = ''; }
      if (!frame) frame = requestAnimationFrame(update);
    }
    // Captions expire and the area moves with Meet's layout: a light check twice a second.
    const timer = setInterval(() => schedule(), 500);
    addEventListener('resize', onResize);
    function onResize() { schedule(); }
    // The tray opens and the captions button changes state between checks: follow them at once.
    const watched = `${MeetMap.SEL.captionsTray},${MeetMap.SEL.captionsButton}`;
    // The picker goes into the tray right away, not on the next frame (Chrome can delay frames).
    const observer = new MutationObserver((records) => {
      if (records.some(({ target, type, addedNodes }) => (type === 'attributes' ? target.matches?.(watched)
        : [...addedNodes].some((n) => n.nodeType === 1 && (n.matches(watched) || n.querySelector(MeetMap.SEL.captionsTray)))))) { placeTray(); setTimeout(placeTray, 150); schedule(); }
    });
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-pressed', 'aria-expanded'] });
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
        sheet.remove(); host.remove(); trayHost.remove();
      },
    };
  }

  globalThis.MeetCaptions = { ...api, start };
})();
