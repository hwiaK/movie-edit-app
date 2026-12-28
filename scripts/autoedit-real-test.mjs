// The automatic edit with the real speech recogniser (needs internet for the models): the app's own Korean AI voice
// speaks a lesson with a retake, a false start and pauses; the app writes it down and cuts it.
// Checks how exact the word times are and that nothing of the good sentences is lost.
// usage: node scripts/autoedit-real-test.mjs [whisper model]      prints GitHub annotations in CI
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { _electron as electron } from 'playwright';
const [model = 'onnx-community/whisper-small'] = process.argv.slice(2);
const ffmpeg = createRequire(import.meta.url)('ffmpeg-static');
const ff = (...a) => execFileSync(ffmpeg, ['-v', 'error', '-y', ...a]);
const gh = !!process.env.GITHUB_ACTIONS;
const say = (kind, msg) => console.log(gh ? `::${kind}::${msg.replace(/\n/g, ' ')}` : `[${kind}] ${msg}`);
let fails = 0;
const ok = (nm, c, x = '') => { if (!c) fails++; say(c ? 'notice' : 'error', `${c ? 'PASS' : 'FAIL'} ${nm} ${x}`); };
const D = '/tmp/aer';
fs.mkdirSync(D, { recursive: true });
const SAY = [
  ['안녕하세요. 오늘은 기타 코드를 배워 보겠습니다.', 1.1, true],
  ['먼저 왼손으로 기타의 목을', 1.0, false],
  ['먼저 왼손으로 기타의 목을 편하게 잡아 주세요.', 0.9, true],
  ['검지로 첫 번째 줄을 눌러 주세요.', 0.6, true],
  ['중지로 두 번째 줄을 눌러 주세요.', 1.2, true],
  ['이 코드는 노래에서 정말 자주 나오는 코드입니다.', 1.3, false],
  ['이 코드는 노래에서 정말 자주 나오는 코드입니다.', 0.8, true],
  ['매일 십 분씩 연습하면 금방 익숙해져요.', 1.0, true],
];
const app = await electron.launch({ args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', '.'], env: { ...process.env, MOA_USER_DATA: '/tmp/moa-aivoicedata' } });
const win = await app.firstWindow();
win.on('pageerror', (e) => say('warning', 'pageerror ' + e.message));
await win.waitForSelector('.home');
await win.click('.big-create');
await win.waitForSelector('.editor');
const truth = [], list = [];
let at = 0.7;
ff('-f', 'lavfi', '-i', 'anullsrc=r=16000:cl=mono', '-t', String(at), `${D}/lead.wav`);
list.push('lead.wav');
for (const [i, [text, pause, good]] of SAY.entries()) {
  const f = await win.evaluate((t) => window.__moa.actions.synth(t, 'ai:F1', 1, () => {}), text);
  ff('-i', f, '-af', 'silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse', '-ar', '16000', '-ac', '1', '-f', 's16le', `${D}/t${i}.raw`);
  const dur = fs.statSync(`${D}/t${i}.raw`).size / 32000;
  ff('-f', 's16le', '-ar', '16000', '-ac', '1', '-i', `${D}/t${i}.raw`, '-af', `apad=pad_dur=${pause}`, `${D}/t${i}.wav`);
  list.push(`t${i}.wav`);
  truth.push({ s: at, e: at + dur, good });
  at += dur + pause;
}
fs.writeFileSync(`${D}/list.txt`, list.map((p) => `file '${p}'`).join('\n'));
ff('-f', 'concat', '-i', `${D}/list.txt`, `${D}/voice.wav`);
ff('-f', 'lavfi', '-i', `testsrc2=s=640x360:r=30:d=${at}`, '-i', `${D}/voice.wav`, '-f', 'lavfi', '-i', `anoisesrc=c=pink:a=0.002:d=${at}`, '-filter_complex', '[1:a]aresample=48000[v];[2:a]aresample=48000[n];[v][n]amix=inputs=2:normalize=0[a]', '-map', '0:v', '-map', '[a]', '-t', String(at), '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', `${D}/talk.mp4`);
const t0 = Date.now();
const r = await win.evaluate(async ([file, model]) => {
  const { actions, store } = window.__moa;
  const [m] = await actions.importMedia([file]);
  actions.addMediaToTimeline(m, 0);
  const A = window.__moaAutoEdit;
  const err = await A.transcribe({ model, language: 'korean' }, 'lesson');
  if (err) return { err };
  const list = A.useAutoEdit.getState().list;
  const res = await A.applyEdit({ pauses: 'normal', captions: true, emphasis: false });
  const p = store.getState().project;
  return { err: res, list, v: p.tracks.find((t) => t.kind === 'video').clips.map((c) => ({ i: c.in, d: c.duration })), caps: p.tracks.flatMap((t) => t.clips).filter((c) => c.text?.isCaption).map((c) => c.text.content) };
}, [`${D}/talk.mp4`, model]);
ok(`transcribed (${model})`, !r.err, `${r.err ?? ''} ${((Date.now() - t0) / 1000).toFixed(0)}s for ${at.toFixed(0)}s of video`);
if (!r.err) {
  for (const x of r.list) console.log(`${x.n} ${x.s.toFixed(2)}-${x.e.toFixed(2)} ${x.cut ? (x.cut.on ? 'CUT ' : 'maybe ') + x.cut.why : ''} ${x.heard}`);
  say('notice', 'truth ' + truth.map((x) => `${x.s.toFixed(2)}-${x.e.toFixed(2)}`).join(' '));
  say('notice', 'heard ' + r.list.map((x) => `[${x.s.toFixed(2)}-${x.e.toFixed(2)}${x.cut?.on ? ' CUT' : ''}] ${x.heard}`).join(' / '));
  say('notice', 'words ' + r.list.flatMap((x) => x.words).map((w) => `${w.t.trim()}@${w.s.toFixed(2)}-${w.e.toFixed(2)}`).join(' '));
  const has = (t) => r.v.some((c) => t >= c.i - 1e-3 && t <= c.i + c.d + 1e-3);
  const share = (a, b) => { let n = 0, k = 0; for (let t = a; t < b; t += 0.01) { n++; if (has(t)) k++; } return k / n; };
  const s = truth.map((x) => share(x.s + 0.03, x.e - 0.05));
  ok('good sentences whole', truth.every((x, i) => !x.good || s[i] > 0.98), s.map((x) => x.toFixed(2)).join(' '));
  ok('failed tries gone', truth.every((x, i) => x.good || s[i] < 0.02), s.map((x) => x.toFixed(2)).join(' '));
  const left = truth.slice(0, -1).map((x, i) => share(x.e, truth[i + 1].s) * (truth[i + 1].s - x.e));
  ok('pauses short', left.every((x) => x < 0.5), left.map((x) => x.toFixed(2)).join(' '));
  say('notice', 'captions ' + r.caps.join(' | '));
}
await app.close();
process.exit(fails ? 1 : 0);
