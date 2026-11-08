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
  /** Valor CSS aplicado via FontSize. `null` = tamanho padrão do editor (20px). */
  value: string | null
}

export interface ColorOption {
  name: string
  value: string
}
