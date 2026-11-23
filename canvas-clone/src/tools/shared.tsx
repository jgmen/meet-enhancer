// What the Meeting tools pages (Polls, Q&A) share: a Yjs document per meeting, saved in the
// extension's storage and synced over a room channel; this browser's voter key; the Google account
// name; Meet's language; Material Symbols outlined glyphs (the icons of Meet's Google Symbols font).
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import * as Y from 'yjs'
import { connectRoomChannel, type RoomChannel } from '../sync/room-channel'
import { syncDoc, type SyncStatus } from '../sync/provider'
import add from '@material-symbols/svg-400/outlined/add.svg?raw'
import check from '@material-symbols/svg-400/outlined/check.svg?raw'
import close from '@material-symbols/svg-400/outlined/close.svg?raw'
import del from '@material-symbols/svg-400/outlined/delete.svg?raw'
import info from '@material-symbols/svg-400/outlined/info.svg?raw'
import poll from '@material-symbols/svg-400/outlined/insert_chart.svg?raw'
import question from '@material-symbols/svg-400/outlined/contact_support.svg?raw'
import thumbUp from '@material-symbols/svg-400/outlined/thumb_up.svg?raw'
import thumbUpFill from '@material-symbols/svg-400/outlined/thumb_up-fill.svg?raw'
import checkCircle from '@material-symbols/svg-400/outlined/check_circle.svg?raw'

type StorageArea = { get(key: string): Promise<Record<string, unknown>>; set(items: Record<string, unknown>): Promise<void> }
type StorageEvents = { onChanged: { addListener(fn: (changes: Record<string, { newValue?: unknown }>, area: string) => void): void; removeListener(fn: unknown): void } }
const storage = (globalThis as { chrome?: { storage?: { local?: StorageArea } & StorageEvents } }).chrome?.storage
const area = storage?.local
const ACCOUNT_KEY = 'meetAccountName' // Google account name (meet-identity.js); only until this tab's own name arrives
const VOTER_KEY = 'pollsVoterId'      // this browser's key: one vote per person (polls, Q&A upvotes)

export type Voter = { key: string; name: string }
export type Lang = 'pt' | 'en'

const params = new URLSearchParams(location.search)
export const meeting = params.get('meeting') || 'default'
/** Meet's language, passed by the extension (pt or en). */
export const lang: Lang = params.get('lang') === 'pt' ? 'pt' : 'en'
document.documentElement.lang = lang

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
  } catch { /* storage unavailable: keep it in memory */ }
}

async function voterKey(): Promise<string> {
  const saved = await read(VOTER_KEY)
  if (typeof saved === 'string' && /^[\w-]{8,64}$/.test(saved)) return saved
  const key = crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36)
  write({ [VOTER_KEY]: key })
  return key
}

async function loadDoc(key: string): Promise<Y.Doc> {
  const doc = new Y.Doc()
  const state = await read(key)
  if (typeof state === 'string') {
    try { Y.applyUpdate(doc, Uint8Array.from(atob(state), (c) => c.charCodeAt(0)), 'storage') } catch { /* start empty */ }
  }
  return doc
}

function persistDoc(doc: Y.Doc, key: string) {
  let timer = 0
  const save = () => {
    clearTimeout(timer); timer = 0
    const state = Y.encodeStateAsUpdate(doc)
    let binary = ''
    for (let i = 0; i < state.length; i += 0x8000) binary += String.fromCharCode(...state.subarray(i, i + 0x8000))
    write({ [key]: btoa(binary) })
  }
  const later = () => { if (!timer) timer = window.setTimeout(save, 400) }
  doc.on('update', later)
  const flush = () => { if (timer) save() }
  window.addEventListener('pagehide', flush)
  return () => { flush(); doc.off('update', later); window.removeEventListener('pagehide', flush) }
}

export type ToolSession = { doc: Y.Doc; me: Voter; status: SyncStatus | null; channel: RoomChannel | null }

/**
 * The shared document of a tool for this meeting (saved as `<prefix>-doc:<meeting>`, synced over the
 * room channel `channelName`), with this person's voter key and name. Null while loading.
 */
export function useToolSession(channelName: string, prefix: string): ToolSession | null {
  const [doc, setDoc] = useState<Y.Doc | null>(null)
  const [channel, setChannel] = useState<RoomChannel | null>(null)
  const [status, setStatus] = useState<SyncStatus | null>(null)
  const [me, setMe] = useState<Voter>({ key: '', name: '' })
  useEffect(() => {
    let alive = true, cleanup = () => {}
    void Promise.all([loadDoc(`${prefix}-doc:${meeting}`), voterKey(), read(ACCOUNT_KEY)]).then(([d, key, name]) => {
      if (!alive) return
      const stopSaving = persistDoc(d, `${prefix}-doc:${meeting}`)
      const room = connectRoomChannel(channelName)
      const sync = room ? syncDoc(d, room, setStatus) : null
      // The name Meet shows for this tab (room-bridge "names") wins over the account name every tab shares.
      let tabName = ''
      const setName = (value: unknown) => setMe((v) => ({ ...v, name: tabName || (typeof value === 'string' ? value.trim() : '') }))
      setMe({ key, name: '' })
      setName(name)
      const offNames = room?.on((event) => {
        if (event.type === 'names' && typeof event.self === 'string' && event.self.trim()) { tabName = event.self.trim(); setName(tabName) }
      })
      const onStorage = (changes: Record<string, { newValue?: unknown }>, where: string) => {
        if (where === 'local' && ACCOUNT_KEY in changes) setName(changes[ACCOUNT_KEY].newValue)
      }
      storage?.onChanged.addListener(onStorage)
      cleanup = () => { storage?.onChanged.removeListener(onStorage); offNames?.(); sync?.destroy(); room?.close(); stopSaving() }
      setChannel(room)
      setDoc(d)
    })
    return () => { alive = false; cleanup() }
  }, [channelName, prefix])
  if (!doc || !me.key) return null
  return { doc, me, status: channel ? status : null, channel }
}

/** Re-renders whenever the document changes (local or remote). */
export function useDocVersion(doc: Y.Doc) {
  const version = useRef(0)
  const subscribe = useCallback((fn: () => void) => {
    const onUpdate = () => { version.current++; fn() }
    doc.on('update', onUpdate)
    return () => doc.off('update', onUpdate)
  }, [doc])
  return useSyncExternalStore(subscribe, () => version.current)
}

const GLYPHS = { add, check, close, delete: del, info, poll, question, thumbUp, thumbUpFill, checkCircle }
export type GlyphName = keyof typeof GLYPHS
export function Glyph({ name, size = 24 }: { name: GlyphName; size?: number }) {
  return <span className="lc-icon pl-symbol" style={{ width: size, height: size }} aria-hidden="true" dangerouslySetInnerHTML={{ __html: GLYPHS[name] }} />
}

/** Material outlined text field: the label sits in a notch of the border. */
export function Outlined({ label, children }: { label: string; children: ReactNode }) {
  return <fieldset className="pl-outlined"><legend>{label}</legend>{children}</fieldset>
}

/** Meet's intro line and the "not connected" note. */
export function ToolIntro({ text, offline }: { text: string; offline: string | null }) {
  return <>
    <p className="pl-intro">{text}</p>
    {offline && <p className="pl-note" role="status"><Glyph name="info" size={20} />{offline}</p>}
  </>
}
