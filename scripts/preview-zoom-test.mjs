// Preview zoom: buttons, menu, pinch, keys over the preview, pan, and resizing a clip whose corners lie outside the picture.
// MOA_SHOT=dir also saves pictures.
import { _electron as electron } from 'playwright';
import { execFileSync } from 'node:child_process';
const clip = '/tmp/moa-pvzoom.mp4';
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=s=1280x720:r=30:d=3', '-pix_fmt', 'yuv420p', clip]);
const app = await electron.launch({ args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '.'], env: { ...process.env, MOA_USER_DATA: '/tmp/moa-pvzoom-' + Date.now() } });
const win = await app.firstWindow();
let fails = 0;
const ok = (nm, c, x = '') => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'} ${nm} ${x}`); };
win.on('pageerror', (e) => ok('no page error', false, e.message));
await win.setViewportSize({ width: 1440, height: 900 });
await win.waitForSelector('.home'); await win.click('.big-create'); await win.waitForSelector('.editor');
await win.evaluate(async (c) => {
  const { actions, store } = window.__moa;
  const [m] = await actions.importMedia([c]);
  actions.addMediaToTimeline(m, 0);
  store.getState().setTime(1);
}, clip);
await win.waitForTimeout(600);
const cv = () => win.locator('.preview-canvas-wrap canvas').boundingBox();
const stage = await win.locator('.preview-stage').boundingBox();
const wait = () => win.waitForTimeout(120);
const shot = (n) => process.env.MOA_SHOT && win.screenshot({ path: `${process.env.MOA_SHOT}/${n}.png` });
const pick = () => win.locator('.pv-zoom select').evaluate((e) => e.selectedOptions[0].textContent);
const near = (a, b, t = 2) => Math.abs(a - b) <= t;
const scale = () => win.evaluate(() => window.__moa.store.getState().project.tracks.flatMap((t) => t.clips)[0].transform.scale);
const tlZoom = () => win.evaluate(() => window.__moa.store.getState().zoom);
const fit = await cv();
ok('starts fitted', (await pick()) === '맞춤');
await win.locator('.pv-zoom button').first().click(); await win.locator('.pv-zoom button').first().click(); await wait();
let b = await cv();
ok('two clicks on smaller: half size, still centred', near(b.width, fit.width / 2) && near(b.x + b.width / 2, fit.x + fit.width / 2) && near(b.y + b.height / 2, fit.y + fit.height / 2), await pick());

// the reason for all this: a clip larger than the picture
await win.locator('.main-row .clip').first().click();
await win.evaluate(() => { const { store } = window.__moa; store.getState().setTime(1); store.getState().update((p) => { p.tracks.flatMap((t) => t.clips)[0].transform.scale = 1.6; }); });
await wait();
const inStage = async () => { const h = await win.locator('.sel-box .h-br').boundingBox(); return h.x + h.width <= stage.x + stage.width && h.y + h.height <= stage.y + stage.height; };
ok('corner of an oversized clip can be reached', await inStage());
await shot('small');
const h = await win.locator('.sel-box .h-br').boundingBox(), mid = [b.x + b.width / 2, b.y + b.height / 2];
const hx = h.x + h.width / 2, hy = h.y + h.height / 2;
await win.mouse.move(hx, hy); await win.mouse.down();
await win.mouse.move(mid[0] + (hx - mid[0]) / 2, mid[1] + (hy - mid[1]) / 2, { steps: 6 }); await win.mouse.up(); await wait();
ok('dragging the corner halfway halves the clip', near(await scale(), 0.8, 0.02), await scale());

await win.locator('.pv-zoom select').selectOption('1'); await wait();
ok('menu: back to fit', near((await cv()).width, fit.width));
// keys follow the mouse
const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
const z0 = await tlZoom();
await win.mouse.move(stage.x + 100, stage.y + 100);
await win.keyboard.press(mod + '+Equal'); await win.keyboard.press(mod + '+Equal'); await wait();
ok('keys over the preview zoom the preview only', (await pick()) === '200%' && (await tlZoom()) === z0, await pick());
b = await cv();
ok('200% is twice the size', near(b.width, fit.width * 2), b.width);
await shot('large');
// pan
await win.mouse.wheel(80, 40); await wait();
let p = await cv();
ok('scrolling moves the picture', near(p.x, b.x - 80) && near(p.y, b.y - 40), JSON.stringify([p.x - b.x, p.y - b.y]));
await win.mouse.wheel(9000, 9000); await wait();
p = await cv();
ok('the picture can not get lost', p.x + p.width > stage.x + stage.width / 2 && p.y + p.height > stage.y + stage.height / 2);
const before = await win.evaluate(() => JSON.stringify(window.__moa.store.getState().project.tracks));
await win.evaluate(() => window.__moa.store.getState().setTool('hand'));
await win.mouse.down(); await win.mouse.move(stage.x + 160, stage.y + 130, { steps: 4 }); await win.mouse.up(); await wait();
const q = await cv();
ok('hand tool drags the view, not the clip', near(q.x, p.x + 60) && near(q.y, p.y + 30) && before === await win.evaluate(() => JSON.stringify(window.__moa.store.getState().project.tracks)));
await win.evaluate(() => window.__moa.store.getState().setTool('select'));
await win.keyboard.press('Shift+Z'); await wait();
ok('shift Z over the preview fits it', near((await cv()).width, fit.width) && near((await cv()).x, fit.x));
// pinch: the point under the mouse stays
const pt = [fit.x + fit.width * 0.75, fit.y + fit.height * 0.5];
await win.mouse.move(...pt);
await win.keyboard.down('Control'); for (let i = 0; i < 4; i++) await win.mouse.wheel(0, -20); await win.keyboard.up('Control'); await wait();
b = await cv();
ok('pinch zooms around the mouse', b.width > fit.width * 1.8 && near((pt[0] - b.x) / b.width, 0.75, 0.01), await pick());
const blank = await win.evaluate(() => { const c = document.querySelector('.preview-canvas-wrap canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let s = 0; for (let i = 0; i < d.length; i += 400) s += d[i]; return !s; });
ok('the picture is drawn', !blank);
// full screen shows the whole picture
await win.evaluate(() => window.__moa.store.getState().setViewerFull(true)); await wait();
b = await cv();
ok('full screen ignores the zoom', b.x >= 0 && b.x + b.width <= 1440 && (await win.locator('.pv-zoom').count()) === 0);
await win.evaluate(() => window.__moa.store.getState().setViewerFull(false)); await wait();
// over the timeline the keys zoom the timeline as before
const tl = await win.locator('.tl-scroll').boundingBox();
await win.mouse.move(tl.x + 300, tl.y + 60);
const w1 = (await cv()).width;
await win.keyboard.press(mod + '+Equal'); await wait();
ok('keys over the timeline still zoom the timeline', (await tlZoom()) > z0 && (await cv()).width === w1);
await app.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
