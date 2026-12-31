// Dragging the dividers beside the preview: widths, limits, reset, remembered after a restart, small window.
// MOA_SHOT=dir also saves pictures.
import { _electron as electron } from 'playwright';
import { execFileSync } from 'node:child_process';
const clip = '/tmp/moa-panel.mp4';
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=s=360x640:r=30:d=3', '-pix_fmt', 'yuv420p', clip]);
const data = '/tmp/moa-panel-' + Date.now();
const launch = async () => {
  const app = await electron.launch({ args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '.'], env: { ...process.env, MOA_USER_DATA: data } });
  const win = await app.firstWindow();
  await win.setViewportSize({ width: 1440, height: 900 });
  win.on('pageerror', (e) => ok('no page error', false, e.message));
  await win.waitForSelector('.home'); await win.click('.big-create'); await win.waitForSelector('.editor');
  return { app, win };
};
let fails = 0;
const ok = (nm, c, x = '') => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'} ${nm} ${x}`); };
let { app, win } = await launch();
const w = async () => { const o = []; for (const s of ['.left-panel', '.preview', '.inspector']) o.push(Math.round((await win.locator(s).boundingBox()).width)); return o; };
const drag = async (side, dx) => {
  const b = await win.locator('.panel-resizer.' + side).boundingBox();
  await win.mouse.move(b.x + 2, b.y + 100); await win.mouse.down();
  await win.mouse.move(b.x + 2 + dx, b.y + 100, { steps: 8 }); await win.mouse.up();
  await win.waitForTimeout(100);
};
const shot = (n) => process.env.MOA_SHOT && win.screenshot({ path: `${process.env.MOA_SHOT}/${n}.png` });
const cols = () => win.locator('.media-grid').evaluate((e) => getComputedStyle(e).gridTemplateColumns.split(' ').length);
await win.evaluate(async (c) => {
  const { actions, store } = window.__moa;
  await actions.importMedia([c]); await actions.importMedia([c]); await actions.importMedia([c]);
  actions.addAllToTimeline(store.getState().project.media.slice(0, 1));
}, clip);
await win.waitForTimeout(800);
ok('usual widths', (await w()).join() === '340,770,320', await w());
ok('two columns as before', (await cols()) === 2);
await shot('1-before');
await win.locator('.main-row .clip').first().click();
await drag('left', 200); await drag('right', -150);
ok('both panels grow by the drag', (await w()).join() === '540,420,470', await w());
ok('the wider list shows more columns', (await cols()) > 2, await cols());
await shot('2-wide');
// the picture must not go blank in the frames painted during a drag
const blank = await win.evaluate(async () => {
  const c = document.querySelector('.preview-canvas-wrap canvas'), ws = document.querySelector('.workspace');
  let n = 0, sizes = new Set();
  const look = () => { sizes.add(c.width); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let sum = 0; for (let i = 0; i < d.length; i += 400) sum += d[i] + d[i + 1] + d[i + 2]; if (!sum) n++; };
  for (let i = 0; i < 12; i++) {
    await new Promise((r) => requestAnimationFrame(r));
    ws.style.setProperty('--left-w', 530 - i * 10 + 'px');
    // after layout and the size observers, before the next frame starts
    await new Promise((r) => { const m = new MessageChannel(); requestAnimationFrame(() => { m.port1.onmessage = r; m.port2.postMessage(0); }); });
    look();
  }
  ws.style.setProperty('--left-w', '540px');
  return { n, sizes: sizes.size };
});
ok('the picture does not blink while its size changes', blank.n === 0 && blank.sizes > 3, JSON.stringify(blank));
await drag('left', 900);
ok('the preview keeps its smallest width', (await w())[1] === 330 && (await w())[2] === 470, await w());
await shot('3-limit');
await drag('left', -900); await drag('right', 900);
ok('panels keep their smallest width', (await w()).join() === '300,840,290', await w());
await shot('4-narrow');
await win.locator('.panel-resizer.left').dblclick(); await win.waitForTimeout(100);
ok('a double click brings the usual width back', (await w())[0] === 340, await w());
await drag('left', 160); await drag('right', -180);
const kept = (await w()).join();
await win.setViewportSize({ width: 1000, height: 700 }); await win.waitForTimeout(200);
const small = await w();
ok('small window: everything still fits', small[1] >= 330 && small.reduce((a, b) => a + b) === 990, small);
const inside = await win.evaluate(() => { const p = document.querySelector('.transport').getBoundingClientRect(); return [...document.querySelectorAll('.transport button, .transport select, .transport .tc')].every((e) => { const r = e.getBoundingClientRect(); return r.left >= p.left && r.right <= p.right && r.top >= p.top && r.bottom <= p.bottom; }); });
ok('small window: the play bar stays in one row', inside);
await shot('5-small');
await win.setViewportSize({ width: 1440, height: 900 }); await win.waitForTimeout(200);
ok('the widths come back with the window', (await w()).join() === kept, await w());
await app.close();
({ app, win } = await launch());
ok('remembered after a restart', (await w()).join() === kept, await w());
await app.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
