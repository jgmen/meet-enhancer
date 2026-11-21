// PDF page, on EmbedPDF (MIT; PDFium, Apache-2.0). Loaded on demand (React.lazy).
//
// The PDF is a real document in the engine: annotations are PDF annotations (ink, highlights on
// the text, notes, shapes, free text), form fields can be filled, text can be selected, and the
// file downloads with all of it. Collaboration is ours: annotations and form values go through
// the canvas's Yjs document (pdf-sync.ts), live pointers through Presence, and the page shown
// through following (sync/follow.ts).
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import * as Y from 'yjs'
import { DocumentGate, Viewer, usePageList, saveFile, useDocuments, type PageContextValue } from '@embedpdf/react/runtime'
import { Stage, stagePlugin, useStage, useStageEvent, useStageState } from '@embedpdf/react/stage'
import { RenderLayer, renderPlugin, useRender } from '@embedpdf/react/render'
import { interactionPlugin, useInteraction, useInteractionState } from '@embedpdf/react/interaction'
import { SelectionLayer, selectionPlugin } from '@embedpdf/react/selection'
import { AnnotationLayer, annotationPlugin, useAnnotation, useAnnotationState } from '@embedpdf/react/annotation'
import { FormLayer, formPlugin, useForm, useFormState } from '@embedpdf/react/form'
import { historyPlugin, useHistory, useHistoryState } from '@embedpdf/react/history'
import { pdfPictures } from './visual-context'
import { engine, pdfBytes } from './pdf-engine'
import { bindAnnotations, bindForm } from './pdf-sync'
import { ToolButton, HistoryTools, ZoomControls } from './CanvasToolbar'
import { Icon, type IconName } from './icons'
import type { Presence, PeerPresence } from '../sync/presence'
import type { PdfFile, PdfState } from './types'

export interface PdfRequest { spot: number; seq: number }
/** Where a shared PDF page keeps what people did on it (CanvasCollab.pdfAnnots / pdfForm). */
export interface PdfShared { annots: Y.Map<string>; form: Y.Map<string> }

// The tools that make sense on a document, in the toolbar's look (only those the viewer has).
const TOOLS: [string, string, IconName][][] = [
  [['pointer', 'Select', 'arrowSelector'], ['pan', 'Hand', 'panTool']],
  [['square', 'Rectangle', 'square'], ['circle', 'Ellipse', 'circle'], ['line', 'Line', 'horizontalRule']],
  [['ink', 'Draw', 'stylus'], ['free-text', 'Text', 'title']],
  [['ink-highlight', 'Highlighter', 'inkHighlighter'], ['highlight', 'Highlight text', 'highlighter'],
    ['underline', 'Underline text', 'formatUnderlined'], ['strikeout', 'Strike out text', 'strikethrough'], ['note', 'Comment', 'addComment']],
]

/** Where each PDF page was left, so going back to it shows the same spot (this window only). */
const lastViews = new Map<string, ReturnType<ReturnType<typeof useStage>['getViewState']>>()

