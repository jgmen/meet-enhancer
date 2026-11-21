// Dragging a page thumbnail out of the Canvas (e.g. into the private assistant, another iframe of
// the same extension in the Meet tab). The drag carries a small descriptor; a text page also
// carries its text. Images and PDFs are too large or too slow to build inside `dragstart`, so the
// receiver asks for them by token over chrome.runtime and the Canvas that started the drag answers.
import { generateText, type AnyExtension } from '@tiptap/core'
import type { JSONContent } from '@tiptap/react'
import { bytesToBase64, type CanvasCollab } from './collab'
import type { CanvasPage, WhiteboardScene } from './types'
import { PAGE_DRAG_TYPE, PAGE_REQUEST, type PageDragInfo, type PagePayload } from './page-drag-protocol'

type Runtime = { onMessage: { addListener(fn: Listener): void; removeListener(fn: Listener): void } }
type Listener = (message: { type?: string; token?: string }, sender: unknown, respond: (r: PagePayload) => void) => boolean | void
const runtime = (globalThis as { chrome?: { runtime?: Runtime } }).chrome?.runtime

export function pageText(content: JSONContent | null | undefined, extensions: AnyExtension[]) {
  if (!content) return ''
  try { return generateText(content, extensions, { blockSeparator: '\n\n' }).replace(/\n{3,}/g, '\n\n').trim() } catch { return '' }
}

const blobToDataUrl = (blob: Blob) => new Promise<string>((res, rej) => {
  const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(blob)
})

export async function whiteboardPng(scene: WhiteboardScene | null | undefined): Promise<string | null> {
  const elements = (scene?.elements ?? []).filter((e) => !(e as { isDeleted?: boolean }).isDeleted)
  if (!elements.length) return null
  const { exportToBlob } = await import('@excalidraw/excalidraw')
  // White background: a transparent board would reach the model as black-on-nothing.
  const blob = await exportToBlob({
    elements: elements as never,
    files: (scene?.files ?? {}) as never,
    appState: { exportBackground: true, viewBackgroundColor: '#ffffff', exportWithDarkMode: false },
    mimeType: 'image/png',
    exportPadding: 24,
    maxWidthOrHeight: 2048,
  })
  return blobToDataUrl(blob)
}

async function payload(page: CanvasPage, collab: CanvasCollab | undefined, name: string): Promise<PagePayload> {
  if (page.kind === 'whiteboard') {
    const scene = collab ? collab.snapshot().find((p) => p.id === page.id)?.scene : page.scene
    const dataUrl = await whiteboardPng(scene)
    return dataUrl ? { ok: true, name: `${name}.png`, mime: 'image/png', dataUrl } : { ok: false, error: 'This whiteboard is empty.' }
  }
  if (page.kind === 'pdf') {
    const data = page.pdf?.data
    const b64 = data instanceof Uint8Array ? (data.length ? bytesToBase64(data) : '') : data ?? ''
    if (!b64) return { ok: false, error: 'This PDF hasn’t finished loading yet.' }
    const file = /\.pdf$/i.test(name) ? name : `${name}.pdf`
    return { ok: true, name: file, mime: 'application/pdf', dataUrl: b64.startsWith('data:') ? b64 : `data:application/pdf;base64,${b64}` }
  }
  return { ok: false, error: 'Text pages are dropped as text.' }
}

// Pages offered by drags of this Canvas, by token (kept a minute: a drop comes right after).
const offered = new Map<string, { page: CanvasPage; collab?: CanvasCollab; name: string }>()
let listening = false
function listen() {
  if (listening || !runtime) return
  listening = true
  runtime.onMessage.addListener((message, _sender, respond) => {
    if (message?.type !== PAGE_REQUEST || typeof message.token !== 'string') return
    const entry = offered.get(message.token)
    if (!entry) return // another Canvas (tab) started this drag
    payload(entry.page, entry.collab, entry.name)
      .catch(() => ({ ok: false as const, error: 'This page could not be exported.' }))
      .then(respond)
    return true
  })
}

/** Fills a drag of `page` (page number `index` + 1). */
export function startPageDrag(event: DragEvent, page: CanvasPage, index: number, extensions: AnyExtension[], collab?: CanvasCollab) {
  const dt = event.dataTransfer
  if (!dt) return
  listen()
  const kind = page.kind === 'whiteboard' || page.kind === 'pdf' ? page.kind : 'text'
  const name = kind === 'pdf' ? (page.pdf?.name || `Page ${index + 1}`) : kind === 'whiteboard' ? `Whiteboard (page ${index + 1})` : `Page ${index + 1}`
  const token = crypto.randomUUID?.() ?? Math.random().toString(36).slice(2)
  const info: PageDragInfo = { token, kind, name }
  // Not the thumbnail's link (#page-n): only what the page holds.
  dt.clearData()
  if (kind === 'text') {
    info.text = pageText(page.content, extensions)
    dt.setData('text/plain', info.text)
  } else {
    // Chrome doesn't start a drag that only carries a custom type: the page name goes along.
    dt.setData('text/plain', name)
    offered.set(token, { page, collab, name })
    setTimeout(() => offered.delete(token), 60_000)
  }
  dt.setData(PAGE_DRAG_TYPE, JSON.stringify(info))
  dt.effectAllowed = 'copy'
}
