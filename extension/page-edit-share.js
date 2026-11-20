/* Invitations to live page edits, inside Meet: when someone in the room shares a page from the
   Page Editor ("Share this page live"), a card bottom-left offers to open it. Opening goes through
   background.js, which opens the page and joins the session (asking once for that site).

   Room messages (channel "page-edit"): { t:'session', s, url, title, name } repeated while
   sharing, { t:'end', s } when it stops. Isolated in Shadow DOM, built without HTML parsing. */
(() => {
  'use strict';
  const CSS = `
    :host { all: initial; }
    .stack { position: fixed; z-index: 2147483000; left: 16px; bottom: 96px; display: flex; flex-direction: column; gap: 8px; width: min(360px, calc(100vw - 32px)); }
    .card { box-sizing: border-box; display: grid; grid-template-columns: 40px minmax(0, 1fr); gap: 0 12px; padding: 16px 16px 10px; border-radius: 16px; background: var(--me-2d2e31,#2d2e31); color: var(--me-e3e3e3,#e3e3e3);
      box-shadow: 0 4px 8px 3px #00000026, 0 1px 3px #0000004d; font: 400 14px/20px "Google Sans Text","Google Sans",Roboto,Arial,sans-serif; animation: enter 200ms cubic-bezier(.2,0,0,1); }
    .icon { width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center; background: var(--me-004a77,#004a77); color: var(--me-c2e7ff,#c2e7ff); }
    .icon svg { width: 22px; height: 22px; fill: currentColor; }
    .card > div { min-width: 0; }
    .title { margin: 0; overflow-wrap: anywhere; font: 500 16px/24px "Google Sans",Roboto,Arial,sans-serif; }
    .text { margin: 2px 0 0; color: var(--me-c4c7c5,#c4c7c5); overflow-wrap: anywhere; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .actions { grid-column: 1 / -1; display: flex; justify-content: flex-end; gap: 8px; margin-top: 8px; }
    button { all: unset; box-sizing: border-box; cursor: pointer; height: 36px; padding: 0 16px; border-radius: 18px; font: 500 14px/36px "Google Sans",Roboto,Arial,sans-serif; color: var(--me-a8c7fa,#a8c7fa); }
    button:hover { background: #a8c7fa14; }
    button:focus-visible { outline: 2px solid var(--me-a8c7fa,#a8c7fa); outline-offset: 2px; }
    button.primary { background: var(--me-a8c7fa,#a8c7fa); color: var(--me-062e6f,#062e6f); }
    button.primary:hover { background: var(--me-b9d3fb,#b9d3fb); }
    @keyframes enter { from { opacity: 0; transform: translateY(8px); } }
    .scrim { position: fixed; inset: 0; z-index: 2147483001; display: grid; place-items: center; background: #0009; animation: fade 150ms ease-out; }
    .dialog { box-sizing: border-box; width: min(440px, calc(100vw - 32px)); padding: 24px 24px 16px; border-radius: 28px; background: var(--me-2d2e31,#2d2e31); color: var(--me-e3e3e3,#e3e3e3);
      box-shadow: 0 4px 8px 3px #00000026, 0 1px 3px #0000004d; font: 400 14px/20px "Google Sans Text","Google Sans",Roboto,Arial,sans-serif; animation: enter 200ms cubic-bezier(.2,0,0,1); }
    .dialog h2 { margin: 0 0 8px; font: 400 24px/32px "Google Sans",Roboto,Arial,sans-serif; }
    .dialog p { margin: 0; color: var(--me-c4c7c5,#c4c7c5); }
    .opt { display: flex; align-items: center; gap: 16px; margin: 20px 0 8px; padding: 12px 16px; border-radius: 16px; background: var(--me-37393b,#37393b); cursor: pointer; }
    .opt span { flex: 1; color: var(--me-e3e3e3,#e3e3e3); font-size: 16px; line-height: 24px; }
    .opt small { display: block; color: var(--me-c4c7c5,#c4c7c5); font-size: 13px; line-height: 18px; }
    .opt input { appearance: none; margin: 0; flex: none; position: relative; width: 52px; height: 32px; border-radius: 16px; border: 2px solid var(--me-8e918f,#8e918f); background: var(--me-1e1f20,#1e1f20); cursor: pointer; transition: background 150ms, border-color 150ms; }
    .opt input::before { content: ''; position: absolute; top: 6px; left: 6px; width: 16px; height: 16px; border-radius: 50%; background: var(--me-8e918f,#8e918f); transition: all 150ms; }
    .opt input:checked { background: var(--me-a8c7fa,#a8c7fa); border-color: var(--me-a8c7fa,#a8c7fa); }
    .opt input:checked::before { top: 2px; left: 22px; width: 24px; height: 24px; background: var(--me-062e6f,#062e6f); }
    .opt input:focus-visible { outline: 2px solid var(--me-a8c7fa,#a8c7fa); outline-offset: 2px; }
    .dialog .actions { margin-top: 16px; }
    @keyframes fade { from { opacity: 0; } }
    @media (prefers-reduced-motion: reduce) { .card, .scrim, .dialog { animation: none; } }
  `;
  // Material Symbols "edit_note".
  const ICON = 'M190-410q-12.75 0-21.37-8.68-8.63-8.67-8.63-21.5 0-12.82 8.63-21.32 8.62-8.5 21.37-8.5h240q12.75 0 21.38 8.68 8.62 8.67 8.62 21.5 0 12.82-8.62 21.32-8.63 8.5-21.38 8.5H190Zm0-165q-12.75 0-21.37-8.68-8.63-8.67-8.63-21.5 0-12.82 8.63-21.32 8.62-8.5 21.37-8.5h410q12.75 0 21.38 8.68 8.62 8.67 8.62 21.5 0 12.82-8.62 21.32-8.63 8.5-21.38 8.5H190Zm0-165q-12.75 0-21.37-8.68-8.63-8.67-8.63-21.5 0-12.82 8.63-21.32 8.62-8.5 21.37-8.5h410q12.75 0 21.38 8.68 8.62 8.67 8.62 21.5 0 12.82-8.62 21.32-8.63 8.5-21.38 8.5H190Zm330 550v-81q0-5.57 2-10.78 2-5.22 7-10.22l211.61-210.77q9.11-9.12 20.25-13.18Q772-520 783-520q12 0 23 4.5t20 13.5l37 37q9 9 13 20t4 22q0 11-4.5 22.5t-13.58 20.62L652-169q-5 5-10.22 7-5.21 2-10.78 2h-81q-12.75 0-21.37-8.63Q520-177.25 520-190Zm300-233-37-37 37 37ZM580-220h38l121-122-18-19-19-18-122 121v38Zm141-141-19-18 37 37-18-19Z';

  function el(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (key === 'class') node.className = value;
      else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value);
    }
    node.append(...children);
    return node;
  }
  const icon = () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 -960 960 960');
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', ICON); svg.append(p);
    return svg;
  };

  function start() {
    const host = el('div', { id: 'meet-enhancer-page-edit-invites' });
    const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style'); style.textContent = CSS;
    const stack = el('div', { class: 'stack', role: 'region', 'aria-label': 'Live page edits', 'aria-live': 'polite' });
    shadow.append(style, stack);
    const sessions = new Map(); // id -> { url, title, name, at }
    // Short notices: a live page session or a presentation the person was in has ended.
    const notices = [];
    function notify(text) {
      const n = { text: String(text).slice(0, 160) };
      notices.push(n);
      render();
      setTimeout(() => { const i = notices.indexOf(n); if (i >= 0) notices.splice(i, 1); render(); }, 6000);
    }
    const onNotice = (m, sender, respond) => {
      if (sender.id !== chrome.runtime.id || sender.tab || m?.type !== 'PE_NOTICE') return;
      notify(m.text); respond({ ok: true });
    };
    chrome.runtime.onMessage.addListener(onNotice);
    const dismissed = new Set();
    let unsubscribe = [];
    // The page editor opens by itself on other pages during the call (background.js); this tab
    // says when the call starts and ends. Without the permission for all sites, one card asks.
    let inCall = null, offer = false, offerDismissed = false;
    // Meet's screen share (meet-capture-hook.js): background.js recognises the presented tab and
    // turns annotations on there. Before Chrome's picker opens, a dialog here asks whether the
    // people watching may also edit the page (only when presented tabs can be recognised, that is
    // with the permission for all sites). The last answer is remembered as the next default.
    let canAnnotate = false;
    const tellHook = () => window.postMessage({ __meetEnhancerCaptureConfig: true, ask: canAnnotate }, location.origin);
    async function checkAnnotate() {
      const reply = await chrome.runtime.sendMessage({ type: 'PE_CAN_ANNOTATE' }).catch(() => null);
      canAnnotate = !!reply?.ok;
      tellHook();
    }
    const annotateTimer = setInterval(() => void checkAnnotate(), 5000);
    void checkAnnotate();
    let asking = null; // { id, edits }
    function answer(id, go, edits) {
      if (!asking || asking.id !== id) return;
      asking = null;
      render();
      // Inside the click on the dialog: background.js can still open the side panel.
      if (go) void chrome.runtime.sendMessage({ type: 'PE_PICKING', edits: !!edits }).catch(() => {});
      if (go) void chrome.storage.local.set({ peShareEdits: !!edits }).catch(() => {});
      window.postMessage({ __meetEnhancerCaptureAnswer: true, id, go }, location.origin);
    }
    const onCapture = (event) => {
      if (event.source !== window || !event.data?.__meetEnhancerCapture) return;
      if (event.data.phase === 'ask' && Number.isInteger(event.data.id)) {
        const id = event.data.id;
        if (asking) answer(asking.id, false);
        asking = { id, edits: false };
        window.postMessage({ __meetEnhancerCaptureAnswer: true, id, shown: true }, location.origin);
        void chrome.storage.local.get('peShareEdits').then((v) => { if (asking?.id === id) { asking.edits = !!v.peShareEdits; render(); } }).catch(() => render());
        return;
      }
      // The share picker opens (still within the click) or was cancelled: see background.js.
      if (event.data.phase === 'picking' || event.data.phase === 'cancel') {
        void chrome.runtime.sendMessage({ type: event.data.phase === 'picking' ? 'PE_PICKING' : 'PE_PICK_CANCEL' }).catch(() => {});
        return;
      }
      const { handle, live } = event.data;
      void chrome.runtime.sendMessage({ type: 'PE_CAPTURED_TAB', handle: typeof handle === 'string' ? handle.slice(0, 200) : null, live: !!live }).catch(() => {});
    };
    addEventListener('message', onCapture);
    async function checkCall() {
      let now = false;
      try { now = !!MeetMap.leave(); } catch {}
      if (now === inCall) return;
      inCall = now;
      const reply = await chrome.runtime.sendMessage({ type: 'PE_MEETING', inCall: now }).catch(() => null);
      offer = now && !!reply?.needsPermission && !offerDismissed;
      render();
    }
    const callTimer = setInterval(() => void checkCall(), 2000);
    void checkCall();
    const onHide = () => { try { void chrome.runtime.sendMessage({ type: 'PE_MEETING', inCall: false }).catch(() => {}); } catch {} };
    addEventListener('pagehide', onHide);

    function dialog() {
      const { id } = asking;
      const edits = el('input', { type: 'checkbox', role: 'switch' });
      edits.checked = asking.edits;
      edits.addEventListener('change', () => { if (asking) asking.edits = edits.checked; });
      const go = el('button', { type: 'button', class: 'primary', onclick: () => answer(id, true, edits.checked) }, 'Choose what to present');
      const box = el('div', { class: 'dialog', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'pe-ask-title' },
        el('h2', { id: 'pe-ask-title' }, 'Present a tab'),
        el('p', {}, 'If you present a tab, the people watching get drawing tools over it, and what they draw appears on the page, live.'),
        el('label', { class: 'opt' }, el('span', {}, 'Let them edit the page too', el('small', {}, 'Select, change text and style, move, hide, delete')), edits),
        el('div', { class: 'actions' },
          el('button', { type: 'button', onclick: () => answer(id, false) }, 'Cancel'),
          go));
      const scrim = el('div', { class: 'scrim' }, box);
      scrim.addEventListener('click', (e) => { if (e.target === scrim) answer(id, false); });
      scrim.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); answer(id, false); } });
      setTimeout(() => go.focus(), 0);
      return scrim;
    }

    function render() {
      const cards = [];
      for (const n of notices) {
        cards.push(el('div', { class: 'card', role: 'status' },
          el('div', { class: 'icon', 'aria-hidden': 'true' }, icon()),
          el('div', {}, el('p', { class: 'text', style: 'white-space:normal;color:#e3e3e3;margin-top:8px' }, n.text)),
          el('div', { class: 'actions' }, el('button', { type: 'button', onclick: () => { notices.splice(notices.indexOf(n), 1); render(); } }, 'OK'))));
      }
      if (offer) {
        cards.push(el('div', { class: 'card', role: 'alertdialog', 'aria-label': 'Page editor during the call' },
          el('div', { class: 'icon', 'aria-hidden': 'true' }, icon()),
          el('div', {},
            el('p', { class: 'title' }, 'Page editor on your other tabs'),
            el('p', { class: 'text', style: 'white-space:normal' }, 'During the call, the editor toolbar opens at the bottom of every page you visit. Chrome asks you to allow it on all sites, once.')),
          el('div', { class: 'actions' },
            el('button', { type: 'button', onclick: () => { offer = false; offerDismissed = true; render(); } }, 'Not now'),
            el('button', { type: 'button', class: 'primary', onclick: () => {
              offer = false; offerDismissed = true; render();
              void chrome.runtime.sendMessage({ type: 'PE_ASK_ALL_SITES' }).catch(() => {});
            } }, 'Allow'))));
      }
      for (const [id, s] of sessions) {
        if (dismissed.has(id)) continue;
        let site = '';
        try { site = new URL(s.url).hostname.replace(/^www\./, ''); } catch { continue; }
        cards.push(el('div', { class: 'card', role: 'alertdialog', 'aria-label': 'Live page edit' },
          el('div', { class: 'icon', 'aria-hidden': 'true' }, icon()),
          el('div', {},
            el('p', { class: 'title' }, `${s.name || 'A participant'} is editing a page live`),
            el('p', { class: 'text', title: s.url }, s.title ? `${s.title} · ${site}` : site)),
          el('div', { class: 'actions' },
            el('button', { type: 'button', onclick: () => { dismissed.add(id); render(); } }, 'Dismiss'),
            el('button', { type: 'button', class: 'primary', onclick: () => {
              dismissed.add(id); render();
              void chrome.runtime.sendMessage({ type: 'PE_OPEN_SHARED', url: s.url, s: id }).catch(() => {});
            } }, 'Open'))));
      }
      stack.replaceChildren(...cards);
      const open = shadow.querySelector('.scrim');
      if (asking && !open) shadow.append(dialog());
      if (!asking && open) open.remove();
      const any = cards.length || asking;
      if (any && !host.isConnected) (document.body || document.documentElement).append(host);
      if (!any) host.remove();
    }

    function receive(from, m) {
      if (!m || typeof m.s !== 'string' || m.s.length > 40) return;
      if (m.t === 'session' && /^https?:\/\//.test(String(m.url || ''))) {
        const isNew = !sessions.has(m.s);
        sessions.set(m.s, { from, url: String(m.url).slice(0, 2000), title: String(m.title || '').slice(0, 120), name: String(m.name || '').slice(0, 40), at: Date.now() });
        if (isNew) render();
      } else if (m.t === 'end') { sessions.delete(m.s); render(); }
    }
    function attach(connection) {
      for (const off of unsubscribe) off();
      unsubscribe = [];
      if (!connection) return;
      unsubscribe = [
        connection.on('message', ({ from, data }) => { if (data && data.ch === 'page-edit') receive(from, data.body); }),
        connection.on('peer-left', (p) => { for (const [id, s] of sessions) if (s.from === p.participantId) sessions.delete(id); render(); }),
      ];
    }
    const offConnection = MeetRoom.onConnection(attach);
    attach(MeetRoom.current()?.connection ?? null);
    return { notify, stop() { chrome.runtime.onMessage.removeListener(onNotice); removeEventListener('message', onCapture); if (asking) answer(asking.id, false); canAnnotate = false; tellHook(); clearInterval(annotateTimer); clearInterval(callTimer); removeEventListener('pagehide', onHide); onHide(); offConnection(); attach(null); host.remove(); } };
  }

  globalThis.MeetPageEditShare = { start };
})();
