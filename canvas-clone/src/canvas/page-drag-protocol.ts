// What a Canvas page drag carries (see page-drag.ts). Kept apart so the assistant bundle doesn't
// pull in the editor or the shared document.

/** MIME type of a Canvas page drag (JSON {@link PageDragInfo}). */
export const PAGE_DRAG_TYPE = 'application/x-meet-canvas-page'
/** chrome.runtime message asking the Canvas that started a drag for the page's file. */
export const PAGE_REQUEST = 'canvas-page-request'

export interface PageDragInfo { token: string; kind: 'text' | 'whiteboard' | 'pdf'; name: string; text?: string }
/** The answer for a whiteboard (PNG) or PDF page. */
export type PagePayload = { ok: true; name: string; mime: string; dataUrl: string } | { ok: false; error: string }
