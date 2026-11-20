import type { ReactNode } from 'react'
import { Icon } from './icons'

export function ToolButton({ label, active, disabled, onClick, children }: { label: string; active?: boolean; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return <button type="button" className="lc-icon-btn" aria-label={label} title={label} aria-pressed={active ?? undefined}
    disabled={disabled} onMouseDown={e => e.preventDefault()} onClick={onClick}>{children}</button>
}

export function HistoryTools({ canUndo, canRedo, undo, redo }: { canUndo: boolean; canRedo: boolean; undo: () => void; redo: () => void }) {
  return <div className="lc-toolbar__group" role="group" aria-label="History">
    <ToolButton label="Undo" disabled={!canUndo} onClick={undo}><Icon name="undo" /></ToolButton>
    <ToolButton label="Redo" disabled={!canRedo} onClick={redo}><Icon name="redo" /></ToolButton>
  </div>
}

/** The same viewport controls for PDF and whiteboard. The engines own the zoom. */
export function ZoomControls({ zoom, onOut, onIn, onReset, onFit, fitLabel, onFitWidth, disabled }: {
  zoom: number; onOut: () => void; onIn: () => void; onReset: () => void; onFit: () => void;
  fitLabel: string; onFitWidth?: () => void; disabled?: boolean
}) {
  return <div className="lc-toolbar__group lc-toolbar__group--divided lc-zoom" role="group" aria-label="View">
    <ToolButton label="Zoom out" disabled={disabled} onClick={onOut}><Icon name="zoomOut" /></ToolButton>
    <button type="button" className="lc-zoom__value" aria-label="Reset zoom to 100%" title="Reset zoom to 100%" disabled={disabled} onClick={onReset}>{Math.round(zoom * 100)}%</button>
    <ToolButton label="Zoom in" disabled={disabled} onClick={onIn}><Icon name="zoomIn" /></ToolButton>
    {onFitWidth && <ToolButton label="Fit to width" disabled={disabled} onClick={onFitWidth}><Icon name="fitWidth" /></ToolButton>}
    <ToolButton label={fitLabel} disabled={disabled} onClick={onFit}><Icon name="fitPage" /></ToolButton>
  </div>
}
