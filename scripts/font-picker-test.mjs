// Font list: trying fonts keeps the list open where it was, and it opens again at the font in use.
// usage: node scripts/font-picker-test.mjs [screenshot.png]
import { _electron as electron } from 'playwright';
const app = await electron.launch({ args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', '.'], env: { ...process.env, MOA_USER_DATA: '/tmp/moa-fontpick-' + Date.now() } });
const win = await app.firstWindow();
win.setDefaultTimeout(8000);
let fails = 0;
const ok = (n, c, x = '') => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'} ${n} ${x}`); };
win.on('pageerror', (e) => { fails++; console.log('[pageerror]', e.message); });
await win.setViewportSize({ width: 1440, height: 1000 });
await win.click('.big-create');
await win.waitForSelector('.editor');
const font = () => win.evaluate(() => { const s = window.__moa.store.getState(); return s.project.tracks.flatMap((t) => t.clips).find((c) => c.id === s.selectedId).text.font; });
const top = () => win.evaluate(() => document.querySelector('.font-list').scrollTop);
const onVisible = () => win.evaluate(() => { const l = document.querySelector('.font-list').getBoundingClientRect(); const o = document.querySelector('.font-item.on')?.getBoundingClientRect(); return !!o && o.top >= l.top && o.bottom <= l.bottom; });
const addText = (t, s) => win.evaluate(([t, s]) => { const { actions, store } = window.__moa; store.getState().setTime(t); actions.addText('caption', s, true); return store.getState().selectedId; }, [t, s]);
const first = await addText(0, '가나다 하나');
await win.click('.inspector button:text-is("텍스트")');
await win.click('.font-current');
const seen = new Set();
for (const n of [40, 42, 43]) {
  await win.locator('.font-item').nth(n).scrollIntoViewIfNeeded();
  const before = await top();
  await win.locator('.font-item').nth(n).click();
  await win.waitForTimeout(300);
  ok(`font ${n}: list stays open in place`, (await win.locator('.font-pop').count()) === 1 && before > 0 && (await top()) === before, before);
  seen.add(await font());
}
ok('each click changes the text', seen.size === 3);
if (process.argv[2]) await win.screenshot({ path: process.argv[2] });
await win.click('.font-current');
ok('the button closes it', (await win.locator('.font-pop').count()) === 0);
await win.click('.font-current');
ok('opens again at the font in use', (await top()) > 0 && await onVisible());
await win.click('.font-pop .seg button:has-text("영문")');
await win.locator('.font-item').nth(30).click();
ok('English font keeps it open', (await win.locator('.font-pop').count()) === 1);
await addText(6, '둘');
await win.evaluate((id) => window.__moa.store.getState().select(id), first);
if (await win.locator('.font-pop').count()) await win.click('.font-current');
await win.click('.font-current');
ok('back on the first text: its font is in view', await onVisible());
await win.mouse.click(720, 300);
ok('a click elsewhere closes it', (await win.locator('.font-pop').count()) === 0);
await app.close();
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
