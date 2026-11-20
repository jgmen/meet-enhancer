// Whiteboard tools in the Canvas toolbar (same buttons, icons and layout as the text toolbar),
// replacing Excalidraw's floating one. Tools go through Excalidraw's API (setActiveTool);
// undo/redo press Excalidraw's own (hidden) buttons, so its history and shortcuts stay in charge.
import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { CaptureUpdateAction } from '@excalidraw/excalidraw'
import type { AppState, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { Icon, type IconName } from './icons'
import { ToolButton, HistoryTools, ZoomControls } from './CanvasToolbar'

type ToolType = 'selection' | 'hand' | 'rectangle' | 'diamond' | 'ellipse' | 'arrow' | 'line' | 'freedraw' | 'text' | 'image' | 'eraser' | 'laser'
export interface WhiteboardToolState { tool: string; locked: boolean; canUndo: boolean; canRedo: boolean; zoom: number; menu: string | null }

const GROUPS: [ToolType, string, IconName, string?][][] = [
  [['selection', 'Select (V)', 'arrowSelector'], ['hand', 'Hand (H)', 'panTool']],
  [['rectangle', 'Rectangle (R)', 'square'], ['ellipse', 'Ellipse (O)', 'circle'], ['line', 'Line (L)', 'horizontalRule']],
  [['freedraw', 'Draw (P)', 'stylus'], ['text', 'Text (T)', 'title']],
  [['arrow', 'Arrow (A)', 'northEast'], ['diamond', 'Diamond (D)', 'square', 'lc-icon--diamond'],
    ['image', 'Insert image (9)', 'image'], ['eraser', 'Eraser (E)', 'eraser']],
  [['laser', 'Laser pointer (K)', 'laser']],
]

export function WhiteboardToolbar({ api, state, container }: { api: ExcalidrawImperativeAPI | null; state: WhiteboardToolState; container: HTMLElement | null }) {
  const menuRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const close = () => { if (api?.getAppState().openMenu === 'canvas') api.updateScene({ appState: { openMenu: null } }) }
    window.addEventListener('resize', close)
    return () => window.removeEventListener('resize', close)
  }, [api])
  const press = (testId: string) => container?.querySelector<HTMLButtonElement>(`[data-testid="${testId}"]`)?.click()
  // Use viewport state, not the desktop-only native zoom buttons. Preserve
  // the scene point at the center when switching scale, including on mobile.
  const zoomTo = (requested: number) => {
    if (!api) return
    const current = api.getAppState()
    const value = Math.max(.1, Math.min(30, Math.round(requested * 100) / 100)) as AppState['zoom']['value']
    const shift = 1 / value - 1 / current.zoom.value
    api.updateScene({
      appState: { zoom: { ...current.zoom, value }, scrollX: current.scrollX + current.width * shift / 2,
        scrollY: current.scrollY + current.height * shift / 2, userToFollow: null },
      captureUpdate: CaptureUpdateAction.NEVER,
    })
  }
  const pick = (type: ToolType) => api?.setActiveTool({ type, locked: state.locked })
  return (
    <div className="lc-toolbar" role="toolbar" aria-label="Whiteboard tools">
      <HistoryTools canUndo={state.canUndo} canRedo={state.canRedo} undo={() => press('button-undo')} redo={() => press('button-redo')} />
      {GROUPS.map((group, i) => (
        <Fragment key={i}>
          <div className="lc-toolbar__divider" />
          <div className="lc-toolbar__group">
            {group.map(([type, label, icon, className]) => (
              <ToolButton key={type} label={label} active={state.tool === type} onClick={() => pick(type)}>
                <Icon name={icon} className={className} />
              </ToolButton>
            ))}
          </div>
        </Fragment>
      ))}
      <div className="lc-toolbar__divider" />
      <div className="lc-toolbar__group">
        <ToolButton label={state.locked ? 'Unlock tool (Q)' : 'Keep tool active after drawing (Q)'} active={state.locked}
          onClick={() => api?.setActiveTool({ type: state.tool as ToolType, locked: !state.locked })}>
          <Icon name={state.locked ? 'lock' : 'lockOpen'} />
        </ToolButton>
      </div>
      <div className="lc-toolbar__view">
        <ZoomControls zoom={state.zoom} disabled={!api} onOut={() => zoomTo((api?.getAppState().zoom.value ?? 1) - .1)}
          onIn={() => zoomTo((api?.getAppState().zoom.value ?? 1) + .1)}
          onReset={() => zoomTo(1)}
          onFit={() => api?.scrollToContent(undefined, { fitToContent: true, animate: false })} fitLabel="Fit content" />
        <div className="lc-toolbar__group lc-toolbar__group--divided">
          <button ref={menuRef} type="button" className="lc-icon-btn" aria-label="Whiteboard options" title="Whiteboard options"
            data-prevent-outside-click="true" aria-haspopup="menu" aria-expanded={state.menu === 'canvas'} disabled={!api} onMouseDown={e => e.preventDefault()}
            onClick={() => {
              const rect = menuRef.current?.getBoundingClientRect()
              if (rect && container) {
                container.style.setProperty('--lc-board-menu-left', `${Math.max(8, Math.min(rect.right - 280, window.innerWidth - 288))}px`)
                container.style.setProperty('--lc-board-menu-top', `${rect.bottom + 4}px`)
              }
              api?.updateScene({ appState: { openMenu: state.menu === 'canvas' ? null : 'canvas' } })
            }}><Icon name="moreHoriz" /></button>
        </div>
      </div>
    </div>
  )
}

/** Toolbar state from Excalidraw's onChange; undo/redo availability read from its own buttons. */
export function useWhiteboardToolState() {
  const [state, setState] = useState<WhiteboardToolState>({ tool: 'selection', locked: false, canUndo: false, canRedo: false, zoom: 1, menu: null })
  const [container, setContainer] = useState<HTMLElement | null>(null)
  const frame = useRef(0)
  const latest = useRef<AppState | null>(null)
  useEffect(() => () => cancelAnimationFrame(frame.current), [])
  const update = useCallback((appState: AppState) => {
    latest.current = appState
    if (frame.current) return
    // After Excalidraw has rendered, so its undo/redo buttons reflect the change.
    frame.current = requestAnimationFrame(() => {
      frame.current = 0
      const appState = latest.current
      if (!appState) return
      const enabled = (id: string) => !(container?.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`)?.disabled ?? true)
      const next = { tool: appState.activeTool.type, locked: appState.activeTool.locked, canUndo: enabled('button-undo'), canRedo: enabled('button-redo'), zoom: appState.zoom.value, menu: appState.openMenu }
      setState((prev) => (prev.tool === next.tool && prev.locked === next.locked && prev.canUndo === next.canUndo && prev.canRedo === next.canRedo && prev.zoom === next.zoom && prev.menu === next.menu ? prev : next))
    })
  }, [container])
  return { state, update, container, ref: setContainer }
}

