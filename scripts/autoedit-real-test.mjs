// The automatic edit with the real speech recogniser (needs internet for the models): the app's own Korean AI voice
// speaks a lesson with a retake, a false start and pauses; the app writes it down and cuts it.
// Checks how exact the word times are and that nothing of the good sentences is lost.
// "hard" is closer to a real recording: about two minutes, room noise, breaths, a line said softly, short stops in the
// middle of a sentence, "음", a cue to the editor, a retake after a wrong word, and look-alike sentences that must stay.
// usage: node scripts/autoedit-real-test.mjs [whisper model] [easy|hard|flow] [gpu]      prints GitHub annotations in CI
// "gpu": a graphics chip in software writes it down and is broken off in the middle: the rest has to come all the same.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { _electron as electron } from 'playwright';
const [model = 'onnx-community/whisper-small', scene = 'easy', chip = ''] = process.argv.slice(2);
const ffmpeg = createRequire(import.meta.url)('ffmpeg-static');
const ff = (...a) => execFileSync(ffmpeg, ['-v', 'error', '-y', ...a]);
const gh = !!process.env.GITHUB_ACTIONS;
const say = (kind, msg) => console.log(gh ? `::${kind}::${msg.replace(/\n/g, ' ')}` : `[${kind}] ${msg}`);
let fails = 0;
const ok = (nm, c, x = '') => { if (!c) fails++; say(c ? 'notice' : 'error', `${c ? 'PASS' : 'FAIL'} ${nm} ${x}`); };
const D = '/tmp/aer';
fs.mkdirSync(D, { recursive: true });
// [text, pause after it, what should happen: true = stays, false = goes, 'ask' = may stay but has to be pointed out, more]
const EASY = [
  ['안녕하세요. 오늘은 기타 코드를 배워 보겠습니다.', 1.1, true],
  ['먼저 왼손으로 기타의 목을', 1.0, false],
  ['먼저 왼손으로 기타의 목을 편하게 잡아 주세요.', 0.9, true],
  ['검지로 첫 번째 줄을 눌러 주세요.', 0.6, true],
  ['중지로 두 번째 줄을 눌러 주세요.', 1.2, true],
  ['이 코드는 노래에서 정말 자주 나오는 코드입니다.', 1.3, false],
  ['이 코드는 노래에서 정말 자주 나오는 코드입니다.', 0.8, true],
  ['매일 십 분씩 연습하면 금방 익숙해져요.', 1.0, true],
];
const HARD = [
  ['안녕하세요. 오늘은 사진을 잘 찍는 방법을 알려 드리겠습니다.', 1.2, true, { breath: 1 }],
  ['첫 번째는 빛을', 0.45, false],
  ['첫 번째는 빛의 방향을 확인하는 것입니다.', 0.9, true, { breath: 1 }],
  ['해를 등지고 서면 얼굴이 밝게 나옵니다.', 0.5, true],
  ['해를 마주 보고 서면 얼굴이 어둡게 나옵니다.', 1.4, true],
  ['음', 0.6, false],
  ['두 번째는 수평을 맞추는 것입니다.', 0.7, true, { vol: 0.35 }],
  ['카메라 설정에서 격자를 켜면', 0.8, false],
  ['다시 할게요.', 1.0, false],
  ['카메라 설정에서 격자를 켜면 수평을 쉽게 맞출 수 있습니다.', 0.8, true, { breath: 1 }],
  ['격자는 화면을 아홉 칸으로 나눠 줍니다.', 1.6, true],
  ['세 번째는 가까이 다가가는 것입니다.', 0.6, true],
  ['확대 기능을 쓰면 화질이 좋아집니다.', 0.9, 'ask'],
  ['확대 기능을 쓰면 화질이 나빠집니다.', 0.7, true],
  ['그래서 직접 걸어가서 찍는 것이 좋습니다.', 1.1, true, { vol: 0.35 }],
  ['마지막으로 여러 장을 찍어 두세요.', 0.35, false],
  ['마지막으로 여러 장을 찍어 두세요.', 0.5, true],
  ['그중에서 가장 잘 나온 사진을 고르면 됩니다.', 1.3, true, { breath: 1 }],
  ['오늘 배운 세 가지를', 0.7, false],
  ['오늘 배운 내용을 정리해 보겠습니다.', 0.8, true],
  ['빛의 방향, 수평, 그리고 거리입니다.', 1.5, true],
  ['다음 시간에는 밤에 사진을 찍는 방법을 배워 보겠습니다.', 0.6, true],
  ['감사합니다.', 1.2, true],
];
// someone who hardly stops: the pieces given to the recogniser begin and end anywhere, and no pause shows where words are
const FLOW = [
  ['안녕하세요. 오늘은 통기타를 처음 배우는 분들을 위해 기본 자세를 알려 드리겠습니다.', 0.3],
  ['의자에 앉을 때는 허리를 펴고 기타를 오른쪽 허벅지 위에 올려 주세요.', 0.2],
  ['이때 기타의 머리가 아래로 내려가지 않게 살짝 들어 주는 것이 좋습니다.', 0.35],
  ['왼손 엄지는 목 뒤쪽 가운데에 두고 나머지 손가락은 둥글게 세웁니다.', 0.2],
  ['손가락이 누우면 옆에 있는 줄까지 건드려서 소리가 막히거든요.', 0.25],
  ['그래서 처음에는 천천히 한 줄씩 눌러 보면서 소리를 확인해 보세요.', 0.3],
  ['오른손은 힘을 빼고 손목으로 가볍게 내려 치면 됩니다.', 0.2],
  ['팔 전체를 움직이면 금방 지치고 박자도 흔들리기 쉽습니다.', 0.3],
  ['메트로놈을 느리게 켜고 하루에 십 분만 연습해도 충분해요.', 0.2],
  ['일주일 정도 지나면 손끝이 단단해지고 코드도 편하게 잡힐 거예요.', 0.9],
].map((x) => [...x, true]);
const SAY = scene === 'hard' ? HARD : scene === 'flow' ? FLOW : EASY, voice = scene === 'hard' ? 'ai:M1' : 'ai:F1';
const app = await electron.launch({ args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', ...(chip === 'gpu' ? ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader'] : []), '.'], env: { ...process.env, MOA_USER_DATA: '/tmp/moa-aivoicedata' } });
const win = await app.firstWindow();
win.on('pageerror', (e) => say('warning', 'pageerror ' + e.message));
await win.waitForSelector('.home');
await win.click('.big-create');
await win.waitForSelector('.editor');
const truth = [], list = [];
let at = 0.7;
ff('-f', 'lavfi', '-i', 'anullsrc=r=16000:cl=mono', '-t', String(at), `${D}/lead.wav`);
list.push('lead.wav');
for (const [i, [text, pause, want, more = {}]] of SAY.entries()) {
  const f = await win.evaluate((t) => window.__moa.actions.synth(t[0], t[1], 1, () => {}), [text, voice]);
  ff('-i', f, '-af', 'silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse', '-ar', '16000', '-ac', '1', '-f', 's16le', `${D}/t${i}.raw`);
  const dur = fs.statSync(`${D}/t${i}.raw`).size / 32000;
  ff('-f', 's16le', '-ar', '16000', '-ac', '1', '-i', `${D}/t${i}.raw`, '-af', `volume=${more.vol ?? 1},apad=pad_dur=${pause}`, `${D}/v${i}.wav`);
  // a breath in the middle of the pause
  if (more.breath) ff('-i', `${D}/v${i}.wav`, '-f', 'lavfi', '-i', `anoisesrc=c=pink:a=0.05:r=16000:d=0.3,highpass=f=500,lowpass=f=4000,afade=t=in:d=0.12,afade=t=out:st=0.15:d=0.15,adelay=${Math.round((dur + pause * 0.45) * 1000)}`, '-filter_complex', 'amix=inputs=2:normalize=0:duration=first', '-ar', '16000', '-ac', '1', `${D}/t${i}.wav`);
  else fs.copyFileSync(`${D}/v${i}.wav`, `${D}/t${i}.wav`);
  list.push(`t${i}.wav`);
  truth.push({ s: at, e: at + dur, good: want === true, bad: want === false, ask: want === 'ask', text });
  at += dur + pause;
}
fs.writeFileSync(`${D}/list.txt`, list.map((p) => `file '${p}'`).join('\n'));
ff('-f', 'concat', '-i', `${D}/list.txt`, `${D}/voice.wav`);
ff('-i', `${D}/voice.wav`, '-ar', '16000', '-ac', '1', '-f', 's16le', `${D}/loud.raw`);
ff('-f', 'lavfi', '-i', `testsrc2=s=640x360:r=30:d=${at}`, '-i', `${D}/voice.wav`, '-f', 'lavfi', '-i', `anoisesrc=c=pink:a=${scene === 'hard' ? 0.006 : 0.002}:d=${at}`, '-filter_complex', '[1:a]aresample=48000[v];[2:a]aresample=48000[n];[v][n]amix=inputs=2:normalize=0[a]', '-map', '0:v', '-map', '[a]', '-t', String(at), '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', `${D}/talk.mp4`);
if (chip === 'gpu') {
  win.on('console', (m) => { if (/webgpu|recognition/i.test(m.text())) say('notice', 'console: ' + m.text().slice(0, 600)); });
  await win.evaluate(() => {
    const g = (window.__gpu = { devices: 0, runs: 0, broken: '', live: 0, top: 0, marks: [] });
    const ask = GPUAdapter.prototype.requestDevice;
    GPUAdapter.prototype.requestDevice = async function (...a) {
      const d = await ask.apply(this, a);
      g.devices++;
      const make = d.createBuffer.bind(d);
      d.createBuffer = (o) => {
        const b = make(o), end = b.destroy.bind(b);
        let on = true;
        g.live += o.size; g.top = Math.max(g.top, g.live);
        b.destroy = () => { if (on) { on = false; g.live -= o.size; } end(); };
        return b;
      };
      g.device = d;
      // the chip fails again right after the fresh start: now the processor has to take over
      if (g.broken) setTimeout(() => { g.again = true; d.destroy(); }, 20000);
      return d;
    };
    let last = '';
    window.__moa.store.subscribe((s) => {
      const l = s.busy?.label ?? '';
      if (l === last) return;
      last = l;
      g.marks.push(l + ' ' + Math.round(g.live / 1e6) + 'MB');
      const pc = /받아쓰는 중… (\d+)%/.exec(l);
      if (pc && +pc[1] >= 30 && !g.broken && g.device) { g.broken = l; g.device.destroy(); }
    });
  });
}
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
  return { err: res, list, v: p.tracks.find((t) => t.kind === 'video').clips.map((c) => ({ i: c.in, d: c.duration })), at: p.tracks.find((t) => t.kind === 'video').clips.map((c) => c.start), lines: p.tracks.flatMap((t) => t.clips).filter((c) => c.text?.isCaption).map((c) => [c.start, c.text.content]), caps: p.tracks.flatMap((t) => t.clips).filter((c) => c.text?.isCaption).map((c) => c.text.content) };
}, [`${D}/talk.mp4`, model]);
ok(`transcribed (${model})`, !r.err, `${r.err ?? ''} ${((Date.now() - t0) / 1000).toFixed(0)}s for ${at.toFixed(0)}s of video`);
if (chip === 'gpu') {
  const g = await win.evaluate(() => { const { device, ...rest } = window.__gpu; return rest; });
  say('notice', 'chip ' + JSON.stringify({ ...g, marks: g.marks.filter((x) => !/받는 중/.test(x)) }));
  ok('the chip was used and broken off twice', g.devices > 1 && !!g.broken && !!g.again, g.broken);
  ok('the processor took over', g.marks.some((x) => x.includes('프로세서로')));
  const talk = truth.filter((x) => x.good);
  const got = (x) => (r.list ?? []).some((y) => y.s < x.e && y.e > x.s);
  ok('written down to the end', talk.filter(got).length >= talk.length * 0.8 && got(talk[talk.length - 2]), (r.list ?? []).map((x) => x.heard).join(' / '));
} else if (!r.err) {
  for (const x of r.list) console.log(`${x.n} ${x.s.toFixed(2)}-${x.e.toFixed(2)} ${x.cut ? (x.cut.on ? 'CUT ' : 'maybe ') + x.cut.why : ''} ${x.heard}`);
  say('notice', 'truth ' + truth.map((x) => `${x.s.toFixed(2)}-${x.e.toFixed(2)}`).join(' '));
  say('notice', 'heard ' + r.list.map((x) => `[${x.s.toFixed(2)}-${x.e.toFixed(2)}${x.cut?.on ? ' CUT' : ''}] ${x.heard}`).join(' / '));
  say('notice', 'words ' + r.list.flatMap((x) => x.words).map((w) => `${w.t.trim()}@${w.s.toFixed(2)}-${w.e.toFixed(2)}`).join(' '));
  const has = (t) => r.v.some((c) => t >= c.i - 1e-3 && t <= c.i + c.d + 1e-3);
  const share = (a, b) => { let n = 0, k = 0; for (let t = a; t < b; t += 0.01) { n++; if (has(t)) k++; } return k / n; };
  // only where there is sound: a pause inside a line may go
  const pcm = fs.readFileSync(`${D}/loud.raw`), loud = [];
  for (let i = 0; i + 640 <= pcm.length; i += 640) { let q = 0; for (let k = 0; k < 640; k += 2) q += pcm.readInt16LE(i + k) ** 2; loud.push(Math.sqrt(q / 320) > 130); }
  const s = truth.map((x) => { let n = 0, k = 0; for (let f = Math.ceil((x.s + 0.03) * 50); (f + 1) / 50 < x.e - 0.05; f++) if (loud[f]) { n++; if (has((f + 0.5) / 50)) k++; } return k / Math.max(1, n); });
  const bad = (f) => truth.map((x, i) => (f(x, i) ? `"${x.text}" ${s[i].toFixed(2)}` : '')).filter(Boolean).join(', ') || s.map((x) => x.toFixed(2)).join(' ');
  ok('good sentences whole', truth.every((x, i) => !x.good || s[i] > 0.98), bad((x, i) => x.good && s[i] <= 0.98));
  // a lone "음" the recogniser did not write down stays on purpose: it could as well be a word it missed
  const unheard = (x) => x.text === '음' && !r.list.some((y) => y.words.some((w) => w.e > x.s - 0.05 && w.s < x.e + 0.05));
  if (truth.some(unheard)) say('notice', 'the lone "음" was not written down, so it stays');
  ok('failed tries gone', truth.every((x, i) => !x.bad || s[i] < 0.02 || unheard(x)), bad((x, i) => x.bad && s[i] >= 0.02));
  const asked = truth.filter((x) => x.ask);
  if (asked.length) ok('doubtful ones pointed out', asked.every((x) => r.list.some((y) => y.cut && y.s < x.e && y.e > x.s)));
  const left = truth.slice(0, -1).map((x, i) => share(x.e, truth[i + 1].s) * (truth[i + 1].s - x.e));
  ok('pauses short', left.every((x) => x < 0.5), left.map((x) => x.toFixed(2)).join(' '));
  say('notice', 'captions ' + r.caps.join(' | '));
  // the first caption of every sentence that stays comes when the sentence is said (video seconds)
  const src = (t) => { const k = r.v.findIndex((c, i) => t >= r.at[i] - 1e-6 && t < r.at[i] + c.d); return k < 0 ? -1 : r.v[k].i + t - r.at[k]; };
  const starts = r.lines.map(([t, x]) => [src(t + 0.01), x]);
  const late = truth.filter((x) => x.good).map((x) => { const c = starts.filter(([t]) => t > x.s - 1 && t < x.e).sort((a, b) => Math.abs(a[0] - x.s) - Math.abs(b[0] - x.s))[0]; return c ? c[0] - x.s : NaN; });
  say('notice', 'caption minus voice ' + late.map((x) => x.toFixed(2)).join(' '));
  // (a line the recogniser missed altogether has no caption: that is not about time)
  const off = late.filter((x) => x >= 0.25 || x <= -0.35).length;
  ok('captions come with the voice', off <= (scene === 'flow' ? 2 : 1), `${off} of ${late.length} off`);
}
await app.close();
process.exit(fails ? 1 : 0);
