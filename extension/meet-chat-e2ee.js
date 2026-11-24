/* End-to-end encrypted Meet chat (branch e2ee-audio-poc), on the same keys as the rest
   (meet-e2ee-keys.js through MeetE2ee in meet-e2ee-bridge.js).

   Sending, with the switch on (chrome.storage.local meetE2eeChat): Enter in Meet's message box,
   its send button and form submission are held. The text is sealed with this participant's key and put back in the box
   as "🔒 Encrypted message (Meet Enhancer) mex1:<token>", then sent with Meet's own button. Meet's
   servers store and deliver only the token. Meet accepts a message set and sent this way (measured
   2026-11-24).

   Reading, always: every token that shows up in the page (the chat, Meet's new-message pop-up) is
   opened and shown as the plain text in place, with a small lock before its timestamp in the chat
   (CSS on the timestamp). People without the extension, or whose key never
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
  const SEALED = 'data-mex-sealed';
  const SEALED_TIME = 'data-mex-sealed-time';
  const CLOCK_TEXT = /^(?:[01]?\d|2[0-3]):[0-5]\d(?:\s*[ap]\.?\s*m\.?)?$/i;
  // Material Symbols "lock", as a CSS mask so it takes the text's color.
  const LOCK_SVG = "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 -960 960 960'><path d='M240-80q-33 0-56.5-23.5T160-160v-400q0-33 23.5-56.5T240-640h40v-80q0-83 58.5-141.5T480-920q83 0 141.5 58.5T680-720v80h40q33 0 56.5 23.5T800-560v400q0 33-23.5 56.5T720-80H240Zm0-80h480v-400H240v400Zm240-120q33 0 56.5-23.5T560-360q0-33-23.5-56.5T480-440q-33 0-56.5 23.5T400-360q0 33 23.5 56.5T480-280ZM360-640h240v-80q0-50-35-85t-85-35q-50 0-85 35t-35 85v80Z'/></svg>";
  const LOCK_CSS = `[${SEALED_TIME}]::before {
      content: ''; display: inline-block; width: 14px; height: 14px;
      margin-inline-end: 3px; vertical-align: -2px;
      background: currentColor; opacity: .85; pointer-events: none;
      -webkit-mask: url("data:image/svg+xml,${encodeURIComponent(LOCK_SVG)}") center / contain no-repeat;
      mask: url("data:image/svg+xml,${encodeURIComponent(LOCK_SVG)}") center / contain no-repeat;
    }`;

  function start({ notify = () => {} } = {}) {
    let on = null, busy = false, stopped = false, approval = null;
    let storageChanged = false;
    const listeners = new Set();
    const opened = new Map();   // token -> text (also this participant's own messages)
    const unreadable = new Set();
    const rendered = new WeakMap(); // text nodes already replaced with their decrypted contents
    let placeholder = null;     // Meet's own placeholder, restored when the switch goes off

    async function get() { try { return (await chrome.storage.local.get(STORE))[STORE] === true; } catch { return null; } }
    async function set(value) { await chrome.storage.local.set({ [STORE]: !!value }); }
    function apply(value) {
      on = value;
      decorateBox();
      for (const fn of [...listeners]) { try { fn(on); } catch (error) { console.error(error); } }
    }
    const onStorage = (changes, area) => {
      if (area !== 'local' || !(STORE in changes)) return;
      storageChanged = true;
      apply(changes[STORE].newValue === true);
    };
    chrome.storage.onChanged.addListener(onStorage);
    const ready = get().then((value) => { if (!stopped && !storageChanged) apply(value); });

    // ---- Sending ----
    const box = () => document.querySelector(MeetMap.SEL.chatInput);
    const sendButton = () => document.querySelector(MeetMap.SEL.chatSend);
    function decorateBox() {
      const b = box();
      if (!b) return;
      if (on) {
        placeholder ??= b.getAttribute('placeholder');
        const text = tr('Encrypted message', 'Mensagem criptografada');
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
    async function sealAndSend(b, button) {
      const draft = b.value;
      let sealed;
      busy = true;
      try {
        if (on === null) await ready;
        if (stopped || box() !== b || b.value !== draft) return;
        if (on === false) { sendButton()?.click(); return; }
        if (on === null) throw new Error('Chat encryption setting unavailable');
        const token = await MeetE2ee.sealText(draft);
        if (stopped || !on || box() !== b || b.value !== draft) return;
        sealed = `${PREFIX} ${MARK}${token}`;
        const max = Number(b.getAttribute('maxlength')) || Infinity;
        if (sealed.length > max) {
          notify(tr('Message too long to send encrypted. Shorten it and try again.', 'A mensagem é longa demais para ser enviada criptografada. Encurte o texto e tente de novo.'));
          return;
        }
        opened.set(token, draft);
        setValue(b, sealed);
        await new Promise((r) => requestAnimationFrame(() => r()));
        if (stopped || !on || box() !== b || b.value !== sealed) return;
        button ??= sendButton();
        if (!button?.isConnected || button.disabled) {
          notify(tr('Could not send the encrypted message. Try again.', 'Não foi possível enviar a mensagem criptografada. Tente de novo.'));
          return;
        }
        approval = { button, box: b, sealed, clicked: false, submitted: false };
        button.click();
      } catch (error) {
        console.warn('[Meet Enhancer] chat message not encrypted', error);
        if (!stopped) notify(tr('Could not send the encrypted message. Try again.', 'Não foi possível enviar a mensagem criptografada. Tente de novo.'));
      } finally {
        const sent = approval?.clicked;
        approval = null;
        busy = false;
        if (sealed && !sent && b.value === sealed) setValue(b, draft);
      }
    }
    // Held before Meet sees it (capture phase, on the window).
    function hold(event, b, button) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!busy && b?.value.trim()) void sealAndSend(b, button);
    }
    function onKeyDown(event) {
      if (on === false || event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
      const b = event.target?.closest?.(MeetMap.SEL.chatInput);
      if (b) hold(event, b);
    }
    function onClick(event) {
      if (on === false) return;
      const button = event.target?.closest?.(MeetMap.SEL.chatSend);
      if (!button) return;
      const b = box();
      if (approval?.button === button && !approval.clicked && !event.isTrusted && approval.box === b && b.value === approval.sealed) {
        approval.clicked = true;
        return;
      }
      hold(event, b, button);
    }
    function onSubmit(event) {
      if (on === false) return;
      const b = box();
      if (!b || b.form !== event.target) return;
      if (approval?.clicked && !approval.submitted && approval.box === b && b.value === approval.sealed) {
        approval.submitted = true;
        return;
      }
      hold(event, b);
    }
    addEventListener('keydown', onKeyDown, true);
    addEventListener('click', onClick, true);
    addEventListener('submit', onSubmit, true);

    // ---- Reading ----
    async function open(token) {
      if (opened.has(token)) return opened.get(token);
      const text = await MeetE2ee.openText(token);
      if (text === null) { unreadable.add(token); return null; }
      unreadable.delete(token);
      opened.set(token, text);
      return text;
    }
    // The message's bubble: the nearest box with a background and rounded corners (Meet's own), else the text's element.
    function bubbleOf(node) {
      let e = node.parentElement;
      for (let i = 0; i < 6 && e && e !== document.body; i++, e = e.parentElement) {
        const cs = getComputedStyle(e);
        if (cs.borderTopLeftRadius !== '0px' && cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== 'transparent') return e;
      }
      return node.parentElement;
    }
    function timestampOf(node) {
      const panel = MeetMap.panelContent?.(MeetMap.PANEL.chat);
      if (!panel?.contains(node)) return null;
      const action = MeetMap.SEL.chatMessageAction;
      // The clock is next to the message body, sometimes inside a header with the sender's name.
      // Stop before the conversation or a shared header for multiple messages.
      for (let body = node.parentElement, row = body?.parentElement; row && row !== panel; body = row, row = row.parentElement) {
        if (row.matches('[role="log"]') || row.querySelectorAll(action).length > 1) break;
        for (const sibling of row.children) {
          if (sibling === body || sibling.querySelector(action)) continue;
          for (const label of [sibling, ...sibling.querySelectorAll('time, span, div')]) {
            if (label.childElementCount || label.closest('button, [role="tooltip"], [hidden]')) continue;
            if (label.matches('time[datetime]') || CLOCK_TEXT.test(label.textContent.trim())) return label;
          }
        }
      }
      return null;
    }
    async function replaceIn(node) {
      const value = node.nodeType === Node.TEXT_NODE ? node.data : null;
      if (!value || !value.includes(MARK) || rendered.get(node) === value) return;
      const tokens = [...value.matchAll(TOKEN)].map((m) => m[1]);
      const texts = await Promise.all(tokens.map(open));
      if (node.data !== value) return; // Meet changed it meanwhile; the observer comes back
      let i = 0;
      const next = value.replace(TOKEN, (whole) => { const text = texts[i++]; return text === null ? whole : text; });
      if (next === value) return;
      if (texts.every((text) => text !== null)) rendered.set(node, next);
      node.data = next;
      bubbleOf(node)?.setAttribute(SEALED, '');
      timestampOf(node)?.setAttribute(SEALED_TIME, '');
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
      const next = value.replace(TOKEN, (whole) => { const text = texts[i++]; return text === null ? whole : tr(`Encrypted: ${text}`, `Criptografada: ${text}`); });
      if (next !== value && e.getAttribute('aria-label') === value) e.setAttribute('aria-label', next);
    }
    const style = document.createElement('style');
    style.textContent = LOCK_CSS;
    (document.head || document.documentElement).append(style);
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

    return {
      get, set,
      onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
      status: () => ({ on, opened: opened.size, unreadable: unreadable.size }),
      stop() {
        stopped = true;
        observer.disconnect(); offKeys(); style.remove();
        removeEventListener('keydown', onKeyDown, true);
        removeEventListener('click', onClick, true);
        removeEventListener('submit', onSubmit, true);
        try { chrome.storage.onChanged.removeListener(onStorage); } catch {}
        on = false; decorateBox();
      },
    };
  }

  globalThis.MeetChatE2ee = { start };
})();
