// Original files that went away (disk unplugged, folder renamed): the automatic edit says so in plain words, and goes on
// once they are connected again. Needs espeak-ng, and root for the pretend disk in /Volumes.
import { _electron as electron } from 'playwright';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const D = '/tmp/moa-missing/', DISK = '/Volumes/T7시험'.normalize('NFC'), DIR = DISK + '/*원본 1/'.normalize('NFC');
for (const d of [D, DISK, DISK + ' 1']) fs.rmSync(d, { recursive: true, force: true });
fs.mkdirSync(D, { recursive: true });
fs.mkdirSync(DIR, { recursive: true });
const ff = (...a) => execFileSync(createRequire(import.meta.url)('ffmpeg-static'), ['-v', 'error', '-y', ...a], { stdio: 'inherit' });
execFileSync('espeak-ng', ['-w', D + 's.wav', 'Hello everyone and welcome back to the guitar lesson']);
ff('-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=30:d=6', '-i', D + 's.wav', '-af', 'apad', '-t', '6', '-pix_fmt', 'yuv420p', DIR + '영상 #1.mp4'.normalize('NFC'));
const app = await electron.launch({ args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', '.'], env: { ...process.env, MOA_USER_DATA: D + 'userdata' } });
const win = await app.firstWindow();
await win.setViewportSize({ width: 1280, height: 800 });
win.on('pageerror', (e) => console.log('[pageerror]', e.message));
let fails = 0;
const ok = (n, c, x = '') => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'} ${n} ${x}`); };
await win.waitForSelector('.home');
await win.click('.big-create');
await win.waitForSelector('.editor');
await win.evaluate(async (f) => {
  const { actions } = window.__moa;
  actions.addMediaToTimeline((await actions.importMedia([f]))[0], 0);
  window.__moaCaptions.useTestRecognizer(async (part) => ({ text: '안녕하세요.', chunks: [{ text: ' 안녕하세요.', timestamp: [0.1, Math.min(2, part.length / 16000)] }] }));
}, DIR + '영상 #1.mp4'.normalize('NFC'));
const place = () => win.evaluate(() => window.__moa.store.getState().project.media[0].path);
const banner = () => win.locator('.missing-media').count();
const focus = async () => { await win.evaluate(() => window.dispatchEvent(new Event('focus'))); await win.waitForTimeout(500); };
const start = async () => { await win.click('.ae-start'); await win.waitForTimeout(300); await win.waitForFunction(() => !window.__moa.store.getState().busy); };

// 1. disk unplugged while the project is open
fs.renameSync(DISK, D + 'away');
await win.click('.autoedit-card');
await start();
const said = await win.locator('.ae-missing').innerText().catch(() => '');
ok('unplugged disk is named in plain words', said.includes('외장하드 "T7시험"') && !/ENOENT|Error/.test(said), said.replace(/\n/g, ' '));
await win.screenshot({ path: D + 'dialog.png' });
await win.click('.modal-x');
ok('the notice at the top is there too', (await banner()) === 1);
await win.click('.autocut .tool-btn');
await win.click('.autocut-pop .primary');
await win.waitForTimeout(400);
ok('pause cutting changes nothing and shows no English error', await win.evaluate(() => window.__moa.store.getState().project.tracks[0].clips.length === 1 && !document.body.innerText.includes('ENOENT')));

// 2. plugged in again
fs.renameSync(D + 'away', DISK);
await focus();
ok('disk is back: notice gone by itself', (await banner()) === 0);

// 3. the Mac calls it "T7시험 1" and spells the folder in pieces
fs.renameSync(DISK, DISK + ' 1');
fs.renameSync(DISK + ' 1/*원본 1'.normalize('NFC'), DISK + ' 1/*원본 1'.normalize('NFD'));
await focus();
ok('same disk under another name is connected by itself', (await banner()) === 0 && (await place()).startsWith(DISK + ' 1/'), await place());

// 4. folder renamed, a file with the same name lies elsewhere too
fs.mkdirSync(D + 'new/딴것', { recursive: true });
fs.writeFileSync(D + 'new/딴것/영상 #1.mp4'.normalize('NFC'), 'x');
fs.renameSync(DISK + ' 1/*원본 1'.normalize('NFD'), D + 'new/*원본 1'.normalize('NFD'));
await app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); }, D + 'new');
await win.click('.autoedit-card');
await start();
const moved = await win.locator('.ae-missing').innerText().catch(() => '');
ok('moved folder: asks for the folder', moved.includes('폴더를 골라') && !moved.includes('외장하드'), moved.replace(/\n/g, ' '));
await win.click('.ae-missing button');
await win.waitForFunction(() => !document.querySelector('.ae-missing'));
ok('found in the right folder', (await place()).normalize('NFC') === D + 'new/*원본 1/영상 #1.mp4'.normalize('NFC'), await place());
await start();
ok('the automatic edit goes on', (await win.locator('.ae-start').count()) === 0, await win.locator('.autoedit-modal .err').innerText({ timeout: 200 }).catch(() => ''));
await app.close();
for (const d of [DISK, DISK + ' 1']) fs.rmSync(d, { recursive: true, force: true });
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
