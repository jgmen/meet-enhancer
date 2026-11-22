// Markdown, the format chat models answer in, both ways:
// - markdownToNodes: model text → native Canvas blocks (headings, lists, tables, quotes, code, math).
// - toMarkdown: a Canvas document → the same Markdown, with each character's document position,
//   so excerpts the model copies from it can be found again (markup characters map to -1).
import { Marked, type Token, type TokenizerAndRendererExtension } from 'marked'
import type { JSONContent } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'

// $…$, \(…\), $$…$$ and \[…\], as chat models write formulas.
const blockMath: TokenizerAndRendererExtension = {
  name: 'blockMath', level: 'block',
  start: (src) => /\$\$|\\\[/.exec(src)?.index,
  tokenizer(src) {
    const m = /^(?:\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\])[ \t]*(?:\n+|$)/.exec(src)
    if (m) return { type: 'blockMath', raw: m[0], text: (m[1] ?? m[2]).trim() }
  },
  renderer: () => '',
}
const inlineMath: TokenizerAndRendererExtension = {
  name: 'inlineMath', level: 'inline',
  start: (src) => /\$|\\\(/.exec(src)?.index,
  tokenizer(src) {
    const m = /^(?:\\\(([\s\S]+?)\\\)|\$\$([^$]+?)\$\$|\$(?![\s$])([^$\n]+?)(?<!\s)\$(?!\d))/.exec(src)
    if (m) return { type: 'inlineMath', raw: m[0], text: (m[1] ?? m[2] ?? m[3]).trim() }
  },
  renderer: () => '',
}
const marked = new Marked({ gfm: true, breaks: true, extensions: [blockMath, inlineMath] })

/** Markdown tokens. Single line breaks stay line breaks, as in chat answers. */
export const lex = (text: string) => marked.lexer(text.replace(/\r\n?/g, '\n')) as Tok[]
export type Tok = Token & { tokens?: Tok[]; text?: string; raw?: string; [key: string]: unknown }

type Mark = { type: string }
function inline(tokens: Tok[] = [], marks: Mark[] = []): JSONContent[] {
  const out: JSONContent[] = []
  const text = (value: string, m = marks) => { if (value) out.push({ type: 'text', text: value, ...(m.length ? { marks: m } : {}) }) }
  for (const t of tokens) {
    switch (t.type) {
      case 'strong': out.push(...inline(t.tokens, [...marks, { type: 'bold' }])); break
      case 'em': out.push(...inline(t.tokens, [...marks, { type: 'italic' }])); break
      case 'del': out.push(...inline(t.tokens, [...marks, { type: 'strike' }])); break
      case 'codespan': text(t.text ?? '', [{ type: 'code' }]); break
      case 'br': out.push({ type: 'hardBreak' }); break
      case 'inlineMath': out.push({ type: 'inlineMath', attrs: { latex: t.text } }); break
      case 'link': {
        // The Canvas has no links: keep the words, and the address when it differs.
        out.push(...inline(t.tokens, marks))
        if (t.href !== t.text) text(` (${t.href})`)
        break
      }
      case 'image': text(t.text || String(t.href ?? '')); break
      case 'text': if (t.tokens) out.push(...inline(t.tokens, marks)); else text(t.text ?? ''); break
      default: text(t.text ?? t.raw ?? '')
    }
  }
  return out
}
const para = (content: JSONContent[]): JSONContent => ({ type: 'paragraph', ...(content.length ? { content } : {}) })
/** Inline tokens of a block token, or its plain text. */
const inlineOf = (t: Tok) => inline(t.tokens ?? [{ type: 'text', raw: t.text ?? '', text: t.text ?? '' } as Tok])

function blocks(tokens: Tok[]): JSONContent[] {
  const out: JSONContent[] = []
  for (const t of tokens) {
    switch (t.type) {
      case 'space': case 'def': break
      case 'heading': out.push({ type: 'heading', attrs: { level: Math.min(3, Number(t.depth) || 1) }, content: inlineOf(t) }); break
      case 'paragraph': case 'text': out.push(para(inlineOf(t))); break
      case 'code': {
        const code = t.text ?? ''
        out.push({ type: 'codeBlock', attrs: { language: String(t.lang ?? '').split(/\s/)[0] || null }, ...(code ? { content: [{ type: 'text', text: code }] } : {}) })
        break
      }
      case 'blockMath': out.push({ type: 'blockMath', attrs: { latex: t.text } }); break
      case 'list': {
        const items = (t.items as Tok[]).map((item) => {
          const content = blocks(item.tokens ?? [])
          if (item.task) {
            const box = { type: 'text', text: item.checked ? '☑ ' : '☐ ' }
            if (content[0]?.type === 'paragraph') content[0] = { ...content[0], content: [box, ...(content[0].content ?? [])] }
            else content.unshift(para([box]))
          }
          if (content[0]?.type !== 'paragraph') content.unshift(para([]))
          return { type: 'listItem', content }
        })
        out.push(t.ordered
          ? { type: 'orderedList', attrs: { start: Number(t.start) || 1 }, content: items }
          : { type: 'bulletList', content: items })
        break
      }
      case 'blockquote': {
        const content = blocks(t.tokens ?? [])
        out.push({ type: 'blockquote', content: content.length ? content : [para([])] })
        break
      }
      case 'hr': out.push({ type: 'horizontalRule' }); break
      case 'table': {
        const row = (cells: Tok[], type: string) => ({ type: 'tableRow', content: cells.map((c) => ({ type, content: [para(inline(c.tokens))] })) })
        out.push({ type: 'table', content: [row(t.header as Tok[], 'tableHeader'), ...(t.rows as Tok[][]).map((r) => row(r, 'tableCell'))] })
        break
      }
      default: if (t.raw?.trim()) out.push(para([{ type: 'text', text: t.raw.trim() }]))
    }
  }
  return out
}

/** Model Markdown as Canvas blocks. */
export function markdownToNodes(text: string): JSONContent[] {
  const nodes = blocks(lex(text))
  return nodes.length ? nodes : [para([])]
}

/** Readable plain text, for whiteboard texts (they have no formatting). */
export function markdownToPlain(text: string): string {
  const lines: string[] = []
  const flat = (n: JSONContent): string => n.type === 'text' ? n.text ?? '' : n.type === 'hardBreak' ? '\n'
    : n.type === 'inlineMath' || n.type === 'blockMath' ? String(n.attrs?.latex ?? '') : (n.content ?? []).map(flat).join('')
  const walk = (nodes: JSONContent[], indent: string) => nodes.forEach((n) => {
    if (n.type === 'bulletList' || n.type === 'orderedList') {
      const start = Number(n.attrs?.start ?? 1)
      n.content?.forEach((item, i) => {
        const marker = n.type === 'bulletList' ? '• ' : `${start + i}. `
        const [first, ...rest] = item.content ?? []
        lines.push(indent + marker + (first ? flat(first) : ''))
        walk(rest, indent + '  ')
      })
    } else if (n.type === 'blockquote') walk(n.content ?? [], indent)
    else if (n.type === 'table') n.content?.forEach((row) => lines.push(indent + (row.content ?? []).map(flat).join(' | ')))
    else if (n.type === 'horizontalRule') lines.push(indent + '———')
    else lines.push(indent + flat(n))
  })
  walk(markdownToNodes(text), '')
  return lines.join('\n')
}

const MARKS: Record<string, string> = { bold: '**', italic: '*', strike: '~~', code: '`' }
const ORDER = Object.keys(MARKS)

/**
 * A document as Markdown, with the document position of each character (-1 for markup).
 * `opaque` returns replacement text for nodes the model must see but never edit (study blocks).
 */
export function toMarkdown(doc: PMNode, opaque: (node: PMNode) => string | null = () => null) {
  let text = ''
  const pos: number[] = []
  const push = (chars: string, at = -1) => { for (let i = 0; i < chars.length; i++) { text += chars[i]; pos.push(at < 0 ? -1 : at + i) } }
  /** Text whose line breaks continue at `indent`. Every character is markup. */
  const lines = (value: string, indent: string) => push(value.replace(/\n/g, '\n' + indent))

  function inlines(node: PMNode, at: number, indent: string) {
    let open: string[] = []
    const marksOf = (child: PMNode) => child.marks.map((m) => m.type.name).filter((m) => m in MARKS).sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b))
    const sync = (next: string[]) => {
      let same = 0
      while (same < open.length && same < next.length && open[same] === next[same]) same++
      for (let i = open.length - 1; i >= same; i--) push(MARKS[open[i]])
      for (let i = same; i < next.length; i++) push(MARKS[next[i]])
      open = next
    }
    node.forEach((child, offset) => {
      const p = at + 1 + offset
      sync(child.isText ? marksOf(child) : [])
      if (child.isText) push(child.text ?? '', p)
      else if (child.type.name === 'hardBreak') { push('\n', p); push(indent) }
      else if (child.type.name === 'inlineMath') { push('$', p); push(String(child.attrs.latex ?? '') + '$') }
      else push('￼', p)
    })
    sync([])
  }
  function children(node: PMNode, at: number, lead: string, indent: string, each?: (i: number) => [string, string]) {
    let i = 0
    node.forEach((child, offset) => {
      if (i) push('\n' + indent)
      const [first, rest] = each ? each(i) : ['', '']
      block(child, at + 1 + offset, (i ? '' : lead) + first, indent + rest)
      i++
    })
  }
  function block(node: PMNode, at: number, lead: string, indent: string) {
    const hidden = opaque(node)
    if (hidden != null) { push(lead); lines(hidden, indent); return }
    const name = node.type.name
    if (name === 'heading') { push(lead + '#'.repeat(node.attrs.level ?? 1) + ' '); inlines(node, at, indent) }
    else if (name === 'codeBlock') {
      push(lead + '```' + (node.attrs.language ?? '') + '\n' + indent)
      const code = node.textContent
      for (let i = 0; i < code.length; i++) { push(code[i], at + 1 + i); if (code[i] === '\n') push(indent) }
      push('\n' + indent + '```')
    }
    else if (name === 'blockMath') push(lead + '$$' + String(node.attrs.latex ?? '') + '$$')
    else if (name === 'bulletList') children(node, at, lead, indent, () => ['- ', '  '])
    else if (name === 'orderedList') {
      const start = Number(node.attrs.start ?? 1)
      children(node, at, lead, indent, (i) => { const m = `${start + i}. `; return [m, ' '.repeat(m.length)] })
    }
    else if (name === 'blockquote') children(node, at, lead, indent, () => ['> ', '> '])
    else if (name === 'horizontalRule') push(lead + '---')
    else if (name === 'image') push(lead + '![image]')
    else if (name === 'media') push(lead + `[${node.attrs.kind === 'audio' ? 'audio' : 'video'}]`)
    else if (name === 'table') {
      push(lead)
      node.forEach((row, rowOffset, r) => {
        if (r) push('\n' + indent)
        push('|')
        row.forEach((cell, cellOffset) => {
          push(' ')
          const cellAt = at + 1 + rowOffset + 1 + cellOffset
          cell.forEach((p, pOffset, n) => { if (n) push(' '); if (p.isTextblock) inlines(p, cellAt + 1 + pOffset, indent) })
          push(' |')
        })
        if (!r) {
          let header = row.childCount > 0
          row.forEach((cell) => { header &&= cell.type.name === 'tableHeader' })
          if (header) push('\n' + indent + '|' + ' --- |'.repeat(row.childCount))
        }
      })
    }
    else if (node.isTextblock) { push(lead); inlines(node, at, indent) }
    else children(node, at, lead, indent)
  }
  // The document's top-level blocks start at position 0.
  doc.forEach((child, offset, i) => { if (i) push('\n\n'); block(child, offset, '', '') })
  return { text, pos }
}
