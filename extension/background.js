'use strict';
// "Continue with ChatGPT" for the assistant (sign-in, encrypted tokens, refresh).
importScripts('chatgpt-auth.js');

const PANEL = 'panel.html';
const isMeetSender = (sender) => {
  try { return Number.isInteger(sender.tab?.id) && new URL(sender.url).origin === 'https://meet.google.com'; }
  catch { return false; }
};

async function initialize() {
  await chrome.sidePanel.setOptions({ path: PANEL, enabled: false });
  // The toolbar icon opens the settings popup (manifest default_popup) on every tab; the side
  // panel is opened from the Meet page instead.
  await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false });
  // Installing into an already open call must not force a meeting reload.
  const tabs = await chrome.tabs.query({ url:'https://meet.google.com/*' });
  await Promise.allSettled(tabs.map((tab) => chrome.scripting.executeScript({
    target:{ tabId:tab.id }, files:['layout.js','presentation-layout.js','meeting-sidebar.js','meet-window.js','ui.js','room-config.js','room-transport.js','room.js','room-bridge.js','room-ui.js','canvas-follow.js','meet-health.js','meet-panels.js','content.js'], world:'ISOLATED',
  })));
}
chrome.runtime.onInstalled.addListener(() => { void initialize().catch(() => {}); });
chrome.runtime.onStartup.addListener(() => { void initialize().catch(() => {}); });

// A navigation resets eligibility; the new Meet document opts its own tab in.
// No URL, meeting content, account data or tab history is read here.
chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (change.status !== 'loading') return;
  void chrome.sidePanel.setOptions({ tabId, enabled: false }).catch(() => {});
});

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (!isMeetSender(sender)) return;
  const tabId = sender.tab.id;
  if (message?.type === 'MEET_SUPPORT_READY') {
    Promise.all([
      chrome.sidePanel.setOptions({ tabId, path: PANEL, enabled: true }),
    ]).then(() => respond({ ready: true }), () => respond({ ready: false }));
    return true;
  }
  if (message?.type === 'MEET_SUPPORT_OPEN') {
    // Call open directly in the gesture-originated message, without async work first.
    chrome.sidePanel.open({ tabId }).then(
      () => respond({ opened: true }),
      () => respond({ opened: false }),
    );
    return true;
  }
});
