// Empty screens and backgrounds (colour, blend, pattern) as clips: adding, changing, dragging, cutting, transitions, export.
// Needs /tmp/moa-test from make-test-media.mjs. MOA_SHOT=dir also saves pictures.
import { _electron as electron } from 'playwright';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
const ffmpeg = createRequire(import.meta.url)('ffmpeg-static');
const app = await electron.launch({ args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '.'], env: { ...process.env, MOA_USER_DATA: '/tmp/moa-bg-' + Date.now() } });
const win = await app.firstWindow();
await win.setViewportSize({ width: 1440, height: 900 });
let fails = 0;
const ok = (nm, c, x = '') => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'} ${nm} ${x}`); };
win.on('pageerror', (e) => ok('no page error', false, e.message));
await win.waitForSelector('.home'); await win.evaluate(() => localStorage.setItem('moa.photoDuration', '3')); await win.click('.big-create'); await win.waitForSelector('.editor');
const shot = (n) => process.env.MOA_SHOT && win.screenshot({ path: `${process.env.MOA_SHOT}/${n}.png` });
/** clips per track: what they show @ start + length */
const tl = () => win.evaluate(() => window.__moa.store.getState().project.tracks.filter((t) => t.clips.length)
  .map((t) => t.clips.map((c) => `${c.fill ?? (c.text ? 'text' : 'video')}@${+c.start.toFixed(2)}+${+c.duration.toFixed(2)}`).join(' ')).join(' | '));
const is = async (nm, want) => { const got = await tl(); ok(nm, got === want, got); };
const at = (t) => win.evaluate((x) => window.__moa.store.getState().setTime(x), t);
const undo = () => win.evaluate(() => window.__moa.store.getState().undo());
/** a spot of the preview at time t, above the middle where the title is */
const pixel = async (t) => {
  await at(t); await win.waitForTimeout(350);
  return win.evaluate(() => { const c = document.querySelector('.preview canvas'); return [...c.getContext('2d').getImageData(c.width >> 1, c.height >> 2, 1, 1).data].slice(0, 3).join(); });
};
const near = (a, b, d = 12) => a.split(',').every((v, i) => Math.abs(v - b[i]) <= d);

await win.evaluate(async () => {
  const { actions, store } = window.__moa;
  const [m] = await actions.importMedia(['/tmp/moa-test/clip1.mp4']);
  actions.addMediaToTimeline(m);
  store.getState().setTime(4); actions.addText('plain', '제목');
  store.getState().select(null); store.getState().setTime(2);
});
await win.keyboard.press('Alt+w');
await is('⌥W opens the video at the playhead and the title goes along', 'video@0+2 none@2+3 video@5+4 | text@7+3');
await shot('1-empty');
const p1 = await pixel(3);
ok('an empty screen shows nothing', near(p1, [0, 0, 0]), p1);
await win.locator('.left-tabs button', { hasText: '배경' }).click();
await win.click('.left-panel [data-fill="#4dabf7"]');
const p2 = await pixel(3);
ok('a colour changes the selected empty screen', near(p2, [77, 171, 247]), p2);
await win.click('.left-panel [data-fill="pat:grid"]');
await is('a pattern takes its place, nothing is added', 'video@0+2 pat:grid@2+3 video@5+4 | text@7+3');
await shot('2-pattern');
await undo(); await undo(); await undo();
await is('three undos', 'video@0+6 | text@4+3');

