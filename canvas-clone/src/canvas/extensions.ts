import { Node, mergeAttributes } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { Placeholder } from '@tiptap/extensions'
import { TextStyle, Color, FontSize } from '@tiptap/extension-text-style'
import Highlight from '@tiptap/extension-highlight'
import { TableKit } from '@tiptap/extension-table'
import Image from '@tiptap/extension-image'
import Mathematics from '@tiptap/extension-mathematics'
import type { Node as PMNode } from '@tiptap/pm/model'
import { StudyBlockquote } from './StudyBlock'
import { StudyPreview, type OpenStudy } from './StudyPreview'
import { TabIndent, Vim } from './vim'
import { CodeBlock } from './CodeBlock'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    media: { insertMedia: (attrs: { src: string; kind: 'video' | 'audio' }) => ReturnType }
  }
}

/** Video/audio block with native controls. */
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
  /** ProseMirror's undo history. Off when Collaboration provides its own (Yjs) undo. */
  history?: boolean
  onEditMath: (node: PMNode, pos: number, kind: 'inline' | 'block') => void
  onOpenStudy?: OpenStudy
}

export function buildExtensions({ placeholder, onEditMath, onOpenStudy, history = true }: ExtensionOptions) {
  return [
    StarterKit.configure({ link: false, blockquote: false, heading: { levels: [1, 2, 3] },
      // No browser spell check in code. Code blocks come from CodeBlock (syntax colors).
      codeBlock: false, code: { HTMLAttributes: { spellcheck: 'false' } }, ...(history ? {} : { undoRedo: false }) }),
    CodeBlock,
    TextStyle,
    Color,
    FontSize,
    Highlight.configure({ multicolor: true }),
    TableKit.configure({ table: { resizable: true } }),
    Image.configure({ allowBase64: true }),
    Media,
    StudyBlockquote,
    ...(onOpenStudy ? [StudyPreview.configure({ open: onOpenStudy })] : []),
    Mathematics.configure({
      inlineOptions: { onClick: (node, pos) => onEditMath(node, pos, 'inline') },
      blockOptions: { onClick: (node, pos) => onEditMath(node, pos, 'block') },
      katexOptions: { throwOnError: false },
    }),
    Placeholder.configure({ placeholder }),
    Vim,
    TabIndent,
  ]
}
