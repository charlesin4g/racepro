import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Capacitor 的 WKWebView 从 capacitor://localhost 加载本地资源；Vite 默认给入口
// 脚本/样式加 crossorigin 并使用绝对路径，会被 WebView 的 CORS 校验拒绝，页面空白。
function capacitorLocalAssets() {
  return {
    name: 'capacitor-local-assets',
    apply: 'build',
    closeBundle() {
      const file = 'dist/index.html'
      if (!fs.existsSync(file)) return
      let html = fs.readFileSync(file, 'utf8')
      html = html.replace(/\s+crossorigin(?==|\s|>)/g, '')
      html = html.replace(/(src|href)="\/assets\//g, '$1="./assets/')
      fs.writeFileSync(file, html)
    },
  }
}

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

// Glisse 1.0.2 未公开弹簧参数。调低阻尼，让 TabBar 自带透镜在越过目标后轻微回弹，
// 与底部导航上叠加的双层玻璃镜片保持同步。
function glisseSlowTabSpring() {
  const restPattern = /const REST = \[\s*1024,\s*58\.9,\s*676,\s*47\.8\s*\];/
  const dragPattern = /const DRAG = \[\s*2500,\s*94,\s*576,\s*44\.2\s*\];/
  return {
    name: 'glisse-slow-tab-spring',
    transform(code, id) {
      if (!id.includes('glisse/dist/index.js')) return null
      if (!restPattern.test(code) || !dragPattern.test(code)) return null
      const next = code
        .replace(restPattern, 'const REST = [120, 14, 320, 24];')
        .replace(dragPattern, 'const DRAG = [180, 18, 380, 26];')
      return {
        code: next,
        map: null,
      }
    },
  }
}

export default defineConfig(({ mode }) => {
  // `--mode web` builds the server-hosted app under /m/ with same-origin /api.
  // Native packages keep the default build plus capacitorLocalAssets().
  const web = mode === 'web'
  return {
    ...(web ? { base: '/m/' } : {}),
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return
            if (id.includes('/node_modules/react-router') || id.includes('/node_modules/@remix-run/')) return 'vendor-router'
            if (id.includes('/node_modules/react-dom/') || id.includes('/node_modules/react/') || id.includes('/node_modules/scheduler/')) return 'vendor-react'
            if (id.includes('/node_modules/glisse/')) return 'vendor-glisse'
            if (id.includes('/node_modules/@capacitor/')) return 'vendor-capacitor'
          },
        },
      },
    },
    plugins: [
      react(),
      glisseSlowTabSpring(),
      ...(web ? [] : [capacitorLocalAssets()]),
    ],
    optimizeDeps: {
      // 开发服务也要让 Glisse 经过上面的 Vite 转换。
      exclude: ['glisse'],
    },
    preview: { proxy },
    server: {
      port: 5175,
      // 与 Web 端共用同一套卡片地点格式化工具。
      fs: { allow: [process.cwd(), fileURLToPath(new URL('..', import.meta.url))] },
      proxy,
    },
  }
})
