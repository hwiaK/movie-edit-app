// Automatic captions end to end (needs internet for the first model download).
// Usage: node scripts/caption-test.mjs <video-with-speech> <language> [model]
// Prints GitHub Actions ::notice:: / ::error:: lines so results show up as annotations in CI.
import { _electron as electron } from 'playwright';
const [file, language = 'english', model = 'onnx-community/whisper-base', expect = '', quiet = ''] = process.argv.slice(2);
// quiet = "0-3,9-14": time ranges without speech where no caption may appear
const gh = !!process.env.GITHUB_ACTIONS;
const say = (kind, msg) => console.log(gh ? `::${kind}::${msg.replace(/\n/g, ' ')}` : `[${kind}] ${msg}`);
const app = await electron.launch({
  executablePath: process.env.MOA_EXE || undefined,
  args: ['--autoplay-policy=no-user-gesture-required', '--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', ...(process.env.MOA_EXE ? [] : ['.'])],
  env: { ...process.env, MOA_USER_DATA: '/tmp/moa-capdata' },
});
const win = await app.firstWindow();
win.on('pageerror', (e) => say('warning', 'pageerror ' + e.message));
win.on('console', (m) => { if (m.type() === 'error') console.log('[console]', m.text().slice(0, 300)); });
await win.waitForSelector('.home');
await win.click('.big-create');
await win.waitForSelector('.editor');
const t0 = Date.now();
const res = await win.evaluate(async ([file, language, model]) => {
  const { actions, store } = window.__moa;
  const [m] = await actions.importMedia([file]);
  actions.addMediaToTimeline(m, 0);
  const toasts = [];
  const off = store.subscribe((s, p) => { if (s.toast && s.toast !== p.toast) toasts.push(s.toast); });
  const { autoCaptions } = window.__moaCaptions;
  const n = await autoCaptions({ model, language });
  off();
  const caps = store.getState().project.tracks.flatMap((t) => t.clips.filter((c) => c.text?.isCaption)).map((c) => `[${c.start.toFixed(1)}-${(c.start + c.duration).toFixed(1)}] ${c.text.content}`);
  return { n, caps, toasts };
}, [file, language, model]);
// the video's sound must still play after recognising (players are restarted after the heavy work)
const snd = await win.evaluate(async () => {
  const { store } = window.__moa;
  store.getState().setTime(0.3);
  store.getState().setPlaying(true);
  await new Promise((r) => setTimeout(r, 1500));
  const els = window.__moaMediaEls?.() ?? [];
  store.getState().setPlaying(false);
  return els.map((e) => ({ muted: e.muted, vol: e.volume, paused: e.paused, t: e.currentTime }));
});
say(snd.some((e) => !e.muted && e.vol > 0 && !e.paused && e.t > 0.5) ? 'notice' : 'error', 'sound after captions: ' + JSON.stringify(snd));
const secs = ((Date.now() - t0) / 1000).toFixed(0);
const text = res.caps.join(' | ');
say(res.caps.length ? 'notice' : 'error', `captions ${language} ${model} (${secs}s): ${res.caps.length} lines: ${text.slice(0, 900)}`);
if (!res.caps.length) say('error', 'toasts: ' + res.toasts.join(' / '));
if (expect && !text.toLowerCase().includes(expect.toLowerCase())) say('error', `expected "${expect}" in captions`);
let bad = 0;
for (const q of quiet.split(',').filter(Boolean)) {
  const [a, b] = q.split('-').map(Number);
  for (const c of res.caps) {
    const m = /^\[([\d.]+)-([\d.]+)\]/.exec(c);
    if (m && +m[1] < b - 0.3 && +m[2] > a + 0.3) { bad++; say('error', `caption in quiet part ${q}: ${c}`); }
  }
}
if (quiet && !bad) say('notice', `no captions in quiet parts ${quiet}`);
await app.close();
process.exit(res.caps.length ? 0 : 1);