export default function PdfBoard({ pageId, file, shared, state, onStateChange, presence, me, request, onPageChange }: {
  pageId: string
  file: PdfFile | null | undefined
  /** Shared canvas: annotations and form values in its document. */
  shared?: PdfShared
  /** Unshared canvas: annotations and form values saved with the page. */
  state?: PdfState | null
  onStateChange?: (state: PdfState) => void
  presence?: Presence
  /** This participant, as the author of their annotations. */
  me?: { id: string; name: string }
  request?: PdfRequest | null
  /** Another page of the PDF is shown; `byUser` when this participant moved there. */
  onPageChange?: (spot: number, byUser: boolean) => void
}) {
  const data = file?.data
  const empty = !data || (typeof data !== 'string' && !data.length)
  // EmbedPDF takes ownership of the bytes it opens: give it a copy.
  const bytes = useMemo(() => (empty ? null : pdfBytes(data).slice()), [data, empty])
  const local = useLocalStore(shared ? null : state, onStateChange)
  const store = shared ?? local
  const [plugins] = useState(() => [
    stagePlugin({ zoom: { mode: 'fit-width' } }), renderPlugin(), interactionPlugin(), selectionPlugin(),
    annotationPlugin(), formPlugin(), historyPlugin(),
  ])

  if (!bytes) return <Status>Receiving the PDF…</Status>
  return (
    <div className="lc-pdf">
      <Viewer key={pageId} engine={engine} plugins={plugins} accent="#a8c7fa"
        identity={me ? { userId: me.id, displayName: me.name } : null}
        initialDocuments={[{ source: { kind: 'bytes', bytes }, name: file?.name }]}
        fallback={<Status>Opening the PDF…</Status>}
        renderError={() => <Status>The PDF viewer could not start.</Status>}>
        <DocumentGate fallback={<Status>Opening the PDF…</Status>}
          locked={() => <Status>This PDF is password-protected.</Status>}
          error={() => <Status>This PDF could not be opened.</Status>}>
          <PdfToolbar name={file?.name ?? 'document.pdf'} />
          <PdfStage pageId={pageId} presence={presence} />
          {store && <Sync store={store} />}
          <Follow pageId={pageId} request={request} onPageChange={onPageChange} />
        </DocumentGate>
      </Viewer>
    </div>
  )
}

function Status({ children }: { children: ReactNode }) {
  return <div className="lc-pdf lc-pdf__status" role="status">{children}</div>
}

/** An unshared page's annotations and form values, in a private Yjs document so the same sync applies. */
function useLocalStore(state: PdfState | null | undefined, onChange?: (state: PdfState) => void): PdfShared | null {
  const enabled = state !== undefined || Boolean(onChange)
  const [store] = useState(() => {
    const doc = new Y.Doc()
    const annots = doc.getMap<string>('annots'), form = doc.getMap<string>('form')
    for (const [k, v] of Object.entries(state?.annots ?? {})) annots.set(k, v)
    for (const [k, v] of Object.entries(state?.form ?? {})) form.set(k, v)
    return { annots, form }
  })
  const report = useRef(onChange); report.current = onChange
  useEffect(() => {
    const doc = store.annots.doc!
    const save = () => report.current?.({ annots: store.annots.toJSON(), form: store.form.toJSON() })
    doc.on('update', save)
    return () => doc.off('update', save)
  }, [store])
  return enabled ? store : null
}

/** Binds the open document's annotations and form fields to the store, once each has loaded. */
function Sync({ store }: { store: PdfShared }) {
  const annotation = useAnnotation()
  const form = useForm()
  const annotationsReady = useAnnotationState((s) => s.status === 'ready')
  const formReady = useFormState((s) => s.status === 'ready')
  useEffect(() => (annotationsReady ? bindAnnotations(annotation, store.annots) : undefined), [annotationsReady, annotation, store.annots])
  useEffect(() => (formReady ? bindForm(form, store.form) : undefined), [formReady, form, store.form])
  return null
}

