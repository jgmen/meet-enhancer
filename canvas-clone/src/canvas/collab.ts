// Shared canvas document (Yjs). Concurrent edits from several people merge without conflicts:
//   pages            Y.Map   page id -> { kind, order }
//   text:<id>        Y.XmlFragment, bound to TipTap by the Collaboration extension
//   board:<id>       Y.Map   element id -> Excalidraw element (deleted ones kept as tombstones)
//   files:<id>       Y.Map   file id -> Excalidraw binary file (data URL)
//   boardmeta:<id>   Y.Map   { bg }
// Transport and storage live outside: apply/observe updates on `doc`.
import { useEffect, useState } from 'react'
import * as Y from 'yjs'
import { getSchema, type AnyExtension } from '@tiptap/core'
import { prosemirrorJSONToYXmlFragment, yXmlFragmentToProsemirrorJSON } from '@tiptap/y-tiptap'
import type { JSONContent } from '@tiptap/react'
import type { CanvasPage, WhiteboardScene } from './types'

interface PageMeta { kind: 'text' | 'whiteboard'; order: number }
export interface BoardDoc { doc: Y.Doc; elements: Y.Map<ExcalidrawLike>; files: Y.Map<Record<string, unknown>>; meta: Y.Map<string> }
export interface ExcalidrawLike { id: string; version: number; versionNonce: number; isDeleted?: boolean; [key: string]: unknown }

/** Transaction origin for edits made in this window (as opposed to applied remote updates). */
export const LOCAL_ORIGIN = 'canvas-local'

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

  addPage(kind: 'text' | 'whiteboard'): string {
    const id = uid()
    this.doc.transact(() => {
      // Keep the draft page in front of the new one instead of letting it disappear.
      if (this.pagesMap.size === 0) this.pagesMap.set(this.virtualId, { kind: 'text', order: Date.now() - 1 })
      this.pagesMap.set(id, { kind, order: Date.now() })
    }, LOCAL_ORIGIN)
    return id
  }

  deletePage(id: string) { this.doc.transact(() => this.pagesMap.delete(id), LOCAL_ORIGIN) }

  private orderedIds(): [string, PageMeta][] {
    return [...this.pagesMap.entries()].sort(([a, x], [b, y]) => x.order - y.order || (a < b ? -1 : 1))
  }

  /** Pages for the UI; text content (for thumbnails) is converted only for pages that changed. */
  pages(): CanvasPage[] {
    const entries = this.orderedIds()
    if (!entries.length) return [{ id: this.virtualId, kind: 'text', content: this.textJSON(this.virtualId) }]
    return entries.map(([id, meta]) => (meta.kind === 'whiteboard'
      ? { id, kind: 'whiteboard', content: null, scene: null }
      : { id, kind: 'text', content: this.textJSON(id) }))
  }

  private textJSON(id: string): JSONContent | null {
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

  /** Plain pages (TipTap JSON and Excalidraw scenes), e.g. for a JSON backup. */
  snapshot(): CanvasPage[] {
    return this.orderedIds().map(([id, meta]) => {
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
        const kind = page.kind === 'whiteboard' ? 'whiteboard' : 'text'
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
