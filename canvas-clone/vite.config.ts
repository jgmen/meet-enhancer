import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// `vite build --mode extension` emits the Meet entry (meet.html) into the extension,
// with relative paths so it loads from chrome-extension://<id>/canvas/.
export default defineConfig(({ mode }) => ({
  plugins: [react()],
  ...(mode === 'extension' && {
    base: './',
    build: {
      outDir: '../extension/canvas',
      emptyOutDir: true,
      rollupOptions: { input: 'meet.html' },
    },
  }),
}))
