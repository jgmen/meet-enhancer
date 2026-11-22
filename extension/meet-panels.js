/* Meet Enhancer inside Meet's own panels, styled like them:
   - People (div[data-panel-id="1"]): who in the call uses Meet Enhancer, and requests to join
     the shared Canvas (Allow / Deny).
   - Meeting details (div[data-panel-id="5"]): shared Canvas status, Meet compatibility and connection controls.
   Sections are inserted under the panel's heading, in Shadow DOM, built without HTML parsing
   (Meet enforces Trusted Types), and put back if Meet re-renders its panel.

   Names: each instance tells the others its own display name (Google account name, read by
   content.js) over the room ("ui" channel, { t:'hello', name }). Shown as plain text, capped. */
(() => {
  'use strict';
  // Meet's own elements come from meet-map.js (MeetMap), the one place that names them.
  const MAX_NAME = 40;
  const COLORS = ['#e8710a', '#1e8e3e', '#a142f4', '#d93025', '#12b5cb', '#f538a0', '#f9ab00', '#4285f4'];
  const colorFor = (id) => { let h = 0; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return COLORS[h % COLORS.length]; };

  const CSS = `
    :host { all: initial; display: block; }
    .section { box-sizing: border-box; margin: 4px 0 8px; padding: 8px 16px 12px; border-bottom: 1px solid var(--me-444746,#444746);
      font: 400 14px/20px "Google Sans Text","Google Sans",Roboto,Arial,sans-serif; color: var(--me-e3e3e3,#e3e3e3); letter-spacing: .01em; }
    .title { display: flex; align-items: center; justify-content: space-between; margin: 0 0 4px; color: var(--me-c4c7c5,#c4c7c5); font: 500 12px/16px "Google Sans",Roboto,Arial,sans-serif; letter-spacing: .8px; text-transform: uppercase; }
    .row { display: flex; align-items: center; gap: 12px; min-height: 48px; }
    .avatar { flex: none; display: grid; place-items: center; width: 32px; height: 32px; border-radius: 50%; color: #fff; font: 500 14px/1 "Google Sans",Roboto,Arial,sans-serif; }
    .text { flex: 1; min-width: 0; }
    .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .sub { color: var(--me-c4c7c5,#c4c7c5); font-size: 12px; line-height: 16px; }
    .muted { color: var(--me-c4c7c5,#c4c7c5); }
    .code { padding: 0 6px; border-radius: 6px; background: var(--me-004a77,#004a77); color: var(--me-c2e7ff,#c2e7ff); font: 500 13px/20px "Google Sans Mono","Roboto Mono",monospace; letter-spacing: .1em; }
    .actions { display: flex; gap: 4px; flex: none; }
    button { all: unset; box-sizing: border-box; cursor: pointer; height: 32px; padding: 0 12px; border-radius: 16px; color: var(--me-a8c7fa,#a8c7fa); font: 500 13px/32px "Google Sans",Roboto,Arial,sans-serif; }
    button:hover { background: #a8c7fa14; }
    button:focus-visible { outline: 2px solid var(--me-a8c7fa,#a8c7fa); outline-offset: 2px; }
    button.primary { background: var(--me-a8c7fa,#a8c7fa); color: var(--me-062e6f,#062e6f); }
    button.outlined { border: 1px solid var(--me-8e918f,#8e918f); }
    button:disabled { opacity: .5; cursor: default; }
    .details {
      --details-text: var(--gm3-sys-color-on-surface,var(--me-e3e3e3,#e3e3e3));
      --details-muted: var(--gm3-sys-color-on-surface-variant,var(--me-c4c7c5,#c4c7c5));
      --details-accent: var(--gm3-sys-color-primary,var(--me-a8c7fa,#a8c7fa));
      --details-outline: var(--gm3-sys-color-outline-variant,var(--me-444746,#444746));
      padding-block: 16px;
      border-color: var(--details-outline);
      color: var(--details-text);
      letter-spacing: normal;
    }
    .details-heading { display: flex; align-items: flex-start; gap: 10px; margin-bottom: 16px; }
    .details-heading h3 { margin: 0; font: 500 18px/24px "Google Sans", Roboto, Arial, sans-serif; }
    .details-caption { margin: 2px 0 0; color: var(--details-muted); font-size: 13px; line-height: 18px; }
    .details-icon { display: block; flex: none; width: 18px; height: 18px; }
    .details-heading .details-icon { width: 24px; height: 24px; color: var(--details-accent); }
    .details-status {
      display: grid;
      grid-template-columns: max-content minmax(0, 1fr);
      gap: 8px 16px;
      margin: 0 0 16px;
      font-size: 13px;
    }
    .details-status dt { font-weight: 500; }
    .details-status dd { margin: 0; }
    .status-line { display: flex; align-items: flex-start; gap: 8px; overflow-wrap: anywhere; }
    .dot { flex: none; width: 8px; height: 8px; margin-top: 6px; border-radius: 50%; background: var(--me-9aa0a6,#9aa0a6); }
    .ok .dot { background: var(--me-81c995,#81c995); }
    .warn .dot { background: var(--me-fdd663,#fdd663); }
    .bad .dot { background: var(--me-f28b82,#f28b82); }
    .details-actions { display: flex; flex-wrap: wrap; gap: 8px; }
    .details-actions button {
      display: inline-flex; align-items: center; justify-content: center; gap: 8px;
      height: auto; min-height: 36px; padding: 6px 12px; border-radius: 20px;
      border: 1px solid var(--details-outline); color: var(--details-text); line-height: 20px;
    }
    .details-actions button:enabled:hover { background: color-mix(in srgb, currentColor 8%, transparent); }
    .details-actions button:disabled:hover { background: transparent; }
    .details-actions .test {
      color: var(--details-accent);
      border-color: color-mix(in srgb, var(--details-accent) 55%, var(--details-outline));
    }
    .details-actions .reconnect:disabled { color: var(--details-muted); opacity: .72; }
    .result { display: flex; align-items: flex-start; gap: 8px; margin-top: 10px; color: var(--details-muted); font-size: 12px; overflow-wrap: anywhere; }
    .result-icon { flex: none; width: 20px; height: 20px; overflow: visible; }
    .result-icon--testing { animation: spin 900ms linear infinite; }
    .result-icon--testing circle { fill: none; stroke: var(--me-a8c7fa,#a8c7fa); stroke-width: 2.5; stroke-linecap: round; stroke-dasharray: 30 100; }
    .result-icon .disc { transform-origin: 12px 12px; animation: pop 320ms cubic-bezier(.2,0,0,1.4) both; }
    .result-icon--ok .disc { fill: #6dd58c; } .result-icon--fail .disc { fill: #f2b8b5; }
    .result-icon .mark { fill: none; stroke: var(--me-202124,#202124); stroke-width: 2.6; stroke-linecap: round; stroke-linejoin: round; stroke-dasharray: 20; stroke-dashoffset: 20; animation: draw 260ms 200ms ease-out forwards; }
    .result-icon .mark--late { animation-delay: 320ms; }
    .result-icon--fail { animation: shake 360ms 420ms ease-in-out; }
    @keyframes spin { to { transform: rotate(360deg); } }
    @keyframes pop { from { transform: scale(0); } to { transform: scale(1); } }
    @keyframes draw { to { stroke-dashoffset: 0; } }
    @keyframes shake { 0%, 100% { transform: translateX(0); } 25% { transform: translateX(-3px); } 75% { transform: translateX(3px); } }
    @media (prefers-reduced-motion: reduce) { .result-icon, .result-icon .disc, .result-icon .mark { animation: none; } .result-icon .mark { stroke-dashoffset: 0; } }
  `;

  // Connection test icon: spinner, green check drawing itself, or red X with a shake.
  const SVG = 'http://www.w3.org/2000/svg';
  function svg(tag, attrs) { const n = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v)); return n; }
  const DETAIL_ICONS = {
    brand: 'm11 1 2.6 6.4L20 10l-6.4 2.6L11 19l-2.6-6.4L2 10l6.4-2.6L11 1Zm8 13 1.2 3.8L24 19l-3.8 1.2L19 24l-1.2-3.8L14 19l3.8-1.2L19 14Z',
    test: 'm7 4 13 8-13 8V4Z',
    reconnect: 'M20 8a8 8 0 1 0 0 8M20 3v5h-5',
  };
  function detailsIcon(name) {
    const icon = svg('svg', { class: 'details-icon', viewBox: '0 0 24 24', 'aria-hidden': 'true' });
    icon.append(svg('path', name === 'brand'
      ? { d: DETAIL_ICONS[name], fill: 'currentColor' }
      : { d: DETAIL_ICONS[name], fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
    return icon;
  }
  function resultIcon(kind) {
    const icon = svg('svg', { viewBox: '0 0 24 24', class: `result-icon result-icon--${kind}`, 'aria-hidden': 'true' });
    if (kind === 'testing') icon.append(svg('circle', { cx: 12, cy: 12, r: 9 }));
    else {
      icon.append(svg('circle', { class: 'disc', cx: 12, cy: 12, r: 11 }));
      if (kind === 'ok') icon.append(svg('path', { class: 'mark', d: 'M7 12.5l3.2 3.2L17 9.3', pathLength: 20 }));
      else icon.append(svg('path', { class: 'mark', d: 'M8.5 8.5l7 7', pathLength: 20 }), svg('path', { class: 'mark mark--late', d: 'M15.5 8.5l-7 7', pathLength: 20 }));
    }
    return icon;
  }

  function el(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') node.className = v;
      else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v === true ? '' : v);
    }
    node.append(...children.filter((c) => c !== null && c !== undefined && c !== false));
    return node;
  }

  function start({ rooms }) {
    const names = new Map(); // participantId -> name they announced
    let accountName = '';    // this person's Google account name (content.js stores it)
    let connection = null, unsubscribe = [], frame = 0, testResult = null, testing = false, reconnecting = false; // testResult: { kind, text }
    const hosts = { people: makeHost('meet-enhancer-people'), details: makeHost('meet-enhancer-details') };
    const portuguese = /^pt(?:-|$)/i.test(document.documentElement.lang || navigator.language);
    const detailsText = portuguese ? {
      caption: 'Ferramentas avançadas para sua reunião',
      test: 'Testar conexão',
      reconnect: 'Reconectar',
      connected: (count) => count === 0 ? 'Nenhum participante conectado'
        : count === 1 ? '1 participante conectado' : `${count} participantes conectados`,
      waiting: 'Aguardando aprovação',
      connecting: 'Conectando…',
      declined: 'Solicitação recusada',
      unreachable: 'Não foi possível acessar o servidor',
      off: 'Desativado',
      disconnected: 'Sem conexão',
      checked: 'Verificado durante a chamada',
      changed: 'O Meet mudou',
      allFound: 'Todas as partes encontradas',
      testing: 'Testando…',
      reachable: (ms) => `Servidor acessível · ${ms} ms`,
      outsideRoom: '(fora da sala — use Reconectar)',
      unavailable: 'O Shared Canvas está desativado nesta versão.',
      serverError: (status) => `O servidor retornou um erro (HTTP ${status}).`,
      timedOut: 'O servidor demorou demais para responder.',
      staleSocket: 'O servidor está no ar, mas a conexão desta aba parou de responder. Use Reconectar.',
      reconnecting: 'Reconectando ao Shared Canvas…',
      reconnectingShort: 'Reconectando…',
      reconnected: (count) => `Reconectado · ${count === 0 ? 'nenhum outro participante' : count === 1 ? '1 participante' : `${count} participantes`}`,
      reknocked: 'Pedido de entrada enviado · aguardando aprovação',
      needsInvite: 'Esta reunião precisa de um link de convite.',
      reconnectFailed: 'Não foi possível reconectar. Tente de novo em instantes.',
      stillTrying: 'O servidor ainda não respondeu; continuo tentando em segundo plano.',
    } : {
      caption: 'Advanced tools for your meeting',
      test: 'Test connection',
      reconnect: 'Reconnect',
      connected: (count) => count === 0 ? 'No participants connected'
        : count === 1 ? '1 participant connected' : `${count} participants connected`,
      waiting: 'Waiting for approval',
      connecting: 'Connecting…',
      declined: 'Request declined',
      unreachable: 'Can’t reach the server',
      off: 'Off',
      disconnected: 'Not connected',
      checked: 'Checked during the call',
      changed: 'Changed',
      allFound: 'All parts found',
      testing: 'Testing…',
      reachable: (ms) => `Server reachable · ${ms} ms`,
      outsideRoom: '(not in the room — use Reconnect)',
      unavailable: 'Shared Canvas is off in this version.',
      serverError: (status) => `Server answered with an error (HTTP ${status}).`,
      timedOut: 'No answer from the server (timed out).',
      staleSocket: 'The server is up, but this tab’s connection stopped answering. Use Reconnect.',
      reconnecting: 'Reconnecting to the Shared Canvas…',
      reconnectingShort: 'Reconnecting…',
      reconnected: (count) => `Reconnected · ${count === 0 ? 'no other participants' : count === 1 ? '1 participant' : `${count} participants`}`,
      reknocked: 'Asked to join again · waiting for approval',
      needsInvite: 'This meeting needs an invite link.',
      reconnectFailed: 'Couldn’t reconnect. Try again in a moment.',
      stillTrying: 'No answer from the server yet; still trying in the background.',
    };

    function makeHost(id) {
      const host = document.createElement('div');
      host.id = id;
      const shadow = host.attachShadow({ mode: 'open' });
      const style = document.createElement('style'); style.textContent = CSS;
      const body = document.createElement('div');
      shadow.append(style, body);
      return { host, body };
    }

    const room = () => rooms?.room ?? null;
    const myName = () => accountName.trim().slice(0, MAX_NAME);
    const hello = (to) => {
      try { if (connection?.status === 'open') connection.send({ ch: 'ui', body: { t: 'hello', name: myName() } }, to ? { to } : {}); } catch {}
    };

    function attach(next) {
      for (const off of unsubscribe) off();
      unsubscribe = []; connection = next; names.clear();
      if (next) {
        unsubscribe = [
          next.on('open', () => { hello(); schedule(); }),
          next.on('peer-joined', (p) => { hello(p.participantId); schedule(); }),
          next.on('peer-left', (p) => { names.delete(p.participantId); schedule(); }),
          next.on('requests', schedule),
          next.on('status', schedule),
          next.on('message', ({ from, data }) => {
            const m = data?.ch === 'ui' ? data.body : null;
            if (m?.t !== 'hello') return;
            names.set(from, typeof m.name === 'string' ? m.name.trim().slice(0, MAX_NAME) : '');
            schedule();
          }),
        ];
        if (next.status === 'open') hello();
      }
      schedule();
    }

    // ----- People -----
    function person(id, label, sub, you) {
      const name = label || `Participant ${String(id).slice(0, 4)}`;
      return el('div', { class: 'row' },
        el('span', { class: 'avatar', style: `background:${colorFor(id)}`, 'aria-hidden': 'true' }, name.slice(0, 1).toUpperCase()),
        el('div', { class: 'text' }, el('div', { class: 'name' }, you ? `${name} (You)` : name), el('div', { class: 'sub' }, sub)));
    }

    function renderPeople() {
      const r = room(), c = connection;
      const parts = [];
      if (c?.status === 'open' && c.self) {
        const peers = [...c.peers.values()];
        parts.push(el('p', { class: 'title' }, `Meet Enhancer · ${peers.length + 1}`));
        parts.push(person(c.self.participantId, myName(), 'Shared Canvas', true));
        for (const p of peers) parts.push(person(p.participantId, names.get(p.participantId), 'Shared Canvas', false));
        const requests = [...(c.requests?.values() ?? [])];
        if (requests.length) {
          parts.push(el('p', { class: 'title', style: 'margin-top:8px' }, 'Asking to edit the Canvas'));
          for (const q of requests) {
            parts.push(el('div', { class: 'row' },
              el('span', { class: 'avatar', style: 'background:#5f6368', 'aria-hidden': 'true' }, '?'),
              el('div', { class: 'text' }, el('div', { class: 'name' }, 'Code ', el('span', { class: 'code' }, q.verification)), el('div', { class: 'sub' }, 'Allow if it matches their screen')),
              el('div', { class: 'actions' },
                el('button', { type: 'button', onclick: () => { try { c.deny(q.requestId); } catch {} } }, 'Deny'),
                el('button', { type: 'button', class: 'primary', onclick: () => { try { c.approve(q.requestId); } catch {} } }, 'Allow'))));
          }
        }
      } else {
        parts.push(el('p', { class: 'title' }, 'Meet Enhancer'));
        const state = r?.state;
        const text = !r ? 'Shared Canvas is off in this version.'
          : state === 'waiting-approval' ? null
          : state === 'denied' ? 'Your request to edit the shared Canvas was declined.'
          : 'Not connected to the shared Canvas yet.';
        if (state === 'waiting-approval' && r.request) parts.push(el('p', { class: 'muted', style: 'margin:4px 0' }, 'Waiting for approval · your code ', el('span', { class: 'code' }, r.request.verification)));
        else parts.push(el('p', { class: 'muted', style: 'margin:4px 0' }, text));
      }
      return parts;
    }

    // ----- Meeting details -----
    function statusLine(tone, text) {
      return el('span', { class: `status-line ${tone}`.trim() },
        el('span', { class: 'dot', 'aria-hidden': 'true' }), el('span', {}, text));
    }

    // The server over HTTP, from Meet's page (the same path the room uses).
    async function probeServer() {
      const { server } = await MeetRoom.settings();
      if (!server) return { kind: 'fail', text: detailsText.unavailable };
      const t0 = performance.now();
      try {
        const res = await fetch(`${server}/health`, { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(8000) });
        return res.ok ? { kind: 'ok', ms: Math.round(performance.now() - t0) } : { kind: 'fail', text: detailsText.serverError(res.status) };
      } catch (error) {
        return { kind: 'fail', text: error?.name === 'TimeoutError' ? detailsText.timedOut : `${detailsText.unreachable}.` };
      }
    }

    async function testConnection() {
      if (busy()) return;
      testing = true; testResult = { kind: 'testing', text: detailsText.testing }; schedule();
      try {
        // In the room: a round trip on the room's own socket is the real test.
        if (connection?.status === 'open') {
          try { testResult = { kind: 'ok', text: detailsText.reachable(Math.round(await connection.measure())) }; return; }
          catch { /* the socket did not answer: is it the server or only this connection? */ }
          const probe = await probeServer();
          testResult = probe.kind === 'ok' ? { kind: 'fail', text: detailsText.staleSocket } : probe;
          return;
        }
        const probe = await probeServer();
        testResult = probe.kind === 'ok' ? { kind: 'ok', text: `${detailsText.reachable(probe.ms)} ${detailsText.outsideRoom}` } : probe;
      } finally { testing = false; schedule(); }
    }

    // Drops this tab's room connection and connects again (room.js reconnect), then reports how it went.
    async function reconnect() {
      if (busy() || typeof rooms?.reconnect !== 'function') return;
      reconnecting = true; testResult = { kind: 'testing', text: detailsText.reconnecting }; schedule();
      try {
        const next = await rooms.reconnect();
        if (next?.connection) {
          let timer = 0;
          const timeout = new Promise((resolve) => { timer = setTimeout(resolve, 15000, 'timeout'); });
          const outcome = await Promise.race([next.connection.ready.then(() => 'open', () => 'closed'), timeout]);
          clearTimeout(timer);
          if (outcome === 'open') {
            testResult = { kind: 'ok', text: detailsText.reconnected(next.connection.peers.size) };
            return;
          }
        }
        const state = next?.state;
        testResult = !next ? { kind: 'fail', text: detailsText.unavailable }
          : state === 'waiting-approval' ? { kind: 'ok', text: detailsText.reknocked }
          : state === 'needs-invite' ? { kind: 'fail', text: detailsText.needsInvite }
          : state === 'error' ? { kind: 'fail', text: `${detailsText.unreachable}${next.lastError ? ` (${next.lastError})` : ''}.` }
          : state === 'connecting' ? { kind: 'fail', text: detailsText.stillTrying }
          : { kind: 'fail', text: detailsText.reconnectFailed };
      } catch {
        testResult = { kind: 'fail', text: detailsText.reconnectFailed };
      } finally { reconnecting = false; schedule(); }
    }
    const busy = () => testing || reconnecting;

    // Whether the build has a rooms server; its address is never shown.
    let hasServer = false;
    function renderDetails() {
      const r = room(), c = connection;
      // Same wording as the settings popup: the other people in the room.
      const others = c?.status === 'open' ? c.peers.size : 0;
      const canvas = c?.status === 'open' ? statusLine('ok', detailsText.connected(others))
        : r?.state === 'waiting-approval' ? statusLine('warn', detailsText.waiting)
        : r?.state === 'connecting' ? statusLine('warn', detailsText.connecting)
        : r?.state === 'denied' ? statusLine('bad', detailsText.declined)
        : r?.state === 'error' ? statusLine('bad', `${detailsText.unreachable}${r.lastError ? ` (${r.lastError})` : ''}`)
        : !hasServer ? statusLine('', detailsText.off)
        : statusLine('warn', detailsText.disconnected);
      const health = globalThis.MeetHealth?.check();
      const missing = health?.inCall ? health.results.filter((x) => x.status === 'fail') : [];
      const meet = !health?.inCall ? statusLine('', detailsText.checked)
        : missing.length ? statusLine('bad', `${detailsText.changed}: ${missing.map((x) => x.label).join(', ')}`)
        : statusLine('ok', detailsText.allFound);
      return [
        el('header', { class: 'details-heading' }, detailsIcon('brand'),
          el('div', {}, el('h3', {}, 'Meet Enhancer'), el('p', { class: 'details-caption' }, detailsText.caption))),
        el('dl', { class: 'details-status' },
          el('dt', {}, 'Shared Canvas'), el('dd', {}, canvas),
          el('dt', {}, 'Meet'), el('dd', {}, meet)),
        el('div', { class: 'details-actions' },
          el('button', { type: 'button', class: 'test', disabled: busy() || !hasServer, onclick: () => void testConnection() },
            detailsIcon('test'), detailsText.test),
          el('button', { type: 'button', id: 'reconnect', class: 'reconnect', disabled: busy() || !hasServer || !MeetRoom.meetingFromUrl(), onclick: () => void reconnect() },
            detailsIcon('reconnect'), reconnecting ? detailsText.reconnectingShort : detailsText.reconnect)),
        testResult ? el('div', { class: 'result', role: 'status' }, resultIcon(testResult.kind), testResult.text) : null,
      ];
    }

    // ----- placement -----
    // Under the panel's heading row (a direct child of the panel), else at its top.
    // Inserted once per panel: a host already in the panel stays put, so it never trades places
    // with something else inserted there (an older copy of this script did that 4× a second).
    function place(host, panel) {
      if (host.parentElement === panel) return;
      const heading = panel.querySelector(MeetMap.SEL.heading);
      let row = heading;
      while (row && row.parentElement !== panel) row = row.parentElement;
      panel.insertBefore(host, row ? row.nextSibling : panel.firstChild);
    }

    // Replace a section only when what it shows changed, so buttons aren't swapped mid-click.
    function update(target, parts, className = 'section') {
      const next = el('div', { class: className }, ...parts);
      if (target.body.firstElementChild?.outerHTML !== next.outerHTML) target.body.replaceChildren(next);
    }
    // After an unpacked reload Chrome can leave this script running with a dead extension context:
    // that copy takes its sections out and stops instead of drawing next to the new one.
    const alive = () => { try { return !!chrome.runtime?.id; } catch { return false; } };
    function render() {
      frame = 0;
      if (!alive()) { stop(); return; }
      // Open panels only (MeetMap skips the copy Meet keeps while a panel closes).
      const people = MeetMap.find('people');
      const details = MeetMap.find('meetingDetails');
      if (people) { update(hosts.people, renderPeople()); place(hosts.people.host, people); }
      else hosts.people.host.remove();
      if (details) { update(hosts.details, renderDetails(), 'section details'); place(hosts.details.host, details); }
      else hosts.details.host.remove();
    }
    // Meet changes its page constantly (speaking indicators, tiles): at most 4 renders a second.
    function schedule() { if (!frame) frame = setTimeout(render, 250); }

    // Meet mounts its panels lazily and re-renders them: watch, but ignore our own hosts.
    const observer = new MutationObserver((records) => {
      if (records.some((r) => !hosts.people.host.contains(r.target) && !hosts.details.host.contains(r.target))) schedule();
    });
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-expanded', 'hidden', MeetMap.ATTR.panelId] });
    const refreshServer = () => MeetRoom.settings().then(({ server }) => { hasServer = !!server; schedule(); }).catch(() => {});
    void refreshServer();
    void chrome.storage.local.get('meetAccountName').then((v) => { accountName = typeof v.meetAccountName === 'string' ? v.meetAccountName : ''; hello(); schedule(); }).catch(() => {});
    const onStorage = (changes, area) => {
      if (area !== 'local') return;
      if ('meetRoomServer' in changes) void refreshServer();
      if ('meetAccountName' in changes) { accountName = String(changes.meetAccountName.newValue || ''); hello(); schedule(); }
    };
    chrome.storage.onChanged.addListener(onStorage);
    const offConnection = MeetRoom.onConnection(attach);
    const offState = MeetRoom.onState(schedule);
    attach(rooms?.room?.connection ?? null);

    function stop() {
      offConnection(); offState(); attach(null); observer.disconnect(); clearTimeout(frame); frame = -1;
      try { chrome.storage.onChanged.removeListener(onStorage); } catch {}
      hosts.people.host.remove(); hosts.details.host.remove();
    }
    return { stop };
  }

  globalThis.MeetPanels = { start };
})();
