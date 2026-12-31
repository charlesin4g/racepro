import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const proxy = {
  '/api': {
    target: 'http://127.0.0.1:8787',
    changeOrigin: true,
    configure(server) {
      server.on('proxyReq', (out, req) => {
        if (req.headers.origin === 'http://' + req.headers.host)
          out.setHeader('Origin', 'http://127.0.0.1:8787')
      })
    },
  },
}
export default defineConfig(({ mode }) => ({
  ...(mode === 'admin'
    ? {
        root: 'admin',
        base: '/admin/',
        build: { outDir: '../dist/admin', emptyOutDir: true },
      }
    : {}),
  plugins: [react()],
  preview: { proxy },

  server: {
    port: mode === 'admin' ? 5174 : 5173,
    // 与移动端共用仓库根 shared/ 的纯规则模块。
    fs: { allow: [process.cwd(), fileURLToPath(new URL('..', import.meta.url))] },
    proxy,
    open: true,
  },
}))
