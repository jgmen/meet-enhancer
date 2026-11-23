// Entry embedded in Google Meet: the extension loads canvas/meet.html?meeting=<code> in an
// iframe inside a MeetUI window. The canvas is a shared Yjs document, saved per meeting in the
// extension's storage and synced with the other participants' canvases through the meeting room.
// Excalidraw fetches its fonts at runtime; serve them from the extension instead of its CDN.
// The path must be absolute: a relative one is resolved against the extension root.
;(window as unknown as { EXCALIDRAW_ASSET_PATH: string }).EXCALIDRAW_ASSET_PATH = new URL('./', location.href).href
import { StrictMode, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ErrorBoundary } from './canvas/ErrorBoundary'
import * as Y from 'yjs'
import './index.css'
import { LessonCanvas, type CanvasPage } from './canvas'
import { CanvasCollab } from './canvas/collab'
import { buildExtensions } from './canvas/extensions'
import { connectRoomChannel } from './sync/room-channel'
import { syncDoc } from './sync/provider'
import { Presence, colorFor } from './sync/presence'
import { syncAwareness } from './sync/awareness'
import { followPages } from './sync/follow'
import { StudyLive } from './sync/study-live'
import type { Awareness } from 'y-protocols/awareness'

type StorageArea = { get(key: string): Promise<Record<string, unknown>>; set(items: Record<string, unknown>): Promise<void> }
type StorageEvents = { onChanged: { addListener(fn: (changes: Record<string, { newValue?: unknown }>, area: string) => void): void; removeListener(fn: unknown): void } }
const storage = (globalThis as { chrome?: { storage?: { local?: StorageArea } & StorageEvents } }).chrome?.storage
const area = storage?.local
const ACCOUNT_KEY = 'meetAccountName' // Google account name (meet-identity.js); only until this tab's own name arrives
const FOLLOW_KEY = 'meetFollowCanvas' // settings popup: follow what others open in the Canvas (default on)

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
  // A canvas holding PDFs is large: write it once edits pause rather than every 400 ms.
  let large = false
  const save = () => {
    clearTimeout(timer); timer = 0
    const state = Y.encodeStateAsUpdate(collab.doc)
    large = state.length > 2 * 1024 * 1024
    let binary = ''
    for (let i = 0; i < state.length; i += 0x8000) binary += String.fromCharCode(...state.subarray(i, i + 0x8000))
    write({ [DOC_KEY]: btoa(binary), [PAGES_KEY]: collab.snapshot() })
  }
  let firstPending = 0
  const later = () => {
    if (!large) { if (!timer) timer = window.setTimeout(save, 400); return }
    // Debounced, but never more than 10 s behind.
    const now = Date.now()
    if (!timer) firstPending = now
    clearTimeout(timer)
    timer = window.setTimeout(save, now - firstPending > 10000 ? 0 : 1500)
  }
  collab.doc.on('update', later)
  // Flush the last edit when the iframe goes away.
  const flush = () => { if (timer) save() }
  window.addEventListener('pagehide', flush)
  return () => { flush(); collab.doc.off('update', later); window.removeEventListener('pagehide', flush) }
}

