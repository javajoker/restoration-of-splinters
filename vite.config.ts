import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: {
    host: true,
    port: 5173
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    assetsInlineLimit: 4096,
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/pixi.js')) {
            return 'vendor-pixi';
          }
          if (id.includes('importedLevels.generated.json')) {
            return 'museum-catalog';
          }
          return undefined;
        }
      }
    }
  }
});
