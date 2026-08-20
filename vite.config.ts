import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  publicDir: false,
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    sourcemap: false,
    rollupOptions: {
      input: {
        popup: new URL('popup.html', import.meta.url).pathname,
        panel: new URL('panel.html', import.meta.url).pathname,
        results: new URL('results.html', import.meta.url).pathname,
        devtools: new URL('devtools.html', import.meta.url).pathname,
      },
    },
  },
});
