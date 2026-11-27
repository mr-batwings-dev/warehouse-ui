import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), ''), ...process.env }
  // The evaluator may supply any of these; first one set wins.
  const apiBase = env.VITE_API_BASE_URL || env.API_BASE_URL || env.REACT_APP_API_BASE_URL || 'http://127.0.0.1:8000'
  return {
    plugins: [react()],
    define: { __API_BASE_URL__: JSON.stringify(apiBase.replace(/\/+$/, '')) },
    server: { host: env.HOST || 'localhost', port: Number(env.PORT) || 5173, strictPort: true },
    preview: { host: env.HOST || 'localhost', port: Number(env.PORT) || 4173, strictPort: true },
  }
})
