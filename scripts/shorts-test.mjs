// Shorts: suggestions from captions, then each pick becomes its own 1080x1920 project with the right part of the video.
import { _electron as electron } from 'playwright';
const [file = '/tmp/ac/long.mp4'] = process.argv.slice(2);
const app = await electron.launch({ args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', '.'], env: { ...process.env, MOA_USER_DATA: '/tmp/moa-shortsdata-' + Date.now() } });
const win = await app.firstWindow();
await win.setViewportSize({ width: 1440, height: 900 });
win.on('pageerror', (e) => console.log('[pageerror]', e.stack));
await win.waitForSelector('.home');
await win.click('.big-create');
await win.waitForSelector('.editor');
let fails = 0;
const ok = (nm, c, x = '') => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'} ${nm} ${x}`); };
await win.evaluate(async (f) => {
  const { actions, store } = window.__moa;
  const [m] = await actions.importMedia([f]);
  actions.addMediaToTimeline(m, 0);
  // captions: talk in sentences, a longer pause every ~35 s
  let t = 1;
  const lines = ['오늘은 F 마이너 코드를 배워 볼게요', '먼저 손 모양을 잡아 볼까요', '검지로 1번 줄을 눌러 줍니다', '이제 소리를 내 봅니다', '잘 되셨나요?'];
  for (let k = 0; t < 145; k++) {
    store.getState().setTime(t);
    actions.addText('caption', lines[k % lines.length], true);
    t += 2.6 + ((k % 5) === 4 ? 2.5 : 0.25);
  }
  store.getState().select(null);
}, file);
await win.click('.tl-toolbar button:has-text("쇼츠 만들기")');
await win.waitForSelector('.shorts-modal');
await win.waitForTimeout(300);
const rows = await win.$$eval('.shorts-row', (l) => l.map((r) => r.querySelector('.shorts-time').textContent + ' | ' + r.querySelector('.shorts-title').value));
console.log(rows.join('\n'));
ok('suggestions found', rows.length >= 2, String(rows.length));
await win.screenshot({ path: '/tmp/ac/shorts.png' });
// keep only the first two
const n = await win.$$eval('.shorts-row input[type=checkbox]', (l) => l.length);
for (let i = 2; i < n; i++) { const cb = (await win.$$('.shorts-row input[type=checkbox]'))[i]; if (await cb.isChecked()) await cb.click(); }
await win.fill('.shorts-row >> nth=0 >> .shorts-title', '첫 쇼츠 제목');
const picks = await win.evaluate(() => [...document.querySelectorAll('.shorts-row.on .shorts-time')].map((e) => e.textContent));
await win.click('.shorts-modal .wide-btn.primary');
await win.waitForSelector('.shorts-done', { timeout: 20000 });
const list = await win.evaluate(async () => {
  const all = await window.moa.listProjects();
  const out = [];
  for (const x of all) { const p = JSON.parse(await window.moa.loadProject(x.id)); out.push({ name: p.name, w: p.width, h: p.height, tracks: p.tracks.map((t) => t.kind + ':' + t.clips.map((c) => `${c.start.toFixed(1)}+${c.duration.toFixed(1)}@${(c.in ?? 0).toFixed(1)}/${c.fit}`).join(',')) }); }
  return out;
});
console.log(JSON.stringify(list, null, 1));
const shorts = list.filter((p) => p.h === 1920);
ok('two vertical projects', shorts.length === 2, String(shorts.length));
ok('title used as name', shorts.some((p) => p.name === '첫 쇼츠 제목'));
ok('video starts at 0, in = pick start, fill', shorts.every((p) => /^video:0\.0\+\d+\.\d@\d+\.\d\/fill$/.test(p.tracks[0])));
ok('no captions by default', shorts.every((p) => !p.tracks.some((t) => t.startsWith('text:') && t.length > 5)));
await win.click('.shorts-done button.primary');
await win.waitForTimeout(1200);
await win.screenshot({ path: '/tmp/ac/short-open.png' });
const cur = await win.evaluate(() => { const p = window.__moa.store.getState().project; return [p.name, p.width, p.height]; });
ok('first short opens', cur[2] === 1920, JSON.stringify(cur));
await app.close();
process.exit(fails ? 1 : 0);
