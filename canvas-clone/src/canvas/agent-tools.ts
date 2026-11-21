import type { Editor, JSONContent } from '@tiptap/core'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { whiteboardPng } from './page-drag'
import { encodePicture, pdfPictures } from './visual-context'
import * as Y from 'yjs'
import type { CanvasCollab, ExcalidrawLike } from './collab'
import { MAX_CONTEXT, pageLabel, validText, type CanvasRequest, type PageRef, type Snapshot } from './agent-protocol'

export interface CanvasView {
  active: string
  editor: Editor | null
  board: ExcalidrawImperativeAPI | null
  editable: boolean
  select(id: string): void
}

// Serialize only visible fields. Never include src, files, links, customData or PDF bytes.
function capture(collab: CanvasCollab, view: CanvasView, page: PageRef): Snapshot {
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
    else if (node.type === 'hardBreak') add('\n')
    for (const child of node.content ?? []) { visit(child); if (truncated) break }
    if (['paragraph', 'heading', 'tableRow', 'codeBlock', 'listItem'].includes(node.type ?? '')) add('\n')
  }
  if (page.kind === 'pdf') limits.add('PDF contents were not read. Drag the PDF into the chat to attach it.')
  else if (page.kind === 'text') {
    const json = view.active === page.id && view.editor ? view.editor.getJSON() : collab.textJSON(page.id)
    if (json) visit(json)
  } else {
    const elements = view.active === page.id && view.board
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

export function canvasTools(collab: CanvasCollab, getView: () => CanvasView) {
  const instance = crypto.randomUUID()
  const find = (id: string) => {
    const page = collab.pageRefs().find((p) => p.id === id)
    if (!page) throw new Error('That page was removed. Select a page and ask again.')
    return page
  }
  async function handle(req: CanvasRequest) {
    const view = getView()
    switch (req.op) {
      case 'capture': {
        const page = find(view.active), snapshot = capture(collab, view, page)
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
            const url = await whiteboardPng({ elements: structuredClone(elements), files: { ...files }, viewBackgroundColor: board.meta.get('bg') })
            if (url) {
              const img = new Image()
              img.src = url
              await img.decode()
              pictures.push(encodePicture(img, img.naturalWidth, img.naturalHeight))
              snapshot.limitations = []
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
        return { instance, snapshot, pictures }
      }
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
      case 'apply': {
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
        if (req.edit !== 'create_text_page' && !(req.edit === 'append_text' && target.kind === 'text')) {
          throw new Error(`This operation cannot edit ${pageLabel(target)}.`)
        }
        const lines = req.text.replace(/\r\n?/g, '\n').split('\n')
        if (req.edit === 'append_text' && current.active === target.id && current.editor) {
          const e = current.editor
          const nodes = lines.map((text) => ({ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] }))
          if (!e.commands.insertContentAt(e.state.doc.content.size, nodes)) throw new Error('The editor rejected this insertion.')
          return target
        }
        // Inactive/new pages have no mounted editor. Append schema-valid paragraphs to the
        // same shared fragment. Creating the page and its content is one Yjs transaction.
        let id = target.id
        collab.doc.transact(() => {
          if (req.edit === 'create_text_page') id = collab.addPage('text')
          const paragraphs = lines.map((text) => {
            const p = new Y.XmlElement('paragraph')
            if (text) p.insert(0, [new Y.XmlText(text)])
            return p
          })
          collab.text(id).push(paragraphs)
        }, 'canvas-agent')
        if (req.edit === 'create_text_page') current.select(id)
        return find(id)
      }
      default: throw new Error('Unknown Canvas operation.')
    }
  }
  return { instance, handle }
}
