/* Starts the recording by itself at the beginning of a call, when the person asked for it in the
   settings (meetAutoRecord, off by default). It waits for someone else to be in the call.
     meetAutoRecordKind 'audio'  Separated streams without video: needs nothing from Chrome, so it
                                 starts with no click.
                        'video'  Chrome only shares a tab after a click: a notice asks, and its
                                 button opens Chrome's "share this tab" dialog.
   Once per call: after that moment (recorded, stopped, "not now", or the setting being off) nothing
   starts again until the person leaves and joins again. */
(() => {
  'use strict';
  const ON = 'meetAutoRecord', KIND = 'meetAutoRecordKind';
  const SETTLE_MS = 2000; // someone else in the call for this long
  const LEFT_MS = 5000; // out of the call for this long: the next one is a new call
  const SLOT = 'recording';

  function start({ recorder, notify }) {
    const pt = /^pt(?:-|$)/i.test(document.documentElement.lang || navigator.language);
    const tr = (en, br) => pt ? br : en;
    let kind; // undefined until the settings are read, null when off
    let handled = false, othersSince = 0, leftSince = 0, started = false, closePrompt = null;

    async function readSettings() {
      const stored = await chrome.storage.local.get([ON, KIND]);
      kind = stored[ON] === true ? (stored[KIND] === 'video' ? 'video' : 'audio') : null;
      if (!kind) dismissPrompt();
    }
    function onStorage(changes, area) { if (area === 'local' && (changes[ON] || changes[KIND])) void readSettings(); }
    function dismissPrompt() { closePrompt?.(); closePrompt = null; }

    async function recordAudio(retry = false) {
      const reply = await recorder.record({ video: false, audioProvider: 'streams' });
      if (reply.ok) {
        started = true;
        notify(tr('Recording this meeting (audio only), on this computer. Let everyone know.', 'Gravando esta reunião (só áudio), neste computador. Avise a todos.'),
          { slot: SLOT, label: tr('Stop recording', 'Parar gravação'), dismiss: 'OK', run: () => void recorder.stopRecording() });
      } else if (reply.error === 'busy') return;
      else if (retry) recorder.window.open(); // it says what went wrong
      else notify(tr('The recording couldn’t start by itself.', 'A gravação não conseguiu começar sozinha.'),
        { slot: SLOT, ms: 0, label: tr('Start recording', 'Iniciar gravação'), dismiss: tr('Not now', 'Agora não'), run: () => void recordAudio(true) });
    }

    function askForVideo() {
      void recorder.load().catch(() => {}); // ready before the click, which Chrome only honors for a few seconds
      closePrompt = notify(tr('Record this meeting? Let everyone know, then choose this Meet tab in Chrome with “Also share tab audio” on.', 'Gravar esta reunião? Avise a todos e, no Chrome, escolha esta aba do Meet com “Também compartilhar o áudio da guia” ativado.'), {
        slot: SLOT, ms: 0, label: tr('Record', 'Gravar'), dismiss: tr('Not now', 'Agora não'),
        async run() {
          closePrompt = null;
          const reply = await recorder.record({ video: true, audioProvider: 'host' });
          if (reply.ok) started = true;
          else if (reply.error !== 'busy') recorder.window.open();
        },
      });
    }

    function tick() {
      if (!chrome.runtime?.id) { stop(); return; } // the extension was reloaded: this copy is over
      const now = performance.now();
      if (!MeetMap.inCall()) {
        othersSince = 0;
        leftSince ||= now;
        if (now - leftSince >= LEFT_MS) { handled = false; dismissPrompt(); }
        return;
      }
      leftSince = 0;
      if (closePrompt && recorder.recording()) dismissPrompt();
      if (handled || kind === undefined) return;
      if ((MeetMap.callPeopleCount() ?? 0) < 2) { othersSince = 0; return; }
      othersSince ||= now;
      if (now - othersSince < SETTLE_MS || recorder.busy()) return;
      handled = true;
      if (!kind || recorder.recording()) return;
      if (kind === 'audio') void recordAudio(); else askForVideo();
    }

    chrome.storage.onChanged.addListener(onStorage);
    void readSettings();
    const timer = setInterval(tick, 500);

    function stop() {
      clearInterval(timer);
      dismissPrompt();
      try { chrome.storage.onChanged.removeListener(onStorage); } catch {}
    }
    // The windows only show during the call, so the notice itself saves the files.
    function offerToSave(folder, text) {
      notify(text, {
        slot: SLOT, ms: 0, label: tr('Save to a folder…', 'Salvar numa pasta…'), dismiss: tr('Later', 'Depois'),
        async run() {
          const message = await recorder.saveRecording(folder);
          if (message && !message.error) notify(message.text, { slot: SLOT, ms: 0, label: 'OK', dismiss: tr('Close', 'Fechar'), run() {} });
          else offerToSave(folder, message?.text || text);
        },
      });
    }

    return {
      stop,
      /** A recording ended. One that started by itself is easy to forget: say where it is. */
      saved({ folder, reason }) {
        if (!started) return;
        started = false;
        if (recorder.window.isOpen() && MeetMap.inCall()) return; // the Record window says it
        offerToSave(folder, reason === 'error'
          ? tr('The recording stopped because of an error. What was recorded until then is kept in this browser, in Record.', 'A gravação parou por causa de um erro. O que foi gravado até ali fica neste navegador, em Gravar.')
          : tr('Recording saved in this browser, in Record.', 'Gravação salva neste navegador, em Gravar.'));
      },
    };
  }

  globalThis.MeetAutoRecord = { start };
})();
