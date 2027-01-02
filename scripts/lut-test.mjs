// LUTs in the filter tab: reading .cube files, tiles, live preview, strength, photos, compound/old clips, export, .moa files.
// usage: xvfb-run -a node scripts/lut-test.mjs   (needs scripts/make-test-media.mjs first)
import { _electron as electron } from 'playwright';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const ffmpeg = createRequire(import.meta.url)('ffmpeg-static');
const out = '/tmp/moa-lut', T = '/tmp/moa-test';
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out + '/pack/sub', { recursive: true });

// ---- LUT files ----
const cube = (n, f, head = '') => {
  let s = `TITLE "t"\n# note\n${head}LUT_3D_SIZE ${n}\n`;
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) s += f(r / (n - 1), g / (n - 1), b / (n - 1)).map((v) => v.toFixed(6)).join(' ') + '\n';
  return s;
};
const film = (r, g, b) => [r ** 0.7, 0.1 + 0.8 * g, 0.9 * b * b + 0.1 * r]; // uneven on purpose
const steep = (...c) => c.map((v) => Math.min(1, Math.max(0, (v - 0.4) * 5)));
fs.writeFileSync(out + '/pack/film.cube', '\uFEFF' + cube(33, film).replace(/\n/g, '\r\n'));
fs.writeFileSync(out + '/pack/sub/swap.CUBE', cube(9, (r, g, b) => [b, g, r]));
fs.writeFileSync(out + '/pack/sub/negative.cube', 'LUT_1D_SIZE 3\n1 1 1\n0.5 0.5 0.5\n0 0 0\n');
fs.writeFileSync(out + '/pack/sub/range.cube', cube(17, (r, g, b) => [r, g, b], 'LUT_3D_INPUT_RANGE 0.0 2.0\n')); // halves every colour
fs.writeFileSync(out + '/pack/broken.cube', 'LUT_3D_SIZE 33\n0 0 0\n');
fs.writeFileSync(out + '/pack/readme.txt', 'hi');
fs.writeFileSync(out + '/steep.cube', cube(33, steep));
// colour bars marked BT.709 like a camera's (unmarked files are read differently by Chrome and ffmpeg, LUT or not)
execFileSync(ffmpeg, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'smptebars=s=1280x720:r=30:d=6', '-vf', 'scale=out_color_matrix=bt709,format=yuv420p,setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709', '-c:v', 'libx264', '-crf', '12', out + '/bars.mp4']);
// 10-bit ramp between 40% and 60% grey
execFileSync(ffmpeg, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=black:s=1280x720:r=30:d=1,format=gray16le,geq=lum=65535*(0.4+0.2*X/W)', '-pix_fmt', 'yuv420p10le', '-c:v', 'libx264', '-crf', '4', out + '/ramp.mp4']);

const app = await electron.launch({
  args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', '.'],
  env: { ...process.env, MOA_USER_DATA: out + '/data' },
});
const win = await app.firstWindow();
await win.setViewportSize({ width: 1440, height: 900 });
win.on('pageerror', (e) => { fails++; console.log('[pageerror]', e.message); });
win.on('dialog', (d) => d.accept());
let fails = 0;
const ok = (n, c, x = '') => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'} ${n} ${typeof x === 'string' ? x : JSON.stringify(x)}`); };
const open = (...files) => app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: f }); }, files);
const near = (a, b, d) => a.every((v, i) => Math.abs(v - b[i]) <= d);
const wait = (ms) => win.waitForTimeout(ms);
/** colours of the preview on a grid of points */
const shot = async () => { await wait(350); return win.evaluate(() => {
  const c = document.querySelector('.preview-canvas-wrap canvas'), x = c.getContext('2d'), o = [];
  for (const fy of [0.15, 0.3, 0.45, 0.85]) for (const fx of [0.07, 0.22, 0.36, 0.5, 0.64, 0.78, 0.93]) o.push([...x.getImageData(Math.round(fx * c.width), Math.round(fy * c.height), 1, 1).data].slice(0, 3));
  return o;
}); };
const expectLut = (f, k = 1) => (c) => f(...c.map((v) => v / 255)).map((v, i) => 255 * v * k + c[i] * (1 - k));
const off = (a, b) => Math.max(...a.map((c, i) => Math.max(...c.map((v, j) => Math.abs(v - b[i][j])))));
const tile = (name) => win.click(`.lut-grid button[title="${name}"]`);

await win.waitForSelector('.home');
await win.click('.big-create');
await win.waitForSelector('.editor');
await win.evaluate(async ([T, out]) => {
  window.S = () => window.__moa.store.getState();
  window.mainOf = () => S().project.tracks.find((t) => t.kind === 'video').clips;
  const { actions } = window.__moa;
  window.M = await actions.importMedia([out + '/bars.mp4', T + '/photo.png', T + '/green.mp4']);
  for (const m of M) actions.addMediaToTimeline(m, 999);
  S().select(mainOf()[0].id); S().setTime(1); S().setLeftTab('filter');
}, [T, out]);

