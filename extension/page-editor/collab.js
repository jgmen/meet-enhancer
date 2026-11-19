/* Live editing with the meeting: the edits made on this page go to the people in the same Google
   Meet call (the extension's meeting room), who open the same page and see them as they happen,
   with everyone's pointer. Requires a Meet tab whose shared Canvas room is connected.

   Path: this tab -> background.js (port "pe-collab") -> Meet tab, room-bridge.js channel
   "page-edit" -> the room -> the other participants. Messages ({ t, s: session, ... }):
     session  someone shares this page (url, title, name); repeated while sharing
     sync     a newcomer asks the sharer for the current state -> state (ops, in parts)
     op       one edit (the same data as the undo history), cursor, laser, end
   Frames are limited to 64 KiB: the state goes in parts and a single larger op (a big image)
   is not sent. Incoming ops are rebuilt by core.js with its allowlist (no scripts or handlers). */
(() => {
  'use strict';
  const PE = globalThis.PageEditor;
  if (PE.collab) return;
  const MAX_FRAME = 48 * 1024;
  const COLORS = ['#1a73e8', '#e8710a', '#188038', '#d93025', '#a142f4', '#007b83', '#c26401', '#e52592'];
  const colorFor = (id) => { let n = 0; for (const c of String(id)) n = (n * 31 + c.charCodeAt(0)) >>> 0; return COLORS[n % COLORS.length]; };

  const C = PE.collab = {
    port: null, connected: false, noMeet: false, self: null, peers: [],
    session: null,        // { id, host: bool }
    offers: new Map(),    // session id -> { from, name, url, key, title, at } shared by others
    members: new Map(),   // participant id -> { name, at }
    name: '',
    colorFor,
  };
  const changed = () => PE.emit('collab', C);
  void chrome.storage.local.get('meetAccountName').then((v) => { C.name = String(v.meetAccountName || '').slice(0, 40); }).catch(() => {});

  C.connect = () => {
    if (C.port) return;
    try { C.port = chrome.runtime.connect({ name: 'pe-collab' }); } catch { return; }
    C.port.onMessage.addListener(onMessage);
    C.port.onDisconnect.addListener(() => { C.port = null; C.connected = false; changed(); });
  };
  C.disconnect = () => { try { C.port?.disconnect(); } catch {} C.port = null; C.connected = false; };

  const send = (body, to) => {
    if (!C.port || !C.connected) return false;
    const size = JSON.stringify(body).length;
    if (size > MAX_FRAME) return false;
    try { C.port.postMessage({ type: 'send', body, to }); return true; } catch { return false; }
  };

  function onMessage(m) {
    if (m?.type === 'state') {
      C.connected = !!m.connected; C.noMeet = !!m.noMeet; C.self = m.self ?? null; C.peers = m.peers || [];
      if (C.connected && C.session?.host) announce();
      changed();
    } else if (m?.type === 'peer-left') {
      C.members.delete(m.peer); removeCursor(m.peer); changed();
    } else if (m?.type === 'message' && m.body && typeof m.body === 'object') {
      PE.emit('collab-message', { from: m.from, body: m.body });
      receive(m.from, m.body);
    }
  }

  // ---------- Sharing ----------
  let announceTimer = 0, offOp = null;
  function announce(to) {
    if (!C.session?.host) return;
    send({ t: 'session', s: C.session.id, url: location.href, key: PE.pageKey(), title: document.title.slice(0, 120), name: C.name }, to);
  }
  function startSession(id, host) {
    C.session = { id, host };
    C.members.clear();
    offOp?.();
    offOp = PE.on('op', (op) => {
      if (!C.session) return;
      if (!send({ t: 'op', s: C.session.id, op })) PE.emit('collab-dropped', op);
    });
    clearInterval(announceTimer);
    if (host) { announce(); announceTimer = setInterval(announce, 15000); }
    changed();
  }
  C.share = () => { C.connect(); startSession(PE.uid(), true); };
  C.join = (id) => {
    C.connect();
    startSession(id, false);
    const ask = () => send({ t: 'sync', s: id, name: C.name });
    if (!ask()) { const off = PE.on('collab', () => { if (C.connected) { off(); ask(); } }); }
  };
  C.stop = () => {
    if (!C.session) return;
    send({ t: C.session.host ? 'end' : 'left', s: C.session.id, name: C.name });
    clearInterval(announceTimer); offOp?.(); offOp = null;
    C.session = null; C.members.clear();
    for (const id of [...cursors.keys()]) removeCursor(id);
    changed();
  };

  // ---------- Receiving ----------
  const parts = new Map(); // session -> { total, got: Map }
  function receive(from, b) {
    if (typeof b.s !== 'string') return;
    const mine = C.session?.id === b.s;
    const name = typeof b.name === 'string' ? b.name.slice(0, 40) : '';
    if (b.t === 'session') {
      if (!mine) { C.offers.set(b.s, { from, name, url: String(b.url || ''), key: String(b.key || ''), title: String(b.title || '').slice(0, 120), at: Date.now() }); changed(); }
      return;
    }
    if (b.t === 'end') { C.offers.delete(b.s); if (mine) { C.stop(); PE.emit('collab-ended', { name }); } changed(); return; }
    if (!mine) return;
    if (name) C.members.set(from, { name, at: Date.now() });
    else if (!C.members.has(from)) C.members.set(from, { name: '', at: Date.now() });
    if (b.t === 'sync' && C.session.host) {
      // The state in parts under the frame limit.
      const ops = PE.appliedOps();
      const chunks = []; let chunk = [], size = 0;
      for (const op of ops) {
        const n = JSON.stringify(op).length;
        if (n > MAX_FRAME - 512) continue;
        if (size + n > MAX_FRAME - 512 && chunk.length) { chunks.push(chunk); chunk = []; size = 0; }
        chunk.push(op); size += n;
      }
      chunks.push(chunk);
      chunks.forEach((c, i) => send({ t: 'state', s: b.s, part: i, total: chunks.length, ops: c, name: C.name }, from));
      changed();
    } else if (b.t === 'state' && !C.session.host) {
      const entry = parts.get(b.s) || { total: b.total, got: new Map() };
      entry.got.set(b.part, Array.isArray(b.ops) ? b.ops : []);
      parts.set(b.s, entry);
      if (entry.got.size === entry.total) {
        parts.delete(b.s);
        const ops = [...entry.got.keys()].sort((x, y) => x - y).flatMap((k) => entry.got.get(k));
        void PE.replay(ops, { reason: 'sync' }).then((r) => PE.emit('collab-synced', r));
      }
    } else if (b.t === 'op') {
      PE.applyRemote(b.op);
    } else if (b.t === 'cursor') {
      showCursor(from, name, +b.x, +b.y, !!b.laser);
    } else if (b.t === 'left') {
      C.members.delete(from); removeCursor(from); changed();
    }
  }

  // ---------- Pointers of the others ----------
  const cursors = new Map(); // id -> { el, timer }
  function showCursor(id, name, x, y, laser) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const { root } = PE.layer();
    let c = cursors.get(id);
    if (!c) {
      const el = document.createElement('div');
      el.className = 'cursor';
      const color = colorFor(id);
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', 'M4 2l16 10-7 1.5L9.5 21z'); path.setAttribute('fill', color); path.setAttribute('stroke', '#fff'); path.setAttribute('stroke-width', '1.5');
      svg.append(path);
      const label = document.createElement('span'); label.style.background = color;
      el.append(svg, label);
      root.append(el);
      c = { el, label, timer: 0 };
      cursors.set(id, c);
    }
    c.label.textContent = name || 'Participant';
    c.el.style.left = `${x}px`; c.el.style.top = `${y}px`;
    c.el.style.display = '';
    if (laser) {
      const dot = document.createElement('div');
      dot.className = 'laser'; dot.style.left = `${x}px`; dot.style.top = `${y}px`;
      root.append(dot);
      dot.animate([{ opacity: 1 }, { opacity: 0, transform: 'scale(.4)' }], { duration: 700, easing: 'ease-out' }).onfinish = () => dot.remove();
    }
    clearTimeout(c.timer);
    c.timer = setTimeout(() => { c.el.style.display = 'none'; }, 8000);
  }
  function removeCursor(id) { const c = cursors.get(id); if (c) { clearTimeout(c.timer); c.el.remove(); cursors.delete(id); } }

  C.send = send;
  C.showCursor = showCursor;
  C.removeCursor = removeCursor;

  let lastCursor = 0;
  /** This person's pointer, in page coordinates, at most ~16 times a second. */
  C.pointer = (pageX, pageY, laser = false) => {
    if (!C.session || !C.connected) return;
    const t = performance.now();
    if (!laser && t - lastCursor < 60) return;
    lastCursor = t;
    send({ t: 'cursor', s: C.session.id, x: Math.round(pageX), y: Math.round(pageY), laser, name: C.name });
  };
})();
