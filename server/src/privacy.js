// Privacy policy for the Chrome Web Store listing, served at /privacy.
export const PRIVACY_HTML = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Meet Enhancer privacy policy</title>
<style>body{max-width:720px;margin:40px auto;padding:0 16px;font:16px/1.6 Roboto,Arial,sans-serif;color:#1f1f1f}h1{font-weight:400}h2{font-size:18px;margin-top:28px}</style>
</head><body>
<h1>Meet Enhancer privacy policy</h1>
<p>Last updated: November 20, 2026</p>
<p>Meet Enhancer is a Chrome extension that adds a shared Canvas (text pages and a whiteboard) and an optional private ChatGPT assistant to Google Meet calls. This page explains what data it uses and why.</p>

<h2>Shared Canvas</h2>
<p>When you use the shared Canvas, the following is sent through the Meet Enhancer rooms server (a Cloudflare Worker) to the other people in the same meeting who use the extension:</p>
<ul>
<li>your display name, as shown in Google Meet;</li>
<li>the text, drawings and images you add to the Canvas;</li>
<li>your cursor position and text selection in the Canvas.</li>
</ul>
<p>The server only relays this data between participants and does not store Canvas content. It stores the meeting code and hashed (unreadable) access keys for the meeting's room. Access keys expire after 12 hours without use, and a room is deleted 30 minutes after everyone has left. Your Canvas pages are saved only on your own computer.</p>

<h2>ChatGPT assistant</h2>
<p>The assistant is optional. If you choose "Continue with ChatGPT", you sign in on OpenAI's own website, and the questions you type are sent directly from your browser to OpenAI to get answers, under OpenAI's terms and privacy policy. Your ChatGPT sign-in is stored encrypted on your computer only. Conversations are not shared with the meeting and are not sent to the rooms server.</p>

<p>When you send a message with the Canvas open, the extension includes a bounded snapshot of the selected page with your question. You can attach a page yourself, or authorize the assistant to read another page or send matching search excerpts. Canvas edits that you confirm are saved and shared with connected participants like other edits.</p>

<h2>Settings</h2>
<p>Your settings are stored in Chrome on your computer.</p>

<h2>What we do not do</h2>
<ul>
<li>We do not sell or transfer user data to third parties, except as described above to provide the extension's features.</li>
<li>We do not use user data for advertising, or for any purpose unrelated to the extension's features.</li>
<li>We do not use user data to determine creditworthiness or for lending purposes.</li>
<li>We do not read your video, audio or Meet chat.</li>
</ul>

<h2>Contact</h2>
<p>Questions: joaogmendess19@gmail.com</p>
</body></html>`;
