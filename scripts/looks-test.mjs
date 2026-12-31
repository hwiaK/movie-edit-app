// Text looks, stickers, effects, transitions and fonts: every one draws something, looks can be tried on and put on all
// captions, nothing of an old look stays behind, and an exported frame equals the preview.
// usage: node scripts/looks-test.mjs [mediaDir] [outDir]   (writes contact sheets for a visual check)
import { _electron as electron } from 'playwright';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
const ffmpeg = createRequire(import.meta.url)('ffmpeg-static');
const [mediaDir = '/tmp/moa-test', out = '/tmp/moa-looks'] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const app = await electron.launch({ args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', '.'], env: { ...process.env, MOA_USER_DATA: '/tmp/moa-looks-' + Date.now() } });
const win = await app.firstWindow();
win.setDefaultTimeout(8000);
await win.setViewportSize({ width: 1440, height: 1100 });
let fails = 0;
const ok = (n, c, x = '') => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'} ${n} ${x}`); };
win.on('pageerror', (e) => { fails++; console.log('[pageerror]', e.message); });
win.on('console', (m) => { if (m.type() === 'error') console.log('[console]', m.text()); });
await win.waitForSelector('.home');
await win.click('.big-create');
await win.waitForSelector('.editor');
const S = (fn, arg) => win.evaluate(fn, arg);
const tab = (t) => S((x) => window.__moa.store.getState().setLeftTab(x), t);
const sel = () => S(() => { const s = window.__moa.store.getState(); for (const t of s.project.tracks) for (const c of t.clips) if (c.id === s.selectedId) return c; });
const texts = () => S(() => window.__moa.store.getState().project.tracks.flatMap((t) => t.clips).filter((c) => c.text));
await S(async (f) => { const { actions } = window.__moa; const [m] = await actions.importMedia([f]); actions.addMediaToTimeline(m, 0); window.__moa.store.getState().setTime(1); }, path.join(mediaDir, 'clip1.mp4'));

// ---- trying looks on
await tab('text');
await win.click('.group-chips button:has-text("빛나는")');
await win.click('[data-look="glow-love"]');
let c = await sel();
ok('new text with the look', c?.text?.glow && c.text.deco?.kind === 'hearts' && c.text.italic);
await win.click('.group-chips button:has-text("예능")');
await win.click('[data-look="show-yellow"]');
c = await sel();
ok('second look changes the same text', (await texts()).length === 1 && c.text.stroke2 && c.text.color === '#ffe500');
ok('old look is gone', !c.text.glow && !c.text.deco && !c.text.italic);
await S(() => { const { actions, store } = window.__moa; for (const [t, s] of [[2, '하나'], [5, '둘']]) { store.getState().setTime(t); actions.addText('caption', s, true); } store.getState().update((p) => { for (const t of p.tracks) for (const c of t.clips) if (c.text?.isCaption) c.text.size = 47; }); store.getState().select(null); });
await win.click('.wide-btn:has-text("모든 자막에 입히기")');
const caps = (await texts()).filter((x) => x.text.isCaption);
ok('look on all captions, words, size and place stay', caps.length === 2 && caps.every((x) => x.text.stroke2 && x.text.size === 47 && Math.abs(x.transform.y - 0.84) < 1e-6) && caps[0].text.content !== caps[1].text.content);

// ---- a picked look is exactly that look, whatever the text looked like before (box looks used to leave their box and colour)
const mix = await S(() => {
  const { actions, store } = window.__moa, st = store.getState;
  const ids = window.__looks().map(([id]) => id), bad = [];
  const cur = () => { const s = st(); for (const t of s.project.tracks) for (const c of t.clips) if (c.id === s.selectedId) return c; };
  // key order does not matter; size is checked apart because most looks keep the text's own
  const look = () => { const { content, size, ...r } = cur().text; return JSON.stringify(Object.entries(r).sort()); };
  const drop = () => { const id = st().selectedId; st().update((p) => { for (const t of p.tracks) t.clips = t.clips.filter((c) => c.id !== id); }); };
  const fresh = {};
  for (const id of ids) { actions.addText(id, '가'); fresh[id] = { look: look(), size: cur().text.size }; drop(); }
  const basic = ids.slice(0, 10);
  actions.addText('plain', '가');
  for (const a of ids) for (const b of ids) {
    actions.applyTextPreset(a); actions.applyTextPreset(b);
    if (look() !== fresh[b].look || (basic.includes(b) && cur().text.size !== fresh[b].size)) bad.push(a + '>' + b);
  }
  drop();
  return { n: ids.length ** 2, bad };
});
ok('any look after any other look', mix.n > 7000 && !mix.bad.length, `${mix.n} pairs, ${mix.bad.length} wrong ${mix.bad.slice(0, 6).join()}`);
await win.click('.group-chips button:text-is("기본")');
await S(() => { window.__moa.store.getState().setTime(0); window.__moa.actions.addText('plain', '스타일 바꾸기'); });
for (const id of ['box', 'neon', 'mint', 'serif', 'pinkbox', 'plain']) {
  await win.click(`[data-look="${id}"]`);
  await win.waitForTimeout(500);
  await win.locator('.preview-canvas-wrap').screenshot({ path: path.join(out, `switch-${id}.png`) });
}
c = await sel();
ok('clicking through box looks ends without a box', c.text.bgOpacity === 0 && c.text.color === '#ffffff' && c.text.size === 72);
await win.click('[data-look="box"]');
await win.click('.wide-btn:has-text("모든 자막에 입히기")');
ok('basic look on all captions keeps their size', (await texts()).filter((x) => x.text.isCaption).every((x) => x.text.size === 47 && x.text.bgOpacity === 0.65));

// ---- each group's tiles have a picture
const tileInk = () => S(() => [...document.querySelectorAll('.left-body .look-canvas')].map((cv) => { const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 20) n++; return n; }));
const groupsOf = () => S(() => [...document.querySelectorAll('.left-body .group-chips button')].map((b) => b.textContent));
const allTiles = async (t) => {
  await tab(t);
  const empty = [];
  let n = 0;
  for (const g of await groupsOf()) {
    await win.click(`.left-body .group-chips button:text-is("${g}")`);
    await win.locator('.left-body .look-canvas').last().scrollIntoViewIfNeeded();
    await win.waitForTimeout(700);
    const ink = await tileInk();
    n += ink.length;
    ink.forEach((v, i) => { if (v < 60) empty.push(g + '#' + i); });
    await win.locator('.left-panel').screenshot({ path: path.join(out, `tiles-${t}-${g.replace(/[ ·]/g, '')}.png`) });
  }
  return { n, empty };
};
for (const t of ['text', 'effect']) { const r = await allTiles(t); ok(`${t} tiles drawn`, r.n > 40 && !r.empty.length, `${r.n} ${r.empty.join()}`); }

// ---- stickers
await tab('sticker');
await win.fill('.sticker-search', '강아지');
ok('sticker search', (await win.locator('.sticker-item').count()) >= 1);
await win.selectOption('.loop-pick select', 'bob');
await S(() => window.__moa.store.getState().setTime(0));
await win.click('.sticker-item >> nth=0');
c = await sel();
ok('sticker with movement', c.sticker?.value.startsWith('3d-') && c.loop?.type === 'bob');
const broken = await S(async () => { const stickers = window.__moaStickers(); const bad = []; for (const s of stickers) { const i = new Image(); i.src = s.url; try { await i.decode(); } catch { bad.push(s.id); } } return { n: stickers.length, bad }; });
ok('every sticker picture opens', broken.n > 350 && !broken.bad.length, JSON.stringify(broken).slice(0, 200));
for (const g of ['예능 글자', '하트', '손그림', '말풍선', '띠·이름표', '표정']) { await win.fill('.sticker-search', ''); await win.click(`.left-body .group-chips button:text-is("${g}")`); await win.waitForTimeout(700); await win.locator('.left-panel').screenshot({ path: path.join(out, `stickers-${g.replace(/[ ·]/g, '')}.png`) }); }

// ---- inspector
await S(() => { const s = window.__moa.store.getState(); const c = s.project.tracks.flatMap((t) => t.clips).find((x) => x.text); s.select(c.id); });
await win.waitForTimeout(200);
for (const b of await win.$$('.inspector button')) if ((await b.textContent()) === '텍스트') { await b.click(); break; }
await win.click('.text-decor label:has-text("번지는 빛")');
await win.selectOption('.text-decor .decor-row:has-text("움직임") select', 'wave');
c = await sel();
ok('inspector: glow and letter wave', c.text.glow && c.text.motion?.type === 'wave');
await win.click('.font-current');
await win.click('.font-pop .group-chips button:has-text("손글씨")');
await win.waitForTimeout(1500);
ok('font filter', (await win.locator('.font-item').count()) >= 12);
await win.screenshot({ path: path.join(out, 'ui-inspector.png') });
await win.keyboard.press('Escape');

// ---- fonts: each bundled family really loads
const fonts = await S(async () => { const bad = []; const fams = [...new Set([...document.fonts].map((f) => f.family + '|' + f.weight))]; await Promise.all([...document.fonts].map((f) => f.load().catch(() => bad.push(f.family)))); return { n: fams.length, bad }; });
ok('fonts load', fonts.n > 150 && !fonts.bad.length, `${fonts.n} ${fonts.bad.join()}`);

// ---- export = preview, with looks, letters, stickers, effects and a new transition together
execFileSync(ffmpeg, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'gradients=s=1280x720:c0=0x354a7a:c1=0xc98a6a:d=1:x0=0:y0=0:x1=1280:y1=720', '-frames:v', '1', path.join(mediaDir, 'look.png')]);
await S(async (dir) => {
  const { actions, store } = window.__moa;
  // still pictures: a video's colours differ a little between the preview and ffmpeg, which is not what this checks
  const ms = await actions.importMedia([dir + '/photo.png', dir + '/look.png']);
  store.getState().update((p) => { p.tracks = p.tracks.filter((t) => t.kind === 'video').slice(0, 1); p.tracks[0].clips = []; });
  store.getState().setTime(0);
  for (const m of ms) actions.addMediaToTimeline(m);
  store.getState().update((p) => { const t = p.tracks[0]; t.clips.forEach((c, i) => { c.duration = 2; c.start = i * 2; }); t.clips[1].transition = { type: 'heart', duration: 1 }; });
  const add = (t, x, y) => { store.getState().setTime(t); };
  add(0); actions.addText('glow-love', '캡컷 느낌 자막');
  store.getState().update((p) => { const c = p.tracks.flatMap((t) => t.clips).find((c) => c.text); c.duration = 4; c.transform.y = 0.75; c.text.motion = { type: 'wave', speed: 1 }; c.animIn = { type: 'letters-pop', duration: 1 }; });
  add(0); actions.addSticker('svg', '3d-1f436', 'swing');
  add(0); actions.addEffect('hearts-float');
  store.getState().update((p) => { for (const t of p.tracks) for (const c of t.clips) { if (c.sticker) { c.duration = 4; c.transform.y = 0.3; } if (c.effect) c.duration = 4; } });
  store.getState().select(null);
}, mediaDir);
const times = [0.5, 1.4, 2.3, 3.2];
const shots = [];
for (const t of times) {
  await S((x) => window.__moa.store.getState().setTime(x), t);
  await win.waitForTimeout(900);
  const d = await S(() => { const cv = document.querySelector('.preview-canvas-wrap canvas'); const o = document.createElement('canvas'); o.width = 480; o.height = 270; o.getContext('2d').drawImage(cv, 0, 0, 480, 270); return o.toDataURL('image/png').split(',')[1]; });
  shots.push(Buffer.from(d, 'base64'));
  fs.writeFileSync(path.join(out, `preview-${t}.png`), shots.at(-1));
}
const mp4 = path.join(out, 'export.mp4');
fs.rmSync(mp4, { force: true });
await S(async (p) => { const { store } = window.__moa; await window.__moaExport(store.getState().project, { outPath: p, width: 960, height: 540, fps: 30, quality: 'high' }, () => {}).promise; }, mp4);
const raw = (...a) => execFileSync(ffmpeg, ['-v', 'error', ...a, '-vf', 'scale=480:270', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1e8 });
for (const [i, t] of times.entries()) {
  const a = raw('-i', path.join(out, `preview-${t}.png`)), b = raw('-ss', String(t), '-i', mp4, '-frames:v', '1');
  let s = 0; for (let k = 0; k < a.length; k++) s += Math.abs(a[k] - b[k]);
  execFileSync(ffmpeg, ['-v', 'error', '-y', '-ss', String(t), '-i', mp4, '-frames:v', '1', path.join(out, `export-${t}.png`)]);
  ok(`export = preview at ${t}s`, s / a.length < 4, (s / a.length).toFixed(2));
}
await app.close();
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
