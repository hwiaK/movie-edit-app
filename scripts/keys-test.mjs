// Checks shortcuts still work after using sliders/dropdowns, Edit-menu commands, and video waveforms.
import { _electron as electron } from 'playwright';
const app = await electron.launch({
  executablePath: process.env.MOA_EXE || undefined,
  args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', ...(process.env.MOA_EXE ? [] : ['.'])],
  env: { ...process.env, MOA_USER_DATA: '/tmp/moa-keys' },
});
const win = await app.firstWindow();
win.on('pageerror', (e) => console.log('[pageerror]', e.message));
await win.waitForSelector('.home');
await win.click('.big-create');
await win.waitForSelector('.editor');
await win.evaluate(async () => {
  const { actions } = window.__moa;
  const ms = await actions.importMedia(['/tmp/moa-test/clip1.mp4', '/tmp/moa-test/clip2.mp4']);
  actions.addMediaToTimeline(ms[0], 0);
  actions.addMediaToTimeline(ms[1], 6);
});
const count = () => win.evaluate(() => window.__moa.store.getState().project.tracks[0].clips.length);
const state = () => win.evaluate(() => { const s = window.__moa.store.getState(); return { t: +s.time.toFixed(2), playing: s.playing, zoom: Math.round(s.zoom), clips: s.project.tracks[0].clips.length }; });
// 1) use the ratio dropdown and the zoom slider, then press shortcuts
await win.selectOption('.ratio-pick select', '16:9');
await win.locator('.zoom').focus();
await win.evaluate(() => window.__moa.store.getState().setTime(2));
await win.keyboard.press('Meta+b');
console.log('after Cmd+B (focus was on slider):', await state());
await win.keyboard.press('ArrowDown');
console.log('after Down:', await state());
await win.keyboard.press('Meta+Equal');
console.log('after Cmd+=:', await state());
await win.keyboard.press('Space');
await win.waitForTimeout(400);
console.log('after Space:', await state());
await win.keyboard.press('k');
// 2) menu Undo (as the native menu would send it)
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('menu:command', 'undo'));
await win.waitForTimeout(200);
console.log('after menu undo:', await state());
// 3) in the project-name text field, shortcuts must not fire
await win.click('.project-name');
await win.keyboard.press('q');
console.log('typing q in name field ->', await win.inputValue('.project-name'), await state());
await win.click('.preview-stage');
// 4) waveform on video clips
await win.waitForTimeout(1500);
const waves = await win.evaluate(() => [...document.querySelectorAll('.clip-wave canvas')].map((c) => {
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n;
}));
console.log('video waveform painted pixels:', waves);
await win.screenshot({ path: '/tmp/keys.png' });
await app.close();
