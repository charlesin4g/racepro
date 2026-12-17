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

// Glisse 1.0.2 未公开弹簧参数。调整其原生弹簧，让透镜和标签副本保持同步。
function glisseSlowTabSpring() {
  const restPattern = /const REST = \[\s*1024,\s*58\.9,\s*676,\s*47\.8\s*\];/
  const dragPattern = /const DRAG = \[\s*2500,\s*94,\s*576,\s*44\.2\s*\];/
  return {
    name: 'glisse-slow-tab-spring',
    transform(code, id) {
      if (!id.includes('glisse/dist/index.js')) return null
      if (!restPattern.test(code) || !dragPattern.test(code)) return null
      const next = code
        .replace(restPattern, 'const REST = [140, 22.5, 220, 27.3];')
        .replace(dragPattern, 'const DRAG = [180, 25.5, 260, 29.7];')
      return {
        code: next,
        map: null,
      }
    },
  }
}

export default defineConfig({
  plugins: [react(), glisseSlowTabSpring()],
  optimizeDeps: {
    // 开发服务也要让 Glisse 经过上面的 Vite 转换。
    exclude: ['glisse'],
  },
  preview: { proxy },
  server: {
    port: 5175,
    proxy,
  },
})
