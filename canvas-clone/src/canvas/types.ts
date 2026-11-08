import type { JSONContent } from '@tiptap/react'

export interface CanvasPage {
  id: string
  /** Documento TipTap (ProseMirror JSON). */
  content: JSONContent | null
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
