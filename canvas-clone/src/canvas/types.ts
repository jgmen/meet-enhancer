import type { JSONContent } from '@tiptap/react'

/** Excalidraw scene as stored with a whiteboard page. */
export interface WhiteboardScene {
  elements: readonly unknown[]
  files?: Record<string, unknown>
  viewBackgroundColor?: string
}

export interface CanvasPage {
  id: string
  /** Missing on pages saved before whiteboards existed: those are text pages. */
  kind?: 'text' | 'whiteboard'
  /** TipTap document (ProseMirror JSON) of a text page. */
  content: JSONContent | null
  /** Excalidraw scene of a whiteboard page. */
  scene?: WhiteboardScene | null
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
