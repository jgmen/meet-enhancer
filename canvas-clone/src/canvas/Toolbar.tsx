import { useRef, useState, useSyncExternalStore } from 'react'
import { useEditorState, type Editor } from '@tiptap/react'
import { ToolButton, HistoryTools } from './CanvasToolbar'
export { ToolButton } from './CanvasToolbar'
import { Icon } from './icons'
import { Popover } from './Popover'
import { ColorPicker } from './ColorPicker'
import { vimMode, vimSetting } from './vim'
import { DEFAULT_TEXT_COLOR, HIGHLIGHT_COLORS, TEXT_COLORS, TEXT_SIZES } from './constants'

interface ToolbarProps {
  editor: Editor
  onInsertMedia: () => void
  onInsertFormula: () => void
}

function canToggleCodeBlock(editor: Editor) {
  const { doc, selection: { from, to } } = editor.state
  let textOnly = true
  doc.nodesBetween(from, to, (node) => {
    if (!node.isTextblock) return true
    // Block conversion applies to the whole paragraph and would discard inline objects such as formulas.
    node.forEach((child) => { if (!child.isText && child.type.name !== 'hardBreak') textOnly = false })
    return false
  })
  return textOnly && editor.can().toggleCodeBlock()
}

export function Toolbar({ editor, onInsertMedia, onInsertFormula }: ToolbarProps) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      canUndo: e.can().undo(),
      canRedo: e.can().redo(),
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      underline: e.isActive('underline'),
      strike: e.isActive('strike'),
      code: e.isActive('code'),
      codeBlock: e.isActive('codeBlock'),
      canInlineCode: e.can().toggleCode(),
      canCodeBlock: canToggleCodeBlock(e),
      ordered: e.isActive('orderedList'),
      bullet: e.isActive('bulletList'),
      fontSize: (e.getAttributes('textStyle').fontSize as string | undefined) ?? null,
      color: (e.getAttributes('textStyle').color as string | undefined) ?? DEFAULT_TEXT_COLOR,
      highlight: (e.getAttributes('highlight').color as string | undefined) ?? '',
    }),
  })

  const vim = useSyncExternalStore(vimSetting.subscribe, vimSetting.get)
  const [open, setOpen] = useState<null | 'size' | 'color' | 'highlight' | 'code'>(null)
  const sizeRef = useRef<HTMLButtonElement>(null)
  const colorRef = useRef<HTMLButtonElement>(null)
  const highlightRef = useRef<HTMLButtonElement>(null)
  const codeRef = useRef<HTMLButtonElement>(null)
  const close = () => setOpen(null)
  const sizeLabel = TEXT_SIZES.find((o) => o.value === s.fontSize)?.label ?? 'Normal'
  const chain = () => editor.chain().focus()

  return (
    <div className="lc-toolbar" role="toolbar" aria-label="Formatting">
      <HistoryTools canUndo={s.canUndo} canRedo={s.canRedo} undo={() => chain().undo().run()} redo={() => chain().redo().run()} />
      <div className="lc-toolbar__divider" />
      <div className="lc-toolbar__group">
        <button ref={sizeRef} type="button" className="lc-select" aria-label="Text size" aria-haspopup="menu" aria-expanded={open === 'size'}
          onMouseDown={(e) => e.preventDefault()} onClick={() => setOpen(open === 'size' ? null : 'size')}>
          <span>{sizeLabel}</span>
          <Icon name="arrowDropDown" size={20} />
        </button>
        <Popover anchorRef={sizeRef} open={open === 'size'} onClose={close} role="menu" ariaLabel="Text size" className="lc-menu" placement="bottom-start">
          {TEXT_SIZES.map((o) => (
            <button key={o.label} type="button" role="menuitemradio" aria-checked={o.value === s.fontSize} className="lc-menu__item"
              style={{ fontSize: o.value ? `min(${o.value}, 28px)` : undefined }}
              onClick={() => { o.value ? chain().setFontSize(o.value).run() : chain().unsetFontSize().run(); close() }}>
              {o.label}
            </button>
          ))}
        </Popover>
      </div>
      <div className="lc-toolbar__divider" />
      <div className="lc-toolbar__group">
        <ToolButton label="Bold" active={s.bold} onClick={() => chain().toggleBold().run()}><Icon name="formatBold" /></ToolButton>
        <ToolButton label="Italic" active={s.italic} onClick={() => chain().toggleItalic().run()}><Icon name="formatItalic" /></ToolButton>
        <ToolButton label="Underline" active={s.underline} onClick={() => chain().toggleUnderline().run()}><Icon name="formatUnderlined" /></ToolButton>
        <ToolButton label="Strikethrough" active={s.strike} onClick={() => chain().toggleStrike().run()}><Icon name="strikethrough" /></ToolButton>
      </div>
      <div className="lc-toolbar__divider" />
      <div className="lc-toolbar__group">
        <ToolButton label="Numbered list" active={s.ordered} onClick={() => chain().toggleOrderedList().run()}><Icon name="formatListNumbered" /></ToolButton>
        <ToolButton label="Bulleted list" active={s.bullet} onClick={() => chain().toggleBulletList().run()}><Icon name="formatListBulleted" /></ToolButton>
      </div>
      <div className="lc-toolbar__divider" />
      <div className="lc-toolbar__group">
        <button ref={colorRef} type="button" className="lc-icon-btn" aria-label="Text color" title="Text color" aria-haspopup="dialog" aria-expanded={open === 'color'}
          onMouseDown={(e) => e.preventDefault()} onClick={() => setOpen(open === 'color' ? null : 'color')}>
          <Icon name="formatColorText" />
        </button>
        <Popover anchorRef={colorRef} open={open === 'color'} onClose={close} role="dialog" ariaLabel="Text color" placement="bottom-center" offset={0}>
          <ColorPicker colors={TEXT_COLORS} value={s.color}
            onPick={(v) => { v.toLowerCase() === DEFAULT_TEXT_COLOR ? chain().unsetColor().run() : chain().setColor(v).run(); close() }} />
        </Popover>
        <button ref={highlightRef} type="button" className="lc-icon-btn" aria-label="Highlight color" title="Highlight color" aria-haspopup="dialog" aria-expanded={open === 'highlight'}
          onMouseDown={(e) => e.preventDefault()} onClick={() => setOpen(open === 'highlight' ? null : 'highlight')}>
          <Icon name="highlighter" />
        </button>
        <Popover anchorRef={highlightRef} open={open === 'highlight'} onClose={close} role="dialog" ariaLabel="Highlight color" placement="bottom-center" offset={0}>
          <ColorPicker colors={HIGHLIGHT_COLORS} value={s.highlight}
            onPick={(v) => { v ? chain().setHighlight({ color: v }).run() : chain().unsetHighlight().run(); close() }} />
        </Popover>
      </div>
      <div className="lc-toolbar__divider" />
      <div className="lc-toolbar__group">
        <ToolButton label="Insert table" onClick={() => chain().insertTable({ rows: 3, cols: 3, withHeaderRow: false }).run()}><Icon name="table" /></ToolButton>
        <ToolButton label="Insert image, video, or audio" onClick={onInsertMedia}><Icon name="image" /></ToolButton>
        <ToolButton label="Insert formula" onClick={onInsertFormula}><Icon name="functions" /></ToolButton>
        <button ref={codeRef} type="button" className="lc-icon-btn lc-toolbar__code" aria-label="Code formatting" title="Code formatting"
          aria-haspopup="menu" aria-expanded={open === 'code'} data-active={s.code || s.codeBlock}
          onMouseDown={(e) => e.preventDefault()} onClick={() => setOpen(open === 'code' ? null : 'code')}>
          <Icon name="code" />
        </button>
        <Popover anchorRef={codeRef} open={open === 'code'} onClose={close} role="menu" ariaLabel="Code formatting" className="lc-menu">
          <button type="button" className="lc-menu__item" role="menuitemcheckbox" aria-checked={s.code} aria-disabled={!s.canInlineCode}
            onClick={() => { if (s.canInlineCode) { chain().toggleCode().run(); close() } }}>
            <Icon name="code" size={18} />Inline code
          </button>
          <button type="button" className="lc-menu__item" role="menuitemcheckbox" aria-checked={s.codeBlock} aria-disabled={!s.canCodeBlock}
            onClick={() => { if (s.canCodeBlock) { chain().toggleCodeBlock().run(); close() } }}>
            <Icon name="dataObject" size={18} />Code block
          </button>
        </Popover>
      </div>
      <div className="lc-toolbar__divider" />
      <div className="lc-toolbar__group">
        {/* Only for this participant: it is kept in this browser, not in the shared canvas. */}
        <ToolButton label={vim ? 'Vim mode (on)' : 'Vim mode'} active={vim} onClick={() => { vimSetting.set(!vim); editor.commands.focus() }}><Icon name="keyboard" /></ToolButton>
      </div>
      {vim && <VimStatus editor={editor} />}
    </div>
  )
}

const VIM_LABELS = { normal: 'NORMAL', insert: 'INSERT', visual: 'VISUAL', 'visual-line': 'V-LINE' } as const

/** Current Vim mode at the end of the toolbar. */
function VimStatus({ editor }: { editor: Editor }) {
  const mode = useEditorState({ editor, selector: ({ editor: e }) => vimMode(e.state) })
  if (!mode) return null
  return <span className="lc-vim-status" data-mode={mode} role="status" aria-label={`Vim: ${VIM_LABELS[mode].toLowerCase()} mode`}>{VIM_LABELS[mode]}</span>
}
