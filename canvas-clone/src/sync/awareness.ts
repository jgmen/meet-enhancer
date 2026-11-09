// Yjs awareness (who is where in the text: caret, selection, name, color) over the room channel,
// for TipTap's CollaborationCaret. Ephemeral, never stored:
//   { t:'a', d } awareness update (base64), throttled
// New peers get our state; a peer's carets go away when it leaves the room.
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness'
import * as decoding from 'lib0/decoding'
import type * as Y from 'yjs'
import type { RoomChannel } from './room-channel'

export const AWARENESS_REMOTE = 'room-remote'
const SEND_MS = 80
const MAX_CHARS = 16 * 1024

export function syncAwareness(doc: Y.Doc, channel: RoomChannel) {
  const awareness = new Awareness(doc)
  const owners = new Map<string, Set<number>>() // participant id -> awareness client ids it sent
  let connected = false, timer = 0
  const dirty = new Set<number>()

  const send = (clients: number[], to?: string) => {
    if (connected && clients.length) channel.send({ t: 'a', d: toBase64(encodeAwarenessUpdate(awareness, clients)) }, to)
  }
  const flush = () => { timer = 0; send([...dirty]); dirty.clear() }
  const onUpdate = ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
    if (origin === AWARENESS_REMOTE) return
    for (const id of [...added, ...updated, ...removed]) dirty.add(id)
    if (!timer) timer = window.setTimeout(flush, SEND_MS)
  }
  awareness.on('update', onUpdate)

  const forget = (peer: string) => {
    const ids = owners.get(peer)
    owners.delete(peer)
    if (ids?.size) removeAwarenessStates(awareness, [...ids], AWARENESS_REMOTE)
  }

  const off = channel.on((event) => {
    if (event.type === 'state') {
      const was = connected
      connected = event.connected
      if (connected && !was) send([awareness.clientID])
      if (!connected) for (const peer of [...owners.keys()]) forget(peer)
    } else if (event.type === 'peer-joined') {
      send([awareness.clientID], event.peer)
    } else if (event.type === 'peer-left') {
      forget(event.peer)
    } else if (event.type === 'message') {
      const m = event.body as { t?: unknown; d?: unknown }
      if (!m || m.t !== 'a' || typeof m.d !== 'string' || m.d.length > MAX_CHARS) return
      try {
        const bytes = fromBase64(m.d)
        const ids = clientIds(bytes)
        // A peer may only speak for itself: never for our client id, nor for another peer's.
        if (ids.includes(awareness.clientID)) return
        for (const [peer, owned] of owners) if (peer !== event.from && ids.some((id) => owned.has(id))) return
        const mine = owners.get(event.from) ?? new Set<number>()
        for (const id of ids) mine.add(id)
        owners.set(event.from, mine)
        applyAwarenessUpdate(awareness, bytes, AWARENESS_REMOTE)
      } catch { /* malformed: ignore */ }
    }
  })

  return {
    awareness,
    destroy() {
      clearTimeout(timer)
      awareness.setLocalState(null)
      flush()
      off()
      awareness.off('update', onUpdate)
      awareness.destroy()
    },
  }
}

// Client ids in an awareness update: varUint count, then (varUint id, varUint clock, varString state)*.
function clientIds(update: Uint8Array) {
  const decoder = decoding.createDecoder(update)
  const ids: number[] = []
  const count = decoding.readVarUint(decoder)
  for (let i = 0; i < count; i++) {
    ids.push(decoding.readVarUint(decoder))
    decoding.readVarUint(decoder)
    decoding.readVarString(decoder)
  }
  return ids
}

function toBase64(bytes: Uint8Array) {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}
function fromBase64(text: string) { return Uint8Array.from(atob(text), (c) => c.charCodeAt(0)) }
