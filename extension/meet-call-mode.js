/* One encryption mode for the whole call, shared by everyone in it with Meet Enhancer.

   Each tab keeps the call's state { mode, v, by }: the mode (auto or full), a version that grows by
   one with every change someone makes, and who made it (room participant id). Any change goes to
   everyone; a tab adopts any state newer than its own and says so, and answers an older one with
   its own, so every tab ends on the same state whatever order the messages take and whoever
   joins, leaves or reloads. Newer: the higher version; for the same version Automatic, as it
   never cuts anyone off; then the participant id. Version 0 is a call no one has decided yet: it
   starts unencrypted (meet-mode.js), and the offer (meet-full-offer.js) is made then.

   Only tabs in the call send their state, so the peers heard from are the people in the call
   with Meet Enhancer (the room also has tabs still on "Ready to join?" or left behind). A tab
   announces itself on entering the call (hello: everyone answers) and says when it leaves.
   When Meet counts more people than that, someone is there without Meet Enhancer: Full is turned
   off for everyone, chat included, as they could not hear, see or read anything. As fast as it
   can be told apart from someone with Meet Enhancer still joining: tabs watch the call every
   WATCH_MS and announce themselves at once, and tabs in the room not heard from yet are asked
   again every ASK_MS. So OUTSIDER_GRACE_MS when no room tab is outside the call (the newcomer has
   no Meet Enhancer tab), JOINING_GRACE_MS when one is (it may be the newcomer, a moment late).
   Each tab notices it on its own, and the state carries the reason so the others can say why.
   Full turned off for that reason comes back by itself once everyone in the call has had Meet
   Enhancer for RESTORE_MS: that person left, or Meet's count was wrong for a moment. Full turned
   off by a person stays off.

   The media receivers also decrypt while switched off (meet-e2ee.js), so the moment two tabs
   disagree during a switch costs nothing.

     const sync = MeetCallMode.start({ onChange, onTurnedOff: (reason, local) => …, canRestore: () => true });
     sync.set('full');          // a choice made here: goes to everyone
     sync.decide();             // "stay as we are" is a choice too: the call is no longer fresh
     sync.tick();               // check now (it also checks every WATCH_MS)
     sync.outsiders();          // people without Meet Enhancer, once the grace period is over
     sync.peers();              // room participant ids in the call with Meet Enhancer
     sync.fresh();              // no one has chosen a mode in this call yet
     sync.confirmed(total, keys) */
