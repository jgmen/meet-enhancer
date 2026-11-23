/* Relays the meeting room to extension frames in this tab (the Canvas iframe) and to the service
   worker (live Page Editor sessions, channel "page-edit"), one named
   channel per port. Frames connect with chrome.tabs.connect(tabId, { name: 'room:<channel>' });
   only extension pages are accepted, so Meet's page never sees room traffic. Messages travel
   in the room as { ch, body } and reach only ports of the same channel. A "names" message carries
   who is who (meet-identity.js): this tab's own name and each peer's, as Meet shows them. */
(() => {
  'use strict';
  const PREFIX = 'room:';
  const CHANNEL = /^[a-z][a-z0-9-]{0,31}$/;

  function start({ identity } = {}) {
    const ports = new Set();
    const sticky = new Map(); // channel -> last local note, replayed to frames that connect later
    let connection = null, unsubscribe = [];
    const post = (entry, message) => { try { entry.port.postMessage(message); } catch {} };
    const state = () => ({
      type: 'state',
      connected: connection?.status === 'open',
      self: connection?.self?.participantId ?? null,
      peers: connection && connection.status === 'open' ? [...connection.peers.keys()] : [],
    });
    const names = () => ({ type: 'names', self: identity?.selfName() || '', names: identity?.names() || {} });
    const broadcast = (message) => { for (const entry of ports) post(entry, message); };

    function attach(next) {
      for (const off of unsubscribe) off();
      unsubscribe = [];
      connection = next;
      if (next) {
        unsubscribe = [
          next.on('status', () => broadcast(state())),
          next.on('peer-joined', (p) => broadcast({ type: 'peer-joined', peer: p.participantId })),
          next.on('peer-left', (p) => broadcast({ type: 'peer-left', peer: p.participantId })),
          next.on('message', ({ from, data }) => {
            if (!data || typeof data !== 'object' || typeof data.ch !== 'string') return;
            for (const entry of ports) if (entry.channel === data.ch) post(entry, { type: 'message', from, body: data.body });
          }),
        ];
      }
      broadcast(state());
    }

    const onConnect = (port) => {
      if (!port.name.startsWith(PREFIX)) return;
      const channel = port.name.slice(PREFIX.length);
      // Extension pages (the Canvas iframe) and the service worker (no tab: it relays the Page
      // Editor's live session). Content scripts always come with a tab and are refused.
      const fromExtension = port.sender?.id === chrome.runtime.id && (!port.sender.tab || String(port.sender?.url || '').startsWith(chrome.runtime.getURL('')));
      if (!fromExtension || !CHANNEL.test(channel)) { port.disconnect(); return; }
      const entry = { port, channel };
      ports.add(entry);
      port.onMessage.addListener((message) => {
        if (message?.type !== 'send' || connection?.status !== 'open') return;
        try { connection.send({ ch: channel, body: message.body }, typeof message.to === 'string' ? { to: message.to } : {}); }
        catch (error) { if (error.code !== 'not_connected') console.warn('[Meet Enhancer] room relay:', error.code || error.message); }
      });
      port.onDisconnect.addListener(() => ports.delete(entry));
      post(entry, state());
      post(entry, names());
      if (sticky.has(channel)) post(entry, { type: 'local', body: sticky.get(channel) });
    };

    const offConnection = MeetRoom.onConnection(attach);
    const offIdentity = identity?.on(() => broadcast(names())) ?? (() => {});
    attach(MeetRoom.current()?.connection ?? null);
    chrome.runtime.onConnect.addListener(onConnect);
    return {
      /** A note from this tab (not the room) to the frames of a channel; the latest is kept for late frames. */
      notify(channel, body) {
        sticky.set(channel, body);
        for (const entry of ports) if (entry.channel === channel) post(entry, { type: 'local', body });
      },
      stop() {
        offConnection(); offIdentity(); attach(null);
        try { chrome.runtime.onConnect.removeListener(onConnect); } catch {}
        for (const entry of ports) { try { entry.port.disconnect(); } catch {} }
        ports.clear();
      },
    };
  }

  globalThis.MeetRoomBridge = { start };
})();
