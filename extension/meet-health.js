/* Meet compatibility check: looks, in the real Meet page, for the parts of Meet's interface the
   extension depends on, with the same selectors its code uses. When Google changes Meet, a part
   goes missing here before (or instead of) things breaking silently. Read-only: it never clicks
   or changes anything.

   Shown in the settings popup ("Meet compatibility") and read by
   tests/extension/meet-health-live.cjs. Keep the selectors in sync with the files named below. */
(() => {
  'use strict';
  const visible = (e) => { if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const LEAVE = 'button[aria-label="Leave call"],button[aria-label="Sair da chamada"],button[aria-label="Sair da ligação"]';

  function check() {
    const leave = [...document.querySelectorAll(LEAVE)].find(visible);
    const results = [];
    const add = (id, label, ok, detail, needed = true) => results.push({ id, label, status: ok ? 'ok' : needed ? 'fail' : 'skip', detail });

    add('meeting-code', 'Meeting code in the address', !!MeetRoom?.meetingFromUrl?.(), 'room.js: meetingFromUrl');
    if (!leave) {
      // Before joining (or after leaving) Meet shows no call UI: nothing more to check.
      return { inCall: false, ok: null, results };
    }
    // ui.js / content.js: in-call detection, controls region for window placement.
    add('leave', 'Leave call button', true, `ui.js: ${LEAVE}`);
    add('controls', 'Call controls bar', !!leave.closest('[role="region"]'), 'ui.js: leave.closest([role="region"])');
    // meeting-sidebar.js: native panel controls and where the toolbar entries go.
    const chat = document.querySelector('button[data-panel-id="2"]');
    const tools = document.querySelector('button[data-panel-id="10"]');
    add('chat-button', 'Chat button (data-panel-id 2)', !!chat, 'meeting-sidebar.js: button[data-panel-id="2"]');
    add('tools-button', 'Meeting tools button (data-panel-id 10)', !!tools, 'meeting-sidebar.js: button[data-panel-id="10"]');
    const anchor = chat || tools || document.querySelector('button[aria-label="Chat with everyone"],button[aria-label="Conversar com todos"]');
    add('panel-nav', 'Panel buttons bar', !!anchor?.closest('nav,[role="navigation"]'), 'meeting-sidebar.js: closest(nav,[role="navigation"])');
    const entry = document.querySelector('#meet-support-sidebar-entry');
    add('entry', 'Canvas button placed in the bar', !!entry?.isConnected && !!entry.closest('nav,[role="navigation"]'), 'meeting-sidebar.js: #meet-support-sidebar-entry inside the panel bar');
    // meet-panels.js: the Meeting details button, and the People panel while it is open.
    add('details-button', 'Meeting details button (data-panel-id 5)', !!document.querySelector('button[data-panel-id="5"]'), 'meet-panels.js: button[data-panel-id="5"]');
    // presentation-layout.js / meeting-sidebar.js: video area and tiles.
    const main = [...document.querySelectorAll('main,[role="main"]')].find((e) => e.querySelector('[data-layout]'));
    add('video-area', 'Video area (main with [data-layout])', !!main, 'presentation-layout.js, meeting-sidebar.js: main,[role="main"] with [data-layout]');
    add('tiles', 'Video tiles ([data-layout])', [...document.querySelectorAll('[data-layout]')].some(visible), 'presentation-layout.js: [data-layout]');
    // meeting-sidebar.js: Meet's side panel. It only exists while chat/tools is open.
    const panelOpen = [chat, tools].some((b) => b?.getAttribute('aria-expanded') === 'true');
    if (panelOpen) add('side-panel', 'Meet side panel (aside)', [...document.querySelectorAll('aside')].some(visible), 'meeting-sidebar.js: aside');
    else add('side-panel', 'Meet side panel (open chat to check)', false, 'meeting-sidebar.js: aside', false);

    const people = [...document.querySelectorAll('div[data-panel-id="1"]')].find(visible);
    if (people) add('people-panel', 'People panel heading', !!people.querySelector('[role="heading"]'), 'meet-panels.js: div[data-panel-id="1"] [role="heading"]');
    // meet-map.js: the map of Meet's surfaces (regions, controls that open them, side shells), and
    // panels Meet shows that the map does not know yet.
    const map = globalThis.MeetMap?.check();
    for (const r of map?.results || []) if (!results.some((x) => x.id === r.id)) results.push(r);
    const ok = results.every((r) => r.status !== 'fail');
    return { inCall: true, ok, results, unknown: map?.unknown || [] };
  }

  globalThis.MeetHealth = { check };
})();
