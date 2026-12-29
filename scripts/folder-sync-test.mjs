// Folder import: recordings lined up with camera videos by sound. Makes its own media (espeak speech, plucked notes),
// with known shifts: a noisy, echoing camera sound against a clean mic, one recording through two videos, a guitar line
// the camera hardly hears, a recorder whose clock runs 0.01 % fast, a video and a recording that fit nothing, an AIFF.
// usage: xvfb-run -a node scripts/folder-sync-test.mjs [screenshot folder]
import { _electron as electron } from 'playwright';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const shots = process.argv[2];
const ffmpeg = createRequire(import.meta.url)('ffmpeg-static');
const ff = (...a) => execFileSync(ffmpeg, ['-v', 'error', '-y', ...a], { stdio: 'inherit' });
const D = '/tmp/moa-foldersync/';
fs.rmSync(D, { recursive: true, force: true });
for (const d of ['tmp', '수업', '긴 녹음', '한 겹/영상', '한 겹/소리', '영상만']) fs.mkdirSync(D + d, { recursive: true });
const X = D + 'tmp/', A = D + '수업/', L = D + '긴 녹음/';
const words = 'guitar string chord finger warm slowly listen again first second third melody rhythm hand picture music simple change practice sound open close light heavy morning'.split(' ');
let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const say = (out, sentences) => {
  const text = Array.from({ length: sentences }, () => Array.from({ length: 4 + Math.floor(rnd() * 7) }, () => words[Math.floor(rnd() * words.length)]).join(' ') + '.').join('\n');
  execFileSync('espeak-ng', ['-v', 'en', '-s', String(135 + Math.floor(rnd() * 30)), '-g', '6', '-w', X + 'say.wav', text]);
  ff('-i', X + 'say.wav', '-ar', '48000', '-ac', '1', out);
};
/** notes plucked at uneven times from `from` on */
const pluck = (out, from, len) => {
  const sr = 48000, x = new Float32Array(sr * len);
  for (let t = from; t < len - 1.5; t += 0.25 + rnd() * 0.6) {
    const hz = 110 * 2 ** (Math.floor(rnd() * 24) / 12), s0 = Math.floor(t * sr);
    for (let i = 0; i < sr * 1.2; i++) x[s0 + i] += 0.25 * Math.exp((-4 * i) / sr) * (Math.sin((2 * Math.PI * hz * i) / sr) + 0.5 * Math.sin((4 * Math.PI * hz * i) / sr));
  }
  fs.writeFileSync(X + 'p.f32', Buffer.from(x.buffer));
  ff('-f', 'f32le', '-ar', '48000', '-ac', '1', '-i', X + 'p.f32', out);
};
/** a camera video whose sound is `src` from `at` on, far away in a noisy room */
const film = (out, src, at, len, pic = 'testsrc2') => ff('-f', 'lavfi', '-i', `${pic}=s=640x360:r=30:d=${len}`, '-ss', String(at), '-t', String(len), '-i', src, '-f', 'lavfi', '-i', `anoisesrc=a=0.012:c=pink:r=48000:d=${len}:seed=3`,
  '-filter_complex', '[1:a]volume=0.3,highpass=f=200,lowpass=f=5000,aecho=0.8:0.7:23|41|67:0.4|0.3|0.2,apad[s];[s][2:a]amix=inputs=2:normalize=0:duration=shortest[a]', '-map', '0:v', '-map', '[a]', '-t', String(len), '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', out);

