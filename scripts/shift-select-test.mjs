// Shift-click like Final Cut: selects everything from the last picked clip to the clicked one. ⌘-click adds/removes one clip.
import { _electron as electron } from 'playwright';
const app = await electron.launch({ args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '.'], env: { ...process.env, MOA_USER_DATA: '/tmp/moa-sh-' + Date.now() } });
const win = await app.firstWindow();
await win.setViewportSize({ width: 1440, height: 900 });
await win.waitForSelector('.home'); await win.click('.big-create'); await win.waitForSelector('.editor');
let fails = 0;
const ok = (nm, c, x = '') => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'} ${nm} ${x}`); };
await win.evaluate(async () => {
  const { actions, store } = window.__moa;
  const [m] = await actions.importMedia(['/tmp/look/long.mp4']);
  actions.addMediaToTimeline(m, 0);
  for (const t of [2, 4, 6, 8]) { store.getState().setTime(t); actions.splitAtPlayhead(); }
  store.getState().setTime(1); actions.addText('caption', '자막', true);
  store.getState().select(null);
});
await win.click('button[title^="전체 보기"]');
await win.waitForTimeout(500);
const main = await win.evaluate(() => window.__moa.store.getState().project.tracks.find((t) => t.kind === 'video').clips.map((c) => c.id));
const el = (id) => win.locator(`.clip[data-clip="${id}"]`);
const multi = () => win.evaluate(() => window.__moa.store.getState().multi);
await el(main[0]).click({ position: { x: 10, y: 30 } });
await el(main[3]).click({ modifiers: ['Shift'], position: { x: 10, y: 30 } });
let m = await multi();
ok('shift-click selects the 4 clips from first to fourth', m.length === 4 && main.slice(0, 4).every((id) => m.includes(id)), m.length);
const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
await el(main[1]).click({ modifiers: [mod], position: { x: 10, y: 30 } });
m = await multi();
ok('⌘-click takes one clip out', m.length === 3 && !m.includes(main[1]), m.length);
await el(main[4]).click({ modifiers: [mod], position: { x: 10, y: 30 } });
m = await multi();
ok('⌘-click adds one clip', m.length === 4 && m.includes(main[4]), m.length);
await app.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
