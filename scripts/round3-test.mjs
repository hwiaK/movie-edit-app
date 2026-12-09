// Track rename/height, colour window (move, save colour), LUT colour grading, white balance without haze, blade pointer.
// Needs /tmp/moa-test/clip1.mp4 and clip2.mp4.
import { _electron as electron } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
const [mediaDir = '/tmp/moa-test', outDir = '/tmp/moa-r3'] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const userData = '/tmp/moa-r3data';
// a test LUT: swaps red and blue (easy to check)
fs.mkdirSync(path.join(userData, 'luts'), { recursive: true });
const N = 9;
let cube = 'TITLE "swap"\nLUT_3D_SIZE 9\n';
for (let b = 0; b < N; b++) for (let g = 0; g < N; g++) for (let r = 0; r < N; r++) cube += `${(b / (N - 1)).toFixed(4)} ${(g / (N - 1)).toFixed(4)} ${(r / (N - 1)).toFixed(4)}\n`;
fs.writeFileSync(path.join(userData, 'luts', 'lut-00000000000000aa.cube'), cube);
fs.writeFileSync(path.join(userData, 'luts', 'lut-00000000000000aa.json'), JSON.stringify({ id: 'lut-00000000000000aa', name: 'swap' }));

const app = await electron.launch({
  executablePath: process.env.MOA_EXE || undefined,
  args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', ...(process.env.MOA_EXE ? [] : ['.'])],
  env: { ...process.env, MOA_USER_DATA: userData },
});
const win = await app.firstWindow();
await win.setViewportSize({ width: 1440, height: 900 });
win.on('pageerror', (e) => console.log('[pageerror]', e.message));
await win.waitForSelector('.home');
await win.click('.big-create');
await win.waitForSelector('.editor');
const ok = (name, cond, extra = '') => console.log(`${cond ? 'PASS' : 'FAIL'} ${name} ${extra}`);
const st = (fn, arg) => win.evaluate(fn, arg);
const pixel = (x, y) => win.evaluate(([x, y]) => {
  const c = document.querySelector('.preview-canvas-wrap canvas');
  const d = c.getContext('2d').getImageData(Math.round(x * c.width), Math.round(y * c.height), 1, 1).data;
  return [d[0], d[1], d[2]];
}, [x, y]);

await win.evaluate(async (dir) => {
  const { actions, store } = window.__moa;
  const [a, b] = await actions.importMedia([dir + '/clip1.mp4', dir + '/clip2.mp4']);
  actions.addMediaToTimeline(a, 0);
  actions.addMediaToTimeline(b, 0, undefined, true);
  store.getState().setTime(1);
}, mediaDir);

// --- blade pointer comes from the png files ---
await win.keyboard.press('b');
await win.waitForTimeout(200);
const cur = await st(() => { const e = document.querySelector('.main-row .clip'); return getComputedStyle(e).cursor; });
const png = await st(() => new Promise((r) => { const i = new Image(); i.onload = () => r(i.width); i.onerror = () => r(-1); i.src = new URL('cursors/blade.png', document.baseURI).href; }));
ok('blade pointer set', /blade\.png/.test(cur) && png === 32, `${cur.slice(0, 60)}… png ${png}`);
await win.keyboard.press('a');

// --- rename a track ---
const head = (await win.$$('.tl-row:not(.main-row) .track-name'))[0];
await head.dblclick();
await win.fill('.track-rename', '내 B롤');
await win.keyboard.press('Enter');
const label = await st(() => window.__moa.store.getState().project.tracks.find((t) => t.label)?.label);
ok('track renamed', label === '내 B롤', label);

// --- track height ---
const grip = (await win.$$('.tl-row.main-row .track-resize'))[0];
const gb = await grip.boundingBox();
await win.mouse.move(gb.x + 30, gb.y + 3);
await win.mouse.down();
await win.mouse.move(gb.x + 30, gb.y + 43, { steps: 5 });
await win.mouse.up();
const h = await st(() => window.__moa.store.getState().project.tracks.find((t) => t.kind === 'video').height);
ok('main track taller', h >= 100, `height ${h}`);

