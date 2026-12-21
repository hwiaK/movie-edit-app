// Compound clips (Final Cut ⌥G): group → exports the same picture and sound, open (double-click) → edit → ⌘[ back,
// undo, break apart (⇧⌘G) → the original clips come back.
import { _electron as electron } from 'playwright';
import { execFileSync } from 'node:child_process';
import ffmpeg from 'ffmpeg-static';
const [file = '/tmp/cmp/c6.mp4'] = process.argv.slice(2);
const app = await electron.launch({ args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', '.'], env: { ...process.env, MOA_USER_DATA: '/tmp/moa-cmp-' + Date.now() } });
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
  const s = store.getState;
  s().setTime(2); actions.splitAtPlayhead();
  s().setTime(4); actions.splitAtPlayhead();
  s().setTime(1); actions.addText('caption', '가나다 자막', true);
  s().setTime(4.5); actions.addText('plain', '위 글자');
  s().select(null);
}, file);
const desc = () => win.evaluate(() => window.__moa.store.getState().project.tracks.map((t) => t.kind + ':' + t.clips.map((c) => `${c.compound ? '[묶음]' : ''}${c.start.toFixed(2)}+${c.duration.toFixed(2)}@${c.in.toFixed(2)}`).join(' ')).join(' | '));
const exp = (out) => win.evaluate(async (o) => {
  const h = window.__moaExport(window.__moa.store.getState().project, { outPath: o, width: 640, height: 360, fps: 30, quality: 'high' }, () => {});
  await h.promise;
}, out);
const before = await desc();
console.log('before', before);
await exp('/tmp/cmp/a.mp4');
// select the first two main clips + the caption, ⌥G
await win.mouse.click(700, 880);
await win.evaluate(() => {
  const s = window.__moa.store.getState();
  const p = s.project;
  const main = p.tracks.find((t) => t.kind === 'video').clips;
  const cap = p.tracks.flatMap((t) => t.clips).find((c) => c.text?.isCaption);
  s.setMulti([main[0].id, main[1].id, cap.id]);
});
await win.keyboard.press('Alt+KeyG');
await win.waitForTimeout(300);
const after = await desc();
console.log('grouped', after);
ok('main = compound 0-4 + last clip', /^video:\[묶음\]0\.00\+4\.00@0\.00 4\.00\+2\.00@4\.00/.test(after));
ok('caption went inside', !/text:1\.00/.test(after) && /text:4\.50/.test(after));
await win.screenshot({ path: '/tmp/cmp/grouped.png' });
await exp('/tmp/cmp/b.mp4');
import { spawnSync } from 'node:child_process';
const p1 = spawnSync(ffmpeg, ['-hide_banner', '-i', '/tmp/cmp/a.mp4', '-i', '/tmp/cmp/b.mp4', '-lavfi', 'psnr', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
const ps = +(/average:([\d.inf]+)/.exec(p1)?.[1] ?? 0);
ok('same picture after grouping', ps > 35 || /inf/.test(p1), 'psnr ' + (/average:\S+/.exec(p1)?.[0]));
const va = spawnSync(ffmpeg, ['-hide_banner', '-i', '/tmp/cmp/a.mp4', '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
const vb = spawnSync(ffmpeg, ['-hide_banner', '-i', '/tmp/cmp/b.mp4', '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
const mv = (s) => +(/mean_volume: (-?[\d.]+)/.exec(s)?.[1] ?? -99);
ok('same sound after grouping', Math.abs(mv(va) - mv(vb)) < 0.5, `${mv(va)} / ${mv(vb)} dB`);
// flip the whole group
await win.evaluate(() => { const s = window.__moa.store.getState(); const c = s.project.tracks[0].clips[0]; s.select(c.id); s.setLeftTab('effect'); });
await win.click('.clipfx-item:has-text("좌우 뒤집기")');
ok('clip effect on a compound', await win.evaluate(() => window.__moa.store.getState().project.tracks[0].clips[0].flipH === true));
// open it
await win.dblclick('.clip.clip-compound');
await win.waitForSelector('.tl-path');
const inner = await desc();
console.log('inside', inner);
ok('opened: path bar + inner clips', /^video:0\.00\+2\.00@0\.00 2\.00\+2\.00@2\.00/.test(inner) && /text:1\.00/.test(inner));
await win.evaluate(() => { const s = window.__moa.store.getState(); s.update((p) => { for (const t of p.tracks) for (const c of t.clips) if (c.text) c.text.content = '고친 자막'; }); });
await win.keyboard.press('Control+BracketLeft');
await win.waitForTimeout(300);
ok('back out', !(await win.isVisible('.tl-path')));
const content = await win.evaluate(() => (() => { const p = window.__moa.store.getState().project; return p.compounds[p.tracks[0].clips[0].compound.ref].tracks.flatMap((t) => t.clips).find((c) => c.text).text.content; })());
ok('edit inside kept', content === '고친 자막', content);
await win.evaluate(() => window.__moa.store.getState().undo());
const undone = await win.evaluate(() => (() => { const p = window.__moa.store.getState().project; return p.compounds[p.tracks[0].clips[0].compound.ref].tracks.flatMap((t) => t.clips).find((c) => c.text).text.content; })());
ok('undo the inside edit in one step', undone === '가나다 자막', undone);
// break apart
await win.evaluate(() => { const s = window.__moa.store.getState(); s.select(s.project.tracks[0].clips[0].id); });
await win.keyboard.press('Control+Shift+KeyG');
await win.waitForTimeout(300);
const apart = await desc();
console.log('apart', apart);
ok('break apart → original clips', /^video:0\.00\+2\.00@0\.00 2\.00\+2\.00@2\.00 4\.00\+2\.00@4\.00/.test(apart) && /1\.00\+2\.50/.test(apart));
// saved file holds the whole project even while a compound is open
await win.evaluate(() => { const s = window.__moa.store.getState(); s.setMulti(s.project.tracks[0].clips.slice(0, 2).map((c) => c.id)); });
await win.keyboard.press('Alt+KeyG');
await win.dblclick('.clip.clip-compound');
await win.waitForSelector('.tl-path');
await win.keyboard.press('Control+KeyS');
await win.waitForTimeout(500);
const saved = await win.evaluate(async () => { const id = window.__moa.store.getState().project.id; return JSON.parse(await window.moa.loadProject(id)); });
ok('autosave while inside keeps the whole project', saved.tracks[0].clips[0].compound && saved.tracks[0].clips.length === 2, saved.tracks[0].clips.length);
await win.keyboard.press('Control+BracketLeft');
// shared like Final Cut: split the compound, open one half, edit → both halves change
await win.evaluate(() => { const { store, actions } = window.__moa; const s = store.getState(); s.select(s.project.tracks[0].clips[0].id); s.setTime(1); actions.splitAtPlayhead(); });
const halves = await win.evaluate(() => window.__moa.store.getState().project.tracks[0].clips.filter((c) => c.compound).map((c) => c.compound.ref));
ok('split → two clips showing the same compound', halves.length === 2 && halves[0] === halves[1]);
await win.dblclick('.clip.clip-compound >> nth=1');
await win.waitForSelector('.tl-path');
await win.evaluate(() => { const { store, actions } = window.__moa; store.getState().setTime(0.5); actions.addText('plain', '공유 확인'); });
await win.keyboard.press('Control+BracketLeft');
const shared = await win.evaluate(() => { const p = window.__moa.store.getState().project; const r = p.tracks[0].clips[0].compound.ref; return p.compounds[r].tracks.flatMap((t) => t.clips).some((c) => c.text?.content === '공유 확인'); });
ok('edit inside reaches every clip that uses it', shared);
await app.close();
process.exit(fails ? 1 : 0);
