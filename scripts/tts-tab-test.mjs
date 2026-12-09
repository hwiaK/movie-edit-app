// Speech tab (voice list + preview, new text, existing text) and box selection that starts outside the clips.
import { _electron as electron } from 'playwright';
import fs from 'node:fs';
const [mediaDir = '/tmp/moa-test', outDir = '/tmp/moa-tts'] = process.argv.slice(2);
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
const app = await electron.launch({ args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', '.'], env: { ...process.env, MOA_USER_DATA: '/tmp/moa-ttsdata' } });
const win = await app.firstWindow();
await win.setViewportSize({ width: 1440, height: 900 });
win.on('pageerror', (e) => console.log('[pageerror]', e.message));
await win.waitForSelector('.home');
await win.click('.big-create');
await win.waitForSelector('.editor');
let fails = 0;
const ok = (name, cond, extra = '') => { if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'} ${name} ${extra}`); };
const st = (f) => win.evaluate(f);

await win.evaluate(async (dir) => {
  localStorage.removeItem('moa.ttsVoice');
  const { actions } = window.__moa;
  const ms = await actions.importMedia([dir + '/clip1.mp4', dir + '/clip2.mp4']);
  for (const m of ms) actions.addMediaToTimeline(m);
  actions.addText('plain', '안녕하세요 반가워요');
  window.__moa.store.getState().setTime(3);
  actions.addText('plain', 'second line');
  window.__moa.store.getState().select(null);
}, mediaDir);
await win.waitForTimeout(500);

// --- box selection starting below the last track
const box = await win.$eval('.tl-scroll', (el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
const lastRow = await win.$eval('.new-row', (el) => { const r = el.getBoundingClientRect(); return { y: r.y + r.height / 2 }; });
await win.mouse.move(box.x + 260, Math.min(box.y + box.h - 4, lastRow.y));
await win.mouse.down();
await win.mouse.move(box.x + 500, box.y + 40, { steps: 8 });
await win.mouse.move(box.x + 520, box.y + 30, { steps: 3 });
const during = await st(() => window.__moa.store.getState().multi.length);
await win.mouse.up();
ok('box select from empty row below tracks', during >= 2, `selected ${during}`);

// starting in the head column of the empty bottom row
await st(() => window.__moa.store.getState().select(null));
const head = await win.$eval('.new-row .track-head', (el) => { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
console.log('at head:', await win.evaluate(({x,y}) => { const e = document.elementFromPoint(x,y); return e.className + ' < ' + e.parentElement.className; }, head));
await win.mouse.move(head.x, head.y);
await win.mouse.down();
await win.mouse.move(box.x + 500, box.y + 40, { steps: 8 });
await win.mouse.move(box.x + 520, box.y + 30, { steps: 3 });
await win.waitForTimeout(300);
const during2 = await st(() => window.__moa.store.getState().multi.length);
console.log('scroll', await win.$eval('.tl-scroll', (e) => [e.scrollLeft, e.scrollTop, e.scrollHeight, e.clientHeight]), head, box);
console.log('marquee', await win.$eval('.marquee', (m) => m.getAttribute('style')).catch(() => 'none'));
await win.mouse.up();
ok('box select from left column', during2 >= 2, `selected ${during2}`);

// --- speech tab
await st(() => window.__moa.store.getState().select(null));
await win.click('.left-tabs button:has-text("음성")');
await win.waitForSelector('.voice-row', { timeout: 15000 });
const nAi = await win.$$eval('.voice-row', (l) => l.length);
ok('AI voices listed first', nAi === 10, `${nAi}`);
await win.screenshot({ path: outDir + '/tts-ai.png' });
await win.click('.tts-langs button:has-text("한국어")');
const nVoices = await win.$$eval('.voice-row', (l) => l.length);
ok('voice list shows', nVoices > 0, `${nVoices} voices`);
await win.screenshot({ path: outDir + '/tts-tab.png' });

// preview
await win.click('.voice-row >> nth=0 >> .voice-play');
await win.waitForFunction(() => document.querySelector('.voice-row.on .voice-play')?.textContent !== '…', null, { timeout: 15000 });
await win.waitForTimeout(300);
const playingIcon = await win.$eval('.voice-row.on .voice-play', (b) => b.innerHTML.includes('rect'));
ok('preview plays (pause icon)', playingIcon);

// new text
const before = await st(() => window.__moa.store.getState().project.tracks.flatMap((t) => t.clips).length);
await st(() => window.__moa.store.getState().setTime(6));
await win.fill('.tts-write textarea', '새로 쓴 문장을 읽어 주세요');
await win.click('.tts-write .wide-btn:has-text("미리 듣기")');
await win.waitForSelector('.tts-write .wide-btn:has-text("멈추기")', { timeout: 15000 });
ok('own-text preview plays', true);
await win.screenshot({ path: outDir + '/tts-own.png' });
await win.click('.tts-write .wide-btn.primary');
await win.waitForFunction((n) => window.__moa.store.getState().project.tracks.flatMap((t) => t.clips).length >= n + 2, before, { timeout: 20000 });
const r1 = await st(() => {
  const p = window.__moa.store.getState().project;
  const a = p.tracks.filter((t) => t.kind === 'audio').flatMap((t) => t.clips);
  const cap = p.tracks.flatMap((t) => t.clips).find((c) => c.text?.content === '새로 쓴 문장을 읽어 주세요');
  return { audio: a.map((c) => [c.start, c.duration]), cap: cap && [cap.start, cap.duration, cap.text.isCaption] };
});
ok('new text → voice + caption', r1.audio.some(([s]) => Math.abs(s - 6) < 0.01) && r1.cap && Math.abs(r1.cap[0] - 6) < 0.01 && r1.cap[2], JSON.stringify(r1));

// existing text
await win.click('.tts-mode button:has-text("있는 텍스트")');
const items = await win.$$eval('.tts-clip', (l) => l.map((x) => x.textContent));
ok('existing text list', items.length >= 3, JSON.stringify(items));
await win.click('.tts-existing .wide-btn:has-text("모두 풀기")');
await win.click('.tts-clip >> nth=0');
const nAudio = await st(() => window.__moa.store.getState().project.tracks.filter((t) => t.kind === 'audio').flatMap((t) => t.clips).length);
await win.click('.tts-existing .wide-btn.primary');
await win.waitForFunction((n) => window.__moa.store.getState().project.tracks.filter((t) => t.kind === 'audio').flatMap((t) => t.clips).length > n, nAudio, { timeout: 20000 });
ok('existing text → voice', true);
await win.screenshot({ path: outDir + '/tts-existing.png' });

// inspector button jumps to the tab with that clip ticked
const tid = await st(() => window.__moa.store.getState().project.tracks.flatMap((t) => t.clips).find((c) => c.text?.content === 'second line').id);
await win.evaluate((id) => { window.__moa.store.getState().select(id); window.__moa.store.getState().setLeftTab('text'); }, tid);
await win.click('.insp-tabs button:has-text("텍스트")');
await win.click('.speak-box .wide-btn');
await win.waitForSelector('.tts-clip.on');
const ticked = await win.$$eval('.tts-clip.on', (l) => l.map((x) => x.textContent));
ok('inspector opens speech tab with clip ticked', ticked.length === 1 && ticked[0].includes('second line'), JSON.stringify(ticked));

await app.close();
process.exit(fails ? 1 : 0);
