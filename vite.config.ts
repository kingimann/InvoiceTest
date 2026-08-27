import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const API_PORT = process.env.API_PORT ?? '8787'

/**
 * Two build targets:
 *
 *  - default: the app talks to the Node supplier proxy over /api.
 *  - `--mode standalone`: one self-contained page with an in-browser stand-in
 *    for that proxy, for hosting the demo somewhere with no server behind it.
 */
export default defineConfig(({ mode }) => {
  const standalone = mode === 'standalone'
  return {
    plugins: [react()],
    base: standalone ? './' : '/',
    define: {
      'import.meta.env.VITE_STANDALONE': JSON.stringify(standalone),
    },
    server: {
      port: 5173,
      proxy: {
        '/api': {
          target: `http://localhost:${API_PORT}`,
          changeOrigin: true,
        },
      },
    },
    build: {
      outDir: standalone ? 'dist-standalone' : 'dist',
      sourcemap: !standalone,
      // One file, so the post-build step can inline it into a single page.
      rollupOptions: standalone ? { output: { inlineDynamicImports: true } } : {},
    },
  }
})
