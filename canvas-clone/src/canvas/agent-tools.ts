import { getSchema, type Editor, type JSONContent } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { prosemirrorJSONToYXmlFragment } from '@tiptap/y-tiptap'
import { buildExtensions } from './extensions'
import { isStudyBlock, isStudyProposal, studyBlockText } from './study-blocks'
import type { StudySession } from './StudyPreview'
import { whiteboardPng } from './page-drag'
import { encodePicture, pdfPictures } from './visual-context'
import * as Y from 'yjs'
import type { CanvasCollab, ExcalidrawLike } from './collab'
import { MAX_CONTEXT, pageLabel, validExcerpt, validStudyTitle, validText, type CanvasRequest, type PageHistory, type PageRef, type PageVersion, type Snapshot } from './agent-protocol'

export interface CanvasView {
  active: string
  editor: Editor | null
  board: ExcalidrawImperativeAPI | null
  editable: boolean
  select(id: string): void
  openStudy(id: string, study: StudySession): void
}

// Serialize only visible fields. Never include src, files, links, customData or PDF bytes.
function capture(collab: CanvasCollab, view: CanvasView | null, page: PageRef): Snapshot {
  const limits = new Set<string>()
  let content = '', truncated = false, visited = 0
  function add(text: string) {
    const left = MAX_CONTEXT - content.length
    if (text.length > left) truncated = true
    content += text.slice(0, left)
  }
  function visit(node: JSONContent) {
    if (truncated || ++visited > 6000) { truncated = true; return }
    if (node.type === 'text') add(node.text ?? '')
    else if (node.type === 'inlineMath' || node.type === 'blockMath') add(String(node.attrs?.latex ?? ''))
    else if (node.type === 'image') limits.add('Embedded images were not read.')
    else if (node.type === 'media') limits.add('Audio and video were not read.')
    else if (node.type === 'blockquote' && isStudyBlock(node.attrs?.study)) {
      add(studyBlockText(node.attrs.study) + '\n')
      return
    }
    else if (node.type === 'hardBreak') add('\n')
    for (const child of node.content ?? []) { visit(child); if (truncated) break }
    if (['paragraph', 'heading', 'tableRow', 'codeBlock', 'listItem'].includes(node.type ?? '')) add('\n')
  }
  if (page.kind === 'pdf') limits.add('PDF contents were not read. Drag the PDF into the chat to attach it.')
  else if (page.kind === 'text') {
    const json = view?.active === page.id && view.editor ? view.editor.getJSON() : collab.textJSON(page.id)
    if (json) visit(json)
  } else {
    const elements = view?.active === page.id && view.board
      ? view.board.getSceneElements() : collab.board(page.id).elements.values()
    for (const e of elements) {
      if (e.isDeleted) continue
      if (++visited > 300) { truncated = true; break }
      const type = String(e.type)
      const position = `(${Math.round(Number(e.x) || 0)}, ${Math.round(Number(e.y) || 0)})`
      add(`${type} ${position}`)
      if (e.type === 'text' && typeof e.text === 'string') { add(' '); add(e.text) }
      else if (e.type === 'image') limits.add('Image pixels were not read.')
      else limits.add('Shapes and drawings are described by type and position only.')
      add('\n')
      if (truncated) break
    }
  }
  return { page, content: content.trimEnd(), truncated, limitations: [...limits] }
}

/**
 * Plain text of a document with the position of each character, laid out like `capture`
 * (blocks joined by line breaks) so excerpts the model copies from a snapshot can be found.
 * Separators map to -1. Interactive study blocks and inline atoms are opaque to keep them intact.
 */
function textMap(doc: PMNode) {
  let text = ''
  const pos: number[] = []
  const push = (chars: string, at: number) => { for (let i = 0; i < chars.length; i++) { text += chars[i]; pos.push(at < 0 ? -1 : at + i) } }
  doc.descendants((node, p) => {
    if (node.type.name === 'blockquote' && isStudyBlock(node.attrs.study)) { if (text) push('\n', -1); push('￼', -1); return false }
    if (!node.isTextblock) return true
    if (text) push('\n', -1)
    node.forEach((child, offset) => {
      const at = p + 1 + offset
      if (child.isText) push(child.text ?? '', at)
      else push(child.type.name === 'hardBreak' ? '\n' : '￼', at)
    })
    return false
  })
  return { text, pos }
}

