// Excalidraw page. Loaded on demand (React.lazy) so text-only canvases stay light.
// With `board`, the scene lives in the shared Yjs document; otherwise in `scene`/`onChange`.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { CaptureUpdateAction, Excalidraw, MainMenu, getSceneVersion, reconcileElements, restoreElements } from '@excalidraw/excalidraw'
import type { Collaborator, ExcalidrawImperativeAPI, SocketId } from '@excalidraw/excalidraw/types'
import '@excalidraw/excalidraw/index.css'
import { LOCAL_ORIGIN, type BoardDoc, type ExcalidrawLike } from './collab'
import type { WhiteboardScene } from './types'
import type { Presence } from '../sync/presence'
import { Icon } from './icons'
import { applyExcalidrawTheme } from './excalidraw-theme'
import { WhiteboardToolbar, useWhiteboardToolState } from './WhiteboardToolbar'

applyExcalidrawTheme()
// Appearance stays local; changing it never writes a shared board's scene or background.
const subscribeTheme = (notify: () => void) => {
  window.addEventListener('meet-theme-change', notify)
  return () => window.removeEventListener('meet-theme-change', notify)
}
const readTheme = () => document.documentElement.getAttribute('data-meet-theme') === 'light' ? 'light' as const : 'dark' as const
const useTheme = () => useSyncExternalStore(subscribeTheme, readTheme)
// New boards are transparent, so the board shows the Canvas card surface exactly (a color would be
// passed through Excalidraw's dark-mode inversion filter). A color picked in the menu still applies.
const BOARD_BACKGROUND = 'transparent'

type Elements = Parameters<typeof getSceneVersion>[0]
type Remote = Parameters<typeof reconcileElements>[1]
type Files = Parameters<ExcalidrawImperativeAPI['addFiles']>[0]
const UI = { canvasActions: { loadScene: false, saveToActiveFile: false, toggleTheme: false } } as const

// Excalidraw's menu without its own links (GitHub, socials) and file saving.
function CanvasMenu({ api }: { api: ExcalidrawImperativeAPI | null }) {
  return (
    <MainMenu>
      <MainMenu.DefaultItems.SaveAsImage />
      <MainMenu.DefaultItems.SearchMenu />
      <MainMenu.Item icon={<Icon name="library" />} onSelect={() => api?.toggleSidebar({ name: 'default', tab: 'library' })}>Library</MainMenu.Item>
      <MainMenu.DefaultItems.Help />
      <MainMenu.DefaultItems.ClearCanvas />
      <MainMenu.Separator />
      <MainMenu.DefaultItems.ChangeCanvasBackground />
    </MainMenu>
  )
}

export default function Whiteboard({ scene, onChange, board, pageId, presence, onApi }: {
  scene?: WhiteboardScene | null; onChange?: (scene: WhiteboardScene) => void
  onApi?: (api: ExcalidrawImperativeAPI | null) => void
  board?: BoardDoc; pageId?: string; presence?: Presence
}) {
  return board ? <SharedWhiteboard board={board} pageId={pageId ?? ''} presence={presence} onApi={onApi} /> : <LocalWhiteboard scene={scene} onChange={onChange ?? (() => {})} />
}

function LocalWhiteboard({ scene, onChange }: { scene?: WhiteboardScene | null; onChange: (scene: WhiteboardScene) => void }) {
  const [api, setApi] = useState<ExcalidrawImperativeAPI | null>(null)
  const theme = useTheme()
  const tools = useWhiteboardToolState()
  // Excalidraw reports every pointer move; only content changes are passed on.
  const last = useRef({
    version: getSceneVersion((scene?.elements ?? []) as Elements),
    files: Object.keys(scene?.files ?? {}).length,
    background: scene?.viewBackgroundColor,
  })
  return (
    <div className="lc-whiteboard">
      <WhiteboardToolbar api={api} state={tools.state} container={tools.container} />
      <div className="lc-whiteboard__board" ref={tools.ref}>
      <Excalidraw
        theme={theme}
        excalidrawAPI={setApi}
        initialData={{
          elements: (scene?.elements ?? []) as Elements,
          files: (scene?.files ?? {}) as never,
          appState: { viewBackgroundColor: scene?.viewBackgroundColor ?? BOARD_BACKGROUND },
          scrollToContent: true,
        }}
        UIOptions={UI}
        onChange={(elements, appState, files) => {
          tools.update(appState)
          const next = { version: getSceneVersion(elements), files: Object.keys(files).length, background: appState.viewBackgroundColor }
          const prev = last.current
          if (next.version === prev.version && next.files === prev.files && next.background === prev.background) return
          last.current = next
          onChange({ elements: elements.filter((e) => !e.isDeleted), files, viewBackgroundColor: appState.viewBackgroundColor })
        }}
      >
        <CanvasMenu api={api} />
      </Excalidraw>
      </div>
    </div>
  )
}

