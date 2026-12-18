# Changelog

All dates are in 2026. Versions marked **release** or **pre-release** have a downloadable build on the [Releases](https://github.com/jgmen/meet-enhancer/releases) page. The others were development versions.

## 0.41.1: pre-release
*December 18*

- **Recording can start by itself.** A new settings section, **When a meeting starts**, off by default: as soon as someone else is in the call, record the audio with no click, or ask with one click to record with video.
- **Separated streams** without video starts right away, without Chrome's tab dialog.
- **Encryption stays on when someone shares their screen.** Meet counts a presentation as one more person, and for up to 3 s the extension could take it for someone without Meet Enhancer and turn encryption off for everyone. The presentation is now recognized by its tile.
- Encryption that was turned off because someone without the extension joined comes back by itself 2 s after everyone in the call has it again. Turned off by a person, it stays off.
- A Meet dialog open over the call no longer makes the others think that person left.
- **Separated streams** records one file per person, even when they share and stop sharing many times or Meet moves them to another stream. The sound of every shared screen goes to a single `Presentation` file.

## 0.41.0: pre-release
*November 24 to December 4*

- **End-to-end encryption** for the call's audio, camera, screen share and Meet's chat, built on WebRTC encoded transforms. The keys are exchanged through the room (ECDH P-256, HKDF, AES-GCM).
- Everything that goes through the rooms server (Canvas, whiteboards, PDFs, polls, Q&A, page edits, names) is always encrypted.
- Encryption turns on automatically when everyone in the call has the extension, and turns off for everyone when someone without it joins, with a visible warning.
- A 6-digit safety code in the new **Encryption** meeting tool and in the People panel.
- Encryption stays on while someone else presents.
- A new options page: General, Encryption, Canvas, Captions & transcription, Page editor, About.

## 0.40.0: release
*November 21 to 23* · the current Chrome Web Store version

- **Live transcription** with Whisper running locally on WebGPU, with each line labelled by speaker.
- **Captions** generated from that transcription, in Meet's own caption style.
- **Polls** and **Q&A** as native-looking Meeting tools.
- **Recording**: screen, mixed audio, or one audio file per speaker taken from Meet's own decoder.
- Live study mode: watch a participant study flashcards and quizzes in real time.
- Group access key and automatic reconnection for the rooms (after sleep, network loss, or a tab switch).
- Per-participant Vim mode in the Canvas editor. Markdown formatting in the assistant.

## 0.37.0: release
*November 19 to 20*

- **Visual page editor** for any web page, which can also be edited through Meet's screen share.
- Annotate a presented tab with one click, with viewer tools that match the editor.
- **PDF pages** on EmbedPDF: forms, highlights and annotations shared live.
- A consistent **light theme** across Meet and the extension.
- A new logo and new store images.
- A LangGraph assistant that proposes Canvas edits the user confirms. It also receives the active Canvas visuals and the change history.

## 0.36.0: release
*November 10*

- The left window docks in Meet's own left side panel, next to the chat (0.35.0).
- **Meet map**: a single file holds every selector the extension relies on, with change detection.
- Windows, the Canvas and the assistant use Meet's own Material 3 palette, panel style and icons.
- Safer resizing and no ghost panel. The server address was removed from the UI.

## 0.34.0: release
*November 9*

- The room status is shown inside Meet's People and Meeting details panels.
- A new icon, Chrome Web Store images, and a privacy policy.
- A settings popup in Material 3. Everyone in the room is equal (no host).

## 0.19.0 to 0.33.0
*November 8 to 9*

- **Realtime rooms** between extension instances: a Cloudflare Worker with Durable Objects (0.19.0).
- **Shared Canvas** with Yjs (0.20.0), ask-to-join with a 4-digit confirmation code (0.22.0), and live cursors (0.25.0).
- The whiteboard gets the Canvas look and toolbar (0.27.0). A single Canvas entry in Meet's toolbar opens it over the stage (0.28.0).
- When someone opens the Canvas it opens for everyone, and the others follow the opener's page (0.29.0).
- A private ChatGPT assistant on the user's own account (0.32.0).
- A Meet compatibility check: the popup reports when Meet changes its interface (0.33.0).

## 0.13.0 to 0.18.0
*November 8*

- The prototype panel became a reusable **window system**: docked right, docked left, floating, or full stage (0.13.0). It was extracted into the `MeetUI` module, and the interface was translated to English (0.15.0).
- Several windows at once, with lifecycle events (0.16.0).
- The first real content: a **Canvas** in Meet's style (0.17.0), then **Excalidraw** whiteboard pages (0.18.0).

## 0.1.0 to 0.12.x: prototype ("Painel de apoio")
*November 8*

The first prototype: a support panel inside the Meet call, used to learn how Meet's interface works.

- 0.1.0: Chrome's native side panel.
- 0.2.0 to 0.4.0: a panel inside the call, floating windows, edge snapping.
- 0.5.0 to 0.6.0: an expanded stage aligned with Meet's presentation layout.
- 0.7.0 to 0.9.0: the panel lives in Meet's own side drawer and reuses Meet's animation and layout engine. Tile geometry matched Meet's own layout to the pixel.
- 0.10.0 to 0.12.x: motion read from Meet's own CSS, a mirrored left sidebar, and continuous resizing.

The prototype builds are on the [Releases](https://github.com/jgmen/meet-enhancer/releases) page, in the v0.12.0 pre-release.
