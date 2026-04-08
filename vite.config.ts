import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const sandboxTarget =
    env.VITE_API_PROXY_SANDBOX_TARGET || 'https://api-sandbox.bempaggo.io'
  const productionTarget =
    env.VITE_API_PROXY_PRODUCTION_TARGET || 'https://api.bempaggo.io'

  return {
    plugins: [react()],
    server: {
      port: 5173,
      proxy: {
        '/api-sandbox': {
          target: sandboxTarget,
          changeOrigin: true,
          secure: true,
          rewrite: (p) => p.replace(/^\/api-sandbox/, '/api'),
        },
        '/api-production': {
          target: productionTarget,
          changeOrigin: true,
          secure: true,
          rewrite: (p) => p.replace(/^\/api-production/, '/api'),
        },
      },
    },
  }
})
