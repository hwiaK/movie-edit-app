import { _electron as electron } from 'playwright';
const app = await electron.launch({ args: ['--no-sandbox', '--use-gl=swiftshader', '.'], env: { ...process.env, MOA_USER_DATA: '/tmp/moa-rs' } });
const win = await app.firstWindow();
await win.waitForSelector('.home'); await win.click('.big-create'); await win.waitForSelector('.editor');
await win.evaluate(async () => { const { actions } = window.__moa; const [a] = await actions.importMedia(['/tmp/moa-test/clip1.mp4']); actions.addMediaToTimeline(a, 0); });
const m = () => win.evaluate(() => {
  const q = (s) => { const e = document.querySelector(s); if (!e) return '-'; const r = e.getBoundingClientRect(); return Math.round(r.left) + '+' + Math.round(r.width); };
  return `win ${innerWidth}x${innerHeight} scrollW ${document.documentElement.scrollWidth} body ${document.body.scrollWidth} editor ${q('.editor')} left ${q('.left-panel, .leftpanel, .workspace > :first-child')} preview ${q('.preview')} insp ${q('.inspector')} canvas ${q('.preview-canvas-wrap canvas')}`;
});
for (const w of [1440, 1300, 1200, 1100, 1000, 1250, 1500, 1700]) {
  await app.evaluate(({ BrowserWindow }, w) => { const b = BrowserWindow.getAllWindows()[0]; b.setMinimumSize(600, 400); b.setSize(w, 860); }, w);
  await win.waitForTimeout(600);
  console.log(w, await m());
}
await app.close();
