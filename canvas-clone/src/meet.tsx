// Entry embedded in Google Meet: the extension loads canvas/meet.html?meeting=<code> in an
// iframe inside a MeetUI window. The canvas is a shared Yjs document, saved per meeting in the
// extension's storage and synced with the other participants' canvases through the meeting room.
// Excalidraw fetches its fonts at runtime; serve them from the extension instead of its CDN.
// The path must be absolute: a relative one is resolved against the extension root.
;(window as unknown as { EXCALIDRAW_ASSET_PATH: string }).EXCALIDRAW_ASSET_PATH = new URL('./', location.href).href
import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import * as Y from 'yjs'
import './index.css'
import { LessonCanvas, type CanvasPage } from './canvas'
import { CanvasCollab } from './canvas/collab'
import { buildExtensions } from './canvas/extensions'
import { connectRoomChannel } from './sync/room-channel'
import { syncDoc } from './sync/provider'

type StorageArea = { get(key: string): Promise<Record<string, unknown>>; set(items: Record<string, unknown>): Promise<void> }
const area = (globalThis as { chrome?: { storage?: { local?: StorageArea } } }).chrome?.storage?.local

const meeting = new URLSearchParams(location.search).get('meeting') || 'default'
const PAGES_KEY = `canvas:${meeting}`    // plain JSON pages: format up to 0.18, kept as a readable backup
const DOC_KEY = `canvas-doc:${meeting}`  // Yjs document state (base64)
const PLACEHOLDER = 'Take notes for this meeting\n\nAdd lists, tables, images or formulas. Pages are shared with the participants connected to this meeting.'

async function read(key: string): Promise<unknown> {
  try {
    if (area) return (await area.get(key))[key]
    const raw = localStorage.getItem(key)
    return raw ? JSON.parse(raw) : undefined
  } catch { return undefined }
}
function write(items: Record<string, unknown>) {
  try {
    if (area) void area.set(items)
    else for (const [k, v] of Object.entries(items)) localStorage.setItem(k, JSON.stringify(v))
  } catch { /* storage unavailable: keep editing in memory */ }
}

async function load(): Promise<CanvasCollab> {
  const collab = new CanvasCollab()
  const state = await read(DOC_KEY)
  if (typeof state === 'string') {
    try { Y.applyUpdate(collab.doc, Uint8Array.from(atob(state), (c) => c.charCodeAt(0)), 'storage'); return collab } catch { /* fall back to the JSON pages */ }
  }
  // Versions before 0.18 kept pages in localStorage.
  let pages = (await read(PAGES_KEY)) as CanvasPage[] | undefined
  if (!pages && area) { try { const raw = localStorage.getItem(PAGES_KEY); pages = raw ? JSON.parse(raw) : undefined } catch { /* none */ } }
  if (Array.isArray(pages) && pages.length) collab.importPages(pages, buildExtensions({ placeholder: '', onEditMath: () => {} }))
  return collab
}

function persist(collab: CanvasCollab) {
  let timer = 0
  const save = () => {
    clearTimeout(timer); timer = 0
    const state = Y.encodeStateAsUpdate(collab.doc)
    let binary = ''
    for (let i = 0; i < state.length; i += 0x8000) binary += String.fromCharCode(...state.subarray(i, i + 0x8000))
    write({ [DOC_KEY]: btoa(binary), [PAGES_KEY]: collab.snapshot() })
  }
  const later = () => { if (!timer) timer = window.setTimeout(save, 400) }
  collab.doc.on('update', later)
  // Flush the last edit when the iframe goes away.
  const flush = () => { if (timer) save() }
  window.addEventListener('pagehide', flush)
  return () => { flush(); collab.doc.off('update', later); window.removeEventListener('pagehide', flush) }
}

function MeetCanvas() {
  const [collab, setCollab] = useState<CanvasCollab | null>(null)
  useEffect(() => {
    let alive = true, cleanup = () => {}
    void load().then((c) => {
      if (!alive) return
      const stopSaving = persist(c)
      const channel = connectRoomChannel('canvas')
      const sync = channel ? syncDoc(c.doc, channel) : null
      cleanup = () => { sync?.destroy(); channel?.close(); stopSaving() }
      ;(window as unknown as { __canvasCollab?: CanvasCollab }).__canvasCollab = c // for tests and debugging
      setCollab(c)
    })
    return () => { alive = false; cleanup() }
  }, [])
  if (!collab) return null
  return <LessonCanvas collab={collab} placeholder={PLACEHOLDER} />
}

createRoot(document.getElementById('root')!).render(<StrictMode><MeetCanvas /></StrictMode>)
