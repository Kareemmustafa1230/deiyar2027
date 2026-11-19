import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { createReadStream, existsSync } from 'node:fs'
import { basename, extname, resolve } from 'node:path'
import { defineConfig } from 'vite'

const api = process.env.API_URL || 'http://localhost:5188'
const uploadsDir = resolve(import.meta.dirname, '../MyProject.API/wwwroot/uploads')
const imageTypes = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' }

/** In development, shows uploaded photos even when the API started before its uploads folder existed. */
const localUploads = {
  name: 'local-uploads',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use('/uploads', (req, res, next) => {
      const file = resolve(uploadsDir, basename(decodeURIComponent((req.url || '').split('?')[0])))
      const type = imageTypes[extname(file).toLowerCase()]
      if (!type || !existsSync(file)) return next()
      res.setHeader('Content-Type', type)
      createReadStream(file).pipe(res)
    })
  },
}

export default defineConfig({
  plugins: [react(), tailwindcss(), localUploads],
  server: {
    port: 5173,
    proxy: {
      '/api': api,
      '/uploads': api,
      '/hubs': { target: api, ws: true },
    },
  },
})
