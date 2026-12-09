// Window test: a resize that grows past the screen edge is pulled back inside the usable area.
import { _electron as electron } from 'playwright';
import path from 'node:path';
import fs from 'node:fs';

const outDir = path.resolve(process.argv[2] || '/tmp/moa-test');
fs.mkdirSync(outDir, { recursive: true });
const app = await electron.launch({ args: ['--no-sandbox', '--disable-gpu-sandbox', '--disable-dev-shm-usage', '.'], env: { ...process.env, MOA_USER_DATA: path.join(outDir, 'userdata-win') } });
await app.firstWindow();
await new Promise((r) => setTimeout(r, 1500));
const info = () => app.evaluate(({ BrowserWindow, screen }) => {
  const w = BrowserWindow.getAllWindows()[0];
  return { b: w.getBounds(), a: screen.getDisplayMatching(w.getBounds()).workArea };
});
const start = await info();
console.log('start', JSON.stringify(start));
await app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; const b = w.getBounds(); w.setBounds({ ...b, width: b.width + 3000, height: b.height - 100 }); });
await new Promise((r) => setTimeout(r, 800));
const after = await info();
console.log('after', JSON.stringify(after));
const { b, a } = after;
const ok = b.width <= a.width && b.x + b.width <= a.x + a.width && b.y + b.height <= a.y + a.height;
await app.close();
if (!ok) { console.error('FAIL: window outside screen'); process.exit(1); }
console.log('window ok');
