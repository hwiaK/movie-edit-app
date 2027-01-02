// ⌘F: finding clips by their words, going to them, replacing one / all, undo, compound clips, locked rows, file names.
// MOA_SHOT=dir also saves pictures.
import { _electron as electron } from 'playwright';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
// a Mac file name: Korean letters in pieces
const f = '/tmp/' + '한강 산책'.normalize('NFD') + '.mp4';
if (!fs.existsSync(f)) execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=30:d=20', '-f', 'lavfi', '-i', 'sine=d=20', '-pix_fmt', 'yuv420p', f]);
const app = await electron.launch({ args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '.'], env: { ...process.env, MOA_USER_DATA: '/tmp/moa-find-' + Date.now() } });
const win = await app.firstWindow();
await win.setViewportSize({ width: 1440, height: 900 });
let fails = 0;
const ok = (nm, c, x = '') => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'} ${nm} ${x}`); };
win.on('pageerror', (e) => ok('no page error', false, e.message));
await win.waitForSelector('.home'); await win.click('.big-create'); await win.waitForSelector('.editor');
const shot = (n) => process.env.MOA_SHOT && win.screenshot({ path: `${process.env.MOA_SHOT}/${n}.png` });
const st = (fn, a) => win.evaluate(`(${fn})(window.__moa.store.getState(), ${JSON.stringify(a ?? null)})`);
const texts = () => st((s) => s.project.tracks.flatMap((t) => t.clips).filter((c) => c.text).sort((a, b) => a.start - b.start).map((c) => c.text.content));
const time = () => st((s) => +s.time.toFixed(2));
const count = () => win.locator('.find-count').innerText();
const hits = () => win.locator('.find-hit').count();
const input = win.locator('.find-input'), to = win.locator('.find-to');

await win.evaluate(async (f) => {
  const { actions, store } = window.__moa;
  const [m] = await actions.importMedia([f]);
  for (let i = 0; i < 6; i++) actions.addMediaToTimeline(m, i * 20);
  const srt = [[1, '오늘은 모아를 소개해요'], [10, '모아는 무료예요'], [30, 'Hello moa\n반가워요'], [60, '다른 이야기'], [100, '모아 모아 끝 $1']]
    .map(([t, x], i) => `${i + 1}\n00:0${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')},000 --> 00:0${Math.floor((t + 3) / 60)}:${String((t + 3) % 60).padStart(2, '0')},000\n${x}\n`).join('\n');
  actions.importCaptionText(srt);
  store.getState().setTime(0); store.getState().select(null); store.getState().setZoom(60);
}, f);
ok('setup: 5 captions', (await texts()).length === 5, JSON.stringify(await texts()));

await win.keyboard.press('Control+f');
ok('⌘F opens it with the cursor in the box', await input.evaluate((e) => e === document.activeElement));
ok('no words yet: every clip is listed', (await hits()) === 11, await hits());
await shot('1-open');
await win.keyboard.type('모아');
ok('finds the clips', (await count()) === '– / 3' && (await hits()) === 3, await count());
ok('typing does not move the playhead', (await time()) === 0);
ok('found clips are lit on the timeline', (await win.locator('.clip.found').count()) >= 2);
await win.keyboard.press('Enter');
ok('Enter goes to the first', (await time()) === 1 && (await count()) === '1 / 3', `${await time()} ${await count()}`);
await win.keyboard.press('Enter'); await win.keyboard.press('Enter');
ok('Enter again: the third, far away', (await time()) === 100, await time());
await win.waitForTimeout(200);
const inView = () => win.waitForTimeout(200).then(() => win.evaluate(() => { const c = document.querySelector('.clip.found.selected')?.getBoundingClientRect(), s = document.querySelector('.tl-scroll').getBoundingClientRect(); return !!c && c.left > s.left + 140 && c.left < s.right && c.top >= s.top && c.bottom <= s.bottom; }));
ok('the timeline shows it, selected', await inView());
await shot('2-far');
await win.keyboard.press('Enter');
ok('goes round to the first', (await time()) === 1 && await inView(), await time());
await win.keyboard.press('Shift+Enter');
ok('⇧Enter goes back', (await time()) === 100);
await win.locator('.find-hit').nth(1).click();
ok('clicking a row goes there', (await time()) === 10 && await inView(), await time());
await input.fill('hello MOA 반가워요');
ok('capitals and line breaks do not matter', (await hits()) === 1);
await win.click('.find-opts button:has-text("Aa")');
ok('Aa: capitals matter', (await hits()) === 0 && await win.locator('.find-list .hint').isVisible());
await win.click('.find-opts button:has-text("Aa")');
await input.fill('한강');
ok('file names (Mac spelling) are found', (await hits()) === 6, await hits());
ok('file names are not replaced', await win.locator('.find-all').isDisabled());
await input.fill('(');
ok('special characters are just characters', (await hits()) === 0);

