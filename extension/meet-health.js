/* Meet compatibility check: looks, in the real Meet page, for the parts of Meet's interface the
   extension depends on. When Google changes Meet, a part goes missing here before (or instead of)
   things breaking silently. Read-only: it never clicks or changes anything.

   Meet's parts and their selectors live in meet-map.js (MeetMap), which every other file uses too;
   MeetMap.check() covers them. This file adds what only the extension knows (its own button in
   Meet's bar, the meeting code, the People panel heading it writes under).

   Shown in the settings popup ("Meet compatibility"), in the Meeting details panel, and read by
   tests/extension/meet-health-live.cjs. */
(() => {
  'use strict';
  function check() {
    const results = [];
    const add = (id, label, ok, detail, needed = true) => results.push({ id, label, status: ok ? 'ok' : needed ? 'fail' : 'skip', detail });
    add('meeting-code', 'Meeting code in the address', !!MeetRoom?.meetingFromUrl?.(), 'room.js: meetingFromUrl');
    // Before joining (or after leaving) Meet shows no call UI: nothing more to check.
    if (!MeetMap.leave()) return { inCall: false, ok: null, results, unknown: [] };
    add('leave', 'Leave call button', true, 'meet-map.js: SEL.leave');
    add('chat-button', 'Chat button', !!MeetMap.panelButton(MeetMap.PANEL.chat), 'meet-map.js: SEL.panelButton(PANEL.chat)');
    add('tools-button', 'Meeting tools button', !!MeetMap.panelButton(MeetMap.PANEL.tools), 'meet-map.js: SEL.panelButton(PANEL.tools)');
    add('details-button', 'Meeting details button', !!MeetMap.panelButton(MeetMap.PANEL.details), 'meet-map.js: SEL.panelButton(PANEL.details)');
    const entry = document.querySelector('#meet-support-sidebar-entry');
    add('entry', 'Canvas button placed in the bar', !!entry?.isConnected && !!entry.closest(MeetMap.SEL.nav), 'meeting-sidebar.js: #meet-support-sidebar-entry inside the panel bar');
    const people = [...document.querySelectorAll(MeetMap.SEL.panelContent(MeetMap.PANEL.people))].find(MeetMap.visible);
    if (people) add('people-panel', 'People panel heading', !!people.querySelector(MeetMap.SEL.heading), 'meet-panels.js: People panel [role="heading"]');
    // Everything else: Meet's regions, the buttons that open its surfaces, which side panel they use,
    // and panels Meet shows that the map does not know yet.
    const map = MeetMap.check();
    results.push(...map.results);
    return { inCall: true, ok: results.every((r) => r.status !== 'fail'), results, unknown: map.unknown };
  }
  globalThis.MeetHealth = { check };
})();
