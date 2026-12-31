// Transitions: both videos keep moving, run from a chosen point of the first clip to a chosen point of the second,
// clips without spare video are overlapped (and come back), sound blends. Makes its own media.
import { _electron as electron } from 'playwright';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const ffmpeg = createRequire(import.meta.url)('ffmpeg-static');
const D = '/tmp/moa-tr/';
fs.mkdirSync(D, { recursive: true });
// the colour tells the time: a gets redder, b bluer (40 steps a second)
const make = (name, r, b, hz) => fs.existsSync(D + name) || execFileSync(ffmpeg, ['-v', 'error', '-y', '-f', 'lavfi', '-i', `nullsrc=s=320x180:r=30:d=6,format=gbrp,geq=r='${r}':g=0:b='${b}'`, '-f', 'lavfi', '-i', `sine=f=${hz}:r=48000:d=6`, '-c:v', 'libx264', '-crf', '8', '-pix_fmt', 'yuv444p', '-c:a', 'aac', D + name]);
make('a.mp4', '10+T*40', '0', 440); make('b.mp4', '0', '10+T*40', 660);
const app = await electron.launch({ args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '.'], env: { ...process.env, MOA_USER_DATA: '/tmp/moa-tr-' + Date.now() } });
const win = await app.firstWindow();
let fails = 0;
const ok = (nm, c, x = '') => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'} ${nm} ${x}`); };
win.on('pageerror', (e) => ok('no page error', false, e.message));
await win.setViewportSize({ width: 1440, height: 900 });
await win.waitForSelector('.home'); await win.click('.big-create'); await win.waitForSelector('.editor');
/** a then b on the main track; cut = keep only the middle [1.5, 4.5) of both */
const setup = (cut = false) => win.evaluate(async ([D, cut]) => {
  const { actions, store } = window.__moa, s = store.getState;
  window.__m ??= await actions.importMedia([D + 'a.mp4', D + 'b.mp4']);
  s().update((p) => { p.width = 320; p.height = 180; p.tracks = p.tracks.filter((t) => t.kind === 'video').slice(0, 1); p.tracks[0].clips = []; });
  actions.addMediaToTimeline(window.__m[0], 0); actions.addMediaToTimeline(window.__m[1], 6);
  if (cut) s().update((p) => { p.tracks[0].clips.forEach((c, i) => { c.in = 1.5; c.duration = 3; c.start = i * 3; }); });
  s().select(s().project.tracks.find((t) => t.kind === 'video').clips[1].id);
}, [D, cut]);
const caption = (t, d, txt) => win.evaluate(([t, d, txt]) => {
  const { actions, store } = window.__moa, s = store.getState, sel = s().selectedId;
  s().setTime(t); actions.addText('caption', txt, true);
  const id = s().selectedId;
  s().update((p) => { for (const tr of p.tracks) for (const c of tr.clips) if (c.id === id) c.duration = d; });
  s().select(sel);
}, [t, d, txt]);
const apply = (type) => win.evaluate((t) => window.__moa.actions.applyTransition(t), type);
const span = (a, b, h) => win.evaluate(([a, b, h]) => { const s = window.__moa.store.getState(); window.__moa.actions.setTransitionSpan(s.trSel ?? s.selectedId, a, b, h); }, [a, b, h]);
const state = () => win.evaluate(() => {
  const p = window.__moa.store.getState().project, m = p.tracks.find((t) => t.kind === 'video').clips;
  const tr = m[1]?.transition;
  return { main: m.map((c) => `${c.start.toFixed(2)}+${c.duration.toFixed(2)}@${c.in.toFixed(2)}`).join(' '), caps: p.tracks.flatMap((t) => t.clips).filter((c) => c.text).map((c) => `${c.start.toFixed(2)}+${c.duration.toFixed(2)}`).join(' '), pre: tr?.before, dur: tr?.duration, cut: m[1]?.start };
});
/** exports and returns [red at the left edge, blue at the right edge] of every frame, plus the loudness per 0.1 s */
let n = 0;
const render = async () => {
  const out = `${D}out${n++}.mp4`;
  await win.evaluate((outPath) => window.__moaExport(window.__moa.store.getState().project, { outPath, width: 320, height: 180, fps: 30, quality: 'high' }, () => {}).promise, out);
  const raw = execFileSync(ffmpeg, ['-v', 'error', '-i', out, '-vf', 'format=rgb24', '-f', 'rawvideo', '-'], { maxBuffer: 1e9 });
  const F = 320 * 180 * 3, px = [];
  for (let i = 0; (i + 1) * F <= raw.length; i++) { const row = i * F + 90 * 320 * 3; px.push([raw[row + 3 * 3], raw[row + 316 * 3 + 2]]); }
  const pcm = execFileSync(ffmpeg, ['-v', 'error', '-i', out, '-ac', '1', '-ar', '48000', '-f', 's16le', '-'], { maxBuffer: 1e9 });
  const loud = [];
  for (let i = 0; (i + 4800) * 2 <= pcm.length; i += 4800) { let q = 0; for (let j = 0; j < 4800; j++) q += pcm.readInt16LE((i + j) * 2) ** 2; loud.push(Math.sqrt(q / 4800)); }
  return { px, loud };
};
/** 'cover': the left edge shows a until the end of the transition, the right edge b soon after its start */
const moving = (r, from, to) => {
  const f0 = Math.round(from * 30), f1 = Math.round(to * 30), len = f1 - f0;
  const reds = r.px.slice(f0, f0 + Math.floor(len * 0.8)).map((x) => x[0]), blues = r.px.slice(f0 + Math.ceil(len * 0.3), f1).map((x) => x[1]);
  const steady = (v) => { let still = 0, worst = 0; for (let i = 1; i < v.length; i++) { still = v[i] > v[i - 1] ? 0 : still + 1; worst = Math.max(worst, still); } return worst <= 2 && v.at(-1) - v[0] > (v.length - 1) * 1.33 * 0.7; };
  return { a: steady(reds), b: steady(blues), info: `a ${reds[0]}→${reds.at(-1)} b ${blues[0]}→${blues.at(-1)} (${len} frames)` };
};
const check = async (nm, from, to) => { const r = await render(), m = moving(r, from, to); ok(`${nm}: first video keeps moving`, m.a, m.info); ok(`${nm}: second video keeps moving`, m.b); return r; };