// 수업: talk with a mic that ran through two videos, and a guitar line of the same recorder
say(X + 'talk.wav', 34);
const talkLen = 100;
ff('-i', X + 'talk.wav', '-af', 'apad', '-t', String(talkLen), X + 't.wav');
fs.renameSync(X + 't.wav', X + 'talk.wav');
pluck(X + 'line.wav', 70, talkLen);
ff('-ss', '3.217', '-i', X + 'talk.wav', '-c:a', 'pcm_s24le', A + '음성 마이크.wav');
ff('-ss', '3.217', '-i', X + 'line.wav', A + '기타 라인.aiff');
film(A + 'B컷.mp4', X + 'talk.wav', 8.5, 30);
film(A + 'A컷.mp4', X + 'talk.wav', 52.04, 44, 'testsrc');
say(X + 'other.wav', 8);
film(A + '다른 날.mp4', X + 'other.wav', 0, 14);
say(A + '엉뚱한 녹음.wav', 12);
fs.writeFileSync(A + '메모.txt', 'x');
// 긴 녹음: recorder started 4.4 s after the camera, clock 0.01 % fast, stopped before the end
say(X + 'long.wav', 250);
ff('-ss', '14.4', '-t', '560', '-i', X + 'long.wav', '-af', 'aresample=384000,asetrate=383962,aresample=48000', L + 'rec.wav');
film(L + 'cam.mp4', X + 'long.wav', 10, 590, 'smptebars');
fs.copyFileSync(A + 'B컷.mp4', D + '한 겹/영상/1.mp4');
fs.copyFileSync(A + '음성 마이크.wav', D + '한 겹/소리/1.wav');
fs.copyFileSync(A + 'B컷.mp4', D + '영상만/1.mp4');
console.log('media ready');

