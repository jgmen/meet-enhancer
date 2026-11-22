import { cpSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

const outDir = fileURLToPath(new URL('../extension/canvas', import.meta.url))

// Excalidraw loads its fonts by URL; ship them next to the page. Xiaolai (CJK, 13 MB)
// is left out: CJK text falls back to Excalidraw's CDN for that font only.
const excalidrawFonts: Plugin = {
  name: 'excalidraw-fonts',
  apply: 'build',
  closeBundle() {
    const source = fileURLToPath(new URL('./node_modules/@excalidraw/excalidraw/dist/prod/fonts', import.meta.url))
    cpSync(source, `${outDir}/fonts`, { recursive: true, filter: (path) => !path.includes('/Xiaolai') })
  },
}

// `vite build --mode extension` emits the Meet entries (meet.html: Canvas, polls.html: Polls, qa.html: Q&A, assistant.html:
// private AI assistant) into the extension,
// with relative paths so it loads from chrome-extension://<id>/canvas/.
export default defineConfig(({ mode }) => ({
  plugins: [react(), ...(mode === 'extension' ? [excalidrawFonts] : [])],
  ...(mode === 'extension' && {
    base: './',
    build: {
      outDir,
      emptyOutDir: true,
      rollupOptions: { input: ['meet.html', 'assistant.html', 'polls.html', 'qa.html'] },
    },
  }),
}))
