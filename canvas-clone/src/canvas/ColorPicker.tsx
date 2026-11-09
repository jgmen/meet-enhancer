import { useState } from 'react'
import type { ColorOption } from './types'
import { Tooltip } from './Popover'
import { Icon } from './icons'

interface ColorPickerProps {
  colors: ColorOption[]
  value: string
  onPick: (value: string) => void
}

const isLight = (hex: string) => {
  if (!hex) return true
  const n = parseInt(hex.slice(1), 16)
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255]
  return 0.299 * r + 0.587 * g + 0.114 * b > 150
}

/** 6×3 grid of 24px swatches, filled column by column, with a selection checkmark. */
export function ColorPicker({ colors, value, onPick }: ColorPickerProps) {
  const [hover, setHover] = useState<{ el: HTMLElement; name: string } | null>(null)
  return (
    <div className="lc-swatches" role="radiogroup">
      {colors.map((c) => {
        const selected = c.value.toLowerCase() === value.toLowerCase()
        const outlined = c.value === '' || c.value.toLowerCase() === '#ffffff'
        return (
          <button
            key={c.name}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={c.name}
            className={`lc-swatch${outlined ? ' lc-swatch--outlined' : ''}`}
            style={{ background: c.value || 'transparent' }}
            onMouseEnter={(e) => setHover({ el: e.currentTarget, name: c.name })}
            onMouseLeave={() => setHover(null)}
            onFocus={(e) => setHover({ el: e.currentTarget, name: c.name })}
            onBlur={() => setHover(null)}
            onClick={() => onPick(c.value)}
          >
            {selected && <span className="lc-swatch__check" style={{ color: isLight(c.value) ? '#1f1f1f' : '#ffffff' }}><Icon name="check" size={16} /></span>}
          </button>
        )
      })}
      <Tooltip anchor={hover?.el ?? null} text={hover?.name ?? ''} />
    </div>
  )
}
