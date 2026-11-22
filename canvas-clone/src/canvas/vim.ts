// Minimal Vim mode for the text editor, per participant (kept in this browser, never shared).
// Normal mode: h j k l, w b e (W B E), 0 ^ $, gg G, counts; x X, d c y with a motion or doubled
// (dd cc yy), D C Y s S, p P, u and Ctrl-r; i a I A o O enter insert mode.
// Visual mode: v (characters) and V (lines), the same motions, then d x c s y; o swaps the ends.
// In code blocks, % matches brackets and >> / << (visual > / <) adjust indentation.
// Esc (or Ctrl-[) goes back to normal mode. No ":" commands, no registers, marks or repeat.
// A line is a text block, or a newline-delimited row inside a code block.
import { Extension, type Editor } from '@tiptap/core'
import { Plugin, PluginKey, Selection, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import { Fragment, Slice, type Node as PMNode, type ResolvedPos } from '@tiptap/pm/model'

export type VimMode = 'normal' | 'insert' | 'visual' | 'visual-line'
type VimState = { mode: VimMode | null; anchor: number; head: number; goal: number | null }
type Patch = Partial<VimState>
export const vimKey = new PluginKey<VimState>('vim')

// ----- the setting (this participant only) -----

const SETTING_KEY = 'lc-vim-mode'
let enabled = (() => { try { return localStorage.getItem(SETTING_KEY) === '1' } catch { return false } })()
const listeners = new Set<() => void>()
export const vimSetting = {
  get: () => enabled,
  set(value: boolean) {
    enabled = value
    try { localStorage.setItem(SETTING_KEY, value ? '1' : '0') } catch { /* storage unavailable: this session only */ }
    for (const fn of [...listeners]) fn()
  },
  subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn) } },
}

/** Mode of an editor's Vim, or null when Vim is off. */
export const vimMode = (state: EditorState) => vimKey.getState(state)?.mode ?? null

// ----- text model -----

type CodeRange = { start: number; end: number }
type Line = { start: number; end: number; text: string; code?: CodeRange }

function precedingIndex(positions: number[], pos: number) {
  let left = 0, right = positions.length
  while (right - left > 1) {
    const mid = (left + right) >>> 1
    if (positions[mid] <= pos) left = mid
    else right = mid
  }
  return left
}

class TextModel {
  lines: Line[] = []
  offs: number[] = []
  starts: number[]
  flat: string
  constructor(doc: PMNode) {
    doc.descendants((node, pos) => {
      if (!node.isTextblock) return true
      // One character per position: inline leaves (formulas, breaks) count as one.
      const start = pos + 1, end = start + node.content.size
      const text = node.textBetween(0, node.content.size, '\n', '￼')
      if (node.type.name === 'codeBlock') {
        const code = { start, end }
        let rowStart = start
        for (const row of text.split('\n')) {
          const rowEnd = rowStart + row.length
          this.lines.push({ start: rowStart, end: rowEnd, text: row, code })
          rowStart = rowEnd + 1
        }
      } else this.lines.push({ start, end, text })
      return false
    })
    if (!this.lines.length) this.lines.push({ start: 0, end: 0, text: '' })
    this.starts = this.lines.map((line) => line.start)
    let at = 0
    for (const line of this.lines) { this.offs.push(at); at += line.text.length + 1 }
    this.flat = this.lines.map((l) => l.text).join('\n')
  }
  lineAt(pos: number) { return precedingIndex(this.starts, pos) }
  toFlat(pos: number) {
    const i = this.lineAt(pos), line = this.lines[i]
    return this.offs[i] + Math.max(0, Math.min(pos - line.start, line.text.length))
  }
  toPos(f: number) {
    const i = precedingIndex(this.offs, f)
    const line = this.lines[i]
    return line.start + Math.min(f - this.offs[i], line.text.length)
  }
  /** `f` is on an empty line. */
  emptyAt(f: number) { return (f === this.flat.length || this.flat[f] === '\n') && (f === 0 || this.flat[f - 1] === '\n') }
}

const models = new WeakMap<PMNode, TextModel>()
function textModel(doc: PMNode) {
  const cached = models.get(doc)
  if (cached) return cached
  const model = new TextModel(doc)
  models.set(doc, model)
  return model
}

