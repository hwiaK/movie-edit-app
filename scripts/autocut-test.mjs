// Pause cutting: speech 0-2, 3-4.5, 4.9-6, 6.15-8 (s), quiet in between and after 8 s.
// normal (the auto-edit tool's rhythm): the 1 s and 0.4 s pauses and the 2 s tail are shortened, the 0.15 s pause stays;
// other tracks follow. Make the file: tone at 0.5 during speech, near-silent otherwise (ffmpeg sine + volume expr).
import { _electron as electron } from 'playwright';
const [file = '/tmp/ac/talk.mp4'] = process.argv.slice(2);
const app = await electron.launch({ args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', '.'], env: { ...process.env, MOA_USER_DATA: '/tmp/moa-acdata' } });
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
  store.getState().setTime(3.2);
  actions.addText('plain', '두 번째 말');   // starts at 3.2 → should move to 2.2 after the 1 s pause is cut
  store.getState().select(null);
}, file);
const desc = () => win.evaluate(() => {
  const p = window.__moa.store.getState().project;
  return p.tracks.map((t) => t.kind + ':' + t.clips.map((c) => `${c.start.toFixed(2)}+${c.duration.toFixed(2)}@${c.in.toFixed(2)}`).join(' ')).join(' | ');
});
await win.click('.autocut .tool-btn');
await win.screenshot({ path: '/tmp/ac/pop.png' });
await win.click('.autocut-pop .wide-btn.primary');
await win.waitForFunction(() => /잘랐어요|없어요/.test(window.__moa.store.getState().toast || ''), null, { timeout: 30000 });
const toast = await win.evaluate(() => window.__moa.store.getState().toast);
const d = await desc();
console.log(toast, '\n', d);
const main = await win.evaluate(() => window.__moa.store.getState().project.tracks.find((t) => t.kind === 'video').clips.map((c) => [c.start, c.duration, c.in]));
const total = main.reduce((s, c) => s + c[1], 0);
ok('three pieces kept (0.15 s pause stays)', main.length === 3, String(main.length));
ok('length about 7.3 s (from 10)', total > 7.0 && total < 7.6, total.toFixed(2));
ok('no gaps on main', main.every((c, i) => i === 0 || Math.abs(c[0] - (main[i - 1][0] + main[i - 1][1])) < 0.01));
const txt = await win.evaluate(() => window.__moa.store.getState().project.tracks.find((t) => t.kind === 'text').clips[0].start);
const piece2 = main[1];
ok('text moved with its speech', Math.abs(txt - (piece2[0] + (3.2 - piece2[2]))) < 0.12, `text ${txt.toFixed(2)} piece2 ${piece2.map((x) => x.toFixed(2))}`);
await win.evaluate(() => window.__moa.store.getState().undo());
await win.waitForTimeout(300);
const undone = await desc();
ok('undo restores', undone.includes('0.00+10.00'), undone);
await win.screenshot({ path: '/tmp/ac/after.png' });
await app.close();
process.exit(fails ? 1 : 0);
