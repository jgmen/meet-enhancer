(() => {
  'use strict';
  const KEY = '__meetEnhancerSupportController';
  const VERSION = '0.39.0';

  // Meet's language (the account's), for the extension's own pages: the settings page follows it,
  // as the windows in Meet do.
  const meetLanguage = document.documentElement.lang || '';
  if (meetLanguage) void chrome.storage.local.get('meetUiLanguage').then((stored) => {
    if (stored.meetUiLanguage !== meetLanguage) return chrome.storage.local.set({ meetUiLanguage: meetLanguage });
  }).catch(() => {});

  // The mode chosen for the meeting (meet-mode.js, on Meet's "Ready to join?" screen): off runs
  // nothing of the extension; auto and full run it. A change starts or stops it on the spot.
  MeetMode.follow((mode) => { if (mode === 'off') stopSupport(); else startSupport(); });
  function stopSupport() {
    globalThis[KEY]?.destroy();
    delete globalThis[KEY];
  }

  function startSupport() {
    if (globalThis[KEY]?.version === VERSION) { globalThis[KEY].schedule(); return; }
    globalThis[KEY]?.destroy();

    let ready = false;
    let e2ee = null, chatE2ee = null, room = null, identity = null, bridge = null, roomUI = null, follow = null, panels = null, pageEdits = null, shareAnnotate = null, recorder = null, autoRecord = null, polls = null, transcriber = null, captions = null;
    // The canvas app (built from canvas-clone) runs in an extension page; an iframe keeps it
    // isolated from Meet's Trusted Types policy and styles.
    const canvas = document.createElement('iframe');
    canvas.title = 'Canvas';
    canvas.allow = 'clipboard-read; clipboard-write';
    canvas.style.cssText = 'display:block;width:100%;height:100%;border:0;background:transparent;color-scheme:dark';
    // The main window owns the floating launcher and Meet's toolbar entries.
    const mainWindow = MeetUI.create({
      label:'Canvas',
      title:'Canvas',
      content:canvas,
      // Opens over the stage (Meeting full screen); the window menu still offers side/floating.
      mode:'stage',
      // Single entry: the button in Meet's toolbar, next to chat. No floating launcher.
      launcher:false,
      toolbar:true,
      // Material Symbols "stylus_note": notes and drawing.
      iconPath:'m499-259 364-363-81-80-363 363 80 80Zm-399-90q0 31 23 50t71 26q12 2 19.5 11t6.5 21q-1 13-10 21t-21 6q-73-11-111-44.5T40-349q0-60 51-98t142-46q44-4 65.5-16t21.5-33q0-26-22.5-41T224-606q-13-2-20.5-11t-6.5-22q1-13 11-20.5t22-5.5q74 12 112 42.5t38 80.5q0 46-37.5 75T238-433q-69 5-103.5 26T100-349Zm418 156L353-358l398-397q14-14 31.5-13.5T814-755l102 101q14 14 14 32t-14 32L518-193Zm-159 33q-17 4-30-9t-9-30l33-159 165 165-159 33Z',
      // Chrome can leave an old content-script observer alive after an unpacked reload.
      isValid() { try { return !!chrome.runtime?.id && !!chrome.runtime.getManifest(); } catch { return false; } },
      onDestroy() { e2ee?.stop(); chatE2ee?.stop(); captions?.stop(); transcriber?.stop(); polls?.stop(); autoRecord?.stop(); recorder?.stop(); stopCanvasAgent(); identity?.stop(); window.removeEventListener('pageshow', onPageShow); chrome.runtime.onMessage.removeListener(onSettingsMessage); shareAnnotate?.stop(); pageEdits?.stop(); panels?.stop(); follow?.stop(); roomUI?.stop(); bridge?.stop(); room?.stop(); delete globalThis[KEY]; MeetUI.destroyAll(); },
    });
    mainWindow.body.style.padding = '0';
    // AI assistant (canvas/assistant.html): its own window and toolbar entry, docked right. Private:
    // ChatGPT runs on the person's own plan (Continue with ChatGPT); nothing goes to the meeting room.
    // Nothing about it goes to the meeting room; canvas-follow only watches the Canvas window.
    const assistantFrame = document.createElement('iframe');
    assistantFrame.title = 'Assistant';
    assistantFrame.allow = 'clipboard-write';
    assistantFrame.style.cssText = canvas.style.cssText;
    const assistantWindow = MeetUI.create({
      id:'meet-enhancer-assistant',
      label:'Assistant',
      title:'Assistant',
      content:assistantFrame,
      mode:'docked',
      launcher:false,
      toolbar:true,
      // ChatGPT logo (OpenAI's Sign in with ChatGPT asset): the assistant runs on ChatGPT.
      iconPath:'M11.8102 19.1625C11.2327 19.1625 10.6841 19.0528 10.1643 18.8334C9.64459 18.6139 9.18259 18.3078 8.77834 17.9151C8.33944 18.0653 7.88322 18.1404 7.40967 18.1404C6.63582 18.1404 5.91972 17.9498 5.26137 17.5686C4.60302 17.1875 4.07172 16.6677 3.66747 16.0094C3.27477 15.351 3.07842 14.6176 3.07842 13.8091C3.07842 13.4742 3.12462 13.1103 3.21702 12.7176C2.75502 12.2903 2.39697 11.7994 2.14287 11.245C1.88877 10.679 1.76172 10.09 1.76172 9.47785C1.76172 8.85415 1.89454 8.25355 2.16019 7.67605C2.42584 7.09855 2.79544 6.6019 3.26899 6.1861C3.75409 5.75875 4.31427 5.46422 4.94952 5.30252C5.07657 4.64417 5.34222 4.05512 5.74647 3.53537C6.16227 3.00407 6.67047 2.58827 7.27107 2.28797C7.87167 1.98767 8.51269 1.83752 9.19414 1.83752C9.77164 1.83752 10.3203 1.94725 10.84 2.1667C11.3598 2.38615 11.8218 2.69222 12.226 3.08492C12.6649 2.93477 13.1211 2.8597 13.5947 2.8597C14.3685 2.8597 15.0846 3.05027 15.743 3.43142C16.4013 3.81257 16.9269 4.33232 17.3196 4.99067C17.7238 5.64902 17.9259 6.38245 17.9259 7.19095C17.9259 7.5259 17.8797 7.88973 17.7873 8.28242C18.2493 8.70977 18.6074 9.20643 18.8615 9.77238C19.1156 10.3268 19.2426 10.91 19.2426 11.5222C19.2426 12.1459 19.1098 12.7465 18.8442 13.324C18.5785 13.9015 18.2031 14.4039 17.718 14.8313C17.2445 15.2471 16.6901 15.5358 16.0548 15.6975C15.9278 16.3559 15.6564 16.9449 15.2406 17.4647C14.8363 17.996 14.3339 18.4118 13.7333 18.7121C13.1327 19.0124 12.4917 19.1625 11.8102 19.1625ZM7.53094 16.9969C8.10844 16.9969 8.61087 16.8756 9.03822 16.6331L12.2953 14.762C12.4108 14.6811 12.4686 14.5714 12.4686 14.4328V12.9429L8.27592 15.351C8.02182 15.5012 7.76772 15.5012 7.51362 15.351L4.23919 13.4626C4.23919 13.4973 4.23342 13.5377 4.22187 13.5839C4.22187 13.6301 4.22187 13.6994 4.22187 13.7918C4.22187 14.3808 4.36047 14.9237 4.63767 15.4203C4.92642 15.9054 5.32489 16.2866 5.83309 16.5638C6.34129 16.8525 6.90724 16.9969 7.53094 16.9969ZM7.70419 14.1729C7.77349 14.2076 7.83702 14.2249 7.89477 14.2249C7.95252 14.2249 8.01027 14.2076 8.06802 14.1729L9.36739 13.4279L5.19207 11.0024C4.93797 10.8523 4.81092 10.6271 4.81092 10.3268V6.56725C4.23342 6.82135 3.77142 7.21405 3.42492 7.74535C3.07842 8.2651 2.90517 8.8426 2.90517 9.47785C2.90517 10.0438 3.04954 10.5866 3.33829 11.1064C3.62704 11.6261 4.00242 12.0189 4.46442 12.2845L7.70419 14.1729ZM11.8102 18.0191C12.4224 18.0191 12.9768 17.8805 13.4734 17.6033C13.9701 17.3261 14.3628 16.9449 14.6515 16.4598C14.9403 15.9747 15.0846 15.4319 15.0846 14.8313V11.0891C15.0846 10.9505 15.0269 10.8465 14.9114 10.7772L13.5947 10.0149V14.8486C13.5947 15.1489 13.4676 15.3741 13.2135 15.5243L9.93912 17.4127C10.5051 17.817 11.1288 18.0191 11.8102 18.0191ZM12.4686 11.6781V9.32192L10.5108 8.21312L8.53579 9.32192V11.6781L10.5108 12.7869L12.4686 11.6781ZM7.40967 6.15145C7.40967 5.85115 7.53672 5.62592 7.79082 5.47577L11.0652 3.58735C10.4993 3.1831 9.87559 2.98097 9.19414 2.98097C8.58199 2.98097 8.02759 3.11957 7.53094 3.39677C7.03429 3.67397 6.64159 4.05512 6.35284 4.54022C6.07564 5.02532 5.93704 5.56817 5.93704 6.16878V9.89365C5.93704 10.0323 5.99479 10.142 6.11029 10.2228L7.40967 10.9851V6.15145ZM16.2108 14.4328C16.7883 14.1787 17.2445 13.786 17.5794 13.2547C17.9259 12.7234 18.0992 12.1459 18.0992 11.5222C18.0992 10.9562 17.9548 10.4134 17.6661 9.89365C17.3773 9.3739 17.0019 8.9812 16.5399 8.71555L13.3002 6.84445C13.2309 6.79825 13.1673 6.78092 13.1096 6.79248C13.0518 6.79248 12.9941 6.8098 12.9363 6.84445L11.637 7.5721L15.8296 10.0149C15.9567 10.0842 16.0491 10.1766 16.1068 10.2921C16.1761 10.3961 16.2108 10.5231 16.2108 10.6733V14.4328ZM12.7284 5.6317C12.9825 5.47 13.2366 5.47 13.4907 5.6317L16.7825 7.55477C16.7825 7.47393 16.7825 7.36997 16.7825 7.24292C16.7825 6.68852 16.6439 6.163 16.3667 5.66635C16.101 5.15815 15.7141 4.7539 15.2059 4.4536C14.7093 4.1533 14.1318 4.00315 13.4734 4.00315C12.8959 4.00315 12.3935 4.12442 11.9661 4.36697L8.70904 6.23808C8.59354 6.31892 8.53579 6.42865 8.53579 6.56725V8.0572L12.7284 5.6317Z',
      iconViewBox:'0 0 21 21',
    });
    assistantWindow.body.style.padding = '0';
    const stopCanvasAgent = connectCanvasAgent(canvas, assistantFrame, mainWindow.isOpen);
    assistantWindow.on('open', () => {
      if (assistantFrame.src) return;
      const meeting = MeetRoom.meetingFromUrl() || 'default';
      assistantFrame.src = chrome.runtime.getURL(`canvas/assistant.html?meeting=${encodeURIComponent(meeting)}`);
    });
    // Call recording (meet-recorder-ui.js): its own window, opened from Meet's Meeting tools panel. Everything is recorded
    // and kept on this computer; the recorder loads into Meet's page on first use.
    recorder = MeetRecorderUI.start({ ui:MeetUI, meeting:() => MeetRoom.meetingFromUrl() || '', onSaved:(saved) => autoRecord?.saved(saved) });
    // Realtime room for this meeting (room.js); inactive until a rooms server is configured.
    room = MeetRoom.start();
    // Who is who (meet-identity.js): this tab's Meet device and name, read from Meet, announced to the room.
    identity = MeetIdentity.start();
    // Hands the room to the Canvas iframe (room-bridge.js), which syncs pages with other participants.
    bridge = MeetRoomBridge.start({ identity });
    // Join requests and approvals for the shared Canvas (room-ui.js).
    roomUI = MeetRoomUI.start();
    // Recording that starts by itself when someone else joins, if chosen in the settings (meet-auto-record.js).
    autoRecord = MeetAutoRecord.start({ recorder, notify:(text, action) => roomUI.notify(text, action) });
    // Polls and Q&A (meet-tool-pages.js): listed in Meeting tools next to Record; shared through the room.
    polls = MeetToolPages.start({ ui:MeetUI, recorder, notify:(text, action) => roomUI.notify(text, action) });
    // Live transcription (meet-transcript-ui.js): listed in Meeting tools after Q&A. A speech model
    // (local Whisper for now) transcribes the call's separated audio; Meet's captions are not used.
    transcriber = MeetTranscriptUI.start({ ui:MeetUI, recorder, meeting:() => MeetRoom.meetingFromUrl() || '' });
    // Encrypted audio, proof of concept (meet-e2ee-ui.js): listed in Meeting tools after Transcribe.
    // Meet's chat, end-to-end encrypted on the same keys (meet-chat-e2ee.js): reads always, seals with its switch on.
    chatE2ee = MeetChatE2ee.start({ notify:(text) => roomUI.notify(text) });
    e2ee = MeetE2eeUI.start({ ui:MeetUI, recorder, chat:chatE2ee, notify:(text, action) => roomUI.notify(text, action) });
    // Captions (meet-captions.js): Meet's own, or ours from the live transcription in the same place;
    // chosen in Meet's captions tray or in the settings popup.
    captions = MeetCaptions.start({ transcriber });
    // Opening/closing the Canvas is mirrored for the others in the room (canvas-follow.js).
    follow = MeetCanvasFollow.start({ window:mainWindow, bridge, notify:(text) => roomUI.notify(text) });
    // Room people and connection details inside Meet's People and Meeting details panels.
    panels = MeetPanels.start({ rooms:room, identity });
    // Invitations to pages someone shares live from the Page Editor (page-edit-share.js).
    pageEdits = MeetPageEditShare.start();
    // Tools over a presented tab whose presenter allows it (share-annotate.js).
    shareAnnotate = MeetShareAnnotate.start({ notify:(text) => pageEdits.notify(text) });
    // Load the app on first open so joining a call stays light; notes are kept per meeting code.
    mainWindow.on('open', () => {
      if (canvas.src) return;
      const meeting = MeetRoom.meetingFromUrl() || location.pathname.split('/').filter(Boolean).pop() || 'default';
      canvas.src = chrome.runtime.getURL(`canvas/meet.html?meeting=${encodeURIComponent(meeting)}`);
    });
    async function connect() {
      try {
        const reply = await chrome.runtime.sendMessage({ type:'MEET_SUPPORT_READY' });
        ready = reply?.ready === true;
        mainWindow.enable();
        if (!ready) mainWindow.notify('Reload the tab to open the window.');
      } catch {
        mainWindow.enable();
        ready = false;
      }
    }
    // The settings popup (settings.js) asks this tab for its room status, a server test made from
    // here (the real path: Meet's origin, Chrome's local network rules) and the invite link.
    const Rooms = MeetRoom;
    function onSettingsMessage(message, sender, respond) {
      if (sender.id !== chrome.runtime.id || sender.tab) return; // extension pages only
      const current = room?.room;
      if (message?.type === 'MEET_ROOM_STATUS') {
        Rooms.settings().then((config) => respond({
          meeting: Rooms.meetingFromUrl(), hasServer: !!config.server,
          state: config.server ? current?.state ?? 'idle' : 'off', error: current?.lastError ?? null,
          role: current?.connection?.self?.role ?? null, peers: current?.connection?.peers.size ?? 0,
          code: current?.request?.verification ?? null,
        }), () => respond(null));
        return true;
      }
      if (message?.type === 'MEET_ROOM_TEST') {
        Rooms.settings().then(async ({ server }) => {
          if (!server) return respond({ ok: false, error: 'no_server' });
          const local = /^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(server + '/');
          try {
            const started = performance.now();
            const res = await fetch(`${server}/health`, { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(8000) });
            respond({ ok: res.ok, status: res.ok ? undefined : res.status, ms: Math.round(performance.now() - started) });
          } catch (error) { respond({ ok: false, error: error.name === 'TimeoutError' ? 'timeout' : 'network', local }); }
        });
        return true;
      }
      if (message?.type === 'MEET_HEALTH') { respond(MeetHealth.check()); return; }
      if (message?.type === 'MEET_CAPTIONS_STATUS') { respond(captions?.status() ?? null); return; }
      if (message?.type === 'MEET_CAPTIONS_SET') { captions.choose(message.provider).then(respond, () => respond({ ok: false })); return true; }
      if (message?.type === 'MEET_CAPTIONS_START') { captions.startAndChoose().then(respond, () => respond({ ok: false })); return true; }
      if (message?.type === 'MEET_ROOM_INVITE') {
        if (!current) { respond({ error: 'no_room' }); return; }
        current.inviteLink().then((link) => respond({ link }), (error) => respond({ error: error.code || error.message }));
        return true;
      }
    }
    chrome.runtime.onMessage.addListener(onSettingsMessage);

    // On BFCache restore, pageshow re-registers the tab without retaining call state.
    function onPageShow() { mainWindow.schedule(); void connect(); }
    window.addEventListener('pageshow', onPageShow);
    // Bound now: a later injection replaces the MeetUI global with a module that does not know these windows.
    const destroyAll = MeetUI.destroyAll;
    globalThis[KEY] = { version:VERSION, schedule:mainWindow.schedule, destroy() { e2ee?.stop(); chatE2ee?.stop(); captions?.stop(); transcriber?.stop(); polls?.stop(); autoRecord?.stop(); recorder?.stop(); identity?.stop(); chrome.runtime.onMessage.removeListener(onSettingsMessage); shareAnnotate?.stop(); pageEdits?.stop(); panels?.stop(); follow?.stop(); roomUI?.stop(); bridge?.stop(); room?.stop(); destroyAll(); }, ui:MeetUI, window:mainWindow, rooms:room, captions:() => captions };
    void connect();
  }
})();
