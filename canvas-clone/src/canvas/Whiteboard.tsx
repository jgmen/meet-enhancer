// Excalidraw page. Loaded on demand (React.lazy) so text-only canvases stay light.
// With `board`, the scene lives in the shared Yjs document; otherwise in `scene`/`onChange`.
import { useEffect, useRef, useState } from 'react'
import { CaptureUpdateAction, Excalidraw, getSceneVersion, reconcileElements, restoreElements } from '@excalidraw/excalidraw'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import '@excalidraw/excalidraw/index.css'
import { LOCAL_ORIGIN, type BoardDoc, type ExcalidrawLike } from './collab'
import type { WhiteboardScene } from './types'

type Elements = Parameters<typeof getSceneVersion>[0]
type Remote = Parameters<typeof reconcileElements>[1]
type Files = Parameters<ExcalidrawImperativeAPI['addFiles']>[0]
const UI = { canvasActions: { loadScene: false, saveToActiveFile: false, toggleTheme: false } } as const

export default function Whiteboard({ scene, onChange, board }: { scene?: WhiteboardScene | null; onChange?: (scene: WhiteboardScene) => void; board?: BoardDoc }) {
  return board ? <SharedWhiteboard board={board} /> : <LocalWhiteboard scene={scene} onChange={onChange ?? (() => {})} />
}

function LocalWhiteboard({ scene, onChange }: { scene?: WhiteboardScene | null; onChange: (scene: WhiteboardScene) => void }) {
  // Excalidraw reports every pointer move; only content changes are passed on.
  const last = useRef({
    version: getSceneVersion((scene?.elements ?? []) as Elements),
    files: Object.keys(scene?.files ?? {}).length,
    background: scene?.viewBackgroundColor,
  })
  return (
    <div className="lc-whiteboard">
      <Excalidraw
        theme="dark"
        initialData={{
          elements: (scene?.elements ?? []) as Elements,
          files: (scene?.files ?? {}) as never,
          appState: scene?.viewBackgroundColor ? { viewBackgroundColor: scene.viewBackgroundColor } : {},
          scrollToContent: true,
        }}
        UIOptions={UI}
        onChange={(elements, appState, files) => {
          const next = { version: getSceneVersion(elements), files: Object.keys(files).length, background: appState.viewBackgroundColor }
          const prev = last.current
          if (next.version === prev.version && next.files === prev.files && next.background === prev.background) return
          last.current = next
          onChange({ elements: elements.filter((e) => !e.isDeleted), files, viewBackgroundColor: appState.viewBackgroundColor })
        }}
      />
    </div>
  )
}

// Excalidraw's own rule: the higher version wins; on a tie, the lower versionNonce.
const beats = (a: ExcalidrawLike, b: ExcalidrawLike) => a.version > b.version || (a.version === b.version && a.versionNonce < b.versionNonce)

function SharedWhiteboard({ board }: { board: BoardDoc }) {
  const api = useRef<ExcalidrawImperativeAPI | null>(null)
  const [initialData] = useState(() => ({
    elements: restoreElements([...board.elements.values()] as never, null),
    files: Object.fromEntries(board.files.entries()) as never,
    appState: board.meta.get('bg') ? { viewBackgroundColor: board.meta.get('bg') } : {},
    scrollToContent: true,
  }))

  // Remote document changes -> scene, merged with what is on screen (an element being edited
  // here is left alone) and kept out of the local undo history.
  const applyRemote = useRef(() => {})
  applyRemote.current = () => {
    const a = api.current
    if (!a) return
    const remote = restoreElements([...board.elements.values()] as never, null) as unknown as Remote
    const elements = reconcileElements(a.getSceneElementsIncludingDeleted(), remote, a.getAppState())
    const missing = [...board.files.values()].filter((f) => !a.getFiles()[f.id as string])
    if (missing.length) a.addFiles(missing as unknown as Files)
    const bg = board.meta.get('bg')
    a.updateScene({ elements, ...(bg && bg !== a.getAppState().viewBackgroundColor ? { appState: { viewBackgroundColor: bg } } : {}), captureUpdate: CaptureUpdateAction.NEVER })
  }
  useEffect(() => {
    let frame = 0
    const schedule = (_: unknown, tr: { origin: unknown }) => {
      if (tr.origin !== LOCAL_ORIGIN && !frame) frame = requestAnimationFrame(() => { frame = 0; applyRemote.current() })
    }
    board.elements.observe(schedule); board.files.observe(schedule); board.meta.observe(schedule)
    return () => { cancelAnimationFrame(frame); board.elements.unobserve(schedule); board.files.unobserve(schedule); board.meta.unobserve(schedule) }
  }, [board])

  // Scene -> document, at most every 80 ms. Only elements newer than the stored copy are
  // written, so a merged remote change does not echo back. Copies, because Excalidraw mutates
  // element objects in place.
  const pending = useRef<null | { elements: readonly ExcalidrawLike[]; files: Record<string, Record<string, unknown>>; bg: string }>(null)
  const timer = useRef(0)
  const flush = () => {
    timer.current = 0
    const p = pending.current
    pending.current = null
    if (!p) return
    board.doc.transact(() => {
      for (const element of p.elements) {
        const stored = board.elements.get(element.id)
        if (!stored || beats(element, stored)) board.elements.set(element.id, structuredClone(element))
      }
      for (const [id, file] of Object.entries(p.files)) if (!board.files.has(id)) board.files.set(id, structuredClone(file))
      if (p.bg && board.meta.get('bg') !== p.bg) board.meta.set('bg', p.bg)
    }, LOCAL_ORIGIN)
  }
  useEffect(() => () => { if (timer.current) { clearTimeout(timer.current); flush() } }, [])

  return (
    <div className="lc-whiteboard">
      <Excalidraw
        theme="dark"
        initialData={initialData}
        excalidrawAPI={(a) => { api.current = a; (window as unknown as { __excalidrawAPI?: unknown }).__excalidrawAPI = a; applyRemote.current() }}
        UIOptions={UI}
        onChange={(elements, appState, files) => {
          pending.current = { elements: elements as unknown as ExcalidrawLike[], files: files as never, bg: appState.viewBackgroundColor }
          if (!timer.current) timer.current = window.setTimeout(flush, 80)
        }}
      />
    </div>
  )
}
