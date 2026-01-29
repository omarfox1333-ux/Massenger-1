import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,      // Port number
    open: true,      // Open browser automatically
    host: true       // Allow access from network (for testing on mobile)
  }
})