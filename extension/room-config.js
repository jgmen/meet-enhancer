/* Rooms server and the group's access key.
   Dev build: the local server (cd server && npm run dev, key in server/.dev.vars), so testing the
   access key never touches the published Worker that other people use. Only this computer reaches
   127.0.0.1: test with several Chrome profiles here. scripts/build-store.py builds the package
   with the published Worker instead (or --server <url>, --server off without realtime).
   One browser can still point elsewhere without editing this file:
   chrome.storage.local.set({ meetRoomServer: 'https://…' }). */
globalThis.MEET_ROOM_CONFIG = {
  server: 'http://127.0.0.1:8787',
  // Access key of the group (school build): everyone with this build enters the meeting's room
  // directly, with no host and no approval. The Worker checks it against its ACCESS_KEYS secret.
  // It ships inside the extension, so it only keeps out people without this build; see
  // server/README.md ("Chave de acesso"). Empty: the older create / ask-to-join flow.
  key: 'mex_sbORQoXxpk7vrXIVlFKqTYyiC9Oqldda7ruPOlk9cXg',
  // Without a key (or if the server refuses it): the first instance in a meeting creates its room
  // and later ones ask the people already in the room to let them in (approval with a 4-digit
  // code). With autoKnock false, they need an invite (link or "<code>.<secret>").
  autoCreate: true,
  autoKnock: true,
};
