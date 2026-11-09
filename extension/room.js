/* Meeting room: maps the current Meet code to a room on the rooms Worker, keeps this
   instance's credential, and connects automatically. Transport lives in room-transport.js;
   prompts live in room-ui.js.

   Getting in: the first instance in a meeting creates the room. Later ones ask to join
   (knock) automatically; anyone already in the room approves them, after comparing the
   4-digit code both see. An invite (link or "<code>.<secret>") skips the approval.

     const room = MeetRoom.current();          // room for this tab, once started by content.js
     const invite = await room.inviteLink();   // owner: share with the other participant
     await room.join(invite);                  // guest: accepts "<code>.<secret>" or the link
     const connection = await room.connect();
     connection.send({ type:'test', message:'hello' });
     connection.on('message', ({ from, data }) => console.log(from, data));
     await connection.ping(peerId);            // round trip in ms, with receipt confirmation
*/
(() => {
  'use strict';
  const CODE = /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/;
  const INVITE = /^([a-z]{3}-[a-z]{4}-[a-z]{3})\.([A-Za-z0-9_-]{43})$/;
  const HASH_PARAM = 'mex-invite';
  const log = (...args) => console.info('[Meet Enhancer]', ...args);
  // Told whenever the tab's connection object is created or dropped (room-bridge.js).
  const connectionListeners = new Set();
  const announce = (connection) => { for (const fn of [...connectionListeners]) { try { fn(connection); } catch (error) { console.error(error); } } };
  // Told whenever a room's state (or pending request) changes (room-ui.js).
  const stateListeners = new Set();
  const announceState = (room) => { for (const fn of [...stateListeners]) { try { fn(room); } catch (error) { console.error(error); } } };

  function meetingFromUrl(href = location.href) {
    const url = new URL(href);
    if (url.origin !== 'https://meet.google.com') return null;
    // The code is not always first: Meet also opens calls as /_meet/<code> (and may add more).
    return url.pathname.split('/').find((segment) => CODE.test(segment)) ?? null;
  }

  function roomError(code, status) { return Object.assign(new Error(code), { code, status }); }

  async function settings() {
    const defaults = globalThis.MEET_ROOM_CONFIG || {};
    const stored = await chrome.storage.local.get(['meetRoomServer', 'meetRoomAutoCreate', 'meetRoomAutoKnock']);
    const server = String(stored.meetRoomServer ?? defaults.server ?? '').trim().replace(/\/+$/, '');
    let valid = false;
    try { const u = new URL(server); valid = u.protocol === 'https:' || (u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname)); } catch {}
    return {
      server: valid ? server : '',
      autoCreate: stored.meetRoomAutoCreate ?? defaults.autoCreate ?? false,
      autoKnock: stored.meetRoomAutoKnock ?? defaults.autoKnock ?? false,
    };
  }

  class MeetRoom {
    constructor({ server, meeting }) {
      if (!CODE.test(meeting)) throw roomError('invalid_meeting_code');
      this.server = server; this.meeting = meeting;
      this.key = `meetRoom:${server}|${meeting}`;
      this.connection = null;
      this._state = 'idle'; // idle | needs-invite | waiting-approval | denied | connecting | connected | closed | error
      this.request = null;  // { requestId, verification, at } while asking to join
      this.knockSocket = null; this.knockDelay = 2000; this.autoKnock = false;
      this.lastError = null; this.failures = 0; this.retryAt = 0;
    }

    get state() { return this._state; }
    set state(value) { if (this._state !== value) { this._state = value; announceState(this); } }

    async credential() {
      const value = (await chrome.storage.local.get(this.key))[this.key];
      if (!value?.token) return null;
      if (value.expiresAt && value.expiresAt <= Date.now()) { await this.forget(); return null; }
      return value;
    }

    async save(value) { await chrome.storage.local.set({ [this.key]: value }); }

    /** Removes this instance's credential for the meeting and disconnects. */
    async forget() { this.disconnect(); await chrome.storage.local.remove(this.key); }

    async api(action, { body, token } = {}) {
      const path = `/rooms/${this.meeting}${action ? `/${action}` : ''}`;
      let res;
      try {
        res = await fetch(this.server + path, {
          method: 'POST', credentials: 'omit', cache: 'no-store',
          // A request can wait indefinitely (e.g. Chrome's local network prompt for a
          // 127.0.0.1 server): give up and let the setup retry instead of hanging.
          signal: AbortSignal.timeout(15000),
          headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
          body: JSON.stringify(body || {}),
        });
      } catch { throw roomError('network_error'); }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw roomError(data.error || 'request_failed', res.status);
      return data;
    }

    /** Creates the meeting's room; this instance becomes its owner. Fails with `room_exists`. */
    async create() {
      const r = await this.api('');
      await this.save({ participantId: r.participantId, token: r.token, role: r.role, expiresAt: r.expiresAt, invite: r.invite });
      return `${this.meeting}.${r.invite}`;
    }

    /** Redeems an invite ("<code>.<secret>" or an invite link) and resolves once connected. */
    async join(invite) { return (await this.redeem(invite)).ready; }

    async redeem(invite) {
      const parsed = parseInvite(invite);
      if (!parsed) throw roomError('invalid_invite');
      if (parsed.meeting !== this.meeting) throw roomError('invite_for_other_meeting');
      const r = await this.api('join', { body: { invite: parsed.secret } });
      // Only a successful join replaces the current credential and connection.
      this.disconnect();
      await this.save({ participantId: r.participantId, token: r.token, role: r.role, expiresAt: r.expiresAt });
      return this.open();
    }

    /** Owner only: invite string for the room. */
    async invite() {
      const c = await this.credential();
      if (c?.role !== 'owner') throw roomError('owner_only');
      if (!c.invite) return this.rotateInvite();
      return `${this.meeting}.${c.invite}`;
    }

    /** A Meet link that makes the other instance join automatically when opened. */
    async inviteLink() {
      return `https://meet.google.com/${this.meeting}#${HASH_PARAM}=${encodeURIComponent(await this.invite())}`;
    }

    /** Owner only: replaces the invite; the old one stops working, members stay. */
    async rotateInvite() {
      const c = await this.credential();
      if (c?.role !== 'owner') throw roomError('owner_only');
      const r = await this.api('invite', { token: c.token });
      await this.save({ ...c, invite: r.invite });
      return `${this.meeting}.${r.invite}`;
    }

    /** Connects with the stored credential and resolves after the server's welcome. */
    async connect() { return (await this.open()).ready; }

    // Starts the connection without waiting for the welcome (it may be retrying for a while).
    async open() {
      if (this.connection && this.connection.status !== 'closed') return this.connection;
      const c = await this.credential();
      if (!c) { this.state = 'needs-invite'; throw roomError('not_authorized'); }
      const url = `${this.server.replace(/^http/, 'ws')}/rooms/${this.meeting}/ws`;
      const connection = MeetRoomTransport.connect({ url, token: c.token });
      this.connection = connection;
      announce(connection);
      this.state = 'connecting';
      connection.on('status', ({ status }) => { if (this.connection === connection) this.state = status === 'open' ? 'connected' : status === 'closed' ? 'closed' : 'connecting'; });
      connection.on('closed', ({ reason }) => {
        // The server no longer accepts the token (room expired or deleted): drop it and ask again.
        if (reason === 'unauthorized') {
          void chrome.storage.local.remove(this.key);
          this.state = 'needs-invite';
          if (this.connection === connection) { this.connection = null; announce(null); }
          if (this.autoKnock) this.knock();
        }
        log(`room ${this.meeting}: connection closed (${reason})`);
      });
      connection.on('open', ({ self, peers }) => log(`room ${this.meeting}: connected as ${self.role} ${self.participantId}, ${peers.length} peer(s)`));
      connection.on('peer-joined', (p) => log(`room ${this.meeting}: peer joined ${p.participantId}`));
      connection.on('peer-left', (p) => log(`room ${this.meeting}: peer left ${p.participantId}`));
      return connection;
    }

    /**
     * Asks the people already in the room to let this instance in. Resolves nothing: follow
     * `state` ('waiting-approval' -> 'connecting' | 'denied') and `request.verification`.
     */
    knock() {
      if (this.knockSocket || this.connection) return;
      const url = `${this.server.replace(/^http/, 'ws')}/rooms/${this.meeting}/ws`;
      const ws = new WebSocket(url, [MeetRoomTransport.PROTOCOL, 'knock']);
      let granted = null;
      const heartbeat = setInterval(() => { try { ws.send('ping'); } catch {} }, 20000);
      this.knockSocket = ws;
      this.state = 'waiting-approval';
      ws.onmessage = (event) => {
        if (event.data === 'pong') return;
        let m; try { m = JSON.parse(event.data); } catch { return; }
        if (m.type === 'knock-pending') { this.knockDelay = 2000; this.request = m.request; announceState(this); log(`room ${this.meeting}: asked to join, code ${m.request.verification}`); }
        if (m.type === 'approved' && m.token) granted = m;
      };
      ws.onclose = async (event) => {
        clearInterval(heartbeat);
        if (this.knockSocket !== ws) return; // cancelled or replaced
        this.knockSocket = null;
        this.request = null;
        if (event.code === 4002 && granted) {
          await this.save({ participantId: granted.participantId, token: granted.token, role: granted.role, expiresAt: granted.expiresAt });
          log(`room ${this.meeting}: request approved`);
          this.open().catch((error) => log(`room ${this.meeting}: ${error.code || error.message}`));
          return;
        }
        if (event.code === 4003) { this.state = 'denied'; return; }
        if (event.code === 4404) { this.state = 'error'; this.retryAt = 0; return; } // room gone: setup creates it
        // Network trouble or too many waiting requests: ask again later.
        this.state = 'waiting-approval';
        this.knockTimer = setTimeout(() => { if (this.state === 'waiting-approval' && !this.knockSocket) this.knock(); }, event.code === 4429 ? 30000 : this.knockDelay);
        this.knockDelay = Math.min(this.knockDelay * 2, 30000);
      };
    }

    /** Withdraws a pending request. */
    cancelKnock() {
      clearTimeout(this.knockTimer);
      const ws = this.knockSocket;
      this.knockSocket = null; this.request = null;
      try { ws?.close(1000, 'cancelled'); } catch {}
      if (this.state === 'waiting-approval') this.state = 'needs-invite';
    }

    disconnect() {
      this.cancelKnock();
      if (this.connection) { this.connection.close(); this.connection = null; announce(null); }
      if (this.state !== 'needs-invite') this.state = 'idle';
    }

    /** Invite from the URL hash, then credential, then (optionally) room creation; then connect. */
    async auto({ autoCreate, autoKnock, hashInvite }) {
      this.autoKnock = autoKnock;
      if (hashInvite) {
        try { return await this.redeem(hashInvite); }
        catch (error) { log(`room ${this.meeting}: invite rejected (${error.code})`); }
      }
      if (!(await this.credential()) && autoCreate) {
        try { await this.create(); log(`room ${this.meeting}: created; share await MeetRoom.current().inviteLink()`); }
        catch (error) {
          if (error.code !== 'room_exists') throw error;
          if (autoKnock) { this.knock(); return null; }
          this.state = 'needs-invite';
          log(`room ${this.meeting}: already exists; waiting for an invite`);
          return null;
        }
      }
      return this.open();
    }
  }

  function parseInvite(value) {
    let text = String(value || '').trim();
    try {
      const url = new URL(text);
      text = new URLSearchParams(url.hash.slice(1)).get(HASH_PARAM) || '';
    } catch {}
    const m = text.match(INVITE);
    return m ? { meeting: m[1], secret: m[2] } : null;
  }

  // Reads and strips an invite from the address bar, so it does not linger in history.
  function takeHashInvite() {
    const params = new URLSearchParams(location.hash.slice(1));
    const invite = params.get(HASH_PARAM);
    if (!invite) return null;
    params.delete(HASH_PARAM);
    const rest = params.toString();
    history.replaceState(history.state, '', location.pathname + location.search + (rest ? `#${rest}` : ''));
    return invite;
  }

  let controller = null;

  // A failed setup (server unreachable, unexpected response) is retried with backoff by sync().
  async function setup(room, config, hashInvite) {
    try {
      await room.auto({ autoCreate: config.autoCreate, autoKnock: config.autoKnock, hashInvite });
      room.failures = 0;
    } catch (error) {
      room.lastError = error.code || error.message;
      if (room.state === 'needs-invite' || room.state === 'closed') return;
      room.failures = (room.failures || 0) + 1;
      room.retryAt = Date.now() + Math.min(30000, 1000 * 2 ** room.failures);
      room.state = 'error';
      log(`room ${room.meeting}: setup failed (${room.lastError}); retrying`);
    }
  }

  /** Follows the tab: connects for the meeting in the URL, reconnects if it changes. */
  function start() {
    controller?.stop();
    let room = null, stopped = false, chain = Promise.resolve();
    const sync = () => {
      chain = chain.then(async () => {
        if (stopped) return;
        if (!chrome.runtime?.id) { controller?.stop(); return; } // extension reloaded or removed
        const meeting = meetingFromUrl();
        const config = await settings();
        const hashInvite = meeting && config.server ? takeHashInvite() : null;
        if (room && room.meeting === meeting && room.server === config.server) {
          if (hashInvite) await room.redeem(hashInvite); // invite link opened in a tab already in the call
          else if (room.state === 'error' && Date.now() >= room.retryAt) await setup(room, config, null);
          return;
        }
        room?.disconnect(); room = null;
        if (!meeting || !config.server) return;
        room = new MeetRoom({ server: config.server, meeting });
        await setup(room, config, hashInvite);
      }).catch((error) => log(`room: ${error.code || error.message}`));
      return chain;
    };
    const onStorage = (changes, area) => {
      if (area !== 'local') return;
      if ('meetRoomServer' in changes || 'meetRoomAutoCreate' in changes || 'meetRoomAutoKnock' in changes) { room?.disconnect(); room = null; }
      void sync();
    };
    // Meet is a single-page app: the code can change without a new document.
    const timer = setInterval(sync, 2000);
    window.addEventListener('hashchange', sync);
    chrome.storage.onChanged.addListener(onStorage);
    controller = {
      get room() { return room; },
      sync,
      stop() {
        stopped = true; clearInterval(timer);
        window.removeEventListener('hashchange', sync);
        try { chrome.storage.onChanged.removeListener(onStorage); } catch {}
        room?.disconnect(); room = null;
        if (controller === this) controller = null;
      },
    };
    void sync();
    return controller;
  }

  function onConnection(fn) { connectionListeners.add(fn); return () => connectionListeners.delete(fn); }
  function onState(fn) { stateListeners.add(fn); return () => stateListeners.delete(fn); }

  globalThis.MeetRoom = { start, onConnection, onState, current: () => controller?.room ?? null, create: (o) => new MeetRoom(o), meetingFromUrl, parseInvite, settings };
})();
