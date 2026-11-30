import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Builds the Custom UI for the Greenlight project page into static/main/build
// (the path the manifest's `main` resource points at). Relative base so assets
// load inside the Forge iframe. Everything is bundled locally: no CDN, no egress.
export default defineConfig({
  root: __dirname,
  base: './',
  plugins: [react()],
  build: {
    outDir: 'build',
    emptyOutDir: true,
    // Keep CSS in a file (no inline <style>), so no 'unsafe-inline' is needed.
    cssCodeSplit: false,
    modulePreload: { polyfill: false },
  },
});
