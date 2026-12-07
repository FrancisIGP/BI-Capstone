import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath } from 'node:url'

export default defineConfig(({ command }) => ({ plugins: [react(), tailwindcss()],
  resolve: {
    alias: command === 'build' ? [
      { find: /^\.\/Personal\.jsx$/, replacement: fileURLToPath(new URL('./src/Personal.production.jsx', import.meta.url)) },
      { find: /^\.\/Admin\.jsx$/, replacement: fileURLToPath(new URL('./src/Admin.production.jsx', import.meta.url)) },
    ] : [],
  },
  server: {port:5173, strictPort:true, proxy:{"/api/admin-event":"http://127.0.0.1:18184","/api/feedback":"http://127.0.0.1:18184","/api/admin":"http://127.0.0.1:18184","/api/auth":"http://127.0.0.1:18184","/api/saved-analyses":"http://127.0.0.1:18184"}} }))
