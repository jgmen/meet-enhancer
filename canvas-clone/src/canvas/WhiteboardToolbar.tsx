// Whiteboard tools in the Canvas toolbar (same buttons, icons and layout as the text toolbar),
// replacing Excalidraw's floating one. Tools go through Excalidraw's API (setActiveTool);
// undo/redo press Excalidraw's own (hidden) buttons, so its history and shortcuts stay in charge.
import { Fragment, useCallback, useRef, useState } from 'react'
import type { AppState, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { Icon, type IconName } from './icons'
import { ToolButton } from './Toolbar'

type ToolType = 'selection' | 'hand' | 'rectangle' | 'diamond' | 'ellipse' | 'arrow' | 'line' | 'freedraw' | 'text' | 'image' | 'eraser' | 'laser'
export interface WhiteboardToolState { tool: string; locked: boolean; canUndo: boolean; canRedo: boolean }

const GROUPS: [ToolType, string, IconName, string?][][] = [
  [['selection', 'Select (V)', 'arrowSelector'], ['hand', 'Hand (H)', 'panTool']],
  [['rectangle', 'Rectangle (R)', 'square'], ['diamond', 'Diamond (D)', 'square', 'lc-icon--diamond'], ['ellipse', 'Ellipse (O)', 'circle'],
    ['arrow', 'Arrow (A)', 'northEast'], ['line', 'Line (L)', 'line']],
  [['freedraw', 'Draw (P)', 'stylus'], ['text', 'Text (T)', 'title'], ['image', 'Insert image (9)', 'image'], ['eraser', 'Eraser (E)', 'eraser']],
  [['laser', 'Laser pointer (K)', 'laser']],
]

export function WhiteboardToolbar({ api, state, container }: { api: ExcalidrawImperativeAPI | null; state: WhiteboardToolState; container: HTMLElement | null }) {
  const press = (testId: string) => container?.querySelector<HTMLButtonElement>(`[data-testid="${testId}"]`)?.click()
  const pick = (type: ToolType) => api?.setActiveTool({ type, locked: state.locked })
  return (
    <div className="lc-toolbar" role="toolbar" aria-label="Whiteboard tools">
      <div className="lc-toolbar__group">
        <ToolButton label="Undo" disabled={!state.canUndo} onClick={() => press('button-undo')}><Icon name="undo" /></ToolButton>
        <ToolButton label="Redo" disabled={!state.canRedo} onClick={() => press('button-redo')}><Icon name="redo" /></ToolButton>
      </div>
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
    </div>
  )
}

/** Toolbar state from Excalidraw's onChange; undo/redo availability read from its own buttons. */
export function useWhiteboardToolState() {
  const [state, setState] = useState<WhiteboardToolState>({ tool: 'selection', locked: false, canUndo: false, canRedo: false })
  const [container, setContainer] = useState<HTMLElement | null>(null)
  const frame = useRef(0)
  const latest = useRef<AppState | null>(null)
  const update = useCallback((appState: AppState) => {
    latest.current = appState
    if (frame.current) return
    // After Excalidraw has rendered, so its undo/redo buttons reflect the change.
    frame.current = requestAnimationFrame(() => {
      frame.current = 0
      const appState = latest.current
      if (!appState) return
      const enabled = (id: string) => !(container?.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`)?.disabled ?? true)
      const next = { tool: appState.activeTool.type, locked: appState.activeTool.locked, canUndo: enabled('button-undo'), canRedo: enabled('button-redo') }
      setState((prev) => (prev.tool === next.tool && prev.locked === next.locked && prev.canUndo === next.canUndo && prev.canRedo === next.canRedo ? prev : next))
    })
  }, [container])
  return { state, update, container, ref: setContainer }
}

