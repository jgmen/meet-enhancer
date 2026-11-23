// Live cursors: where each participant points on a whiteboard. Ephemeral (never stored in the
// document), sent over the room channel next to document updates:
//   { t:'p', s: { page, x, y, tool, button, selected, name } | null }
// The sender is identified by the room (participant id), never by the message.
import type { RoomChannel } from './room-channel'

export interface PresenceState {
  page: string
  x: number
  y: number
  tool: 'pointer' | 'laser'
  button: 'up' | 'down'
  selected: string[]
}
export interface PeerPresence extends PresenceState { id: string; name: string; color: { background: string; stroke: string } }

const SEND_MS = 66          // ~15 updates/s, well under the room's rate limit with doc updates
const STALE_MS = 30000      // forget a cursor nobody moved for this long
const MAX_NAME = 40
const MAX_SELECTED = 50
const COLORS = ['#e8710a', '#1e8e3e', '#a142f4', '#d93025', '#12b5cb', '#f538a0', '#f9ab00', '#4285f4']

/** A participant's color, the same on every screen (cursors and text carets). */
export const colorFor = (id: string) => {
  let h = 0
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0
  const stroke = COLORS[h % COLORS.length]
  return { background: stroke, stroke }
}

export class Presence {
  private peers = new Map<string, PeerPresence & { at: number }>()
  private listeners = new Set<(peers: PeerPresence[]) => void>()
  private pending: PresenceState | null | undefined = undefined
  private timer = 0
  private sweep: number
  private off: () => void
  /** Names as Meet shows them, by participant id (room-bridge "names"); they win over what a peer announces. */
  private known: Record<string, string> = {}
  name = ''

  constructor(private channel: RoomChannel) {
    this.off = channel.on((event) => {
      if (event.type === 'message') this.receive(event.from, event.body)
      else if (event.type === 'peer-left') { if (this.peers.delete(event.peer)) this.emit() }
      else if (event.type === 'state' && !event.connected && this.peers.size) { this.peers.clear(); this.emit() }
      else if (event.type === 'names') this.rename(event.names)
    })
    this.sweep = window.setInterval(() => {
      const now = Date.now()
      let changed = false
      for (const [id, p] of this.peers) if (now - p.at > STALE_MS) { this.peers.delete(id); changed = true }
      if (changed) this.emit()
    }, 5000)
  }

  /** Where this participant points now; null when not on a whiteboard. Throttled. */
  update(state: PresenceState | null) {
    this.pending = state
    if (!this.timer) this.timer = window.setTimeout(() => this.flush(), SEND_MS)
  }

  private flush() {
    this.timer = 0
    if (this.pending === undefined) return
    const s = this.pending
    this.pending = undefined
    this.channel.send({ t: 'p', s: s && { ...s, x: Math.round(s.x * 10) / 10, y: Math.round(s.y * 10) / 10, selected: s.selected.slice(0, MAX_SELECTED), name: this.name.slice(0, MAX_NAME) } })
  }

  subscribe(fn: (peers: PeerPresence[]) => void) {
    this.listeners.add(fn)
    fn(this.list())
    return () => { this.listeners.delete(fn) }
  }

  private rename(names: Record<string, string>) {
    this.known = names && typeof names === 'object' ? names : {}
    let changed = false
    for (const [id, p] of this.peers) {
      const name = this.nameOf(id)
      if (name && name !== p.name) { this.peers.set(id, { ...p, name }); changed = true }
    }
    if (changed) this.emit()
  }

  private nameOf(id: string) {
    const name = this.known[id]
    return typeof name === 'string' ? name.trim().slice(0, MAX_NAME) : ''
  }

  private list() { return [...this.peers.values()] }
  private emit() { const list = this.list(); for (const fn of [...this.listeners]) fn(list) }

  // Remote input: everything is checked; a bad message is ignored.
  private receive(from: string, body: unknown) {
    const m = body as { t?: unknown; s?: Record<string, unknown> | null }
    if (!m || m.t !== 'p') return
    if (m.s === null) { if (this.peers.delete(from)) this.emit(); return }
    const s = m.s
    if (!s || typeof s.page !== 'string' || s.page.length > 100 || !Number.isFinite(s.x) || !Number.isFinite(s.y)) return
    const name = this.nameOf(from) || (typeof s.name === 'string' && s.name.trim() ? s.name.trim().slice(0, MAX_NAME) : `Participant ${from.slice(0, 4)}`)
    this.peers.set(from, {
      id: from, name, color: colorFor(from), at: Date.now(),
      page: s.page, x: s.x as number, y: s.y as number,
      tool: s.tool === 'laser' ? 'laser' : 'pointer',
      button: s.button === 'down' ? 'down' : 'up',
      selected: Array.isArray(s.selected) ? s.selected.filter((id): id is string => typeof id === 'string' && id.length <= 100).slice(0, MAX_SELECTED) : [],
    })
    this.emit()
  }

  destroy() {
    clearTimeout(this.timer); clearInterval(this.sweep); this.off()
    this.channel.send({ t: 'p', s: null })
    this.listeners.clear(); this.peers.clear()
  }
}
