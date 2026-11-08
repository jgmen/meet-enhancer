import { useRef, useState } from 'react'
import { useEditorState, type Editor } from '@tiptap/react'
import {
  Undo2, Redo2, ChevronDown, Bold, Italic, Underline, Strikethrough, ListOrdered, List,
  Table, ImagePlus, SquareRadical, Baseline, Highlighter,
} from 'lucide-react'
import { Popover } from './Popover'
import { ColorPicker } from './ColorPicker'
import { DEFAULT_TEXT_COLOR, HIGHLIGHT_COLORS, TEXT_COLORS, TEXT_SIZES } from './constants'

interface ToolbarProps {
  editor: Editor
  onInsertMedia: () => void
  onInsertFormula: () => void
}

const ICON = { size: 20, strokeWidth: 2.25 } as const

function ToolButton({ label, active, disabled, onClick, children }: { label: string; active?: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" className="lc-icon-btn" aria-label={label} title={label} aria-pressed={active ?? undefined}
      disabled={disabled} onMouseDown={(e) => e.preventDefault()} onClick={onClick}>
      {children}
    </button>
  )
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
      ordered: e.isActive('orderedList'),
      bullet: e.isActive('bulletList'),
      fontSize: (e.getAttributes('textStyle').fontSize as string | undefined) ?? null,
      color: (e.getAttributes('textStyle').color as string | undefined) ?? DEFAULT_TEXT_COLOR,
      highlight: (e.getAttributes('highlight').color as string | undefined) ?? '',
    }),
  })

  const [open, setOpen] = useState<null | 'size' | 'color' | 'highlight'>(null)
  const sizeRef = useRef<HTMLButtonElement>(null)
  const colorRef = useRef<HTMLButtonElement>(null)
  const highlightRef = useRef<HTMLButtonElement>(null)
  const close = () => setOpen(null)
  const sizeLabel = TEXT_SIZES.find((o) => o.value === s.fontSize)?.label ?? 'Small'
  const chain = () => editor.chain().focus()

  return (
    <div className="lc-toolbar" role="toolbar" aria-label="Formatting">
      <div className="lc-toolbar__group">
        <ToolButton label="Undo" disabled={!s.canUndo} onClick={() => chain().undo().run()}><Undo2 {...ICON} /></ToolButton>
        <ToolButton label="Redo" disabled={!s.canRedo} onClick={() => chain().redo().run()}><Redo2 {...ICON} /></ToolButton>
      </div>
      <div className="lc-toolbar__divider" />
      <div className="lc-toolbar__group">
        <button ref={sizeRef} type="button" className="lc-select" aria-label="Text size" aria-haspopup="menu" aria-expanded={open === 'size'}
          onMouseDown={(e) => e.preventDefault()} onClick={() => setOpen(open === 'size' ? null : 'size')}>
          <span>{sizeLabel}</span>
          <ChevronDown size={24} strokeWidth={2} />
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
        <ToolButton label="Bold" active={s.bold} onClick={() => chain().toggleBold().run()}><Bold {...ICON} strokeWidth={3} /></ToolButton>
        <ToolButton label="Italic" active={s.italic} onClick={() => chain().toggleItalic().run()}><Italic {...ICON} /></ToolButton>
        <ToolButton label="Underline" active={s.underline} onClick={() => chain().toggleUnderline().run()}><Underline {...ICON} /></ToolButton>
        <ToolButton label="Strikethrough" active={s.strike} onClick={() => chain().toggleStrike().run()}><Strikethrough {...ICON} /></ToolButton>
      </div>
      <div className="lc-toolbar__divider" />
      <div className="lc-toolbar__group">
        <ToolButton label="Numbered list" active={s.ordered} onClick={() => chain().toggleOrderedList().run()}><ListOrdered {...ICON} /></ToolButton>
        <ToolButton label="Bulleted list" active={s.bullet} onClick={() => chain().toggleBulletList().run()}><List {...ICON} /></ToolButton>
      </div>
      <div className="lc-toolbar__divider" />
      <div className="lc-toolbar__group">
        <button ref={colorRef} type="button" className="lc-icon-btn" aria-label="Text color" title="Text color" aria-haspopup="dialog" aria-expanded={open === 'color'}
          onMouseDown={(e) => e.preventDefault()} onClick={() => setOpen(open === 'color' ? null : 'color')}>
          <span className="lc-color-icon"><Baseline size={18} strokeWidth={2.25} /></span>
        </button>
        <Popover anchorRef={colorRef} open={open === 'color'} onClose={close} role="dialog" ariaLabel="Text color" placement="bottom-center" offset={0}>
          <ColorPicker colors={TEXT_COLORS} value={s.color}
            onPick={(v) => { v.toLowerCase() === DEFAULT_TEXT_COLOR ? chain().unsetColor().run() : chain().setColor(v).run(); close() }} />
        </Popover>
        <button ref={highlightRef} type="button" className="lc-icon-btn" aria-label="Highlight color" title="Highlight color" aria-haspopup="dialog" aria-expanded={open === 'highlight'}
          onMouseDown={(e) => e.preventDefault()} onClick={() => setOpen(open === 'highlight' ? null : 'highlight')}>
          <span className="lc-color-icon">
            <Highlighter size={18} strokeWidth={2.25} />
          </span>
        </button>
        <Popover anchorRef={highlightRef} open={open === 'highlight'} onClose={close} role="dialog" ariaLabel="Highlight color" placement="bottom-center" offset={0}>
          <ColorPicker colors={HIGHLIGHT_COLORS} value={s.highlight}
            onPick={(v) => { v ? chain().setHighlight({ color: v }).run() : chain().unsetHighlight().run(); close() }} />
        </Popover>
      </div>
      <div className="lc-toolbar__divider" />
      <div className="lc-toolbar__group">
        <ToolButton label="Insert table" onClick={() => chain().insertTable({ rows: 3, cols: 3, withHeaderRow: false }).run()}><Table {...ICON} /></ToolButton>
        <ToolButton label="Insert image, video, or audio" onClick={onInsertMedia}><ImagePlus {...ICON} /></ToolButton>
        <ToolButton label="Insert formula" onClick={onInsertFormula}><SquareRadical {...ICON} /></ToolButton>
      </div>
    </div>
  )
}
