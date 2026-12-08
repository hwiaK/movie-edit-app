// Drags a main-track clip into the empty area above the tracks (should become a new top layer)
// and drops an effect onto another effect (should stack on a second effect layer).
import { _electron as electron } from 'playwright';
const [mediaDir = '/tmp/moa-test'] = process.argv.slice(2);
const app = await electron.launch({
  executablePath: process.env.MOA_EXE || undefined,
  args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', ...(process.env.MOA_EXE ? [] : ['.'])],
  env: { ...process.env, MOA_USER_DATA: '/tmp/moa-drag' },
});
const win = await app.firstWindow();
await win.setViewportSize({ width: 1440, height: 900 });
win.on('pageerror', (e) => console.log('[pageerror]', e.message));
await win.waitForSelector('.home');
await win.click('.big-create');
await win.waitForSelector('.editor');
await win.evaluate(async (dir) => {
  const { actions } = window.__moa;
  const [a, b] = await actions.importMedia([dir + '/clip1.mp4', dir + '/clip2.mp4']);
  actions.addMediaToTimeline(a, 0);
  actions.addMediaToTimeline(b);
  actions.addEffect('grain');
}, mediaDir);
const desc = () => win.evaluate(() => window.__moa.store.getState().project.tracks.map((t) => t.kind + '[' + t.clips.map((c) => c.start.toFixed(1)).join(' ') + ']').join(' | '));
console.log('start', await desc());
const clip = (await win.$$('.main-row .clip'))[1];
const bb = await clip.boundingBox();
const sp = await (await win.$('.spacer-row')).boundingBox();
await win.mouse.move(bb.x + 40, bb.y + 20);
await win.mouse.down();
await win.mouse.move(bb.x + 60, bb.y + 10, { steps: 3 });
await win.mouse.move(bb.x + 60, sp.y + sp.height / 2, { steps: 8 });
await win.mouse.up();
console.log('after drag to spacer', await desc());
await win.evaluate(() => { const { actions, store } = window.__moa; store.getState().setTime(5); actions.addEffect('letterbox'); });
console.log('two effects', await desc());
const fx = await win.$$('.clip-effect');
const b2 = await fx[1].boundingBox();
const b1 = await fx[0].boundingBox();
await win.mouse.move(b2.x + 20, b2.y + 10);
await win.mouse.down();
await win.mouse.move(b1.x + 25, b2.y + 10, { steps: 8 });
await win.mouse.up();
console.log('after moving effect onto other', await desc());
await app.close();
