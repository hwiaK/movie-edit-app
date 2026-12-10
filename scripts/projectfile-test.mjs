// Project files: save .moa, save archive (media copied, relative paths), open a moved archive,
// relink missing media by folder, and open a .moa handed over by the OS (double-click).
import { _electron as electron } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
const [mediaDir = '/tmp/moa-test', root = '/tmp/pf'] = process.argv.slice(2);
fs.rmSync(root, { recursive: true, force: true });
fs.mkdirSync(root + '/src', { recursive: true });
for (const f of ['clip1.mp4', 'photo.png', 'music.mp3']) fs.copyFileSync(path.join(mediaDir, f), path.join(root, 'src', f));
const app = await electron.launch({ args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', '.'], env: { ...process.env, MOA_USER_DATA: root + '/userdata' } });
const win = await app.firstWindow();
await win.setViewportSize({ width: 1440, height: 900 });
win.on('pageerror', (e) => console.log('[pageerror]', e.message));
await win.waitForSelector('.home');
let fails = 0;
const ok = (n, c, x = '') => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'} ${n} ${x}`); };
const stub = (o) => app.evaluate(({ dialog }, o) => {
  if (o.save) dialog.showSaveDialog = async () => ({ canceled: false, filePath: o.save });
  if (o.open) dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [o.open] });
  if (o.box !== undefined) dialog.showMessageBox = async () => ({ response: o.box, checkboxChecked: false });
}, o);

await win.click('.big-create');
await win.waitForSelector('.editor');
await win.evaluate(async (dir) => {
  const { actions } = window.__moa;
  const ms = await actions.importMedia([dir + '/clip1.mp4', dir + '/photo.png', dir + '/music.mp3']);
  for (const m of ms) actions.addMediaToTimeline(m);
  actions.addText('plain', '파일 저장 테스트');
  window.__moa.store.getState().update((p) => { p.name = '여행 브이로그'; });
}, root + '/src');
const origId = await win.evaluate(() => window.__moa.store.getState().project.id);

// 1. plain .moa
await stub({ save: root + '/out/여행.moa' });
fs.mkdirSync(root + '/out');
await win.click('.save-file-btn');
await win.click('.ctx-menu >> text=프로젝트 파일로 저장');
await win.waitForTimeout(800);
const plain = JSON.parse(fs.readFileSync(root + '/out/여행.moa', 'utf8'));
ok('.moa saved with original paths', plain.media.length === 3 && plain.media.every((m) => m.path.startsWith(root + '/src/')), plain.media.map((m) => m.path).join(', '));

// 2. archive
await stub({ save: root + '/arch/여행 보관함' });
fs.mkdirSync(root + '/arch');
await win.evaluate(() => import('/src/renderer/lib/projectFile.ts').catch(() => null));
await win.click('.save-file-btn');
await win.click('.ctx-menu >> text=보관함으로 저장');
await win.waitForFunction(() => !window.__moa.store.getState().busy, null, { timeout: 30000 });
await win.waitForTimeout(500);
const archMoa = root + '/arch/여행 보관함/여행 보관함.moa';
const arch = fs.existsSync(archMoa) ? JSON.parse(fs.readFileSync(archMoa, 'utf8')) : null;
const copied = fs.existsSync(root + '/arch/여행 보관함/media') ? fs.readdirSync(root + '/arch/여행 보관함/media') : [];
ok('archive: relative paths + media copied', arch && arch.media.every((m) => m.path.startsWith('./media/')) && copied.length === 3, JSON.stringify(copied));

// 3. move the archive elsewhere and open it
fs.mkdirSync(root + '/moved');
fs.renameSync(root + '/arch/여행 보관함', root + '/moved/여행 보관함');
await stub({ open: root + '/moved/여행 보관함/여행 보관함.moa' });
await win.keyboard.press('Control+O').catch(() => {});
await win.evaluate(() => window.moa && null);
await win.click('.save-file-btn');
await win.click('.ctx-menu >> text=프로젝트 파일 열기');
await win.waitForTimeout(1200);
const r3 = await win.evaluate(() => { const p = window.__moa.store.getState().project; return { id: p.id, name: p.name, paths: p.media.map((m) => m.path), clips: p.tracks.flatMap((t) => t.clips).length }; });
ok('moved archive opens with media found', r3.paths.every((p) => p.includes('/moved/여행 보관함/media/')) && r3.clips >= 4 && r3.id !== origId, JSON.stringify(r3));
const list = await win.evaluate(() => window.moa.listProjects());
ok('opened copy is in the project list', list.some((x) => x.id === r3.id) && list.some((x) => x.id === origId), `${list.length} projects`);

// 4. originals moved: relink by choosing a folder
fs.renameSync(root + '/src', root + '/elsewhere');
await stub({ box: 0, open: root + '/elsewhere' });
await win.evaluate(() => window.moa.openProjectFile ? null : null);
await app.evaluate(({ dialog }, f) => {
  let n = 0;
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [n++ === 0 ? f.moa : f.dir] });
}, { moa: root + '/out/여행.moa', dir: root });
await win.click('.save-file-btn');
await win.click('.ctx-menu >> text=프로젝트 파일 열기');
await win.waitForTimeout(1500);
const r4 = await win.evaluate(() => window.__moa.store.getState().project.media.map((m) => m.path));
ok('missing media relinked from chosen folder', r4.length === 3 && r4.every((p) => p.startsWith(root + '/elsewhere/')), JSON.stringify(r4));

// 5. double-click in Finder (open-file) → opens
await app.evaluate(({ BrowserWindow }, f) => BrowserWindow.getAllWindows()[0].webContents.send('projectfile:openRequest', f), root + '/moved/여행 보관함/여행 보관함.moa');
await win.waitForTimeout(1500);
const r5 = await win.evaluate(() => window.__moa.store.getState().project.media.map((m) => m.path));
ok('open request from the OS opens the file', r5.every((p) => p.includes('/moved/')), JSON.stringify(r5));
await win.screenshot({ path: root + '/editor.png' });
await app.close();
process.exit(fails ? 1 : 0);
