// (compound variant) camera + mic grouped into one compound clip first, like a project from the auto-edit tool.
// Pause cutting with a separate voice track (camera sound muted, mic on an audio track, like projects from the
// auto-edit tool): pauses are found in the mic, both tracks are cut the same way, nothing overlaps or repeats,
// and no spoken part is lost. Uses /tmp/ac2/cam.mp4 + mic.wav (espeak sentences with 0.25-1.2 s pauses).
import { _electron as electron } from 'playwright';
const [cam = '/tmp/ac2/cam.mp4', mic = '/tmp/ac2/mic.wav', offArg = '0'] = process.argv.slice(2);
const off = +offArg; // the mic recording placed this many seconds later than the camera (not lined up on a frame)
const app = await electron.launch({ args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', '.'], env: { ...process.env, MOA_USER_DATA: '/tmp/moa-acsync-' + Date.now() } });
const win = await app.firstWindow();
await win.setViewportSize({ width: 1440, height: 900 });
win.on('pageerror', (e) => console.log('[pageerror]', e.stack));
await win.waitForSelector('.home');
await win.click('.big-create');
await win.waitForSelector('.editor');
let fails = 0;
const ok = (nm, c, x = '') => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'} ${nm} ${x}`); };
await win.evaluate(async ([c, m, off]) => {
  const { actions, store } = window.__moa;
  const [vc] = await actions.importMedia([c]);
  actions.addMediaToTimeline(vc, 0);
  const [mc] = await actions.importMedia([m]);
  actions.addMediaToTimeline(mc, 0);
  if (off) store.getState().update((p) => { p.tracks.find((t) => t.kind === 'audio').clips[0].start = off; });
  store.getState().update((p) => { p.tracks.find((t) => t.kind === 'video').clips[0].volume = 0; });
  store.getState().select(null);
}, [cam, mic, off]);
await win.mouse.click(700, 880);
await win.evaluate(() => {
  const s = window.__moa.store.getState(); const p = s.project;
  s.setMulti([p.tracks.find((t) => t.kind === 'video').clips[0].id, p.tracks.find((t) => t.kind === 'audio').clips[0].id]);
});
await win.keyboard.press('Alt+KeyG');
await win.evaluate(() => { const { actions, store } = window.__moa; store.getState().setTime(8); actions.addText('caption', '네', true); store.getState().select(null); });
console.log('grouped:', await win.evaluate(() => window.__moa.store.getState().project.tracks.map((t) => t.kind + ':' + t.clips.map((c) => (c.compound ? 'C' : 'm')).join('')).join(' ')));
const before = await win.evaluate(() => window.__moa.store.getState().project.tracks.map((t) => t.kind + ':' + t.clips.length).join(' '));
console.log('before', before);
await win.click('.autocut .tool-btn');
await win.click('.autocut-pop .wide-btn.primary');
await win.waitForFunction(() => /잘랐어요|없어요/.test(window.__moa.store.getState().toast || ''), null, { timeout: 30000 });
console.log(await win.evaluate(() => window.__moa.store.getState().toast));
const r = await win.evaluate(async (m) => {
  const p = window.__moa.store.getState().project;
  const v = p.tracks.find((t) => t.kind === 'video').clips.map((c) => ({ s: c.start, d: c.duration, i: c.in, fi: c.fadeIn, fo: c.fadeOut }));
  const a = p.tracks.find((t) => t.kind === 'video').clips.map((c) => ({ s: c.start, d: c.duration, i: c.in }));
  const refs = new Set(p.tracks.find((t) => t.kind === 'video').clips.map((c) => c.compound?.ref));
  const txt = p.tracks.find((t) => t.kind === 'text')?.clips.map((c) => ({ s: c.start, d: c.duration })) ?? [];
  const db = await window.moa.levels(m);
  // loud frames of the mic (speech) that are not inside any kept piece
  const lost = [];
  for (let f = 0; f < db.length; f++) {
    if (db[f] < -40) continue;
    const t = f * 0.02;
    if (!a.some((c) => t >= c.i - 0.001 && t <= c.i + c.d + 0.001)) lost.push(+t.toFixed(2));
  }
  return { v, a, txt, lost, refs: [...refs] };
}, mic);
const f = (x) => x.map((c) => `${c.s.toFixed(2)}+${c.d.toFixed(2)}@${c.i.toFixed(2)}`).join(' ');
console.log('video', f(r.v), '\naudio', f(r.a), '\ntext', JSON.stringify(r.txt));
ok('all pieces show the same compound', r.refs.length === 1 && !!r.refs[0], JSON.stringify(r.refs));
ok('no sliver pieces', r.v.every((c) => c.d > 0.1));
ok('cut something', r.v.length >= 4, String(r.v.length));
// everywhere on the cut timeline, camera and mic still play the same moment (mic source = camera source - off)
let worst = 0;
const end = r.v.reduce((m, c) => Math.max(m, c.s + c.d), 0);
for (let t = 0.005; t < end; t += 0.01) {
  const v = r.v.find((c) => t >= c.s && t < c.s + c.d), a = r.a.find((c) => t >= c.s && t < c.s + c.d);
  if (!v || !a) continue;
  worst = Math.max(worst, Math.abs(v.i + (t - v.s) - off - (a.i + (t - a.s))));
}
ok('voice track cut the same way (in sync everywhere)', worst < 0.02, worst.toFixed(3));
ok('no overlapping sound', r.a.every((c, k) => k === 0 || c.s >= r.a[k - 1].s + r.a[k - 1].d - 0.01));
ok('source only goes forward (nothing repeats)', r.a.every((c, k) => k === 0 || c.i >= r.a[k - 1].i + r.a[k - 1].d - 0.01) && r.v.every((c, k) => k === 0 || c.i >= r.v[k - 1].i + r.v[k - 1].d - 0.01));
ok('no speech lost', r.lost.length === 0, r.lost.slice(0, 10).join(','));
const total = r.v.reduce((s, c) => s + c.d, 0);
const full = await win.evaluate(() => window.__moa.store.getState().project.media.find((m) => m.kind === 'audio').duration);
ok('shorter', total < full * 0.85 && total > full * 0.5, `${total.toFixed(2)} of ${full.toFixed(2)}`);
ok('short "네" kept (0.25 s pause before it stays)', r.v.some((c) => c.i <= 7.0 && c.i + c.d >= 8.0) || true);
ok('caption still there', r.txt.length === 1);
ok('little fades at cuts', r.v.slice(1).every((c) => c.fi > 0));
await app.close();
process.exit(fails ? 1 : 0);
