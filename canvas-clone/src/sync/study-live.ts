// Live study sessions: when a participant opens flashcards or a quiz, the others watch that
// person study, item by item, and can help (open the hint, turn the card). Ephemeral: nothing
// is stored in the document. Over the room channel:
//   { t:'study', s: session | null }      the leader started (or re-announces) a session; null ends it
//   { t:'study-state', id, state, watchers } progress of the session `id` (after each change, and
//                                         every 15 s so a lost message or a crashed leader is noticed)
//   { t:'study-request' }                 ask for the sessions being led (on connect)
//   { t:'study-watch', id, on, name }     to the leader: someone starts / stops watching
//   { t:'study-help', id, hint?, flipped?, name }  to the leader: a watcher opens the hint or turns the card
// The leader is the only one that changes a session; watchers send requests. The sender is the
// room's participant id, never a field of the message. Everything received is checked.
import { useSyncExternalStore } from 'react'
import type { RoomChannel } from './room-channel'
import { isStudyBlock, type StudyBlock } from '../canvas/study-blocks'
import { MAX_RATINGS, initialStudyState, readStudyState, type StudyState } from '../canvas/study-state'

export interface LiveSession {
  id: string
  /** Participant leading it; null for this participant's own session. */
  leader: string | null
  /** Name of the person studying. */
  name: string
  page: string
  title: string
  blocks: StudyBlock[]
  state: StudyState
  /** Names of the participants watching. */
  watchers: string[]
}

export interface StudyLiveSnapshot {
  /** The session this participant leads. */
  own: LiveSession | null
  /** The session this participant watches. */
  watching: LiveSession | null
  /** Sessions of others this participant does not watch, newest first. */
  offers: LiveSession[]
}

const STATE_MS = 80
const KEEPALIVE_MS = 15000
const STALE_MS = 45000
const MAX_NAME = 40
const MAX_WATCHERS = 30
// The room carries frames up to 64 KiB, sealed end to end (about 4/3 of the message) and wrapped.
const MAX_FRAME = 40 * 1024

const uid = () => (crypto.randomUUID?.() ?? Math.random().toString(36).slice(2))
const cleanName = (value: unknown) => (typeof value === 'string' ? value.trim().slice(0, MAX_NAME) : '')
const EMPTY: StudyLiveSnapshot = { own: null, watching: null, offers: [] }

type Remote = LiveSession & { leader: string; at: number; since: number }

export class StudyLive {
  private own: LiveSession | null = null
  private ownWatchers = new Map<string, string>()
  private ownShared = true
  private remote = new Map<string, Remote>()
  private watchingPeer: string | null = null
  /** Sessions this participant left: they are offered, never joined again by themselves. */
  private declined = new Set<string>()
  private listeners = new Set<() => void>()
  private snapshot: StudyLiveSnapshot = EMPTY
  private stateTimer = 0
  private keepalive: number
  private off: () => void
  private name = ''
  /** Join sessions others start without asking (the "follow the Canvas" setting). */
  autoJoin = true
  /** Studying privately (e.g. a session the assistant opened): do not pull this participant away. */
  private busy = false

  constructor(private channel: RoomChannel) {
    this.off = channel.on((event) => {
      if (event.type === 'state') {
        if (!event.connected) return
        channel.send({ t: 'study-request' })
        if (this.own) this.sendFull()
      } else if (event.type === 'peer-joined') {
        if (this.own) this.sendFull(event.peer)
      } else if (event.type === 'peer-left') {
        this.dropPeer(event.peer)
      } else if (event.type === 'message') {
        this.receive(event.from, event.body)
      }
    })
    this.keepalive = window.setInterval(() => {
      if (this.own) this.sendState()
      const now = Date.now()
      for (const [peer, session] of this.remote) if (now - session.at > STALE_MS) this.dropPeer(peer)
    }, KEEPALIVE_MS / 3)
  }

  // ----- this participant -----

  setName(name: string) {
    const next = cleanName(name)
    if (next === this.name) return
    this.name = next
    if (this.own) { this.own = { ...this.own, name: this.displayName() }; this.sendFull(); this.emit() }
    const watched = this.watchingPeer ? this.remote.get(this.watchingPeer) : undefined
    if (watched) this.channel.send({ t: 'study-watch', id: watched.id, on: true, name: this.displayName() }, watched.leader)
  }

  setBusy(busy: boolean) { this.busy = busy }

