/* Meet Enhancer inside Meet's own panels, styled like them:
   - People (div[data-panel-id="1"]): who in the call uses Meet Enhancer, and requests to join
     the shared Canvas (Allow / Deny).
   - Meeting details (div[data-panel-id="5"]): shared Canvas status, connection test, Meet compatibility
     and a connection test.
   Sections are inserted under the panel's heading, in Shadow DOM, built without HTML parsing
   (Meet enforces Trusted Types), and put back if Meet re-renders its panel.

   Names: each instance tells the others its own display name (Google account name, read by
   content.js) over the room ("ui" channel, { t:'hello', name }). Shown as plain text, capped. */
(() => {
  'use strict';
  // Meet's own elements come from meet-map.js (MeetMap), the one place that names them.
  const PEOPLE = MeetMap.SEL.panelContent(MeetMap.PANEL.people), DETAILS = MeetMap.SEL.panelContent(MeetMap.PANEL.details);
  const MAX_NAME = 40;
  const COLORS = ['#e8710a', '#1e8e3e', '#a142f4', '#d93025', '#12b5cb', '#f538a0', '#f9ab00', '#4285f4'];
  const colorFor = (id) => { let h = 0; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return COLORS[h % COLORS.length]; };
  const visible = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };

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
    dl { display: grid; grid-template-columns: auto 1fr; gap: 6px 16px; margin: 4px 0 12px; }
    dt { color: var(--me-c4c7c5,#c4c7c5); }
    dd { margin: 0; overflow-wrap: anywhere; }
    .dot { display: inline-block; width: 8px; height: 8px; margin-right: 6px; border-radius: 50%; background: var(--me-9aa0a6,#9aa0a6); vertical-align: 1px; }
    .ok .dot { background: var(--me-81c995,#81c995); } .warn .dot { background: var(--me-fdd663,#fdd663); } .bad .dot { background: var(--me-f28b82,#f28b82); }
    .result { display: inline-flex; align-items: center; gap: 8px; margin-left: 8px; color: var(--me-e3e3e3,#e3e3e3); font-size: 12px; vertical-align: middle; }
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
    let connection = null, unsubscribe = [], frame = 0, testResult = null, testing = false; // testResult: { kind, text }
    const hosts = { people: makeHost('meet-enhancer-people'), details: makeHost('meet-enhancer-details') };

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
    function statusLine(tone, text) { return el('span', { class: tone }, el('span', { class: 'dot', 'aria-hidden': 'true' }), text); }

    async function testConnection() {
      testing = true; testResult = { kind: 'testing', text: 'Testing…' }; schedule();
      try {
        if (connection?.status === 'open') testResult = { kind: 'ok', text: `Server reachable · ${Math.round(await connection.measure())} ms` };
        else {
          const { server } = await MeetRoom.settings();
          if (!server) testResult = { kind: 'fail', text: 'Shared Canvas is off in this version.' };
          else {
            const t0 = performance.now();
            const res = await fetch(`${server}/health`, { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(8000) });
            testResult = res.ok ? { kind: 'ok', text: `Server reachable · ${Math.round(performance.now() - t0)} ms (not in the room yet)` }
              : { kind: 'fail', text: `Server answered with an error (HTTP ${res.status}).` };
          }
        }
      } catch (error) {
        testResult = { kind: 'fail', text: error?.name === 'TimeoutError' || error?.code === 'timeout' ? 'No answer from the server (timed out).' : 'Can’t reach the server.' };
      } finally { testing = false; schedule(); }
    }

    // Whether the build has a rooms server; its address is never shown.
    let hasServer = false;
    function renderDetails() {
      const r = room(), c = connection;
      // Same wording as the settings popup: the other people in the room.
      const others = c?.status === 'open' ? c.peers.size : 0;
      const canvas = c?.status === 'open' ? statusLine('ok', others === 0 ? 'No participants connected' : others === 1 ? '1 participant connected' : `${others} participants connected`)
        : r?.state === 'waiting-approval' ? statusLine('warn', 'Waiting for approval')
        : r?.state === 'connecting' ? statusLine('warn', 'Connecting…')
        : r?.state === 'denied' ? statusLine('bad', 'Request declined')
        : r?.state === 'error' ? statusLine('bad', `Can’t reach the server${r.lastError ? ` (${r.lastError})` : ''}`)
        : !hasServer ? statusLine('', 'Off')
        : statusLine('warn', 'Not connected');
      const health = globalThis.MeetHealth?.check();
      const missing = health?.inCall ? health.results.filter((x) => x.status === 'fail') : [];
      const meet = !health?.inCall ? statusLine('', 'Checked during the call')
        : missing.length ? statusLine('bad', `Changed: ${missing.map((x) => x.label).join(', ')}`)
        : statusLine('ok', 'All parts found');
      return [
        el('p', { class: 'title' }, 'Meet Enhancer'),
        el('dl', {},
          el('dt', {}, 'Shared Canvas'), el('dd', {}, canvas),
          el('dt', {}, 'Meet'), el('dd', {}, meet)),
        el('div', {},
          el('button', { type: 'button', class: 'outlined', disabled: testing || !hasServer, onclick: () => void testConnection() }, 'Test connection'),
          testResult ? el('span', { class: 'result', role: 'status' }, resultIcon(testResult.kind), testResult.text) : null),
      ];
    }

    // ----- placement -----
    // Under the panel's heading row (a direct child of the panel), else at its top.
    function place(host, panel) {
      const heading = panel.querySelector(MeetMap.SEL.heading);
      let row = heading;
      while (row && row.parentElement !== panel) row = row.parentElement;
      const target = row ? row.nextSibling : panel.firstChild;
      if (host.parentElement !== panel || host.previousSibling !== (row || null)) panel.insertBefore(host, target);
    }

    // Replace a section only when what it shows changed, so buttons aren't swapped mid-click.
    function update(target, parts) {
      const next = el('div', { class: 'section' }, ...parts);
      if (target.body.firstElementChild?.outerHTML !== next.outerHTML) target.body.replaceChildren(next);
    }
    function render() {
      frame = 0;
      const people = [...document.querySelectorAll(PEOPLE)].find(visible);
      const details = [...document.querySelectorAll(DETAILS)].find(visible);
      if (people) { update(hosts.people, renderPeople()); place(hosts.people.host, people); }
      else hosts.people.host.remove();
      if (details) { update(hosts.details, renderDetails()); place(hosts.details.host, details); }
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

    return {
      stop() {
        offConnection(); offState(); attach(null); observer.disconnect(); clearTimeout(frame);
        try { chrome.storage.onChanged.removeListener(onStorage); } catch {}
        hosts.people.host.remove(); hosts.details.host.remove();
      },
    };
  }

  globalThis.MeetPanels = { start };
})();
