/* Rooms Worker address. Not a secret: authorization comes from per-room invites and tokens.
   The published Worker is the default, so the unpacked extension (tests) connects with no setup.
   The store build keeps it, or replaces it with scripts/build-store.py --server <url>; an empty
   value turns realtime off (no requests leave the extension). To point one browser at another
   server (local development) without editing this file:
   chrome.storage.local.set({ meetRoomServer: 'http://127.0.0.1:8787' }). */
globalThis.MEET_ROOM_CONFIG = {
  server: 'https://meet-enhancer-rooms.joaogmendess19.workers.dev',
  // The first instance in a meeting creates its room and becomes the owner.
  autoCreate: true,
  // Later instances ask the people already in the room to let them in (approval with a 4-digit
  // code). With false, they need an invite (link or "<code>.<secret>").
  autoKnock: true,
};
