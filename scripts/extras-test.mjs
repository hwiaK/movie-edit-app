// Chroma key, masks, blend modes, voice effects, GIF and MP3 export.
// Needs /tmp/moa-test/green.mp4 (green screen with a red ball), made with ffmpeg lavfi.
import { _electron as electron } from 'playwright';
import path from 'node:path';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
const [mediaDir = '/tmp/moa-test', outDir = '/tmp/moa-extras'] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
for (const f of fs.readdirSync(outDir)) fs.unlinkSync(path.join(outDir, f));
const app = await electron.launch({
  executablePath: process.env.MOA_EXE || undefined,
  args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', ...(process.env.MOA_EXE ? [] : ['.'])],
  env: { ...process.env, MOA_USER_DATA: '/tmp/moa-extrasdata' },
});
const win = await app.firstWindow();
await win.setViewportSize({ width: 1440, height: 900 });
win.on('pageerror', (e) => console.log('[pageerror]', e.message));
await win.waitForSelector('.home');
await win.click('.big-create');
await win.waitForSelector('.editor');
const ok = (name, cond, extra = '') => console.log(`${cond ? 'PASS' : 'FAIL'} ${name} ${extra}`);
const shot = async (name) => {
  await win.waitForTimeout(900);
  const data = await win.evaluate(() => document.querySelector('.preview-canvas-wrap canvas').toDataURL('image/png'));
  fs.writeFileSync(path.join(outDir, name + '.png'), Buffer.from(data.split(',')[1], 'base64'));
};
const pixel = (x, y) => win.evaluate(([x, y]) => {
  const c = document.querySelector('.preview-canvas-wrap canvas');
  const d = c.getContext('2d').getImageData(Math.round(x * c.width), Math.round(y * c.height), 1, 1).data;
  return [d[0], d[1], d[2]];
}, [x, y]);

await win.evaluate(async (dir) => {
  const { actions, store } = window.__moa;
  const [a, g] = await actions.importMedia([dir + '/clip1.mp4', dir + '/green.mp4']);
  actions.addMediaToTimeline(a, 0);
  actions.addMediaToTimeline(g, 0, undefined, true); // overlay
  store.getState().setTime(1);
}, mediaDir);
const ids = await win.evaluate(() => {
  const p = window.__moa.store.getState().project;
  const v = p.tracks.filter((t) => t.kind === 'video');
  return { main: v[0].clips[0].id, over: v[1].clips[0].id };
});
const edit = (id, fn) => win.evaluate(([id, fn]) => {
  const st = window.__moa.store.getState();
  st.update((p) => { for (const t of p.tracks) for (const c of t.clips) if (c.id === id) new Function('c', fn)(c); });
}, [id, fn]);

await shot('0-overlay-green');
let px = await pixel(0.05, 0.5);
ok('green overlay covers', px[1] > 120 && px[0] < 80, JSON.stringify(px));
await edit(ids.over, "c.chroma = { color: '#00b140', similarity: 0.35, smooth: 0.25 };");
await shot('1-chroma');
px = await pixel(0.05, 0.5);
ok('chroma removes green (main shows through)', !(px[1] > 120 && px[0] < 80 && px[2] < 100), JSON.stringify(px));

await edit(ids.over, "c.chroma = undefined; c.mask = { type: 'circle', x: 0, y: 0, w: 0.5, h: 0.8, rotation: 0, round: 0, feather: 0.3, invert: false };");
await shot('2-mask-circle');
px = await pixel(0.05, 0.5);
ok('mask hides outside', !(px[1] > 120 && px[0] < 80 && px[2] < 100), JSON.stringify(px));
px = await pixel(0.5, 0.5);
ok('mask keeps inside', px[1] > 120 || px[0] > 200, JSON.stringify(px));
await edit(ids.over, "c.mask = { type: 'linear', x: 0, y: 0, w: 1, h: 1, rotation: 30, round: 0, feather: 0.5, invert: false };");
await shot('3-mask-linear');
await edit(ids.over, "c.mask = { type: 'rect', x: 0.1, y: 0, w: 0.5, h: 0.5, rotation: 0, round: 0.6, feather: 0, invert: true };");
await shot('4-mask-rect-invert');
await edit(ids.over, "c.mask = undefined; c.blend = 'multiply';");
await shot('5-blend-multiply');
await edit(ids.over, "c.blend = 'screen';");
await shot('6-blend-screen');

// voice effect: processed audio file
const voice = await win.evaluate(async (id) => {
  const { actions, store } = window.__moa;
  await actions.setVoice(id, 'high', true);
  const p = store.getState().project;
  const c = p.tracks.flatMap((t) => t.clips).find((x) => x.id === id);
  return c.voice;
}, ids.main);
ok('voice file made', voice && fs.existsSync(voice.file), JSON.stringify(voice));
if (voice) {
  const dur = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', voice.file]).toString().trim();
  ok('voice file same length (~6s)', Math.abs(parseFloat(dur) - 6) < 0.15, dur);
}
// play a bit to make sure preview with fx audio does not crash
await win.evaluate(() => window.__moa.store.getState().setPlaying(true));
await win.waitForTimeout(800);
const fxEl = await win.evaluate(() => window.__moa.store.getState().playing);
await win.evaluate(() => window.__moa.store.getState().setPlaying(false));
ok('plays with voice effect', fxEl);

// short project for exports
await win.evaluate(() => {
  const st = window.__moa.store.getState();
  st.update((p) => { for (const t of p.tracks) for (const c of t.clips) c.duration = Math.min(c.duration, 2); });
});
const gif = path.join(outDir, 'out.gif');
await win.evaluate(async (out) => {
  const p = window.__moa.store.getState().project;
  await window.__moaExport(p, { outPath: out, width: 320, height: 180, fps: 12, quality: 'low', format: 'gif' }, () => {}).promise;
}, gif);
const gi = execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-show_entries', 'stream=codec_name,width,height,nb_read_frames', '-of', 'csv=p=0', gif]).toString().trim();
ok('gif export', gi.startsWith('gif,320,180'), gi);
const mp3 = path.join(outDir, 'out.mp3');
// use the dialog-free path: same IPC the export dialog uses
await win.evaluate(async (out) => {
  const p = window.__moa.store.getState().project;
  const segs = window.__moaCollectAudio(p);
  await window.moa.exportAudioOnly(out, 2, segs);
}, mp3);
const mi = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name:format=duration', '-of', 'csv=p=0', mp3]).toString().trim();
ok('mp3 export', mi.includes('mp3'), mi.replace(/\n/g, ' '));

// inspector UI screenshot (screen tab with chroma/mask/blend)
await win.evaluate((id) => window.__moa.store.getState().select(id), ids.over);
await win.waitForTimeout(400);
await win.evaluate(() => { const el = document.querySelector('.inspector-body, .inspector .scroll, .inspector'); if (el) el.scrollTop = 600; });
await win.screenshot({ path: path.join(outDir, 'ui-inspector.png') });
await app.close();