// replace one by one
await input.fill('모아'); await to.fill('무비');
await st((s) => s.setTime(0));
await win.click('.find-one');
ok('first press shows it', (await texts())[0].includes('모아') && (await time()) === 1);
await win.click('.find-one');
ok('second press changes it and goes on', (await texts())[0] === '오늘은 무비를 소개해요' && (await texts())[1].includes('모아') && (await time()) === 10, await time());
// replace all
const past = await st((s) => s.past.length);
await to.fill('$& 앱');
await win.click('.find-all');
ok('all changed, the new words are taken as typed', (await texts())[1] === '$& 앱는 무료예요' && (await texts())[4] === '$& 앱 $& 앱 끝 $1', JSON.stringify(await texts()));
ok('one undo step', (await st((s) => s.past.length)) === past + 1);
ok('says how many', (await win.locator('.toast').innerText()).startsWith('클립 2개에서 3곳을'), await win.locator('.toast').innerText());
await st((s) => s.undo());
ok('undo brings them back', (await texts())[4] === '모아 모아 끝 $1');
await shot('3-replace');

// locked row
await st((s) => s.update((p) => { p.tracks.find((t) => t.clips.some((c) => c.text)).locked = true; }));
ok('locked: found but not changed', (await hits()) === 2 && await win.locator('.find-all').isDisabled());
await st((s) => s.undo());

// inside a compound clip
await win.evaluate(() => { const s = window.__moa.store.getState(); s.setMulti(s.project.tracks.flatMap((t) => t.clips).filter((c) => c.text && c.start > 50).map((c) => c.id)); });
await win.locator('.ruler').click({ position: { x: 300, y: 10 } });
await win.evaluate(() => { const s = window.__moa.store.getState(); s.setMulti(s.project.tracks.flatMap((t) => t.clips).filter((c) => c.text && c.start > 50).map((c) => c.id)); });
await win.keyboard.press('Alt+KeyG');
ok('found inside a compound clip', (await hits()) === 2 && (await win.locator('.find-text small').innerText()).includes('묶음 1'));
await win.locator('.find-hit').nth(1).click();
ok('goes to where it is shown', (await time()) === 100, await time());
await shot('4-compound');
await to.fill('영화'); await win.click('.find-all');
const inner = () => st((s) => Object.values(s.project.compounds).flatMap((d) => d.tracks.flatMap((t) => t.clips)).map((c) => c.text?.content));
ok('replaced inside it', (await inner()).includes('영화 영화 끝 $1'), JSON.stringify(await inner()));
await input.fill('영화 끝');
await win.locator('.find-hit').first().dblclick();
ok('double click opens it with the clip selected', await st((s) => s.nest.length === 1 && s.project.tracks.flatMap((t) => t.clips).find((c) => c.id === s.selectedId)?.text?.content === '영화 영화 끝 $1'));
await win.keyboard.press('Control+BracketLeft');

// info board
await win.evaluate(() => { const { actions, store } = window.__moa; store.getState().setTime(40); actions.addBoard({ ...window.__moaBoards.defaultBoard('table'), title: '가격 비교', rows: [['이름', '가격'], ['모비', '무료']] }); });
await input.fill('가격'); await to.fill('값'); await win.click('.find-all');
ok('words in tables', await st((s) => { const b = s.project.tracks.flatMap((t) => t.clips).find((c) => c.board).board; return b.title === '값 비교' && b.rows[0][1] === '값' && b.rows[1][1] === '무료'; }));

// keys: Escape closes; words picked in the text box are looked for
await input.click(); await win.keyboard.press('Escape');
ok('Esc closes, nothing stays lit', (await win.locator('.find-panel').count()) === 0 && (await win.locator('.clip.found').count()) === 0);
await win.evaluate(() => { const s = window.__moa.store.getState(); s.select(s.project.tracks.flatMap((t) => t.clips).find((c) => c.text).id); });
await win.locator('#text-content-input').evaluate((e) => { e.focus(); e.setSelectionRange(4, 6); });
await win.keyboard.press('Control+f');
ok('⌘F with words picked in the text box', (await input.inputValue()) === '무비' && (await hits()) === 1, await input.inputValue());
// a long video: a thousand captions
await win.evaluate(() => window.__moa.store.getState().update((p) => { const t = p.tracks.find((t) => t.clips.some((c) => c.text)); const c0 = t.clips.find((c) => c.text); t.clips = Array.from({ length: 1500 }, (_, i) => ({ ...structuredClone(c0), id: 'n' + i, start: i * 2, duration: 1.8 })); }));
ok('1500 found, only those in view are drawn', (await count()).endsWith('/ 1500') && (await hits()) < 40, `${await count()} ${await hits()}`);
const t0 = Date.now(); await win.keyboard.press('Shift+Enter'); await win.waitForSelector('.find-hit.on');
ok('the chosen row is scrolled into view', true, Date.now() - t0 + 'ms');
await app.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
