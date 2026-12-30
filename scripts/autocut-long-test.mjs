// A long video whose sound comes from several recordings, followed by a short one: "쉬는 구간 자르기" must cut the long
// one all the way through, not only the short clips after it. Makes its own media in /tmp/aclong (needs espeak-ng).
// With "auto" the same video goes through "자동 편집" instead (a stand-in recogniser hears a word wherever it is loud).
// usage: node scripts/autocut-long-test.mjs [halves|noisy|zeros|rare|added|soft] [auto]
//   halves: two microphone recordings, each under one half of the long video
//   noisy:  a voice recording plus a second one (guitar line) that only hisses loudly between a few loud notes
//   zeros:  the recorder writes digital silence for the first fifth
//   added:  plain clips, straight after putting them on the timeline (the last one is still selected)
//   soft:   every fifth sentence is said 18 dB softer: it must stay
//   rare:   someone talks only for a few seconds of a long clip
import { _electron as electron } from 'playwright';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const kind = process.argv[2] ?? 'halves';
const auto = process.argv[3] === 'auto';
const D = `/tmp/aclong-${kind}${auto ? '-auto' : ''}/`;
fs.mkdirSync(D, { recursive: true });
const ff = (...a) => execFileSync(createRequire(import.meta.url)('ffmpeg-static'), ['-v', 'error', '-y', ...a], { stdio: 'inherit' });
execFileSync('espeak-ng', ['-v', 'en', '-s', '150', '-w', D + 's.wav', 'Hello everyone and welcome back to the guitar lesson']);
// one turn = sentence + pause, 5 s; room noise around -60 dB
const TURN = 5, LONG = 120;
ff('-i', D + 's.wav', '-af', `aresample=48000,apad,atrim=0:${TURN}`, '-ac', '1', D + 'turn.wav');
const noise = (db) => `anoisesrc=r=48000:c=white:a=${(10 ** (db / 20) * 1.73).toFixed(6)}`;
const talk = (sec, out, gate = '1') => ff('-stream_loop', '-1', '-i', D + 'turn.wav', '-f', 'lavfi', '-i', noise(-60), '-filter_complex', `[0:a]volume='${kind === 'rare' ? 'lt(t,4)' : kind === 'soft' ? `if(lt(mod(t,${5 * TURN}),${TURN}),0.12,1)` : '1'}':eval=frame[a];[a][1:a]amix=inputs=2:normalize=0:duration=longest,volume='${gate}':eval=frame`, '-t', String(sec), out);
talk(LONG, D + 'voice.wav', kind === 'zeros' ? 'gte(t,24)' : '1');
talk(LONG / 2, D + 'half.wav');
talk(15, D + 'short.wav');
ff('-f', 'lavfi', '-i', noise(-46), '-f', 'lavfi', '-i', "aevalsrc='0.06*sin(2*PI*220*t)*lt(mod(t,60),6)':s=48000", '-filter_complex', 'amix=inputs=2:normalize=0', '-t', String(LONG), D + 'guitar.wav');
const pic = (sec, wav, out) => ff('-f', 'lavfi', '-i', `testsrc2=s=320x180:r=30:d=${sec}`, '-i', wav, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', out);
pic(LONG, D + 'voice.wav', D + 'long.mp4');
pic(15, D + 'short.wav', D + 'short.mp4');

const app = await electron.launch({ args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', '.'], env: { ...process.env, MOA_USER_DATA: '/tmp/moa-aclong-' + kind + (auto ? '-auto' : '') + Date.now() } });
const win = await app.firstWindow();
win.on('pageerror', (e) => console.log('[pageerror]', e.stack));
await win.waitForSelector('.home');
await win.click('.big-create');
await win.waitForSelector('.editor');
let fails = 0;
const ok = (nm, c, x = '') => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'} [${kind}${auto ? ' auto' : ''}] ${nm} ${x}`); };
await win.evaluate(async ([D, kind, LONG]) => {
  const { actions, store } = window.__moa;
  const names = ['long.mp4', 'short.mp4', ...(kind === 'halves' ? ['half.wav'] : kind === 'noisy' ? ['voice.wav', 'guitar.wav'] : [])];
  const m = [];
  for (const nm of names) m.push((await actions.importMedia([D + nm]))[0]);
  actions.addMediaToTimeline(m[0], 0);
  actions.addMediaToTimeline(m[1], LONG);
  if (m.length > 2) {
    // like "폴더로 시작": the long video and its recordings in one compound clip, camera sound off
    store.getState().update((p) => {
      const main = p.tracks.find((t) => t.kind === 'video'), cam = main.clips[0];
      const inner = structuredClone(cam);
      inner.id = 'in_cam'; inner.volume = 0; inner.start = 0;
      const base = { ...structuredClone(cam), volume: 1, in: 0 };
      const tr = (id, clips) => ({ ...structuredClone(main), id, kind: 'audio', name: id, clips });
      const tracks = [{ ...structuredClone(main), id: 'in_main', clips: [inner] }];
      if (kind === 'halves') tracks.push(tr('a', [0, 1].map((k) => ({ ...structuredClone(base), id: 'h' + k, mediaId: p.media.find((x) => x.path.endsWith('half.wav')).id, start: k * LONG / 2, duration: LONG / 2 }))));
      else for (const f of ['voice', 'guitar']) tracks.push(tr(f, [{ ...structuredClone(base), id: f, mediaId: p.media.find((x) => x.path.endsWith(f + '.wav')).id, start: 0, duration: LONG }]));
      p.compounds = { cp: { id: 'cp', name: '원본', tracks, length: LONG } };
      cam.compound = { ref: 'cp' }; cam.mediaId = undefined;
    });
  }
  if (kind !== 'added') store.getState().select(null); // 'added': the clip put on the timeline last is still selected
}, [D, kind, LONG]);
if (auto) {
  await win.evaluate(() => window.__moaCaptions.useTestRecognizer(async (part) => {
    const chunks = [], hop = 320;
    let s = -1, quiet = 0;
    for (let i = 0; i + hop <= part.length; i += hop) {
      let e = 0;
      for (let k = i; k < i + hop; k++) e += part[k] * part[k];
      const loud = Math.sqrt(e / hop) > 0.02;
      if (loud) quiet = 0;
      if (loud && s < 0) s = i;
      else if (s >= 0 && (loud ? i - s > 6400 : ++quiet > 8)) { chunks.push({ text: ` 말${Math.random().toString(36).slice(2, 8)}`, timestamp: [s / 16000, i / 16000] }); s = -1; quiet = 0; }
    }
    return { text: '', chunks };
  }));
  // from the big button in the media panel
  await win.click('.autoedit-card');
  await win.click('.ae-start');
  await win.click('.ae-foot .primary', { timeout: 60000 });
} else {
  await win.click('.autocut .tool-btn');
  await win.click('.autocut-pop .wide-btn.primary');
}
await win.waitForFunction(() => /잘랐어요|없어요/.test(window.__moa.store.getState().toast || ''), null, { timeout: 40000 });
console.log(await win.evaluate(() => window.__moa.store.getState().toast));
const long = await win.evaluate(() => { const p = window.__moa.store.getState().project; const id = p.media.find((m) => m.path.endsWith('long.mp4')).id; return p.tracks.find((t) => t.kind === 'video').clips.filter((c) => c.compound || c.mediaId === id).map((c) => [c.in, c.in + c.duration]); });
const kept = (a, b) => long.reduce((s, [x, y]) => s + Math.max(0, Math.min(b, y) - Math.max(a, x)), 0);
const quiet = [], lost = [];
for (let t = 0; t < LONG; t += TURN) {
  const talks = kind === 'rare' ? t < 4 : kind === 'zeros' ? t >= 24.9 : true;
  if (kind === 'noisy' && t % 60 < 10) continue; // notes are played here
  if (kind === 'zeros' && t < 30) continue;
  if (talks && kept(t + 0.15, t + 2.5) < 2.3) lost.push(t);
  if (kept(t + 3.7, t + 4.8) > 0.1) quiet.push(t);
}
ok('pauses cut through the whole long clip', !quiet.length, `${long.length} pieces; left at ${quiet}`);
ok('no sentence lost', !lost.length, String(lost));
if (kind === 'noisy') ok('played notes kept', kept(0.1, 5.9) > 5.7 && kept(60.1, 65.9) > 5.7);
await app.close();
process.exit(fails ? 1 : 0);