// colour with nothing selected = a new clip; dragging tiles; trimming; splitting
await win.evaluate(() => window.__moa.store.getState().select(null));
await at(6);
await win.click('.left-panel [data-fill="#ffffff"]');
await is('a colour with nothing selected is added at the end', 'video@0+6 #ffffff@6+3 | text@4+3');
const drag = async (sel, x, y) => {
  const el = win.locator(sel).first(); await el.scrollIntoViewIfNeeded();
  const b = await el.boundingBox();
  await win.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await win.mouse.down();
  await win.mouse.move(b.x + b.width / 2 + 15, b.y + b.height / 2 + 15, { steps: 3 });
  await win.mouse.move(x, y, { steps: 6 }); await win.mouse.up(); await win.waitForTimeout(200);
};
const row = await win.locator('.main-row').boundingBox();
await drag('.left-panel [data-fill="grad:#30cfd0,#330867"]', row.x + 155, row.y + row.height / 2);
await is('a blend dropped at the front goes before the video', 'grad:#30cfd0,#330867@0+3 video@3+6 #ffffff@9+3 | text@7+3');
const above = await win.locator('.spacer-row').first().boundingBox();
await drag('.left-panel [data-fill="pat:stars"]', above.x + 300, above.y + above.height / 2);
ok('dropped above the tracks = a layer of its own', /\| pat:stars@/.test(await tl()), await tl());
await shot('3-layer');
await undo();
await win.evaluate(() => { const { store } = window.__moa; store.getState().select(store.getState().project.tracks[0].clips[0].id); store.getState().setTime(1); });
await win.keyboard.press('Control+b');
await is('a background can be split', 'grad:#30cfd0,#330867@0+1 grad:#30cfd0,#330867@1+2 video@3+6 #ffffff@9+3 | text@7+3');
await undo();
// pulling the right edge makes it longer without a limit
const cb = await win.locator('.main-row .clip').first().boundingBox();
const zoom = await win.evaluate(() => window.__moa.store.getState().zoom);
await win.mouse.move(cb.x + cb.width - 3, cb.y + cb.height - 8); await win.mouse.down();
await win.mouse.move(cb.x + cb.width - 3 + 2 * zoom, cb.y + cb.height - 8, { steps: 8 }); await win.mouse.up();
const len = await win.evaluate(() => window.__moa.store.getState().project.tracks[0].clips[0].duration);
ok('its end can be pulled longer', Math.abs(len - 5) < 0.3, len);
await undo();
// moving it with the mouse to behind the video
const c0 = await win.locator('.main-row .clip').first().boundingBox();
await win.mouse.move(c0.x + 40, c0.y + 40); await win.mouse.down();
await win.mouse.move(c0.x + 40 + 5 * zoom, c0.y + 40, { steps: 10 }); await win.mouse.up();
ok('it can be moved to another place', /^video@0\+6 grad:/.test(await tl()), await tl());
await undo();
await win.evaluate(() => {
  const { actions, store } = window.__moa;
  store.getState().select(store.getState().project.tracks[0].clips[2].id);
  actions.applyTransition('fade', 1); actions.applyFilterPreset('mono');
});
const w = await win.evaluate(() => { const c = window.__moa.store.getState().project.tracks[0].clips[2]; return [c.transition?.type, c.filter.preset].join(); });
ok('transition and filter work on it', w === 'fade,mono', w);
// across the cut: half video, half white (the end of the video is used up, so the two overlap by half a second)
const mix = await pixel(8.5), after = await pixel(9.2);
await is('the video keeps moving in the transition into a background', 'grad:#30cfd0,#330867@0+3 video@3+5.5 #ffffff@8.5+3 | text@7+3');
ok('in the middle both show, afterwards only the background', !near(mix, [255, 255, 255], 3) && near(after, [255, 255, 255]), mix + ' / ' + after);
await win.evaluate(() => { const { actions, store } = window.__moa; actions.applyTransition(null); store.getState().select(store.getState().project.tracks[0].clips[2].id); });
await is('without the transition everything is back', 'grad:#30cfd0,#330867@0+3 video@3+6 #ffffff@9+3 | text@7+3');
await win.locator('.inspector .insp-tabs button', { hasText: '배경' }).click();
await win.locator('.inspector button', { hasText: '빈 화면으로 비우기' }).click();
ok('it can be emptied again', /none@9\+3/.test(await tl()), await tl());
await undo();
await shot('4-inspector');

