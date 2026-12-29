// Sounds dragged to other rows, waves of everything inside a compound clip, clip height (window and ⌥ + scroll),
// ‹ › in and out of compound clips. Needs: node scripts/make-test-media.mjs
// usage: xvfb-run -a node scripts/audio-rows-test.mjs [screenshot folder]
import { _electron as electron } from 'playwright';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import ffmpeg from 'ffmpeg-static';
const shots = process.argv[2];
if (shots) fs.mkdirSync(shots, { recursive: true });
const app = await electron.launch({ args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', '.'], env: { ...process.env, MOA_USER_DATA: '/tmp/moa-arows-' + Date.now() } });
const win = await app.firstWindow();
await win.setViewportSize({ width: 1440, height: 1200 });
let fails = 0;
win.on('pageerror', (e) => { fails++; console.log('[pageerror]', e.stack); });
const ok = (nm, c, x = '') => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'} ${nm} ${x}`); };
const wait = (ms) => win.waitForTimeout(ms);
const shot = async (n) => { if (shots) await win.screenshot({ path: `${shots}/${n}.png` }); };
await win.waitForSelector('.home'); await win.click('.big-create'); await win.waitForSelector('.editor');
// main: video 0-30; sound rows: A (0-15), B (0-15, other sound)
await win.evaluate(async () => {
  const { actions, store } = window.__moa, s = store.getState;
  const [v, a, b] = await actions.importMedia(['/tmp/look/long.mp4', '/tmp/look/m.wav', '/tmp/moa-test/music.mp3']);
  actions.addMediaToTimeline(v, 0);
  actions.addMediaToTimeline(a, 0);
  s().update((p) => {
    const t = p.tracks.find((x) => x.kind === 'audio'), A = t.clips[0];
    A.id = 'A'; t.label = '마이크';
    const B = { ...structuredClone(A), id: 'B', mediaId: b.id };
    p.tracks.push({ ...structuredClone(t), id: 'rowB', label: '음악', clips: [B] });
    p.tracks[0].clips[0].duration = 30;
  });
  s().select(null); s().setTime(0); s().setZoom(30);
});
const rows = () => win.evaluate(() => window.__moa.store.getState().project.tracks.filter((t) => t.kind === 'audio').map((t) => (t.label ?? '-') + ':' + t.clips.map((c) => `${c.id.length > 3 ? 'x' : c.id}@${c.start.toFixed(2)}`).join(',')).join(' | '));
const box = (id) => win.locator(`.clip[data-clip="${id}"]`).boundingBox();
/** drags by the lower part of the clip, away from the volume line */
const drag = async (id, dx, toY) => {
  const b = await box(id), x = b.x + 120, y = b.y + b.height - 6;
  await win.mouse.move(x, y); await win.mouse.down();
  await win.mouse.move(x + dx, y + Math.sign(toY - y) * 8, { steps: 2 });
  await win.mouse.move(x + dx, toY, { steps: 6 });
  await win.mouse.up(); await wait(150);
};
const mid = async (id) => { const b = await box(id); return b.y + b.height / 2; };
await drag('A', 6, await mid('B'));
ok('long sound dragged down over another swaps the rows, still in sync', (await rows()) === '음악:B@0.00 | 마이크:A@0.00', await rows());
await drag('A', -5, await mid('B'));
ok('and up again', (await rows()) === '마이크:A@0.00 | 음악:B@0.00', await rows());
await win.evaluate(() => window.__moa.store.getState().undo()); await wait(150);
ok('one undo step', (await rows()) === '음악:B@0.00 | 마이크:A@0.00', await rows());
const nr = async () => { const b = await win.locator('.new-row').boundingBox(); return b.y + b.height / 2; };
await drag('B', 0, await nr());
ok('dropped on "new track": goes to the bottom', (await rows()) === '마이크:A@0.00 | 음악:B@0.00', await rows());
// one piece of a cut sound: only that piece moves, onto its own row
await win.evaluate(() => { const { store, actions } = window.__moa; const s = store.getState; s().select('A'); s().setTime(8); actions.splitAtPlayhead(); s().select(null); });
await drag('A', 0, await mid('B'));
ok('a piece leaves the rest where it is', /^마이크:x@8\.00 \| 음악:B@0\.00 \| -:A@0\.00$/.test(await rows()), await rows());
await drag('A', 0, (await win.locator('.row-audio').first().boundingBox()).y + 20);
ok('back into the free place on its row, empty row gone', /^마이크:A@0\.00,x@8\.00 \| 음악:B@0\.00$/.test(await rows()), await rows());
// both pieces at once
await win.evaluate(() => { const s = window.__moa.store.getState(); s.setMulti(s.project.tracks.find((t) => t.label === '마이크').clips.map((c) => c.id)); });
await drag('A', 2, await mid('B'));
ok('several picked pieces change rows together', /^음악:B@0\.00 \| 마이크:A@0\.00,x@8\.00$/.test(await rows()), await rows());
await drag('A', 150, (await box('A')).y + 30);
ok('sideways still moves in time', /A@5\.00/.test(await rows()), await rows());
await win.evaluate(() => window.__moa.store.getState().undo());

/** share of bright columns in the wave of a clip, for each quarter of its width */
const wave = async (sel) => {
  const b = await win.locator(sel + ' canvas.wave').first().boundingBox();
  const w = Math.min(1380 - b.x, b.width) & ~1, h = Math.floor(b.height);
  const png = await win.screenshot({ clip: { x: b.x, y: b.y, width: w, height: h } });
  const raw = execFileSync(ffmpeg, ['-loglevel', 'error', '-i', 'pipe:0', '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1'], { input: png });
  const row = Math.round(h * 0.38), out = [0, 0, 0, 0], base = raw[4];
  for (let x = 0; x < w; x++) if (raw[row * w + x] > base + 45) out[Math.min(3, Math.floor((x / w) * 4))]++;
  return out.map((n) => +(n / (w / 4)).toFixed(2));
};
// a main clip in three pieces, grouped: waves over the whole width, not only over the longest piece
await win.evaluate(async () => {
  const { store, actions, compound } = window.__moa, s = store.getState;
  for (const t of [6, 14]) { s().select(null); s().setTime(t); actions.splitAtPlayhead(); }
  s().update((p) => { p.tracks = [p.tracks[0], ...p.tracks.filter((t) => t.kind === 'audio')]; });
  s().setMulti(s().project.tracks[0].clips.map((c) => c.id));
});
await win.keyboard.press('Alt+KeyG'); await wait(200);
await win.evaluate(() => { const s = window.__moa.store.getState(); s.select(null); s.setTime(0); s.setZoom(30); });
await win.mouse.move(700, 300);
await wait(1500);
const w1 = await wave('.main-row .clip-compound');
ok('grouped video shows waves all along', w1.every((x) => x > 0.7), w1.join(' '));
// sounds only, grouped
await win.evaluate(() => { const s = window.__moa.store.getState(); s.setMulti(s.project.tracks.filter((t) => t.kind === 'audio').flatMap((t) => t.clips.map((c) => c.id))); });
await win.keyboard.press('Alt+KeyG'); await wait(200);
await win.evaluate(() => window.__moa.store.getState().select(null));
await wait(800);
const w2 = await wave('.row-audio .clip-compound');
ok('grouped sounds show waves', w2.every((x) => x > 0.7), w2.join(' '));
await shot('grouped');

// clip height
const h = (sel) => win.evaluate((q) => document.querySelector(q).getBoundingClientRect().height, sel);
const main0 = await h('.main-row .clip'), aud0 = await h('.row-audio .clip'), z0 = await win.evaluate(() => window.__moa.store.getState().zoom);
const mb = await win.locator('.main-row .clip').first().boundingBox();
await win.mouse.move(mb.x + 200, mb.y + 30);
await win.keyboard.down('Alt');
for (let i = 0; i < 6; i++) { await win.mouse.wheel(0, -100); await wait(40); }
await win.keyboard.up('Alt'); await wait(150);
const main1 = await h('.main-row .clip'), aud1 = await h('.row-audio .clip'), wv1 = await h('.main-row .clip-wave');
ok('⌥ + scroll up: taller clips and waves', main1 > main0 * 2 && aud1 > aud0 * 2 && wv1 > 50, `${main0}→${main1} ${aud0}→${aud1} wave ${wv1}`);
ok('time zoom unchanged', (await win.evaluate(() => window.__moa.store.getState().zoom)) === z0);
const mb2 = await win.locator('.main-row .clip').first().boundingBox();
ok('row under the mouse stays there', mb2.y < mb.y + 30 && mb2.y + mb2.height > mb.y + 30, `${mb2.y} ${mb2.height}`);
await shot('tall');
await win.keyboard.down('Control'); await win.mouse.wheel(0, -100); await win.keyboard.up('Control'); await wait(100);
ok('⌘ + scroll still changes the time zoom', (await win.evaluate(() => window.__moa.store.getState().zoom)) > z0);
await win.keyboard.down('Alt');
for (let i = 0; i < 20; i++) await win.mouse.wheel(0, 100);
await win.keyboard.up('Alt'); await wait(150);
ok('⌥ + scroll down: lower, with a limit', (await h('.main-row .clip')) >= 24 && (await h('.main-row .clip')) < main0);
await win.click('.clip-look-btn');
await win.fill('.look-height', '0.4'); await wait(100);
ok('height slider', (await h('.main-row .clip')) > main0 * 1.3);
for (const v of ['wave', 'pic', 'name', 'half']) {
  await win.click(`.look-modes [data-look="${v}"]`); await wait(200);
  const r = await win.evaluate(() => { const c = document.querySelector('.main-row .clip'); return { h: c.getBoundingClientRect().height, wave: c.querySelector('.clip-wave')?.getBoundingClientRect().height ?? 0, pic: c.querySelector('.filmstrip')?.getBoundingClientRect().height ?? 0 }; });
  ok('look ' + v, v === 'wave' ? r.wave > 80 && !r.pic : v === 'pic' ? !r.wave && r.pic > 80 : v === 'name' ? r.h === 24 && !r.pic && !r.wave : r.wave > 40 && r.pic > 40, JSON.stringify(r));
  await shot('look-' + v);
}
await win.click('.look-pop .check input'); await wait(100);
ok('names can be hidden', !(await win.$('.main-row .clip .clip-label')));
await win.click('.look-pop .check input');
await win.mouse.click(700, 300);

// ‹ ›
const now = () => win.evaluate(() => { const s = window.__moa.store.getState(); return { n: s.project.name, d: s.nest.length, t: +s.time.toFixed(2), z: Math.round(s.zoom), l: Math.round(document.querySelector('.tl-scroll').scrollLeft) }; });
ok('at the top both arrows are off', (await win.isDisabled('.nav-back')) && (await win.isDisabled('.nav-next')));
await win.evaluate(() => { const s = window.__moa.store.getState(); s.setZoom(200); s.setTime(12); });
await wait(100);
await win.evaluate(() => { document.querySelector('.tl-scroll').scrollLeft = 1900; }); await wait(150);
const out0 = await now();
const cb = await win.locator('.main-row .clip-compound').boundingBox();
await win.mouse.dblclick(700, cb.y + 20); await wait(300);
const in0 = await now();
ok('double-click goes in', in0.d === 1 && !(await win.isDisabled('.nav-back')) && (await win.isDisabled('.nav-next')), JSON.stringify(in0));
await shot('inside');
await win.evaluate(() => { const s = window.__moa.store.getState(); s.setZoom(100); s.setTime(20); document.querySelector('.tl-scroll').scrollLeft = 700; }); await wait(150);
const in1 = await now();
await win.click('.nav-back'); await wait(200);
const out1 = await now();
ok('‹ goes out, to the same place', JSON.stringify(out1) === JSON.stringify(out0), JSON.stringify([out0, out1]));
await win.click('.nav-next'); await wait(200);
ok('› goes back in, to the same place', JSON.stringify(await now()) === JSON.stringify(in1), JSON.stringify([in1, await now()]));
await win.evaluate(() => window.__moa.store.getState().update((p) => { p.tracks[0].clips[0].volume = 0.5; }));
await win.keyboard.press('Control+BracketLeft'); await wait(150);
await win.keyboard.press('Control+BracketRight'); await wait(150);
ok('⌘[ and ⌘] do the same, changes kept', await win.evaluate(() => { const s = window.__moa.store.getState(); return s.nest.length === 1 && s.project.tracks[0].clips[0].volume === 0.5; }));
await win.click('.nav-back'); await wait(150);
await win.evaluate(() => { const s = window.__moa.store.getState(); s.update((p) => { p.tracks[0].clips = []; }); }); await wait(100);
ok('› is off when the group was deleted', await win.isDisabled('.nav-next'));
await app.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
