// Keeps a Yjs document in sync with the same document of other participants over a room channel.
//
//   { t:'sv', sv, ask }   state vector; the receiver answers with what the sender lacks and,
//                          if `ask`, with its own state vector so the exchange goes both ways
//   { t:'u', id, i, n, d } update (base64), split into n chunks to fit the room's frame limit
//
// Every (re)connection and every 30 s starts an exchange, so updates lost while offline, or
// dropped in transit, are recovered. Local edits are merged and sent at most every 50 ms.
import * as Y from 'yjs'
import type { RoomChannel } from './room-channel'

export const REMOTE_ORIGIN = 'room-remote'
// Under the room's 64 KiB frame limit once sealed end to end (room-transport.js: base64 of the
// ciphertext, about 4/3 of the message) and wrapped.
const CHUNK_CHARS = 36 * 1024
const SEND_PER_SECOND = 40           // under the room's 60 messages/s per connection
const FLUSH_MS = 50
const RESYNC_MS = 30000
const PARTIAL_TTL_MS = 60000
const MAX_UPDATE_CHARS = 32 * 1024 * 1024

export interface SyncStatus { connected: boolean; peers: number }

export function syncDoc(doc: Y.Doc, channel: RoomChannel, onStatus?: (status: SyncStatus) => void) {
  let connected = false
  let peers = new Set<string>()
  const report = () => onStatus?.({ connected, peers: peers.size })

  // Outgoing frames, paced.
  const queue: { body: unknown; to?: string }[] = []
  let windowStart = 0, sentInWindow = 0, pumpTimer = 0
  const pump = () => {
    pumpTimer = 0
    while (queue.length) {
      const now = performance.now()
      if (now - windowStart >= 1000) { windowStart = now; sentInWindow = 0 }
      if (sentInWindow >= SEND_PER_SECOND) { pumpTimer = window.setTimeout(pump, 1000 - (now - windowStart)); return }
      const frame = queue.shift()!
      sentInWindow++
      channel.send(frame.body, frame.to)
    }
  }
  const enqueue = (body: unknown, to?: string) => { queue.push({ body, to }); if (!pumpTimer) pump() }

  const sendUpdate = (update: Uint8Array, to?: string) => {
    const data = toBase64(update)
    const id = Math.random().toString(36).slice(2, 12)
    const n = Math.max(1, Math.ceil(data.length / CHUNK_CHARS))
    for (let i = 0; i < n; i++) enqueue({ t: 'u', id, i, n, d: data.slice(i * CHUNK_CHARS, (i + 1) * CHUNK_CHARS) }, to)
  }
  const sendStateVector = (ask: boolean, to?: string) => enqueue({ t: 'sv', sv: toBase64(Y.encodeStateVector(doc)), ask }, to)

  // Local edits -> peers.
  let pending: Uint8Array[] = []
  let flushTimer = 0
  const flush = () => {
    flushTimer = 0
    const updates = pending
    pending = []
    // Nobody to send to: the next exchange (on connect or peer join) carries these edits.
    if (!connected || !peers.size || !updates.length) return
    sendUpdate(updates.length === 1 ? updates[0] : Y.mergeUpdates(updates))
  }
  const onUpdate = (update: Uint8Array, origin: unknown) => {
    if (origin === REMOTE_ORIGIN) return
    pending.push(update)
    if (!flushTimer) flushTimer = window.setTimeout(flush, FLUSH_MS)
  }
  doc.on('update', onUpdate)

  // Peers -> document.
  const partial = new Map<string, { parts: string[]; got: number; at: number }>()
  const receive = (from: string, body: unknown) => {
    if (!body || typeof body !== 'object') return
    const m = body as Record<string, unknown>
    try {
      if (m.t === 'sv' && typeof m.sv === 'string') {
        const diff = Y.encodeStateAsUpdate(doc, fromBase64(m.sv))
        if (diff.length > 2) sendUpdate(diff, from) // 2 bytes = empty update
        if (m.ask === true) sendStateVector(false, from)
        return
      }
      if (m.t !== 'u' || typeof m.id !== 'string' || typeof m.d !== 'string') return
      const n = Number(m.n), i = Number(m.i)
      if (!Number.isInteger(n) || !Number.isInteger(i) || n < 1 || i < 0 || i >= n || n * CHUNK_CHARS > MAX_UPDATE_CHARS) return
      let data = m.d
      if (n > 1) {
        const now = Date.now()
        for (const [key, p] of partial) if (now - p.at > PARTIAL_TTL_MS) partial.delete(key)
        const key = `${from}/${m.id}`
        const p = partial.get(key) ?? { parts: new Array<string>(n), got: 0, at: now }
        if (p.parts.length !== n) return
        if (p.parts[i] === undefined) { p.parts[i] = m.d; p.got++ }
        partial.set(key, p)
        if (p.got < n) return
        partial.delete(key)
        data = p.parts.join('')
      }
      Y.applyUpdate(doc, fromBase64(data), REMOTE_ORIGIN)
    } catch (error) {
      // A malformed or incompatible update must not break the canvas; the next exchange retries.
      console.warn('[Canvas] ignored room update', error)
    }
  }

  const off = channel.on((event) => {
    if (event.type === 'state') {
      const was = connected
      connected = event.connected
      peers = new Set(event.peers)
      if (connected && !was && peers.size) sendStateVector(true)
    } else if (event.type === 'peer-joined') {
      peers.add(event.peer)
      // The newcomer's canvas may already be open: offer it everything.
      if (connected) sendStateVector(true, event.peer)
    } else if (event.type === 'peer-left') {
      peers.delete(event.peer)
    } else if (event.type === 'message') {
      receive(event.from, event.body)
    }
    report()
  })
  const resync = window.setInterval(() => { if (connected && peers.size) sendStateVector(true) }, RESYNC_MS)

  return {
    destroy() {
      off(); doc.off('update', onUpdate)
      clearInterval(resync); clearTimeout(flushTimer); clearTimeout(pumpTimer)
      queue.length = 0; partial.clear()
    },
  }
}

function toBase64(bytes: Uint8Array) {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

function fromBase64(text: string) {
  const binary = atob(text)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}