function MeetCanvas() {
  const [collab, setCollab] = useState<CanvasCollab | null>(null)
  const [presence, setPresence] = useState<Presence | undefined>(undefined)
  const [awareness, setAwareness] = useState<Awareness | undefined>(undefined)
  const [live, setLive] = useState<StudyLive | undefined>(undefined)
  const [me, setMe] = useState<{ id: string | null; name: string }>({ id: null, name: '' })
  // Active page, controlled here so it can follow another participant's (sync/follow.ts).
  const [active, setActive] = useState<string | undefined>(undefined)
  const activeRef = useRef<string | undefined>(undefined)
  activeRef.current = active
  const pagesFollow = useRef<ReturnType<typeof followPages> | null>(null)
  // Page of the PDF this participant is on, and a request to show one (following someone).
  const pdfSpot = useRef<{ page: string; spot: number } | null>(null)
  const [pdfRequest, setPdfRequest] = useState<{ page: string; spot: number; seq: number } | null>(null)
  useEffect(() => {
    let alive = true, cleanup = () => {}
    // The follow setting decides whether study sessions others start are joined at once.
    void Promise.all([load(), read(FOLLOW_KEY)]).then(([c, followSetting]) => {
      if (!alive) return
      const stopSaving = persist(c)
      const channel = connectRoomChannel('canvas')
      const sync = channel ? syncDoc(c.doc, channel) : null
      const live = channel ? new Presence(channel) : undefined
      const following = channel ? followPages(channel, {
        // Before any change, LessonCanvas shows the last page.
        current: () => {
          const page = activeRef.current ?? c.pages().at(-1)?.id
          if (!page) return null
          return { page, spot: pdfSpot.current?.page === page ? pdfSpot.current.spot : undefined }
        },
        show: (page, spot) => {
          setActive(page)
          if (spot !== undefined) setPdfRequest((r) => ({ page, spot, seq: (r?.seq ?? 0) + 1 }))
        },
      }) : null
      pagesFollow.current = following
      const carets = channel ? syncAwareness(c.doc, channel) : null
      // Live study sessions; studying or watching one stops following someone's pages.
      const study = channel ? new StudyLive(channel) : undefined
      const offStudy = study?.subscribe(() => { const s = study.getSnapshot(); if (s.own || s.watching) following?.unfollow() })
      const setFollow = (value: unknown) => { if (study) study.autoJoin = value !== false }
      setFollow(followSetting)
      // This participant's id (room-assigned) sets its color; the name is the one Meet shows for this tab
      // (room-bridge "names"). The stored account name is shared by every tab, so it is only a fallback.
      let tabName = ''
      const offSelf = channel?.on((event) => {
        if (event.type === 'state' && event.self) setMe((m) => (m.id === event.self ? m : { ...m, id: event.self }))
        else if (event.type === 'names' && typeof event.self === 'string' && event.self.trim()) { tabName = event.self.trim(); setName(tabName) }
      })
      const setName = (value: unknown) => {
        const name = tabName || (typeof value === 'string' ? value.trim() : '')
        if (live) live.name = name
        study?.setName(name)
        setMe((m) => ({ ...m, name }))
      }
      void read(ACCOUNT_KEY).then(setName)
      const onStorage = (changes: Record<string, { newValue?: unknown }>, where: string) => {
        if (where !== 'local') return
        if (ACCOUNT_KEY in changes) setName(changes[ACCOUNT_KEY].newValue)
        if (FOLLOW_KEY in changes) setFollow(changes[FOLLOW_KEY].newValue)
      }
      storage?.onChanged.addListener(onStorage)
      cleanup = () => { storage?.onChanged.removeListener(onStorage); offSelf?.(); offStudy?.(); study?.destroy(); following?.destroy(); carets?.destroy(); live?.destroy(); sync?.destroy(); channel?.close(); stopSaving() }
      setPresence(live)
      setAwareness(carets?.awareness)
      setLive(study)
      ;(window as unknown as { __canvasCollab?: CanvasCollab }).__canvasCollab = c // for tests and debugging
      setCollab(c)
    })
    return () => { alive = false; cleanup() }
  }, [])
  if (!collab) return null
  const caretUser = {
    name: me.name.trim() || (me.id ? `Participant ${me.id.slice(0, 4)}` : 'Participant'),
    color: me.id ? colorFor(me.id).stroke : '#4285f4',
  }
  return <LessonCanvas collab={collab} presence={presence} awareness={awareness} live={live} caretUser={caretUser} placeholder={PLACEHOLDER}
    activePageId={active} onActivePageChange={(id) => { setActive(id); pagesFollow.current?.moved(id) }}
    pdfRequest={pdfRequest}
    onPdfPageChange={(page, spot, byUser) => {
      pdfSpot.current = { page, spot }
      if (byUser) pagesFollow.current?.moved(page, spot)
      else pagesFollow.current?.announce(page, spot)
    }} />
}

createRoot(document.getElementById('root')!).render(<StrictMode><ErrorBoundary label="Canvas"><MeetCanvas /></ErrorBoundary></StrictMode>)