// ---- getting LUTs in ----
await open(out + '/pack');
await win.click('.lut-add');
await win.waitForSelector('.lut-grid');
const names = await win.$$eval('.lut-grid small', (e) => e.map((x) => x.textContent));
ok('a folder of LUTs comes in, sub-folders too', ['film', 'swap', 'negative', 'range'].every((n) => names.includes(n)) && names.length === 5, names);
const toast = await win.evaluate(() => document.querySelector('.toast')?.textContent ?? '');
ok('a broken file is named', /broken\.cube/.test(toast), toast);
await open(out + '/pack/film.cube');
const plain = await shot();
await win.click('.lut-add');
await wait(400);
ok('the same file again makes no second entry', (await win.$$('.lut-grid button')).length === 5);
ok('one LUT taken in goes straight on the selected clip', (await win.evaluate(() => mainOf()[0].filter.lut?.name)) === 'film');

await win.evaluate((f) => window.__moa.actions.importMedia([f]), out + '/pack/sub/swap.CUBE');
ok('a .cube dropped with media goes to the LUTs, not the media list', (await win.evaluate(() => S().project.media.length)) === 3 && /LUT를 넣었어요: swap/.test(await win.evaluate(() => document.querySelector('.toast')?.textContent ?? '')));

// ---- live colours ----
const filmed = await shot();
ok('the preview shows exactly the LUT\'s colours', off(filmed, plain.map(expectLut(film))) <= 4, off(filmed, plain.map(expectLut(film))));
ok('no copy of the video is made', (await win.evaluate(() => S().project.media.length)) === 3);
await win.click('.ins-tabs >> text=필터·조정').catch(() => win.click('text=필터·조정'));
await win.evaluate(() => S().update((p) => { p.tracks.find((t) => t.kind === 'video').clips[0].filter.lut.strength = 0.5; }));
ok('half strength is half way', off(await shot(), plain.map(expectLut(film, 0.5))) <= 4);
ok('the strength slider is there', /LUT 세기/.test(await win.textContent('.lut-box')));
await tile('negative');
ok('another LUT keeps the strength; 1D LUT works', off(await shot(), plain.map(expectLut((...c) => c.map((v) => 1 - v), 0.5))) <= 4 && (await win.evaluate(() => mainOf()[0].filter.lut.strength)) === 0.5);
await win.evaluate(() => S().update((p) => { p.tracks.find((t) => t.kind === 'video').clips[0].filter.lut.strength = 1; }));
await tile('range');
ok('a LUT for another input range', off(await shot(), plain.map(expectLut((...c) => c.map((v) => v / 2)))) <= 4);
await win.click('.lut-grid button >> nth=0');
ok('"없음" brings the original back', off(await shot(), plain) <= 1);
await tile('film');
await wait(600);
const pics = await win.$$eval('.lut-pic', (e) => e.map((c) => [...c.getContext('2d').getImageData(c.width * 0.2, c.height * 0.3, 1, 1).data].join()));
ok('every tile shows its own colours', new Set(pics).size === 4, pics);
await win.screenshot({ path: out + '/panel.png' });

// ---- every clip, photos, green screen ----
await win.click('text=이 LUT를 모든 클립에 적용');
ok('one press puts it on every clip', await win.evaluate(() => mainOf().every((c) => c.filter.lut?.name === 'film')));
await win.evaluate(() => { const c = mainOf()[1]; S().select(c.id); window.__moa.actions.applyLutFilter(null); S().setTime(c.start + 0.5); });
const photo = await shot();
await tile('film');
const photoF = await shot();
ok('photos take a LUT too', off(photoF, photo.map((c, i) => (i % 7 % 6 ? expectLut(film)(c) : c))) <= 4); // the outer columns are beside the photo
await win.evaluate(() => {
  const c = mainOf()[2];
  S().update((p) => { const x = p.tracks.find((t) => t.kind === 'video').clips[2]; x.chroma = { color: '#00b140', similarity: 0.3, smooth: 0.1 }; p.background = '#ffffff'; });
  S().select(c.id); S().setTime(c.start + 1);
});
await tile('swap');
const keyed = await shot();
ok('with a green screen: background gone, subject in the LUT\'s colours', near(keyed[0], [255, 255, 255], 2) && near(keyed[17], [0, 0, 254], 14), [keyed[0], keyed[17]]);