(() => {
  'use strict';
  const MODES = ['auto', 'full'];
  const REASONS = ['manual', 'outsider'];
  const WATCH_MS = 200;
  const ASK_MS = 1000;
  const OUTSIDER_GRACE_MS = 1500;
  const JOINING_GRACE_MS = 3000;
  const RESTORE_MS = 2000;

  // True when state a is newer than state b.
  function newer(a, b) {
    if (a.v !== b.v) return a.v > b.v;
    if (a.mode !== b.mode) return a.mode === 'auto';
    return a.by > b.by;
  }
  const same = (a, b) => a.v === b.v && a.mode === b.mode && a.by === b.by;

  // canRestore: false while the keys to turn Full back on are missing.
  function start({ onChange = () => {}, onTurnedOff = () => {}, canRestore = () => true } = {}) {
    let connection, subscriptions = [];
    let followed = null, inCall = false, state = null;
    let outsiderCount = 0, outsiderSince = 0, askedAt = 0, completeSince = 0;
    const peerModes = new Map(); // participant id -> the mode it last reported, from the call
    const selfId = () => connection?.self?.participantId || '';
    const inCurrentCall = () => {
      const room = MeetRoom.current();
      return inCall && connection?.status === 'open' && room?.connection === connection &&
        room.meeting === MeetRoom.meetingFromUrl();
    };

    function send(to, hello = false) {
      if (!state || !inCurrentCall() || !connection.peers.size) return;
      const { mode, v, by, reason } = state;
      try { connection.send({ ch: 'ui', body: { t: 'call-mode', mode, v, by, reason, hello } }, to ? { to } : {}); } catch {}
    }
    function sayLeft() {
      if (connection?.status !== 'open' || !connection.peers.size) return;
      try { connection.send({ ch: 'ui', body: { t: 'call-mode', left: true } }); } catch {}
    }
    const inCallPeers = () => connection ? [...connection.peers.keys()].filter((id) => peerModes.has(id)) : [];

    // Puts this tab's meeting mode on the shared state. MeetMode follows in order, so the
    // last call wins; a mode that drifted (the settings popup, a stale click) is put back.
    function apply() {
      if (state && followed !== state.mode) void MeetMode.setForCall(state.mode);
    }

    function adopt(next, local) {
      const turnedOff = state?.mode === 'full' && next.mode === 'auto';
      state = next;
      send();
      apply();
      onChange();
      if (turnedOff) onTurnedOff(next.reason, local);
    }

    function set(mode, reason = 'manual') {
      if (!MODES.includes(mode)) return;
      if (!state) { void MeetMode.setForCall(mode); return; }
      if (state.mode === mode) { apply(); return; }
      adopt({ mode, v: state.v + 1, by: selfId(), reason }, true);
    }

    function decide() {
      if (state?.v === 0) adopt({ ...state, v: 1, by: selfId(), reason: 'manual' }, true);
    }

    function receive({ from, data }) {
      const m = data?.ch === 'ui' ? data.body : null;
      if (m?.t !== 'call-mode' || !connection?.peers.has(from)) return;
      if (m.left === true) { if (peerModes.delete(from)) onChange(); return; }
      if (!state || !inCurrentCall()) return;
      if (!MODES.includes(m.mode) || !Number.isSafeInteger(m.v) || m.v < 0 || typeof m.by !== 'string' || m.by.length > 128) return;
      const theirs = { mode: m.mode, v: m.v, by: m.by, reason: REASONS.includes(m.reason) ? m.reason : 'manual' };
      const was = peerModes.get(from);
      peerModes.set(from, theirs.mode);
      if (newer(theirs, state)) adopt(theirs, false);
      else if (!same(theirs, state) || m.hello === true) send(from);
      if (was !== theirs.mode) onChange();
    }

    // Starts or ends this tab's part in the call's state.
    function reconcile() {
      const active = inCall && (followed === 'auto' || followed === 'full');
      if (!active) {
        if (state) { sayLeft(); state = null; peerModes.clear(); onChange(); }
        return;
      }
      if (!state) {
        state = { mode: followed, v: 0, by: selfId(), reason: 'manual' };
        send(undefined, true);
        onChange();
        return;
      }
      apply();
    }

    // Room tabs not heard from in the call: still on "Ready to join?", joining, or left behind.
    const unheard = () => connection ? [...connection.peers.keys()].filter((id) => !peerModes.has(id)) : [];
    const outsidersNow = () => {
      if (!outsiderCount) return 0;
      const grace = unheard().length ? JOINING_GRACE_MS : OUTSIDER_GRACE_MS;
      return performance.now() - outsiderSince >= grace ? outsiderCount : 0;
    };
    function checkOutsiders() {
      const total = MeetMap.callPeopleCount();
      const count = state && inCurrentCall() && total ? Math.max(0, total - 1 - inCallPeers().length) : 0;
      const now = performance.now();
      if (count !== outsiderCount) { outsiderCount = count; outsiderSince = now; onChange(); }
      if (count && now - askedAt >= ASK_MS) {
        askedAt = now;
        for (const id of unheard()) send(id, true);
      }
      if (state?.mode === 'full' && outsidersNow()) set('auto', 'outsider');
      restore(total, now);
    }
    // Full was turned off because of someone without Meet Enhancer, and now everyone has it.
    function restore(total, now) {
      const peers = inCallPeers().length;
      const complete = state?.mode === 'auto' && state.reason === 'outsider' && inCurrentCall() &&
        peers > 0 && total === peers + 1 && canRestore();
      if (!complete) { completeSince = 0; return; }
      completeSince ||= now;
      if (now - completeSince >= RESTORE_MS) { completeSince = 0; set('full'); }
    }
    function watch() {
      const now = !!MeetMap.inCall?.();
      if (now !== inCall) { inCall = now; reconcile(); }
      checkOutsiders();
    }

    function attach(next) {
      for (const unsubscribe of subscriptions) unsubscribe();
      peerModes.clear();
      connection = next;
      subscriptions = next ? [
        next.on('message', receive),
        next.on('open', () => send(undefined, true)),
        next.on('status', ({ status }) => { if (status !== 'open') peerModes.clear(); }),
        next.on('peer-joined', ({ participantId }) => { peerModes.delete(participantId); send(participantId, true); }),
        next.on('peer-left', ({ participantId }) => { peerModes.delete(participantId); onChange(); }),
      ] : [];
      send(undefined, true);
    }

    const offConnection = MeetRoom.onConnection(attach);
    attach(MeetRoom.current()?.connection);
    const offMode = MeetMode.follow((mode) => { followed = mode; reconcile(); });
    const watcher = setInterval(watch, WATCH_MS);

    return {
      set,
      decide,
      tick: watch,
      mode: () => state?.mode ?? null,
      // No one has chosen a mode in this call yet (version 0).
      fresh: () => !!state && state.v === 0,
      peers: inCallPeers,
      outsiders: outsidersNow,
      // Everyone else in the call has the keys and reports Full.
      confirmed(total, keys) {
        if (total === 1) return true;
        const peers = inCallPeers();
        return total > 1 && state?.mode === 'full' && keys.connected && keys.peers >= total - 1 && inCurrentCall() &&
          peers.length === total - 1 && peers.every((id) => peerModes.get(id) === 'full');
      },
      stop() { clearInterval(watcher); if (state) sayLeft(); offConnection(); offMode(); attach(null); },
    };
  }

  globalThis.MeetCallMode = { start };
})();
