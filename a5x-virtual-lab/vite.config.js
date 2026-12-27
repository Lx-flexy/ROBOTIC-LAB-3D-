import { defineConfig } from 'vite';
export default defineConfig({
  root: '.',
  publicDir: 'public',
  build: {
    outDir: 'dist',
    assetsInlineLimit: 4096,
    chunkSizeWarningLimit: 650,
    rollupOptions: {
      input: {
        main: 'index.html',
        remote: 'remote.html',
      },
      output: {
        manualChunks: {
          three: ['three'],
          gsap: ['gsap'],
          firebase: ['firebase/app', 'firebase/auth', 'firebase/database'],
        },
      },
    },
  },
  server: { port: 3000, open: true },
});
