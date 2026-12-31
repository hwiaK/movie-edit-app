// Picking several files in the media list (click, shift, ⌘, box, ⌘A, ticks) and putting them into the timeline together.
// Needs /tmp/moa-test from make-test-media.mjs. MOA_SHOT=dir also saves pictures.
import { _electron as electron } from 'playwright';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
const dir = '/tmp/moa-multi';
fs.mkdirSync(dir, { recursive: true });
const files = ['red', 'green', 'blue', 'orange', 'purple', 'white', 'gray'].map((c, i) => {
  const f = `${dir}/${i + 1}-${c}.mp4`;
  if (!fs.existsSync(f)) execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=${c}:s=320x180:r=30:d=${i + 1}`, '-pix_fmt', 'yuv420p', f]);
  return f;
});
const app = await electron.launch({ args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '.'], env: { ...process.env, MOA_USER_DATA: '/tmp/moa-mm-' + Date.now() } });
const win = await app.firstWindow();
await win.setViewportSize({ width: 1440, height: 900 });
let fails = 0;
const ok = (nm, c, x = '') => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'} ${nm} ${x}`); };
win.on('pageerror', (e) => ok('no page error', false, e.message));
await win.waitForSelector('.home'); await win.click('.big-create'); await win.waitForSelector('.editor');
const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
const shot = (n) => process.env.MOA_SHOT && win.screenshot({ path: `${process.env.MOA_SHOT}/${n}.png` });
/** names (first letter = number) of the selected files */
const sel = () => win.evaluate(() => { const s = window.__moa.store.getState(); return s.project.media.filter((m) => s.mediaSel.includes(m.id)).map((m) => m.name[0]).join(''); });
/** clips of each track as file numbers, with their starts */
const tl = () => win.evaluate(() => { const p = window.__moa.store.getState().project; return p.tracks.filter((t) => t.clips.length).map((t) => `${t.kind}:` + t.clips.map((c) => `${p.media.find((m) => m.id === c.mediaId)?.name[0]}@${+c.start.toFixed(1)}`).join(' ')).join(' | '); });
const set = (fn) => win.evaluate(fn);
const undo = () => set(() => window.__moa.store.getState().undo());
const item = (i) => win.locator('.media-item').nth(i);

await win.evaluate((f) => window.__moa.actions.importMedia(f), files);
ok('files just brought in are all selected', (await sel()) === '1234567', await sel());
await shot('1-imported');
await win.click('.media-bar .primary');
ok('one press puts all of them in, in order', (await tl()) === 'video:1@0 2@1 3@3 4@6 5@10 6@15 7@21', await tl());
ok('the new clips are selected together', (await set(() => window.__moa.store.getState().multi.length)) === 7);
await undo();
ok('one undo takes them all out', (await tl()) === '', await tl());

await item(1).click();
ok('click = one', (await sel()) === '2', await sel());
await item(4).click({ modifiers: ['Shift'] });
ok('shift-click = everything between', (await sel()) === '2345', await sel());
await item(2).click({ modifiers: ['Shift'] });
ok('shift-click again counts from the same first one', (await sel()) === '23', await sel());
await item(6).click({ modifiers: [mod] });
await item(1).click({ modifiers: [mod] });
ok('⌘-click adds and removes', (await sel()) === '37', await sel());
await item(0).hover();
await item(0).locator('.tick').click();
ok('the round tick adds one without a key', (await sel()) === '137', await sel());

// dragging one of them takes all along
const row = await win.locator('.main-row').first().boundingBox();
const dragTo = async (i, x, y) => {
  const b = await item(i).boundingBox();
  await win.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await win.mouse.down();
  await win.mouse.move(b.x + b.width / 2 + 15, b.y + b.height / 2 + 15, { steps: 3 });
  await win.mouse.move(x, y, { steps: 6 }); await win.mouse.up(); await win.waitForTimeout(200);
};
await dragTo(2, row.x + 300, row.y + row.height / 2);
ok('dragging a selected file drops all selected ones', (await tl()) === 'video:1@0 3@1 7@4', await tl());
await dragTo(3, row.x + 1000, row.y + row.height / 2);
ok('dragging a file outside the selection drops only that one', (await sel()) === '4' && /4@/.test(await tl()) && (await tl()).split('@').length === 5, await tl());
await undo(); await undo();
ok('two undos', (await tl()) === '', await tl());

// box from the empty spot between the columns
const a = await item(0).boundingBox(), d = await item(3).boundingBox();
await win.mouse.move(a.x - 6, a.y + 20); await win.mouse.down();
await win.mouse.move(d.x + 30, d.y + 20, { steps: 6 });
await shot('2-box');
ok('a drag from an empty spot selects what the box touches', (await sel()) === '1234', await sel());
await win.mouse.up();
ok('the box goes away and the selection stays', (await win.locator('.media-tab .marquee').count()) === 0 && (await sel()) === '1234');
await win.keyboard.press('Escape');
ok('Esc clears', (await sel()) === '');

// ⌘A in the media list picks files, in the timeline clips
await item(0).click();
const menuAll = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('menu:command', 'selectAll'));
await menuAll(); await win.waitForTimeout(150);
ok('⌘A after a click in the list = all files', (await sel()) === '1234567', await sel());

// below the last file: E appends, then sounds and pictures mixed
await item(0).click(); await item(1).click({ modifiers: ['Shift'] });
await win.keyboard.press('e');
ok('E appends every selected file', (await tl()) === 'video:1@0 2@1', await tl());
await win.evaluate(() => window.__moa.store.getState().setTime(1));
await item(2).click(); await item(3).click({ modifiers: ['Shift'] });
await win.keyboard.press('w');
ok('W inserts them in order at the playhead', (await tl()) === 'video:1@0 3@1 4@4 2@8', await tl());
await win.locator('.main-row .clip').first().click({ position: { x: 10, y: 30 } });
await menuAll(); await win.waitForTimeout(150);
ok('⌘A after a click in the timeline = all clips', (await set(() => window.__moa.store.getState().multi.length)) === 4 && (await sel()) === '34');
await undo(); await undo();
await win.evaluate(async () => {
  const { actions, store } = window.__moa;
  await actions.importMedia(['/tmp/moa-test/music.mp3']);
  const s = store.getState(); s.setTime(0);
  const m = s.project.media; const by = (n) => m.find((x) => x.name.startsWith(n));
  actions.addAllToTimeline([by('1-'), by('music'), by('2-')]);
});
ok('a sound in between does not split the videos', (await tl()) === 'video:1@0 2@1 | audio:m@0', await tl());
await undo();
const above = await win.locator('.spacer-row').first().boundingBox();
await item(0).click(); await item(1).click({ modifiers: ['Shift'] });
await dragTo(0, above.x + 300, above.y + above.height / 2);
const over = await set(() => window.__moa.store.getState().project.tracks.filter((t) => t.kind === 'video' && t.clips.length).map((t) => t.clips.length).join());
ok('dropped above the tracks: one new layer holds them all', over === '2', await tl());
await shot('3-layer');
await app.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
