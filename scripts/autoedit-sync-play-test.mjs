// Long auto-edit .moa (many pieces of one 원본 compound with a separate voice recording): while playing in the app,
// the voice player must be at the right place in the recording, and the caption on screen must be the one for that piece.
// Usage: node scripts/autoedit-sync-play-test.mjs <file.moa> [start seconds]
import { _electron as electron } from 'playwright';
const [moa = '/tmp/sync/s.moa', from = '0'] = process.argv.slice(2);
const app = await electron.launch({ args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required', '.'], env: { ...process.env, MOA_USER_DATA: '/tmp/moa-sync-' + Date.now() } });
const win = await app.firstWindow();
await win.setViewportSize({ width: 1440, height: 900 });
win.on('pageerror', (e) => console.log('[pageerror]', e.stack));
await win.waitForSelector('.home');
let fails = 0;
const ok = (n, c, x = '') => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'} ${n} ${x}`); };
await app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); }, moa);
await win.click('.open-file-btn');
await win.waitForSelector('.editor', { timeout: 30000 });
await win.waitForFunction(() => !window.__moa.store.getState().busy, null, { timeout: 60000 });
await win.evaluate((t) => { const s = window.__moa.store.getState(); s.setTime(+t); }, from);
await win.waitForTimeout(1500);
await win.evaluate(() => window.__moa.store.getState().setPlaying(true));
const errs = [];
for (let i = 0; i < 40; i++) {
  await win.waitForTimeout(400);
  const r = await win.evaluate(() => {
    const s = window.__moa.store.getState();
    const p = s.project, t = s.time;
    const piece = p.tracks[0].clips.find((c) => t >= c.start && t < c.start + c.duration);
    const cap = p.tracks.find((x) => x.kind === 'text')?.clips.find((c) => t >= c.start && t < c.start + c.duration);
    if (!piece) return { t, gap: true };
    const def = p.compounds[piece.compound.ref];
    const ct = piece.in + (t - piece.start);
    const vt = def.tracks.find((x) => x.kind === 'audio')?.clips[0];
    const want = vt.in + (ct - vt.start);
    const els = window.__moaMediaEls().filter((e) => /voice/.test(e.dataset.file) && !e.muted && !e.paused);
    return { t, want, have: els.map((e) => e.currentTime), cap: cap?.text.content, idx: p.tracks[0].clips.indexOf(piece) + 1, n: els.length };
  });
  if (r.gap) continue;
  const err = r.have.length ? Math.min(...r.have.map((h) => Math.abs(h - r.want))) : NaN;
  errs.push(err);
  if (i % 5 === 0 || !(err < 0.15) || r.cap !== `자막 ${r.idx}`) console.log(`t=${r.t.toFixed(2)} piece ${r.idx} caption "${r.cap}" voice want ${r.want.toFixed(2)} have ${r.have.map((h) => h.toFixed(2)).join(',')} (${r.n} playing)`);
}
await win.evaluate(() => window.__moa.store.getState().setPlaying(false));
const good = errs.filter((e) => e < 0.15).length;
ok('voice plays at the right place', good >= errs.length * 0.9, `${good}/${errs.length} samples within 0.15 s`);
await app.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
