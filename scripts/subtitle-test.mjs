// Subtitle files (.srt / .vtt, UTF-8 and EUC-KR) imported through the normal import path become caption clips.
import { _electron as electron } from 'playwright';
const [dir = '/tmp/subs'] = process.argv.slice(2);
const app = await electron.launch({ args: ['--no-sandbox', '--disable-gpu-sandbox', '--disable-dev-shm-usage', '.'], env: { ...process.env, MOA_USER_DATA: '/tmp/moa-subdata' } });
const win = await app.firstWindow();
win.on('pageerror', (e) => console.log('[pageerror]', e.message));
await win.waitForSelector('.home');
await win.click('.big-create');
await win.waitForSelector('.editor');
let fails = 0;
const ok = (n, c, x = '') => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'} ${n} ${x}`); };
const r = await win.evaluate(async (dir) => {
  const { actions, store } = window.__moa;
  const media = await actions.importMedia([dir + '/a.srt', dir + '/b.vtt', dir + '/c.srt']);
  const p = store.getState().project;
  return { media: media.length, tracks: p.tracks.filter((t) => t.clips.some((c) => c.text?.isCaption)).map((t) => t.clips.map((c) => [c.start, +(c.start + c.duration).toFixed(2), c.text.content])) };
}, dir);
console.log(JSON.stringify(r));
const flat = r.tracks.flat();
ok('3 caption tracks', r.tracks.length === 3 && r.media === 0);
ok('srt cue + tags removed', flat.some(([s, e, t]) => s === 1 && e === 3.5 && t === '안녕하세요 여러분'));
ok('srt multi-line + {\\an8} + &amp;', flat.some(([s, , t]) => s === 4 && t === '두 번째 줄 & 끝\n둘째 행'));
ok('vtt short time + voice tag + settings', flat.some(([s, e, t]) => s === 1 && e === 2.5 && t === 'Hello there'));
ok('vtt id line', flat.some(([s, , t]) => s === 3 && t === 'Second cue'));
ok('EUC-KR srt', flat.some(([s, , t]) => s === 0.5 && t === '한글 자막 테스트'));
// timeline drop path also uses importMedia: check a dropped file reaches it
await app.close();
process.exit(fails ? 1 : 0);
