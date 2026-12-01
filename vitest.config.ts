import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import path from 'node:path'

// Frontend runtime tests (jsdom). Kept separate from vite.config.ts so Figma dev plugins are not loaded.
export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@': path.resolve(__dirname, './src') } },
  test: { environment: 'jsdom', include: ['src/test/**/*.test.tsx'], restoreMocks: true },
})
