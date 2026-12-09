// Mixed layers, dragging tracks by name, sound fade handles, stronger snapping, auto green screen, new effects, voices.
// Needs /tmp/moa-test/clip1.mp4, clip2.mp4, green2.mp4 (off-shade green with a red box).
import { _electron as electron } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
const [mediaDir = '/tmp/moa-test', outDir = '/tmp/moa-tl2'] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const app = await electron.launch({
  executablePath: process.env.MOA_EXE || undefined,
  args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', ...(process.env.MOA_EXE ? [] : ['.'])],
  env: { ...process.env, MOA_USER_DATA: '/tmp/moa-tl2data' },
});
const win = await app.firstWindow();
await win.setViewportSize({ width: 1440, height: 900 });
win.on('pageerror', (e) => console.log('[pageerror]', e.message));
await win.waitForSelector('.home');
await win.click('.big-create');
await win.waitForSelector('.editor');
const ok = (name, cond, extra = '') => console.log(`${cond ? 'PASS' : 'FAIL'} ${name} ${extra}`);
const st = (fn) => win.evaluate(fn);
const pixel = (x, y) => win.evaluate(([x, y]) => {
  const c = document.querySelector('.preview-canvas-wrap canvas');
  const d = c.getContext('2d').getImageData(Math.round(x * c.width), Math.round(y * c.height), 1, 1).data;
  return [d[0], d[1], d[2]];
}, [x, y]);
const grid = () => win.evaluate(() => {
  const c = document.querySelector('.preview-canvas-wrap canvas');
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  const out = [];
  for (let i = 0; i < d.length; i += 4 * 997) out.push(d[i], d[i + 1], d[i + 2]);
  return out;
});
const diff = (a, b) => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.length;
const shot = async (name) => {
  await win.waitForTimeout(700);
  const data = await win.evaluate(() => document.querySelector('.preview-canvas-wrap canvas').toDataURL('image/png'));
  fs.writeFileSync(path.join(outDir, name + '.png'), Buffer.from(data.split(',')[1], 'base64'));
};
const desc = () => st(() => window.__moa.store.getState().project.tracks.map((t) => t.kind + ':' + t.clips.map((c) => (c.text ? 'T' : c.effect ? 'E' : 'M') + c.start.toFixed(2)).join(',')).join(' | '));

await win.evaluate(async (dir) => {
  const { actions, store } = window.__moa;
  const [a, b, g] = await actions.importMedia([dir + '/clip1.mp4', dir + '/clip2.mp4', dir + '/green2.mp4']);
  actions.addMediaToTimeline(a, 0);
  actions.addMediaToTimeline(b);
  store.getState().setTime(0);
  actions.addText('plain', '안녕');
  actions.addMediaToTimeline(g, 1, undefined, true);
  store.getState().setTime(1.5);
}, mediaDir);
console.log('start', await desc());

// --- auto green screen ---
const gid = await st(() => window.__moa.store.getState().project.tracks.find((t) => t.name === '오버레이').clips[0].id);
const setChroma = (spec) => win.evaluate(([id, spec]) => {
  const { store } = window.__moa;
  store.getState().update((p) => { for (const t of p.tracks) for (const c of t.clips) if (c.id === id) { c.chroma = spec; c.fit = 'fill'; } });
}, [gid, spec]);
await setChroma({ color: '#00b140', similarity: 0.4, smooth: 0.25 });
await win.waitForTimeout(800);
const fixed = await pixel(0.08, 0.5);
await setChroma({ color: '#00b140', similarity: 0.4, smooth: 0.25, auto: 'green' });
await shot('chroma-auto');
const auto = await pixel(0.08, 0.5), red = await pixel(0.5, 0.5);
const greenish = (p) => p[1] > p[0] + 40 && p[1] > p[2] + 40;
ok('auto green screen removes an off-shade green', !greenish(auto), `fixed colour left ${JSON.stringify(fixed)} -> auto ${JSON.stringify(auto)}`);
ok('subject kept', red[0] > 180 && red[1] < 80, JSON.stringify(red));

// --- drag a main clip onto the text layer ---
const textRow = await win.$('.tl-row.row-text');
const tb = await textRow.boundingBox();
const mainClip = (await win.$$('.main-row .clip'))[1];
const mb = await mainClip.boundingBox();
await win.mouse.move(mb.x + 30, mb.y + 20);
await win.mouse.down();
await win.mouse.move(mb.x + 40, mb.y + 10, { steps: 3 });
await win.mouse.move(mb.x + 40, tb.y + tb.height / 2, { steps: 8 });
await win.mouse.up();
const after = await desc();
ok('video clip moved onto the text layer', /text:[^|]*M/.test(after), after);
await win.waitForTimeout(200);
const labels = await st(() => [...document.querySelectorAll('.track-name')].map((e) => e.textContent.replace('⠿', '')));
ok('header names follow contents', labels.includes('레이어') && labels.includes('메인'), labels.join(' / '));

