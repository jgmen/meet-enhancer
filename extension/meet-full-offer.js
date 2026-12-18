/* Full mode as a two-person call begins: once both people are in the call with Meet Enhancer
   (each heard from the other through the call's shared mode, meet-call-mode.js) and their keys
   are exchanged, after OFFER_AFTER_MS for the call to settle, both sides agree and switch at the
   same moment. Meet Enhancer agrees by itself (autoAgree, what the panel uses: a call whose first
   participant has Meet Enhancer most likely has it all round); without autoAgree, as with an
   older build on the other side, the person is asked. Only while no one has chosen a mode for
   this call yet (fresh): after a choice, a "no", or Full turned off, it isn't offered again
   (onDecline marks the call decided). Mode changes and votes travel through the encrypted room. */
(() => {
  'use strict';
  const OFFER_AFTER_MS = 1000;
  const NEGOTIATION_TIMEOUT_MS = 12000;
  const START_LEAD_MS = 2000;

  // peers: the room participants in the call with Meet Enhancer; fresh: no mode chosen in this call yet.
  // enabled: false while this person turns encryption on only by hand (settings, "Only when I turn it
  // on"): this side then never says hello, so neither side offers.
  function start({ notify, setMode, peers = null, fresh = () => true, autoAgree = () => false, enabled = () => true, onDecline = () => {} }) {
    const pt = /^pt(?:-|$)/i.test(document.documentElement.lang || navigator.language);
    const tr = (en, br) => pt ? br : en;
    let mode, connection, pair, unsubscribe = [];

    function eligiblePeer() {
      const room = MeetRoom.current();
      if (mode !== 'auto' || !enabled() || !fresh() || connection?.status !== 'open' || !connection.self ||
          room?.connection !== connection || room.meeting !== MeetRoom.meetingFromUrl() ||
          !MeetMap.inCall() || MeetMap.callPeopleCount() !== 2 || MeetE2ee.keys().peers < 1) return null;
      const ids = peers ? peers() : [...connection.peers.keys()];
      return ids.length === 1 ? connection.peers.get(ids[0]) ?? null : null;
    }
    const isCurrent = (trial) => trial === pair && eligiblePeer() === trial.peer;

    function send(trial, step, extra) {
      try {
        connection.send({ ch: 'ui', body: { t: 'full-offer', step, id: trial.id, replyTo: trial.remote, ...extra } }, { to: trial.peer.participantId });
      } catch {}
    }

    function finish(trial) {
      clearTimeout(trial.timer);
      trial.dismiss?.();
      trial.dismiss = null;
      trial.phase = 'finished';
    }

    function update(next = mode) {
      mode = next;
      const peer = eligiblePeer();
      if (peer === pair?.peer) return;
      if (pair) finish(pair);
      pair = peer ? { peer, id: crypto.randomUUID(), leader: connection.self.participantId < peer.participantId } : null;
      if (pair) send(pair, 'hello');
    }

    function decline(trial) {
      if (!isCurrent(trial) || trial.phase === 'finished') return;
      send(trial, 'decline');
      finish(trial);
      onDecline();
    }

    function prepare(trial) {
      if (!trial.mine || !trial.theirs || trial.phase !== 'offered') return;
      trial.phase = 'preparing';
      trial.timer = setTimeout(() => decline(trial), NEGOTIATION_TIMEOUT_MS);
      if (!trial.leader) return;
      trial.sentAt = performance.now();
      send(trial, 'prepare');
    }

    function agree(trial, quiet = false) {
      if (!isCurrent(trial) || trial.phase !== 'offered') return;
      trial.mine = true;
      send(trial, 'accept');
      prepare(trial);
      if (!trial.theirs) {
        if (!quiet) trial.dismiss = notify(tr('Waiting for the other person to agree.', 'Aguardando a outra pessoa aceitar.'));
        trial.timer = setTimeout(() => decline(trial), NEGOTIATION_TIMEOUT_MS + 15000);
      }
    }

    function offer(trial) {
      if (!isCurrent(trial)) return;
      trial.phase = 'offered';
      if (autoAgree()) { agree(trial, true); return; }
      trial.dismiss = notify(tr(
        'Turn on end-to-end encryption for audio, video and chat? It starts when both people agree.',
        'Ativar criptografia de ponta a ponta no áudio, vídeo e chat? Ela começa quando os dois aceitarem.'), {
        label: tr('Agree', 'Aceitar'),
        dismiss: tr('Continue without it', 'Continuar sem criptografia'),
        onDismiss: () => decline(trial),
        run: () => agree(trial),
      });
    }

    function schedule(trial) {
      clearTimeout(trial.timer);
      trial.phase = 'scheduled';
      trial.timer = setTimeout(() => {
        if (!isCurrent(trial) || trial.phase !== 'scheduled') return;
        setMode('full');
      }, Math.max(0, trial.at - performance.now()));
    }

    function receive({ from, data }) {
      const message = data?.ch === 'ui' ? data.body : null;
      if (message?.t !== 'full-offer') return;
      update();
      const trial = pair;
      if (!trial || from !== trial.peer.participantId) return;
      if (message.step === 'hello') {
        if (typeof message.id !== 'string' || message.id.length !== 36 || message.id === trial.remote) return;
        finish(trial);
        // Bind votes to this pair of browser sessions. A rejoin starts a fresh wait.
        Object.assign(trial, { remote: message.id, phase: 'waiting', mine: false, theirs: false });
        send(trial, 'hello');
        trial.timer = setTimeout(() => offer(trial), OFFER_AFTER_MS);
        return;
      }
      if (trial.phase === 'finished' || message.id !== trial.remote || message.replyTo !== trial.id) return;
      if (message.step === 'decline') { finish(trial); return; }
      if (message.step === 'accept') {
        trial.theirs = true;
        if (trial.mine && trial.phase === 'offered') clearTimeout(trial.timer);
        prepare(trial);
        return;
      }
      if (!trial.mine || !trial.theirs) return;

      const now = performance.now();
      if (message.step === 'prepare' && !trial.leader && trial.phase === 'preparing') {
        send(trial, 'ready', { now });
      } else if (message.step === 'ready' && trial.leader && trial.phase === 'preparing' && Number.isFinite(message.now)) {
        const rtt = now - trial.sentAt;
        const lead = Math.max(START_LEAD_MS, rtt * 3);
        if (lead >= NEGOTIATION_TIMEOUT_MS / 2) { decline(trial); return; }
        trial.at = now + lead;
        trial.phase = 'awaiting-ack';
        // Translate the start time into the other tab's monotonic clock, accounting for latency.
        send(trial, 'schedule', { at: trial.at + message.now - (trial.sentAt + now) / 2 });
      } else if (message.step === 'schedule' && !trial.leader && trial.phase === 'preparing') {
        if (!Number.isFinite(message.at) || message.at <= now || message.at - now >= NEGOTIATION_TIMEOUT_MS) { decline(trial); return; }
        trial.at = message.at;
        trial.phase = 'awaiting-commit';
        send(trial, 'scheduled');
      } else if (message.step === 'scheduled' && trial.leader && trial.phase === 'awaiting-ack') {
        if (trial.at - now < 250) { decline(trial); return; }
        send(trial, 'commit');
        schedule(trial);
      } else if (message.step === 'commit' && !trial.leader && trial.phase === 'awaiting-commit') {
        if (trial.at <= now) { decline(trial); return; }
        schedule(trial);
      }
    }

    function attach(next) {
      for (const off of unsubscribe) off();
      if (pair) finish(pair);
      pair = null;
      connection = next;
      const refresh = () => update();
      unsubscribe = next ? [next.on('message', receive), next.on('open', refresh), next.on('status', refresh),
        next.on('peer-joined', refresh), next.on('peer-left', refresh)] : [];
      update();
    }
    const offConnection = MeetRoom.onConnection(attach);
    attach(MeetRoom.current()?.connection);
    return {
      update,
      scheduled: () => pair?.phase === 'scheduled',
      stop() { offConnection(); attach(null); },
    };
  }

  globalThis.MeetFullOffer = { start };
})();
