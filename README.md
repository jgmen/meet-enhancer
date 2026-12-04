<p align="center">
  <img src="docs/assets/banner.png" alt="Meet Enhancer: write and draw together, live in the call" width="100%">
</p>

<p align="center">
  <a href="https://jgmen.github.io/meet-enhancer/"><b>Website</b></a> ·
  <a href="https://chromewebstore.google.com/detail/aklaelleoebgecnnalfceckleaboohna"><b>Chrome Web Store</b></a> ·
  <a href="https://github.com/jgmen/meet-enhancer/releases"><b>Releases</b></a> ·
  <a href="CHANGELOG.md"><b>Changelog</b></a> ·
  <a href="https://jgmen.github.io/meet-enhancer/privacy/"><b>Privacy policy</b></a>
</p>

<p align="center">
  <a href="https://chromewebstore.google.com/detail/aklaelleoebgecnnalfceckleaboohna"><img alt="Chrome Web Store version" src="https://img.shields.io/chrome-web-store/v/aklaelleoebgecnnalfceckleaboohna?label=Chrome%20Web%20Store&color=0b57d0"></a>
  <img alt="Chrome Manifest V3" src="https://img.shields.io/badge/Chrome-Manifest%20V3-1a73e8?logo=googlechrome&logoColor=white">
  <img alt="Latest release" src="https://img.shields.io/github/v/release/jgmen/meet-enhancer?label=release&color=0b57d0">
  <img alt="Development version" src="https://img.shields.io/badge/dev-0.41.0-6f42c1">
  <a href="LICENSE"><img alt="License: PolyForm Noncommercial 1.0.0" src="https://img.shields.io/badge/license-PolyForm%20Noncommercial-555"></a>
  <img alt="Cloudflare Workers" src="https://img.shields.io/badge/backend-Cloudflare%20Workers-f38020?logo=cloudflare&logoColor=white">
</p>

**Meet Enhancer** is a Chrome extension that turns a Google Meet call into a shared workspace. Everyone in the call can write, draw, annotate PDFs and web pages together in real time. It also adds polls, Q&A, local recording, live transcription with captions, an AI assistant, and end-to-end encryption for audio, video, screen sharing and chat.

It doesn't overlay a foreign UI on top of Meet. It plugs into Meet's own side panels, toolbars, layout engine and Material 3 theme, so the new features look and feel like part of the product.

> This repository has the source code of the extension, the Canvas app and the rooms server, plus the project website, privacy policy and version history. Ready-to-install builds are on the [Releases](https://github.com/jgmen/meet-enhancer/releases) page.

---

## Screenshots

| | |
|---|---|
| ![Shared Canvas with live cursors](docs/assets/screens/shared-canvas.webp) | ![Web pages edited live by several people](docs/assets/screens/share-pages-live.webp) |
| **Shared Canvas:** text pages and whiteboards edited by everyone, with live cursors. | **Share pages live:** present a real web page and let the class highlight and edit it together. |
| ![Assistant inside the call](docs/assets/screens/assistant.webp) | ![Meeting tools added by the extension](docs/assets/screens/meeting-tools.webp) |
| **Assistant:** an AI assistant that reads the Canvas and the transcript and proposes edits. | **Meeting tools:** Record, Polls, Q&A and Transcript, listed next to Meet's own Timer. |
| ![Editable PDF worksheet](docs/assets/screens/editable-pdf.webp) | ![Dark and light themes](docs/assets/screens/themes.webp) |
| **PDFs:** fill forms, highlight and annotate a worksheet together. | **Themes:** follows Meet's dark look or switches to a full light theme. |

## Features

### Collaboration
- **Shared Canvas:** a multi-page workspace inside the call: rich-text pages (TipTap, with tables, code and math), Excalidraw whiteboards and PDF pages. Every edit syncs between participants through a CRDT (Yjs), and you can see everyone's cursors live.
- **Follow mode:** when someone opens the Canvas or changes page, the others follow automatically, which works well for teaching.
- **Live study mode:** flashcards and quizzes that the teacher watches in real time. The teacher can see each answer, open a hint or flip a card for the student.
- **Visual page editor:** edit and annotate *any* web page. When you present a tab in Meet, the viewers can annotate it from the screen share, and the changes reach the presenter's page.
- **PDF collaboration:** form filling, text highlights and annotations shared live (EmbedPDF).

### Meeting tools
- **Polls:** 2 to 10 options and one vote per person, which can be changed until the poll closes. The creator sees the results and who voted.
- **Q&A:** anyone can ask, upvote, and mark a question as answered. Questions can be sorted by popular or recent.
- **Recording:** records the screen and everyone's audio, or one separate audio file per speaker taken from Meet's own decoder. Files are stored locally (OPFS).
- **Live transcription:** Whisper runs **inside the browser on WebGPU**. The model is downloaded once, and after that no audio leaves the computer. Each line is labelled with the speaker's name taken from Meet's tiles.
- **Captions:** captions from that transcription, drawn in Meet's own caption style (size and colour are read from Meet's settings).

### Privacy and security
- **End-to-end encryption for the call:** audio (Opus), camera and screen-share frames are encrypted with `RTCRtpScriptTransform` before they reach Google's servers. Meet's chat is encrypted with the same keys.
- Keys are exchanged with **ECDH P-256** and messages are sealed with **AES-GCM**. A **6-digit safety code** lets everyone check that nobody swapped a key. Keys rotate when someone leaves.
- **Automatic negotiation:** encryption turns on when everyone in the call has the extension. It turns off in about 1.5 s for everyone, with a visible warning, when someone without the extension joins.
- Everything that goes through the rooms server is always end-to-end encrypted. The server only relays sealed envelopes.

