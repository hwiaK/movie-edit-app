// A .moa from the auto-edit tool in the compound format (moa_export.py since da2b522): opens, pieces point at one
// "원본" compound (video + mic in sync), double-click opens it, export has the mic sound in the right places.
// Usage: node scripts/autoedit-compound-test.mjs <file.moa> <mic.wav> <mic offset s>
import { _electron as electron } from 'playwright';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import ffmpeg from 'ffmpeg-static';
const [moa = '/tmp/cmp/sample.moa', mic = '/tmp/cmp/mic2.wav', micOff = '1'] = process.argv.slice(2);
const outDir = '/tmp/autoedit-cmp';
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
const app = await electron.launch({ args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', '.'], env: { ...process.env, MOA_USER_DATA: outDir + '/userdata' } });
const win = await app.firstWindow();
await win.setViewportSize({ width: 1440, height: 900 });
win.on('pageerror', (e) => console.log('[pageerror]', e.stack));
await win.waitForSelector('.home');
let fails = 0;
const ok = (n, c, x = '') => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'} ${n} ${x}`); };
await app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); }, moa);
await win.click('.open-file-btn');
await win.waitForSelector('.editor', { timeout: 30000 });
await win.waitForFunction(() => !window.__moa.store.getState().busy, null, { timeout: 60000 });
const info = await win.evaluate(() => {
  const p = window.__moa.store.getState().project;
  return {
    tracks: p.tracks.map((t) => `${t.kind}:${t.name}:${t.clips.length}`),
    refs: [...new Set(p.tracks[0].clips.map((c) => c.compound?.ref))],
    defs: Object.values(p.compounds ?? {}).map((d) => d.name + ':' + d.tracks.map((t) => t.kind + '/' + t.name).join(',')),
  };
});
console.log(JSON.stringify(info));
ok('opened: pieces on main + captions', info.tracks[0] === 'video:메인:3' && info.tracks.some((t) => t.startsWith('text:')));
ok('all pieces show one 원본 compound', info.refs.length === 1 && !!info.refs[0] && info.defs.length === 1 && /원본/.test(info.defs[0]), info.defs.join(' '));
await win.evaluate(() => window.__moa.store.getState().setTime(1.5));
await win.waitForTimeout(1500);
await win.screenshot({ path: outDir + '/opened.png' });
// export and compare the sound with the mic at the expected places
await win.evaluate(async (o) => {
  const h = window.__moaExport(window.__moa.store.getState().project, { outPath: o, width: 640, height: 360, fps: 30, quality: 'medium' }, () => {});
  await h.promise;
}, outDir + '/out.mp4');
const pieces = await win.evaluate(() => window.__moa.store.getState().project.tracks[0].clips.map((c) => [c.start, c.duration, c.in]));
const rms = (file, ss, t) => {
  const r = spawnSync(ffmpeg, ['-hide_banner', '-ss', String(ss), '-t', String(t), '-i', file, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
  return +(/mean_volume: (-?[\d.]+)/.exec(r)?.[1] ?? -99);
};
const diffs = [];
for (const [s, d, i] of pieces) {
  const a = rms(outDir + '/out.mp4', s + 0.1, d - 0.2);
  const b = rms(mic, i + +micOff + 0.1, d - 0.2);
  diffs.push(a - b);
  console.log(`piece @${s.toFixed(2)}: export ${a} dB, mic ${b} dB`);
}
// a mono mic comes out about 3 dB lower per stereo channel; what matters is the same difference in every piece
const spread = Math.max(...diffs) - Math.min(...diffs);
ok('sound comes from the mic inside the compound, in sync', spread < 1 && Math.abs(diffs[0]) < 4, diffs.map((x) => x.toFixed(1)).join(','));
// double-click opens the 원본
await win.dblclick('.clip.clip-compound >> nth=1');
await win.waitForSelector('.tl-path');
const inside = await win.evaluate(() => window.__moa.store.getState().project.tracks.map((t) => `${t.kind}:${t.name}:${t.clips.length}`));
console.log('inside', JSON.stringify(inside));
ok('double-click opens 원본: video + 음성', inside[0] === 'video:메인:1' && inside.some((t) => t === 'audio:음성:1'));
ok('path bar shows its name', /원본/.test(await win.textContent('.tl-path')));
await win.screenshot({ path: outDir + '/inside.png' });
await win.keyboard.press('Control+BracketLeft');
ok('back', !(await win.isVisible('.tl-path')));
await app.close();
process.exit(fails ? 1 : 0);
