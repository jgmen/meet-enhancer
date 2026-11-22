import { Extension } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { isStudyBlock, type StudyBlock } from './study-blocks'

export type StudySession = { title: string; blocks: StudyBlock[] }
export type OpenStudy = (session: StudySession, button: HTMLButtonElement) => void

type Range = { from: number; to: number }
type Heading = Range & { title: string }
type Preview = { at: number; heading?: Heading; sources: Range[]; session: StudySession }

const portuguese = /^pt\b/i.test(navigator.language)

function headingAt(node: PMNode, from: number): Heading | undefined {
  const title = node.type.name === 'heading' ? node.textContent.trim() : ''
  if (title) return { title, from, to: from + node.nodeSize }
}

function structuredPreviews(parent: PMNode, start = 0): Preview[] {
  const previews: Preview[] = []
  let heading: Heading | undefined
  let current: Preview | undefined
  parent.forEach((node, offset) => {
    const from = start + offset
    const block: unknown = node.attrs.study
    if (node.type.name === 'blockquote' && isStudyBlock(block)) {
      if (!current) {
        current = { at: from, heading, sources: [], session: { title: heading?.title ?? '', blocks: [] } }
        previews.push(current)
      }
      current.session.blocks.push(block)
      current.sources.push({ from, to: from + node.nodeSize })
      return
    }
    current = undefined
    heading = headingAt(node, from)
    if (!node.isTextblock && node.childCount) previews.push(...structuredPreviews(node, from + 1))
  })
  return previews
}

function textLines(node: PMNode): string {
  if (node.isText) return node.text ?? ''
  if (node.type.name === 'hardBreak') return '\n'
  const lines: string[] = []
  node.forEach((child) => lines.push(textLines(child)))
  return lines.join(node.type.name === 'orderedList' || node.type.name === 'listItem' ? '\n' : '')
}

/** Recognize older Front/Back and Frente/Verso decks and keep any surrounding notes visible. */
function legacyPreview(doc: PMNode): Preview | undefined {
  const blocks: StudyBlock[] = []
  type LegacyRow = Range & { remaining: number }
  const rows: LegacyRow[] = []
  let pending: { text: string; row: LegacyRow; heading?: Heading } | undefined
  let first: { row: LegacyRow; heading?: Heading } | undefined
  let heading: Heading | undefined
  let title = ''
  doc.forEach((node, from) => {
    if (blocks.length === 30) return
    const previousHeading = heading
    heading = headingAt(node, from)
    if (heading) title = heading.title
    if (node.type.name !== 'paragraph' && node.type.name !== 'orderedList') return
    const lines = textLines(node).split('\n').filter((line) => line.trim())
    if (!lines.length) return
    const row = { from, to: from + node.nodeSize, remaining: lines.length }
    rows.push(row)
    for (const line of lines) {
      const front = /^\s*(?:\d+[.)]\s*)?(?:Frente|Front)\s*:\s*(.+)$/i.exec(line)
      if (front) { pending = { text: front[1].trim(), row, heading: previousHeading }; continue }
      const back = /^\s*(?:\d+[.)]\s*)?(?:Verso|Back)\s*:\s*(.+)$/i.exec(line)
      const block = { type: 'flashcard', prompt: pending?.text, answer: back?.[1].trim() }
      if (pending && isStudyBlock(block)) {
        first ??= pending
        blocks.push(block)
        pending.row.remaining--
        row.remaining--
      }
      pending = undefined
      if (blocks.length === 30) break
    }
  })
  if (!first || blocks.length < 2) return
  const sources = rows.filter((row) => row.remaining === 0)
  return { at: first.row.from, heading: first.heading, sources, session: { title: first.heading?.title ?? title, blocks } }
}

function decorationsFor(doc: PMNode, open: OpenStudy): DecorationSet {
  const previews = structuredPreviews(doc)
  if (!previews.length) {
    const legacy = legacyPreview(doc)
    if (legacy) previews.push(legacy)
  }
  const decorations = previews.flatMap(({ at, heading, sources, session: { title, blocks } }) => {
    const cards = blocks.filter((block) => block.type === 'flashcard').length
    const questions = blocks.length - cards
    const label = cards && questions ? (portuguese ? 'Atividade de estudo' : 'Study activity')
      : cards ? 'Flashcards' : 'Quiz'
    const session = { title: title || label, blocks }
    const metadata = [
      cards && `${cards} ${cards === 1 ? 'flashcard' : 'flashcards'}`,
      questions && `${questions} ${portuguese ? (questions === 1 ? 'questão' : 'questões') : (questions === 1 ? 'question' : 'questions')}`,
    ].filter(Boolean).join(' · ')
    const preview = Decoration.widget(at, () => {
      const element = document.createElement('div')
      element.className = heading ? 'lc-study-preview lc-study-preview--titled' : 'lc-study-preview'
      if (!heading) {
        const name = document.createElement('div')
        name.className = 'lc-study-preview__title'
        name.textContent = session.title
        element.append(name)
      }
      const details = document.createElement('div')
      details.className = 'lc-study-preview__details'
      details.textContent = metadata
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'lc-pill lc-study-preview__open'
      button.textContent = portuguese ? 'Abrir' : 'Open'
      button.dataset.studyTitle = session.title
      button.setAttribute('aria-label', `${button.textContent} ${session.title}`)
      button.addEventListener('click', () => open(session, button))
      element.append(details, button)
      return element
    }, { side: -1, key: JSON.stringify([session, !!heading]), ignoreSelection: true, stopEvent: () => true })
    const folded = sources.map(({ from, to }) => Decoration.node(from, to, { class: 'lc-study-source' }))
    if (heading) folded.push(Decoration.node(heading.from, heading.to, { class: 'lc-study-preview__title lc-study-preview__heading' }))
    return [preview, ...folded]
  })
  return DecorationSet.create(doc, decorations)
}

/** Paint compact study previews without changing the shared or stored document. */
export const StudyPreview = Extension.create<{ open: OpenStudy }>({
  name: 'studyPreview',
  addProseMirrorPlugins() {
    const { open } = this.options
    return [new Plugin<DecorationSet>({
      state: {
        init: (_, state) => decorationsFor(state.doc, open),
        apply: (transaction, previous) => transaction.docChanged ? decorationsFor(transaction.doc, open) : previous,
      },
      props: { decorations(state) { return this.getState(state) } },
    })]
  },
})