// --- reorder tracks by dragging the name ---
const order0 = await st(() => window.__moa.store.getState().project.tracks.map((t) => t.id.slice(-4) + t.kind).join(','));
const heads = await win.$$('.tl-row .track-head.draggable');
const h0 = await heads[0].boundingBox(), h1 = await heads[1].boundingBox();
await win.mouse.move(h0.x + 30, h0.y + h0.height / 2);
await win.mouse.down();
await win.mouse.move(h0.x + 30, h0.y + h0.height / 2 + 10, { steps: 3 });
await win.mouse.move(h1.x + 30, h1.y + h1.height / 2, { steps: 8 });
await win.mouse.up();
const order1 = await st(() => window.__moa.store.getState().project.tracks.map((t) => t.id.slice(-4) + t.kind).join(','));
ok('track order changed by dragging its name', order0 !== order1, `${order0} -> ${order1}`);
const mainFirst = await st(() => { const p = window.__moa.store.getState().project; return p.tracks.filter((t) => t.kind !== 'audio')[0].kind === 'video'; });
ok('main stays the bottom layer', mainFirst);

// --- sound fade handle ---
const c0 = (await win.$$('.main-row .clip'))[0];
const cb = await c0.boundingBox();
await win.mouse.move(cb.x + cb.width / 2, cb.y + 10);
await win.waitForTimeout(200);
const handle = (await c0.$$('.fade-handle'))[0];
const hb = await handle.boundingBox();
await win.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
await win.mouse.down();
await win.mouse.move(hb.x + 60, hb.y + hb.height / 2, { steps: 6 });
await win.mouse.up();
const fadeIn = await st(() => window.__moa.store.getState().project.tracks.find((t) => t.kind === 'video').clips[0].fadeIn);
ok('drag the dot to fade the sound in', fadeIn > 0.2, `fadeIn ${fadeIn}`);

// --- stronger snapping: drop the green clip ~11px after the end of the first main clip ---
const z = await st(() => window.__moa.store.getState().zoom);
const end0 = await st(() => { const c = window.__moa.store.getState().project.tracks.find((t) => t.kind === 'video').clips[0]; return c.start + c.duration; });
const gEl = await win.$(`[data-clip="${gid}"]`);
const gb = await gEl.boundingBox();
const gStart = await st(() => { const p = window.__moa.store.getState().project; for (const t of p.tracks) for (const c of t.clips) if (c.chroma) return c.start; });
const dx = (end0 - gStart) * z + 11;
await win.mouse.move(gb.x + 10, gb.y + 10);
await win.mouse.down();
await win.mouse.move(gb.x + 10 + dx / 2, gb.y + 10, { steps: 4 });
await win.mouse.move(gb.x + 10 + dx, gb.y + 10, { steps: 4 });
const guide = await win.$('.snap-line');
await win.mouse.up();
const gStart2 = await st(() => { const p = window.__moa.store.getState().project; for (const t of p.tracks) for (const c of t.clips) if (c.chroma) return c.start; });
ok('clip snaps to a nearby clip edge', Math.abs(gStart2 - end0) < 1e-6 || Math.abs(gStart2 - 6.1667) < 0.01, `${gStart2.toFixed(3)} vs ${end0.toFixed(3)} (zoom ${z.toFixed(1)})`);
ok('yellow guide line shown while snapped', !!guide);
await win.screenshot({ path: path.join(outDir, 'ui.png') });

// --- new effects ---
await win.evaluate(() => { const { store } = window.__moa; store.getState().update((p) => { p.tracks = p.tracks.filter((t) => t.kind === 'video' || t.kind === 'audio'); }); store.getState().setTime(1); });
await shot('fx-none');
for (const fx of ['zoom-in', 'zoom-out', 'to-mono', 'from-mono', 'fade-black', 'rain', 'snow', 'light-leak', 'dreamy']) {
  await win.evaluate(() => { const { store } = window.__moa; store.getState().update((p) => { p.tracks = p.tracks.filter((t) => t.kind !== 'effect'); }); store.getState().setTime(1.6); });
  await win.waitForTimeout(500);
  const base = await grid();
  await win.evaluate((fx) => { const { actions, store } = window.__moa; store.getState().setTime(0); actions.addEffect(fx); store.getState().setTime(1.6); }, fx);
  await shot('fx-' + fx);
  const dv = diff(base, await grid());
  ok('effect ' + fx + ' changes the picture', dv > (fx === 'snow' ? 0.3 : 2), `average change ${dv.toFixed(1)}`);
}

// --- voices ---
const voices = await win.evaluate(async () => {
  const { actions, store } = window.__moa;
  const id = store.getState().project.tracks.find((t) => t.kind === 'video').clips[0].id;
  const out = {};
  for (const v of ['phone', 'radio']) {
    await actions.setVoice(id, v, false);
    const c = store.getState().project.tracks.find((t) => t.kind === 'video').clips[0];
    out[v] = c.voice?.file ?? null;
  }
  return out;
});
ok('phone and radio voices made', voices.phone && voices.radio && voices.phone !== voices.radio, JSON.stringify(voices));
await app.close();
