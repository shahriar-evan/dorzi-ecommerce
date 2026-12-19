import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import supplierTestServer from './scripts/supplierTestServer.js'

export default defineConfig({
  plugins: [react(), supplierTestServer()],
  build: {
    rollupOptions: {
      output: {
        // libraries in their own files: they rarely change, so visitors keep them cached between our deploys
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (id.includes('firebase') || id.includes('@firebase')) return 'firebase';
          if (id.includes('react-dom') || id.includes('/react/') || id.includes('scheduler')) return 'react';
          if (id.includes('lucide-react')) return 'icons';
          return 'vendor';
        },
      },
    },
  },
})
