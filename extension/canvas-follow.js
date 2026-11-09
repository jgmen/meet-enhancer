/* "Follow" for the Canvas: when someone in the room opens the Canvas themselves, it opens for
   the others too (Meeting full screen) and they follow the page that person is on; when that
   person closes it, it closes again for those who were following. Handy to explain something
   by drawing without interrupting the call.

   Room messages (channel "ui"): { t:'canvas-open' } | { t:'canvas-close' }.
   Only the participant's own clicks are sent ('user' reason), never openings caused by others.
   Turn it off in the settings popup ("meetFollowCanvas"). */
(() => {
  'use strict';
  const KEY = 'meetFollowCanvas';

  function start({ window: win, bridge, notify }) {
    let connection = null, unsubscribe = [], following = null, enabled = true;
    void chrome.storage.local.get(KEY).then((v) => { enabled = v[KEY] ?? true; }).catch(() => {});
    const onStorage = (changes, area) => { if (area === 'local' && KEY in changes) enabled = changes[KEY].newValue ?? true; };
    chrome.storage.onChanged.addListener(onStorage);

    const send = (body) => { try { if (connection?.status === 'open') connection.send({ ch: 'ui', body }); } catch {} };
    // The Canvas (iframe) follows this participant's page while set; null stops following.
    const follow = (peer) => { following = peer; bridge.notify('canvas', { t: 'follow', peer }); };

    // Everyone is equal: whoever opens or closes the Canvas does it for the others too. The
    // setting turns both directions off for this person (nothing sent, nothing followed).
    const share = (t) => { follow(null); if (enabled) send({ t }); };
    const offWindow = [
      win.on('open', ({ reason }) => { if (reason === 'user') share('canvas-open'); }),
      win.on('minimize', ({ reason }) => { if (reason === 'user') share('canvas-close'); }),
      win.on('close', ({ reason }) => { if (reason === 'user') share('canvas-close'); }),
    ];

    function receive(from, m) {
      if (m?.t === 'canvas-open') {
        // Never take over a Canvas this participant opened; only open a closed/minimized one.
        if (!enabled || win.getState() === 'open') return;
        follow(from);
        win.open();
        notify?.('A participant opened the Canvas. You see the page they are on.');
      } else if (m?.t === 'canvas-close' && following === from) {
        follow(null);
        if (win.getState() === 'open') win.minimize();
      }
    }

    function attach(next) {
      for (const off of unsubscribe) off();
      unsubscribe = [];
      connection = next;
      if (!next) return;
      unsubscribe = [
        next.on('message', ({ from, data }) => { if (data && data.ch === 'ui') receive(from, data.body); }),
        next.on('peer-left', (peer) => { if (peer.participantId === following) follow(null); }),
      ];
    }
    const offConnection = MeetRoom.onConnection(attach);
    attach(MeetRoom.current()?.connection ?? null);

    return {
      stop() {
        offConnection(); attach(null);
        for (const off of offWindow) off();
        chrome.storage.onChanged.removeListener(onStorage);
      },
    };
  }

  globalThis.MeetCanvasFollow = { start };
})();
