import { defineConfig, Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// Strict Content-Security-Policy for the packaged app (the dev server needs inline scripts for hot reload).
const csp = (): Plugin => ({
  name: 'moa-csp',
  apply: 'build',
  transformIndexHtml(html) {
    const policy =
      "default-src 'self'; img-src 'self' data: blob: moa:; media-src 'self' blob: moa:; style-src 'self' 'unsafe-inline'; " +
      "script-src 'self'; connect-src 'self' moa: data:; font-src 'self' data:; object-src 'none'";
    return html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`);
  },
});

export default defineConfig({
  root: 'src/renderer',
  base: './',
  plugins: [react(), csp()],
  build: { outDir: '../../dist/renderer', emptyOutDir: true },
  server: { port: 5173, strictPort: true },
});
