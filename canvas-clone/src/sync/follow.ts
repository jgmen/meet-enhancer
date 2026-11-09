// Following another participant's page. The content script (canvas-follow.js) says whom to
// follow with a local note { t:'follow', peer } when the Canvas was opened because that person
// opened theirs. Over the room channel:
//   { t:'view', page }    the page a participant is on (sent when it changes, or on request)
//   { t:'view-request' }  ask a participant for its current page
// Following stops when this participant changes page themselves, or when told to.
import type { RoomChannel } from './room-channel'

export function followPages(channel: RoomChannel, { current, show }: { current: () => string | null; show: (page: string) => void }) {
  let leader: string | null = null
  const ask = () => { if (leader) channel.send({ t: 'view-request' }, leader) }
  const off = channel.on((event) => {
    if (event.type === 'local') {
      const m = event.body as { t?: unknown; peer?: unknown }
      if (m?.t === 'follow') { leader = typeof m.peer === 'string' ? m.peer : null; ask() }
    } else if (event.type === 'state') {
      if (event.connected) ask() // after a reconnection
    } else if (event.type === 'message') {
      const m = event.body as { t?: unknown; page?: unknown }
      if (!m) return
      if (m.t === 'view' && event.from === leader && typeof m.page === 'string' && m.page.length <= 100) show(m.page)
      else if (m.t === 'view-request') { const page = current(); if (page) channel.send({ t: 'view', page }, event.from) }
    }
  })
  return {
    /** This participant changed page: tell the others (followers use it) and stop following. */
    moved(page: string) { leader = null; channel.send({ t: 'view', page }) },
    destroy: off,
  }
}