const app = await electron.launch({ args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', '.'], env: { ...process.env, MOA_USER_DATA: '/tmp/moa-fsync-' + Date.now() } });
const win = await app.firstWindow();
await win.setViewportSize({ width: 1440, height: 900 });
win.on('pageerror', (e) => { fails++; console.log('[pageerror]', e.stack); });
let fails = 0;
const ok = (nm, c, x = '') => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'} ${nm} ${x}`); };
const near = (a, b, d) => Math.abs(a - b) <= d;
const choose = (folder) => app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: !f, filePaths: f ? [f] : [] }); }, folder);
const state = () => win.evaluate(() => {
  const s = window.__moa.store.getState(), p = s.project, name = (id) => p.media.find((m) => m.id === id)?.name.normalize('NFC');
  const clip = (c) => ({ s: c.start, d: c.duration, i: c.in, v: c.volume, sp: c.speed, m: name(c.mediaId) });
  return { w: p.width, h: p.height, fps: p.fps, name: p.name, media: p.media.map((m) => m.name), main: p.tracks[0].clips.map((c) => ({ ...clip(c), inner: c.compound && p.compounds[c.compound.ref].tracks.map((t) => ({ t: t.name, clips: t.clips.map(clip) })) })) };
});
const shot = async (n) => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await win.screenshot({ path: `${shots}/${n}.png` }); } };
await win.waitForSelector('.home');
await shot('home');
await choose(null);
await win.click('.folder-start-btn');
await win.waitForTimeout(300);
ok('cancelling the folder window changes nothing', await win.isVisible('.home'));
await choose(A.slice(0, -1));
await win.click('.folder-start-btn');
await win.waitForSelector('.sync-modal', { timeout: 60000 });
await shot('dialog');
const rows = await win.evaluate(() => window.__moa.store.getState().syncPlan.rows.map((r) => ({ v: r.media.name.normalize('NFC'), s: r.sounds.map((x) => ({ a: x.media.name.normalize('NFC'), o: x.offset, t: x.together, sp: x.speed })) })));
console.log(JSON.stringify(rows));
const row = (v) => rows.find((r) => r.v === v);
ok('first video found in the mic', near(row('B컷.mp4').s[0]?.o, 8.5 - 3.217, 0.015), row('B컷.mp4').s[0]?.o);
ok('second video found in the same mic', near(row('A컷.mp4').s[0]?.o, 52.04 - 3.217, 0.015), row('A컷.mp4').s[0]?.o);
ok('guitar line goes to the same place as the mic', row('B컷.mp4').s[1]?.a === '기타 라인.aiff' && row('B컷.mp4').s[1].t && near(row('B컷.mp4').s[1].o, 5.283, 0.015));
ok('video from another day fits nothing', row('다른 날.mp4').s.length === 0);
ok('unrelated recording is reported', /엉뚱한 녹음/.test(await win.textContent('.sync-modal')));
await win.click('.sync-modal .primary');
let s = await state();
ok('project takes the video size', s.w === 640 && s.h === 360 && s.fps === 30 && s.name === '수업', `${s.w}x${s.h} ${s.fps} ${s.name}`);
ok('three videos on the main track without gaps', s.main.length === 3 && s.main.every((c, i) => !i || near(c.s, s.main[i - 1].s + s.main[i - 1].d, 1e-3)));
const B = s.main.find((c) => c.inner?.[0].clips[0].m === 'B컷.mp4');
ok('camera muted, mic and guitar inside', B?.inner[0].clips[0].v === 0 && B.inner.map((t) => t.t).join() === '메인,음성,기타', B?.inner.map((t) => t.t).join());
ok('unmatched video keeps its own sound', s.main.some((c) => c.m === '다른 날.mp4' && c.v === 1));
await win.waitForTimeout(1200);
await shot('timeline');
ok('AIFF gets a playable copy', await win.evaluate(async () => { const m = window.__moa.store.getState().project.media.find((x) => /aiff$/.test(x.name)); const a = new Audio('moa://file/' + encodeURIComponent(m.playPath)); return new Promise((r) => { a.onloadeddata = () => r(a.duration > 90); a.onerror = () => r(false); }); }));
// the picture and the mic run together while playing
await win.evaluate(() => { const st = window.__moa.store.getState(); st.setTime(20); st.setPlaying(true); });
await win.waitForTimeout(2500);
const played = await win.evaluate(async () => {
  const p = window.__moa.store.getState().project, c = p.tracks[0].clips.find((x) => x.compound && x.start <= 20 && x.start + x.duration > 25);
  const mic = p.compounds[c.compound.ref].tracks.find((t) => t.name === '음성').clips[0].in, out = [];
  for (let i = 0; i < 20; i++) {
    const on = window.__moaMediaEls().filter((e) => !e.paused), v = on.find((e) => e.tagName === 'VIDEO'), a = on.filter((e) => e.tagName === 'AUDIO');
    out.push({ n: on.length, off: v ? Math.max(...a.map((x) => Math.abs(x.currentTime - mic - v.currentTime))) : 9 });
    await new Promise((r) => setTimeout(r, 60));
  }
  return out;
});
await win.evaluate(() => window.__moa.store.getState().setPlaying(false));
const offs = played.map((x) => Math.round(x.off * 1000)).sort((x, y) => x - y);
ok('preview plays picture, mic and guitar together', played.every((x) => x.n === 3) && offs[10] <= 50, `off by ${offs[10]} ms (worst ${offs[19]})`);
// pause cutting keeps the guitar playing (the talk is quiet there or not, notes must stay)
const guitarLoss = async () => win.evaluate(async () => {
  const p = window.__moa.store.getState().project;
  const gm = p.media.find((x) => /aiff$/.test(x.name)), db = await window.moa.levels(gm.playPath);
  const A = p.tracks[0].clips.filter((c) => c.compound && p.compounds[c.compound.ref].name.normalize('NFC').includes('A컷'));
  const inner = p.compounds[A[0].compound.ref].tracks.find((t) => t.name === '기타').clips[0];
  let lost = 0, all = 0;
  for (let f = 0; f < db.length; f++) {
    const t = f * 0.02 - inner.in;
    if (db[f] < -40 || t < 0 || t > inner.duration) continue;
    all++;
    if (!A.some((c) => t >= c.in - 0.02 && t <= c.in + c.duration + 0.02)) lost++;
  }
  return { lost, all, pieces: p.tracks[0].clips.length };
});
await win.click('.autocut .tool-btn');
await win.click('.autocut-pop .wide-btn.primary');
await win.waitForFunction(() => /잘랐어요|없어요/.test(window.__moa.store.getState().toast || ''), null, { timeout: 30000 });
const g = await guitarLoss();
ok('pause cutting works on the synced clips and keeps the guitar', g.pieces > 6 && g.all > 500 && g.lost === 0, JSON.stringify(g));
await win.evaluate(() => { const st = window.__moa.store.getState(); st.undo(); st.undo(); });
s = await state();
ok('undo takes the videos off again', s.main.length === 0 && s.media.length === 6, `${s.main.length} ${s.media.length}`);

