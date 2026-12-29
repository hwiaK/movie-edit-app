// Timeline clip look: the picture strip shows the clip's effects (flip etc.), also inside a compound clip,
// and the "클립 모양" choice makes the sound wave bigger or smaller.
import { _electron as electron } from 'playwright';
const [file = '/tmp/look/v.mp4'] = process.argv.slice(2);
const app = await electron.launch({ args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', '.'], env: { ...process.env, MOA_USER_DATA: '/tmp/moa-look-' + Date.now() } });
const win = await app.firstWindow();
await win.setViewportSize({ width: 1440, height: 900 });
win.on('pageerror', (e) => console.log('[pageerror]', e.stack));
await win.waitForSelector('.home');
await win.click('.big-create');
await win.waitForSelector('.editor');
let fails = 0;
const ok = (nm, c, x = '') => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'} ${nm} ${x}`); };
await win.evaluate(async (f) => {
  const { actions, store } = window.__moa;
  const [m] = await actions.importMedia([f]);
  actions.addMediaToTimeline(m, 0);
  store.getState().select(null);
}, file);
await win.waitForSelector('.clip canvas.filmstrip', { timeout: 30000 });
await win.waitForTimeout(500);
// first tile's pixels (gray) of the first clip's strip (screenshot: the strip canvas can't be read directly)
import ffmpeg from 'ffmpeg-static';
import { execFileSync } from 'node:child_process';
const tile = async () => {
  const box = await win.locator('.clip canvas.filmstrip').first().boundingBox();
  const h = Math.floor(box.height), w = Math.min(Math.floor(box.width), Math.floor(h * 16 / 9) - 2);
  const png = await win.screenshot({ clip: { x: box.x, y: box.y, width: w, height: h } });
  const raw = execFileSync(ffmpeg, ['-loglevel', 'error', '-i', 'pipe:0', '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1'], { input: png });
  return { w, h, g: [...raw] };
};
const diff = (a, b, mirror) => {
  let s = 0;
  for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) s += Math.abs(a.g[y * a.w + x] - b.g[y * a.w + (mirror ? a.w - 1 - x : x)]);
  return s / (a.w * a.h);
};
const t0 = await tile();
await win.mouse.click(700, 880);
// group the clip (⌥G), then flip the 원본 inside
await win.evaluate(() => { const s = window.__moa.store.getState(); s.setMulti([s.project.tracks.find((t) => t.kind === 'video').clips[0].id]); });
await win.keyboard.press('Alt+KeyG');
await win.waitForTimeout(500);
const isCmp = await win.evaluate(() => !!window.__moa.store.getState().project.tracks.find((t) => t.kind === 'video').clips[0].compound);
ok('grouped into a compound', isCmp);
const t1 = await tile();
ok('compound strip looks like the original', diff(t1, t0, false) < 25, diff(t1, t0, false).toFixed(1));
await win.dblclick('.clip.clip-compound');
await win.waitForSelector('.tl-path');
await win.evaluate(() => {
  const s = window.__moa.store.getState();
  s.update((p) => { p.tracks.find((t) => t.kind === 'video').clips[0].flipH = true; });
});
await win.waitForTimeout(400);
const tIn = await tile();
ok('flipped clip strip is mirrored (inside)', diff(tIn, t0, true) < diff(tIn, t0, false) / 2, `${diff(tIn, t0, true).toFixed(1)} vs ${diff(tIn, t0, false).toFixed(1)}`);
await win.mouse.click(700, 880);
await win.keyboard.press('Control+BracketLeft');
await win.waitForTimeout(500);
ok('back outside', !(await win.$('.tl-path')));
const t2 = await tile();
ok('compound strip shows the flip from inside', diff(t2, t0, true) < diff(t2, t0, false) / 2, `${diff(t2, t0, true).toFixed(1)} vs ${diff(t2, t0, false).toFixed(1)}`);
await win.screenshot({ path: '/tmp/look/flipped.png' });
// clip look
const waveH = () => win.evaluate(() => document.querySelector('.clip .clip-wave')?.getBoundingClientRect().height ?? 0);
const stripH = () => win.evaluate(() => document.querySelector('.clip canvas.filmstrip')?.getBoundingClientRect().height ?? 0);
const hs = {};
await win.click('.clip-look-btn');
for (const v of ['video', 'half', 'audio']) {
  await win.click(`.look-modes [data-look="${v}"]`);
  await win.waitForTimeout(300);
  hs[v] = [await waveH(), await stripH()];
  await win.screenshot({ path: `/tmp/look/look-${v}.png`, clip: { x: 0, y: 560, width: 900, height: 340 } });
}
console.log(JSON.stringify(hs));
ok('bigger sound wave in 소리 크게', hs.audio[0] > hs.half[0] && hs.half[0] > hs.video[0]);
ok('bigger picture in 영상 크게', hs.video[1] > hs.half[1] && hs.half[1] > hs.audio[1]);
const kept = await win.evaluate(() => localStorage.getItem('moa.clipLook'));
ok('choice is remembered', kept === '"audio"', kept);
await app.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
