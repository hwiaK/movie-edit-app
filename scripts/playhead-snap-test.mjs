// The playhead sticks to clip edges while it is dragged on the ruler (magnet on), and so does the skimmer.
// Needs: node scripts/make-test-media.mjs      usage: xvfb-run -a node scripts/playhead-snap-test.mjs
import { _electron as electron } from 'playwright';
const app = await electron.launch({ args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', '.'], env: { ...process.env, MOA_USER_DATA: '/tmp/moa-phsnap-' + Date.now() } });
const win = await app.firstWindow();
await win.setViewportSize({ width: 1440, height: 900 });
let fails = 0;
win.on('pageerror', (e) => { fails++; console.log('[pageerror]', e.stack); });
const ok = (nm, c, x = '') => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'} ${nm} ${x}`); };
const wait = (ms) => win.waitForTimeout(ms);
await win.waitForSelector('.home'); await win.click('.big-create'); await win.waitForSelector('.editor');
// two clips: 0-6 and 6-12
await win.evaluate(async () => {
  const { actions, store } = window.__moa, s = store.getState;
  const ms = await actions.importMedia(['/tmp/moa-test/clip1.mp4', '/tmp/moa-test/clip2.mp4']);
  actions.addMediaToTimeline(ms[0], 0); actions.addMediaToTimeline(ms[1], 6);
  s().setZoom(50); s().select(null); s().setTime(2);
});
await wait(400);
const st = () => win.evaluate(() => { const s = window.__moa.store.getState(); return { t: s.time, skim: s.skim, line: !!document.querySelector('.snap-line'), orange: !!document.querySelector('.skimmer.snapped'), clips: s.project.tracks[0].clips.map((c) => [c.start, c.duration]) }; });
const s0 = await st(), cut = s0.clips[1][0], end = cut + s0.clips[1][1];
const g = await win.evaluate(() => { const r = document.querySelector('.ruler').getBoundingClientRect(), p = document.querySelector('.playhead').getBoundingClientRect(); return { y: r.top + r.height / 2, x0: p.left + 1 - 2 * 50 }; });
const X = (t) => g.x0 + t * 50, close = (a, b) => Math.abs(a - b) < 1e-6;
const bright = () => win.evaluate(() => {
  const c = document.createElement('canvas'); c.width = 32; c.height = 18; const x = c.getContext('2d');
  x.drawImage([...document.querySelectorAll('canvas')].find((k) => !k.closest('.tl-scroll') && k.closest('[class*=preview]')), 0, 0, 32, 18);
  const d = x.getImageData(0, 0, 32, 18).data; let n = 0; for (let i = 0; i < d.length; i += 4) n += d[i] + d[i + 1] + d[i + 2]; return Math.round(n / (d.length / 4) / 3);
});
await win.mouse.move(X(3), g.y); await win.mouse.down();
let s = await st(); ok('free between cuts', !s.line && Math.abs(s.t - 3) < 0.05, s.t);
for (const [nm, at, px] of [['start of the first clip', 0, 7], ['cut, from the left', cut, -8], ['cut, from the right', cut, 8], ['end of the last clip', end, -8], ['end, from beyond', end, 8]]) {
  await win.mouse.move(X(at) + px, g.y); s = await st();
  ok(`sticks: ${nm}`, close(s.t, at) && s.line, `${s.t} want ${at}`);
}
await win.mouse.move(X(cut) + 16, g.y); s = await st(); ok('lets go further away', !close(s.t, cut) && !s.line, s.t);
await win.mouse.move(X(end) - 5, g.y); await win.mouse.up(); await wait(700);
s = await st(); ok('stays after the release, guide gone', close(s.t, end) && !s.line, s.t);
await win.mouse.move(700, 200); await wait(300);
ok('the last picture is shown at the end, not black', (await bright()) > 30, await bright());
if (process.env.SHOT) { await win.mouse.move(X(cut) - 6, g.y); await win.mouse.down(); await wait(500); await win.screenshot({ path: process.env.SHOT }); await win.mouse.up(); }
// the skimmer over the clips
const b = await win.locator('.clip').first().boundingBox(), y = b.y + b.height / 2;
await win.evaluate(() => { const s = window.__moa.store.getState(); s.setSkimOn(true); s.setTime(2); });
await win.mouse.move(X(4), y); await win.mouse.move(X(cut) - 8, y); s = await st(); ok('skimmer sticks to the cut', close(s.skim, cut) && s.orange, s.skim);
await win.mouse.move(X(end) + 7, y); s = await st(); ok('skimmer sticks to the end', s.skim !== null && end - s.skim < 0.03 && s.orange, s.skim);
await win.mouse.move(X(end) + 30, y); s = await st(); ok('no skimmer past the end', s.skim === null);
// magnet off
await win.evaluate(() => window.__moa.store.getState().setSnap(false));
await win.mouse.move(X(3), g.y); await win.mouse.down(); await win.mouse.move(X(cut) - 5, g.y); s = await st(); await win.mouse.up();
ok('magnet off: no sticking', !close(s.t, cut) && !s.line, s.t);
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
await app.close(); process.exit(fails ? 1 : 0);
