// Titles/captions follow the main track like Final Cut connected clips: trim (drag + ⌥[ ⌥]), reorder, insert.
import { _electron as electron } from 'playwright';
const app = await electron.launch({ args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '.'], env: { ...process.env, MOA_USER_DATA: '/tmp/moa-fm-' + Date.now() } });
const win = await app.firstWindow();
await win.setViewportSize({ width: 1440, height: 900 });
await win.waitForSelector('.home'); await win.click('.big-create'); await win.waitForSelector('.editor');
let fails = 0;
const ok = (nm, c, x = '') => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'} ${nm} ${x}`); };
// main: 0-2 (in 0), 2-4 (in 2), 4-6 (in 4); captions A on 1st, B on 2nd, C on 3rd
const setup = () => win.evaluate(async () => {
  const { actions, store } = window.__moa;
  const s = store.getState;
  if (!window.__m) [window.__m] = await actions.importMedia(['/tmp/look/long.mp4']);
  s().update((p) => { p.tracks = p.tracks.filter((t) => t.kind === 'video'); p.tracks[0].clips = []; });
  actions.addMediaToTimeline(window.__m, 0);
  for (const t of [2, 4, 6]) { s().setTime(t); actions.splitAtPlayhead(); }
  s().update((p) => { p.tracks[0].clips.splice(3); });
  for (const [t, txt] of [[0.5, 'A'], [2.5, 'B'], [4.5, 'C']]) { s().setTime(t); actions.addText('caption', txt, true); const id = s().selectedId; s().update((p) => { for (const tr of p.tracks) for (const c of tr.clips) if (c.id === id) c.duration = 1; }); }
  s().select(null);
});
const state = () => win.evaluate(() => {
  const p = window.__moa.store.getState().project;
  const main = p.tracks.find((t) => t.kind === 'video').clips.map((c) => `${c.start.toFixed(2)}+${c.duration.toFixed(2)}@${c.in.toFixed(2)}`).join(' ');
  const caps = Object.fromEntries(p.tracks.flatMap((t) => t.clips).filter((c) => c.text).map((c) => [c.text.content, `${c.start.toFixed(2)}+${c.duration.toFixed(2)}`]));
  return { main, caps };
});
const mainIds = () => win.evaluate(() => window.__moa.store.getState().project.tracks.find((t) => t.kind === 'video').clips.map((c) => c.id));

// 1. ⌥] trim end of clip 1 at 1.0 → C/B move left by 1
await setup();
let ids = await mainIds();
await win.evaluate((id) => { const { store, actions } = window.__moa; store.getState().select(id); store.getState().setTime(1.0); actions.trimToPlayhead('right'); }, ids[0]);
let s = await state();
console.log('trim end', JSON.stringify(s));
ok('⌥] trim end: later captions move left', s.caps.B === '1.50+1.00' && s.caps.C === '3.50+1.00');
ok('⌥] trim end: caption on cut part shortened', s.caps.A === '0.50+0.50');

// 2. ⌥[ trim start of clip 2 at 3.0 → B (2.5-3.5) keeps 3.0-3.5 → at 2.0+0.5; C moves to 3.5
await setup();
ids = await mainIds();
await win.evaluate((id) => { const { store, actions } = window.__moa; store.getState().select(id); store.getState().setTime(3.0); actions.trimToPlayhead('left'); }, ids[1]);
s = await state();
console.log('trim start', JSON.stringify(s));
ok('⌥[ trim start: caption keeps its remaining part', s.caps.B === '2.00+0.50');
ok('⌥[ trim start: later caption moves', s.caps.C === '3.50+1.00');

// 3. drag the right edge of clip 1 left by ~1 s
await setup();
await win.click('button[title^="전체 보기"]');
await win.waitForTimeout(300);
ids = await mainIds();
const zoom = await win.evaluate(() => window.__moa.store.getState().zoom);
const h = await win.locator(`.clip[data-clip="${ids[0]}"] .trim-r`).boundingBox();
await win.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
await win.mouse.down();
await win.mouse.move(h.x + h.width / 2 - zoom * 0.5, h.y + h.height / 2, { steps: 4 });
await win.mouse.move(h.x + h.width / 2 - zoom * 1.0, h.y + h.height / 2, { steps: 4 });
await win.mouse.up();
s = await state();
console.log('drag trim', JSON.stringify(s));
const d1 = +s.main.split(' ')[0].split('+')[1].split('@')[0];
ok('drag trim: B moves with clip 2', Math.abs(parseFloat(s.caps.B) - (d1 + 0.5)) < 0.02, `clip1 ${d1}`);
ok('drag trim: C moves with clip 3', Math.abs(parseFloat(s.caps.C) - (d1 + 2.5)) < 0.02);

// 4. undo brings it back
await win.evaluate(() => window.__moa.actions.undo ? window.__moa.actions.undo() : window.__moa.store.getState().undo());
s = await state();
ok('undo restores captions too', s.caps.B === '2.50+1.00' && s.caps.C === '4.50+1.00', JSON.stringify(s.caps));

// 5. drag clip 3 before clip 1 (reorder) → C goes to 0.5
await setup();
ids = await mainIds();
const c3 = await win.locator(`.clip[data-clip="${ids[2]}"]`).boundingBox();
const c1 = await win.locator(`.clip[data-clip="${ids[0]}"]`).boundingBox();
await win.mouse.move(c3.x + 20, c3.y + c3.height - 8);
await win.mouse.down();
await win.mouse.move(c3.x - 100, c3.y + c3.height - 8, { steps: 5 });
await win.mouse.move(c1.x + 2, c3.y + c3.height - 8, { steps: 5 });
await win.mouse.up();
s = await state();
console.log('reorder', JSON.stringify(s));
// each caption still sits 0.5 s into the clip showing its picture (A: in 0, B: in 2, C: in 4)
const at = (inn) => parseFloat(s.main.split(' ').find((x) => x.endsWith('@' + inn.toFixed(2))));
ok('reorder changed the order', !s.main.startsWith('0.00+2.00@0.00 2.00+2.00@2.00'));
ok('reorder: captions move with their clips', [['A', 0], ['B', 2], ['C', 4]].every(([k, i]) => Math.abs(parseFloat(s.caps[k]) - (at(i) + 0.5)) < 0.02), JSON.stringify(s.caps));

// 6. insert media in the middle of clip 2 (at 3.0): C moves right by the media length
await setup();
const len = await win.evaluate(async () => {
  const { actions, store } = window.__moa;
  const [m] = await actions.importMedia(['/tmp/look/v.mp4']);
  store.getState().setTime(3.0);
  actions.addMediaToTimeline(m);
  return m.duration;
});
s = await state();
console.log('insert', JSON.stringify(s), len);
ok('insert: later caption moves right', Math.abs(parseFloat(s.caps.C) - (4.5 + len)) < 0.05);
ok('insert: earlier caption stays', s.caps.A === '0.50+1.00');
await app.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
