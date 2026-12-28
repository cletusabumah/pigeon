import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

/** GitHub Pages only serves files, so not every reader works there (see src/config.js). */
function checkReader(mode) {
  const { VITE_OCR_PROVIDER: reader = '', VITE_SCAN_URL: service } = loadEnv(mode, import.meta.dirname)
  if (mode !== 'pages' || ['', 'pigeon'].includes(reader)) return
  if (reader !== 'claude_vision') throw new Error(`OCR_PROVIDER=${reader} does not work on GitHub Pages. Use pigeon.`)
  if (!service) throw new Error('OCR_PROVIDER=claude_vision also needs SCAN_URL. See scan-service/SETUP.md.')
}

export default defineConfig(({ mode }) => {
  checkReader(mode)
  return {
    plugins: [react()],
    worker: { format: 'es' }, // the reader's runtime is split into several files
    // Only a web worker imports this. Vite would notice that during the first scan and reload the page.
    optimizeDeps: { include: ['onnxruntime-web/wasm'] },
    server: {
      proxy: {
        '/api': {
          target: 'http://localhost:8000',
          changeOrigin: true,
        },
        '/health': {
          target: 'http://localhost:8000',
          changeOrigin: true,
        },
      },
    },
  }
})
