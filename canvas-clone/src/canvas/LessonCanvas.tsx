import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import { EditorContent, useEditor, type JSONContent } from '@tiptap/react'
import Collaboration from '@tiptap/extension-collaboration'
import CollaborationCaret from '@tiptap/extension-collaboration-caret'
import type { Awareness } from 'y-protocols/awareness'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Icon } from './icons'
import 'katex/dist/katex.min.css'
import '@fontsource/roboto/400.css'
import '@fontsource/roboto/500.css'
import './canvas.css'
import { buildExtensions } from './extensions'
import { LocalStudyMode, StudyMode } from './StudyMode'
import type { StudyState } from './study-state'
import type { OpenStudy, StudySession } from './StudyPreview'
import { ErrorBoundary } from './ErrorBoundary'
import { Toolbar } from './Toolbar'
import { PagesSidebar } from './PagesSidebar'
import { Popover } from './Popover'
import { FormulaDialog, RateDialog } from './Dialogs'
import { DEFAULT_PLACEHOLDER } from './constants'
import { MAX_DOC_BYTES, MAX_PDF_BYTES, bytesToBase64, useCollabPages, type CanvasCollab } from './collab'
import { canvasTools, type CanvasView } from './agent-tools'
import { serveCanvas } from './agent-protocol'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { startPageDrag } from './page-drag'
import type { Presence } from '../sync/presence'
import { useStudyLive, type StudyLive } from '../sync/study-live'
import type { CanvasPage, CanvasPageKind, CanvasPerson, PdfState, WhiteboardScene } from './types'

const Whiteboard = lazy(() => import('./Whiteboard'))
const PdfBoard = lazy(() => import('./PdfBoard'))

export interface LessonCanvasProps {
  /** Controlled pages. Omit to use `defaultPages` (uncontrolled mode). */
  pages?: CanvasPage[]
  defaultPages?: CanvasPage[]
  onPagesChange?: (pages: CanvasPage[]) => void
  activePageId?: string
  onActivePageChange?: (id: string) => void

  people?: CanvasPerson[]
  currentPersonId?: string
  onPersonChange?: (id: string) => void

  onHome?: () => void
  joinLessonLabel?: string
  joinLessonDisabled?: boolean
  onJoinLesson?: () => void

  /** Shows the "Upload PDF file" item in the new-page menu. */
  onUploadPdf?: () => void
  /** Receives the chosen file and returns the URL inserted into the document. Default: data URL. */
  uploadMedia?: (file: File) => Promise<string>

  /** Defaults to true when `onRate` is given. */
  showRating?: boolean
  onRate?: (rating: number, comment: string) => void

  /**
   * Shared document (see collab.ts). Pages, text and whiteboards then live in it and merge
   * edits from other people; `pages`, `defaultPages` and `onPagesChange` are ignored.
   */
  collab?: CanvasCollab
  /** Live cursors of other participants on shared whiteboards (needs `collab`). */
  presence?: Presence
  /** Carets and selections of other participants on shared text pages (needs `collab`). */
  awareness?: Awareness
  /**
   * Live study sessions (needs `collab`): opening flashcards or a quiz shows it to the other
   * participants, and theirs show here.
   */
  live?: StudyLive
  /** Name and color on this participant's caret. */
  caretUser?: { name: string; color: string }
  /**
   * Show a page of a PDF page's document (0-based `spot`), e.g. the one a followed participant is
   * on. A new `seq` repeats the request.
   */
  pdfRequest?: { page: string; spot: number; seq: number } | null
  /**
   * Another page of a PDF page's document is shown (0-based): `byUser` when this participant
   * moved there, false when the canvas did (opening the PDF, following a request).
   */
  onPdfPageChange?: (page: string, spot: number, byUser: boolean) => void

  placeholder?: string
  editable?: boolean
  className?: string
}

const uid = () => (crypto.randomUUID?.() ?? Math.random().toString(36).slice(2))
// A watcher's study screen only shows someone else's progress.
const ignoreState = (_: StudyState | ((state: StudyState) => StudyState)) => {}
const readAsDataUrl = (file: File) => new Promise<string>((res, rej) => {
  const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(file)
})