// ---- export ----
const total = await win.evaluate(() => mainOf().map((c) => [c.start, c.duration]));
const exportTo = (f) => win.evaluate((f) => window.__moaExport(S().project, { outPath: f, width: 1280, height: 720, fps: 10, quality: 'high' }, () => {}).promise.then(() => 'ok', (e) => e.message), f);
await win.evaluate(() => S().update((p) => { const c = p.tracks.find((t) => t.kind === 'video').clips; c[0].filter.lut.strength = 0.6; }));
const frame = (f, t) => {
  const b = execFileSync(ffmpeg, ['-v', 'error', '-ss', String(t), '-i', f, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1e8 }), o = [];
  for (const fy of [0.15, 0.3, 0.45, 0.85]) for (const fx of [0.07, 0.22, 0.36, 0.5, 0.64, 0.78, 0.93]) { const i = (Math.round(fy * 720) * 1280 + Math.round(fx * 1280)) * 3; o.push([b[i], b[i + 1], b[i + 2]]); }
  return o;
};
ok('export', (await exportTo(out + '/a.mp4')) === 'ok');
for (const [i, what] of ['video (LUT by ffmpeg, 60%)', 'photo', 'green screen'].entries()) {
  const t = total[i][0] + 1;
  await win.evaluate((t) => S().setTime(t), t);
  const a = await shot(), b = frame(out + '/a.mp4', t);
  const worst = a.map((c, k) => [off([c], [b[k]]), c, b[k]]).sort((x, y) => y[0] - x[0])[0];
  ok(`the exported file matches the preview: ${what}`, off(a, b) <= 14, worst); // these bars are up to 8 apart without a LUT too (video compression); the LUT stretches that
}

// ---- 10-bit camera footage keeps its fine steps ----
await win.evaluate(async (out) => {
  const { actions } = window.__moa;
  S().update((p) => { for (const t of p.tracks) t.clips = []; });
  const [m] = await actions.importMedia([out + '/ramp.mp4']);
  actions.addMediaToTimeline(m, 0);
  S().select(mainOf()[0].id);
  const r = await window.moa.lutAdd([out + '/steep.cube']);
  await actions.applyLutFilter(r.added[0]);
}, out);
ok('export 10-bit', (await exportTo(out + '/ramp-out.mp4')) === 'ok');
{
  const b = execFileSync(ffmpeg, ['-v', 'error', '-i', out + '/ramp-out.mp4', '-frames:v', '1', '-vf', 'crop=1280:2:0:360', '-f', 'rawvideo', '-pix_fmt', 'gray', '-']);
  const levels = new Set(b.subarray(0, 1280)).size;
  ok('a 10-bit sky stays smooth (an 8-bit copy would leave about 50 steps)', levels > 120, levels);
}

// ---- a clip from an older version (recoloured copy) ----
const old = await win.evaluate(async () => {
  const { actions } = window.__moa, l = (await window.moa.lutList()).find((x) => x.name === 'swap');
  await actions.applyLutFilter(null);
  const before = mainOf()[0].mediaId;
  await actions.setLut(mainOf()[0].id, l, 0.75);
  const was = !!mainOf()[0].lut && mainOf()[0].mediaId !== before;
  await actions.applyLutFilter(l);
  const c = mainOf()[0];
  return { was, back: c.mediaId === before && !c.lut, lut: c.filter.lut };
});
ok('an old LUT clip changes over to the live LUT on its original video', old.was && old.back && old.lut?.strength === 0.75, old);

// ---- project file on another computer; LUT taken off the list ----
await app.evaluate(({ dialog }, f) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: f }); }, out + '/trip.moa');
await tile('swap');
const id = old.lut.id, file = `${out}/data/luts/${id}.cube`;
await win.evaluate((id) => window.moa.lutRemove(id), id);
ok('taking a LUT off the list leaves clips that use it alone', fs.existsSync(file) && !(await win.evaluate(() => window.moa.lutList())).some((l) => l.id === id));
await win.click('.save-file-btn');
await win.click('.ctx-menu >> text=프로젝트 파일로 저장');
await wait(800);
fs.rmSync(file);
const again = await exportTo(out + '/b.mp4');
ok('(table still in memory: export works)', again === 'ok', again);
await win.reload();
await win.waitForSelector('.home');
await win.evaluate(() => { window.S = () => window.__moa.store.getState(); window.mainOf = () => S().project.tracks.find((t) => t.kind === 'video').clips; });
const saved = JSON.parse(fs.readFileSync(out + '/trip.moa', 'utf8'));
// without the LUT inside: an export must say what is missing, not come out in the wrong colours
fs.writeFileSync(out + '/bare.moa', JSON.stringify({ ...saved, luts: undefined }));
await win.evaluate(async (p) => { const j = JSON.parse(p); j.id = 'p_bare'; S().open(j); }, JSON.stringify({ ...saved, luts: undefined }));
const lost = await exportTo(out + '/c.mp4');
ok('a missing LUT stops the export and is named', /swap/.test(lost), lost);
await open(out + '/trip.moa');
await win.click('.save-file-btn');
await win.click('.ctx-menu >> text=프로젝트 파일 열기');
await wait(1500);
ok('a project file brings its LUTs along', fs.existsSync(file) && (await win.evaluate(() => mainOf()[0].filter.lut?.name && !S().project.luts)), Object.keys(saved));
ok('and exports', (await exportTo(out + '/d.mp4')) === 'ok');

await app.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
