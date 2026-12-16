import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // Native file notifications can fail on Windows network drives.
    watch: process.platform === 'win32' ? {
      usePolling: true,
      interval: 500,
      ignored: ['**/data/**', '**/migration-backups/**', '**/tmp/**'],
    } : undefined,
    proxy: {
      '/api': 'http://localhost:4000',
    },
  },
})