const indentation = (text: string) => /^[ \t]*/.exec(text)![0]
const lastCol = (line: Line) => Math.max(0, line.text.length - 1)
const firstNonBlank = (line: Line) => line.start + Math.max(0, Math.min(line.text.search(/\S/) < 0 ? line.text.length : line.text.search(/\S/), lastCol(line)))
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))
/** 0 blank, 1 word, 2 punctuation; with `big` every non-blank is one class (W B E). */
const kind = (c: string | undefined, big: boolean) => c === undefined || /\s/.test(c) ? 0 : big || /[\p{L}\p{N}_]/u.test(c) ? 1 : 2
const isCodeBreak = (pos: ResolvedPos, before = false) => {
  if (pos.parent.type.name !== 'codeBlock') return false
  const at = pos.parentOffset - Number(before)
  return at >= 0 && at < pos.parent.content.size && pos.parent.textBetween(at, at + 1) === '\n'
}

function wordForward(t: TextModel, f: number, big: boolean) {
  const n = t.flat.length, start = kind(t.flat[f], big)
  let i = f
  if (start) while (i < n && kind(t.flat[i], big) === start) i++
  while (i < n && kind(t.flat[i], big) === 0) { i++; if (t.emptyAt(i)) break }
  return i
}
function wordEnd(t: TextModel, f: number, big: boolean) {
  const n = t.flat.length
  let i = f + 1
  while (i < n && kind(t.flat[i], big) === 0) i++
  const c = kind(t.flat[i], big)
  while (i + 1 < n && kind(t.flat[i + 1], big) === c) i++
  return Math.min(i, Math.max(0, n - 1))
}
function wordBack(t: TextModel, f: number, big: boolean) {
  let i = f - 1
  while (i > 0 && kind(t.flat[i], big) === 0 && !t.emptyAt(i)) i--
  if (i <= 0) return 0
  if (t.emptyAt(i)) return i
  const c = kind(t.flat[i], big)
  while (i > 0 && kind(t.flat[i - 1], big) === c) i--
  return i
}

type Motion = { pos: number; type: 'exclusive' | 'inclusive' | 'linewise'; goal?: number }
const MOTIONS = new Set(['h', 'j', 'k', 'l', 'w', 'b', 'e', 'W', 'B', 'E', '0', '^', '$', 'G', 'gg',
  '%', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'Backspace', ' ', 'Enter'])

function matchingBracket(t: TextModel, line: Line, head: number): Motion | null {
  if (!line.code) return null
  const offset = line.text.slice(head - line.start).search(/[()[\]{}]/)
  if (offset < 0) return null
  const at = t.toFlat(head) + offset, brackets = '()[]{}'
  const index = brackets.indexOf(t.flat[at]), direction = index % 2 === 0 ? 1 : -1
  const opposite = brackets[index + direction]
  const limit = t.toFlat(direction === 1 ? line.code.end : line.code.start)
  let depth = 1
  for (let next = at + direction; direction === 1 ? next < limit : next >= limit; next += direction) {
    if (t.flat[next] === t.flat[at]) depth++
    if (t.flat[next] === opposite && --depth === 0) return { pos: t.toPos(next), type: 'inclusive' }
  }
  return null
}

function motion(key: string, t: TextModel, head: number, n: number, counted: boolean, goal: number | null): Motion | null {
  const i = t.lineAt(head), line = t.lines[i], last = t.lines.length - 1
  switch (key) {
    case '%': return matchingBracket(t, line, head)
    case 'h': case 'ArrowLeft': case 'Backspace': return { pos: Math.max(line.start, head - n), type: 'exclusive' }
    case 'l': case 'ArrowRight': case ' ': return { pos: Math.min(line.end, head + n), type: 'exclusive' }
    case 'j': case 'k': case 'ArrowDown': case 'ArrowUp': {
      const target = t.lines[clamp(i + (key === 'j' || key === 'ArrowDown' ? n : -n), 0, last)]
      const column = goal ?? head - line.start
      return { pos: target.start + Math.min(column, lastCol(target)), type: 'linewise', goal: column }
    }
    case 'Enter': return { pos: firstNonBlank(t.lines[Math.min(i + n, last)]), type: 'linewise' }
    case '0': case 'Home': return { pos: line.start, type: 'exclusive' }
    case '^': return { pos: firstNonBlank(line), type: 'exclusive' }
    case '$': case 'End': {
      const target = t.lines[Math.min(i + n - 1, last)]
      return { pos: Math.max(target.start, target.end - 1), type: 'inclusive', goal: Infinity }
    }
    case 'w': case 'W': case 'b': case 'B': case 'e': case 'E': {
      const big = key === key.toUpperCase()
      let f = t.toFlat(head)
      for (let r = 0; r < n; r++) {
        f = key === 'w' || key === 'W' ? wordForward(t, f, big) : key === 'b' || key === 'B' ? wordBack(t, f, big) : wordEnd(t, f, big)
      }
      return { pos: t.toPos(f), type: key === 'e' || key === 'E' ? 'inclusive' : 'exclusive' }
    }
    case 'G': return { pos: firstNonBlank(t.lines[counted ? clamp(n - 1, 0, last) : last]), type: 'linewise' }
    case 'gg': return { pos: firstNonBlank(t.lines[counted ? clamp(n - 1, 0, last) : 0]), type: 'linewise' }
  }
  return null
}

