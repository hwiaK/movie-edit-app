// Double-click on a compound clip: the picture that was under the playhead stays (like Final Cut), also for a
// cut piece of a long original, with skimming on and the mouse resting where the double-click was.
// Needs: node scripts/make-test-media.mjs      usage: xvfb-run -a node scripts/compound-open-test.mjs
import { _electron as electron } from 'playwright';
const app = await electron.launch({ args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', '.'], env: { ...process.env, MOA_USER_DATA: '/tmp/moa-copen-' + Date.now() } });
const win = await app.firstWindow();
await win.setViewportSize({ width: 1440, height: 900 });
let fails = 0;
win.on('pageerror', (e) => { fails++; console.log('[pageerror]', e.stack); });
const ok = (nm, c, x = '') => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'} ${nm} ${x}`); };
const wait = (ms) => win.waitForTimeout(ms);
await win.waitForSelector('.home'); await win.click('.big-create'); await win.waitForSelector('.editor');
// a 60 s original in one group, cut into three pieces of the same group: 5-15, 30-40, 45-55
await win.evaluate(async () => {
  const { actions, store } = window.__moa, s = store.getState;
  const [m] = await actions.importMedia(['/tmp/look/long.mp4']);
  actions.addMediaToTimeline(m, 0);
  s().setMulti([s().project.tracks[0].clips[0].id]);
});
await win.keyboard.press('Alt+KeyG'); await wait(200);
await win.evaluate(() => {
  const s = window.__moa.store.getState;
  s().update((p) => {
    const t = p.tracks[0], c = t.clips[0];
    t.clips = [[0, 5], [10, 30], [20, 45]].map(([start, from], i) => ({ ...structuredClone(c), id: 'P' + i, start, in: from, duration: 10 }));
  });
  s().select(null);
});
const st = () => win.evaluate(() => {
  const s = window.__moa.store.getState(), el = document.querySelector('.tl-scroll'), r = el.getBoundingClientRect();
  const ph = document.querySelector('.playhead').getBoundingClientRect();
  return { d: s.nest.length, t: +s.time.toFixed(3), skim: s.skim === null ? null : +s.skim.toFixed(3), x: Math.round(ph.left), l: Math.round(r.left), r: Math.round(r.right), sl: Math.round(el.scrollLeft), zoom: s.zoom };
});
const near = (a, b) => Math.abs(a - b) < 0.05;
const seen = (s) => s.skim ?? s.t;
/** the preview picture, and how different two of them are (0-255) */
const pic = () => win.evaluate(() => {
  const c = document.createElement('canvas'); c.width = 64; c.height = 36;
  const x = c.getContext('2d'); x.drawImage(document.querySelector('.preview canvas, .preview-wrap canvas') ?? [...document.querySelectorAll('canvas')].find((k) => !k.closest('.tl-scroll')), 0, 0, 64, 36);
  return [...x.getImageData(0, 0, 64, 36).data];
});
const diff = (a, b) => a.reduce((n, v, i) => n + Math.abs(v - b[i]), 0) / a.length;
const setup = async (skimOn, zoom, at) => {
  await win.mouse.move(700, 200);
  await win.evaluate(([z, t, sk]) => { const s = window.__moa.store.getState(); s.setSkimOn(sk); s.setZoom(z); s.setTime(t); s.select(null); }, [zoom, at, skimOn]);
  await wait(60);
  await win.evaluate(([z, t]) => { document.querySelector('.tl-scroll').scrollLeft = t * z - 500; }, [zoom, at]);
  await wait(500);
};
const dbl = async (id, px) => {
  const b = await win.locator(`.clip[data-clip="${id}"]`).boundingBox(), y = b.y + 25;
  await win.mouse.move(px - 5, y); await win.mouse.move(px, y); await wait(50);
  await win.mouse.dblclick(px, y); await wait(400);
  return y;
};
const out = async () => { await win.keyboard.press('Control+BracketLeft'); await wait(150); };

let last = null;
for (const [skimOn, zoom, id, at, want] of [[true, 15, 'P0', 7, 12], [true, 40, 'P1', 13, 33], [true, 120, 'P2', 28, 53], [true, 40, 'P2', 20, 45], [false, 40, 'P1', 13, 33]]) {
  const nm = `skimming ${skimOn ? 'on' : 'off'}, zoom ${zoom}, ${id}:`;
  await setup(skimOn, zoom, at);
  const s0 = await st(), p0 = await pic();
  if (last) ok(nm + ' (the picture check sees another moment as different)', diff(last, p0) > 1, diff(last, p0).toFixed(2));
  last = p0;
  const y = await dbl(id, s0.x + 3);
  const s1 = await st(), p1 = await pic();
  ok(nm + ' opens at the moment under the playhead', s1.d === 1 && near(s1.t, want) && near(seen(s1), want), JSON.stringify([s0, s1]));
  ok(nm + ' same picture', diff(p0, p1) < 0.5, diff(p0, p1).toFixed(2));
  await win.mouse.move(s0.x + 5, y); await wait(100);
  ok(nm + ' a small mouse move keeps it', near(seen(await st()), want));
  if (s0.sl > 0) ok(nm + ' playhead stays where it was on screen', Math.abs(s1.x - s0.x) <= 2, `${s0.x} ${s1.x}`);
  await win.mouse.move(s0.x + 60, y); await win.mouse.move(s0.x + 62, y); await wait(100);
  const s2 = await st();
  ok(nm + ' skimming goes on after that', skimOn ? s2.skim !== null && near(s2.t, want) : s2.skim === null, JSON.stringify(s2));
  await win.mouse.move(s0.x + 3, y); await wait(100);
  await out();
  const s3 = await st();
  ok(nm + ' back out: the same moment', s3.d === 0 && near(seen(s3), at) && Math.abs(s3.sl - s0.sl) <= 1, JSON.stringify(s3));
}
// playhead on another clip: opens at the place that was clicked, not outside the piece
await setup(true, 40, 3);
{
  const b = await win.locator('.clip[data-clip="P1"]').boundingBox();
  await dbl('P1', b.x + 100); // 2.5 s into P1
  const s = await st();
  ok('playhead elsewhere: opens where it was clicked', s.d === 1 && Math.abs(s.t - 32.5) < 0.1 && Math.abs(seen(s) - 32.5) < 0.1, JSON.stringify(s));
  await out();
}
// the same from the right-click menu
await setup(true, 40, 13);
{
  const b = await win.locator('.clip[data-clip="P1"]').boundingBox();
  await win.mouse.click(b.x + 200, b.y + 25, { button: 'right' }); await wait(100);
  await win.getByText('묶음 열어서 고치기').click(); await wait(300);
  const s = await st();
  ok('right-click menu: at the playhead too', s.d === 1 && near(s.t, 33), JSON.stringify(s));
}
await app.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
