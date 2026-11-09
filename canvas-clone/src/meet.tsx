// Entry embedded in Google Meet: the extension loads canvas/meet.html?meeting=<code> in an
// iframe inside a MeetUI window. Pages are saved per meeting in the extension's storage.
// Excalidraw fetches its fonts at runtime; serve them from the extension instead of its CDN.
// The path must be absolute: a relative one is resolved against the extension root.
;(window as unknown as { EXCALIDRAW_ASSET_PATH: string }).EXCALIDRAW_ASSET_PATH = new URL('./', location.href).href
import { StrictMode, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { LessonCanvas, type CanvasPage } from './canvas'

type StorageArea = { get(key: string): Promise<Record<string, unknown>>; set(items: Record<string, unknown>): Promise<void> }
const area = (globalThis as { chrome?: { storage?: { local?: StorageArea } } }).chrome?.storage?.local

const meeting = new URLSearchParams(location.search).get('meeting') || 'default'
const KEY = `canvas:${meeting}`

async function load(): Promise<CanvasPage[] | undefined> {
  try {
    const raw = localStorage.getItem(KEY)
    const local = raw ? (JSON.parse(raw) as CanvasPage[]) : undefined
    if (!area) return local
    const stored = (await area.get(KEY))[KEY] as CanvasPage[] | undefined
    // Versions before 0.18 saved to localStorage; move those pages into extension storage once.
    if (!stored && local) { await area.set({ [KEY]: local }); localStorage.removeItem(KEY) }
    return stored ?? local
  } catch { return undefined }
}
function save(pages: CanvasPage[]) {
  try {
    if (area) void area.set({ [KEY]: pages })
    else localStorage.setItem(KEY, JSON.stringify(pages))
  } catch { /* storage unavailable: keep editing in memory */ }
}

function MeetCanvas() {
  const [pages, setPages] = useState<CanvasPage[] | undefined | null>(null)
  const pending = useRef<CanvasPage[] | null>(null)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => { void load().then((p) => setPages(p)) }, [])
  useEffect(() => {
    // Writes are debounced; flush the last edit when the iframe goes away.
    const flush = () => { clearTimeout(timer.current); if (pending.current) save(pending.current); pending.current = null }
    window.addEventListener('pagehide', flush)
    return () => { window.removeEventListener('pagehide', flush); flush() }
  }, [])
  if (pages === null) return null
  return (
    <LessonCanvas
      defaultPages={pages}
      placeholder={'Take notes for this meeting\n\nAdd lists, tables, images or formulas. Everything is saved on this device.'}
      onPagesChange={(next) => {
        pending.current = next
        clearTimeout(timer.current)
        timer.current = window.setTimeout(() => { save(next); pending.current = null }, 400)
      }}
    />
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><MeetCanvas /></StrictMode>)
