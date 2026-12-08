import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// In dev, /api and /ws are forwarded to the Node backend on :4000
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': 'http://localhost:4000',
      '/ws': { target: 'ws://localhost:4000', ws: true },
    },
  },
})