/** Where the block cursor may stand: on a character, or at the start of an empty line. */
function onChar(t: TextModel, pos: number) {
  const line = t.lines[t.lineAt(pos)]
  return clamp(pos, line.start, Math.max(line.start, line.end - 1))
}

// ----- editing -----

let register: { slice: Slice; text: string; linewise: boolean } | null = null

const inCell = ($pos: ResolvedPos) => {
  for (let d = $pos.depth; d > 0; d--) if ($pos.node(d).type.spec.tableRole === 'cell' || /^table(Cell|Header)$/.test($pos.node(d).type.name)) return true
  return false
}

/** The selected rows, preserving unselected rows at the edges of code blocks. */
function blockRange(state: EditorState, t: TextModel, a: number, b: number) {
  const first = t.lines[a], last = t.lines[b]
  const $from = state.doc.resolve(first.start), $to = state.doc.resolve(last.end)
  if (!first.end) return { from: 0, to: 0, text: true } // a document without text blocks
  if (inCell($from) || inCell($to)) return { from: first.start, to: last.end, text: true }
  return {
    from: first.code && first.start > first.code.start ? first.start - 1 : $from.before(),
    to: last.code && last.end < last.code.end ? last.end + 1 : $to.after(),
    text: false,
  }
}

function selectAt(tr: Transaction, pos: number) {
  const size = tr.doc.content.size
  return tr.setSelection(Selection.near(tr.doc.resolve(clamp(pos, 0, size))))
}

// ----- the extension -----

