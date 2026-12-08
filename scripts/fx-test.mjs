// Renders effects, transition options and bundled fonts to PNGs for a visual check.
import { _electron as electron } from 'playwright';
import path from 'node:path';
import fs from 'node:fs';
const [mediaDir = '/tmp/moa-test', outDir = '/tmp/moa-fx'] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const app = await electron.launch({
  executablePath: process.env.MOA_EXE || undefined,
  args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', ...(process.env.MOA_EXE ? [] : ['.'])],
  env: { ...process.env, MOA_USER_DATA: '/tmp/moa-fxdata' },
});
const win = await app.firstWindow();
await win.setViewportSize({ width: 1440, height: 900 });
win.on('pageerror', (e) => console.log('[pageerror]', e.message));
win.on('console', (m) => { if (m.type() === 'error') console.log('[console]', m.text()); });
await win.waitForSelector('.home');
await win.click('.big-create');
await win.waitForSelector('.editor');
await win.evaluate(async ([a, b]) => {
  const { actions, store } = window.__moa;
  const [m1, m2] = await actions.importMedia([a, b]);
  actions.addMediaToTimeline(m1, 0);
  actions.addMediaToTimeline(m2);
}, [path.join(mediaDir, 'clip1.mp4'), path.join(mediaDir, 'clip2.mp4')]);
const shot = async (name) => {
  await win.waitForTimeout(700);
  const data = await win.evaluate(() => document.querySelector('.preview-canvas-wrap canvas').toDataURL('image/png'));
  fs.writeFileSync(path.join(outDir, name + '.png'), Buffer.from(data.split(',')[1], 'base64'));
};
const S = (fn, arg) => win.evaluate(fn, arg);
const main = () => S(() => window.__moa.store.getState().project.tracks.find((t) => t.kind === 'video').clips.map((c) => [c.id, c.start, c.duration]));
const clips = await main();
console.log('main clips', JSON.stringify(clips));
const cut = clips[1][1];
for (const [type, extra, name] of [
  ['circle', { fill: 'black', soft: 0 }, 'tr-circle-black'],
  ['circle', { fill: 'prev', soft: 0.6 }, 'tr-circle-soft'],
  ['wipe-right', { fill: 'white', dir: 'up', soft: 0.4 }, 'tr-wipe-up-white'],
  ['slide-left', { dir: 'down' }, 'tr-slide-down'],
  ['fade', { fill: 'black' }, 'tr-fade-black'],
]) {
  await S(([id, spec, t]) => {
    const st = window.__moa.store.getState();
    st.update((p) => { for (const tr of p.tracks) for (const c of tr.clips) if (c.id === id) c.transition = spec; });
    st.setTime(t);
  }, [clips[1][0], { type, duration: 1, ...extra }, cut + 0.5]);
  await shot(name);
}
// effects
for (const [type, t, name] of [['heartbeat', 0.05, 'fx-heart-beat'], ['heartbeat', 0.2, 'fx-heart-echo'], ['grain', 1, 'fx-grain'], ['letterbox', 1.5, 'fx-letterbox']]) {
  await S(([type, t]) => {
    const { actions, store } = window.__moa;
    store.getState().update((p) => { p.tracks = p.tracks.filter((x) => x.kind !== 'effect'); });
    store.getState().setTime(0);
    actions.addEffect(type);
    store.getState().setTime(t);
  }, [type, t]);
  await shot(name);
}
// stacking two effects at the same time -> two effect tracks
const fxTracks = await S(() => {
  const { actions, store } = window.__moa;
  store.getState().setTime(0);
  actions.addEffect('letterbox');
  return store.getState().project.tracks.filter((t) => t.kind === 'effect').length;
});
console.log('effect tracks after stacking:', fxTracks);
await S(() => window.__moa.store.getState().setTime(1));
await shot('fx-stacked');
// text with bundled fonts + track layer move
const order = await S(() => {
  const { actions, store } = window.__moa;
  store.getState().update((p) => { p.tracks = p.tracks.filter((x) => x.kind !== 'effect'); });
  store.getState().setTime(0.5);
  actions.addText();
  const st = store.getState();
  st.update((p) => { for (const tr of p.tracks) for (const c of tr.clips) if (c.text) { c.text.font = '"Black Han Sans", sans-serif'; c.text.content = '검은고딕 TITLE'; c.text.size = 140; } });
  return st.project.tracks.map((t) => t.kind).join(',');
});
console.log('tracks', order);
await shot('font-blackhansans');
await S(() => {
  const st = window.__moa.store.getState();
  st.update((p) => { for (const tr of p.tracks) for (const c of tr.clips) if (c.text) c.text.font = '"Nanum Pen Script", cursive'; });
});
await shot('font-nanumpen');
// open the font picker UI
await S(() => { const st = window.__moa.store.getState(); const tr = st.project.tracks.find((t) => t.kind === 'text'); st.select(tr.clips[0].id); });
await win.waitForTimeout(300);
const tabs = await win.$$('.inspector .tabs button, .insp-tabs button');
for (const b of tabs) if ((await b.textContent()).includes('텍스트')) { await b.click(); break; }
await win.click('.font-current');
await win.waitForTimeout(1500);
await win.screenshot({ path: path.join(outDir, 'ui-fontpicker.png') });
await win.keyboard.press('Escape');
await win.click('.preview-canvas-wrap', { position: { x: 5, y: 5 } }).catch(() => {});
// track layer buttons
const before = await S(() => window.__moa.store.getState().project.tracks.map((t) => t.kind).join(','));
await S(async ([a]) => { const { actions } = window.__moa; const [m] = await actions.importMedia([a]); actions.addMediaToTimeline(m, 1, undefined, true); }, [path.join(mediaDir, 'photo.png')]);
const mid = await S(() => window.__moa.store.getState().project.tracks.map((t) => t.kind).join(','));
const btns = await win.$$('.layer-btns button[title="한 층 아래로"]');
if (btns.length) await btns[0].click();
const after = await S(() => window.__moa.store.getState().project.tracks.map((t) => t.kind).join(','));
console.log('layers:', before, '|', mid, '| after ▼ on top track:', after);
await win.screenshot({ path: path.join(outDir, 'ui-timeline.png') });
await app.close();
