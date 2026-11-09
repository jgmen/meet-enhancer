/* Rooms Worker address. Not a secret: authorization comes from per-room invites and tokens.
   Empty disables realtime (no requests leave the extension). For development, override it
   without editing this file: chrome.storage.local.set({ meetRoomServer: 'http://127.0.0.1:8787' }). */
globalThis.MEET_ROOM_CONFIG = {
  server: '',
  // The first instance in a meeting creates its room and becomes the owner.
  autoCreate: true,
  // Later instances ask the people already in the room to let them in (approval with a 4-digit
  // code). With false, they need an invite (link or "<code>.<secret>").
  autoKnock: true,
};