/** Page shown: reported to following (sync/follow.ts), and moved there when following someone. */
function Follow({ pageId, request, onPageChange }: { pageId: string; request?: PdfRequest | null; onPageChange?: (spot: number, byUser: boolean) => void }) {
  const stage = useStage()
  const render = useRender()
  const pages = usePageList()
  useEffect(() => {
    pdfPictures.set(pageId, async () => {
      const index = stage.getCurrentPageIndex()
      const page = pages[index]
      if (!page) throw new Error('PDF is still loading.')
      const width = Math.max(1, Math.round(1600 * page.size.width / Math.max(page.size.width, page.size.height)))
      const image = await render.renderPage(index, { width })
      return { number: index + 1, blob: await image.blob() }
    })
    return () => { pdfPictures.delete(pageId) }
  }, [pageId, stage, render, pages])
  const report = useRef(onPageChange); report.current = onPageChange
  // Moves made by the canvas (opening, following) are not this participant's choice.
  const quietUntil = useRef(0)
  const handled = useRef<number | null>(null)
  const quietly = (move: () => void) => { quietUntil.current = Date.now() + 600; move() }
  useStageEvent((s) => s.onPageChanged, ({ pageIndex }) => report.current?.(pageIndex, Date.now() > quietUntil.current))
  useEffect(() => {
    const saved = lastViews.get(pageId)
    const first = request
    quietly(() => {
      if (first) { handled.current = first.seq; stage.goToPage(first.spot) }
      else if (saved) stage.applyViewState(saved)
    })
    report.current?.(stage.getCurrentPageIndex(), false)
    return () => { lastViews.set(pageId, stage.getViewState()) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, pageId])
  useEffect(() => {
    if (!request || request.seq === handled.current) return
    handled.current = request.seq
    quietly(() => stage.goToPage(request.spot))
  }, [request, stage])
  return null
}

function PdfToolbar({ name }: { name: string }) {
  const stage = useStage()
  const history = useHistory()
  const { canUndo, canRedo } = useHistoryState((s) => ({ canUndo: s.canUndo, canRedo: s.canRedo }))
  const interaction = useInteraction()
  const active = useInteractionState((s) => s.activeToolId)
  const available = useInteractionState((s) => s.tools.map((t) => t.id).join(' '))
  const annotation = useAnnotation()
  const selected = useAnnotationState((s) => s.selected)
  const documents = useDocuments()
  const page = useStageState((s) => s.currentPageIndex)
  const count = useStageState((s) => s.pageCount)
  const zoom = useStageState((s) => s.zoomLevel)
  const has = new Set(available.split(' '))
  const pick = (id: string) => interaction.activateTool(active === id ? interaction.getDefaultToolId() : id)
  const download = async () => saveFile(await documents.download(), name.toLowerCase().endsWith('.pdf') ? name : `${name}.pdf`)

  return (
    <div className="lc-toolbar" role="toolbar" aria-label="PDF tools">
      <HistoryTools canUndo={canUndo} canRedo={canRedo} undo={() => history.undo()} redo={() => history.redo()} />
      {TOOLS.map((group, i) => {
        const tools = group.filter(([id]) => has.has(id))
        return tools.length ? (
          <div key={i} className="lc-toolbar__group lc-toolbar__group--divided">
            {tools.map(([id, label, icon]) => (
              <ToolButton key={id} label={label} active={active === id} onClick={() => pick(id)}><Icon name={icon} /></ToolButton>
            ))}
          </div>
        ) : null
      })}
      <div className="lc-toolbar__group lc-toolbar__group--divided">
        <ToolButton label="Delete selected" disabled={!selected.length} onClick={() => { for (const a of selected) void annotation.delete(a.ref) }}><Icon name="delete" /></ToolButton>
      </div>
      <div className="lc-toolbar__view">
      <div className="lc-toolbar__group lc-toolbar__group--divided lc-pdf-nav">
        <ToolButton label="Previous page" disabled={page <= 0} onClick={() => stage.previousPage()}><Icon name="chevronLeft" /></ToolButton>
        <PageNumber current={page} total={count} onGo={(n) => stage.goToPage(n)} />
        <ToolButton label="Next page" disabled={page >= count - 1} onClick={() => stage.nextPage()}><Icon name="chevronRight" /></ToolButton>
      </div>
      <ZoomControls zoom={zoom} onOut={() => stage.zoomOut()} onIn={() => stage.zoomIn()} onReset={() => stage.zoomTo(1)}
        onFitWidth={() => stage.fitWidth()} onFit={() => stage.fitPage()} fitLabel="Fit page" />
      <div className="lc-toolbar__group lc-toolbar__group--divided">
        <ToolButton label="Download PDF with annotations" onClick={() => void download()}><Icon name="download" /></ToolButton>
      </div>
      </div>
    </div>
  )
}

/** "3 / 12": the current page, editable to jump to another one. */
function PageNumber({ current, total, onGo }: { current: number; total: number; onGo: (spot: number) => void }) {
  const [text, setText] = useState<string | null>(null) // null while not editing
  const shown = total ? String(current + 1) : '–'
  return (
    <span className="lc-pdf-nav__pages">
      <input className="lc-pdf-nav__input" aria-label={`Page number, of ${total}`} inputMode="numeric" disabled={!total}
        value={text ?? shown} size={Math.max(1, String(total).length)}
        onFocus={(e) => { setText(shown); e.currentTarget.select() }}
        onChange={(e) => setText(e.target.value.replace(/\D/g, '').slice(0, 5))}
        onBlur={() => setText(null)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            const n = parseInt(text ?? '', 10)
            if (n >= 1) onGo(Math.min(n, total) - 1)
            e.currentTarget.blur()
          } else if (e.key === 'Escape') e.currentTarget.blur()
        }} />
      <span className="lc-pdf-nav__total">/ {total || '–'}</span>
    </span>
  )
}

