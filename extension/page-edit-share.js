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
    .card { box-sizing: border-box; display: grid; grid-template-columns: 40px 1fr; gap: 0 12px; padding: 16px 16px 10px; border-radius: 16px; background: #2d2e31; color: #e3e3e3;
      box-shadow: 0 4px 8px 3px #00000026, 0 1px 3px #0000004d; font: 400 14px/20px "Google Sans Text","Google Sans",Roboto,Arial,sans-serif; animation: enter 200ms cubic-bezier(.2,0,0,1); }
    .icon { width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center; background: #004a77; color: #c2e7ff; }
    .icon svg { width: 22px; height: 22px; fill: currentColor; }
    .title { margin: 0; font: 500 16px/24px "Google Sans",Roboto,Arial,sans-serif; }
    .text { margin: 2px 0 0; color: #c4c7c5; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .actions { grid-column: 1 / -1; display: flex; justify-content: flex-end; gap: 8px; margin-top: 8px; }
    button { all: unset; box-sizing: border-box; cursor: pointer; height: 36px; padding: 0 16px; border-radius: 18px; font: 500 14px/36px "Google Sans",Roboto,Arial,sans-serif; color: #a8c7fa; }
    button:hover { background: #a8c7fa14; }
    button:focus-visible { outline: 2px solid #a8c7fa; outline-offset: 2px; }
    button.primary { background: #a8c7fa; color: #062e6f; }
    button.primary:hover { background: #b9d3fb; }
    @keyframes enter { from { opacity: 0; transform: translateY(8px); } }
    @media (prefers-reduced-motion: reduce) { .card { animation: none; } }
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
    // turns annotations on there, with its controls in the side panel. Nothing is shown here.
    const onCapture = (event) => {
      if (event.source !== window || !event.data?.__meetEnhancerCapture) return;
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
      if (cards.length && !host.isConnected) (document.body || document.documentElement).append(host);
      if (!cards.length) host.remove();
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
    return { notify, stop() { chrome.runtime.onMessage.removeListener(onNotice); removeEventListener('message', onCapture); clearInterval(callTimer); removeEventListener('pagehide', onHide); onHide(); offConnection(); attach(null); host.remove(); } };
  }

  globalThis.MeetPageEditShare = { start };
})();
