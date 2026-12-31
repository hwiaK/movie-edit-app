// Dragging clips up onto a new row: slowly, past the top of the timeline, between two rows, onto a full row, several at once.
// usage: xvfb-run node scripts/new-row-test.mjs [folder for pictures]   (needs scripts/make-test-media.mjs)
import { _electron as electron } from 'playwright';
import fs from 'node:fs';
const shots = process.argv[2];
fs.rmSync('/tmp/moa-newrow', { recursive: true, force: true });
const app = await electron.launch({ args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '.'], env: { ...process.env, MOA_USER_DATA: '/tmp/moa-newrow' } });
const win = await app.firstWindow();
let bad = 0;
const ok = (name, cond, more = '') => { if (!cond) bad++; console.log(cond ? 'ok  ' : 'FAIL', name, cond ? '' : more); };
win.on('pageerror', (e) => ok('no page error', false, e.message));
await win.setViewportSize({ width: 1440, height: 900 });
await win.waitForSelector('.home');
await win.click('.big-create');
await win.waitForSelector('.editor');
await win.evaluate(async () => {
  const { actions } = window.__moa;
  window.__m = await actions.importMedia(['/tmp/moa-test/clip1.mp4', '/tmp/moa-test/clip2.mp4']);
});
/** main: V1 V2 (6 s each); then rows of titles from low to high, each a list of [name, start, seconds] */
const setup = (...rows) => win.evaluate((rows) => {
  const { store, actions } = window.__moa;
  store.getState().update((p) => { p.tracks = p.tracks.filter((t) => t.kind === 'video').slice(0, 1); p.tracks[0].clips = []; });
  actions.addMediaToTimeline(window.__m[0]); actions.addMediaToTimeline(window.__m[1]);
  store.getState().setTime(0); actions.addText?.();
  store.getState().update((p) => {
    const main = p.tracks[0], tt = p.tracks.find((t) => t.kind === 'text'), c0 = tt.clips[0];
    main.clips[0].id = 'V1'; main.clips[1].id = 'V2';
    p.tracks = [main, ...rows.map((r, i) => ({ ...structuredClone(tt), id: 'row' + i, clips: r.map(([id, start, duration]) => ({ ...structuredClone(c0), id, start, duration })) }))];
  });
  store.getState().select(null);
}, rows).then(() => win.waitForTimeout(80));
/** rows from the top of the screen down, e.g. "B@1 | A@1 | V1@0 V2@6" */
const desc = () => win.evaluate(() => window.__moa.store.getState().project.tracks.slice().reverse().map((t) => t.clips.map((c) => c.id + '@' + +c.start.toFixed(2)).join(' ')).join(' | '));
const box = (id) => win.locator(`[data-clip="${id}"]`).boundingBox();
const row = async (id) => { const c = await box(id); return { top: c.y, bottom: c.y + c.height, mid: c.y + c.height / 2 }; };
const drag = async (id, y, { steps = 6, dx = 0, shot, hold = 0, keep } = {}) => {
  const b = await box(id), x = b.x + Math.min(30, b.width / 3), y0 = b.y + b.height / 2;
  await win.mouse.move(x, y0);
  await win.mouse.down();
  await win.mouse.move(x + dx, y, { steps });
  if (hold) await win.waitForTimeout(hold);
  if (shot && shots) await win.screenshot({ path: `${shots}/${shot}.png` });
  if (!keep) await win.mouse.up();
  await win.waitForTimeout(60);
};
const expect = async (name, want) => { const d = await desc(); ok(name, d === want, `\n       got  ${d}\n       want ${want}`); };

await setup([['A', 1, 3], ['B', 5, 3]]);
let r = await row('A');
await drag('A', r.top - 14, { steps: 40 });
await expect('slow drag just above the top row', 'A@1 | B@5 | V1@0 V2@6');

await setup([['A', 1, 3], ['B', 5, 3]]);
const tool = await win.locator('.tl-toolbar').boundingBox();
await drag('A', tool.y - 60, { shot: 'top' });
await expect('dropped above the whole timeline', 'A@1 | B@5 | V1@0 V2@6');
await win.evaluate(() => window.__moa.store.getState().undo());
await expect('one undo brings it back', 'A@1 B@5 | V1@0 V2@6');

await setup([['A', 1, 3]], [['B', 1, 3]]);
r = await row('B');
await drag('V2', r.bottom + 4, { shot: 'between' });
await expect('video between two title rows', 'B@1 | V2@6 | A@1 | V1@0');
ok('that row is a video row', await win.evaluate(() => window.__moa.store.getState().project.tracks.find((t) => t.clips.some((c) => c.id === 'V2')).kind === 'video'));

await setup([['A', 0, 12]]);
r = await row('A');
await drag('V2', r.top + (r.bottom - r.top) * 0.3);
await expect('full row, upper half: opens above it', 'V2@6 | A@0 | V1@0');
await setup([['A', 0, 12]]);
await drag('V2', r.top + (r.bottom - r.top) * 0.7);
await expect('full row, lower half: opens under it', 'A@0 | V2@6 | V1@0');

await setup([['A', 1, 3], ['B', 8, 3]], [['C', 1, 2]]);
r = await row('C');
await drag('B', r.mid);
await expect('free room on an existing row still works', 'B@8 C@1 | A@1 | V1@0 V2@6'.replace('B@8 C@1', 'C@1 B@8'));

await setup([['A', 1, 3]], [['B', 1, 3]]);
await drag('B', tool.y);
await expect('alone on the top row: nothing changes', 'B@1 | A@1 | V1@0 V2@6');
r = await row('A');
await drag('B', r.bottom + 4);
await expect('top row taken under the next one', 'A@1 | B@1 | V1@0 V2@6');

await setup([['A', 1, 2], ['B', 5, 2], ['C', 9, 2]]);
await win.evaluate(() => window.__moa.store.getState().setMulti(['A', 'B']));
r = await row('A');
await drag('A', r.top - 20, { shot: 'group' });
await expect('two picked titles go up together', 'A@1 B@5 | C@9 | V1@0 V2@6');

await setup([['A', 1, 3]]);
r = await row('V1');
await drag('V1', r.top + 3, { dx: await win.evaluate(() => window.__moa.store.getState().zoom * 7) });
await expect('sideways near the top edge only reorders the main row', await desc().then((d) => d.split(' | ')[0]) + ' | V2@0 V1@6');
await setup([['A', 1, 3]]);
await drag('A', (await row('V1')).mid);
await expect('a title let go on the main row stays on its own', 'A@1 | V1@0 V2@6');

// many rows: the timeline scrolls up by itself while the mouse rests at the top edge
await setup(...Array.from({ length: 12 }, (_, i) => [['T' + i, 1, 3]]));
await win.evaluate(() => { const el = document.querySelector('.tl-scroll'); el.scrollTop = 1e5; });
await win.waitForTimeout(100);
const sc = await win.locator('.tl-scroll').boundingBox();
await drag('V2', sc.y + 10, { hold: 1500 });
ok('scrolled up by itself', await win.evaluate(() => document.querySelector('.tl-scroll').scrollTop) === 0);
ok('and it is on a new top row', (await desc()).startsWith('V2@6 | T11@1'), await desc());
ok('no marks left', await win.locator('.new-row-mark, .lifting').count() === 0);
await app.close();
console.log(bad ? `${bad} FAILED` : 'all ok');
process.exit(bad ? 1 : 0);