// ----- live pointers -----

/** Each visible page's overlay, to find the page under the pointer. */
type PageSlot = { el: HTMLDivElement; page: PageContextValue }

function PdfStage({ pageId, presence }: { pageId: string; presence?: Presence }) {
  const slots = useRef(new Set<PageSlot>())
  const [peers, setPeers] = useState<PeerPresence[]>([])
  useEffect(() => {
    if (!presence) return
    const off = presence.subscribe((all) => setPeers(all.filter((p) => p.page.startsWith(`${pageId}#`))))
    return () => { off(); presence.update(null) }
  }, [presence, pageId])
  const track = (e: React.PointerEvent) => {
    if (!presence) return
    for (const slot of slots.current) {
      const r = slot.el.getBoundingClientRect()
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) continue
      const p = slot.page.toPagePoint(e.clientX, e.clientY)
      presence.update({ page: `${pageId}#${slot.page.pageIndex}`, x: p.x, y: p.y, tool: 'pointer', button: e.buttons ? 'down' : 'up', selected: [] })
      return
    }
  }
  return (
    <div className="lc-pdf__stage" onPointerMove={track} onPointerLeave={() => presence?.update(null)}>
      <Stage>
        {(page) => (
          <>
            <RenderLayer />
            <SelectionLayer />
            <FormLayer />
            <AnnotationLayer />
            <PagePeers page={page} slots={slots.current} peers={peers.filter((p) => p.page === `${pageId}#${page.pageIndex}`)} />
          </>
        )}
      </Stage>
    </div>
  )
}

function PagePeers({ page, slots, peers }: { page: PageContextValue; slots: Set<PageSlot>; peers: PeerPresence[] }) {
  const ref = useRef<HTMLDivElement>(null)
  const slot = useRef<PageSlot | null>(null)
  useEffect(() => {
    if (!ref.current) return
    const s = { el: ref.current, page }
    slot.current = s
    slots.add(s)
    return () => { slots.delete(s) }
  }, [page, slots])
  // Page points -> this overlay's own CSS pixels (the page frame may be scaled).
  const place = (x: number, y: number) => {
    const el = ref.current
    if (!el) return null
    const r = el.getBoundingClientRect()
    const scale = el.offsetWidth ? r.width / el.offsetWidth : 1
    const c = page.toClientPoint({ x, y })
    return { left: (c.x - r.left) / scale, top: (c.y - r.top) / scale, scale }
  }
  return (
    <div ref={ref} className="lc-pdf__peers" aria-hidden="true">
      {peers.map((p) => {
        const at = place(p.x, p.y)
        if (!at) return null
        return (
          <div key={p.id} className="lc-pdf__peer" style={{ left: at.left, top: at.top, color: p.color.stroke, transform: `scale(${1 / at.scale})` }}>
            <svg width="16" height="16" viewBox="0 0 16 16"><path d="M1 1l5.5 14 2-6 6-2z" fill="currentColor" stroke="#fff" strokeWidth="1" /></svg>
            <span style={{ background: p.color.stroke }}>{p.name}</span>
          </div>
        )
      })}
    </div>
  )
}