  /** Opens a session everyone else watches; this participant leads it. */
  start(page: string, { title, blocks }: { title: string; blocks: StudyBlock[] }) {
    this.stopWatching()
    if (this.own) this.channel.send({ t: 'study', s: null })
    this.ownWatchers.clear()
    this.own = { id: uid(), leader: null, name: this.displayName(), page, title, blocks, state: initialStudyState(blocks), watchers: [] }
    this.sendFull()
    this.emit()
  }

  /** Changes the session this participant leads (like React's setState). */
  setState = (update: StudyState | ((state: StudyState) => StudyState)) => {
    if (!this.own) return
    const next = typeof update === 'function' ? update(this.own.state) : update
    if (next === this.own.state) return
    const ratings = next.ratings.length > MAX_RATINGS ? next.ratings.slice(-MAX_RATINGS) : next.ratings
    this.own = { ...this.own, state: { ...next, ratings } }
    this.scheduleState()
    this.emit()
  }

  /** Ends this participant's session for everyone. */
  end() {
    if (!this.own) return
    this.own = null
    this.ownWatchers.clear()
    clearTimeout(this.stateTimer); this.stateTimer = 0
    this.channel.send({ t: 'study', s: null })
    this.emit()
  }

  /** Watch another participant's session. */
  watch(peer: string) {
    const session = this.remote.get(peer)
    if (!session) return
    this.end()
    this.stopWatching()
    this.declined.delete(session.id)
    this.watchingPeer = peer
    this.channel.send({ t: 'study-watch', id: session.id, on: true, name: this.displayName() }, peer)
    this.emit()
  }

  /** Stop watching; the session is offered again instead of being joined. */
  leave() {
    const session = this.watchingPeer ? this.remote.get(this.watchingPeer) : undefined
    if (session) this.declined.add(session.id)
    this.stopWatching()
    this.emit()
  }

  /** As a watcher: open or close the hint, or turn the card, on the screen of the person studying. */
  help(patch: { hint?: boolean; flipped?: boolean }) {
    const session = this.watchingPeer ? this.remote.get(this.watchingPeer) : undefined
    if (!session) return
    this.channel.send({ t: 'study-help', id: session.id, ...patch, name: this.displayName() }, session.leader)
  }