// media tab button, a long recording with another clock
await choose(L);
const t0 = Date.now();
await win.click('.folder-btn');
await win.waitForSelector('.sync-modal', { timeout: 120000 });
console.log('10 min video + recording:', ((Date.now() - t0) / 1000).toFixed(1), 's');
const long = await win.evaluate(() => window.__moa.store.getState().syncPlan.rows[0].sounds.map((x) => ({ o: x.offset, sp: x.speed, d: x.drift })));
console.log(JSON.stringify(long));
const k = 384000 / 383962;
ok('recorder started later: place right', near(long[0]?.o, -4.4 * k, 0.015), long[0]?.o);
ok('clock difference measured', near(long[0]?.sp, k, 1.5e-5), long[0]?.sp);
const at = (t) => (long[0].o + t * long[0].sp) / k + 4.4 - t; // error at video time t
ok('in sync from start to end', [5, 100, 300, 560].every((t) => Math.abs(at(t)) < 0.015), [5, 100, 300, 560].map((t) => at(t).toFixed(4)).join(' '));
await win.click('.sync-modal .primary');
s = await state();
const cam = s.main[0].inner.find((t) => t.t === '카메라 소리');
ok('camera sound where nothing was recorded', cam?.clips.length === 2 && near(cam.clips[0].d, 4.4, 0.03) && near(cam.clips[1].s, 564.4, 0.05), JSON.stringify(cam?.clips.map((c) => [c.s, c.d])));
// what the export will sound like: mixed mic against the camera's own sound, early and late
const heard = await win.evaluate(async () => {
  const st = window.__moa.store.getState();
  const mix = await window.moa.timelinePcm(590, window.__moaCollectAudio(st.project).filter((x) => /rec\.wav$/.test(x.path)));
  const camM = st.project.media.find((m) => m.name === 'cam.mp4');
  const own = await window.moa.timelinePcm(590, [{ path: camM.playPath, in: 0, out: 590, start: 0, speed: 1, volume: 1, fadeIn: 0, fadeOut: 0 }]);
  const sr = Math.round(mix.length / 590), hop = Math.round(sr / 200);
  const env = (x, a) => { const o = []; for (let i = 0; i < 20 * 200; i++) { let e = 0; const s = Math.floor(a * sr) + i * hop; for (let j = 0; j < hop; j++) e += x[s + j] ** 2; o.push(Math.log(e / hop + 1e-6)); } const m = o.reduce((p, q) => p + q, 0) / o.length; return o.map((v) => v - m); };
  return [20, 280, 535].map((a) => { const e1 = env(mix, a), e2 = env(own, a); let best = -9, lag = 0; for (let l = -40; l <= 40; l++) { let c = 0; for (let i = 40; i < e1.length - 40; i++) c += e1[i + l] * e2[i]; if (c > best) { best = c; lag = l; } } return lag * 5; });
});
ok('exported sound stays on the picture (ms early/middle/late)', heard.every((x) => Math.abs(x) <= 15), heard.join(' '));

// dropped folder; videos and sounds in subfolders
await win.evaluate((f) => window.__moa.actions.importMedia([f]), D + '한 겹');
await win.waitForSelector('.sync-modal', { timeout: 60000 });
ok('dropped folder with subfolders', await win.evaluate(() => window.__moa.store.getState().syncPlan.rows[0].sounds.length === 1));
await win.click('.sync-sound input');
await win.click('.sync-modal .primary');
s = await state();
ok('switched-off recording stays out', s.main.length === 2 && !s.main[1].inner && s.main[1].v === 1);
await win.evaluate((f) => window.__moa.actions.importMedia([f]), D + '영상만');
ok('videos only: imported, said so', /싱크 없이/.test(await win.evaluate(() => window.__moa.store.getState().toast)) && !(await win.isVisible('.sync-modal')));
await app.close();
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
