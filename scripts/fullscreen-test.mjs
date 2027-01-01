// Full screen preview: button, ⇧⌘F, Esc, the window really covers the screen, click to play, position line,
// buttons hide when the mouse rests, and nothing in the hidden timeline can be changed.
// On Linux it needs a window manager: xvfb-run -a -s "-screen 0 1600x1000x24" bash -c 'openbox & sleep 1; node scripts/fullscreen-test.mjs'
// MOA_SHOT=dir also saves pictures.
import { _electron as electron } from 'playwright';
import { execFileSync } from 'node:child_process';
const clip = '/tmp/moa-full.mp4';
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=s=1280x720:r=30:d=8', '-pix_fmt', 'yuv420p', clip]);
const app = await electron.launch({ args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '.'], env: { ...process.env, MOA_USER_DATA: '/tmp/moa-full-' + Date.now() } });
const win = await app.firstWindow();
let fails = 0;
const ok = (nm, c, x = '') => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'} ${nm} ${x}`); };
win.on('pageerror', (e) => ok('no page error', false, e.message));
await win.waitForSelector('.home'); await win.click('.big-create'); await win.waitForSelector('.editor');
await win.evaluate(async (c) => {
  const { actions, store } = window.__moa;
  const [m] = await actions.importMedia([c]);
  actions.addMediaToTimeline(m, 0);
  store.getState().setTime(1);
}, clip);
await win.locator('.main-row .clip').first().click();
await win.evaluate(() => window.__moa.store.getState().setTime(1));
const wait = (ms = 400) => win.waitForTimeout(ms);
const st = () => win.evaluate(() => { const s = window.__moa.store.getState(); return { full: s.viewerFull, fs: !!document.fullscreenElement, playing: s.playing, time: s.time, clips: s.project.tracks.flatMap((t) => t.clips).length, iw: innerWidth, ih: innerHeight, sw: screen.width, sh: screen.height }; });
const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
const shot = (n) => process.env.MOA_SHOT && win.screenshot({ path: `${process.env.MOA_SHOT}/${n}.png` });
await wait();
await shot('normal');
// the button must be on the row, also when the side panels leave little room
const seen = () => win.evaluate(() => { const b = document.querySelector('.full-btn').getBoundingClientRect(), t = document.querySelector('.transport').getBoundingClientRect(), p = document.querySelector('.play-btn').getBoundingClientRect(), g = document.querySelector('.grid-btn').getBoundingClientRect(); return b.top >= t.top && b.bottom <= t.bottom && b.right <= t.right && g.left >= p.right; });
ok('the button is on the row', await seen());
// the real window, not setViewportSize: that would also fake the screen size checked below
const size = (w, h) => app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), [w, h]);
await size(1000, 700); await wait();
ok('also in the smallest window', await seen());
await shot('small');
await size(1440, 900); await wait();
const before = await win.locator('.preview-canvas-wrap canvas').boundingBox();

await win.click('.full-btn'); await wait(800);
let s = await st();
ok('button: full screen', s.full && s.fs, JSON.stringify(s));
ok('the page covers the whole screen', s.iw === s.sw && s.ih === s.sh);
let c = await win.locator('.preview-canvas-wrap canvas').boundingBox();
ok('the picture reaches the edges', Math.abs(c.width - s.iw) < 2 || Math.abs(c.height - s.ih) < 2, JSON.stringify(c));
ok('nothing for editing over the picture', (await win.locator('.sel-box, .pv-zoom, .grid-btn, .ratio-pick').count()) === 0);
await shot('full');

const seek = await win.locator('.pv-seek').boundingBox();
await win.mouse.click(seek.x + seek.width / 2, seek.y + seek.height / 2); await wait(200);
ok('position line: click in the middle', Math.abs((await st()).time - 4) < 0.1, (await st()).time);
await win.mouse.click(s.iw / 2, s.ih / 2); await wait(300);
ok('click on the picture plays', (await st()).playing);
await win.mouse.click(s.iw / 2, s.ih / 2); await wait(200);
ok('click again stops', !(await st()).playing);
await win.keyboard.press('Space'); await wait(200);
ok('Space plays', (await st()).playing);
await win.keyboard.press('Space');
for (const k of ['Delete', mod + '+b', 'e']) await win.keyboard.press(k);
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('menu:command', 'cut')); await wait(200);
ok('editing keys do nothing', (await st()).clips === s.clips, (await st()).clips);

await win.mouse.move(300, 300); await wait(2900);
const op = () => win.locator('.transport').evaluate((e) => +getComputedStyle(e).opacity);
ok('buttons hide when the mouse rests', (await op()) === 0);
await win.mouse.move(340, 320); await wait(400);
ok('and come back', (await op()) === 1);

await win.keyboard.press('Escape'); await wait(800);
s = await st();
ok('Esc ends it', !s.full && !s.fs);
c = await win.locator('.preview-canvas-wrap canvas').boundingBox();
ok('the preview is as before', Math.abs(c.width - before.width) < 2, `${before.width} ${c.width}`);
ok('the clip is still selected', (await win.locator('.sel-box').count()) === 1);
await win.keyboard.press(mod + '+Shift+F'); await wait(800);
ok('⇧⌘F opens', (await st()).fs);
await win.evaluate(() => document.exitFullscreen()); await wait(800); // what the system does with a real Esc
ok('ended by the system: the view closes too', !(await st()).full);
await win.keyboard.press(mod + '+Shift+F'); await win.keyboard.press(mod + '+Shift+F'); await wait(1000);
s = await st();
ok('opened and closed at once: not stuck', !s.full && !s.fs);
await app.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
