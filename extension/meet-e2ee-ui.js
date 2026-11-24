/* Proof of concept (branch e2ee-audio-poc): "Encryption" window, one of Meet's Meeting tools.
   Two switches: the call's audio and Meet's chat messages (meet-chat-e2ee.js). Listed next to
   Record and Transcribe. Turns the call's audio encryption on and off (the same
   switch as the settings popup, MeetE2ee in meet-e2ee-bridge.js) and says what it is doing:
   - on before joining: the call's audio is encrypted from the start;
   - on during a call that started without it: the call has to be joined again (reload), because
     Chrome only encrypts connections set up with it (meet-e2ee.js);
   - someone in the call without it: you hear them, they hear noise from you;
   - the keys: exchanged over the meeting's room (meet-e2ee-keys.js), with a security code people
     compare in the call to know nobody swapped a key.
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

  function start({ ui, recorder, chat }) {
    const host = el('div', { style: 'display:block;height:100%' });
    const shadow = host.attachShadow({ mode: 'open' });

    const toggle = el('input', { type: 'checkbox', role: 'switch', onchange: () => { void MeetE2ee.set(toggle.checked).then(refresh); } });
    const stateIcon = el('span', { style: 'display:contents' });
    const stateTitle = el('p', { class: 'title' });
    const stateSub = el('span', { class: 'sub' });
    const state = el('div', { class: 'row state' }, stateIcon, el('div', { class: 'grow' }, stateTitle, stateSub));
    const counts = el('p', { class: 'counts', hidden: true });
    const codeValue = el('strong', {});
    const codeLabel = el('span', { class: 'sub' });
    const code = el('div', { class: 'code', hidden: true }, el('span', { class: 'sub' }, tr('Security code', 'Código de segurança')), codeValue, codeLabel);
    const rejoin = el('button', { type: 'button', hidden: true, onclick: () => location.reload() }, icon(PATHS.refresh), tr('Reload and rejoin', 'Recarregar e entrar de novo'));
    const alertText = el('span', {});
    const alert = el('div', { class: 'alert', role: 'status', hidden: true }, icon(PATHS.warning), alertText);
    const videoToggle = el('input', { type: 'checkbox', role: 'switch', onchange: () => { void MeetE2ee.setVideo(videoToggle.checked).then(refresh); } });
    const videoTitle = el('p', { class: 'title' });
    const videoSub = el('span', { class: 'sub' });
    const videoIcon = el('span', { style: 'display:contents' });
    const videoStateRow = el('div', { class: 'row state' }, videoIcon, el('div', { class: 'grow' }, videoTitle, videoSub));
    const videoCounts = el('p', { class: 'counts', hidden: true });
    const videoRejoin = el('button', { type: 'button', hidden: true, onclick: () => location.reload() }, icon(PATHS.refresh), tr('Reload and rejoin', 'Recarregar e entrar de novo'));
    const chatToggle = el('input', { type: 'checkbox', role: 'switch', onchange: () => { void chat.set(chatToggle.checked).then(refresh); } });
    const chatState = el('p', { class: 'counts' });

    shadow.append(el('style', {}, CSS), el('div', { class: 'root' },
      el('p', { class: 'intro' }, tr('Encrypted on this computer before it is sent: people with Meet Enhancer understand each other; Google Meet only relays what it cannot read. The Canvas and the other Meet Enhancer tools are always encrypted.',
        'Criptografado neste computador antes de ser enviado: quem tem o Meet Enhancer se entende normalmente; o Google Meet só repassa o que não consegue ler. O Canvas e as outras ferramentas do Meet Enhancer são sempre criptografados.')),
      el('section', { class: 'card' },
        el('label', { class: 'option' },
          el('span', { class: 'grow' }, el('span', { class: 'title' }, tr('Encrypt the call’s audio', 'Criptografar o áudio da chamada')),
            el('span', { class: 'sub' }, tr('Best turned on before joining. Everyone in the call needs it on.', 'Melhor ligar antes de entrar. Todos na chamada precisam ligar.'))),
          el('span', { class: 'switch' }, toggle, el('span', { class: 'knob' }, icon(PATHS.check)))),
        state, code, counts, alert, rejoin),
      el('section', { class: 'card' },
        el('label', { class: 'option' },
          el('span', { class: 'grow' }, el('span', { class: 'title' }, tr('Encrypt video (camera and screen share)', 'Criptografar o vídeo (câmera e apresentação)')),
            el('span', { class: 'sub' }, tr('Best turned on before joining; a presentation started after it is on is encrypted too. People without it see a frozen or broken picture.', 'Melhor ligar antes de entrar; uma apresentação iniciada depois de ligar já sai criptografada. Quem não ligar vê a imagem travada ou quebrada.'))),
          el('span', { class: 'switch' }, videoToggle, el('span', { class: 'knob' }, icon(PATHS.check)))),
        videoStateRow, videoCounts, videoRejoin),
      el('section', { class: 'card' },
        el('label', { class: 'option' },
          el('span', { class: 'grow' }, el('span', { class: 'title' }, tr('Encrypt chat messages', 'Criptografar as mensagens do chat')),
            el('span', { class: 'sub' }, tr('What you send in Meet’s chat. People without Meet Enhancer see a code instead.', 'O que você envia no chat do Meet. Quem não tem o Meet Enhancer vê um código no lugar.'))),
          el('span', { class: 'switch' }, chatToggle, el('span', { class: 'knob' }, icon(PATHS.check)))),
        chatState),
      el('div', { class: 'note' }, icon(PATHS.info), el('span', {}, tr(
        'Test version (video stays as usual). Each person has their own key pair; the keys are exchanged through the Meet Enhancer room, sealed so the server cannot read them. With the audio encrypted, Google Meet’s captions, recording and notes do not work; Meet Enhancer’s transcription does.',
        'Versão de teste (o vídeo continua normal). Cada pessoa tem o próprio par de chaves; as chaves são trocadas pela sala do Meet Enhancer, lacradas para que o servidor não consiga ler. Com o áudio criptografado, as legendas, a gravação e as anotações do Google Meet não funcionam; a transcrição do Meet Enhancer funciona.')))));

    // One of Meeting tools: back arrow to the tools list and close, like Meet's Timer.
    const win = ui.create({ id: 'meet-enhancer-e2ee', label: tr('Encryption', 'Criptografia'), title: tr('Encryption', 'Criptografia'), content: host, mode: 'docked', launcher: false, toolbar: false, iconPath: LOCK,
      backLabel: tr('Back', 'Voltar'), onBack: () => { if (win.getMode() !== 'docked') win.minimize(); MeetMap.toolsButton()?.click(); } });
    win.body.style.padding = '0';
    const entry = recorder.addTool({ iconPath: LOCK, glyph: 'lock', title: tr('Encryption', 'Criptografia'), subtitle: tr('Off', 'Desligada'), window: win });

    let last = null; // previous counters: who joined without encryption shows as new plain frames
    let lastKind = '';
    async function refresh() {
      const [on, s] = await Promise.all([MeetE2ee.get(), MeetE2ee.status()]);
      const keys = MeetE2ee.keys();
      const view = describe(on, s, !!MeetMap.leave?.());
      toggle.checked = on;
      if (view.kind !== lastKind) {
        lastKind = view.kind;
        stateIcon.replaceChildren(icon(view.kind === 'on' || view.kind === 'ready' ? LOCK : PATHS.lockOpen));
        state.className = `row state ${view.kind === 'on' ? 'on' : view.kind === 'rejoin' || view.kind === 'reload' ? 'pending' : ''}`;
      }
      stateTitle.textContent = view.title;
      stateSub.textContent = view.sub;
      // Video: the same states as the audio.
      const videoSwitch = await MeetE2ee.getVideo();
      const v = s?.video;
      const vview = !s?.hooked ? { kind: 'reload', title: view.title, sub: view.sub }
        : !videoSwitch ? { kind: 'off', title: tr('Off', 'Desligada'), sub: tr('Camera and screen share go through Meet as usual.', 'Câmera e apresentação passam pelo Meet normalmente.') }
        : v && v.senders + v.receivers > 0 ? { kind: 'on', title: tr('Encrypting the video', 'Criptografando o vídeo'), sub: tr('Sent as VP9: Google’s servers relay only what they cannot see.', 'Vai em VP9: os servidores do Google só repassam o que não conseguem ver.') }
        : MeetMap.leave?.() ? { kind: 'rejoin', title: tr('Rejoin the call to encrypt the camera', 'Entre de novo na chamada para criptografar a câmera'), sub: tr('A presentation you start from now on is already encrypted.', 'Uma apresentação que você iniciar agora já sai criptografada.') }
        : { kind: 'ready', title: tr('On', 'Ligada'), sub: tr('Encrypted as soon as you join.', 'Criptografado assim que você entrar.') };
      videoToggle.checked = videoSwitch;
      videoIcon.replaceChildren(icon(vview.kind === 'on' || vview.kind === 'ready' ? LOCK : PATHS.lockOpen));
      videoStateRow.className = `row state ${vview.kind === 'on' ? 'on' : vview.kind === 'rejoin' || vview.kind === 'reload' ? 'pending' : ''}`;
      videoTitle.textContent = vview.title;
      videoSub.textContent = vview.sub;
      videoRejoin.hidden = vview.kind !== 'rejoin';
      const vc = v?.counts;
      videoCounts.hidden = vview.kind !== 'on' || !vc;
      if (!videoCounts.hidden) videoCounts.textContent = tr(`Frames sent encrypted: ${number(vc.encrypted)} · Received and decrypted: ${number(vc.decrypted)}`, `Quadros enviados criptografados: ${number(vc.encrypted)} · Recebidos e decifrados: ${number(vc.decrypted)}`);
      const cs = chat.status();
      chatToggle.checked = cs.on;
      chatState.textContent = !cs.on ? tr('Off: chat messages go as usual. Encrypted messages from others are still read.', 'Desligada: as mensagens vão normalmente. Mensagens criptografadas dos outros continuam sendo lidas.')
        : tr(`On · messages read here: ${number(cs.opened)}${cs.unreadable ? ` · waiting for a key: ${number(cs.unreadable)}` : ''}`, `Ligada · mensagens lidas aqui: ${number(cs.opened)}${cs.unreadable ? ` · esperando a chave: ${number(cs.unreadable)}` : ''}`);
      const onNames = [on && tr('audio', 'áudio'), videoSwitch && tr('video', 'vídeo'), cs.on && 'chat'].filter(Boolean);
      entry.setSubtitle(onNames.length ? `${tr('On', 'Ligada')}: ${onNames.join(', ')}${view.kind === 'rejoin' || vview.kind === 'rejoin' ? ` · ${tr('rejoin to apply', 'entre de novo')}` : ''}` : tr('Off', 'Desligada'));
      rejoin.hidden = !(view.kind === 'rejoin' || view.kind === 'reload');
      rejoin.lastChild.textContent = view.kind === 'reload' ? tr('Reload', 'Recarregar') : tr('Reload and rejoin', 'Recarregar e entrar de novo');
      const c = s?.counts;
      counts.hidden = view.kind !== 'on' || !c;
      if (!counts.hidden) counts.textContent = tr(
        `Keys exchanged with ${keys.peers} ${keys.peers === 1 ? 'person' : 'people'} · Sent encrypted: ${number(c.encrypted)} · Received and decrypted: ${number(c.decrypted)}`,
        `Chaves trocadas com ${keys.peers} ${keys.peers === 1 ? 'pessoa' : 'pessoas'} · Enviados criptografados: ${number(c.encrypted)} · Recebidos e decifrados: ${number(c.decrypted)}`);
      // The security code: everyone with encryption on sees the same one, unless a key was swapped.
      code.hidden = !(view.kind === 'on' || view.kind === 'ready') || !keys.code;
      if (!code.hidden) { codeValue.textContent = keys.code; codeLabel.textContent = tr('Check in the call that everyone sees this same number.', 'Confira na chamada se todos veem este mesmo número.'); }
      // Since the last look: frames in the clear from others, frames whose key has not arrived,
      // frames another key sealed.
      const delta = (k) => (c && last ? (c[k] || 0) - (last[k] || 0) : 0);
      const plain = delta('plain'), nokey = delta('nokey'), failed = delta('failed');
      last = c || null;
      let warning = '';
      if (view.kind === 'on' && !keys.connected) warning = tr('Not connected to the Meet Enhancer room: keys cannot be exchanged, so others with encryption on cannot hear you yet.', 'Sem conexão com a sala do Meet Enhancer: as chaves não podem ser trocadas, então quem está com a criptografia ligada ainda não consegue te ouvir.');
      else if (view.kind === 'on' && nokey > 0) warning = tr('Waiting for someone’s key: their audio stays silent until it arrives.', 'Esperando a chave de alguém: o áudio dessa pessoa fica mudo até a chave chegar.');
      else if (view.kind === 'on' && failed > 0) warning = tr('Someone’s audio could not be decrypted.', 'O áudio de alguém não pôde ser decifrado.');
      else if (view.kind === 'on' && plain > 0) warning = tr('Someone in this call does not have encryption on: you hear them, but they hear noise when you speak.', 'Alguém nesta chamada está sem a criptografia: você ouve essa pessoa, mas ela ouve ruído quando você fala.');
      alert.hidden = !warning;
      alertText.textContent = warning;
    }
    const offChange = MeetE2ee.onChange(() => { void refresh(); });
    const offKeys = MeetE2ee.onKeys(() => { void refresh(); });
    const offChat = chat.onChange(() => { void refresh(); });
    const offVideo = MeetE2ee.onVideoChange(() => { void refresh(); });
    const timer = setInterval(() => { void refresh(); }, 2000);
    void refresh();

    return {
      window: win,
      stop() { clearInterval(timer); offChange(); offKeys(); offChat(); offVideo(); entry.remove(); win.destroy(); },
    };
  }

  globalThis.MeetE2eeUI = { start };
})();
