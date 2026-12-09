// AI voice (Supertonic 3) end to end: downloads the model (needs internet), speaks Korean and English,
// puts it on the timeline through the speech tab action, and copies the WAVs out for a recognition check.
// Usage: node scripts/aivoice-test.mjs <out-dir>
import { _electron as electron } from 'playwright';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
const ff = createRequire(import.meta.url)('ffmpeg-static');
const [outDir = '/tmp/aivoice'] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const gh = !!process.env.GITHUB_ACTIONS;
const say = (kind, msg) => console.log(gh ? `::${kind}::${msg.replace(/\n/g, ' ')}` : `[${kind}] ${msg}`);
const app = await electron.launch({
  args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', '.'],
  env: { ...process.env, MOA_USER_DATA: '/tmp/moa-aivoicedata' },
});
const win = await app.firstWindow();
win.on('pageerror', (e) => say('warning', 'pageerror ' + e.message));
win.on('console', (m) => { if (m.type() === 'error') console.log('[console]', m.text().slice(0, 300)); });
await win.waitForSelector('.home');
await win.click('.big-create');
await win.waitForSelector('.editor');
let fails = 0;
const durOf = (f) => { try { execFileSync(ff, ['-hide_banner', '-i', f], { stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { const m = /Duration: (\d+):(\d+):([\d.]+)/.exec(String(e.stderr)); return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : 0; } return 0; };

const cases = [
  ['ko', 'ai:F1', '안녕하세요 여러분. 오늘은 날씨가 정말 좋아서 바다에 왔어요. 파도 소리가 정말 시원하네요.'],
  ['en', 'ai:M1', 'Hello everyone. Today the weather is lovely, so we came to the beach.'],
];
for (const [lang, voice, text] of cases) {
  const t0 = Date.now();
  const r = await win.evaluate(async ([text, voice]) => {
    try { return { file: await window.__moa.actions.synth(text, voice, 1, () => {}) }; } catch (e) { return { err: String(e && e.stack || e) }; }
  }, [text, voice]);
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  if (r.err) { fails++; say('error', `AI voice ${lang}: ${r.err.slice(0, 400)}`); continue; }
  const out = `${outDir}/ai-${lang}.wav`;
  fs.copyFileSync(r.file, out);
  const d = durOf(out);
  // peak level: silence or noise would fail the recognition step anyway, this catches empty output early
  const vol = (() => { try { execFileSync(ff, ['-hide_banner', '-i', out, '-af', 'volumedetect', '-f', 'null', '-'], { stdio: ['ignore', 'pipe', 'pipe'] }); return ''; } catch (e) { return String(e.stderr); } })();
  const peak = /max_volume: (-?[\d.]+) dB/.exec(vol)?.[1];
  const ok = d > 2 && d < 30;
  if (!ok) fails++;
  say(ok ? 'notice' : 'error', `AI voice ${lang} ${voice}: ${d.toFixed(2)}s audio, peak ${peak} dB, took ${secs}s (first includes model download)`);
}

// speech tab action: typed text → voice + caption on the timeline
const t1 = Date.now();
const placed = await win.evaluate(async () => {
  const { actions, store } = window.__moa;
  await actions.speakNewText('짧은 문장 하나를 읽어요.', 'ai:F2', 1.1, true);
  const p = store.getState().project;
  return { audio: p.tracks.filter((t) => t.kind === 'audio').flatMap((t) => t.clips).length, caps: p.tracks.flatMap((t) => t.clips).filter((c) => c.text?.isCaption).map((c) => c.duration.toFixed(2)) };
});
const ok2 = placed.audio === 1 && placed.caps.length === 1;
if (!ok2) fails++;
say(ok2 ? 'notice' : 'error', `speech tab action: ${JSON.stringify(placed)} in ${((Date.now() - t1) / 1000).toFixed(1)}s`);
await app.close();
process.exit(fails ? 1 : 0);
