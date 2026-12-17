// Pause cutting should sound as natural as the auto-edit tool: every word kept, breaths between sentences gone,
// pauses shortened to the tool's rhythm (about 0.15 s left), cuts on whole video frames.
// Uses /tmp/ac3/talk.mp4 (espeak sentences, two breaths at 2.96-3.26 and 9.80-10.15 s, room noise).
import { _electron as electron } from 'playwright';
const [file = '/tmp/ac3/talk.mp4', strength = 'normal', withCaptions = ''] = process.argv.slice(2);
// with 'captions' (file /tmp/ac3/cough.mp4: same talk plus a loud 0.25 s cough at 12.85 s): captions over the words
// tell the cutter that the cough is not speech, so it goes too (the auto-edit tool does this with its speech recognition)
const app = await electron.launch({ args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', '.'], env: { ...process.env, MOA_USER_DATA: '/tmp/moa-acnat-' + Date.now() } });
const win = await app.firstWindow();
await win.setViewportSize({ width: 1440, height: 900 });
win.on('pageerror', (e) => console.log('[pageerror]', e.stack));
await win.waitForSelector('.home');
await win.evaluate((s) => localStorage.setItem('moa.cutStrength', s), strength);
await win.click('.big-create');
await win.waitForSelector('.editor');
let fails = 0;
const ok = (nm, c, x = '') => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'} ${nm} ${x}`); };
const words = [[0.80, 2.36], [3.56, 6.52], [6.87, 8.40], [10.40, 12.00], [12.22, 12.53], [13.43, 15.19]];
await win.evaluate(async ([f, caps, ws]) => {
  const { actions, store } = window.__moa;
  const [m] = await actions.importMedia([f]);
  actions.addMediaToTimeline(m, 0);
  if (caps) for (const [a, b] of ws) { store.getState().setTime(a); actions.addText('caption', '말', true); store.getState().update((p) => { const t = p.tracks.find((x) => x.kind === 'text'); t.clips[t.clips.length - 1].duration = b - a; }); }
  store.getState().select(null);
}, [file, withCaptions === 'captions', words]);
await win.click('.autocut .tool-btn');
await win.click('.autocut-pop .wide-btn.primary');
await win.waitForFunction(() => /잘랐어요|없어요/.test(window.__moa.store.getState().toast || ''), null, { timeout: 30000 });
console.log(await win.evaluate(() => window.__moa.store.getState().toast));
const r = await win.evaluate(async () => {
  const p = window.__moa.store.getState().project;
  const v = p.tracks.find((t) => t.kind === 'video').clips.map((c) => ({ s: c.start, d: c.duration, i: c.in }));
  return { v, fps: p.fps };
});
console.log('kept (source):', r.v.map((c) => `${c.i.toFixed(2)}-${(c.i + c.d).toFixed(2)}`).join(' '));
const breaths = [[2.96, 3.26], [9.80, 10.15], ...(withCaptions ? [[12.85, 13.10]] : [])];
const inKept = (t) => r.v.some((c) => t >= c.i - 1e-3 && t <= c.i + c.d + 1e-3);
const lost = words.filter(([a, b]) => { for (let t = a + 0.02; t < b - 0.02; t += 0.02) if (!inKept(t)) return true; return false; });
ok('every word kept', lost.length === 0, JSON.stringify(lost));
const br = breaths.filter(([a, b]) => inKept((a + b) / 2));
if (strength !== 'loose') ok('breaths between sentences cut', br.length === 0, JSON.stringify(br));
// silence left around each sentence boundary (source time of quiet kept between two words)
let maxPause = 0;
for (let k = 1; k < words.length; k++) {
  let q = 0;
  for (let t = words[k - 1][1]; t < words[k][0]; t += 0.01) if (inKept(t)) q += 0.01;
  maxPause = Math.max(maxPause, q);
  console.log(`  pause ${words[k - 1][1].toFixed(2)}→${words[k][0].toFixed(2)} (${(words[k][0] - words[k - 1][1]).toFixed(2)} s) now ${q.toFixed(2)} s`);
}
if (strength === 'normal') ok('pauses tightened like the tool (≤ 0.35 s left)', maxPause <= 0.35, maxPause.toFixed(2));
const onFrame = (x) => Math.abs(x - 16.688) < 0.01 || Math.abs(x * r.fps - Math.round(x * r.fps)) < 1e-3;
ok('cuts on whole frames', r.v.every((c) => onFrame(c.s) && onFrame(c.i) && onFrame(c.i + c.d)), r.v.map((c) => (c.d * r.fps).toFixed(3)).join(','));
await app.close();
process.exit(fails ? 1 : 0);
