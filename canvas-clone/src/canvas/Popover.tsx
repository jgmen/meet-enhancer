import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'

type Placement = 'bottom-start' | 'bottom-center' | 'top-start'

interface PopoverProps {
  anchorRef: RefObject<HTMLElement | null>
  open: boolean
  onClose: () => void
  placement?: Placement
  offset?: number
  className?: string
  role?: string
  ariaLabel?: string
  children: ReactNode
}

/** Popover posicionado por geometria, fechado por Escape ou clique fora. */
export function Popover({ anchorRef, open, onClose, placement = 'bottom-start', offset = 4, className = '', role, ariaLabel, children }: PopoverProps) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)

  useLayoutEffect(() => {
    if (!open) { setPos(null); return }
    const place = () => {
      const a = anchorRef.current?.getBoundingClientRect()
      const p = ref.current?.getBoundingClientRect()
      if (!a || !p) return
      let left = placement === 'bottom-center' ? a.left + a.width / 2 - p.width / 2 : a.left
      let top = placement === 'top-start' ? a.top - p.height - offset : a.bottom + offset
      if (placement === 'bottom-start' && top + p.height > window.innerHeight - 8) top = a.top - p.height - offset
      left = Math.max(8, Math.min(left, window.innerWidth - p.width - 8))
      top = Math.max(8, top)
      setPos({ left, top })
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true) }
  }, [open, anchorRef, placement, offset])

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node
      if (ref.current?.contains(t) || anchorRef.current?.contains(t)) return
      onClose()
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { onClose(); anchorRef.current?.focus() } }
    document.addEventListener('pointerdown', onDown, true)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('pointerdown', onDown, true); document.removeEventListener('keydown', onKey) }
  }, [open, onClose, anchorRef])

  useEffect(() => {
    if (!open || !pos) return
    const first = ref.current?.querySelector<HTMLElement>('[aria-checked="true"], [role^="menuitem"], button')
    first?.focus({ preventScroll: true })
  }, [open, pos !== null])

  if (!open) return null
  return createPortal(
    <div
      ref={ref}
      role={role}
      aria-label={ariaLabel}
      className={`lc-root-portal lc-popover ${className}`}
      style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999, visibility: pos ? 'visible' : 'hidden' }}
      onKeyDown={(e) => {
        if (role !== 'menu') return
        const items = [...(ref.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? [])]
        const i = items.indexOf(document.activeElement as HTMLElement)
        if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length]?.focus() }
        if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length]?.focus() }
      }}
    >
      {children}
    </div>,
    document.body,
  )
}

/** Tooltip escuro (fundo #121117, raio 4px) usado nas amostras de cor. */
export function Tooltip({ anchor, text }: { anchor: HTMLElement | null; text: string }) {
  if (!anchor) return null
  const r = anchor.getBoundingClientRect()
  return createPortal(
    <div className="lc-root-portal lc-tooltip" role="tooltip" style={{ left: r.left + r.width / 2, top: r.bottom + 6 }}>{text}</div>,
    document.body,
  )
}
