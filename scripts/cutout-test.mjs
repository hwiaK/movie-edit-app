// Person cut-out (no green screen): remove + blur modes in preview and export.
// Needs /tmp/moa-test/person.mp4 (any short clip with one person) and clip1.mp4.
import { _electron as electron } from 'playwright';
import path from 'node:path';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
const [mediaDir = '/tmp/moa-test', outDir = '/tmp/moa-cut'] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const app = await electron.launch({
  executablePath: process.env.MOA_EXE || undefined,
  args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', ...(process.env.MOA_EXE ? [] : ['.'])],
  env: { ...process.env, MOA_USER_DATA: '/tmp/moa-cutdata' },
});
const win = await app.firstWindow();
await win.setViewportSize({ width: 1440, height: 900 });
win.on('pageerror', (e) => console.log('[pageerror]', e.message));
win.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('[console]', m.text().slice(0, 200)); });
await win.waitForSelector('.home');
await win.evaluate((cpu) => cpu ? localStorage.setItem('moa.segCpu', '1') : localStorage.removeItem('moa.segCpu'), !!process.env.SEGCPU);
await win.click('.big-create');
await win.waitForSelector('.editor');
const ok = (name, cond, extra = '') => console.log(`${cond ? 'PASS' : 'FAIL'} ${name} ${extra}`);
const shot = async (name) => {
  await win.waitForTimeout(1200);
  const data = await win.evaluate(() => document.querySelector('.preview-canvas-wrap canvas').toDataURL('image/png'));
  fs.writeFileSync(path.join(outDir, name + '.png'), Buffer.from(data.split(',')[1], 'base64'));
};
const pixel = (x, y) => win.evaluate(([x, y]) => {
  const c = document.querySelector('.preview-canvas-wrap canvas');
  const d = c.getContext('2d').getImageData(Math.round(x * c.width), Math.round(y * c.height), 1, 1).data;
  return [d[0], d[1], d[2]];
}, [x, y]);
await win.evaluate(async (dir) => {
  const { actions, store } = window.__moa;
  const [p] = await actions.importMedia([dir + '/person.mp4']);
  actions.addMediaToTimeline(p, 0);
  store.getState().update((pr) => { pr.width = 1080; pr.height = 1350; pr.background = '#00ff00'; pr.tracks[0].clips[0].fit = 'fill'; });
  store.getState().setTime(1);
}, mediaDir);
await shot('0-original');
const t0 = Date.now();
await win.evaluate(() => {
  const st = window.__moa.store.getState();
  st.update((p) => { p.tracks[0].clips[0].cutout = { mode: 'remove', blur: 0.5 }; });
});
await win.waitForFunction(() => {
  const c = document.querySelector('.preview-canvas-wrap canvas');
  const d = c.getContext('2d').getImageData(Math.round(0.05 * c.width), Math.round(0.3 * c.height), 1, 1).data;
  return d[1] > 200 && d[0] < 60;
}, null, { timeout: 30000 }).catch(() => {});
console.log('  model ready after', Date.now() - t0, 'ms');
await shot('1-removed-green-bg');
let corner = await pixel(0.05, 0.3), face = await pixel(0.5, 0.28);
ok('background replaced by green', corner[1] > 200 && corner[0] < 60, JSON.stringify(corner));
ok('person kept', !(face[1] > 200 && face[0] < 60), JSON.stringify(face));
await win.evaluate(() => { const st = window.__moa.store.getState(); st.update((p) => { p.tracks[0].clips[0].cutout = { mode: 'blur', blur: 0.8 }; }); });
await shot('2-blur-bg');
// time a few redraws
const ms = await win.evaluate(async () => {
  const st = window.__moa.store.getState();
  const t1 = performance.now();
  for (let i = 0; i < 10; i++) { st.setTime(0.5 + i * 0.1); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); }
  return (performance.now() - t1) / 10;
});
console.log('  ~ms per scrub frame', ms.toFixed(1));
// export
await win.evaluate(() => { const st = window.__moa.store.getState(); st.update((p) => { p.tracks[0].clips[0].cutout = { mode: 'remove', blur: 0.5 }; p.tracks[0].clips[0].duration = 2; }); });
const out = path.join(outDir, 'cut.mp4');
const t2 = Date.now();
await win.evaluate(async (out) => {
  const p = window.__moa.store.getState().project;
  await window.__moaExport(p, { outPath: out, width: 540, height: 676, fps: 24, quality: 'low' }, () => {}).promise;
}, out);
console.log('  export 2s took', Date.now() - t2, 'ms');
execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', '1', '-i', out, '-frames:v', '1', path.join(outDir, '3-export-frame.png')]);
ok('export made', fs.existsSync(path.join(outDir, '3-export-frame.png')));
await win.evaluate(() => { const st = window.__moa.store.getState(); st.select(st.project.tracks[0].clips[0].id); });
await win.waitForTimeout(500);
await win.screenshot({ path: path.join(outDir, 'ui.png') });
await app.close();
