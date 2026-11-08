import { Node, mergeAttributes } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { Placeholder } from '@tiptap/extensions'
import { TextStyle, Color, FontSize } from '@tiptap/extension-text-style'
import Highlight from '@tiptap/extension-highlight'
import { TableKit } from '@tiptap/extension-table'
import Image from '@tiptap/extension-image'
import Mathematics from '@tiptap/extension-mathematics'
import type { Node as PMNode } from '@tiptap/pm/model'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    media: { insertMedia: (attrs: { src: string; kind: 'video' | 'audio' }) => ReturnType }
  }
}

/** Bloco de vídeo/áudio com controles nativos. */
export const Media = Node.create({
  name: 'media',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() {
    return { src: { default: null }, kind: { default: 'video' } }
  },
  parseHTML() {
    return [
      { tag: 'video[src]', getAttrs: (el) => ({ src: (el as HTMLElement).getAttribute('src'), kind: 'video' }) },
      { tag: 'audio[src]', getAttrs: (el) => ({ src: (el as HTMLElement).getAttribute('src'), kind: 'audio' }) },
    ]
  },
  renderHTML({ node, HTMLAttributes }) {
    return [node.attrs.kind === 'audio' ? 'audio' : 'video', mergeAttributes(HTMLAttributes, { controls: 'true' })]
  },
  addCommands() {
    return { insertMedia: (attrs) => ({ commands }) => commands.insertContent({ type: this.name, attrs }) }
  },
})

export interface ExtensionOptions {
  placeholder: string
  onEditMath: (node: PMNode, pos: number, kind: 'inline' | 'block') => void
}

export function buildExtensions({ placeholder, onEditMath }: ExtensionOptions) {
  return [
    StarterKit.configure({ link: false, heading: { levels: [1, 2, 3] } }),
    TextStyle,
    Color,
    FontSize,
    Highlight.configure({ multicolor: true }),
    TableKit.configure({ table: { resizable: true } }),
    Image.configure({ allowBase64: true }),
    Media,
    Mathematics.configure({
      inlineOptions: { onClick: (node, pos) => onEditMath(node, pos, 'inline') },
      blockOptions: { onClick: (node, pos) => onEditMath(node, pos, 'block') },
      katexOptions: { throwOnError: false },
    }),
    Placeholder.configure({ placeholder }),
  ]
}