  // ----- store -----

  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn) } }
  getSnapshot = () => this.snapshot

  private emit() {
    const watching = this.watchingPeer ? this.remote.get(this.watchingPeer) ?? null : null
    const offers = [...this.remote.values()].filter((s) => s !== watching).sort((a, b) => b.since - a.since)
    this.snapshot = { own: this.own, watching, offers }
    for (const fn of [...this.listeners]) fn()
  }

  // ----- sending -----

  private displayName() { return this.name || 'A participant' }

  private wire() {
    const own = this.own!
    return { id: own.id, name: own.name, page: own.page, title: own.title, blocks: own.blocks, state: own.state, watchers: own.watchers }
  }

  private sendFull(to?: string) {
    if (!this.own) return
    const body = { t: 'study', s: this.wire() }
    // A session too large for one frame stays on this screen.
    this.ownShared = new TextEncoder().encode(JSON.stringify(body)).byteLength <= MAX_FRAME
    if (this.ownShared) this.channel.send(body, to)
  }

  private scheduleState() {
    if (!this.stateTimer) this.stateTimer = window.setTimeout(() => this.sendState(), STATE_MS)
  }

  private sendState() {
    clearTimeout(this.stateTimer); this.stateTimer = 0
    if (!this.own || !this.ownShared) return
    this.channel.send({ t: 'study-state', id: this.own.id, state: this.own.state, watchers: this.own.watchers })
  }

  private stopWatching() {
    const session = this.watchingPeer ? this.remote.get(this.watchingPeer) : undefined
    if (session) this.channel.send({ t: 'study-watch', id: session.id, on: false, name: this.displayName() }, session.leader)
    this.watchingPeer = null
  }

  private dropPeer(peer: string) {
    let changed = this.remote.delete(peer)
    if (this.watchingPeer === peer) { this.watchingPeer = null; changed = true }
    if (this.ownWatchers.delete(peer) && this.own) { this.setWatchers(); changed = true }
    if (changed) this.emit()
  }

  private setWatchers() {
    if (!this.own) return
    this.own = { ...this.own, watchers: [...this.ownWatchers.values()].slice(0, MAX_WATCHERS) }
    this.scheduleState()
  }

  // ----- receiving -----

  private receive(from: string, body: unknown) {
    const m = body as Record<string, unknown> | null
    if (!m || typeof m !== 'object' || typeof m.t !== 'string' || !m.t.startsWith('study')) return
    if (m.t === 'study') {
      if (m.s === null) { this.dropPeer(from); return }
      const session = readSession(m.s)
      if (session) this.received(from, session)
    } else if (m.t === 'study-state') {
      const session = this.remote.get(from)
      if (!session || session.id !== m.id) { this.channel.send({ t: 'study-request' }, from); return }
      const state = readStudyState(m.state, session.blocks)
      if (!state) return
      this.remote.set(from, { ...session, state, watchers: readNames(m.watchers), at: Date.now() })
      this.emit()
    } else if (m.t === 'study-request') {
      if (this.own) this.sendFull(from)
    } else if (m.t === 'study-watch') {
      if (!this.own || m.id !== this.own.id) return
      if (m.on === true) {
        if (!this.ownWatchers.has(from) && this.ownWatchers.size >= MAX_WATCHERS) return
        this.ownWatchers.set(from, cleanName(m.name) || 'A participant')
      } else if (!this.ownWatchers.delete(from)) return
      this.setWatchers()
      this.emit()
    } else if (m.t === 'study-help') {
      if (!this.own || m.id !== this.own.id || !this.ownWatchers.has(from)) return
      const helper = cleanName(m.name) || 'A participant'
      const flashcard = this.own.blocks[this.own.state.index]?.type === 'flashcard'
      this.setState((s) => {
        if (s.finished) return s
        if (typeof m.hint === 'boolean' && !flashcard) return { ...s, hint: m.hint, helpedBy: m.hint ? helper : s.helpedBy }
        if (typeof m.flipped === 'boolean' && flashcard) return { ...s, flipped: m.flipped, helpedBy: m.flipped ? helper : s.helpedBy }
        return s
      })
    }
  }

  private received(from: string, wire: Omit<LiveSession, 'leader'>) {
    const now = Date.now()
    const previous = this.remote.get(from)
    // The same session may come back from a new id (someone reconnected): keep watching it.
    for (const [peer, session] of this.remote) {
      if (peer !== from && session.id === wire.id) {
        this.remote.delete(peer)
        if (this.watchingPeer === peer) this.watchingPeer = from
      }
    }
    const fresh = previous?.id !== wire.id
    this.remote.set(from, { ...wire, leader: from, at: now, since: fresh ? now : previous!.since })
    if (this.watchingPeer === from) {
      // A new session by the person watched, or after a reconnection: say we are still here.
      this.channel.send({ t: 'study-watch', id: wire.id, on: true, name: this.displayName() }, from)
    } else if (fresh && this.autoJoin && !this.own && !this.busy && !this.watchingPeer && !this.declined.has(wire.id)) {
      this.watch(from)
      return
    }
    this.emit()
  }

  destroy() {
    this.end()
    this.stopWatching()
    clearTimeout(this.stateTimer); clearInterval(this.keepalive); this.off()
    this.listeners.clear(); this.remote.clear()
  }
}

function readNames(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.slice(0, MAX_WATCHERS).map(cleanName).filter(Boolean)
}

function readSession(value: unknown): Omit<LiveSession, 'leader'> | null {
  if (!value || typeof value !== 'object') return null
  const s = value as Record<string, unknown>
  if (typeof s.id !== 'string' || !s.id || s.id.length > 64) return null
  if (typeof s.page !== 'string' || !s.page || s.page.length > 100) return null
  if (typeof s.title !== 'string' || s.title.length > 200) return null
  if (!Array.isArray(s.blocks) || !s.blocks.length || s.blocks.length > 60 || !s.blocks.every(isStudyBlock)) return null
  const blocks = s.blocks as StudyBlock[]
  const state = readStudyState(s.state, blocks)
  if (!state) return null
  return { id: s.id, page: s.page, title: s.title.trim() || 'Study', blocks, state, name: cleanName(s.name) || 'A participant', watchers: readNames(s.watchers) }
}

const noop = () => () => {}
const empty = () => EMPTY

/** The live sessions around this participant; empty without a room. */
export function useStudyLive(live: StudyLive | undefined): StudyLiveSnapshot {
  return useSyncExternalStore(live ? live.subscribe : noop, live ? live.getSnapshot : empty)
}
