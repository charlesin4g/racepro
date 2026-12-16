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

export default defineConfig({
  plugins: [react()],
  preview: { proxy },
  server: {
    port: 5175,
    proxy,
  },
})
