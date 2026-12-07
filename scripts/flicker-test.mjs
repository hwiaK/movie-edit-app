// Plays a cut + transition + blur-in and samples the preview canvas brightness to catch black flashes.
import { _electron as electron } from 'playwright';
import path from 'node:path';
const [mediaDir = '/tmp/moa-test'] = process.argv.slice(2);
const app = await electron.launch({
  executablePath: process.env.MOA_EXE || undefined,
  args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', ...(process.env.MOA_EXE ? [] : ['.'])],
  env: { ...process.env, MOA_USER_DATA: '/tmp/moa-flicker' },
});
const win = await app.firstWindow();
win.on('pageerror', (e) => console.log('[pageerror]', e.message));
await win.waitForSelector('.home');
await win.click('.big-create');
await win.waitForSelector('.editor');
await win.evaluate(async (f) => {
  const { actions, store } = window.__moa;
  const [m] = await actions.importMedia([f]);
  actions.addMediaToTimeline(m, 0);
  store.getState().setTime(3);
  actions.splitAtPlayhead();
  const main = store.getState().project.tracks.find((t) => t.kind === 'video');
  // simulate clicking the transition button between the two halves
  store.getState().select(main.clips[1].id);
  store.getState().setLeftTab('transition');
}, path.join(mediaDir, 'clip1.mp4'));
const sample = () => win.evaluate(() => {
  const c = document.querySelector('.preview-canvas-wrap canvas');
  const ctx = c.getContext('2d');
  const d = ctx.getImageData(0, 0, c.width, c.height).data;
  let s = 0, n = 0;
  for (let i = 0; i < d.length; i += 4 * 97) { s += d[i] + d[i + 1] + d[i + 2]; n++; }
  return Math.round(s / n / 3);
});
await win.waitForTimeout(800);
console.log('after selecting cut (paused):', await sample());
await win.click('.tr-item:has-text("디졸브")');
await win.waitForTimeout(800);
console.log('after applying dissolve (paused):', await sample());
await win.evaluate(() => {
  const { store, actions } = window.__moa;
  const main = store.getState().project.tracks.find((t) => t.kind === 'video');
  store.getState().update((p) => { p.tracks[0].clips[0].animIn = { type: 'blur', duration: 1 }; });
  store.getState().setTime(0);
  store.getState().setPlaying(true);
});
const vals = [];
for (let i = 0; i < 120; i++) { vals.push(await sample()); await win.waitForTimeout(30); }
await win.evaluate(() => window.__moa.store.getState().setPlaying(false));
console.log('playing samples:', vals.join(' '));
// scrubbing while paused
const sv = [];
for (let t = 0; t <= 5; t += 0.25) {
  await win.evaluate((t) => window.__moa.store.getState().setTime(t), t);
  await win.waitForTimeout(16);
  sv.push(await sample());
}
console.log('scrub samples:', sv.join(' '));
await app.close();