// 1. whole files, nothing to spare: they are overlapped
await setup(); await caption(1, 1, 'A'); await caption(7, 1, 'B');
await apply('cover-left');
let s = await state();
ok('whole files are overlapped by the transition', s.main === '0.00+5.70@0.00 5.70+5.70@0.30' && Math.abs(s.pre - 0.3) < 1e-6 && Math.abs(s.dur - 0.6) < 1e-6, JSON.stringify(s));
ok('captions stay on their picture', s.caps === '1.00+1.00 6.40+1.00', s.caps);
await span(1, 0.5);
s = await state();
ok('starts 1 s before the cut, ends 0.5 s after', s.main === '0.00+5.50@0.00 5.50+5.00@1.00' && s.caps === '1.00+1.00 5.50+1.00', JSON.stringify(s));
let r = await check('whole files', 4.5, 6);
const mid = r.loud.slice(46, 59), base = r.loud[20];
ok('sound goes on through the blend', Math.min(...mid) > base * 0.6 && Math.max(...mid) < base * 1.5, mid.map((x) => (x / base).toFixed(2)).join(' '));

// the preview plays both
await win.evaluate(() => { const s = window.__moa.store.getState(); s.setTime(4.2); s.setPlaying(true); });
const seen = [];
for (let i = 0; i < 40; i++) {
  seen.push(await win.evaluate(() => { const c = document.querySelector('.preview-canvas-wrap canvas'), d = c.getContext('2d'); return [window.__moa.store.getState().time, d.getImageData(3, c.height / 2, 1, 1).data[0]]; }));
  await win.waitForTimeout(40);
}
await win.evaluate(() => window.__moa.store.getState().setPlaying(false));
const inTr = seen.filter(([t]) => t > 4.6 && t < 5.7).map((x) => x[1]);
ok('preview: first video keeps moving', new Set(inTr).size > inTr.length * 0.5 && inTr.at(-1) - inTr[0] > 20, inTr.join(' '));

// 2. dragging the ends on the timeline
await win.evaluate(() => window.__moa.store.getState().requestFit());
await win.click('button[title^="전체 보기"]');
await win.waitForTimeout(200);
const zoom = await win.evaluate(() => window.__moa.store.getState().zoom);
const drag = async (sel, dt, shot) => {
  const b = await win.locator(sel).boundingBox(), x = b.x + b.width / 2, y = b.y + 8;
  await win.mouse.move(x, y); await win.mouse.down(); await win.mouse.move(x + (dt * zoom) / 2, y); await win.mouse.move(x + dt * zoom, y);
  await win.waitForTimeout(300);
  if (shot) await win.screenshot({ path: shot });
  await win.mouse.up(); await win.waitForTimeout(150);
};
await drag('.tr-end.l', -1, D + 'drag.png');
s = await state();
ok('left end dragged 1 s earlier', Math.abs(s.pre - 2) < 0.06 && Math.abs(s.dur - s.pre - 0.5) < 0.04, JSON.stringify(s));
await drag('.tr-end.r', 0.7);
s = await state();
ok('right end dragged 0.7 s later', Math.abs(s.dur - s.pre - 1.2) < 0.06 && Math.abs(s.pre - 2) < 0.06, JSON.stringify(s));
await win.screenshot({ path: D + 'editor.png' });
await drag('.tr-end.l', -30);
s = await state();
ok('never longer than the clips', s.main.split(' ').every((x) => +x.split('+')[1].split('@')[0] >= 0.1) && s.dur <= 6, JSON.stringify(s));

