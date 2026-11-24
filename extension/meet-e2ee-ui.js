/* Proof of concept (branch e2ee-audio-poc): "Encryption" window, one of Meet's Meeting tools
   (next to Record and Transcribe). Shows the meeting's mode (meet-mode.js: Off, Automatic, Full,
   the same selector as on Meet's "Ready to join?" screen) and, in Full, what is encrypted:
   - the call's audio and camera are armed when the call's connections are made: chosen during a
     call, they need the call joined again (Reload and rejoin); a presentation started afterwards
     and the chat are encrypted at once;
   - someone in the call without Meet Enhancer: said plainly (here and in a notice), with the
     choice to switch to Automatic; the protection is never lowered on its own;
   - the security code of the key exchange (meet-e2ee-keys.js), to compare in the call.
   Isolated in Shadow DOM and built without HTML parsing (Meet enforces Trusted Types). */
(() => {
  'use strict';
  const PT = /^pt(?:-|$)/i.test(document.documentElement.lang || navigator.language);
  const tr = (en, pt) => (PT ? pt : en);
  // Material Symbols "lock" (Meet's font has the same glyph).
  const LOCK = 'M240-80q-33 0-56.5-23.5T160-160v-400q0-33 23.5-56.5T240-640h40v-80q0-83 58.5-141.5T480-920q83 0 141.5 58.5T680-720v80h40q33 0 56.5 23.5T800-560v400q0 33-23.5 56.5T720-80H240Zm0-80h480v-400H240v400Zm240-120q33 0 56.5-23.5T560-360q0-33-23.5-56.5T480-440q-33 0-56.5 23.5T400-360q0 33 23.5 56.5T480-280ZM360-640h240v-80q0-50-35-85t-85-35q-50 0-85 35t-35 85v80ZM240-160v-400 400Z';
  const PATHS = {
    lockOpen: 'M240-640h360v-80q0-50-35-85t-85-35q-50 0-85 35t-35 85h-80q0-83 58.5-141.5T480-920q83 0 141.5 58.5T680-720v80h40q33 0 56.5 23.5T800-560v400q0 33-23.5 56.5T720-80H240q-33 0-56.5-23.5T160-160v-400q0-33 23.5-56.5T240-640Zm0 480h480v-400H240v400Zm240-120q33 0 56.5-23.5T560-360q0-33-23.5-56.5T480-440q-33 0-56.5 23.5T400-360q0 33 23.5 56.5T480-280ZM240-160v-400 400Z',
    warning: 'm40-120 440-760 440 760H40Zm138-80h604L480-720 178-200Zm302-40q17 0 28.5-11.5T520-280q0-17-11.5-28.5T480-320q-17 0-28.5 11.5T440-280q0 17 11.5 28.5T480-240Zm-40-120h80v-200h-80v200Zm40-100Z',
    refresh: 'M480-160q-134 0-227-93t-93-227q0-134 93-227t227-93q69 0 132 28.5T720-690v-110h80v280H520v-80h168q-32-56-87.5-88T480-720q-100 0-170 70t-70 170q0 100 70 170t170 70q77 0 139-44t87-116h84q-28 106-114 173t-196 67Z',
    info: 'M440-280h80v-240h-80v240Zm40-320q17 0 28.5-11.5T520-640q0-17-11.5-28.5T480-680q-17 0-28.5 11.5T440-640q0 17 11.5 28.5T480-600Zm0 520q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Zm0-80q134 0 227-93t93-227q0-134-93-227t-227-93q-134 0-227 93t-93 227q0 134 93 227t227 93Zm0-320Z',
    check: 'M382-240 154-468l57-57 171 171 367-367 57 57-424 424Z',
  };
  const CSS = `
    :host {
      all: initial; display: block; height: 100%;
      color-scheme: var(--me-color-scheme, dark);
      --text: var(--mw-on-surface, #e3e3e3);
      --muted: var(--mw-muted, #c4c7c5);
      --raised: var(--mw-surface-raised, #282a2c);
      --divider: var(--mw-outline, #444746);
      --outline: var(--gm3-sys-color-outline, var(--me-8e918f, #8e918f));
      --accent: var(--mw-accent, #a8c7fa);
      --on-accent: var(--gm3-sys-color-on-primary, var(--me-062e6f, #062e6f));
      --warn: var(--me-fdd663, #fdd663);
      --ok: var(--me-81c995, #81c995);
      --hover: var(--mw-hover, color-mix(in srgb, var(--text) 8%, transparent));
    }
    *, *::before, *::after { box-sizing: border-box; }
    [hidden] { display: none !important; }
    .root { height: 100%; overflow: auto; padding: 0 16px 16px; color: var(--text); font: 400 14px/20px "Google Sans Text", Roboto, Arial, sans-serif; }
    .intro { margin: 0; padding: 16px; font: 400 14px/20px "Google Sans", Roboto, Arial, sans-serif; }
    .card { display: flex; flex-direction: column; gap: 14px; margin: 0 0 14px; padding: 16px; border: 1px solid var(--divider); border-radius: 12px; }
    p { margin: 0; color: var(--muted); }
    svg { flex: none; width: 20px; height: 20px; fill: currentColor; }
    .row { display: flex; align-items: center; gap: 12px; }
    .grow { flex: 1; min-width: 0; }
    .title { margin: 0; color: var(--text); font: 500 14px/20px "Google Sans", Roboto, Arial, sans-serif; }
    .sub { display: block; margin-top: 2px; color: var(--muted); font-size: 12px; line-height: 17px; }
    .state svg { width: 24px; height: 24px; color: var(--muted); }
    .state.on svg { color: var(--ok); }
    .state.pending svg { color: var(--warn); }
    .counts { color: var(--muted); font-size: 12px; line-height: 17px; font-variant-numeric: tabular-nums; }
    .code { display: flex; flex-direction: column; gap: 2px; padding: 12px; border-radius: 8px; background: var(--raised); }
    .code strong { color: var(--text); font: 500 22px/28px "Google Sans", Roboto, Arial, sans-serif; letter-spacing: 2px; font-variant-numeric: tabular-nums; }
    .alert { display: flex; gap: 12px; padding: 12px; border-radius: 8px; background: color-mix(in srgb, var(--warn) 14%, transparent); color: var(--text); }
    .alert svg { color: var(--warn); }
    .note { display: flex; gap: 12px; color: var(--muted); font-size: 12px; line-height: 17px; }
    label.option { display: flex; align-items: center; gap: 12px; margin: 0 -8px; padding: 8px; border-radius: 8px; cursor: pointer; }
    label.option:hover { background: var(--hover); }
    .switch { position: relative; flex: none; width: 42px; height: 26px; }
    .switch input { appearance: none; position: absolute; inset: 0; margin: 0; border: 2px solid var(--outline); border-radius: 13px; background: var(--raised); cursor: inherit; transition: background-color 120ms, border-color 120ms; }
    .switch input:checked { border-color: var(--accent); background: var(--accent); }
    .switch input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    .switch .knob { position: absolute; top: 5px; left: 5px; width: 16px; height: 16px; display: grid; place-items: center; border-radius: 50%; background: var(--outline); pointer-events: none; transition: transform 120ms, background-color 120ms; }
    .switch .knob svg { width: 12px; height: 12px; opacity: 0; color: var(--accent); }
    .switch input:checked + .knob { transform: translateX(16px); background: var(--on-accent); }
    .switch input:checked + .knob svg { opacity: 1; }
    button { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; gap: 8px; align-self: flex-start;
      min-height: 40px; padding: 0 24px; border-radius: 20px; background: var(--accent); color: var(--on-accent);
      font: 500 14px/20px "Google Sans", Roboto, Arial, sans-serif; cursor: pointer; }
    button:hover { background: color-mix(in srgb, var(--accent) 90%, var(--on-accent)); }
    button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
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
  function icon(path) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg'); svg.setAttribute('viewBox', '0 -960 960 960'); svg.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS(ns, 'path'); p.setAttribute('d', path); svg.append(p);
    return svg;
  }
  const number = (n) => n.toLocaleString(PT ? 'pt-BR' : 'en');

  // What to show for the switch and meet-e2ee.js's status.
  function describe(on, s, inCall) {
    if (!s || !s.hooked) return { kind: 'reload', title: tr('Reload the Meet tab to use it', 'Recarregue a aba do Meet para usar'), sub: tr('The extension was installed or updated during this visit.', 'A extensão foi instalada ou atualizada com esta aba aberta.'), short: on ? tr('On · reload the tab', 'Ligada · recarregue a aba') : tr('Off', 'Desligada') };
    const attached = s.senders + s.receivers > 0;
    if (!on) return { kind: 'off', title: tr('Off', 'Desligada'), sub: tr('Your audio goes through Meet as usual.', 'Seu áudio passa pelo Meet normalmente.'), short: tr('Off', 'Desligada') };
    if (attached) return { kind: 'on', title: tr('Encrypting this call’s audio', 'Criptografando o áudio desta chamada'), sub: tr('Google’s servers only relay noise.', 'Os servidores do Google só repassam ruído.'), short: tr('On · encrypting', 'Ligada · criptografando') };
    if (inCall) return { kind: 'rejoin', title: tr('Rejoin the call to encrypt it', 'Entre de novo na chamada para criptografar'), sub: tr('This call started before encryption was on. Reload, then select Join now.', 'Esta chamada começou antes da criptografia. Recarregue e clique em Participar agora.'), short: tr('On · rejoin to apply', 'Ligada · entre de novo') };
    return { kind: 'ready', title: tr('On', 'Ligada'), sub: tr('The call’s audio is encrypted as soon as you join.', 'O áudio será criptografado assim que você entrar na chamada.'), short: tr('On', 'Ligada') };
  }

  // People in the call without Meet Enhancer: Meet's participant count against the room's people,
  // with names when Meet shows them (its tiles) and the room does not have them.
  function withoutExtension() {
    const total = MeetMap.peopleCount?.();
    const connection = MeetRoom.current()?.connection;
    if (!total || !MeetMap.leave?.()) return { count: 0, names: [] };
    const withIt = (connection?.status === 'open' ? connection.peers.size : 0) + 1;
    const known = new Set(Object.values(globalThis.MeetIdentity?.current?.names?.() || {}));
    const self = globalThis.MeetIdentity?.current?.selfName?.();
    const shown = [...new Set([...document.querySelectorAll('[data-participant-id]')].map((t) => (t.innerText || '').split('\n')[0].trim()).filter(Boolean))];
    const names = shown.filter((n) => !known.has(n) && n !== self && !/\((You|Você)\)$/.test(n));
    return { count: Math.max(0, total - withIt), names: names.slice(0, Math.max(0, total - withIt)) };
  }

  function start({ ui, recorder, chat, notify = () => {} }) {
    const host = el('div', { style: 'display:block;height:100%' });
    const shadow = host.attachShadow({ mode: 'open' });

    const modeSelector = MeetMode.selector({ heading: false });
    const autoNote = el('p', { class: 'counts' }, tr(
      'The call’s audio, video and chat go through Meet as usual. The Canvas and the other Meet Enhancer tools are still encrypted between people who have it.',
      'O áudio, o vídeo e o chat da chamada passam pelo Meet normalmente. O Canvas e as outras ferramentas do Meet Enhancer continuam criptografados entre quem tem a extensão.'));
    const missingText = el('span', {});
    const missing = el('div', { class: 'alert', role: 'alert', hidden: true }, icon(PATHS.warning), missingText);
    const row = () => {
      const iconSlot = el('span', { style: 'display:contents' }), title = el('p', { class: 'title' }), sub = el('span', { class: 'sub' });
      return { iconSlot, title, sub, node: el('div', { class: 'row state' }, iconSlot, el('div', { class: 'grow' }, title, sub)) };
    };
    const audioRow = row(), videoRow = row(), chatRow = row();
    const counts = el('p', { class: 'counts', hidden: true });
    const codeValue = el('strong', {});
    const code = el('div', { class: 'code', hidden: true }, el('span', { class: 'sub' }, tr('Security code', 'Código de segurança')), codeValue,
      el('span', { class: 'sub' }, tr('Check in the call that everyone sees this same number.', 'Confira na chamada se todos veem este mesmo número.')));
    const rejoin = el('button', { type: 'button', hidden: true, onclick: () => location.reload() }, icon(PATHS.refresh), tr('Reload and rejoin', 'Recarregar e entrar de novo'));
    const alertText = el('span', {});
    const alert = el('div', { class: 'alert', role: 'status', hidden: true }, icon(PATHS.warning), alertText);
    const fullCard = el('section', { class: 'card', hidden: true }, missing, audioRow.node, videoRow.node, chatRow.node, counts, alert, rejoin);

    shadow.append(el('style', {}, CSS), el('div', { class: 'root' },
      el('p', { class: 'intro' }, tr('How Meet Enhancer works in this meeting. Your choice is kept for the next ones.', 'Como o Meet Enhancer funciona nesta reunião. A escolha fica salva para as próximas.')),
      el('section', { class: 'card' }, modeSelector, autoNote, code),
      fullCard,
      el('div', { class: 'note' }, icon(PATHS.info), el('span', {}, tr(
        'Each person has their own key pair; the keys are exchanged through the Meet Enhancer room, sealed so the server cannot read them. In Full, Google Meet’s captions, recording and notes do not work; Meet Enhancer’s transcription does.',
        'Cada pessoa tem o próprio par de chaves; as chaves são trocadas pela sala do Meet Enhancer, lacradas para que o servidor não consiga ler. No modo Completo, as legendas, a gravação e as anotações do Google Meet não funcionam; a transcrição do Meet Enhancer funciona.')))));

    // One of Meeting tools: back arrow to the tools list and close, like Meet's Timer.
    const win = ui.create({ id: 'meet-enhancer-e2ee', label: tr('Encryption', 'Criptografia'), title: tr('Encryption', 'Criptografia'), content: host, mode: 'docked', launcher: false, toolbar: false, iconPath: LOCK,
      backLabel: tr('Back', 'Voltar'), onBack: () => { if (win.getMode() !== 'docked') win.minimize(); MeetMap.toolsButton()?.click(); } });
    win.body.style.padding = '0';
    const entry = recorder.addTool({ iconPath: LOCK, glyph: 'lock', title: tr('Encryption', 'Criptografia'), subtitle: '', window: win });

    const show = (r, kind, title, sub) => {
      r.iconSlot.replaceChildren(icon(kind === 'on' || kind === 'ready' ? LOCK : PATHS.lockOpen));
      r.node.className = `row state ${kind === 'on' ? 'on' : kind === 'rejoin' || kind === 'reload' ? 'pending' : ''}`;
      r.title.textContent = title;
      r.sub.textContent = sub;
    };
    let last = null; // previous counters: frames in the clear or without a key since the last look
    let lastMissing = 0;
    async function refresh() {
      const [mode, s] = await Promise.all([MeetMode.get(), MeetE2ee.status()]);
      const keys = MeetE2ee.keys();
      const full = mode === 'full', inCall = !!MeetMap.leave?.();
      autoNote.hidden = full;
      fullCard.hidden = !full;
      code.hidden = !keys.code;
      if (keys.code) codeValue.textContent = keys.code;

      // Audio and video: armed when the call's connections were made (or rejoin).
      const view = describe(full, s, inCall);
      show(audioRow, view.kind, tr('Audio', 'Áudio') + ' · ' + view.title, view.sub);
      const v = s?.video;
      const vkind = !s?.hooked ? 'reload' : !full ? 'off' : v && v.senders + v.receivers > 0 ? 'on' : inCall ? 'rejoin' : 'ready';
      show(videoRow, vkind, tr('Video', 'Vídeo') + ' · ' + ({ on: tr('Encrypting', 'Criptografando'), rejoin: tr('Rejoin to encrypt the camera', 'Entre de novo para criptografar a câmera'), ready: tr('On', 'Ligado'), reload: view.title, off: tr('Off', 'Desligado') })[vkind],
        vkind === 'on' ? tr('Camera and screen share, sent as VP9.', 'Câmera e apresentação, enviadas em VP9.') : vkind === 'rejoin' ? tr('A presentation started now is encrypted already.', 'Uma apresentação iniciada agora já sai criptografada.') : '');
      const cs = chat.status();
      show(chatRow, cs.on ? 'on' : 'off', tr('Chat', 'Chat') + ' · ' + (cs.on ? tr('Encrypting', 'Criptografando') : tr('Off', 'Desligado')),
        cs.on ? tr(`Messages read here: ${number(cs.opened)}${cs.unreadable ? ` · waiting for a key: ${number(cs.unreadable)}` : ''}`, `Mensagens lidas aqui: ${number(cs.opened)}${cs.unreadable ? ` · esperando a chave: ${number(cs.unreadable)}` : ''}`) : '');
      const needsRejoin = full && (view.kind === 'rejoin' || vkind === 'rejoin');
      rejoin.hidden = !(needsRejoin || view.kind === 'reload');
      rejoin.lastChild.textContent = view.kind === 'reload' ? tr('Reload', 'Recarregar') : tr('Reload and rejoin', 'Recarregar e entrar de novo');
      entry.setSubtitle(`${MeetMode.label(mode)}${full ? ` · ${needsRejoin ? tr('rejoin to encrypt', 'entre de novo para criptografar') : view.kind === 'on' ? tr('encrypting', 'criptografando') : tr('encrypted on joining', 'criptografa ao entrar')}` : ''}`);

      // Full, with someone who does not have Meet Enhancer: said plainly, nothing lowered.
      const out = full && inCall ? withoutExtension() : { count: 0, names: [] };
      missing.hidden = !out.count;
      if (out.count) {
        const who = out.names.length ? out.names.join(', ') : tr(`${out.count} ${out.count === 1 ? 'person' : 'people'}`, `${out.count} ${out.count === 1 ? 'pessoa' : 'pessoas'}`);
        missingText.textContent = tr(
          `${who} ${out.count === 1 ? 'does' : 'do'} not have Meet Enhancer: in Full, they hear noise, see your picture broken and read codes in the chat. To include them, choose Automatic.`,
          `${who} ${out.count === 1 ? 'não tem' : 'não têm'} o Meet Enhancer: no modo Completo, ${out.count === 1 ? 'essa pessoa ouve' : 'essas pessoas ouvem'} ruído, ${out.count === 1 ? 'vê' : 'veem'} sua imagem quebrada e ${out.count === 1 ? 'lê' : 'leem'} códigos no chat. Para incluir, escolha Automático.`);
        if (out.count > lastMissing) notify(missingText.textContent, { label: tr('Switch to Automatic', 'Mudar para Automático'), dismiss: tr('Keep Full', 'Manter Completo'), run: () => { void MeetMode.set('auto'); } });
      }
      lastMissing = out.count;

      const c = s?.counts;
      counts.hidden = !full || view.kind !== 'on' || !c;
      if (!counts.hidden) counts.textContent = tr(
        `Keys exchanged with ${keys.peers} ${keys.peers === 1 ? 'person' : 'people'} · Audio frames sent encrypted: ${number(c.encrypted)} · decrypted: ${number(c.decrypted)}`,
        `Chaves trocadas com ${keys.peers} ${keys.peers === 1 ? 'pessoa' : 'pessoas'} · Quadros de áudio enviados criptografados: ${number(c.encrypted)} · decifrados: ${number(c.decrypted)}`);
      const delta = (k) => (c && last ? (c[k] || 0) - (last[k] || 0) : 0);
      const nokey = delta('nokey'), failed = delta('failed');
      last = c || null;
      let warning = '';
      if (full && view.kind === 'on' && !keys.connected) warning = tr('Not connected to the Meet Enhancer room: keys cannot be exchanged, so the others cannot hear you yet.', 'Sem conexão com a sala do Meet Enhancer: as chaves não podem ser trocadas, então os outros ainda não conseguem te ouvir.');
      else if (full && view.kind === 'on' && nokey > 0) warning = tr('Waiting for someone’s key: their audio stays silent until it arrives.', 'Esperando a chave de alguém: o áudio dessa pessoa fica mudo até a chave chegar.');
      else if (full && view.kind === 'on' && failed > 0) warning = tr('Someone’s audio could not be decrypted.', 'O áudio de alguém não pôde ser decifrado.');
      alert.hidden = !warning;
      alertText.textContent = warning;
    }
    const offMode = MeetMode.follow(() => { void refresh(); });
    const offKeys = MeetE2ee.onKeys(() => { void refresh(); });
    const offChat = chat.onChange(() => { void refresh(); });
    const timer = setInterval(() => { void refresh(); }, 2000);
    void refresh();

    return {
      window: win,
      stop() { clearInterval(timer); offMode(); offKeys(); offChat(); modeSelector.stop(); entry.remove(); win.destroy(); },
    };
  }

  globalThis.MeetE2eeUI = { start };
})();
