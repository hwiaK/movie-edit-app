// A .moa written by the auto-edit tool (edit.py → moa_export.py) opens, shows, plays and exports.
// Usage: node scripts/autoedit-moa-test.mjs <file.moa> <out-dir>
import { _electron as electron } from 'playwright';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
const [moa, outDir = '/tmp/autoedit-moa'] = process.argv.slice(2);
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
const app = await electron.launch({ args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', '.'], env: { ...process.env, MOA_USER_DATA: outDir + '/userdata' } });
const win = await app.firstWindow();
await win.setViewportSize({ width: 1440, height: 900 });
const errs = [];
win.on('pageerror', (e) => { errs.push(e.message); console.log('[pageerror]', e.stack); });
await win.waitForSelector('.home');
let fails = 0;
const ok = (n, c, x = '') => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'} ${n} ${x}`); };
await app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); }, moa);
await win.click('.open-file-btn');
await win.waitForTimeout(3000); await win.screenshot({ path: outDir + '/wait.png' }); console.log('toast', await win.evaluate(() => window.__moa.store.getState().toast));
await win.waitForSelector('.editor', { timeout: 30000 });
await win.waitForFunction(() => !window.__moa.store.getState().busy, null, { timeout: 60000 });
const info = await win.evaluate(() => {
  const p = window.__moa.store.getState().project;
  return { name: p.name, tracks: p.tracks.map((t) => `${t.kind}:${t.name}:${t.clips.length}`), thumbs: p.media.map((m) => m.kind + ':' + !!m.thumb), caps: p.tracks.flatMap((t) => t.clips).filter((c) => c.text?.isCaption).length };
});
console.log(JSON.stringify(info));
ok('opened with main/subtitle/voice/guitar tracks', info.tracks.length >= 3 && info.tracks[0].startsWith('video:메인'));
ok('video got a preview picture', info.thumbs.some((t) => t === 'video:true'));
await win.evaluate(() => window.__moa.store.getState().setTime(2));
await win.waitForTimeout(800);
await win.screenshot({ path: outDir + '/opened.png' });
const out = outDir + '/export.mp4';
const r = await win.evaluate(async (out) => {
  const p = window.__moa.store.getState().project;
  try { await window.__moaExport(p, { outPath: out, width: 640, height: 360, fps: 30, quality: 'medium' }, () => {}).promise; return 'ok'; } catch (e) { return 'fail ' + (e?.message ?? e); }
}, out);
ok('exports', r === 'ok' && fs.existsSync(out), r);
ok('no page errors', errs.length === 0, errs.join(' | '));
await app.close();
process.exit(fails ? 1 : 0);