// 3. taking it away, undo, deleting a neighbour
await apply(null);
s = await state();
ok('no transition: both clips are whole again', s.main === '0.00+6.00@0.00 6.00+6.00@0.00' && s.caps === '1.00+1.00 7.00+1.00', JSON.stringify(s));
await apply('fade');
await win.evaluate(() => { const st = window.__moa.store.getState(); st.select(st.project.tracks.find((t) => t.kind === 'video').clips[1].id); window.__moa.actions.deleteSelected(); });
s = await state();
ok('second clip deleted: the first is whole again', s.main === '0.00+6.00@0.00', s.main);
await setup(); await apply('fade');
await win.evaluate(() => { const st = window.__moa.store.getState(); st.select(st.project.tracks[0].clips[0].id); window.__moa.actions.deleteSelected(); });
s = await state();
ok('first clip deleted: the second is whole again', s.main === '0.00+6.00@0.00', s.main);

// 4. cut clips have video to spare: nothing moves
await setup(true); await apply('cover-left'); await span(0.8, 0.8);
s = await state();
ok('cut clips keep their place', s.main === '0.00+3.00@1.50 3.00+3.00@1.50', s.main);
r = await check('cut clips', 2.2, 3.8);
ok('the first second-clip frame is from before its cut', r.px[Math.round(2.75 * 30)][1] > 50 && r.px[Math.round(2.75 * 30)][1] < 66, String(r.px[Math.round(2.75 * 30)]));

// 5. compound clips on either side
for (const which of [0, 1]) for (const cut of [false, true]) {
  await setup(cut);
  await win.evaluate((i) => { const st = window.__moa.store.getState(); st.select(st.project.tracks[0].clips[i].id); }, which);
  await win.keyboard.press('Alt+KeyG');
  const got = await win.evaluate((i) => { const st = window.__moa.store.getState(), m = st.project.tracks.find((t) => t.kind === 'video').clips; st.select(m[1].id); return !!m[i].compound; }, which);
  if (!got) { ok('compound made', false); continue; }
  await apply('cover-left'); await span(0.5, 0.5);
  s = await state();
  await check(`compound ${which ? 'second' : 'first'}${cut ? ' (cut)' : ''}`, s.cut - 0.5, s.cut + 0.5);
}

// 6. a transition from an older project keeps its timing until it is changed, and says that it stands still
await setup();
await win.evaluate(() => { const st = window.__moa.store.getState(); st.update((p) => { p.tracks[0].clips[1].transition = { type: 'cover-left', duration: 0.6 }; }); });
s = await state();
ok('older transition: timing kept', s.main === '0.00+6.00@0.00 6.00+6.00@0.00');
await win.locator('.tr-hit').click();
await win.click('button:has-text("멈춤 없애기")');
s = await state();
ok('older transition: standing still fixed with one press', s.main === '0.00+5.70@0.00 5.70+5.70@0.30', s.main);
await win.screenshot({ path: D + 'inspector.png' });

// 7. the transition is a thing of its own: dropped on a cut, selected, coloured, deleted
await setup(true);
await win.evaluate(() => { const st = window.__moa.store.getState(); st.select(null); st.setLeftTab('transition'); });
const row = await win.locator('.main-row').boundingBox(), z = await win.evaluate(() => window.__moa.store.getState().zoom);
await win.locator('.tr-item:has-text("검정 페이드")').dragTo(win.locator('.main-row'), { targetPosition: { x: 150 + 2.6 * z, y: row.height / 2 } });
const tr = () => win.evaluate(() => { const st = window.__moa.store.getState(), c = st.project.tracks.find((t) => t.kind === 'video').clips; return { t: c[1]?.transition, sel: st.trSel === c[1]?.id, clip: st.selectedId, n: c.length }; });
let q = await tr();
ok('dropped between two clips', q.t?.type === 'dip-black' && Math.abs(q.t.before * 2 - q.t.duration) < 1e-6, JSON.stringify(q));
ok('the transition itself is selected, no clip', q.sel && q.clip === null && await win.locator('.insp-transition').count() === 1);
await win.screenshot({ path: D + 'block.png' });
await win.evaluate(() => { const st = window.__moa.store.getState(); st.update((p) => { p.tracks[0].clips[1].transition.color = '#00ff00'; }); st.setTime(3); });
await win.waitForTimeout(500);
const green = await win.evaluate(() => { const c = document.querySelector('.preview-canvas-wrap canvas'); return [...c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data]; });
ok('fades through the chosen colour', green[1] > 230 && green[0] < 40, String(green));
await win.click('.insp-transition button:has-text("일정하게")');
q = await tr();
ok('movement set in the panel', q.t.ease === 'linear');
await win.locator('.tr-hit').click();
await win.keyboard.press('Backspace');
q = await tr();
ok('⌫ takes away only the transition', !q.t && q.n === 2, JSON.stringify(q));
await win.evaluate(() => { const st = window.__moa.store.getState(); st.select(st.project.tracks[0].clips[0].id); });
await win.click('.tr-item:has-text("디졸브")');
q = await tr();
ok('first clip selected: goes to the cut after it', q.t?.type === 'fade', JSON.stringify(q));
await app.close();
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
