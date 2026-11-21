// Shared canvas document (Yjs). Concurrent edits from several people merge without conflicts:
//   pages            Y.Map   page id -> { kind, order }
//   text:<id>        Y.XmlFragment, bound to TipTap by the Collaboration extension
//   board:<id>       Y.Map   element id -> Excalidraw element (deleted ones kept as tombstones)
//   files:<id>       Y.Map   file id -> Excalidraw binary file (data URL)
//   boardmeta:<id>   Y.Map   { bg }
//   pdf:<id>         Y.Map   { name, data (Uint8Array) } of a PDF page
//   pdfannots:<id>   Y.Map   annotation name -> EmbedPDF transfer bundle (JSON), '{"d":1}' once deleted
//   pdfform:<id>     Y.Map   form field full name -> value (JSON)
// Transport and storage live outside: apply/observe updates on `doc`.
import { useEffect, useState } from 'react'
import * as Y from 'yjs'
import { getSchema, type AnyExtension } from '@tiptap/core'
import { prosemirrorJSONToYXmlFragment, yXmlFragmentToProsemirrorJSON } from '@tiptap/y-tiptap'
import type { PageRef } from './agent-protocol'
import type { JSONContent } from '@tiptap/react'
import type { CanvasPage, CanvasPageKind, PdfFile, PdfState, WhiteboardScene } from './types'

interface PageMeta { kind: CanvasPageKind; order: number }
export interface BoardDoc { doc: Y.Doc; elements: Y.Map<ExcalidrawLike>; files: Y.Map<Record<string, unknown>>; meta: Y.Map<string> }
export interface ExcalidrawLike { id: string; version: number; versionNonce: number; isDeleted?: boolean; [key: string]: unknown }

/** Transaction origin for edits made in this window (as opposed to applied remote updates). */
export const LOCAL_ORIGIN = 'canvas-local'

/**
 * A peer drops a single update above 32 MiB of base64 (sync/provider.ts), and a newcomer receives
 * the whole document in one update: the document must stay below ~24 MB. PDFs are the large part.
 */
export const MAX_PDF_BYTES = 15 * 1024 * 1024
export const MAX_DOC_BYTES = 22 * 1024 * 1024

const uid = () => (crypto.randomUUID?.() ?? Math.random().toString(36).slice(2))

export class CanvasCollab {
  readonly doc: Y.Doc
  readonly pagesMap: Y.Map<PageMeta>
  /**
   * Shown while the document has no pages. It is only added to the document once it gets
   * content, so people opening an empty canvas do not each contribute a blank page.
   */
  readonly virtualId = `draft-${uid()}`
  private contentCache = new Map<string, JSONContent | null>()
  private dirty = new Set<string>()
  private watched = new Set<string>()

  constructor(doc = new Y.Doc()) {
    this.doc = doc
    this.pagesMap = doc.getMap<PageMeta>('pages')
    const draft = this.text(this.virtualId)
    draft.observeDeep(() => {
      if (!this.pagesMap.has(this.virtualId) && hasContent(draft)) this.pagesMap.set(this.virtualId, { kind: 'text', order: Date.now() })
    })
  }

  text(id: string) { return this.doc.getXmlFragment(`text:${id}`) }

  board(id: string): BoardDoc {
    return { doc: this.doc, elements: this.doc.getMap(`board:${id}`), files: this.doc.getMap(`files:${id}`), meta: this.doc.getMap(`boardmeta:${id}`) }
  }

  /** The PDF of a PDF page (name and bytes). */
  pdfMap(id: string) { return this.doc.getMap<string | Uint8Array>(`pdf:${id}`) }
  /** Annotations and form values of a PDF page (see the header). */
  pdfAnnots(id: string) { return this.doc.getMap<string>(`pdfannots:${id}`) }
  pdfForm(id: string) { return this.doc.getMap<string>(`pdfform:${id}`) }

  /** Adds a page; a PDF page gets its file in the same change, so peers never see one without it. */
  addPage(kind: CanvasPageKind, pdf?: { name: string; data: Uint8Array }): string {
    const id = uid()
    this.doc.transact(() => {
      // Keep the draft page in front of the new one instead of letting it disappear.
      if (this.pagesMap.size === 0) this.pagesMap.set(this.virtualId, { kind: 'text', order: Date.now() - 1 })
      if (kind === 'pdf' && pdf) { const m = this.pdfMap(id); m.set('name', pdf.name); m.set('data', pdf.data) }
      this.pagesMap.set(id, { kind, order: Date.now() })
    }, LOCAL_ORIGIN)
    return id
  }

  deletePage(id: string) {
    this.doc.transact(() => {
      // A PDF's bytes are most of the document: free them, and what was drawn on it.
      if (this.pagesMap.get(id)?.kind === 'pdf') { this.pdfMap(id).clear(); this.pdfAnnots(id).clear(); this.pdfForm(id).clear() }
      this.pagesMap.delete(id)
    }, LOCAL_ORIGIN)
  }

  /** Size of the whole document, as a newcomer receives it. */
  byteSize() { return Y.encodeStateAsUpdate(this.doc).length }

  private pdfFile(id: string): PdfFile {
    const m = this.pdfMap(id)
    const name = m.get('name'), data = m.get('data')
    return { name: typeof name === 'string' ? name : 'PDF', data: data instanceof Uint8Array ? data : '' }
  }

  private orderedIds(): [string, PageMeta][] {
    return [...this.pagesMap.entries()].sort(([a, x], [b, y]) => x.order - y.order || (a < b ? -1 : 1))
  }

