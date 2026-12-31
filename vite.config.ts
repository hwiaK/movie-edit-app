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

/**
 * transformers.js (4.3) lines its sessions up in one promise chain: after a single failure (a graphics chip that gives
 * up) every later run in the app fails with that same old error, on the processor too. Let the next one start anyway.
 */
const freshAfterFailure = (): Plugin => {
  let done = 0;
  return {
    name: 'moa-transformers-chain',
    apply: 'build',
    transform(code, id) {
      if (!/@huggingface[\\/]transformers[\\/]dist[\\/]/.test(id)) return;
      const out = code.replace(/\b(web(?:Init|Inference)Chain) = \1\.then\(/g, (_m, c) => { done++; return `${c} = ${c}.catch(() => {}).then(`; });
      return out === code ? undefined : { code: out, map: null };
    },
    buildEnd(err) {
      if (!err && done !== 2) this.error(`transformers.js changed: expected 2 session chains to mend, found ${done}. Check whether a failure still blocks later runs.`);
    },
  };
};

export default defineConfig({
  root: 'src/renderer',
  base: './',
  plugins: [react(), csp(), freshAfterFailure()],
  // lets the app point ONNX Runtime at the same wasm file Vite already bundles (no second copy, no CDN)
  resolve: { alias: { '@ort-dist': new URL('./node_modules/onnxruntime-web/dist', import.meta.url).pathname } },
  build: { outDir: '../../dist/renderer', emptyOutDir: true },
  server: { port: 5173, strictPort: true },
});
