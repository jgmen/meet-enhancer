/* Prompts for the shared Canvas, bottom-left like Meet's own notices:
   - to people in the room: "Someone wants to edit the shared Canvas · code 4821 · Deny / Allow"
   - to the person asking: their code while waiting, then approved or declined.
   Isolated in Shadow DOM and built without HTML parsing (Meet enforces Trusted Types). */
(() => {
  'use strict';
  const CSS = `
    :host { all: initial; }
    .stack { position: fixed; z-index: 2147483000; left: 16px; bottom: 96px; display: flex; flex-direction: column; gap: 8px; width: min(360px, calc(100vw - 32px)); }
    .card { box-sizing: border-box; padding: 16px 16px 10px; border-radius: 16px; background: var(--me-2d2e31,#2d2e31); color: var(--me-e3e3e3,#e3e3e3); box-shadow: 0 4px 8px 3px #00000026, 0 1px 3px #0000004d;
      font: 400 14px/20px "Google Sans Text","Google Sans",Roboto,Arial,sans-serif; letter-spacing: .01em; animation: enter 200ms cubic-bezier(0.4,0,0.2,1); }
    .title { margin: 0 0 4px; font: 500 16px/24px "Google Sans",Roboto,Arial,sans-serif; color: var(--me-e3e3e3,#e3e3e3); }
    .text { margin: 0; color: var(--me-c4c7c5,#c4c7c5); }
    .code { display: inline-block; margin-left: 2px; padding: 0 8px; border-radius: 8px; background: var(--me-004a77,#004a77); color: var(--me-c2e7ff,#c2e7ff); font: 500 15px/24px "Google Sans Mono","Roboto Mono",monospace; letter-spacing: .12em; }
    .actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 8px; }
    button { all: unset; box-sizing: border-box; cursor: pointer; min-height: 36px; padding: 8px 16px; border-radius: 18px; font: 500 14px/20px "Google Sans",Roboto,Arial,sans-serif; text-align: center; color: var(--me-a8c7fa,#a8c7fa); }
    button:hover { background: #a8c7fa14; }
    button:focus-visible { outline: 2px solid var(--me-a8c7fa,#a8c7fa); outline-offset: 2px; }
    button.primary { background: var(--me-a8c7fa,#a8c7fa); color: var(--me-062e6f,#062e6f); }
    button.primary:hover { background: var(--me-b9d3fb,#b9d3fb); }
    @keyframes enter { from { opacity: 0; transform: translateY(8px); } }
    @media (prefers-reduced-motion: reduce) { .card { animation: none; } }
  `;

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

  function start() {
    const host = el('div', { id: 'meet-enhancer-room-notices' });
    const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style'); style.textContent = CSS;
    const stack = el('div', { class: 'stack', role: 'region', 'aria-label': 'Meet Enhancer', 'aria-live': 'polite' });
    shadow.append(style, stack);

    let room = null, lastState = null, connection = null, requests = [], hiddenWaiting = false, offConnection = () => {};
    const busy = new Set(); // requests being answered
    const notices = new Map();

    // The page editor's cards (page-edit-share.js) use the same corner: these go above them.
    let placeTimer = 0;
    function place() {
      const other = document.getElementById('meet-enhancer-page-edit-invites')?.shadowRoot?.querySelector('.stack')?.getBoundingClientRect();
      stack.style.bottom = other?.height ? `${Math.round(innerHeight - other.top + 8)}px` : '';
    }
    function mount() {
      if (!host.isConnected) (document.body || document.documentElement).append(host);
      place();
      placeTimer ||= setInterval(place, 500);
    }
    function unmount() { clearInterval(placeTimer); placeTimer = 0; host.remove(); }

    function render() {
      const cards = [];
      for (const r of requests) {
        const decide = (approve) => {
          busy.add(r.requestId);
          try { approve ? connection.approve(r.requestId) : connection.deny(r.requestId); }
          catch { busy.delete(r.requestId); }
          render();
        };
        const waiting = busy.has(r.requestId);
        cards.push(el('div', { class: 'card', role: 'alertdialog', 'aria-label': 'Request to edit the shared Canvas', 'data-request': r.requestId },
          el('p', { class: 'title' }, 'Someone wants to edit the shared Canvas'),
          el('p', { class: 'text' }, 'Their code is ', el('span', { class: 'code' }, r.verification), '. Allow only if it matches the code on their screen.'),
          el('div', { class: 'actions' },
            el('button', { type: 'button', onclick: () => decide(false), ...(waiting ? { disabled: '' } : {}) }, 'Deny'),
            el('button', { type: 'button', class: 'primary', onclick: () => decide(true), ...(waiting ? { disabled: '' } : {}) }, 'Allow'))));
      }
      if (room?.state === 'waiting-approval' && room.request && !hiddenWaiting) {
        cards.push(el('div', { class: 'card', 'data-waiting': '' },
          el('p', { class: 'title' }, 'Asking to edit the shared Canvas'),
          el('p', { class: 'text' }, 'Your code is ', el('span', { class: 'code' }, room.request.verification), '. People already in this meeting’s Canvas will be asked to let you in.'),
          el('div', { class: 'actions' }, el('button', { type: 'button', onclick: () => { hiddenWaiting = true; render(); } }, 'Hide'))));
      }
      if (room?.state === 'denied') {
        cards.push(el('div', { class: 'card', 'data-denied': '' },
          el('p', { class: 'title' }, 'Request declined'),
          el('p', { class: 'text' }, 'You can’t edit the shared Canvas of this meeting yet.'),
          el('div', { class: 'actions' },
            el('button', { type: 'button', onclick: () => { room.state = 'needs-invite'; } }, 'Dismiss'),
            el('button', { type: 'button', class: 'primary', onclick: () => { hiddenWaiting = false; room.knock(); } }, 'Ask again'))));
      }
      for (const { text, action, dismiss } of notices.values()) {
        const run = (event) => {
          if (action.onDismiss && !event.isTrusted) return;
          dismiss();
          action.run();
        };
        cards.push(el('div', { class: 'card', 'data-notice': '' }, el('p', { class: 'text' }, text),
          ...(action ? [el('div', { class: 'actions' },
            el('button', { type: 'button', onclick: () => dismiss(true) }, action.dismiss || 'Dismiss'),
            el('button', { type: 'button', class: 'primary', onclick: run }, action.label))] : [])));
      }
      stack.replaceChildren(...cards);
      if (cards.length) mount(); else unmount();
    }

    // Keep a confirmation visible alongside ordinary notifications. action.slot gives a notice its own
    // place, so the others don't replace it; action.ms is how long it stays (0: until answered).
    function flash(text, action = null) {
      const slot = action?.slot || (action?.onDismiss ? 'confirmation' : 'notice');
      const previous = notices.get(slot);
      if (previous?.action?.onDismiss) previous.dismiss(true);
      else clearTimeout(previous?.timer);
      function dismiss(rejected = false) {
        if (notices.get(slot) !== notice) return;
        notices.delete(slot);
        clearTimeout(notice.timer);
        render();
        if (rejected) action?.onDismiss?.();
      }
      const ms = action?.ms ?? (action ? 15000 : 5000);
      const notice = { text, action, dismiss, timer: ms ? setTimeout(() => dismiss(true), ms) : 0 };
      notices.set(slot, notice);
      return dismiss;
    }

    const offState = MeetRoom.onState((r) => {
      const was = room === r ? lastState : null;
      room = r; lastState = r.state;
      if (was === 'waiting-approval' && (r.state === 'connecting' || r.state === 'connected')) flash('You can now edit the shared Canvas.');
      if (r.state !== 'waiting-approval') hiddenWaiting = false;
      render();
    });

    const offConn = MeetRoom.onConnection((c) => {
      offConnection();
      connection = c; requests = c ? [...c.requests.values()] : [];
      busy.clear();
      offConnection = c ? c.on('requests', (list) => { requests = list; for (const id of [...busy]) if (!list.some((r) => r.requestId === id)) busy.delete(id); render(); }) : () => {};
      if (c) room = MeetRoom.current() ?? room;
      render();
    });

    return {
      /** Shows a short notice and returns a function to dismiss it. */
      notify(text, action) { const dismiss = flash(text, action); render(); return dismiss; },
      stop() {
        offState(); offConn(); offConnection();
        for (const { timer } of notices.values()) clearTimeout(timer);
        notices.clear(); unmount();
      },
    };
  }

  globalThis.MeetRoomUI = { start };
})();
