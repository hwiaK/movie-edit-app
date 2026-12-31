// Copy and paste in text fields through the Edit menu (that is what ⌘C and ⌘V do on a Mac): it must reach the field,
// and with no field active it must still go to the timeline. Needs /tmp/moa-test (scripts/make-test-media.mjs).
import { _electron as electron } from 'playwright';
const app = await electron.launch({ args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', '.'], env: { ...process.env, MOA_USER_DATA: '/tmp/moa-paste' + Date.now() } });
const win = await app.firstWindow();
win.on('pageerror', (e) => console.log('[pageerror]', e.message));
let fails = 0;
const ok = (n, c, x = '') => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'} ${n} ${x}`); };
const menu = async (label) => {
  await app.evaluate(({ Menu }, l) => { Menu.getApplicationMenu().items.flatMap((i) => i.submenu?.items ?? []).find((i) => i.label === l).click(); }, label);
  await win.waitForTimeout(250);
};
const clip = (t) => app.evaluate(({ clipboard }, t) => { if (t !== undefined) clipboard.writeText(t); return clipboard.readText(); }, t);
await win.waitForSelector('.home');
await win.click('.big-create');
await win.waitForSelector('.editor');
await win.evaluate(async () => {
  const { actions } = window.__moa;
  actions.addMediaToTimeline((await actions.importMedia(['/tmp/moa-test/clip1.mp4']))[0], 0);
});
const name = win.locator('.project-name');
await clip('붙인 이름');
await name.click();
await menu('모두 선택');
await menu('붙여넣기');
ok('paste reaches a text field', (await name.inputValue()) === '붙인 이름', await name.inputValue());
await menu('모두 선택');
await menu('복사');
await clip('') ;
await menu('복사');
ok('copy from a text field', (await clip()) === '붙인 이름', await clip());
await menu('잘라내기');
ok('cut from a text field', (await name.inputValue()) === '' && (await clip()) === '붙인 이름');
await menu('실행 취소');
ok('undo in a text field', (await name.inputValue()) === '붙인 이름', await name.inputValue());
// a key goes into a password field
await win.evaluate(() => { const i = document.createElement('input'); i.type = 'password'; i.id = 'pw'; document.body.append(i); i.focus(); });
await clip('AIza-test-key');
await menu('붙여넣기');
ok('paste a key', (await win.inputValue('#pw')) === 'AIza-test-key');
await win.evaluate(() => { document.getElementById('pw').remove(); const s = window.__moa.store.getState(); s.select(s.project.tracks[0].clips[0].id); });
const clips = () => win.evaluate(() => window.__moa.store.getState().project.tracks.flatMap((t) => t.clips).length);
const before = await clips();
await menu('복사');
await menu('붙여넣기');
ok('without a text field it still copies clips', (await clips()) === before + 1, `${before} -> ${await clips()}`);
await app.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
