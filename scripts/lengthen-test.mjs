// Making a title (or a sound) longer never pushes the ones after it: it stops at the neighbour's edge (magnet), and past
// that it goes to another row, like Final Cut. Needs no media files except /tmp/look/m.wav and long.mp4 (make-test-media.mjs).
import { _electron as electron } from 'playwright';
const app = await electron.launch({ args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '.'], env: { ...process.env, MOA_USER_DATA: '/tmp/moa-len-' + Date.now() } });
const win = await app.firstWindow();
await win.setViewportSize({ width: 1440, height: 900 });
await win.waitForSelector('.home'); await win.click('.big-create'); await win.waitForSelector('.editor');
let fails = 0;
const ok = (nm, c, x = '') => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'} ${nm} ${x}`); };
/** three captions of 1 s on one row at 1, 2.5 and 4 */
const setup = async () => {
  await win.evaluate(() => {
    const { actions, store } = window.__moa, s = store.getState;
    s().update((p) => { p.tracks = p.tracks.filter((t) => t.kind === 'video').slice(0, 1); p.tracks[0].clips = []; });
    actions.addText('caption', 'A', true);
    const id = s().selectedId;
    s().update((p) => {
      const t = p.tracks.find((x) => x.clips.some((c) => c.id === id)), a = t.clips[0];
      t.clips = [['A', 1], ['B', 2.5], ['C', 4]].map(([n, st]) => ({ ...structuredClone(a), id: n, start: st, duration: 1, text: { ...a.text, content: n } }));
    });
    s().select(null); s().setTime(0); s().setZoom(100);
  });
  await win.waitForTimeout(200);
};
/** rows from the bottom up (sounds: from the top down): "A 1.00-2.00 …" */
const rows = () => win.evaluate(() => window.__moa.store.getState().project.tracks.filter((t) => t.clips.length).map((t) => t.clips.map((c) => `${c.id} ${c.start.toFixed(2)}-${(c.start + c.duration).toFixed(2)}`).join(', ')));
const grab = async (id, side) => {
  const b = await win.locator(`.clip[data-clip="${id}"] .trim-${side}`).boundingBox();
  const x = b.x + b.width / 2, y = b.y + b.height * 0.85; // below the volume line of a sound
  await win.mouse.move(x, y); await win.mouse.down();
  return (sec) => win.mouse.move(x + sec * 100, y, { steps: 6 });
};
const is = (nm, got, want) => ok(nm, JSON.stringify(got) === JSON.stringify(want), JSON.stringify(got));
const BASE = ['A 1.00-2.00, B 2.50-3.50, C 4.00-5.00'];
const UP = ['B 2.50-3.50, C 4.00-5.00', 'A 1.00-3.00'];

await setup();
let to = await grab('A', 'r');
await to(0.46); await win.mouse.up();
is('the edge sticks to the next caption', await rows(), ['A 1.00-2.50, B 2.50-3.50, C 4.00-5.00']);

await setup();
to = await grab('A', 'r');
await to(1);
is('while dragging: up a row, the others stay', await rows(), UP);
if (process.env.SHOT) await win.screenshot({ path: process.env.SHOT });
await to(0.2);
is('dragged back: its own row again', await rows(), ['A 1.00-2.20, B 2.50-3.50, C 4.00-5.00']);
await to(1); await win.mouse.up();
is('let go: up a row, the others stay', await rows(), UP);
await win.evaluate(() => window.__moa.store.getState().undo());
is('one undo brings it back', await rows(), BASE);

to = await grab('C', 'l');
await to(-1); await win.mouse.up();
is('start dragged over the one before', await rows(), ['A 1.00-2.00, B 2.50-3.50', 'C 3.00-5.00']);
await win.evaluate(() => window.__moa.store.getState().select('B'));
to = await grab('B', 'r');
await to(1); await win.mouse.up();
is('no clash on its row any more: stays', await rows(), ['A 1.00-2.00, B 2.50-4.50', 'C 3.00-5.00']);

// the row above is taken: its own row in between is made
await setup();
to = await grab('A', 'r'); await to(1); await win.mouse.up();
to = await grab('B', 'r'); await to(1); await win.mouse.up();
is('the row above is taken: a new one in between', await rows(), ['C 4.00-5.00', 'B 2.50-4.50', 'A 1.00-3.00']);

// the length box
await setup();
await win.evaluate(() => window.__moa.store.getState().select('A'));
const box = win.locator('.dur-box input').first();
await box.fill('2'); await box.press('Enter');
is('length box: up a row, the others stay', await rows(), UP);

// sounds
await setup();
await win.evaluate(async () => {
  const { actions, store } = window.__moa;
  const [m] = await actions.importMedia(['/tmp/look/m.wav']);
  store.getState().update((p) => { p.tracks = p.tracks.slice(0, 1); });
  actions.addMediaToTimeline(m, 0);
  store.getState().update((p) => { const t = p.tracks.find((x) => x.kind === 'audio'), a = t.clips[0]; t.clips = [['S1', 0], ['S2', 2]].map(([id, start]) => ({ ...structuredClone(a), id, start, duration: 1.5 })); });
});
await win.waitForTimeout(200);
to = await grab('S1', 'r'); await to(1); await win.mouse.up();
is('sound: another row, the next one stays', await rows(), ['S2 2.00-3.50', 'S1 0.00-2.50']);

// two pictures joined by a transition on a layer stay joined (the second makes room)
await setup();
await win.evaluate(async () => {
  const { actions, store } = window.__moa;
  const [m] = await actions.importMedia(['/tmp/look/long.mp4']);
  store.getState().update((p) => { p.tracks = p.tracks.slice(0, 1); });
  actions.addMediaToTimeline(m, 0);
  actions.addMediaToTimeline(m, 0, undefined, true);
  store.getState().update((p) => { const t = p.tracks[1], a = t.clips[0]; t.clips = [['V1', 0], ['V2', 2]].map(([id, start]) => ({ ...structuredClone(a), id, start, in: 5, duration: 2, transition: id === 'V2' ? { type: 'dissolve', duration: 0.5 } : undefined })); });
});
await win.waitForTimeout(200);
to = await grab('V1', 'r'); await to(1); await win.mouse.up();
is('joined by a transition: still joined', (await rows()).slice(1), ['V1 0.00-3.00, V2 3.00-5.00']);
await app.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
