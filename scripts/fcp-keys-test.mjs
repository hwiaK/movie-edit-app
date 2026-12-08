// Final Cut shortcut test (Linux/Windows mapping: Cmd = Ctrl).
import { _electron as electron } from 'playwright';
const app = await electron.launch({
  args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', '.'],
  env: { ...process.env, MOA_USER_DATA: '/tmp/moa-fcp' },
});
const win = await app.firstWindow();
win.on('pageerror', (e) => console.log('[pageerror]', e.message));
await win.waitForSelector('.home');
await win.click('.big-create');
await win.waitForSelector('.editor');
await win.evaluate(async () => {
  const { actions } = window.__moa;
  await actions.importMedia(['/tmp/moa-test/clip1.mp4', '/tmp/moa-test/clip2.mp4', '/tmp/moa-test/photo.png']);
});
const S = () => win.evaluate(() => {
  const s = window.__moa.store.getState();
  const main = s.project.tracks.find((t) => t.kind === 'video');
  return { t: +s.time.toFixed(2), tool: s.tool, tracks: s.project.tracks.length, main: main.clips.map((c) => `${c.start.toFixed(1)}+${c.duration.toFixed(1)}${c.disabled ? 'off' : ''}`).join(' ') };
});
const log = async (label) => console.log(label.padEnd(28), JSON.stringify(await S()));
await win.click('.media-item >> nth=0'); await win.keyboard.press('e'); await log('E append clip1');
await win.click('.media-item >> nth=1'); await win.keyboard.press('e'); await log('E append clip2');
await win.evaluate(() => window.__moa.store.getState().setTime(3));
await win.click('.media-item >> nth=2'); await win.keyboard.press('w'); await log('W insert photo at 3s');
await win.evaluate(() => window.__moa.store.getState().setTime(1));
await win.click('.media-item >> nth=2'); await win.keyboard.press('q'); await log('Q connect photo at 1s');
await win.keyboard.press('v'); await log('V disable');
await win.keyboard.press('b'); await log('B blade tool');
const clip = win.locator('.row-video.main-row .clip >> nth=0');
const box = await clip.boundingBox();
await win.mouse.click(box.x + box.width * 0.5, box.y + 10); await log('blade click mid clip1');
await win.keyboard.press('a'); await log('A select tool');
await win.evaluate(() => window.__moa.store.getState().setTime(12));
await win.keyboard.press('Control+Shift+b'); await log('Shift+Cmd+B blade all');
await win.keyboard.press('ArrowUp'); await log('Up');
await win.keyboard.press('Period'); await log('. nudge');
await win.keyboard.press('Shift+Backspace'); await log('Shift+Delete (gap)');
await win.keyboard.press('Control+t'); await log('Cmd+T (needs prev clip)');
await win.keyboard.press('Alt+t'); await log('Alt+T title (win)');
await win.keyboard.press('Shift+z'); await log('Shift+Z');
await win.keyboard.press('l'); await win.keyboard.press('l'); await win.waitForTimeout(300);
console.log('rate after L L', await win.evaluate(() => window.__moa.store.getState().playRate));
await win.keyboard.press('k');
await win.screenshot({ path: '/tmp/fcp.png' });
await app.close();