export const Vim = Extension.create({
  name: 'vim',
  // Before input rules and other shortcuts: in normal mode every key is a command.
  priority: 1000,

  onCreate() {
    const editor = this.editor
    const off = vimSetting.subscribe(() => {
      if (editor.isDestroyed) return
      const view = editor.view
      view.dispatch(view.state.tr.setMeta(vimKey, { mode: vimSetting.get() ? 'normal' : null } satisfies Patch))
    })
    editor.on('destroy', off)
  },

  addProseMirrorPlugins() {
    const editor: Editor = this.editor
    let count = '', operator: 'd' | 'c' | 'y' | '>' | '<' | null = null, operatorCount = 1, g = false
    const reset = () => { count = ''; operator = null; operatorCount = 1; g = false }

    const commit = (view: EditorView, tr: Transaction, patch: Patch) => {
      view.dispatch(tr.setMeta(vimKey, patch).scrollIntoView())
    }

    /** Shows the visual selection (inclusive of the character under the cursor). */
    const showVisual = (tr: Transaction, t: TextModel, mode: VimMode, anchor: number, head: number) => {
      const lo = Math.min(anchor, head), hi = Math.max(anchor, head)
      const from = mode === 'visual-line' ? t.lines[t.lineAt(lo)].start : lo
      const last = t.lines[t.lineAt(hi)]
      const to = mode === 'visual-line' ? last.end + Number(Boolean(last.code && last.end < last.code.end)) : Math.min(last.end, hi + 1)
      return tr.setSelection(TextSelection.create(tr.doc, anchor <= head ? from : to, anchor <= head ? to : from))
    }

    /** Applies d / c / y to a range of characters, or of whole lines [a, b]. */
    const operate = (view: EditorView, op: 'd' | 'c' | 'y', t: TextModel, range: { from: number; to: number } | { lines: [number, number] }) => {
      const { state } = view
      const tr = state.tr
      if ('lines' in range) {
        const [a, b] = range.lines
        const first = t.lines[a], last = t.lines[b]
        const text = t.lines.slice(a, b + 1).map((line) => line.text).join('\n')
        if (first.code && first.code === last.code) {
          const code = first.code
          const node = state.doc.resolve(first.start).parent
          const copy = node.copy(text ? Fragment.from(state.schema.text(text)) : Fragment.empty)
          register = { slice: new Slice(Fragment.from(copy), 0, 0), text, linewise: true }
          if (op === 'c') {
            const indent = indentation(first.text)
            tr.insertText(indent, first.start, last.end)
            commit(view, selectAt(tr, first.start + indent.length), { mode: 'insert', goal: null })
          } else if (op === 'd') {
            const removeNextBreak = last.end < code.end
            const from = !removeNextBreak && first.start > code.start ? first.start - 1 : first.start
            tr.delete(from, last.end + Number(removeNextBreak))
            const updated = textModel(tr.doc)
            const row = updated.lines[updated.lineAt(from)]
            commit(view, selectAt(tr, firstNonBlank(row)), { mode: 'normal', goal: null })
          } else commit(view, selectAt(tr, firstNonBlank(first)), { mode: 'normal', goal: null })
          return
        }
        const block = blockRange(state, t, a, b)
        register = { slice: state.doc.slice(block.from, block.to), text, linewise: !block.text }
        if (op === 'y') { commit(view, selectAt(tr, firstNonBlank(t.lines[a])), { mode: 'normal', goal: null }); return }
        if (op === 'c' || block.text) {
          // Change keeps one empty line; inside a table cell lines are emptied, never removed.
          tr.delete(t.lines[a].start, t.lines[b].end)
          commit(view, selectAt(tr, t.lines[a].start), { mode: op === 'c' ? 'insert' : 'normal', goal: null })
          return
        }
        try { tr.deleteRange(block.from, block.to) } catch { tr.delete(t.lines[a].start, t.lines[b].end) }
        commit(view, selectAt(tr, tr.mapping.map(block.from)), { mode: 'normal', goal: null })
        return
      }
      const { from, to } = range
      if (from >= to) { commit(view, selectAt(tr, from), { mode: op === 'c' ? 'insert' : 'normal' }); return }
      register = { slice: state.doc.slice(from, to), text: state.doc.textBetween(from, to, '\n', '￼'), linewise: false }
      if (op !== 'y') tr.delete(from, to)
      commit(view, selectAt(tr, from), { mode: op === 'c' ? 'insert' : 'normal', goal: null })
    }

    const paste = (view: EditorView, t: TextModel, head: number, after: boolean) => {
      if (!register) return
      const { state } = view
      const tr = state.tr
      const line = t.lines[t.lineAt(head)]
      if (line.code) {
        const at = register.linewise ? (after ? line.end : line.start) : (after && line.text ? Math.min(line.end, head + 1) : head)
        const text = register.linewise ? (after ? `\n${register.text}` : `${register.text}\n`) : register.text
        tr.insertText(text, at)
        const updated = textModel(tr.doc)
        const pos = register.linewise ? firstNonBlank(updated.lines[updated.lineAt(at + Number(after))]) : onChar(updated, at + Math.max(0, text.length - 1))
        commit(view, selectAt(tr, pos), { mode: 'normal', goal: null })
        return
      }
      if (register.linewise && !inCell(state.doc.resolve(line.start))) {
        const $line = state.doc.resolve(line.start)
        const at = after ? $line.after() : $line.before()
        tr.replace(at, at, register.slice)
        commit(view, selectAt(tr, at + 1), { mode: 'normal', goal: null })
        return
      }
      const at = after && line.text ? Math.min(line.end, head + 1) : head
      const before = tr.doc.content.size
      tr.replace(at, at, register.slice)
      commit(view, selectAt(tr, Math.max(at, at + tr.doc.content.size - before - 1)), { mode: 'normal', goal: null })
    }

    const toInsert = (view: EditorView, pos: number) => commit(view, selectAt(view.state.tr, pos), { mode: 'insert', goal: null })

    const shiftCodeLines = (view: EditorView, t: TextModel, a: number, b: number, indent: boolean) => {
      const first = t.lines[a]
      if (!first.code || first.code !== t.lines[b].code) return
      const tr = view.state.tr
      const sample = /^[ \t]+(?=\S)/m.exec(tr.doc.resolve(first.start).parent.textContent)?.[0]
      const unit = sample?.startsWith(' ') ? '    ' : '\t'
      for (let i = b; i >= a; i--) {
        const line = t.lines[i]
        if (indent && line.text.trim()) tr.insertText(unit, line.start)
        else if (!indent) {
          const leading = /^(?:\t| {1,4})/.exec(line.text)?.[0].length ?? 0
          if (leading) tr.delete(line.start, line.start + leading)
        }
      }
      const updated = textModel(tr.doc)
      commit(view, selectAt(tr, firstNonBlank(updated.lines[a])), { mode: 'normal', goal: null })
    }

    const openLine = (view: EditorView, t: TextModel, head: number, above: boolean) => {
      const line = t.lines[t.lineAt(head)]
      if (line.code) {
        const indent = indentation(line.text)
        const at = above ? line.start : line.end
        const tr = view.state.tr.insertText(above ? `${indent}\n` : `\n${indent}`, at)
        commit(view, selectAt(tr, at + indent.length + Number(!above)), { mode: 'insert', goal: null })
        return
      }
      toInsert(view, above ? line.start : line.end)
      // Enter does what the block needs: a new paragraph, list item or table cell line.
      editor.commands.enter()
      if (above) {
        const after = textModel(editor.state.doc)
        const prev = after.lines[Math.max(0, after.lineAt(editor.state.selection.head) - 1)]
        view.dispatch(selectAt(editor.state.tr, prev.start))
      }
    }

    function keydown(view: EditorView, key: string, shift: boolean): boolean {
      const st = vimKey.getState(view.state)!
      const visual = st.mode === 'visual' || st.mode === 'visual-line'
      const head = visual ? st.head : view.state.selection.head
      const t = textModel(view.state.doc)

      if (key === 'Escape') {
        reset()
        if (visual) commit(view, selectAt(view.state.tr, head), { mode: 'normal' })
        return true
      }
      if (key === 'Tab') {
        reset()
        const lifted = shift ? editor.commands.liftListItem('listItem') : editor.commands.sinkListItem('listItem')
        return lifted || true
      }
      if (/^[1-9]$/.test(key) || (key === '0' && count)) { count += key; return true }
      let name = key
      if (g) { g = false; if (key !== 'g') { reset(); return true } name = 'gg' }
      else if (key === 'g') { g = true; return true }

      const counted = count !== '' || operatorCount > 1
      const n = Math.max(1, parseInt(count || '1', 10)) * operatorCount
      count = ''

      // An operator waiting for its motion: dd cc yy, or d/c/y + motion.
      if (operator) {
        const op = operator
        operator = null; operatorCount = 1
        if (name === op) {
          const a = t.lineAt(head), b = Math.min(a + n - 1, t.lines.length - 1)
          if (op === '>' || op === '<') shiftCodeLines(view, t, a, b, op === '>')
          else operate(view, op, t, { lines: [a, b] })
          return true
        }
        if (!MOTIONS.has(name)) { reset(); return true }
        // cw changes to the end of the word, as in Vim.
        const word = op === 'c' && (name === 'w' || name === 'W') && kind(t.flat[t.toFlat(head)], false) !== 0
        const m = motion(word ? (name === 'w' ? 'e' : 'E') : name, t, head, n, counted, null)
        if (!m) return true
        if (m.type === 'linewise' || op === '>' || op === '<') {
          const a = t.lineAt(head), b = t.lineAt(m.pos)
          const first = Math.min(a, b), last = Math.max(a, b)
          if (op === '>' || op === '<') shiftCodeLines(view, t, first, last, op === '>')
          else operate(view, op, t, { lines: [first, last] })
          return true
        }
        let from = Math.min(head, m.pos), to = Math.max(head, m.pos)
        if (m.type === 'inclusive') to = Math.min(t.lines[t.lineAt(to)].end, to + 1)
        // dw on the last word of a line stops at the end of that line.
        if ((name === 'w' || name === 'W') && t.lineAt(m.pos) > t.lineAt(head) && m.pos > head) to = t.lines[t.lineAt(head)].end
        operate(view, op, t, { from, to })
        return true
      }

      if (MOTIONS.has(name)) {
        const m = motion(name, t, head, n, counted, st.goal)
        if (!m) return true
        const pos = onChar(t, m.pos)
        const goal = m.goal ?? null
        if (visual) commit(view, showVisual(view.state.tr, t, st.mode!, st.anchor, pos), { head: pos, goal })
        else commit(view, selectAt(view.state.tr, pos), { goal })
        return true
      }

      const line = t.lines[t.lineAt(head)]
      if (visual) {
        const lo = Math.min(st.anchor, head), hi = Math.max(st.anchor, head)
        const lines: [number, number] = [t.lineAt(lo), t.lineAt(hi)]
        const chars = { from: lo, to: Math.min(t.lines[t.lineAt(hi)].end, hi + 1) }
        const target = st.mode === 'visual-line' ? { lines } : chars
        switch (name) {
          case 'd': case 'x': operate(view, 'd', t, target); break
          case 'c': case 's': operate(view, 'c', t, target); break
          case 'y': operate(view, 'y', t, target); break
          case '>': case '<': shiftCodeLines(view, t, ...lines, name === '>'); break
          case 'o': commit(view, showVisual(view.state.tr, t, st.mode!, head, st.anchor), { anchor: head, head: st.anchor }); break
          case 'v': case 'V': {
            const mode: VimMode = name === 'v' ? 'visual' : 'visual-line'
            if (mode === st.mode) commit(view, selectAt(view.state.tr, head), { mode: 'normal' })
            else commit(view, showVisual(view.state.tr, t, mode, st.anchor, head), { mode })
            break
          }
        }
        return true
      }

      switch (name) {
        case 'i': toInsert(view, head); break
        case 'a': toInsert(view, line.text ? Math.min(line.end, head + 1) : head); break
        case 'I': toInsert(view, line.code ? line.start + indentation(line.text).length : firstNonBlank(line)); break
        case 'A': toInsert(view, line.end); break
        case 'o': openLine(view, t, head, false); break
        case 'O': openLine(view, t, head, true); break
        case 'v': case 'V': {
          const mode: VimMode = name === 'v' ? 'visual' : 'visual-line'
          commit(view, showVisual(view.state.tr, t, mode, head, head), { mode, anchor: head, head })
          break
        }
        case 'd': case 'c': case 'y': operator = name; operatorCount = n; break
        case '>': case '<': if (line.code) { operator = name; operatorCount = n } break
        case 'x': operate(view, 'd', t, { from: head, to: Math.min(line.end, head + n) }); break
        case 'X': operate(view, 'd', t, { from: Math.max(line.start, head - n), to: head }); break
        case 's': operate(view, 'c', t, { from: head, to: Math.min(line.end, head + n) }); break
        case 'D': case 'C': {
          const end = t.lines[Math.min(t.lineAt(head) + n - 1, t.lines.length - 1)].end
          operate(view, name === 'D' ? 'd' : 'c', t, { from: head, to: end })
          break
        }
        case 'S': case 'Y': {
          const a = t.lineAt(head)
          operate(view, name === 'S' ? 'c' : 'y', t, { lines: [a, Math.min(a + n - 1, t.lines.length - 1)] })
          break
        }
        case 'p': case 'P': paste(view, t, head, name === 'p'); break
        case 'u': for (let r = 0; r < n; r++) editor.commands.undo(); break
      }
      return true
    }

    return [new Plugin<VimState>({
      key: vimKey,
      state: {
        init: () => ({ mode: vimSetting.get() ? 'normal' : null, anchor: 0, head: 0, goal: null }),
        apply(tr, value) {
          const patch = tr.getMeta(vimKey) as Patch | undefined
          let next = tr.docChanged ? { ...value, anchor: tr.mapping.map(value.anchor), head: tr.mapping.map(value.head) } : value
          if (patch) {
            next = { ...next, ...patch }
            if (patch.mode !== undefined) reset()
          } else if ((next.mode === 'visual' || next.mode === 'visual-line') && tr.selectionSet && !tr.docChanged) {
            // A click or a drag replaces the visual selection.
            next = { ...next, mode: 'normal' }
          }
          return next
        },
      },
      appendTransaction(_, __, state) {
        // In normal mode the cursor stands on a character, never after the last one.
        if (vimMode(state) !== 'normal') return null
        const { selection } = state
        if (!selection.empty || !selection.$head.parent.isTextblock) return null
        const $head = selection.$head
        if ($head.parentOffset === 0 || isCodeBreak($head, true) || ($head.pos < $head.end() && !isCodeBreak($head))) return null
        return state.tr.setSelection(TextSelection.create(state.doc, $head.pos - 1))
      },
      props: {
        attributes(state): Record<string, string> {
          const mode = vimMode(state)
          return mode ? { class: `lc-vim lc-vim--${mode}` } : {}
        },
        decorations(state) {
          const st = vimKey.getState(state)
          if (!st?.mode || st.mode === 'insert') return null
          const head = st.mode === 'normal' ? state.selection.head : st.head
          const $head = state.doc.resolve(clamp(head, 0, state.doc.content.size))
          if (!$head.parent.isTextblock) return null
          if ($head.pos < $head.end() && !isCodeBreak($head)) return DecorationSet.create(state.doc, [Decoration.inline($head.pos, $head.pos + 1, { class: 'lc-vim-cursor' })])
          return DecorationSet.create(state.doc, [Decoration.widget($head.pos, () => {
            const cursor = document.createElement('span')
            cursor.className = 'lc-vim-cursor lc-vim-cursor--empty'
            return cursor
          }, { side: 1, key: 'vim-cursor' })])
        },
        handleTextInput(view) {
          const mode = vimMode(view.state)
          return mode !== null && mode !== 'insert'
        },
        handleKeyDown(view, event) {
          const mode = vimMode(view.state)
          if (!mode || event.isComposing) return false
          const escape = event.key === 'Escape' || (event.ctrlKey && event.key === '[')
          if (mode === 'insert') {
            const { $head, empty } = view.state.selection
            if (escape) {
              // Back to normal mode, one character to the left, as in Vim.
              const pos = $head.parent.isTextblock && $head.parentOffset > 0 && !isCodeBreak($head, true) ? $head.pos - 1 : $head.pos
              commit(view, selectAt(view.state.tr, pos), { mode: 'normal', goal: null })
              return true
            }
            if (event.key !== 'Enter' || event.shiftKey || event.metaKey || event.ctrlKey || event.altKey || !empty || $head.parent.type.name !== 'codeBlock') return false
            const model = textModel(view.state.doc), line = model.lines[model.lineAt($head.pos)]
            const prefix = line.text.slice(0, $head.pos - line.start), indent = indentation(prefix)
            if (!indent || prefix === indent) return false
            view.dispatch(view.state.tr.insertText(`\n${indent}`).scrollIntoView())
            return true
          }
          if (escape) return keydown(view, 'Escape', false)
          if (event.metaKey || event.altKey) return false
          if (event.ctrlKey) {
            if (event.key !== 'r') return false // copy, select all and the like keep working
            editor.commands.redo()
            return true
          }
          const key = event.key === 'Delete' ? 'x' : event.key
          // Named keys Vim does not use (F5, Page Down, Shift…) keep their usual behavior.
          if (key.length > 1 && !MOTIONS.has(key) && key !== 'Tab') return false
          return keydown(view, key, event.shiftKey)
        },
      },
    })]
  },
})

/** Tab indents a list item, moves between table cells, or inserts a tab; Shift-Tab undoes it. */
export const TabIndent = Extension.create({
  name: 'tabIndent',
  // After lists and tables, which handle Tab where they apply.
  priority: 50,
  addKeyboardShortcuts() {
    return {
      Tab: () => this.editor.commands.command(({ tr, dispatch }) => {
        if (dispatch) tr.insertText('\t')
        return true
      }),
      'Shift-Tab': () => this.editor.commands.command(({ tr, state, dispatch }) => {
        const { $from, empty } = state.selection
        if (empty && $from.parent.isTextblock && $from.parentOffset > 0 && $from.parent.textBetween($from.parentOffset - 1, $from.parentOffset) === '\t') {
          if (dispatch) tr.delete($from.pos - 1, $from.pos)
        }
        // Keep the focus in the editor either way.
        return true
      }),
    }
  },
})
