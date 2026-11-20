import type { JSONContent } from '@tiptap/react'

/** Excalidraw scene as stored with a whiteboard page. */
export interface WhiteboardScene {
  elements: readonly unknown[]
  files?: Record<string, unknown>
  viewBackgroundColor?: string
}

/** A PDF shown on a PDF page. */
export interface PdfFile {
  name: string
  /** The PDF bytes: base64 in saved (JSON) pages, bytes in a shared canvas. Empty while still arriving. */
  data: string | Uint8Array
}

export type CanvasPageKind = 'text' | 'whiteboard' | 'pdf'

/**
 * What people did on a PDF page: each annotation as an EmbedPDF transfer bundle (JSON) by its
 * name, `{"d":1}` once deleted; each form field's value (JSON) by its full name.
 */
export interface PdfState {
  annots: Record<string, string>
  form: Record<string, string>
}

export interface CanvasPage {
  id: string
  /** Missing on pages saved before whiteboards existed: those are text pages. */
  kind?: CanvasPageKind
  /** TipTap document (ProseMirror JSON) of a text page. */
  content: JSONContent | null
  /** Excalidraw scene of a whiteboard page. */
  scene?: WhiteboardScene | null
  /** The document of a PDF page. */
  pdf?: PdfFile | null
  /** Annotations and form values of a PDF page (unshared canvas; a shared one keeps them in its document). */
  pdfState?: PdfState | null
}

export interface CanvasPerson {
  id: string
  name: string
  avatarUrl?: string
}

export interface TextSizeOption {
  label: string
  /** CSS value applied via FontSize. `null` = the editor default size (20px). */
  value: string | null
}

export interface ColorOption {
  name: string
  value: string
}