  /** Page selectors for the assistant; never materializes an inactive page's content. */
  pageRefs(): PageRef[] {
    const entries = this.orderedIds()
    if (!entries.length) return [{ id: this.virtualId, kind: 'text', number: 1 }]
    return entries.map(([id, { kind }], index) => ({
      id, kind, number: index + 1, ...(kind === 'pdf' ? { name: String(this.pdfMap(id).get('name') || 'PDF').slice(0, 200) } : {}),
    }))
  }

  /** Pages for the UI; text content (for thumbnails) is converted only for pages that changed. */
  pages(): CanvasPage[] {
    const entries = this.orderedIds()
    if (!entries.length) return [{ id: this.virtualId, kind: 'text', content: this.textJSON(this.virtualId) }]
    return entries.map(([id, meta]) => (meta.kind === 'whiteboard'
      ? { id, kind: 'whiteboard', content: null, scene: null }
      : meta.kind === 'pdf'
        ? { id, kind: 'pdf', content: null, scene: null, pdf: this.pdfFile(id) }
        : { id, kind: 'text', content: this.textJSON(id) }))
  }

  textJSON(id: string): JSONContent | null {
    if (!this.watched.has(id)) {
      this.watched.add(id); this.dirty.add(id)
      this.text(id).observeDeep(() => this.dirty.add(id))
    }
    if (this.dirty.has(id)) {
      this.dirty.delete(id)
      const fragment = this.text(id)
      this.contentCache.set(id, fragment.length ? (yXmlFragmentToProsemirrorJSON(fragment) as JSONContent) : null)
    }
    return this.contentCache.get(id) ?? null
  }

  /**
   * Plain pages (TipTap JSON and Excalidraw scenes), e.g. for a JSON backup. PDF pages keep their
   * name, annotations and form values; the file itself stays in the document only (it would
   * double the backup).
   */
  snapshot(): CanvasPage[] {
    return this.orderedIds().map(([id, meta]) => {
      if (meta.kind === 'pdf') {
        const pdfState: PdfState = { annots: this.pdfAnnots(id).toJSON(), form: this.pdfForm(id).toJSON() }
        return { id, kind: 'pdf', content: null, pdf: { name: this.pdfFile(id).name, data: '' }, pdfState }
      }
      if (meta.kind !== 'whiteboard') return { id, kind: 'text', content: this.textJSON(id) }
      const b = this.board(id)
      const scene: WhiteboardScene = {
        elements: [...b.elements.values()].filter((e) => !e.isDeleted),
        files: Object.fromEntries(b.files.entries()),
        viewBackgroundColor: b.meta.get('bg'),
      }
      return { id, kind: 'whiteboard', content: null, scene }
    })
  }

  /** One-time import of pages saved before the canvas was shared (0.18 and earlier). */
  importPages(pages: CanvasPage[], extensions: AnyExtension[]) {
    const schema = getSchema(extensions)
    this.doc.transact(() => {
      pages.forEach((page, order) => {
        if (this.pagesMap.has(page.id)) return
        const kind: CanvasPageKind = page.kind === 'whiteboard' || page.kind === 'pdf' ? page.kind : 'text'
        if (kind === 'pdf') {
          const data = typeof page.pdf?.data === 'string' && page.pdf.data ? base64ToBytes(page.pdf.data) : page.pdf?.data
          if (!(data instanceof Uint8Array) || !data.length) return // a backup without the file: nothing to show
          const m = this.pdfMap(page.id); m.set('name', page.pdf?.name ?? 'PDF'); m.set('data', data)
          for (const [k, v] of Object.entries(page.pdfState?.annots ?? {})) this.pdfAnnots(page.id).set(k, v)
          for (const [k, v] of Object.entries(page.pdfState?.form ?? {})) this.pdfForm(page.id).set(k, v)
          this.pagesMap.set(page.id, { kind, order })
          return
        }
        this.pagesMap.set(page.id, { kind, order })
        if (kind === 'text') {
          if (page.content) {
            try { prosemirrorJSONToYXmlFragment(schema, page.content, this.text(page.id)) } catch { /* unreadable page: keep it empty */ }
          }
          return
        }
        const b = this.board(page.id)
        for (const element of (page.scene?.elements ?? []) as ExcalidrawLike[]) if (element?.id) b.elements.set(element.id, element)
        for (const [id, file] of Object.entries(page.scene?.files ?? {})) b.files.set(id, file as Record<string, unknown>)
        if (page.scene?.viewBackgroundColor) b.meta.set('bg', page.scene.viewBackgroundColor)
      })
    }, LOCAL_ORIGIN)
  }
}

/** Base64, with or without a data: URL prefix, to bytes. */
export function base64ToBytes(text: string) {
  const binary = atob(text.slice(text.indexOf(',') + 1))
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

export function bytesToBase64(bytes: Uint8Array) {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

// An editor bound to an empty fragment may hold a single empty paragraph: that is not content.
function hasContent(fragment: Y.XmlFragment) {
  if (fragment.length === 0) return false
  if (fragment.length > 1) return true
  const first = fragment.get(0)
  return !(first instanceof Y.XmlElement && first.nodeName === 'paragraph' && first.length === 0)
}

/** Pages of a shared canvas; structure updates at once, text (thumbnails) at most every 300 ms. */
export function useCollabPages(collab: CanvasCollab | undefined): CanvasPage[] {
  const [pages, setPages] = useState<CanvasPage[]>(() => collab?.pages() ?? [])
  useEffect(() => {
    if (!collab) return
    let timer = 0
    const now = () => { clearTimeout(timer); timer = 0; setPages(collab.pages()) }
    const later = () => { if (!timer) timer = window.setTimeout(now, 300) }
    collab.pagesMap.observe(now)
    collab.doc.on('update', later)
    now()
    return () => { clearTimeout(timer); collab.pagesMap.unobserve(now); collab.doc.off('update', later) }
  }, [collab])
  return pages
}
