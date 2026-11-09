// Excalidraw page. Loaded on demand (React.lazy) so text-only canvases stay light.
import { useRef } from 'react'
import { Excalidraw, getSceneVersion } from '@excalidraw/excalidraw'
import '@excalidraw/excalidraw/index.css'
import type { WhiteboardScene } from './types'

type Elements = Parameters<typeof getSceneVersion>[0]

export default function Whiteboard({ scene, onChange }: { scene?: WhiteboardScene | null; onChange: (scene: WhiteboardScene) => void }) {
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
        UIOptions={{ canvasActions: { loadScene: false, saveToActiveFile: false, toggleTheme: false } }}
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
