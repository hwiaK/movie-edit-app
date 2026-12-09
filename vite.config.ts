import { defineConfig, Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// Strict Content-Security-Policy for the packaged app (the dev server needs inline scripts for hot reload).
const csp = (): Plugin => ({
  name: 'moa-csp',
  apply: 'build',
  transformIndexHtml(html) {
    const policy =
      "default-src 'self'; img-src 'self' data: blob: moa:; media-src 'self' blob: moa:; style-src 'self' 'unsafe-inline'; " +
      "script-src 'self' 'wasm-unsafe-eval' blob:; connect-src 'self' moa: data: blob: https://huggingface.co https://*.huggingface.co https://*.hf.co; font-src 'self' data:; object-src 'none'";
    return html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`);
  },
});

export default defineConfig({
  root: 'src/renderer',
  base: './',
  plugins: [react(), csp()],
  // lets the app point ONNX Runtime at the same wasm file Vite already bundles (no second copy, no CDN)
  resolve: { alias: { '@ort-dist': new URL('./node_modules/onnxruntime-web/dist', import.meta.url).pathname } },
  build: { outDir: '../../dist/renderer', emptyOutDir: true },
  server: { port: 5173, strictPort: true },
});
