/* Our own versions of Meet's Polls and Q&A tools, listed in Meeting tools next to Record (Meet's
   unavailable rows are hidden). Each window loads a page built from canvas-clone (canvas/polls.html,
   canvas/qa.html), where the content is a document shared through the meeting room, and looks like
   one of Meet's tools: back arrow to the tools list, title and close.

   When someone launches a poll or asks a question, their page also sends a note on the tool's room
   channel ({ t:'poll-new' } on "polls", { t:'qa-new' } on "qa", with id, question and name). Here,
   a person whose window of that tool is not open gets a notice with a button that opens it. */
(() => {
  'use strict';
  const PT = /^pt(?:-|$)/i.test(document.documentElement.lang || navigator.language);
  const tr = (en, pt) => (PT ? pt : en);
  const clean = (value, max) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');

  const TOOLS = [
    {
      id: 'meet-enhancer-polls', page: 'polls.html', channel: 'polls', note: 'poll-new', replaces: 'polls',
      // Meet's Google Symbols "poll"; the SVG (Material Symbols "insert_chart") when that font is missing.
      glyph: 'poll',
      icon: 'M284-277h60v-275h-60v275Zm166 0h60v-406h-60v406Zm166 0h60v-148h-60v148ZM180-120q-24 0-42-18t-18-42v-600q0-24 18-42t42-18h600q24 0 42 18t18 42v600q0 24-18 42t-42 18H180Zm0-60h600v-600H180v600Zm0-600v600-600Z',
      title: tr('Polls', 'Enquetes'),
      subtitle: tr('Polls with Meet Enhancer', 'Enquetes com o Meet Enhancer'),
      notice: (name, q) => (q ? tr(`${name} started a poll: “${q}”`, `${name} iniciou uma enquete: “${q}”`) : tr(`${name} started a poll.`, `${name} iniciou uma enquete.`)),
      action: tr('Vote', 'Votar'),
    },
    {
      id: 'meet-enhancer-qa', page: 'qa.html', channel: 'qa', note: 'qa-new', replaces: 'qa',
      // Meet's Google Symbols "contact_support"; the SVG is Material Symbols' own.
      glyph: 'contact_support',
      icon: 'm515-80-10-110h-40q-143 0-244-101T120-535q0-143 101.5-244T467-880q71 0 131.5 25.5T704-783q45 46 70.5 108.5T800-538q0 66-19.5 132T724-280q-37 60-90 111T515-80Zm50-108q82-69 128.5-162.5T740-538q0-124-77.5-203T467-820q-120 0-203.5 83.5T180-535q0 118 83.5 201.5T465-250h100v62Zm-71-126q11-11 11-27t-11-27q-11-11-27-11t-27 11q-11 11-11 27t11 27q11 11 27 11t27-11Zm-54-125h50q0-25 8.5-41.5T534-524q27-27 38-49.5t11-48.5q0-45-30.5-74T471-725q-42 0-75 22t-49 60l46 19q11-26 30.5-38.5T468-675q30 0 47 14.5t17 38.5q0 19-11 38.5T482-535q-27 28-34.5 45t-7.5 51Zm20-65Z',
      title: tr('Q&A', 'Perg e Resp'),
      subtitle: tr('Q&A with Meet Enhancer', 'Perguntas com o Meet Enhancer'),
      notice: (name, q) => (q ? tr(`${name} asked: “${q}”`, `${name} perguntou: “${q}”`) : tr(`${name} asked a question.`, `${name} fez uma pergunta.`)),
      action: tr('View', 'Ver'),
    },
  ];

  function startTool(tool, { ui, recorder, notify }) {
    const frame = document.createElement('iframe');
    frame.title = tool.title;
    frame.style.cssText = 'display:block;width:100%;height:100%;border:0;background:transparent;color-scheme:dark';
    // One of Meeting tools: back arrow to the tools list and close, like Meet's Timer.
    const win = ui.create({ id: tool.id, label: tool.title, title: tool.title, content: frame, mode: 'docked', launcher: false, toolbar: false, iconPath: tool.icon,
      backLabel: tr('Back', 'Voltar'), onBack: back });
    win.body.style.padding = '0';
    // Loaded on first open (or first notice) so joining a call stays light; content is kept per meeting code.
    function load() {
      if (frame.src) return;
      const meeting = MeetRoom.meetingFromUrl() || 'default';
      frame.src = chrome.runtime.getURL(`canvas/${tool.page}?meeting=${encodeURIComponent(meeting)}&lang=${PT ? 'pt' : 'en'}`);
    }
    // Back to Meet's tools list: Meeting tools' own button shows it in the same drawer.
    function back() {
      if (win.getMode() !== 'docked') win.minimize();
      MeetMap.toolsButton()?.click();
    }
    const offOpen = win.on('open', load);
    const entry = recorder.addTool({ iconPath: tool.icon, glyph: tool.glyph, title: tool.title, subtitle: tool.subtitle, window: win, replaces: tool.replaces });

    const seen = new Set();
    function receive(m) {
      if (m?.t !== tool.note || typeof m.id !== 'string' || m.id.length > 64 || seen.has(m.id)) return;
      seen.add(m.id);
      if (win.getState() === 'open') return;
      // The page starts syncing now, so the content is there when the person opens it.
      load();
      notify(tool.notice(clean(m.name, 40) || tr('A participant', 'Um participante'), clean(m.question, 120)), { label: tool.action, dismiss: tr('Dismiss', 'Dispensar'), run: () => win.open() });
    }
    let unsubscribe = [];
    function attach(connection) {
      for (const off of unsubscribe) off();
      unsubscribe = connection ? [connection.on('message', ({ data }) => { if (data?.ch === tool.channel) receive(data.body); })] : [];
    }
    const offConnection = MeetRoom.onConnection(attach);
    attach(MeetRoom.current()?.connection ?? null);

    return {
      window: win,
      stop() {
        offConnection(); attach(null);
        offOpen?.();
        entry.remove();
        win.destroy();
      },
    };
  }

  function start(options) {
    const tools = TOOLS.map((tool) => startTool(tool, options));
    return { tools, stop() { for (const tool of tools) tool.stop(); } };
  }

  globalThis.MeetToolPages = { start };
})();
