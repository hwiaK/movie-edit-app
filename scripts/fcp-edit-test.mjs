// Final Cut editing basics: I/O/X range + ⌫, roll (T tool at a cut), slip (T tool on a clip), ⌥-drag copy.
import { _electron as electron } from 'playwright';
const app = await electron.launch({ args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '.'], env: { ...process.env, MOA_USER_DATA: '/tmp/moa-fe-' + Date.now() } });
const win = await app.firstWindow();
await win.setViewportSize({ width: 1440, height: 900 });
await win.waitForSelector('.home'); await win.click('.big-create'); await win.waitForSelector('.editor');
let fails = 0;
const ok = (nm, c, x = '') => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'} ${nm} ${x}`); };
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
  s().setRange(null);
});
const state = () => win.evaluate(() => {
  const p = window.__moa.store.getState().project;
  const main = p.tracks.find((t) => t.kind === 'video').clips.map((c) => `${c.start.toFixed(2)}+${c.duration.toFixed(2)}@${c.in.toFixed(2)}`).join(' ');
  const caps = Object.fromEntries(p.tracks.flatMap((t) => t.clips).filter((c) => c.text).map((c) => [c.text.content, `${c.start.toFixed(2)}+${c.duration.toFixed(2)}`]));
  return { main, caps };
});
const ids = () => win.evaluate(() => window.__moa.store.getState().project.tracks.find((t) => t.kind === 'video').clips.map((c) => c.id));
const key = async (k) => { await win.keyboard.press(k); await win.waitForTimeout(100); };
await win.mouse.click(700, 880);
await setup();
await win.click('button[title^="전체 보기"]');
await win.waitForTimeout(300);
// I at 2.5, O at 3.5 → ⌫
await win.evaluate(() => window.__moa.store.getState().setTime(2.5));
await key('KeyI');
await win.evaluate(() => window.__moa.store.getState().setTime(3.5));
await key('KeyO');
const r = await win.evaluate(() => window.__moa.store.getState().range);
ok('I/O marks a range', r && Math.abs(r.a - 2.5) < 1e-6 && Math.abs(r.b - 3.5) < 1e-6, JSON.stringify(r));
ok('range shows on the timeline', await win.locator('.tl-range').count() === 1);
await win.screenshot({ path: '/tmp/look/range.png', clip: { x: 0, y: 560, width: 1000, height: 340 } });
await win.keyboard.press('Backspace');
let s = await state();
console.log('range delete', JSON.stringify(s));
ok('⌫ cuts the range out of all tracks', s.main === '0.00+2.00@0.00 2.00+0.50@2.00 2.50+0.50@3.50 3.00+2.00@4.00' && !s.caps.B && s.caps.C === '3.50+1.00');
// X marks the clip under the playhead
await setup();
await win.evaluate(() => window.__moa.store.getState().setTime(3));
await key('KeyX');
const r2 = await win.evaluate(() => window.__moa.store.getState().range);
ok('X marks the clip', r2 && r2.a === 2 && r2.b === 4, JSON.stringify(r2));
await key('Alt+KeyX');
ok('⌥X clears it', !(await win.evaluate(() => window.__moa.store.getState().range)));

// roll with the T tool
await setup();
await win.click('button[title^="전체 보기"]');
let i = await ids();
await key('KeyT');
const zoom = await win.evaluate(() => window.__moa.store.getState().zoom);
const h = await win.locator(`.clip[data-clip="${i[0]}"] .trim-r`).boundingBox();
await win.mouse.move(h.x + 3, h.y + h.height / 2);
await win.mouse.down();
await win.mouse.move(h.x + 3 + zoom * 0.25, h.y + h.height / 2, { steps: 3 });
await win.mouse.move(h.x + 3 + zoom * 0.5, h.y + h.height / 2, { steps: 3 });
await win.mouse.up();
s = await state();
console.log('roll', JSON.stringify(s));
const [m1, m2] = s.main.split(' ');
ok('roll: first clip longer, second starts later in its video, total same', parseFloat(m1.split('+')[1]) > 2.3 && Math.abs(parseFloat(m2) - parseFloat(m1.split('+')[1])) < 1e-3 && s.main.endsWith('4.00+2.00@4.00'));
ok('roll: captions stay', s.caps.B === '2.50+1.00' && s.caps.C === '4.50+1.00');

// slip with the T tool on the middle clip
await setup();
await win.click('button[title^="전체 보기"]');
i = await ids();
const b = await win.locator(`.clip[data-clip="${i[1]}"]`).boundingBox();
await win.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
await win.mouse.down();
await win.mouse.move(b.x + b.width / 2 - zoom * 0.5, b.y + b.height / 2, { steps: 4 });
await win.mouse.up();
s = await state();
console.log('slip', JSON.stringify(s));
ok('slip: same place and length, later part of the video', s.main.startsWith('0.00+2.00@0.00 2.00+2.00@2.5') && s.main.endsWith('4.00+2.00@4.00'));
await key('KeyA');

// ⌥-drag a caption to copy it
await setup();
await win.click('button[title^="전체 보기"]');
const capId = await win.evaluate(() => window.__moa.store.getState().project.tracks.flatMap((t) => t.clips).find((c) => c.text?.content === 'A').id);
const cb = await win.locator(`.clip[data-clip="${capId}"]`).boundingBox();
await win.keyboard.down('Alt');
await win.mouse.move(cb.x + 10, cb.y + cb.height / 2);
await win.mouse.down();
await win.mouse.move(cb.x + 10 + zoom * 3, cb.y + cb.height / 2, { steps: 6 });
await win.mouse.up();
await win.keyboard.up('Alt');
const texts = await win.evaluate(() => window.__moa.store.getState().project.tracks.flatMap((t) => t.clips).filter((c) => c.text?.content === 'A').map((c) => +c.start.toFixed(1)).sort((a, b) => a - b));
ok('⌥-drag copies (original stays)', texts.length === 2 && texts[0] === 0.5 && texts[1] > 3, JSON.stringify(texts));
await app.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
