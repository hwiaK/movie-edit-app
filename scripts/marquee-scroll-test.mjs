// Box select: holding the box at the timeline's edge scrolls on, so clips out of view get selected too (like Final Cut).
import { _electron as electron } from 'playwright';
const [file = '/tmp/look/long.mp4'] = process.argv.slice(2);
const app = await electron.launch({ args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', '.'], env: { ...process.env, MOA_USER_DATA: '/tmp/moa-mq-' + Date.now() } });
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
  const s = store.getState;
  for (let t = 5; t < 60; t += 5) { s().setTime(t); actions.splitAtPlayhead(); }
  s().select(null);
}, file);
await win.waitForTimeout(500);
const total = await win.evaluate(() => window.__moa.store.getState().project.tracks.find((t) => t.kind === 'video').clips.length);
// zoom in so only part of the timeline shows
for (let i = 0; i < 2; i++) await win.click('button[title^="확대 (Ctrl"]');
await win.waitForTimeout(300);
const box = await win.locator('.tl-scroll').boundingBox();
const row = await win.locator('.clip').first().boundingBox();
const visible = await win.evaluate(() => { const el = document.querySelector('.tl-scroll'); const b = el.getBoundingClientRect(); return [...document.querySelectorAll('.clip[data-clip]')].filter((c) => c.getBoundingClientRect().left < b.right).length; });
// start on the empty area above the clips, drag to the right edge and hold
await win.mouse.move(box.x + 200, row.y - 20);
await win.mouse.down();
await win.mouse.move(box.x + 400, row.y + row.height / 2, { steps: 5 });
await win.mouse.move(box.x + box.width - 5, row.y + row.height / 2, { steps: 5 });
for (let i = 0; i < 5; i++) { await win.waitForTimeout(500); console.log(await win.evaluate(() => [document.querySelector(".tl-scroll").scrollLeft, window.__moa.store.getState().multi.length, document.querySelector(".marquee, .tl-marquee")?.getAttribute("style")])); }
const sel = await win.evaluate(() => window.__moa.store.getState().multi.length);
// every clip the box reaches is selected (counted from the project: clips far off screen are not on the page)
const reach = await win.evaluate(() => { const m = document.querySelector('.tl-marquee, .marquee').getBoundingClientRect(), c0 = document.querySelector('.tl-content').getBoundingClientRect(), s = window.__moa.store.getState(); return s.project.tracks.find((t) => t.kind === 'video').clips.filter((c) => c0.left + 150 + c.start * s.zoom < m.right).length; });
const sl = await win.evaluate(() => document.querySelector('.tl-scroll').scrollLeft);
await win.mouse.up();
console.log({ total, visible, sel, sl });
ok('timeline scrolled while holding at the edge', sl > 200, sl);
ok('clips out of view got selected', sel > visible && sel === reach, `${sel} selected, box reaches ${reach}, ${visible} were in view, ${total} total`);
await app.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