/** The single occurrence of `find`, as a document range. */
function locate(doc: PMNode, find: string) {
  const { text, pos } = textMap(doc)
  const needle = find.replace(/\r\n?/g, '\n')
  const at = text.indexOf(needle)
  if (at < 0) throw new Error('That text is not on the page. Copy the excerpt exactly from the latest page contents.')
  const again = text.indexOf(needle, at + 1)
  if (again >= 0) throw new Error('That text appears more than once on the page. Include more surrounding words so it is unique.')
  let first = at, last = at + needle.length - 1
  while (first <= last && pos[first] < 0) first++
  while (last >= first && pos[last] < 0) last--
  if (first > last) throw new Error('Choose an excerpt that contains text.')
  return { from: pos[first], to: pos[last] + 1 }
}

const paragraphs = (text: string) => text.replace(/\r\n?/g, '\n').split('\n')
  .map((line) => ({ type: 'paragraph', content: line ? [{ type: 'text', text: line }] : [] }))

export function canvasTools(collab: CanvasCollab, getView: () => CanvasView) {
  const instance = crypto.randomUUID()
  const find = (id: string) => {
    const page = collab.pageRefs().find((p) => p.id === id)
    if (!page) throw new Error('That page was removed. Select a page and ask again.')
    return page
  }
  const MAX_VERSIONS = 5
  const HISTORY_CHARS = 4000
  let history: { id: string; visit: string; sequence: number; versions: { sequence: number; version: PageVersion }[] } | undefined
  let timer = 0

  function stop() { clearTimeout(timer); timer = 0 }
  function record(page: PageRef, snapshot?: Snapshot) {
    if (!history || history.id !== page.id || page.kind === 'pdf') return
    snapshot ??= capture(collab, null, page)
    const content = snapshot.content.slice(0, HISTORY_CHARS)
    const truncated = snapshot.truncated || snapshot.content.length > HISTORY_CHARS
    const previous = history.versions.at(-1)?.version
    if (previous?.content === content && previous.truncated === truncated) return
    history.versions.push({ sequence: ++history.sequence, version: { at: Date.now(), content, truncated } })
    // Preserve the opening snapshot plus the most recent changes.
    if (history.versions.length > MAX_VERSIONS) history.versions.splice(1, 1)
  }
  function opened(id: string) {
    if (history?.id === id) return
    stop()
    history = { id, visit: crypto.randomUUID(), sequence: 0, versions: [] }
    const page = collab.pageRefs().find((page) => page.id === id)
    if (page) record(page)
  }
  function changed() {
    if (timer || !history) return
    timer = window.setTimeout(() => {
      timer = 0
      const page = collab.pageRefs().find((page) => page.id === history?.id)
      if (page) record(page)
    }, 450)
  }
  function readHistory(id: string, visit: string, through: number): PageHistory {
    const current = history
    if (!current || current.id !== id || current.visit !== visit || getView().active !== id) {
      return { versions: [], omitted: false, limitation: 'The active page changed. Ask again on the chosen page.' }
    }
    if (find(id).kind === 'pdf') {
      return { versions: [], omitted: false, limitation: 'PDF change history is unavailable.' }
    }
    const versions = current.versions.filter((entry) => entry.sequence <= through).map((entry) => entry.version)
    return {
      versions, omitted: current.sequence > current.versions.length,
      limitation: 'This is a sampled history from this visit. It compares text, formulas and board element types, positions and labels. It does not track formatting, image pixels or authors.',
    }
  }

  async function handle(req: CanvasRequest) {
    const view = getView()
    switch (req.op) {
      case 'capture': {
        const page = find(view.active), snapshot = capture(collab, view, page)
        opened(page.id)
        record(page, snapshot)
        const historyMarker = history ? { visit: history.visit, through: history.sequence } : undefined
        const pictures: string[] = []
        try {
          if (page.kind === 'pdf') {
            const picture = await pdfPictures.get(page.id)?.()
            if (!picture) throw new Error('PDF viewer is still loading.')
            const bitmap = await createImageBitmap(picture.blob)
            try { pictures.push(encodePicture(bitmap, bitmap.width, bitmap.height)) } finally { bitmap.close() }
            snapshot.pdfPage = picture.number
            snapshot.content = `Image of PDF page ${picture.number}.`
            snapshot.limitations = []
          } else if (page.kind === 'whiteboard') {
            const board = collab.board(page.id)
            const elements = view.board?.getSceneElements() ?? [...board.elements.values()]
            const files = view.board?.getFiles() ?? Object.fromEntries(board.files.entries())
            const scene = { elements: structuredClone(elements), files: { ...files } }
            if (scene.elements.length) {
              // Copy the visible drawing layer before awaiting export. Excalidraw can unmount
              // or display a different page while export runs. Skip the interactive overlays.
              const layer = view.board && document.querySelector<HTMLCanvasElement>('.lc-card .lc-whiteboard__board canvas.excalidraw__canvas.static')
              let viewport: string | undefined
              if (layer?.width && layer.height) {
                try { viewport = encodePicture(layer, layer.width, layer.height) } catch { /* use the scene export */ }
              }
              try {
                const url = await whiteboardPng(scene)
                if (!url) throw new Error('The board export was empty.')
                const image = new Image()
                image.src = url
                await image.decode()
                pictures.push(encodePicture(image, image.naturalWidth, image.naturalHeight))
                snapshot.limitations = []
              } catch (error) {
                if (!viewport) throw error
                pictures.push(viewport)
                snapshot.limitations = ['The image shows the visible area of the board.']
              }
            }
          } else {
            const images = (view.editor?.view.dom ?? document.querySelector('.lc-card .ProseMirror'))?.querySelectorAll<HTMLImageElement>('img[src]:not(.ProseMirror-separator)') ?? []
            for (const img of Array.from(images).slice(0, 3)) {
              if (!img.complete) await img.decode()
              pictures.push(encodePicture(img, img.naturalWidth, img.naturalHeight))
            }
            if (images.length) snapshot.limitations = snapshot.limitations.filter((line) => line !== 'Embedded images were not read.')
            if (images.length > 3) { snapshot.truncated = true; snapshot.limitations.push('Only the first three images are included.') }
          }
        } catch (error) { snapshot.limitations.push('Visual capture unavailable: ' + (error instanceof Error ? error.name + ' ' + error.message.slice(0, 160) : 'rendering failed')) }
        return { instance, snapshot, pictures, history: historyMarker }
      }
      case 'history': return readHistory(req.id, req.visit, req.through)
      case 'pages': return collab.pageRefs()
      case 'read': return capture(collab, view, find(req.id))
      case 'search': {
        if (typeof req.query !== 'string' || !req.query.trim() || req.query.length > 120) throw new Error('Enter a short search term.')
        const pages = collab.pageRefs()
        const excerpts: { page: PageRef; text: string }[] = []
        let partial = pages.length > 100
        for (const p of pages.slice(0, 100)) {
          const s = capture(collab, view, p)
          partial ||= s.truncated || !!s.limitations.length
          const i = s.content.toLowerCase().indexOf(req.query.toLowerCase())
          if (i < 0) continue
          excerpts.push({ page: p, text: s.content.slice(Math.max(0, i - 200), i + req.query.length + 200) })
          if (excerpts.length === 6) { partial = true; break }
        }
        return { excerpts, partial }
      }
      case 'apply_study': {
        const { study } = req
        if (!isStudyProposal(study)) throw new Error('The study blocks are invalid.')
        const source = find(req.page.id)
        if (!view.editable || view.active !== source.id || source.kind !== req.page.kind || source.number !== req.page.number) {
          throw new Error('The active page changed. Request a new preview.')
        }
        const content: JSONContent[] = [
          { type: 'heading', attrs: { level: study.placement === 'new_page' ? 1 : 2 }, content: [{ type: 'text', text: study.title }] },
          ...study.blocks.map((block) => ({
            type: 'blockquote', attrs: { study: block },
            content: studyBlockText(block).split('\n').map((text) => ({
              type: 'paragraph', content: text ? [{ type: 'text', text }] : [],
            })),
          })),
        ]
        if (study.placement === 'active_page') {
          const editor = view.editor
          if (source.kind !== 'text' || !editor) throw new Error('Study blocks can be inserted into a text page.')
          if (!editor.commands.insertContentAt(editor.state.doc.content.size, content)) throw new Error('The editor rejected the study blocks.')
          view.openStudy(source.id, study)
          return source
        }
        const schema = getSchema(buildExtensions({ placeholder: '', onEditMath: () => {} }))
        let id = ''
        collab.doc.transact(() => {
          id = collab.addPage('text')
          prosemirrorJSONToYXmlFragment(schema, { type: 'doc', content }, collab.text(id))
        }, 'canvas-agent')
        view.select(id)
        view.openStudy(id, study)
        return find(id)
      }
      case 'apply': {
        const studyTitle = req.edit === 'create_study_page' ? req.title : undefined
        if (req.edit === 'create_study_page' && !validStudyTitle(studyTitle)) throw new Error('The study page needs a short, single-line title.')
        if (!validText(req.text)) throw new Error('The proposed text is empty or too long.')
        // Load Excalidraw before the final checks. No await between checking and writing.
        const boardTools = req.edit === 'add_board_text' ? await import('@excalidraw/excalidraw') : null
        const current = getView(), target = find(req.page.id)
        if (!current.editable || target.kind !== req.page.kind || target.number !== req.page.number ||
            (req.requireActive && current.active !== target.id)) throw new Error('The destination changed. Request a new preview.')
        if (req.edit === 'add_board_text' && target.kind === 'whiteboard' && boardTools) {
          const board = collab.board(target.id)
          const live = current.active === target.id ? current.board : null
          let y = 32
          for (const el of live?.getSceneElements() ?? board.elements.values()) {
            if (!el.isDeleted) y = Math.max(y, Number(el.y || 0) + Number(el.height || 0) + 24)
          }
          const [el] = boardTools.convertToExcalidrawElements([{ type: 'text', text: req.text, x: 32, y }])
          if (live) {
            live.updateScene({ elements: [...live.getSceneElementsIncludingDeleted(), el], captureUpdate: boardTools.CaptureUpdateAction.IMMEDIATELY })
            live.scrollToContent(el)
          }
          board.doc.transact(() => board.elements.set(el.id, structuredClone(el) as unknown as ExcalidrawLike), 'canvas-agent')
          return target
        }
        const createsPage = req.edit === 'create_text_page' || req.edit === 'create_study_page'
        if (!createsPage && !(req.edit === 'append_text' && target.kind === 'text')) {
          throw new Error(`This operation cannot edit ${pageLabel(target)}.`)
        }
        const lines = req.text.replace(/\r\n?/g, '\n').split('\n')
        if (req.edit === 'append_text' && current.active === target.id && current.editor) {
          const e = current.editor
          const nodes = lines.map((text) => ({ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] }))
          if (!e.commands.insertContentAt(e.state.doc.content.size, nodes)) throw new Error('The editor rejected this insertion.')
          return target
        }
        const schema = studyTitle ? getSchema(buildExtensions({ placeholder: '', onEditMath: () => {} })) : null
        // Inactive/new pages have no mounted editor. Append schema-valid paragraphs to the
        // same shared fragment. Creating the page and its content is one Yjs transaction.
        let id = target.id
        collab.doc.transact(() => {
          if (createsPage) id = collab.addPage('text')
          if (studyTitle && schema) {
            prosemirrorJSONToYXmlFragment(schema, {
              type: 'doc',
              content: [
                { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: studyTitle }] },
                ...lines.map((text) => ({ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] })),
              ],
            }, collab.text(id))
            return
          }
          const paragraphs = lines.map((text) => {
            const p = new Y.XmlElement('paragraph')
            if (text) p.insert(0, [new Y.XmlText(text)])
            return p
          })
          collab.text(id).push(paragraphs)
        }, 'canvas-agent')
        if (createsPage) current.select(id)
        return find(id)
      }
      case 'revise': {
        const { mode, find: excerpt, text } = req
        if (!validExcerpt(excerpt) || !validExcerpt(text) || (mode === 'replace' ? !excerpt.trim() : !text.trim())) {
          throw new Error('The edit is empty or too long.')
        }
        const boardTools = req.page.kind === 'whiteboard' ? await import('@excalidraw/excalidraw') : null
        const current = getView(), target = find(req.page.id)
        if (!current.editable || target.kind !== req.page.kind || target.number !== req.page.number) throw new Error('The destination changed. Ask again.')
        if (target.kind === 'text') {
          const e = current.active === target.id ? current.editor : null
          if (!e) throw new Error(`Open ${pageLabel(target)} to edit it.`)
          if (mode === 'insert') {
            // New paragraphs go after the top-level block that holds the anchor.
            const at = excerpt.trim() ? e.state.doc.resolve(locate(e.state.doc, excerpt).to).after(1) : 0
            if (!e.commands.insertContentAt(at, paragraphs(text))) throw new Error('The editor rejected this insertion.')
          } else {
            const { from, to } = locate(e.state.doc, excerpt)
            if (text.includes('\n')) {
              if (!e.commands.insertContentAt({ from, to }, paragraphs(text))) throw new Error('The editor rejected this change.')
            } else {
              const tr = e.state.tr
              if (text) tr.insertText(text, from, to); else tr.delete(from, to)
              e.view.dispatch(tr.scrollIntoView())
            }
          }
          return capture(collab, getView(), target)
        }
        if (target.kind !== 'whiteboard' || !boardTools) throw new Error(`${pageLabel(target)} cannot be edited.`)
        const board = collab.board(target.id)
        const live = current.active === target.id ? current.board : null
        const all = live ? [...live.getSceneElementsIncludingDeleted()] as unknown as ExcalidrawLike[] : [...board.elements.values()]
        const texts = all.filter((el) => !el.isDeleted && el.type === 'text' && typeof el.text === 'string')
        let anchor: ExcalidrawLike | undefined
        if (excerpt.trim()) {
          const needle = excerpt.replace(/\r\n?/g, '\n').trim()
          const hits = texts.filter((el) => (el.text as string).includes(needle))
          if (!hits.length) throw new Error('No text on the board contains that excerpt. Copy it exactly from the latest board contents.')
          if (hits.length > 1) throw new Error('Several texts on the board contain that excerpt. Include more of the words so it is unique.')
          anchor = hits[0]
        }
        const changes: ExcalidrawLike[] = []
        const bump = (el: ExcalidrawLike, extra: Record<string, unknown>) =>
          ({ ...structuredClone(el), ...extra, version: el.version + 1, versionNonce: Math.floor(Math.random() * 2 ** 31), updated: Date.now() }) as ExcalidrawLike
        const make = (value: string, x: number, y: number, like?: ExcalidrawLike) => boardTools.convertToExcalidrawElements([{
          type: 'text', text: value, x, y,
          ...(like ? { fontSize: like.fontSize, fontFamily: like.fontFamily, strokeColor: like.strokeColor, textAlign: like.textAlign, angle: like.angle } : {}),
        } as never])[0] as unknown as ExcalidrawLike
        if (mode === 'insert') {
          let x = 32, y = 32
          if (anchor) { x = Number(anchor.x) || 0; y = (Number(anchor.y) || 0) + (Number(anchor.height) || 0) + 16 }
          else for (const el of all) if (!el.isDeleted) y = Math.max(y, Number(el.y || 0) + Number(el.height || 0) + 24)
          changes.push(make(text.replace(/\r\n?/g, '\n'), x, y))
        } else {
          if (!anchor) throw new Error('Name the board text to change.')
          if (anchor.containerId) throw new Error('Text inside a shape cannot be edited yet. Edit a standalone text instead.')
          const next = (anchor.text as string).replace(excerpt.replace(/\r\n?/g, '\n').trim(), text.replace(/\r\n?/g, '\n'))
          changes.push(bump(anchor, { isDeleted: true }))
          if (next.trim()) changes.push(make(next, Number(anchor.x) || 0, Number(anchor.y) || 0, anchor))
        }
        if (live) {
          const ids = new Set(changes.map((el) => el.id))
          live.updateScene({ elements: [...all.filter((el) => !ids.has(el.id)), ...changes] as never, captureUpdate: boardTools.CaptureUpdateAction.IMMEDIATELY })
        }
        board.doc.transact(() => { for (const el of changes) board.elements.set(el.id, structuredClone(el)) }, 'canvas-agent')
        return capture(collab, getView(), target)
      }
      default: throw new Error('Unknown Canvas operation.')
    }
  }
  return { instance, handle, opened, changed, stop }
}
