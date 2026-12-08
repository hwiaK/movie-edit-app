// Multi-select, right-click menu, clip replace, picture background, cover export, photo length, saved text styles.
import { _electron as electron } from 'playwright';
import path from 'node:path';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
const [mediaDir = '/tmp/moa-test', outDir = '/tmp/moa-basics'] = process.argv.slice(2);
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
const app = await electron.launch({
  executablePath: process.env.MOA_EXE || undefined,
  args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', ...(process.env.MOA_EXE ? [] : ['.'])],
  env: { ...process.env, MOA_USER_DATA: '/tmp/moa-basicsdata' },
});
const win = await app.firstWindow();
await win.setViewportSize({ width: 1440, height: 900 });
win.on('pageerror', (e) => console.log('[pageerror]', e.message));
await win.waitForSelector('.home');
await win.click('.big-create');
await win.waitForSelector('.editor');
const ok = (name, cond, extra = '') => console.log(`${cond ? 'PASS' : 'FAIL'} ${name} ${extra}`);
const desc = () => win.evaluate(() => window.__moa.store.getState().project.tracks.map((t) => t.kind + '[' + t.clips.map((c) => c.start.toFixed(1) + '+' + c.duration.toFixed(1)).join(' ') + ']').join(' | '));

// photo length preference
await win.evaluate(() => { localStorage.removeItem('moa.textStyles'); localStorage.setItem('moa.photoDuration', '2.5'); });
await win.evaluate(async (dir) => {
  const { actions } = window.__moa;
  const ms = await actions.importMedia([dir + '/clip1.mp4', dir + '/clip2.mp4', dir + '/photo.png']);
  for (const m of ms) actions.addMediaToTimeline(m);
  actions.addEffect('grain');
}, mediaDir);
let d = await desc();
ok('photo length 2.5s', d.includes('+2.5'), d);

// shift-click multi select + delete
const clips = await win.$$('.main-row .clip');
await clips[0].click();
await clips[2].click({ modifiers: ['Shift'] });
let multi = await win.evaluate(() => window.__moa.store.getState().multi.length);
ok('shift-click selects 2', multi === 2);
const sel = await win.$$('.clip.selected');
ok('both highlighted', sel.length === 2);
// group move: drag first selected clip on the main track (magnetic: order changes, stays gapless)
// marquee select over everything
const row = await (await win.$('.main-row')).boundingBox();
const sp = await (await win.$('.spacer-row')).boundingBox();
await win.keyboard.press('Escape');
await win.mouse.move(row.x + 160, sp.y + 4);
await win.mouse.down();
await win.mouse.move(row.x + 700, row.y + row.height - 4, { steps: 10 });
await win.mouse.up();
multi = await win.evaluate(() => window.__moa.store.getState().multi.length);
ok('marquee selects clips', multi >= 3, `(${multi})`);
await win.screenshot({ path: path.join(outDir, 'marquee.png') });
// copy + paste multi
await win.evaluate(() => { const { actions, store } = window.__moa; actions.copySelected(); store.getState().setTime(30); actions.paste(); });
d = await desc();
ok('multi paste', (d.match(/\+/g) || []).length >= 7, d);
await win.evaluate(() => window.__moa.store.getState().undo());

// right-click menu
await win.keyboard.press('Escape');
const c0 = (await win.$$('.main-row .clip'))[0];
await c0.click({ button: 'right' });
await win.waitForSelector('.ctx-menu');
const items = await win.$$eval('.ctx-menu button', (b) => b.map((x) => x.textContent));
ok('context menu', items.some((t) => t.includes('클립 교체')), items.join(' / '));
await win.screenshot({ path: path.join(outDir, 'ctxmenu.png') });
await win.click('.ctx-menu button:has-text("복제")');
d = await desc();
ok('menu duplicate', d.startsWith('video[0.0+6.0 6.0+6.0'), d);
await win.evaluate(() => window.__moa.store.getState().undo());

// replace clip media keeps position
const rep = await win.evaluate(async () => {
  const { actions, store } = window.__moa;
  const p = store.getState().project;
  const main = p.tracks.find((t) => t.kind === 'video');
  const first = main.clips[0];
  first.animIn = undefined;
  const clip2 = p.media.find((m) => m.name === 'clip2.mp4');
  await actions.replaceClipMedia(first.id, clip2);
  const after = store.getState().project.tracks.find((t) => t.kind === 'video').clips[0];
  return { media: after.mediaId === clip2.id, dur: after.duration };
});
ok('replace clip', rep.media && rep.dur <= 5.01, JSON.stringify(rep));

// gradient + picture background
await win.evaluate(() => { const st = window.__moa.store.getState(); st.update((p) => { p.background = 'grad:#ff9a8b,#ff6a88'; p.width = 1080; p.height = 1920; }); st.setTime(3); st.select(null); });
await win.waitForTimeout(800);
const px = await win.evaluate(() => { const c = document.querySelector('.preview-canvas-wrap canvas'); const d = c.getContext('2d').getImageData(4, 4, 1, 1).data; return [...d].slice(0, 3); });
ok('gradient background', px[0] > 200 && px[1] > 100, JSON.stringify(px));
await win.evaluate(() => { const st = window.__moa.store.getState(); const ph = st.project.media.find((m) => m.kind === 'image'); st.update((p) => { p.background = 'media:' + ph.id; }); });
await win.waitForTimeout(800);
await win.screenshot({ path: path.join(outDir, 'bg-photo.png') });

// cover from frame, then export and inspect
await win.evaluate(async () => { const { actions, store } = window.__moa; store.getState().setTime(2); await new Promise((r) => setTimeout(r, 500)); await actions.setCoverFromFrame(); });
const cover = await win.evaluate(() => window.__moa.store.getState().project.cover);
ok('cover set', !!cover);
const out = path.join(outDir, 'with-cover.mp4');
await win.evaluate(async (out) => {
  const p = window.__moa.store.getState().project;
  p.tracks.forEach((t) => { t.clips = t.clips.filter((c) => c.start < 3).map((c) => ({ ...c, duration: Math.min(c.duration, 3 - c.start) })); });
  await window.__moaExport(p, { outPath: out, width: 540, height: 960, fps: 24, quality: 'low' }, () => {}).promise;
}, out);
const streams = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name:stream_disposition=attached_pic', '-of', 'csv=p=0', out]).toString().trim();
ok('mp4 has cover stream', /mjpeg,1/.test(streams.replace(/\s+/g, ' ')), streams.replace(/\n/g, ' ; '));
ok('cover file saved', fs.readdirSync(outDir).some((f) => f.startsWith('with-cover-cover')));

// saved text styles
await win.evaluate(() => { const { actions } = window.__moa; actions.addText(); });
await win.waitForTimeout(300);
for (const b of await win.$$('.inspector button')) if ((await b.textContent()).trim() === '텍스트') { await b.click(); break; }
await win.waitForSelector('.add-style');
await win.click('.add-style');
const styles = await win.evaluate(() => JSON.parse(localStorage.getItem('moa.textStyles') || '[]').length);
ok('text style saved', styles === 1);
await win.screenshot({ path: path.join(outDir, 'textstyles.png') });
await app.close();