### Native integration with Meet
- **Window system:** windows dock in Meet's right side panel, its left panel, a floating window, or a full-stage mode. Meet's own layout engine recalculates the video grid, and in the real call the tile geometry matched Meet's own layout to the pixel.
- **One selector map** (`meet-map.js`) holds every place where the extension depends on Meet's DOM. A built-in **compatibility check** reports in the popup when Meet changes its interface.
- **Material 3 look** in dark and light themes, with Meet's own icon font and motion curves.

### AI assistant
- Sign in with your own ChatGPT account (OAuth), so there is no shared API key.
- A **LangGraph** agent that runs in the browser. It can read Canvas pages and the call transcript, and **proposes Canvas edits that the user confirms** before they are shared.

## Architecture

```mermaid
flowchart LR
  subgraph P["Chrome · each participant"]
    CS["Content scripts on meet.google.com<br/>window system · Meet map · E2EE transforms"]
    CV["Canvas (extension iframe)<br/>React · TipTap · Excalidraw · EmbedPDF · Yjs"]
    TR["Transcription engine<br/>Whisper · ONNX Runtime · WebGPU worker"]
    AI["Assistant<br/>LangGraph"]
  end
  CS <--> CV
  CS -- "decoded audio" --> TR
  CV <-- "encrypted envelopes · WebSocket" --> RS["Rooms server<br/>Cloudflare Worker + Durable Object (SQLite)"]
  RS <--> OT["Other participants"]
  AI -- "user's own account" --> OA["OpenAI"]
  CS -. "encrypted RTP frames" .-> GM["Google Meet servers"]
```

## Tech stack

| Area | Technologies |
|---|---|
| Extension | Chrome Manifest V3, vanilla JavaScript, Shadow DOM, Web Animations API, `chrome.sidePanel` |
| Canvas | React 19, Vite, TipTap 3, Excalidraw, EmbedPDF, KaTeX, Yjs (CRDT) |
| Realtime backend | Cloudflare Workers, Durable Objects (SQLite), WebSockets |
| Media | WebRTC encoded transforms (`RTCRtpScriptTransform`), Web Audio, Mediabunny, OPFS |
| Speech | transformers.js, ONNX Runtime Web, Whisper (large-v3-turbo / small / base) on WebGPU |
| Security | WebCrypto: ECDH P-256, HKDF, AES-GCM |
| AI | LangGraph, LangChain, OpenAI (user's own account) |
| Testing | Node test scripts, Playwright over Chrome DevTools Protocol, run against both a Meet fixture and the **real** Meet call |

## Numbers

- **41 versions** in about three weeks (November 8 to 27, 2026), from a 12 KB prototype to a full collaboration suite.
- **About 25,000 lines** of hand-written JavaScript in the extension, the Canvas and the server (not counting bundled libraries).
- The extension itself has **no build step**: Chrome loads the files as they are. Only the Canvas app is bundled.

See the full history in the [changelog](CHANGELOG.md).

## Install

**[Add Meet Enhancer from the Chrome Web Store](https://chromewebstore.google.com/detail/aklaelleoebgecnnalfceckleaboohna)**, then join a Google Meet call. The Canvas entry appears in Meet's toolbar.

Requires Chrome or Chromium 116 or later.

### From a release build

Every version, including the newest pre-release, is on the [Releases](https://github.com/jgmen/meet-enhancer/releases) page:

1. Download `meet-enhancer-x.y.z.zip` and extract it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the extracted folder.

### From the source

The extension's own files load as they are. Only the Canvas is compiled, into `extension/canvas/`:

```sh
npm ci --prefix canvas-clone
npm --prefix canvas-clone run build:extension
```

Then load the [extension/](extension/) folder with **Load unpacked**, as above.

### Releases

Publishing a release on GitHub with a tag such as `v0.41.0` (matching the version in `extension/manifest.json`) runs the [release workflow](.github/workflows/release.yml): it builds the Canvas, packages the extension and attaches the zip to the release.

## Repository layout

| Folder | What's inside |
|---|---|
| [extension/](extension/) | The Chrome extension (Manifest V3); Chrome loads it as it is once the Canvas is built |
| [canvas-clone/](canvas-clone/) | The Canvas app (React + Vite), built into `extension/canvas/` |
| [server/](server/) | The rooms server: Cloudflare Worker + Durable Object |
| [tests/](tests/) | Browser tests against a Meet fixture and the real Meet call |
| [scripts/](scripts/) | Packaging for the Chrome Web Store |
| [.github/workflows/](.github/workflows/) | Builds and attaches the extension zip to each release |
| [docs/](docs/) | The project website (GitHub Pages) |

## Privacy

There is no telemetry and no advertising, and user data is never sold. Canvas pages, recordings and transcripts stay on your computer. Anything shared with the other participants is end-to-end encrypted. Read the full [privacy policy](https://jgmen.github.io/meet-enhancer/privacy/).


## License

The source code is public so anyone can read it, learn from it and check what the extension does. It is **source-available, not open source**: it is licensed under the [PolyForm Noncommercial License 1.0.0](LICENSE).

- ✅ Personal use, study, research, and use by schools, charities and other noncommercial organizations, including modified versions.
- ❌ Any commercial use, such as selling it, republishing it as a paid product or using it to run a business, without written permission.

For commercial licensing, contact [@jgmen](https://github.com/jgmen).

---

<sub>Meet Enhancer is an independent project and is not affiliated with, endorsed by or sponsored by Google. Google Meet is a trademark of Google LLC.</sub>
