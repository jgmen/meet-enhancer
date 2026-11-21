// Only the extension's assistant and Canvas frames in the same Meet tab use this protocol.
import type { StudyProposal } from './study-blocks'
import type { CanvasPageKind } from './types'

export interface PageRef { id: string; kind: CanvasPageKind; number: number; name?: string }
export interface Snapshot { pdfPage?: number; page: PageRef; content: string; truncated: boolean; limitations: string[] }
export const snapshotScope = (s?: Snapshot) => s?.pdfPage ? JSON.stringify([s.page.id, s.pdfPage]) : s?.page.id ?? null
export type Edit = 'append_text' | 'create_text_page' | 'add_board_text' | 'create_study_page'
export interface PageVersion { at: number; content: string; truncated: boolean }
export interface PageHistory { versions: PageVersion[]; omitted: boolean; limitation?: string }
export const validStudyTitle = (value: unknown): value is string =>
  validText(value) && value.length <= 120 && !/[\r\n\t]/.test(value)
export const MAX_TEXT = 8000
export const MAX_CONTEXT = 12000
export const validText = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= MAX_TEXT && !!value.trim() && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)
/** An excerpt copied from the page: may be empty only where the caller allows it. */
export const validExcerpt = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= MAX_TEXT && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)
export const pageLabel = (p: PageRef) => `Page ${p.number} (${p.kind}${p.name ? ` · ${p.name}` : ''})`

export type CanvasRequest =
  | { op: 'capture' }
  | { op: 'history'; id: string; visit: string; through: number }
  | { op: 'pages' }
  | { op: 'read'; id: string }
  | { op: 'search'; query: string }
  | { op: 'apply_study'; page: PageRef; study: StudyProposal }
  | { op: 'apply'; edit: Edit; page: PageRef; text: string; title?: string; requireActive: boolean }
  /** replace: swap one exact excerpt (empty replacement deletes it). insert: add text after the block holding the anchor (empty anchor: at the start). */
  | { op: 'revise'; mode: 'replace' | 'insert'; page: PageRef; find: string; text: string }

export interface CanvasResults {
  capture: { instance: string; snapshot: Snapshot; pictures: string[]; history?: { visit: string; through: number } }
  history: PageHistory
  pages: PageRef[]
  read: Snapshot
  search: { excerpts: { page: PageRef; text: string }[]; partial: boolean }
  apply: PageRef
  apply_study: PageRef
  revise: Snapshot
}
interface Envelope { id: string; request: CanvasRequest; instance?: string }
type Reply = { ok: true; value: unknown } | { ok: false; error: string }
interface Port {
  postMessage(value: unknown): void
  disconnect(): void
  onMessage: { addListener(fn: (message: Envelope) => void): void }
  onDisconnect: { addListener(fn: () => void): void }
}
interface Tabs {
  getCurrent(): Promise<{ id?: number } | undefined>
  sendMessage(tab: number, message: unknown, options: { frameId: number }): Promise<Reply>
  connect(tab: number, options: { name: string; frameId: number }): Port
}
const tabs = (globalThis as { chrome?: { tabs?: Tabs } }).chrome?.tabs
export async function canvasRequest<R extends CanvasRequest>(request: R, instance?: string): Promise<CanvasResults[R['op']]> {
  const tab = await tabs?.getCurrent()
  if (!tabs || tab?.id == null) throw new Error('Open the Canvas in this Meet tab.')
  const result = await tabs.sendMessage(tab.id, { type: 'canvas-agent', request, instance }, { frameId: 0 })
  if (!result?.ok) throw new Error(result?.error || 'Open the Canvas in this Meet tab.')
  return result.value as CanvasResults[R['op']]
}

export function serveCanvas(instance: string, handle: (request: CanvasRequest) => Promise<unknown>) {
  let closed = false, port: Port | undefined
  async function connect() {
    const tab = await tabs?.getCurrent()
    if (closed || !tabs || tab?.id == null) return
    const p = tabs.connect(tab.id, { name: 'canvas-agent', frameId: 0 })
    port = p
    p.onMessage.addListener(async (m) => {
      let reply: Reply
      try {
        if (m.request.op !== 'capture' && m.instance !== instance) throw new Error('The Canvas has reopened. Send your request again.')
        reply = { ok: true, value: await handle(m.request) }
      } catch (err) { reply = { ok: false, error: err instanceof Error ? err.message : 'Canvas request failed.' } }
      if (!closed) { try { p.postMessage({ id: m.id, reply }) } catch { /* tab closed */ } }
    })
    p.onDisconnect.addListener(() => { if (!closed) window.setTimeout(() => void connect().catch(() => {}), 1000) })
  }
  void connect().catch(() => {})
  return () => { closed = true; port?.disconnect() }
}
