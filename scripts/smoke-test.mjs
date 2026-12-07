// End-to-end smoke test: launches the real app, builds a project from test media, exports an MP4.
// usage: node scripts/smoke-test.mjs <media-dir> <out-dir>
import { _electron as electron } from 'playwright';
import path from 'node:path';
import fs from 'node:fs';

const [mediaDir = '/tmp/moa-test', outDir = '/tmp/moa-out'] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const app = await electron.launch({ executablePath: process.env.MOA_EXE || undefined, args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', ...(process.env.MOA_EXE ? [] : ['.'])], env: { ...process.env, MOA_USER_DATA: path.join(outDir, 'userdata') } });
const win = await app.firstWindow();
win.on('console', (m) => { if (m.type() === 'error') console.log('[renderer error]', m.text()); });
win.on('pageerror', (e) => console.log('[pageerror]', e.message));
await win.setViewportSize({ width: 1440, height: 900 }).catch(() => {});
await win.waitForSelector('.home');
await win.screenshot({ path: path.join(outDir, '01-home.png') });

// open templates tab
await win.click('text=템플릿 >> nth=0');
await win.waitForTimeout(800);
await win.screenshot({ path: path.join(outDir, '02-templates.png') });
await win.click('.home-side button:has-text("내 프로젝트")');

// new 16:9 project
await win.click('.big-create');
await win.waitForSelector('.editor');
const files = ['clip1.mp4', 'clip2.mp4', 'photo.png', 'music.mp3', 'odd.avi'].map((f) => path.join(mediaDir, f));
const n = await win.evaluate(async (files) => {
  const { actions } = window.__moa;
  const media = await actions.importMedia(files);
  return media.map((m) => `${m.name}:${m.kind}:${m.duration.toFixed(2)}:${m.playPath !== m.path ? 'proxy' : 'direct'}`);
}, files);
console.log('imported', n);

const result = await win.evaluate(async () => {
  const { store, actions } = window.__moa;
  const S = store.getState();
  const [v1, v2, img, music, avi] = S.project.media;
  store.getState().setTime(0);
  actions.addMediaToTimeline(v1);
  actions.addMediaToTimeline(v2, 6);
  actions.addMediaToTimeline(img, 11);
  actions.addMediaToTimeline(avi, 15);
  actions.addMediaToTimeline(music, 0);
  // transition between clip 1 and 2, filter, speed
  const main = store.getState().project.tracks.find((t) => t.kind === 'video');
  store.getState().select(main.clips[1].id);
  actions.applyTransition('slide-left', 0.6);
  store.getState().select(main.clips[2].id);
  actions.applyTransition('circle', 0.8);
  actions.applyFilterPreset('vintage');
  store.getState().setTime(1);
  actions.addText('yellow', 'Movie Edit App 테스트');
  const textId = store.getState().selectedId;
  actions.toggleKeyframe(textId, 'scale');
  store.getState().setTime(3);
  actions.setAnimProp(textId, 'scale', 1.6);
  store.getState().setTime(2);
  actions.addSticker('svg', 'star-gold');
  actions.addSticker('emoji', '🎉');
  store.getState().setTime(7);
  actions.addEffect('rgb-split');
  store.getState().setTime(0.5);
  actions.addText('caption', '자막 한 줄 테스트', true);
  store.getState().setTime(8);
  return store.getState().project.tracks.map((t) => `${t.kind}:${t.clips.length}`);
});
console.log('tracks', result);
await win.waitForTimeout(1500);
await win.screenshot({ path: path.join(outDir, '03-editor.png') });

// playback for a moment
await win.evaluate(() => window.__moa.store.getState().setPlaying(true));
await win.waitForTimeout(1500);
await win.evaluate(() => window.__moa.store.getState().setPlaying(false));
await win.screenshot({ path: path.join(outDir, '04-after-play.png') });

// export
const t0 = Date.now();
const out = path.join(outDir, 'export.mp4');
const ok = await win.evaluate(async (out) => {
  const exporter = window.__moaExport;
  if (!exporter) return 'no exporter hook';
  const { store } = window.__moa;
  const p = store.getState().project;
  try {
    await exporter(p, { outPath: out, width: 1280, height: 720, fps: 30, quality: 'medium' }, () => {}).promise;
    return 'ok';
  } catch (e) {
    return 'fail: ' + (e && e.message ? e.message : e);
  }
}, out);
console.log('export', ok, ((Date.now() - t0) / 1000).toFixed(1) + 's');
await app.close();
