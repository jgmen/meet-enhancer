// Following another participant's page. The content script (canvas-follow.js) says whom to
// follow with a local note { t:'follow', peer } when the Canvas was opened because that person
// opened theirs. Over the room channel:
//   { t:'view', page, spot? }  the page a participant is on (sent when it changes, or on request);
//                              on a PDF page, `spot` is the page of the PDF (0-based)
//   { t:'view-request' }  ask a participant for its current page
// Following stops when this participant changes page themselves, or when told to.
import type { RoomChannel } from './room-channel'

type View = { page: string; spot?: number }
const viewMessage = ({ page, spot }: View) => (spot === undefined ? { t: 'view', page } : { t: 'view', page, spot })

export function followPages(channel: RoomChannel, { current, show }: { current: () => View | null; show: (page: string, spot?: number) => void }) {
  let leader: string | null = null
  const ask = () => { if (leader) channel.send({ t: 'view-request' }, leader) }
  const off = channel.on((event) => {
    if (event.type === 'local') {
      const m = event.body as { t?: unknown; peer?: unknown }
      if (m?.t === 'follow') { leader = typeof m.peer === 'string' ? m.peer : null; ask() }
    } else if (event.type === 'state') {
      if (event.connected) ask() // after a reconnection
    } else if (event.type === 'message') {
      const m = event.body as { t?: unknown; page?: unknown; spot?: unknown }
      if (!m) return
      if (m.t === 'view' && event.from === leader && typeof m.page === 'string' && m.page.length <= 100) {
        const spot = Number.isInteger(m.spot) && (m.spot as number) >= 0 && (m.spot as number) < 100000 ? m.spot as number : undefined
        show(m.page, spot)
      } else if (m.t === 'view-request') { const view = current(); if (view) channel.send(viewMessage(view), event.from) }
    }
  })
  return {
    /** This participant changed page (or page of a PDF): tell the others (followers use it) and stop following. */
    moved(page: string, spot?: number) { leader = null; channel.send(viewMessage({ page, spot })) },
    /** Stop following without announcing a page (e.g. this participant starts or watches a study session). */
    unfollow() { leader = null },
    /** The view changed without this participant choosing it (a PDF opening where it was left): followers still follow. */
    announce(page: string, spot?: number) { channel.send(viewMessage({ page, spot })) },
    destroy: off,
  }
}