// --- colour window: open from project background, move it, pick a saved colour ---
await win.evaluate(() => window.__moa.store.getState().select(null));
await win.waitForTimeout(200);
await win.click('.inspector .color-swatch-btn');
await win.waitForSelector('.color-win');
const w0 = await (await win.$('.color-win')).boundingBox();
const hb = await (await win.$('.cw-head')).boundingBox();
await win.mouse.move(hb.x + 40, hb.y + 10);
await win.mouse.down();
await win.mouse.move(hb.x - 260, hb.y + 90, { steps: 6 });
await win.mouse.up();
const w1 = await (await win.$('.color-win')).boundingBox();
ok('colour window moves', Math.abs(w1.x - w0.x) > 200 && w1.y > w0.y + 60, `${Math.round(w0.x)},${Math.round(w0.y)} -> ${Math.round(w1.x)},${Math.round(w1.y)}`);
ok('colour window fully on screen', w1.x >= 0 && w1.y >= 0 && w1.x + w1.width <= 1440 && w1.y + w1.height <= 900, JSON.stringify(w1));
await win.fill('.cw-hex', '#12ab34');
await win.click('.cw-label button');
const saved = await st(() => localStorage.getItem('moa.savedColors'));
const bg = await st(() => window.__moa.store.getState().project.background);
ok('hex sets colour and saves it', bg === '#12ab34' && saved.includes('#12ab34'), `${bg} ${saved}`);
await win.screenshot({ path: path.join(outDir, 'color-window.png') });
await win.keyboard.press('Escape');

// --- white balance keeps contrast ---
const mainId = await st(() => window.__moa.store.getState().project.tracks.find((t) => t.kind === 'video').clips[0].id);
const overId = await st(() => window.__moa.store.getState().project.tracks.find((t) => t.kind === 'video' && t.clips[0]?.id !== window.__moa.store.getState().project.tracks.find((x) => x.kind === 'video').clips[0].id).clips[0].id);
await st((id) => window.__moa.store.getState().update((p) => { p.tracks = p.tracks.filter((t) => t.clips.every((c) => c.id !== id)); }), overId);
await win.waitForTimeout(600);
const before = await pixel(0.03, 0.5); // red bar
await st((id) => window.__moa.store.getState().update((p) => { for (const t of p.tracks) for (const c of t.clips) if (c.id === id) c.filter.temperature = -0.6; }), mainId);
await win.waitForTimeout(600);
const cool = await pixel(0.03, 0.5);
ok('cool white balance lowers red without washing out', cool[0] < before[0] - 30 && cool[1] < 60 && cool[2] < 60, `${JSON.stringify(before)} -> ${JSON.stringify(cool)}`);
await st((id) => window.__moa.store.getState().update((p) => { for (const t of p.tracks) for (const c of t.clips) if (c.id === id) c.filter.temperature = 0; }), mainId);

// --- LUT ---
await st(async (id) => { await window.__moa.actions.setLut(id, { id: 'lut-00000000000000aa', name: 'swap' }, 1); }, mainId);
await win.waitForTimeout(1200);
const graded = await pixel(0.03, 0.5);
const info = await st((id) => { const c = window.__moa.store.getState().project.tracks.find((t) => t.kind === 'video').clips.find((c) => c.id === id); return { lut: c.lut, media: window.__moa.store.getState().project.media.find((m) => m.id === c.mediaId).name }; }, mainId);
ok('LUT applied (red becomes blue)', graded[2] > 180 && graded[0] < 80, `${JSON.stringify(before)} -> ${JSON.stringify(graded)} ${info.media}`);
await st(async (id) => { await window.__moa.actions.setLut(id, null); }, mainId);
await win.waitForTimeout(1000);
const back = await pixel(0.03, 0.5);
ok('LUT removed', back[0] > 180 && back[2] < 80, JSON.stringify(back));
await st((id) => window.__moa.store.getState().select(id), mainId);
await win.click('.insp-tabs button:has-text("필터")');
await win.waitForTimeout(300);
await win.screenshot({ path: path.join(outDir, 'lut-panel.png') });
const chips = await st(() => [...document.querySelectorAll('.lut-box button')].map((b) => b.textContent).join('|'));
ok('LUT list shows saved LUT', chips.includes('swap'), chips);
await app.close();
