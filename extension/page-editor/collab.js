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
  const MAX_FRAME = 40 * 1024; // sealed end to end in the room (about 4/3), under its 64 KiB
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

  // Once connected on purpose, the link comes back by itself when it drops (the service worker
  // restarted, the Meet tab reloaded): a presented tab must keep announcing itself to the viewers.
  let wanted = false, retryTimer = 0, retryDelay = 1000;
  C.connect = () => {
    wanted = true;
    clearTimeout(retryTimer); retryTimer = 0;
    if (C.port) return;
    let port;
    try { port = C.port = chrome.runtime.connect({ name: 'pe-collab' }); } catch { return; }
    port.onMessage.addListener((m) => { if (m?.type === 'state' && m.connected) retryDelay = 1000; onMessage(m); });
    port.onDisconnect.addListener(() => {
      void chrome.runtime.lastError;
      if (C.port !== port) return;
      C.port = null; C.connected = false; changed();
      // Only while it matters: this tab is presented (stream.js) or in a live session.
      if (!wanted || retryTimer || !(C.session || PE.stream?.id)) return;
      // The extension was reloaded or removed: this script is orphaned, nothing to reconnect to.
      try { if (!chrome.runtime?.id) return; } catch { return; }
      retryTimer = setTimeout(() => { retryTimer = 0; if (wanted && !C.port && (C.session || PE.stream?.id)) C.connect(); }, retryDelay);
      retryDelay = Math.min(retryDelay * 2, 15000);
    });
  };
  C.disconnect = () => { wanted = false; clearTimeout(retryTimer); retryTimer = 0; const port = C.port; C.port = null; C.connected = false; try { port?.disconnect(); } catch {} };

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
      // The host left the meeting: the session is over for those who joined it.
      if (C.session && !C.session.host && m.peer === C.session.hostId) { ended(C.offers.get(C.session.id)?.name || ''); return; }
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
    C.session.hostId = C.offers.get(id)?.from ?? null;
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

  /** The host stopped, closed the page, went to another page or left the meeting: this person
      leaves too, and a tab that the invitation opened for them is closed (background.js), like the
      Canvas closing for those who were following it. */
  function ended(name) {
    const id = C.session?.id;
    if (!id) return;
    C.stop();
    PE.emit('collab-ended', { name });
    try { void chrome.runtime.sendMessage({ type: 'PE_SESSION_ENDED', s: id, name }).catch(() => {}); } catch {}
  }
  // Closing the page or going to another one ends the session for the others (host) or leaves it.
  addEventListener('pagehide', () => { if (C.session) C.stop(); });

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
    if (b.t === 'end') { C.offers.delete(b.s); if (mine && !C.session.host) ended(name); changed(); return; }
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
      C.session.hostId ??= from;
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
    if (laser) laserPoints(id, [[x, y]]);
    clearTimeout(c.timer);
    c.timer = setTimeout(() => { c.el.style.display = 'none'; }, 8000);
  }
  function removeCursor(id) { const c = cursors.get(id); if (c) { clearTimeout(c.timer); c.el.remove(); cursors.delete(id); } }

  // ---------- Laser pointers of the others ----------
  // One smooth line through every point received, fading from the tail, with a solid head: no
  // separate dots and no blur (the video codec turns soft glows into blocks). Drawn on a canvas
  // over the viewport, inside the annotation layer (page coordinates), so it is in a tab share too.
  const trails = new Map(); // id -> [{ x, y, t }] (page coordinates)
  const heads = new Map();  // id -> { x, y, t }
  const TAIL = 550, HEAD = 1400;
  let laserCanvas = null, laserLoop = 0;
  function laserPoints(id, pts) {
    if (!pts.length) return;
    const now = performance.now(), list = trails.get(id) || [];
    // A batch covers ~50 ms: spread its points over that time so the tail fades evenly.
    pts.forEach(([x, y], i) => { if (Number.isFinite(x) && Number.isFinite(y)) list.push({ x, y, t: now - (pts.length - 1 - i) * (50 / pts.length) }); });
    trails.set(id, list.slice(-600));
    const last = list.at(-1);
    if (last) heads.set(id, { ...last, t: now });
    if (!laserLoop) laserLoop = requestAnimationFrame(drawLasers);
  }
  C.laserPoints = laserPoints;
  function drawLasers() {
    laserLoop = 0;
    const { root } = PE.layer();
    if (!laserCanvas?.isConnected) { laserCanvas = document.createElement('canvas'); laserCanvas.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none'; root.append(laserCanvas); }
    const dpr = devicePixelRatio || 1, W = innerWidth, H = innerHeight;
    laserCanvas.style.left = `${scrollX}px`; laserCanvas.style.top = `${scrollY}px`;
    laserCanvas.style.width = `${W}px`; laserCanvas.style.height = `${H}px`;
    if (laserCanvas.width !== Math.round(W * dpr) || laserCanvas.height !== Math.round(H * dpr)) { laserCanvas.width = Math.round(W * dpr); laserCanvas.height = Math.round(H * dpr); }
    const c = laserCanvas.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, W, H);
    c.lineCap = 'round'; c.lineJoin = 'round';
    const now = performance.now();
    let alive = false;
    for (const [id, list] of trails) {
      while (list.length && now - list[0].t > TAIL) list.shift();
      if (!list.length) { trails.delete(id); continue; }
      alive = true;
      const p = list.map((q) => [q.x - scrollX, q.y - scrollY, q.t]);
      for (let i = 1; i < p.length; i++) {
        const life = Math.max(0, 1 - (now - p[i][2]) / TAIL);
        const [x0, y0] = p[i - 1], [x1, y1] = p[i];
        const from = i > 1 ? [(p[i - 2][0] + x0) / 2, (p[i - 2][1] + y0) / 2] : [x0, y0];
        c.strokeStyle = `rgba(234,67,53,${(0.9 * life).toFixed(3)})`;
        c.lineWidth = 1.5 + 4.5 * life;
        c.beginPath(); c.moveTo(from[0], from[1]); c.quadraticCurveTo(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2); c.stroke();
      }
      if (p.length > 1) { const a = p.at(-2), b = p.at(-1); c.strokeStyle = 'rgba(234,67,53,.9)'; c.lineWidth = 6; c.beginPath(); c.moveTo((a[0] + b[0]) / 2, (a[1] + b[1]) / 2); c.lineTo(b[0], b[1]); c.stroke(); }
    }
    for (const [id, h] of heads) {
      const age = now - h.t;
      if (age > HEAD) { heads.delete(id); continue; }
      alive = true;
      const fade = age < HEAD - 300 ? 1 : (HEAD - age) / 300;
      const x = h.x - scrollX, y = h.y - scrollY;
      c.fillStyle = `rgba(234,67,53,${(0.2 * fade).toFixed(3)})`; c.beginPath(); c.arc(x, y, 12, 0, Math.PI * 2); c.fill();
      c.fillStyle = `rgba(234,67,53,${fade.toFixed(3)})`; c.beginPath(); c.arc(x, y, 6, 0, Math.PI * 2); c.fill();
      c.strokeStyle = `rgba(255,255,255,${(0.95 * fade).toFixed(3)})`; c.lineWidth = 1.5; c.stroke();
    }
    if (alive) laserLoop = requestAnimationFrame(drawLasers); else c.clearRect(0, 0, W, H);
  }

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