// Excalidraw's own rule: the higher version wins; on a tie, the lower versionNonce.
const beats = (a: ExcalidrawLike, b: ExcalidrawLike) => a.version > b.version || (a.version === b.version && a.versionNonce < b.versionNonce)

function SharedWhiteboard({ board, pageId, presence, onApi }: { board: BoardDoc; pageId: string; presence?: Presence; onApi?: (api: ExcalidrawImperativeAPI | null) => void }) {
  const api = useRef<ExcalidrawImperativeAPI | null>(null)
  const [collaborating, setCollaborating] = useState(false)
  const [toolbarApi, setToolbarApi] = useState<ExcalidrawImperativeAPI | null>(null)
  const theme = useTheme()
  const tools = useWhiteboardToolState()

  useEffect(() => { onApi?.(toolbarApi); return () => onApi?.(null) }, [toolbarApi, onApi])

  // Live cursors of the people on this same board, drawn by Excalidraw itself (collaborators).
  const showPeers = useRef<() => void>(() => {})
  useEffect(() => {
    if (!presence) return
    let frame = 0, latest: Parameters<Parameters<Presence['subscribe']>[0]>[0] = []
    showPeers.current = () => {
      const a = api.current
      if (!a) return
      const here = latest.filter((p) => p.page === pageId)
      const collaborators = new Map<SocketId, Collaborator>(here.map((p) => [p.id as SocketId, {
        id: p.id, socketId: p.id as SocketId, username: p.name, color: p.color, button: p.button,
        pointer: { x: p.x, y: p.y, tool: p.tool },
        selectedElementIds: Object.fromEntries(p.selected.map((id) => [id, true])),
      }]))
      a.updateScene({ collaborators, captureUpdate: CaptureUpdateAction.NEVER })
      setCollaborating(here.length > 0)
    }
    const off = presence.subscribe((peers) => { latest = peers; if (!frame) frame = requestAnimationFrame(() => { frame = 0; showPeers.current() }) })
    return () => { off(); cancelAnimationFrame(frame); presence.update(null) }
  }, [presence, pageId])
  const [initialData] = useState(() => ({
    elements: restoreElements([...board.elements.values()] as never, null),
    files: Object.fromEntries(board.files.entries()) as never,
    appState: { viewBackgroundColor: board.meta.get('bg') ?? BOARD_BACKGROUND },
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
      <WhiteboardToolbar api={toolbarApi} state={tools.state} container={tools.container} />
      <div className="lc-whiteboard__board" ref={tools.ref}>
      <Excalidraw
        theme={theme}
        initialData={initialData}
        excalidrawAPI={(a) => { api.current = a; (window as unknown as { __excalidrawAPI?: unknown }).__excalidrawAPI = a; applyRemote.current(); showPeers.current(); setToolbarApi(a) }}
        isCollaborating={collaborating}
        onPointerUpdate={({ pointer, button }) => presence?.update({
          page: pageId, x: pointer.x, y: pointer.y, tool: pointer.tool, button,
          selected: Object.keys(api.current?.getAppState().selectedElementIds ?? {}),
        })}
        UIOptions={UI}
        onChange={(elements, appState, files) => {
          tools.update(appState)
          pending.current = { elements: elements as unknown as ExcalidrawLike[], files: files as never, bg: appState.viewBackgroundColor }
          if (!timer.current) timer.current = window.setTimeout(flush, 80)
        }}
      >
        <CanvasMenu api={toolbarApi} />
      </Excalidraw>
      </div>
    </div>
  )
}
