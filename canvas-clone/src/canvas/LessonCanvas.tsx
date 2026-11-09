import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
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
import { Toolbar } from './Toolbar'
import { PagesSidebar } from './PagesSidebar'
import { Popover } from './Popover'
import { FormulaDialog, RateDialog } from './Dialogs'
import { DEFAULT_PLACEHOLDER } from './constants'
import { useCollabPages, type CanvasCollab } from './collab'
import type { Presence } from '../sync/presence'
import type { CanvasPage, CanvasPerson, WhiteboardScene } from './types'

const Whiteboard = lazy(() => import('./Whiteboard'))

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
  /** Name and color on this participant's caret. */
  caretUser?: { name: string; color: string }

  placeholder?: string
  editable?: boolean
  className?: string
}

const uid = () => (crypto.randomUUID?.() ?? Math.random().toString(36).slice(2))
const readAsDataUrl = (file: File) => new Promise<string>((res, rej) => {
  const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(file)
})

export function LessonCanvas({
  pages: pagesProp, defaultPages, onPagesChange, activePageId, onActivePageChange,
  people = [], currentPersonId, onPersonChange,
  onHome, joinLessonLabel = 'Join lesson', joinLessonDisabled = true, onJoinLesson,
  onUploadPdf, uploadMedia = readAsDataUrl,
  showRating, onRate,
  collab, presence, awareness, caretUser, placeholder = DEFAULT_PLACEHOLDER, editable = true, className = '',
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
  const setActive = useCallback((id: string) => { setInnerActive(id); onActivePageChange?.(id) }, [onActivePageChange])

  const [collapsed, setCollapsed] = useState(false)
  const [rateVisible, setRateVisible] = useState(showRating ?? Boolean(onRate))
  const [rateOpen, setRateOpen] = useState(false)
  const [formula, setFormula] = useState<null | { latex: string; pos?: number; kind: 'inline' | 'block' }>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  // ----- editor -----
  const editMath = useRef<(n: PMNode, pos: number, kind: 'inline' | 'block') => void>(() => {})
  editMath.current = (n, pos, kind) => setFormula({ latex: String(n.attrs.latex ?? ''), pos, kind })
  const extensions = useMemo(() => buildExtensions({ placeholder, onEditMath: (n, p, k) => editMath.current(n, p, k), history: !collab }), [placeholder, collab])
  // A shared text page binds the editor to its Yjs fragment (which also provides undo/redo).
  // Behind a whiteboard the (hidden) editor keeps ProseMirror's history: the toolbar renders once
  // with the previous editor when switching to a text page, and needs undo/redo to exist.
  const localExtensions = useMemo(() => (collab ? buildExtensions({ placeholder, onEditMath: (n, p, k) => editMath.current(n, p, k) }) : extensions), [collab, extensions, placeholder])
  // Read when an editor is created; later name changes go through updateUser (below).
  const caretUserRef = useRef(caretUser); caretUserRef.current = caretUser
  const editorExtensions = useMemo(() => (collab
    ? whiteboard ? localExtensions : [
      ...extensions,
      Collaboration.configure({ fragment: collab.text(active.id) }),
      ...(awareness ? [CollaborationCaret.configure({ provider: { awareness }, user: caretUserRef.current ?? { name: 'Participant', color: '#4285f4' } })] : []),
    ]
    : extensions), [extensions, localExtensions, collab, whiteboard, active.id, awareness])

  // One editor instance per page: undo/redo history is isolated per page.
  const currentIdRef = useRef(active.id)
  currentIdRef.current = active.id
  const editor = useEditor({
    extensions: editorExtensions,
    editable,
    // Whiteboard pages keep their scene apart; the text editor only sees text pages.
    // Shared pages take their content from the Yjs fragment.
    ...(collab ? {} : { content: whiteboard ? '' : active.content ?? '' }),
    immediatelyRender: true,
    autofocus: 'end',
    editorProps: { attributes: { 'aria-label': 'Page content', spellcheck: 'true' } },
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

  // ----- actions -----
  const addPage = (kind: 'text' | 'whiteboard' = 'text') => {
    if (collab) { setActive(collab.addPage(kind)); return }
    const page: CanvasPage = kind === 'whiteboard' ? { id: uid(), kind, content: null, scene: null } : { id: uid(), kind, content: null }
    setPages([...pages, page]); setActive(page.id)
  }
  const saveScene = (id: string, scene: WhiteboardScene) => setPages(pagesRef.current.map((p) => (p.id === id ? { ...p, scene } : p)))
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
          onSelect={setActive} onAdd={addPage} onDelete={deletePage} onUploadPdf={onUploadPdf} onToggle={() => setCollapsed((v) => !v)} />

        <section className="lc-card" aria-label={`Page ${pages.indexOf(active) + 1}${whiteboard ? ', whiteboard' : ''}`}>
          {whiteboard ? (
            <Suspense fallback={<div className="lc-whiteboard lc-whiteboard--loading">Loading whiteboard…</div>}>
              {collab
                ? <Whiteboard key={active.id} board={collab.board(active.id)} pageId={active.id} presence={presence} />
                : <Whiteboard key={active.id} scene={active.scene} onChange={(scene) => saveScene(active.id, scene)} />}
            </Suspense>
          ) : (
            <>
              {editor && editable && (
                <Toolbar editor={editor} onInsertMedia={() => fileRef.current?.click()} onInsertFormula={() => setFormula({ latex: '', kind: 'inline' })} />
              )}
              <div className="lc-editor-scroll" onClick={(e) => { if (e.target === e.currentTarget) editor?.commands.focus('end') }}>
                <EditorContent editor={editor} />
              </div>
            </>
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
      {formula && <FormulaDialog initial={formula.latex} onSubmit={submitFormula} onClose={() => setFormula(null)} />}
      {rateOpen && <RateDialog onClose={() => setRateOpen(false)} onSubmit={(r, c) => { onRate?.(r, c); setRateOpen(false); setRateVisible(false) }} />}
    </div>
  )
}