export function LessonCanvas({
  pages: pagesProp, defaultPages, onPagesChange, activePageId, onActivePageChange,
  people = [], currentPersonId, onPersonChange,
  onHome, joinLessonLabel = 'Join lesson', joinLessonDisabled = true, onJoinLesson,
  onUploadPdf, uploadMedia = readAsDataUrl,
  showRating, onRate,
  collab, presence, awareness, live, caretUser, pdfRequest, onPdfPageChange, placeholder = DEFAULT_PLACEHOLDER, editable = true, className = '',
}: LessonCanvasProps) {
  // ----- pages (controlled or uncontrolled) -----
  const [innerPages, setInnerPages] = useState<CanvasPage[]>(() => defaultPages?.length ? defaultPages : [{ id: uid(), content: null }])
  const sharedPages = useCollabPages(collab)
  const pages = collab ? sharedPages : pagesProp ?? innerPages
  const pagesRef = useRef(pages); pagesRef.current = pages
  const setPages = useCallback((next: CanvasPage[]) => {
    if (!pagesProp) setInnerPages(next)
    onPagesChange?.(next)
  }, [pagesProp, onPagesChange])

  const [innerActive, setInnerActive] = useState(() => pages[pages.length - 1].id)
  const activeId = activePageId ?? innerActive
  const active = pages.find((p) => p.id === activeId) ?? pages[0]
  const whiteboard = active.kind === 'whiteboard'
  const pdfPage = active.kind === 'pdf'
  // Whiteboards and PDF pages keep their content apart from the text editor.
  const textPage = !whiteboard && !pdfPage
  const setActive = useCallback((id: string) => { setInnerActive(id); onActivePageChange?.(id) }, [onActivePageChange])

  const currentIdRef = useRef(active.id)
  currentIdRef.current = active.id
  const [session, setSession] = useState<{ page: string; study: StudySession } | null>(null)
  const studyToggle = useRef<HTMLButtonElement>(null)
  const study = session?.page === active.id ? session.study : null
  const openStudy: CanvasView['openStudy'] = (page, study) => {
    studyToggle.current = null
    setSession({ page, study })
  }
  // A study session opened from its card is live: the others in the meeting watch it.
  const liveRef = useRef(live); liveRef.current = live
  const openStudyPreview = useCallback<OpenStudy>((study, button) => {
    studyToggle.current = button
    const shared = liveRef.current
    if (shared) { setSession(null); shared.start(currentIdRef.current, study) }
    else setSession({ page: currentIdRef.current, study })
  }, [])
  useEffect(() => { setSession((current) => current?.page === active.id ? current : null) }, [active.id])
  const { own: ownLive, watching, offers } = useStudyLive(live)
  // Someone studying on their own is not pulled into another person's session.
  useEffect(() => { live?.setBusy(Boolean(session)) }, [live, session])
  // Leaving the page ends the session this participant leads.
  useEffect(() => {
    const own = live?.getSnapshot().own
    if (own && own.page !== active.id) live?.end()
  }, [live, active.id])
  // A watcher is taken to the page of the session (once it has synced), and leaves it by
  // going to another page.
  const watchedPage = useRef<{ id: string; arrived: boolean } | null>(null)
  useEffect(() => {
    if (!watching) { watchedPage.current = null; return }
    const onPage = active.id === watching.page
    const current = watchedPage.current
    if (current?.id === watching.id) {
      if (onPage) current.arrived = true
      else if (current.arrived) live?.leave()
      return
    }
    if (!pages.some((p) => p.id === watching.page)) return
    watchedPage.current = { id: watching.id, arrived: onPage }
    if (!onPage) setActive(watching.page)
  }, [live, watching?.id, watching?.page, active.id, pages])
  const [collapsed, setCollapsed] = useState(false)
  const [rateVisible, setRateVisible] = useState(showRating ?? Boolean(onRate))
  const [rateOpen, setRateOpen] = useState(false)
  const [formula, setFormula] = useState<null | { latex: string; pos?: number; kind: 'inline' | 'block' }>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const pdfRef = useRef<HTMLInputElement>(null)
  const [importing, setImporting] = useState(false)
  // Short message at the bottom of the card (PDF import problems).
  const [notice, setNotice] = useState<string | null>(null)
  useEffect(() => {
    if (!notice) return
    const t = window.setTimeout(() => setNotice(null), 6000)
    return () => clearTimeout(t)
  }, [notice])

  // ----- editor -----
  const editMath = useRef<(n: PMNode, pos: number, kind: 'inline' | 'block') => void>(() => {})
  editMath.current = (n, pos, kind) => setFormula({ latex: String(n.attrs.latex ?? ''), pos, kind })
  const extensions = useMemo(() => buildExtensions({ placeholder, onEditMath: (n, p, k) => editMath.current(n, p, k), onOpenStudy: openStudyPreview, history: !collab }), [placeholder, collab, openStudyPreview])
  // A shared text page binds the editor to its Yjs fragment (which also provides undo/redo).
  // Behind a whiteboard the (hidden) editor keeps ProseMirror's history: the toolbar renders once
  // with the previous editor when switching to a text page, and needs undo/redo to exist.
  const localExtensions = useMemo(() => (collab ? buildExtensions({ placeholder, onEditMath: (n, p, k) => editMath.current(n, p, k) }) : extensions), [collab, extensions, placeholder])
  // Read when an editor is created; later name changes go through updateUser (below).
  const caretUserRef = useRef(caretUser); caretUserRef.current = caretUser
  const editorExtensions = useMemo(() => (collab
    ? !textPage ? localExtensions : [
      ...extensions,
      Collaboration.configure({ fragment: collab.text(active.id) }),
      ...(awareness ? [CollaborationCaret.configure({ provider: { awareness }, user: caretUserRef.current ?? { name: 'Participant', color: '#4285f4' } })] : []),
    ]
    : extensions), [extensions, localExtensions, collab, textPage, active.id, awareness])

  // One editor instance per page: undo/redo history is isolated per page.
  const editor = useEditor({
    extensions: editorExtensions,
    editable,
    // Whiteboard pages keep their scene apart; the text editor only sees text pages.
    // Shared pages take their content from the Yjs fragment.
    ...(collab ? {} : { content: !textPage ? '' : active.content ?? '' }),
    immediatelyRender: true,
    editorProps: { attributes: { 'aria-label': 'Page content', spellcheck: 'true' } },
    onCreate: ({ editor: e }) => {
      if (!e.view.dom.querySelector('.lc-study-preview')) e.commands.focus('end')
    },
    onUpdate: ({ editor: e }) => {
      if (collab) return
      const json: JSONContent = e.getJSON()
      const id = currentIdRef.current
      setPages(pagesRef.current.map((p) => (p.id === id ? { ...p, content: json } : p)))
    },
  }, [editorExtensions, active.id])

  useEffect(() => { if (import.meta.env.DEV) (window as unknown as { __lcEditor?: unknown }).__lcEditor = editor }, [editor])
  useEffect(() => { editor?.setEditable(editable) }, [editor, editable])
  useEffect(() => {
    if (caretUser && editor && !editor.isDestroyed && editor.extensionManager.extensions.some((e) => e.name === 'collaborationCaret')) editor.commands.updateUser(caretUser)
  }, [editor, caretUser?.name, caretUser?.color])

  const boardApi = useRef<{ page: string; api: ExcalidrawImperativeAPI } | null>(null)
  const onBoardApi = useCallback((api: ExcalidrawImperativeAPI | null) => {
    if (api) boardApi.current = { page: active.id, api }
    else if (boardApi.current?.page === active.id) boardApi.current = null
  }, [active.id])
  const board = useMemo(() => whiteboard ? collab?.board(active.id) : undefined, [collab, whiteboard, active.id])
  // An editor can briefly outlive the selection that created it. Only expose it when
  // its collaboration binding is the fragment of the currently rendered page.
  const view = useRef<() => CanvasView>(() => ({ active: active.id, editor, board: null, editable, select: setActive, openStudy }))
  const tools = useMemo(() => collab ? canvasTools(collab, () => view.current()) : null, [collab])
  useLayoutEffect(() => {
    const binding = editor?.extensionManager.extensions.find((e) => e.name === 'collaboration')
    view.current = () => ({
      active: active.id, editable, select: setActive, openStudy, board: whiteboard && boardApi.current?.page === active.id ? boardApi.current.api : null,
      editor: collab && textPage && editor && !editor.isDestroyed && binding?.options.fragment === collab.text(active.id) ? editor : null,
    })
    tools?.opened(active.id)
  })
  useEffect(() => {
    if (!collab || !tools) return
    const stop = serveCanvas(tools.instance, tools.handle)
    collab.doc.on('update', tools.changed)
    return () => { stop(); collab.doc.off('update', tools.changed); tools.stop() }
  }, [collab, tools])

  // ----- actions -----
  const addPage = (kind: CanvasPageKind = 'text') => {
    // A PDF page starts from a file: pick it first (importPdf creates the page).
    if (kind === 'pdf') { if (!importing) pdfRef.current?.click(); return }
    if (collab) { setActive(collab.addPage(kind)); return }
    const page: CanvasPage = kind === 'whiteboard' ? { id: uid(), kind, content: null, scene: null } : { id: uid(), kind, content: null }
    setPages([...pages, page]); setActive(page.id)
  }
  const importPdf = async (file: File) => {
    const mb = (n: number) => Math.round(n / 1024 / 1024)
    if (file.size > MAX_PDF_BYTES) { setNotice(`This PDF is too large (${mb(file.size)} MB). The limit is ${mb(MAX_PDF_BYTES)} MB.`); return }
    setImporting(true)
    setNotice(null)
    try {
      // Everyone in the meeting receives the whole canvas: keep it within what the sync carries.
      if (collab && collab.byteSize() + file.size > MAX_DOC_BYTES) {
        setNotice('This canvas has no room for this PDF. Delete a PDF page or use a smaller file.')
        return
      }
      const bytes = new Uint8Array(await file.arrayBuffer())
      const { checkPdf } = await import('./pdf-engine')
      const problem = await checkPdf(bytes)
      if (problem) {
        setNotice(problem === 'password' ? 'This PDF is password-protected. Remove the password and try again.' : 'This file is not a PDF that can be opened.')
        return
      }
      const name = file.name.slice(0, 200)
      if (collab) { setActive(collab.addPage('pdf', { name, data: bytes })); return }
      const page: CanvasPage = { id: uid(), kind: 'pdf', content: null, scene: null, pdf: { name, data: bytesToBase64(bytes) } }
      setPages([...pagesRef.current, page]); setActive(page.id)
    } catch {
      setNotice('The PDF could not be read. Try again.')
    } finally {
      setImporting(false)
    }
  }
  const savePdfState = (id: string, pdfState: PdfState) => setPages(pagesRef.current.map((p) => (p.id === id ? { ...p, pdfState } : p)))
  const saveScene = (id: string, scene: WhiteboardScene) => setPages(pagesRef.current.map((p) => (p.id === id ? { ...p, scene } : p)))
  const dragPage = useCallback((event: DragEvent, page: CanvasPage, index: number) => startPageDrag(event.nativeEvent, page, index, extensions, collab), [extensions, collab])
  const deletePage = (id: string) => {
    if (pages.length <= 1) return
    if (collab) {
      if (id === activeId) setActive(pages[Math.max(0, pages.findIndex((p) => p.id === id) - 1)].id)
      collab.deletePage(id)
      return
    }
    const i = pages.findIndex((p) => p.id === id)
    const next = pages.filter((p) => p.id !== id)
    setPages(next)
    if (id === activeId) setActive(next[Math.max(0, i - 1)].id)
  }
  const onFile = async (file: File) => {
    if (!editor) return
    const src = await uploadMedia(file)
    if (file.type.startsWith('image/')) editor.chain().focus().setImage({ src, alt: file.name }).run()
    else if (file.type.startsWith('video/')) editor.chain().focus().insertMedia({ src, kind: 'video' }).run()
    else if (file.type.startsWith('audio/')) editor.chain().focus().insertMedia({ src, kind: 'audio' }).run()
  }
  const submitFormula = (latex: string) => {
    if (!editor || !formula) return
    const c = editor.chain().focus()
    if (formula.pos !== undefined) {
      if (formula.kind === 'block') c.updateBlockMath({ latex, pos: formula.pos }).run()
      else c.updateInlineMath({ latex, pos: formula.pos }).run()
    } else c.insertInlineMath({ latex }).run()
    setFormula(null)
  }

  // ----- person -----
  const restoreStudyFocus = (title: string) => requestAnimationFrame(() => {
    const original = studyToggle.current
    const buttons = editor?.view.dom.querySelectorAll<HTMLButtonElement>('.lc-study-preview__open')
    const button = original?.isConnected ? original : Array.from(buttons ?? []).find((item) => item.dataset.studyTitle === title) ?? buttons?.[0]
    button?.focus()
  })
  const studyView = watching && live ? (
    <StudyMode key={watching.id} title={watching.title} blocks={watching.blocks} state={watching.state} setState={ignoreState}
      live={{ role: 'watcher', name: watching.name, watchers: watching.watchers, help: (patch) => live.help(patch) }}
      close={() => live.leave()} />
  ) : ownLive && live && ownLive.page === active.id ? (
    <StudyMode key={ownLive.id} title={ownLive.title} blocks={ownLive.blocks} state={ownLive.state} setState={live.setState}
      live={{ role: 'leader', watchers: ownLive.watchers }}
      close={() => { live.end(); restoreStudyFocus(ownLive.title) }} />
  ) : study ? (
    <LocalStudyMode key={JSON.stringify([active.id, study.blocks])} title={study.title} blocks={study.blocks}
      close={() => { setSession(null); restoreStudyFocus(study.title) }} />
  ) : null
  const offer = !studyView ? offers[0] : undefined

  const person = people.find((p) => p.id === currentPersonId) ?? people[0]
  // The header only appears when the host app wires one of its actions.
  const hasHeader = Boolean(onHome || person || onJoinLesson)
  const [personMenu, setPersonMenu] = useState(false)
  const personRef = useRef<HTMLButtonElement>(null)

  return (
    <div className={`lc-root${hasHeader ? ' lc-root--header' : ''} ${className}`}>
      {hasHeader && <header className="lc-header">
        {onHome && <button type="button" className="lc-icon-btn lc-icon-btn--outlined" aria-label="Home" onClick={onHome}>
          <Icon name="home" />
        </button>}
        {person && (
          <>
            <button ref={personRef} type="button" className="lc-person" aria-label={`Switch tutor, currently ${person.name}`}
              aria-haspopup="menu" aria-expanded={personMenu} onClick={() => setPersonMenu((v) => !v)}>
              {person.avatarUrl
                ? <img className="lc-person__avatar" src={person.avatarUrl} alt="" />
                : <span className="lc-person__avatar" aria-hidden="true">{person.name.slice(0, 1)}</span>}
              <span className="lc-person__name">{person.name}</span>
              <Icon name="keyboardArrowDown" size={18} />
            </button>
            <Popover anchorRef={personRef} open={personMenu} onClose={() => setPersonMenu(false)} role="menu" ariaLabel="Tutors" className="lc-menu">
              {people.map((p) => (
                <button key={p.id} type="button" role="menuitemradio" aria-checked={p.id === person.id} className="lc-menu__item"
                  onClick={() => { onPersonChange?.(p.id); setPersonMenu(false) }}>
                  {p.name}
                </button>
              ))}
            </Popover>
          </>
        )}
        <div className="lc-header__spacer" />
        {onJoinLesson && <button type="button" className="lc-btn" disabled={joinLessonDisabled} onClick={onJoinLesson}>{joinLessonLabel}</button>}
      </header>}

      <div className={`lc-body${collapsed ? ' lc-body--collapsed' : ''}`}>
        <PagesSidebar pages={pages} activeId={active.id} collapsed={collapsed} extensions={extensions}
          onSelect={setActive} onAdd={addPage} onDelete={deletePage} onUploadPdf={onUploadPdf} onToggle={() => setCollapsed((v) => !v)} onDragPage={dragPage} />

        <section className="lc-card" aria-label={`Page ${pages.indexOf(active) + 1}${whiteboard ? ', whiteboard' : pdfPage ? ', PDF' : ''}`}>
          {pdfPage && !watching ? (
            <ErrorBoundary key={active.id} label="PDF viewer">
            <Suspense fallback={<div className="lc-whiteboard lc-whiteboard--loading">Loading PDF…</div>}>
              <PdfBoard key={active.id} pageId={active.id} file={active.pdf}
                {...(collab
                  ? { shared: { annots: collab.pdfAnnots(active.id), form: collab.pdfForm(active.id) }, presence }
                  : { state: active.pdfState ?? null, onStateChange: (pdfState: PdfState) => savePdfState(active.id, pdfState) })}
                me={caretUser ? { id: caretUser.name, name: caretUser.name } : undefined}
                request={pdfRequest?.page === active.id ? pdfRequest : null}
                onPageChange={(spot, byUser) => onPdfPageChange?.(active.id, spot, byUser)} />
            </Suspense>
            </ErrorBoundary>
          ) : whiteboard && !watching ? (
            <ErrorBoundary key={active.id} label="whiteboard">
            <Suspense fallback={<div className="lc-whiteboard lc-whiteboard--loading">Loading whiteboard…</div>}>
              {collab
                ? <Whiteboard key={active.id} board={board} onApi={onBoardApi} pageId={active.id} presence={presence} />
                : <Whiteboard key={active.id} scene={active.scene} onChange={(scene) => saveScene(active.id, scene)} />}
            </Suspense>
            </ErrorBoundary>
          ) : !textPage ? studyView : (
            <>
              <div className="lc-study-editor" hidden={Boolean(studyView)}>
                {editor && editable && (
                  <Toolbar editor={editor} onInsertMedia={() => fileRef.current?.click()} onInsertFormula={() => setFormula({ latex: '', kind: 'inline' })} />
                )}
                <div className="lc-editor-scroll" onClick={(e) => { if (e.target === e.currentTarget) editor?.commands.focus('end') }}>
                  <EditorContent editor={editor} />
                </div>
              </div>
              {studyView}
            </>
          )}
          {offer && live && (
            <div className="lc-live-offer" role="status">
              <Icon name="visibility" size={18} />
              <span><strong>{offer.name}</strong> is studying “{offer.title}”</span>
              <button type="button" className="lc-pill lc-pill--tonal" onClick={() => live.watch(offer.leader!)}>Watch</button>
            </div>
          )}
          {(notice || importing) && (
            <div className="lc-snackbar" role="status">
              <span>{importing ? 'Opening the PDF…' : notice}</span>
              {!importing && (
                <button type="button" className="lc-icon-btn lc-icon-btn--sm" aria-label="Dismiss" onClick={() => setNotice(null)}>
                  <Icon name="close" size={18} />
                </button>
              )}
            </div>
          )}
          {rateVisible && (
            <div className="lc-rate">
              <button type="button" className="lc-btn lc-rate__main" onClick={() => setRateOpen(true)}>
                <Icon name="rateReview" />
                Rate Canvas
              </button>
              <button type="button" className="lc-icon-btn lc-rate__close" aria-label="Dismiss Rate Canvas" onClick={() => setRateVisible(false)}>
                <Icon name="close" />
              </button>
            </div>
          )}
        </section>
      </div>

      <input ref={fileRef} type="file" accept="image/*,video/*,audio/*" hidden
        onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f); e.target.value = '' }} />
      <input ref={pdfRef} type="file" accept="application/pdf,.pdf" hidden
        onChange={(e) => { const f = e.target.files?.[0]; if (f) void importPdf(f); e.target.value = '' }} />
      {formula && <FormulaDialog initial={formula.latex} onSubmit={submitFormula} onClose={() => setFormula(null)} />}
      {rateOpen && <RateDialog onClose={() => setRateOpen(false)} onSubmit={(r, c) => { onRate?.(r, c); setRateOpen(false); setRateVisible(false) }} />}
    </div>
  )
}