// a colour of one's own from the colour window: nothing selected = one new clip, then the same clip keeps changing
await win.evaluate(() => window.__moa.store.getState().select(null));
await at(12);
await win.click('.left-panel .fill-custom .color-swatch-btn');
await win.click('.color-win .cw-sw[title="#34c759"]'); await win.click('.color-win .cw-sw[title="#5856d6"]');
await win.click('.color-win .cw-close');
await is('own colour: one new clip that takes the last colour', 'grad:#30cfd0,#330867@0+3 video@3+6 #ffffff@9+3 #5856d6@12+3 | text@7+3');
await win.keyboard.press('Alt+g');
const p3 = await pixel(13);
ok('it shows inside a compound clip too', near(p3, [88, 86, 214]), p3);
await undo(); await undo();
await is('undo takes the compound and the clip away', 'grad:#30cfd0,#330867@0+3 video@3+6 #ffffff@9+3 | text@7+3');

// left alone by the position tool: a gap can be filled
await win.evaluate(() => { const { actions, store } = window.__moa; store.getState().select(store.getState().project.tracks[0].clips[0].id); actions.deleteLeaveGap(); store.getState().select(store.getState().project.tracks[0].clips[0].id); });
await win.click('.inspector [data-fill="#69db7c"]');
await is('empty space left by ⇧⌫ can be filled with a colour', '#69db7c@0+3 video@3+6 #ffffff@9+3 | text@7+3');

// a photo in place of the selected background (the file window is answered by the test)
execFileSync(ffmpeg, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=0xff00ff:s=400x400', '-frames:v', '1', '/tmp/moa-bg-photo.png']);
await app.evaluate(({ ipcMain }) => { ipcMain.removeHandler('dialog:openMedia'); ipcMain.handle('dialog:openMedia', () => ['/tmp/moa-bg-photo.png']); });
await win.evaluate(() => { const s = window.__moa.store.getState(); s.select(s.project.tracks[0].clips[2].id); });
await win.click('.left-panel .wide-btn:has-text("내 사진을 배경으로 넣기")'); await win.waitForTimeout(1200);
const ph = await win.evaluate(() => { const c = window.__moa.store.getState().project.tracks[0].clips[2]; return [c.fill, !!c.mediaId, c.fit, c.start, c.duration].join(); });
ok('a photo takes the place of the background and fills the screen', ph === ',true,fill,9,3', ph);

// export: a colour, an empty screen, a pattern and the video come out as seen, also with nothing but backgrounds
const run = async (clips, out) => {
  const r = await win.evaluate(async ([fills, out]) => {
    const { store } = window.__moa; const p = structuredClone(store.getState().project);
    const m = p.tracks[0].clips[0];
    let at = 0;
    p.tracks = [{ ...p.tracks[0], clips: fills.map((f, i) => {
      const c = f === 'video' ? { ...structuredClone(p.tracks[0].clips[1]), duration: 1 } : { ...structuredClone(m), fill: f, duration: 1 };
      c.id = 'x' + i; c.start = at; c.transition = undefined; at += 1; return c;
    }) }];
    try { await window.__moaExport(p, { outPath: out, width: 640, height: 360, fps: 30, quality: 'medium' }, () => {}).promise; return 'done'; } catch (e) { return String(e); }
  }, [clips, out]);
  ok('export ' + clips.join(' '), r === 'done', r);
  return clips.map((_, i) => [...execFileSync(ffmpeg, ['-v', 'error', '-ss', String(i + 0.5), '-i', out, '-frames:v', '1', '-vf', 'crop=8:8:100:20,scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])].join());
};
const e1 = await run(['#69db7c', 'none', 'video', '#ffffff'], '/tmp/moa-bg-1.mp4');
ok('exported: green, black, video, white', near(e1[0], [105, 219, 124]) && near(e1[1], [0, 0, 0]) && !near(e1[2], [0, 0, 0]) && near(e1[3], [255, 255, 255]), e1.join(' / '));
const e2 = await run(['none', '#ff6b6b'], '/tmp/moa-bg-2.mp4');
ok('exported without any file: black, red', near(e2[0], [0, 0, 0]) && near(e2[1], [255, 107, 107]), e2.join(' / '));

await app.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
