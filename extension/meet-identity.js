/* Who is who in the call, taken from Meet itself (measured 2026-11-22, Meet boq_meetingsuiserver_20261117,
   pt-BR UI):
   - every participant has a Meet device id, "spaces/<space>/devices/<n>", on its row in the People panel
     (div[role=listitem][data-participant-id], aria-label = the name Meet shows everyone) and on its tiles;
   - this computer's own row carries a "(Você)" / "(You)" line, and its own tile has the Reframe and
     Backgrounds icons (MeetMap.SEL.selfTileIcons).
   Inside the call Meet has no Google Account button, so that button (shown before joining) is only a
   fallback, and so is the name a guest types before joining.

   Each tab announces { name, meetId } to the room (channel "ui", t:"hello"). The others look the device
   id up in their own Meet and show the name Meet shows there; the announced name is used only when
   Meet does not show that person. Everything is per tab: chrome.storage.local is shared by every tab of
   the browser profile, so it only keeps the Google account name as a last fallback. */
(() => {
  'use strict';
  const MAX_NAME = 60;
  const DEVICE = /^spaces\/[\w-]{1,80}\/devices\/\d{1,12}$/;
  const SELF_MARK = /^\((?:you|você|voce|tú|tu|vous|du|sie|io)\)$/i;
  const ACCOUNT_LABEL = /^\s*(?:Google Account|Conta do Google|Cuenta de Google)\s*:\s*([^(\n]+?)\s*(?:\(|\n|$)/i;
  const ACCOUNT_BUTTON = '[aria-label*="Google Account" i],[aria-label*="Conta do Google" i],[aria-label*="Cuenta de Google" i]';
  const GUEST_INPUT = 'input[aria-label="Your name"],input[aria-label="Seu nome"],input[aria-label="Tu nombre"],input[placeholder="Your name"],input[placeholder="Seu nome"],input[placeholder="Tu nombre"]';
  // Words Meet puts in a tile instead of a name.
  const NOT_A_NAME = /^(you|você|voce|tú|tu|vous|du|sie|io|presentation|apresentação|apresentacao)$/i;

  const clean = (value) => {
    const name = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME) : '';
    return name && !name.includes('@') && !NOT_A_NAME.test(name) ? name : '';
  };
  const spaceOf = (id) => id.slice(0, id.indexOf('/devices/'));

  function start() {
    const meetNames = new Map(); // Meet device id -> the name Meet shows for it
    const peers = new Map();     // room participant id -> { name, meetId } they announced
    const listeners = new Set();
    let self = { meetId: '', meetName: '', accountName: '', guestName: '' };
    let connection = null, unsubscribe = [], timer = 0, last = '';

    // ----- reading Meet -----
    function tileName(node) {
      for (const label of node.querySelectorAll(MeetMap.SEL.participantName)) {
        const name = clean(label.textContent);
        if (name) return name;
      }
      return '';
    }
    function scan() {
      const next = { ...self };
      for (const node of document.querySelectorAll(MeetMap.SEL.participant)) {
        const id = node.getAttribute('data-participant-id');
        if (!id || !DEVICE.test(id)) continue;
        if (node.getAttribute('role') === 'listitem') {
          // A People panel row: the name is its label; this computer's row has the "(You)" line.
          const name = clean(node.getAttribute('aria-label'));
          if (name) meetNames.set(id, name);
          const mine = [...node.querySelectorAll('div,span')].some((e) => e.childElementCount === 0 && SELF_MARK.test(e.textContent.trim()));
          if (mine) { next.meetId = id; if (name) next.meetName = name; }
          continue;
        }
        const name = tileName(node);
        if (name) meetNames.set(id, name);
        const mine = [...node.querySelectorAll('i')].some((i) => MeetMap.SEL.selfTileIcons.includes(i.textContent.trim()));
        if (mine) { next.meetId = id; if (name) next.meetName = name; }
      }
      // A device id from another space (a different call in this tab) is stale.
      if (next.meetId && self.meetId && spaceOf(next.meetId) !== spaceOf(self.meetId)) meetNames.clear();
      if (next.meetId && !next.meetName) next.meetName = meetNames.get(next.meetId) || '';
      for (const el of document.querySelectorAll(ACCOUNT_BUTTON)) {
        const name = clean(el.getAttribute('aria-label').match(ACCOUNT_LABEL)?.[1]);
        if (name) { next.accountName = name; break; }
      }
      for (const input of document.querySelectorAll(GUEST_INPUT)) {
        const name = clean(input.value);
        if (name) { next.guestName = name; break; }
      }
      if (next.accountName && next.accountName !== self.accountName) void chrome.storage.local.set({ meetAccountName: next.accountName }).catch(() => {});
      self = next;
      changed();
    }

    // ----- names -----
    let storedAccount = '';
    void chrome.storage.local.get('meetAccountName').then((v) => { storedAccount = clean(v.meetAccountName); changed(); }).catch(() => {});
    /** This tab's name: the one Meet shows everyone, else what was typed or the account before joining. */
    const selfName = () => self.meetName || self.guestName || self.accountName || storedAccount;
    /** The name Meet shows for a device id of this call, or ''. */
    const nameOf = (meetId) => (meetId && meetNames.get(meetId)) || '';
    /** A room participant's name: what Meet shows for the device they announced, else what they announced. */
    function peerName(participantId) {
      if (connection?.self && participantId === connection.self.participantId) return selfName();
      const p = peers.get(participantId);
      return p ? nameOf(p.meetId) || p.name : '';
    }
    function names() {
      const out = {};
      if (connection?.status === 'open') for (const id of connection.peers.keys()) { const n = peerName(id); if (n) out[id] = n; }
      return out;
    }

    function changed() {
      const key = JSON.stringify([self.meetId, selfName(), names()]);
      if (key === last) return;
      const announce = !last || JSON.parse(last)[0] !== self.meetId || JSON.parse(last)[1] !== selfName();
      last = key;
      if (announce) hello();
      for (const fn of [...listeners]) { try { fn(); } catch (error) { console.error(error); } }
    }

    // ----- the room -----
    function hello(to) {
      if (connection?.status !== 'open') return;
      try { connection.send({ ch: 'ui', body: { t: 'hello', name: selfName(), meetId: self.meetId } }, to ? { to } : {}); } catch {}
    }
    function receive({ from, data }) {
      const m = data?.ch === 'ui' ? data.body : null;
      if (m?.t !== 'hello' || typeof from !== 'string') return;
      // Only a device of this same call is believed; older versions announce no device id.
      let meetId = typeof m.meetId === 'string' && DEVICE.test(m.meetId) ? m.meetId : '';
      if (meetId && self.meetId && spaceOf(meetId) !== spaceOf(self.meetId)) meetId = '';
      peers.set(from, { name: clean(m.name), meetId });
      changed();
    }
    function attach(next) {
      for (const off of unsubscribe) off();
      unsubscribe = []; connection = next; peers.clear();
      if (next) {
        unsubscribe = [
          next.on('open', () => { hello(); changed(); }),
          next.on('peer-joined', (p) => { hello(p.participantId); changed(); }),
          next.on('peer-left', (p) => { peers.delete(p.participantId); changed(); }),
          next.on('message', receive),
        ];
        hello();
      }
      changed();
    }
    const offConnection = MeetRoom.onConnection(attach);
    attach(MeetRoom.current()?.connection ?? null);

    // Meet re-renders constantly; reading a few dozen attributes every 2 s is enough and cheap.
    scan();
    timer = setInterval(scan, 2000);

    const api = {
      selfName, nameOf, peerName, names,
      /** This tab's Meet device id ("spaces/…/devices/…"), or '' until Meet shows it. */
      meetId: () => self.meetId,
      /** Calls fn whenever this tab's identity or a participant's name changes. Returns an unsubscribe. */
      on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
      stop() {
        clearInterval(timer); offConnection(); attach(null); listeners.clear();
        if (globalThis.MeetIdentity.current === api) globalThis.MeetIdentity.current = null;
      },
    };
    globalThis.MeetIdentity.current = api;
    return api;
  }

  globalThis.MeetIdentity = { start, current: null };
})();
