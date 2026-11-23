// Channel to the meeting room held by the extension's content script (room-bridge.js).
// The canvas runs in an extension iframe: chrome.tabs.connect reaches only the content
// script of this tab, and the bridge accepts only extension pages, so Meet's page cannot
// read or inject room traffic.

export type ChannelEvent =
  | { type: 'state'; connected: boolean; self: string | null; peers: string[] }
  | { type: 'peer-joined'; peer: string }
  | { type: 'peer-left'; peer: string }
  | { type: 'message'; from: string; body: unknown }
  /** A note from this tab's content script (not from the room), e.g. whom to follow. */
  | { type: 'local'; body: unknown }
  /** Who is who, as Meet shows it (meet-identity.js): this tab's own name and each peer's by participant id. */
  | { type: 'names'; self: string; names: Record<string, string> }

export interface RoomChannel {
  /** Sends to every peer, or to one. Dropped while the room is not connected. */
  send(body: unknown, to?: string): void
  on(listener: (event: ChannelEvent) => void): () => void
  close(): void
}

interface Port {
  postMessage(message: unknown): void
  disconnect(): void
  onMessage: { addListener(fn: (message: ChannelEvent) => void): void }
  onDisconnect: { addListener(fn: () => void): void }
}
interface ChromeTabs { getCurrent(): Promise<{ id?: number } | undefined>; connect(tabId: number, info: { name: string; frameId: number }): Port }
const tabs = (globalThis as { chrome?: { tabs?: ChromeTabs } }).chrome?.tabs

/** Returns null outside the extension (e.g. the standalone demo). */
export function connectRoomChannel(name: string): RoomChannel | null {
  if (!tabs) return null
  const listeners = new Set<(event: ChannelEvent) => void>()
  let port: Port | null = null, closed = false, retry = 0, delay = 1000
  const emit = (event: ChannelEvent) => { for (const fn of [...listeners]) { try { fn(event) } catch (error) { console.error(error) } } }

  async function open() {
    if (closed) return
    const tab = await tabs!.getCurrent().catch(() => undefined)
    if (!tab?.id || closed) return
    const p = tabs!.connect(tab.id, { name: `room:${name}`, frameId: 0 })
    port = p
    p.onMessage.addListener((message) => { delay = 1000; emit(message) })
    // The content script went away (extension reloaded, tab navigated): retry with backoff.
    p.onDisconnect.addListener(() => {
      if (port !== p) return
      port = null
      emit({ type: 'state', connected: false, self: null, peers: [] })
      if (!closed) { retry = window.setTimeout(open, delay); delay = Math.min(delay * 2, 15000) }
    })
  }
  void open()

  return {
    send(body, to) { try { port?.postMessage({ type: 'send', body, ...(to ? { to } : {}) }) } catch { /* reconnecting */ } },
    on(fn) { listeners.add(fn); return () => listeners.delete(fn) },
    close() { closed = true; clearTimeout(retry); const p = port; port = null; try { p?.disconnect() } catch { /* gone */ } },
  }
}
