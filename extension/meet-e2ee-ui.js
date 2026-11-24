/* The Encryption tool shows which parts of the meeting are protected and what users can do
   when call encryption is unavailable or still connecting. */
(() => {
  'use strict';
  const PT = /^pt(?:-|$)/i.test(document.documentElement.lang || navigator.language);
  const tr = (en, pt) => (PT ? pt : en);
  const PRESENCE_GRACE_MS = 4000;
  // Material Symbols "lock" (Meet's font has the same glyph).
  const LOCK = 'M240-80q-33 0-56.5-23.5T160-160v-400q0-33 23.5-56.5T240-640h40v-80q0-83 58.5-141.5T480-920q83 0 141.5 58.5T680-720v80h40q33 0 56.5 23.5T800-560v400q0 33-23.5 56.5T720-80H240Zm0-80h480v-400H240v400Zm240-120q33 0 56.5-23.5T560-360q0-33-23.5-56.5T480-440q-33 0-56.5 23.5T400-360q0 33 23.5 56.5T480-280ZM360-640h240v-80q0-50-35-85t-85-35q-50 0-85 35t-35 85v80ZM240-160v-400 400Z';
  const SHIELD = 'M12 2 21 6v5c0 5-3.5 9.2-9 11-5.5-1.8-9-6-9-11V6Z';
  const OUTLINES = {
    shieldCheck: `${SHIELD} M8.5 12l2.5 2.5 4.5-5`,
    shieldOff: 'M8 4l4-2 9 4v5a11 11 0 0 1-1 4.6M3 6v5c0 5 3.5 9.2 9 11a15 15 0 0 0 5.7-3.3M2 2l20 20',
    lockBody: 'M7 11h10a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2Zm5 4v2',
    shackle: 'M16 11V7a4 4 0 0 0-8 0v4',
    loadingArc: 'M12 1a11 11 0 0 1 11 11',
    qr: 'M3 3h6v6H3z M15 3h6v6h-6z M3 15h6v6H3z M13 13h3v3h-3z M21 13v3 M16 19h3v2 M21 21h.01',
    info: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM12 11v5m0-8h.01',
  };
  const PATHS = {
    warning: 'm40-120 440-760 440 760H40Zm138-80h604L480-720 178-200Zm302-40q17 0 28.5-11.5T520-280q0-17-11.5-28.5T480-320q-17 0-28.5 11.5T440-280q0 17 11.5 28.5T480-240Zm-40-120h80v-200h-80v200Zm40-100Z',
    refresh: 'M480-160q-134 0-227-93t-93-227q0-134 93-227t227-93q69 0 132 28.5T720-690v-110h80v280H520v-80h168q-32-56-87.5-88T480-720q-100 0-170 70t-70 170q0 100 70 170t170 70q77 0 139-44t87-116h84q-28 106-114 173t-196 67Z',
    check: 'M382-240 154-468l57-57 171 171 367-367 57 57-424 424Z',
  };
  const OVERVIEW = {
    protected: [
      tr('This call is protected', 'Esta chamada está protegida'),
      tr('Audio, video and chat are encrypted on your device before they’re sent.', 'Áudio, vídeo e chat são criptografados no seu dispositivo antes do envio.'),
    ],
    limited: [
      tr('This call has limited protection', 'Esta chamada tem proteção limitada'),
      tr('End-to-end encryption from Meet Enhancer is off for this call.', 'A criptografia de ponta a ponta do Meet Enhancer está desativada para esta chamada.'),
    ],
    pending: [
      tr('Connecting call protection', 'Conectando a proteção da chamada'),
      tr('Wait for confirmation before sharing sensitive information.', 'Aguarde a confirmação antes de compartilhar informações sensíveis.'),
    ],
    reload: [
      tr('Call protection needs attention', 'A proteção da chamada precisa de atenção'),
      tr('Reload the Meet tab to restore call protection.', 'Recarregue a aba do Meet para restaurar a proteção da chamada.'),
    ],
  };
  const CSS = `
    :host {
      all: initial; display: block; height: 100%;
      color-scheme: var(--me-color-scheme, dark);
      --text: var(--mw-on-surface, #e3e3e3);
      --muted: var(--mw-muted, #c4c7c5);
      --raised: var(--mw-surface-raised, #282a2c);
      --accent: var(--mw-accent, #a8c7fa);
      --outline: var(--gm3-sys-color-outline, var(--me-8e918f, #8e918f));
      --hover: var(--mw-hover, color-mix(in srgb, var(--text) 8%, transparent));
      --warn: var(--me-fdd663, #ffc66a);
      --ok: var(--me-81c995, #94dfa8);
    }
    *, *::before, *::after { box-sizing: border-box; }
    [hidden] { display: none !important; }
    .root { display: flex; flex-direction: column; gap: 12px; height: 100%; overflow: auto;
      padding: 4px 16px 24px; color: var(--text); font: 400 14px/20px "Google Sans Text", Roboto, Arial, sans-serif; }
    .root > * { flex: none; }
    p { margin: 0; color: var(--muted); }
    svg { flex: none; width: 20px; height: 20px; fill: currentColor; }
    svg.outline { fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
    .hero { --tone: var(--accent); padding: 0 4px 8px; text-align: center; }
    .root[data-view="protected"] .hero { --tone: var(--ok); }
    .root:is([data-view="limited"], [data-view="reload"]) .hero { --tone: var(--warn); }
    .hero-art { display: grid; place-items: center; height: 140px; color: var(--tone); }
    .hero-art::before, .hero-art::after { content: ""; grid-area: 1 / 1; order: -1; border-radius: 50%; transform: scale(1); }
    .hero-art::before { width: 116px; height: 116px; background: color-mix(in srgb, currentColor 6%, transparent); }
    .hero-art::after { width: 92px; height: 92px; background: color-mix(in srgb, currentColor 9%, transparent); }
    .root[data-view="protected"] .hero-art::before { transform: scale(1.2); }
    .root[data-view="protected"] .hero-art::after { transform: scale(1.17); }
    .hero-art svg { grid-area: 1 / 1; }
    .hero-art .loading-ring { display: none; width: 126px; height: 126px; stroke-width: .42; }
    .root:is([data-view="checking"], [data-view="pending"]) .loading-ring { display: block; }
    .root:is([data-view="checking"], [data-view="pending"]) .hero-art::before {
      box-shadow: inset 0 0 0 1px color-mix(in srgb, currentColor 25%, transparent); }
    .hero-art .shield { width: 94px; height: 94px; stroke-width: 1.15;
      fill: color-mix(in srgb, currentColor 8%, transparent);
      filter: drop-shadow(0 0 7px color-mix(in srgb, currentColor 34%, transparent)); }
    .hero-art .lock { width: 40px; height: 40px; transform: translateY(1px); }
    .hero-art .shackle { transform-origin: 16px 11px; transform: rotate(35deg); }
    .root[data-view="protected"] .hero-art .shackle { transform: rotate(0deg); }
    @media (prefers-reduced-motion: no-preference) {
      .hero-art { transition: color 280ms ease; }
      .hero-art::before { transition: transform 620ms cubic-bezier(.22, .9, .35, 1.3); }
      .hero-art::after { transition: transform 460ms cubic-bezier(.22, .9, .35, 1.3); }
      .hero-art .shackle { transition: transform 360ms cubic-bezier(.22, .85, .3, 1.12); }
      .hero-art .loading-ring { animation: encryption-loading 1.25s linear infinite; }
      @keyframes encryption-loading { to { transform: rotate(1turn); } }
    }
    .hero h2 { margin: 3px 0 6px; font: 500 22px/28px "Google Sans", Roboto, Arial, sans-serif; text-wrap: balance; }
    .hero p { text-wrap: pretty; }
    .protection { display: flex; flex-direction: column; gap: 12px; }
    .state { --tone: var(--warn); display: flex; gap: 12px; align-items: center; padding: 12px;
      background: color-mix(in srgb, var(--tone) 10%, transparent);
      border: 1px solid color-mix(in srgb, var(--tone) 23%, transparent); border-radius: 14px; }
    .state[data-protection="protected"] { --tone: var(--ok); }
    .root[data-view="pending"] .state[data-protection="pending"] { --tone: var(--accent); }
    .symbol { flex: none; display: grid; width: 36px; height: 36px; place-items: center; color: var(--tone);
      border-radius: 50%; background: color-mix(in srgb, var(--tone) 13%, transparent); }
    .title { color: var(--tone); font: 500 14px/20px "Google Sans", Roboto, Arial, sans-serif; }
    .sub { margin-top: 2px; font-size: 13px; line-height: 18px; }
    .alert, .risk { display: flex; align-items: flex-start; gap: 10px; padding: 12px;
      color: var(--muted); font-size: 13px; line-height: 18px; }
    .alert { border-radius: 14px; background: color-mix(in srgb, var(--warn) 12%, transparent); }
    .alert svg { color: var(--warn); }
    .risk { display: none; padding: 4px 8px 0; }
    .root[data-view="limited"] .risk { display: flex; }
    .code { border-radius: 14px; background: var(--raised); }
    .code-heading { display: flex; align-items: flex-start; gap: 12px; padding: 12px; }
    .code-heading svg { margin-top: 2px; color: var(--muted); }
    .code-title { color: var(--text); font: 500 14px/20px "Google Sans", Roboto, Arial, sans-serif; }
    .code-value { display: block; margin: 0 12px; padding: 8px 0 12px; text-align: center;
      border-top: 1px solid var(--mw-outline, #444746); color: var(--text);
      font: 500 22px/30px "Google Sans", Roboto, Arial, sans-serif; letter-spacing: 2px; font-variant-numeric: tabular-nums; }
    button { box-sizing: border-box; display: flex; width: 100%; align-items: center; justify-content: center; gap: 8px;
      min-height: 44px; padding: 8px 14px; border: 1px solid transparent; border-radius: 999px;
      background: #ffc66a; color: #272017;
      font: 500 14px/20px "Google Sans", Roboto, Arial, sans-serif; text-align: center; cursor: pointer; }
    button:hover { background: #ffdb95; }
    button.secondary { align-self: center; width: auto; max-width: 100%; color: var(--text);
      border-color: var(--outline); background: transparent; }
    button.secondary:hover { background: var(--hover); }
    button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }

    :host-context(html[data-meet-theme="light"]) {
      --panel-divider: #e2e7ef;
      --warning-surface: #fff8ee;
      --warn: #a0530a;

      & .root { padding-top: 12px; }
      & .hero { padding: 0 14px 16px; border-radius: 20px; border: 1px solid var(--panel-divider);
        background: radial-gradient(ellipse at top, color-mix(in srgb, var(--tone) 5%, transparent), transparent 72%), #fbfcfe; }
      & .hero-art { height: 132px; }
      & .hero-art .shield { stroke-width: .85; fill: color-mix(in srgb, currentColor 4%, transparent); filter: none; }
      & .hero-art::before { background: color-mix(in srgb, currentColor 4%, transparent); }
      & .hero-art::after { background: color-mix(in srgb, currentColor 6%, transparent); }
      & .hero h2 { margin-top: 0; }

      & .protection { gap: 0; border: 1px solid var(--panel-divider); border-radius: 16px; }
      & .state { border: 0; border-radius: 0; background: transparent; }
      & .state + .state { border-top: 1px solid var(--panel-divider); }
      & .state .title { color: var(--text); }
      & .symbol { background: color-mix(in srgb, var(--tone) 10%, #fff); }

      & :is(.alert, .risk) { padding: 12px; border-radius: 14px;
        border: 1px solid #f1e2cd; background: var(--warning-surface); }
      & .risk svg { color: var(--warn); }
      & .code { background: #f0f5ff; }
      & :is(.code-heading svg, .code-value) { color: var(--accent); }
      & .code-value { border-color: var(--panel-divider); }
      & button:not(.secondary) { background: var(--accent); color: var(--gm3-sys-color-on-primary, #fff); }
      & button:not(.secondary):hover { background: color-mix(in srgb, var(--accent) 90%, #000); }
    }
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
  const SVG = 'http://www.w3.org/2000/svg';
  function svgPath(d, className) {
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', d);
    if (className) path.setAttribute('class', className);
    return path;
  }
  function icon(path, { outline = false, className = '' } = {}) {
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', outline ? '0 0 24 24' : '0 -960 960 960');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('class', outline ? `outline ${className}` : className);
    svg.append(svgPath(path));
    return svg;
  }
  function unconfirmedPeople() {
    const connection = MeetRoom.current()?.connection;
    const total = MeetMap.callPeopleCount();
    if (connection?.status !== 'open' || !total) return 0;
    return Math.max(0, total - 1 - connection.peers.size);
  }

  function syncFullMode(offer, onChange) {
    let mode, connection, subscriptions = [];
    const fullPeers = new Set();
    const inCurrentCall = () => {
      const room = MeetRoom.current();
      return connection?.status === 'open' && room?.connection === connection && room.meeting === MeetRoom.meetingFromUrl() && !!MeetMap.leave?.();
    };

    function send(to) {
      if (!mode || !inCurrentCall() || !connection.peers.size) return;
      try { connection.send({ ch: 'ui', body: { t: 'encryption-mode', mode } }, to ? { to } : {}); } catch {}
    }

    function receive({ from, data }) {
      const message = data?.ch === 'ui' ? data.body : null;
      if (message?.t !== 'encryption-mode' || !inCurrentCall() || !connection.peers.has(from)) return;
      if (message.mode !== 'full' && message.mode !== 'auto') return;
      const wasFull = fullPeers.has(from);
      if (message.mode === 'full') fullPeers.add(from); else fullPeers.delete(from);
      if (mode === 'full' && (message.mode === 'auto' || !wasFull)) send(from);
      if (message.mode === 'full' && !offer.scheduled()) MeetMode.enableFullForCall();
      if (wasFull !== fullPeers.has(from)) onChange();
    }

    function attach(next) {
      for (const unsubscribe of subscriptions) unsubscribe();
      fullPeers.clear();
      connection = next;
      subscriptions = next ? [
        next.on('message', receive),
        next.on('open', () => send()),
        next.on('status', ({ status }) => { if (status !== 'open') fullPeers.clear(); }),
        next.on('peer-joined', ({ participantId }) => { fullPeers.delete(participantId); if (mode === 'full') send(participantId); }),
        next.on('peer-left', ({ participantId }) => { fullPeers.delete(participantId); }),
      ] : [];
      send();
    }

    const offConnection = MeetRoom.onConnection(attach);
    attach(MeetRoom.current()?.connection);
    return {
      update(current, inCall) {
        const next = inCall && current !== 'off' ? current : null;
        if (next === mode) return;
        mode = next;
        send();
      },
      confirmed(total, keys) {
        if (total === 1) return true;
        return total > 1 && keys.connected && keys.peers === total - 1 && inCurrentCall() &&
          connection.peers.size === total - 1 && [...connection.peers.keys()].every((id) => fullPeers.has(id));
      },
      stop() { offConnection(); attach(null); },
    };
  }

  function start({ ui, recorder, chat, notify = () => {} }) {
    const host = el('div', { style: 'display:block;height:100%' });
    const shadow = host.attachShadow({ mode: 'open' });

    const heroTitle = el('h2', {}, tr('Checking call protection', 'Verificando a proteção da chamada'));
    const heroDetail = el('p', { hidden: true });
    const heroLock = icon(OUTLINES.lockBody, { outline: true, className: 'lock' });
    heroLock.prepend(svgPath(OUTLINES.shackle, 'shackle'));
    const hero = el('div', { class: 'hero' },
      el('div', { class: 'hero-art', 'aria-hidden': 'true' },
        icon(OUTLINES.loadingArc, { outline: true, className: 'loading-ring' }),
        icon(SHIELD, { outline: true, className: 'shield' }),
        heroLock),
      heroTitle, heroDetail);
    const canvas = el('div', { class: 'state', 'data-protection': 'protected' },
      el('span', { class: 'symbol' }, icon(LOCK)),
      el('div', {},
        el('p', { class: 'title' }, tr('Canvas encryption enabled', 'Criptografia do Canvas ativada')),
        el('p', { class: 'sub' }, tr('Content shared in Canvas is end-to-end encrypted.', 'O conteúdo compartilhado no Canvas tem criptografia de ponta a ponta.'))));
    const mediaIcon = el('span', { class: 'symbol' }, icon(PATHS.warning));
    const mediaTitle = el('p', { class: 'title' }, tr('Audio and video need extra protection', 'Áudio e vídeo sem proteção adicional'));
    const mediaDetail = el('p', { class: 'sub' });
    const media = el('div', { class: 'state', 'data-protection': 'limited', role: 'status' },
      mediaIcon, el('div', {}, mediaTitle, mediaDetail));
    const changeMode = (mode) => () => { void MeetMode.setForCall(mode); };
    const enable = el('button', { type: 'button', onclick: changeMode('full') },
      icon(OUTLINES.shieldCheck, { outline: true }), tr('Enable end-to-end encryption', 'Ativar criptografia de ponta a ponta'));
    const turnOffLabel = tr('Turn off extra call protection', 'Desativar proteção adicional da chamada');
    const turnOff = el('button', { class: 'secondary', type: 'button', hidden: true, onclick: changeMode('auto') },
      icon(OUTLINES.shieldOff, { outline: true }), turnOffLabel);
    const rejoin = el('button', { type: 'button', hidden: true, onclick: () => location.reload() },
      icon(PATHS.refresh), tr('Reload and rejoin', 'Recarregar e entrar de novo'));
    const missingText = el('span', {});
    const missing = el('div', { class: 'alert', role: 'alert', hidden: true }, icon(PATHS.warning), missingText);
    const codeValue = el('strong', { class: 'code-value' });
    const code = el('div', { class: 'code', hidden: true },
      el('div', { class: 'code-heading' }, icon(OUTLINES.qr, { outline: true }),
        el('div', {},
          el('p', { class: 'code-title' }, tr('Security code', 'Código de segurança')),
          el('p', { class: 'sub' }, tr('Check that everyone sees the same code.', 'Confira se todos veem o mesmo código.')))),
      codeValue);
    const risk = el('p', { class: 'risk' }, icon(OUTLINES.info, { outline: true }), el('span', {}, tr(
      'With Meet’s standard protection, audio and video can be processed on Google’s servers. Enable end-to-end encryption before sharing sensitive information.',
      'Com a proteção padrão do Meet, o áudio e o vídeo podem ser processados nos servidores do Google. Ative a criptografia de ponta a ponta antes de compartilhar informações sensíveis.')));

    const protection = el('div', { class: 'protection' }, canvas, media);
    const root = el('div', { class: 'root', 'data-view': 'checking' }, hero, protection, missing, code, enable, rejoin, turnOff, risk);
    shadow.append(el('style', {}, CSS), root);

    const setMediaView = (state, title, detail, view = state) => {
      if (root.dataset.view !== view) {
        root.dataset.view = view;
        const [heading, description] = OVERVIEW[view];
        heroTitle.textContent = heading;
        heroDetail.textContent = description;
        heroDetail.hidden = false;
      }
      if (media.dataset.protection !== state) {
        media.dataset.protection = state;
        mediaIcon.replaceChildren(icon(state === 'protected' ? PATHS.check : PATHS.warning));
      }
      if (mediaTitle.textContent !== title) mediaTitle.textContent = title;
      if (mediaDetail.textContent !== detail) mediaDetail.textContent = detail;
      mediaDetail.hidden = !detail;
    };

    // One of Meeting tools: back arrow to the tools list and close, like Meet's Timer.
    const win = ui.create({ id: 'meet-enhancer-e2ee', label: tr('Encryption', 'Criptografia'), title: tr('Encryption', 'Criptografia'), content: host, mode: 'docked', launcher: false, toolbar: false, iconPath: LOCK,
      backLabel: tr('Back', 'Voltar'), onBack: () => { if (win.getMode() !== 'docked') win.minimize(); MeetMap.toolsButton()?.click(); } });
    win.body.style.padding = '0';
    const entry = recorder.addTool({ iconPath: LOCK, glyph: 'lock', title: tr('Encryption', 'Criptografia'), subtitle: '', window: win });

    let pendingCount = 0, pendingSince = 0, dismissMissing;
    let confirmationMeeting = null, confirmed = false, dismissConfirmation;
    let stopped = false;
    async function refresh() {
      const s = await MeetE2ee.status();
      if (stopped) return;
      const inCall = !!MeetMap.leave?.();
      MeetMode.trackCall(inCall);
      const mode = await MeetMode.get();
      if (stopped) return;
      const keys = MeetE2ee.keys();
      const full = mode === 'full';
      fullSync.update(mode, inCall);
      fullOffer.update(mode);
      const total = MeetMap.callPeopleCount();
      const blocked = !!(s?.blocked || s?.video?.blocked);
      const needsReload = blocked || (full && (!s?.hooked || !s.video));
      const mediaReady = !needsReload && s?.active && s.video?.active &&
        (!(s.senders || s.video.senders) || (s.workerReady && s.sendKey));
      const ready = inCall && full && mediaReady && chat.status().on && fullSync.confirmed(total, keys);
      const meeting = full && inCall ? MeetRoom.meetingFromUrl() : null;
      if (meeting !== confirmationMeeting) {
        confirmationMeeting = meeting;
        confirmed = false;
        dismissConfirmation?.();
        dismissConfirmation = undefined;
      }
      if (meeting && ready && !confirmed) {
        confirmed = true;
        dismissConfirmation = MeetSecureChip.show(tr('Call secured with encryption', 'Chamada segura com criptografia'));
      } else if (!ready && dismissConfirmation) {
        dismissConfirmation();
        dismissConfirmation = undefined;
      }
      if (ready) {
        setMediaView('protected', tr('Audio, video and chat protected', 'Áudio, vídeo e chat protegidos'),
          tr('End-to-end encryption enabled', 'Criptografia de ponta a ponta ativada'));
      } else if (needsReload) {
        setMediaView('pending', tr('Audio and video need attention', 'Áudio e vídeo precisam de atenção'),
          tr('Reload and rejoin the call.', 'Recarregue e entre de novo na chamada.'), 'reload');
      } else if (full) {
        const detail = !keys.connected && total !== 1
          ? tr('Connecting to the room to turn on encryption.', 'Conectando à sala para ativar a criptografia.')
          : mediaReady
            ? tr('Waiting for encryption to be confirmed for everyone.', 'Aguardando a confirmação da criptografia para todos.')
            : tr('Preparing audio, video and chat protection.', 'Preparando a proteção de áudio, vídeo e chat.');
        setMediaView('pending', tr('Turning on call protection', 'Ativando a proteção da chamada'), detail);
      } else {
        setMediaView('limited', tr('Audio and video need extra protection', 'Áudio e vídeo sem proteção adicional'),
          tr('Meet Enhancer’s end-to-end encryption is also off for chat.', 'O chat também está sem a criptografia de ponta a ponta do Meet Enhancer.'));
      }
      enable.hidden = full || needsReload;
      rejoin.hidden = !needsReload;
      turnOff.hidden = !full;
      code.hidden = !ready || !keys.code;
      if (!code.hidden && codeValue.textContent !== keys.code) codeValue.textContent = keys.code;
      entry.setSubtitle(ready ? tr('Call protected', 'Chamada protegida') : tr('Canvas protected', 'Canvas protegido'));

      // The Meet roster and room presence update independently on join, share and reconnect.
      const count = full && inCall ? unconfirmedPeople() : 0;
      const now = performance.now();
      if (count !== pendingCount) {
        pendingCount = count;
        pendingSince = now;
        missing.hidden = true;
        dismissMissing?.();
        dismissMissing = undefined;
      }
      if (missing.hidden && count && now - pendingSince >= PRESENCE_GRACE_MS) {
        missingText.textContent = tr(
          `Meet Enhancer hasn’t confirmed a connection for ${count} ${count === 1 ? 'person' : 'people'}. They may be unable to hear, see or read what you send while call encryption is on.`,
          `O Meet Enhancer ainda não confirmou a conexão de ${count} ${count === 1 ? 'pessoa' : 'pessoas'}. Com a criptografia da chamada ligada, ${count === 1 ? 'ela pode' : 'elas podem'} ter dificuldade para ouvir, ver ou ler o que você envia.`);
        missing.hidden = false;
        dismissMissing = notify(missingText.textContent, { label: turnOffLabel, dismiss: tr('Keep protection on', 'Manter proteção'), run: changeMode('auto') });
      }
    }
    const fullOffer = MeetFullOffer.start({ notify });
    const fullSync = syncFullMode(fullOffer, () => { void refresh(); });
    const offMode = MeetMode.follow((mode) => {
      fullSync.update(mode, !!MeetMap.leave?.());
      fullOffer.update(mode);
      void refresh();
    });
    const offKeys = MeetE2ee.onKeys(() => { void refresh(); });
    const offChat = chat.onChange(() => { void refresh(); });
    const timer = setInterval(() => { void refresh(); }, 2000);
    void refresh();

    return {
      window: win,
      stop() { stopped = true; clearInterval(timer); offMode(); fullSync.stop(); fullOffer.stop(); offKeys(); offChat(); dismissMissing?.(); dismissConfirmation?.(); entry.remove(); win.destroy(); },
    };
  }

  globalThis.MeetE2eeUI = { start };
})();
