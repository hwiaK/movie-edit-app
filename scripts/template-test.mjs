// Template smoke test: fills every built-in template with test media, renders a still of each, exports one.
import { _electron as electron } from 'playwright';
import path from 'node:path';
import fs from 'node:fs';

const [mediaDir = '/tmp/moa-test', outDir = '/tmp/moa-out-tpl'] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const app = await electron.launch({
  args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', '.'],
  env: { ...process.env, MOA_USER_DATA: path.join(outDir, 'userdata') },
});
const win = await app.firstWindow();
win.on('pageerror', (e) => console.log('[pageerror]', e.message));
win.on('console', (m) => { if (m.type() === 'error') console.log('[renderer error]', m.text()); });
await win.waitForSelector('.home');
const files = ['clip1.mp4', 'clip2.mp4', 'photo.png', 'odd.avi'].map((f) => path.join(mediaDir, f));
const ids = await win.evaluate(async (files) => {
  const m = window.__moa;
  window.__media = await m.importFiles(files);
  return m.builtinTemplates().map((t) => t.id);
}, files);
for (const id of ids) {
  await win.evaluate((id) => {
    const m = window.__moa;
    const tpl = m.builtinTemplates().find((t) => t.id === id);
    const filled = new Map();
    tpl.slots.forEach((s, i) => { if (s.kind === 'visual') filled.set(s.index, window.__media[i % window.__media.length]); });
    const p = m.projectFromTemplate(tpl, filled);
    m.store.getState().open(p);
    m.store.getState().setTime(Math.min(2.2, 1.0));
  }, id);
  await win.waitForTimeout(1200);
  await win.locator('.preview-canvas-wrap canvas').screenshot({ path: path.join(outDir, `${id}.png`) });
}
// save the last one as a user template and round-trip it
const rt = await win.evaluate(async () => {
  const m = window.__moa;
  const t = await m.templateFromProject(m.store.getState().project, '테스트 템플릿', '');
  const back = m.parseTemplate(JSON.stringify(t));
  return `${t.slots.length} slots, parsed=${!!back}`;
});
console.log('roundtrip', rt);
// export the travel template
const ok = await win.evaluate(async (out) => {
  const m = window.__moa;
  const tpl = m.builtinTemplates().find((t) => t.id === 'b-travel');
  const filled = new Map();
  tpl.slots.forEach((s, i) => filled.set(s.index, window.__media[i % window.__media.length]));
  const p = m.projectFromTemplate(tpl, filled);
  try {
    await window.__moaExport(p, { outPath: out, width: 720, height: 1280, fps: 30, quality: 'medium' }, () => {}).promise;
    return 'ok';
  } catch (e) { return 'fail ' + e.message; }
}, path.join(outDir, 'travel.mp4'));
console.log('export', ok);
await app.close();
