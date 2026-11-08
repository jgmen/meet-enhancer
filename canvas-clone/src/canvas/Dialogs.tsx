import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import katex from 'katex'
import { Star } from 'lucide-react'

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])
  return createPortal(
    <div className="lc-root-portal lc-dialog-backdrop" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="lc-dialog" role="dialog" aria-modal="true" aria-label={title}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>,
    document.body,
  )
}

export function FormulaDialog({ initial = '', onSubmit, onClose }: { initial?: string; onSubmit: (latex: string) => void; onClose: () => void }) {
  const [latex, setLatex] = useState(initial)
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { ref.current?.focus() }, [])
  const html = useMemo(() => {
    try { return katex.renderToString(latex || '\;', { throwOnError: true }) } catch { return null }
  }, [latex])
  return (
    <Dialog title="Insert formula" onClose={onClose}>
      <textarea ref={ref} rows={3} value={latex} placeholder="e.g. \frac{a}{b} + \sqrt{x}" aria-label="LaTeX"
        onChange={(e) => setLatex(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && html && latex.trim()) onSubmit(latex.trim()) }} />
      <div className="lc-dialog__preview" aria-live="polite">
        {html ? <span dangerouslySetInnerHTML={{ __html: html }} /> : <span style={{ color: 'var(--lc-text-muted)' }}>Invalid formula</span>}
      </div>
      <div className="lc-dialog__actions">
        <button type="button" className="lc-btn" onClick={onClose}>Cancel</button>
        <button type="button" className="lc-btn lc-btn--primary" disabled={!html || !latex.trim()} onClick={() => onSubmit(latex.trim())}>Insert</button>
      </div>
    </Dialog>
  )
}

export function RateDialog({ onSubmit, onClose }: { onSubmit: (rating: number, comment: string) => void; onClose: () => void }) {
  const [rating, setRating] = useState(0)
  const [comment, setComment] = useState('')
  return (
    <Dialog title="Rate Canvas" onClose={onClose}>
      <div className="lc-stars" role="radiogroup" aria-label="Rating">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" role="radio" aria-checked={n <= rating} aria-label={`${n} of 5`} onClick={() => setRating(n)}>
            <Star size={28} fill={n <= rating ? 'currentColor' : 'none'} />
          </button>
        ))}
      </div>
      <textarea rows={3} value={comment} placeholder="Tell us more (optional)" aria-label="Comment" style={{ fontFamily: 'inherit' }} onChange={(e) => setComment(e.target.value)} />
      <div className="lc-dialog__actions">
        <button type="button" className="lc-btn" onClick={onClose}>Cancel</button>
        <button type="button" className="lc-btn lc-btn--primary" disabled={!rating} onClick={() => onSubmit(rating, comment)}>Send</button>
      </div>
    </Dialog>
  )
}
