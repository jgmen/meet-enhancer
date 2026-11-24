/* End-to-end encrypted Meet chat (branch e2ee-audio-poc), on the same keys as the rest
   (meet-e2ee-keys.js through MeetE2ee in meet-e2ee-bridge.js).

   Sending, with the switch on (chrome.storage.local meetE2eeChat): Enter in Meet's message box, or
   its send button, is held; the text is sealed with this participant's key and put back in the box
   as "🔒 Encrypted message (Meet Enhancer) mex1:<token>", then sent with Meet's own button. Meet's
   servers store and deliver only the token. Meet accepts a message set and sent this way (measured
   2026-11-24).

   Reading, always: every token that shows up in the page (the chat, Meet's new-message pop-up) is
   opened and shown as "🔒 <text>" in place. People without the extension, or whose key never
   reached this participant, see the token. A token whose key arrives later opens then.

     const chat = MeetChatE2ee.start();
     await chat.get(); await chat.set(true); chat.onChange((on) => …);
     chat.status();   // { on, opened, unreadable } */
(() => {
  'use strict';
  const STORE = 'meetE2eeChat';
  const PT = /^pt(?:-|$)/i.test(document.documentElement.lang || navigator.language);
  const tr = (en, pt) => (PT ? pt : en);
  const PREFIX = tr('🔒 Encrypted message (Meet Enhancer)', '🔒 Mensagem criptografada (Meet Enhancer)');
  // A token, with whatever label the sender's language put before it.
  const TOKEN = /(?:🔒[^\n🔒]{0,80}?)?mex1:([A-Za-z0-9_-]{40,})/g;
  const MARK = 'mex1:';

  function start() {
    let on = false, busy = false, passing = false;
    const listeners = new Set();
    const opened = new Map();   // token -> text (also this participant's own messages)
    const unreadable = new Set();
    let placeholder = null;     // Meet's own placeholder, restored when the switch goes off

    async function get() { try { return (await chrome.storage.local.get(STORE))[STORE] === true; } catch { return false; } }
    async function set(value) { await chrome.storage.local.set({ [STORE]: !!value }); }
    async function apply() {
      on = await get();
      decorateBox();
      for (const fn of [...listeners]) { try { fn(on); } catch (error) { console.error(error); } }
    }
    const onStorage = (changes, area) => { if (area === 'local' && STORE in changes) void apply(); };
    chrome.storage.onChanged.addListener(onStorage);

    // ---- Sending ----
    const box = () => document.querySelector(MeetMap.SEL.chatInput);
    const sendButton = () => document.querySelector(MeetMap.SEL.chatSend);
    function decorateBox() {
      const b = box();
      if (!b) return;
      if (on) {
        placeholder ??= b.getAttribute('placeholder');
        const text = tr('🔒 Encrypted message', '🔒 Mensagem criptografada');
        if (b.getAttribute('placeholder') !== text) b.setAttribute('placeholder', text);
      } else if (placeholder !== null) {
        b.setAttribute('placeholder', placeholder);
        placeholder = null;
      }
    }
    function setValue(b, value) {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(b, value);
      b.dispatchEvent(new Event('input', { bubbles: true }));
    }
    async function sealAndSend(b) {
      const text = b.value.trim();
      busy = true;
      try {
        const token = await MeetE2ee.sealText(text);
        const sealed = `${PREFIX} ${MARK}${token}`;
        const max = Number(b.getAttribute('maxlength')) || Infinity;
        if (sealed.length > max) { console.warn('[Meet Enhancer] encrypted message too long for Meet'); return; }
        opened.set(token, text);
        setValue(b, sealed);
        await new Promise((r) => requestAnimationFrame(() => r()));
        const button = sendButton();
        if (!button || button.disabled) { setValue(b, text); return; }
        passing = true;
        try { button.click(); } finally { passing = false; }
      } catch (error) {
        // Never sent in the clear: the text stays in the box.
        console.warn('[Meet Enhancer] chat message not encrypted', error);
      } finally { busy = false; }
    }
    // Held before Meet sees it (capture phase, on the window).
    function hold(event, b) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!busy) void sealAndSend(b);
    }
    function onKeyDown(event) {
      if (!on || passing || event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
      const b = event.target?.closest?.(MeetMap.SEL.chatInput);
      if (!b || !b.value.trim() || b.value.includes(MARK)) return;
      hold(event, b);
    }
    function onClick(event) {
      if (!on || passing) return;
      if (!event.target?.closest?.(MeetMap.SEL.chatSend)) return;
      const b = box();
      if (!b || !b.value.trim() || b.value.includes(MARK)) return;
      hold(event, b);
    }
    addEventListener('keydown', onKeyDown, true);
    addEventListener('click', onClick, true);

    // ---- Reading ----
    async function open(token) {
      if (opened.has(token)) return opened.get(token);
      const text = await MeetE2ee.openText(token);
      if (text === null) { unreadable.add(token); return null; }
      unreadable.delete(token);
      opened.set(token, text);
      return text;
    }
    async function replaceIn(node) {
      const value = node.nodeType === Node.TEXT_NODE ? node.data : null;
      if (!value || !value.includes(MARK)) return;
      const tokens = [...value.matchAll(TOKEN)].map((m) => m[1]);
      const texts = await Promise.all(tokens.map(open));
      if (node.data !== value) return; // Meet changed it meanwhile; the observer comes back
      let i = 0;
      const next = value.replace(TOKEN, (whole) => { const text = texts[i++]; return text === null ? whole : `🔒 ${text}`; });
      if (next !== value) node.data = next;
    }
    function scan(root) {
      if (!root) return;
      if (root.nodeType === Node.TEXT_NODE) { void replaceIn(root); return; }
      if (root.nodeType !== Node.ELEMENT_NODE || !root.textContent?.includes(MARK)) return;
      if (root.matches?.('textarea, input, script, style')) return;
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) if (n.data.includes(MARK) && !n.parentElement?.closest('textarea')) void replaceIn(n);
      // Meet repeats a message in aria labels (pop-ups): opened there too.
      for (const e of root.querySelectorAll?.('[aria-label*="mex1:"]') || []) void openLabel(e);
    }
    async function openLabel(e) {
      const value = e.getAttribute('aria-label') || '';
      const tokens = [...value.matchAll(TOKEN)].map((m) => m[1]);
      const texts = await Promise.all(tokens.map(open));
      let i = 0;
      const next = value.replace(TOKEN, (whole) => { const text = texts[i++]; return text === null ? whole : `🔒 ${text}`; });
      if (next !== value && e.getAttribute('aria-label') === value) e.setAttribute('aria-label', next);
    }
    const observer = new MutationObserver((records) => {
      for (const r of records) {
        if (r.type === 'characterData') scan(r.target);
        else for (const n of r.addedNodes) scan(n);
      }
      decorateBox();
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    scan(document.body);
    // A key that arrives later opens what was waiting for it.
    const offKeys = MeetE2ee.onKeys(() => { if (unreadable.size) scan(document.body); });
    void apply();

    return {
      get, set,
      onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
      status: () => ({ on, opened: opened.size, unreadable: unreadable.size }),
      stop() {
        observer.disconnect(); offKeys();
        removeEventListener('keydown', onKeyDown, true);
        removeEventListener('click', onClick, true);
        try { chrome.storage.onChanged.removeListener(onStorage); } catch {}
        on = false; decorateBox();
      },
    };
  }

  globalThis.MeetChatE2ee = { start };
})();
