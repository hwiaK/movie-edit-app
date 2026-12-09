// Number boxes, rotation dial, clip length box, copy/paste settings dialog.
import { _electron as electron } from 'playwright';
import path from 'node:path';
import fs from 'node:fs';
const [mediaDir = '/tmp/moa-test', outDir = '/tmp/moa-insp'] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const app = await electron.launch({
  executablePath: process.env.MOA_EXE || undefined,
  args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', ...(process.env.MOA_EXE ? [] : ['.'])],
  env: { ...process.env, MOA_USER_DATA: '/tmp/moa-inspdata' },
});
const win = await app.firstWindow();
await win.setViewportSize({ width: 1440, height: 900 });
win.on('pageerror', (e) => console.log('[pageerror]', e.message));
await win.waitForSelector('.home');
await win.click('.big-create');
await win.waitForSelector('.editor');
const ok = (name, cond, extra = '') => console.log(`${cond ? 'PASS' : 'FAIL'} ${name} ${extra}`);
await win.evaluate(async (dir) => {
  const { actions } = window.__moa;
  const ms = await actions.importMedia([dir + '/clip1.mp4', dir + '/clip2.mp4', dir + '/photo.png']);
  for (const m of ms) actions.addMediaToTimeline(m);
}, mediaDir);
const clipsOf = () => win.evaluate(() => window.__moa.store.getState().project.tracks.find((t) => t.kind === 'video').clips);
let clips = await clipsOf();
await win.evaluate((id) => window.__moa.store.getState().select(id), clips[0].id);
await win.waitForSelector('.insp-body');
const rowBox = async (label) => {
  const rows = await win.$$('.insp-body .slider-row');
  for (const r of rows) if ((await (await r.$('.sl-label')).textContent()).trim() === label) return r.$('.num-box input');
  return null;
};
// type a scale of 150%
const scale = await rowBox('크기');
await scale.click();
await win.keyboard.press('Meta+A').catch(() => {});
await scale.fill('150');
await scale.press('Enter');
clips = await clipsOf();
ok('typed scale 150%', Math.abs(clips[0].transform.scale - 1.5) < 1e-6, String(clips[0].transform.scale));
// typing "s" in the box must not switch tools / trigger shortcuts
const x = await rowBox('가로 위치');
await x.click();
await x.fill('-20');
await win.keyboard.press('b');
const tool = await win.evaluate(() => window.__moa.store.getState().tool);
ok('shortcut ignored while typing', tool === 'select', tool);
await x.fill('-20');
await x.press('Enter');
clips = await clipsOf();
ok('typed position -20', Math.abs(clips[0].transform.x - 0.3) < 1e-6, String(clips[0].transform.x));
// arrow key step
const op = await rowBox('불투명도');
await op.click();
await op.press('ArrowDown');
await op.press('Enter');
clips = await clipsOf();
ok('arrow down opacity 99%', Math.abs(clips[0].transform.opacity - 0.99) < 1e-6, String(clips[0].transform.opacity));
// rotation dial: click right side = 90°
const dial = await win.$('.insp-body .dial');
const db = await dial.boundingBox();
await win.mouse.click(db.x + db.width - 2, db.y + db.height / 2);
clips = await clipsOf();
ok('dial right = 90°', Math.abs(clips[0].transform.rotation - 90) <= 3, String(clips[0].transform.rotation));
await win.click('.dial-quick button:has-text("↺")');
await win.click('.dial-quick button:has-text("↺")');
await win.click('.dial-quick button:has-text("↺")');
clips = await clipsOf();
ok('rotate left 3x = -180', Math.abs(Math.abs(clips[0].transform.rotation) - 180) <= 3, String(clips[0].transform.rotation));
await win.evaluate(() => window.__moa.store.getState().update((p) => { p.tracks[0].clips[0].transform.rotation = -90; }));
await win.screenshot({ path: path.join(outDir, 'inspector.png') });
// clip length box (on the photo)
const photoIdx = await win.evaluate(() => { const p = window.__moa.store.getState().project; const img = p.media.find((m) => m.kind === 'image'); return p.tracks.find((t) => t.kind === 'video').clips.findIndex((c) => c.mediaId === img.id); });
await win.evaluate((id) => window.__moa.store.getState().select(id), clips[photoIdx].id);
await win.waitForTimeout(200);
const dur = await win.$('.dur-box input');
await dur.click();
await dur.fill('7.5');
await dur.press('Enter');
clips = await clipsOf();
ok('photo length typed 7.5s', Math.abs(clips[photoIdx].duration - 7.5) < 1e-6, String(clips[photoIdx].duration));
// copy settings from clip 1, paste onto clip 2 and photo via dialog
await win.evaluate((id) => window.__moa.store.getState().update((p) => { p.tracks[0].clips[0].filter.brightness = 0.4; p.tracks[0].clips[0].blend = 'screen'; }), null);
await win.evaluate((id) => window.__moa.store.getState().select(id), clips[0].id);
await win.click('.attr-bar button:has-text("설정 복사")');
await win.evaluate((ids) => window.__moa.store.getState().setMulti(ids), [clips[1].id, clips[2].id]);
await win.keyboard.press('Meta+Shift+V').catch(() => {});
await win.waitForTimeout(300);
if (!(await win.$('.attr-modal'))) await win.evaluate(() => window.__moa.store.getState().setAttrDialog(true));
await win.waitForSelector('.attr-modal');
await win.screenshot({ path: path.join(outDir, 'attr-dialog.png') });
const labels = await win.$$eval('.attr-cats .check', (l) => l.map((x) => (x.querySelector('input').checked ? '☑' : '☐') + x.textContent));
console.log('  cats:', labels.join(' | '));
await win.click('.attr-modal .wide-btn.primary');
clips = await clipsOf();
ok('pasted transform to clip2', clips[1].transform.scale === 1.5 && clips[1].transform.rotation === -90, JSON.stringify(clips[1].transform));
ok('pasted filter+blend to photo', clips[2].filter.brightness === 0.4 && clips[2].blend === 'screen', JSON.stringify([clips[2].filter.brightness, clips[2].blend]));
await app.close();
