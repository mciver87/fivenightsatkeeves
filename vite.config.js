import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  root: '.',
  publicDir: false,
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    target: 'es2020',
    minify: 'esbuild',
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      input: 'index.html',
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three')) return 'three-vendor';
          if (id.includes('node_modules/peerjs')) return 'peer-vendor';
          if (id.includes('/src/engine/')) return 'keevys-engine';
        },
      },
    },
  },
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/lan-ws': {
        target: 'ws://localhost:8080',
        ws: true,
      },
      '/lan-hosts': 'http://localhost:8080',
      '/lan-version': 'http://localhost:8080',
      '/lan-stats': 'http://localhost:8080',
      '/lan-creators': 'http://localhost:8080',
      '/lan-friends': 'http://localhost:8080',
      '/lan-prizes': 'http://localhost:8080',
      '/lan-statues': 'http://localhost:8080',
      '/lan-update': 'http://localhost:8080',
      '/woods-save': 'http://localhost:8080',
      '/story-save': 'http://localhost:8080',
      '/story-best': 'http://localhost:8080',
      '/health': 'http://localhost:8080',
    },
  },
});
