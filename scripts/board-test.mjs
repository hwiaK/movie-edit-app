// Info boards (표·자료): pasted-text parsing, each board kind drawn in the preview, reveal animation,
// tall-screen layouts, the left tab + right panel UI, and that an exported video shows the board.
import { _electron as electron } from 'playwright';
import path from 'node:path';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
const ff = createRequire(import.meta.url)('ffmpeg-static');
const [outDir = '/tmp/moa-boards'] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
for (const f of fs.readdirSync(outDir)) fs.unlinkSync(path.join(outDir, f));
const app = await electron.launch({
  executablePath: process.env.MOA_EXE || undefined,
  args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', ...(process.env.MOA_EXE ? [] : ['.'])],
  env: { ...process.env, MOA_USER_DATA: '/tmp/moa-boarddata' },
});
const win = await app.firstWindow();
await win.setViewportSize({ width: 1440, height: 900 });
win.on('pageerror', (e) => console.log('[pageerror]', e.message));
await win.waitForSelector('.home');
await win.click('.big-create');
await win.waitForSelector('.editor');
let fails = 0;
const ok = (name, cond, extra = '') => { if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'} ${name} ${extra}`); };
const shot = async (name) => {
  await win.waitForTimeout(500);
  const data = await win.evaluate(() => document.querySelector('.preview-canvas-wrap canvas').toDataURL('image/png'));
  fs.writeFileSync(path.join(outDir, name + '.png'), Buffer.from(data.split(',')[1], 'base64'));
};
/** share of preview pixels that are not the black background */
const inked = () => win.evaluate(() => {
  const c = document.querySelector('.preview-canvas-wrap canvas');
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let n = 0;
  for (let i = 0; i < d.length; i += 16) if (d[i] + d[i + 1] + d[i + 2] > 40) n++;
  return n / (d.length / 16);
});

// ---- 1. parsing pasted text ----
const parsed = await win.evaluate(() => {
  const P = window.__moaBoards.parseBoardText;
  return {
    md: P('## 카메라 비교\n\n| 항목 | **DJI** | 아이폰 |\n|---|:---:|---|\n| 무게 | 179g | 221g |\n| 가격 | 89만원 | 155만원 |\n\n참고: 2026년 기준'),
    tsv: P('이름\t점수\t등급\n철수\t90\tA\n영희\t85\tB'),
    csv: P('월,매출\n1월,120\n2월,150'),
    bullets: P('오늘의 요점:\n- 첫째, **조명**이 중요해요\n- 둘째, 소리를 먼저 챙겨요\n  - 무선 마이크 추천\n- 셋째, 짧게 자르기'),
    numbered: P('1. 대본 쓰기\n2. 촬영하기\n3. 편집하기'),
    arrow: P('기획 → 촬영 → 편집 → 업로드'),
    nums: P('유튜브: 45%\n인스타그램: 30%\n틱톡: 25%'),
    stepsWord: P('1단계: 준비\n2단계: 실행\n3단계: 점검'),
    empty: P('   \n  '),
  };
});
console.log(JSON.stringify(parsed));
ok('markdown table + title + bold removed', parsed.md.kind === 'table' && parsed.md.title === '카메라 비교' && parsed.md.rows.length === 3 && parsed.md.rows[0][1] === 'DJI' && parsed.md.rows[2][2] === '155만원');
ok('spreadsheet cells (tabs)', parsed.tsv.kind === 'table' && parsed.tsv.rows.length === 3 && parsed.tsv.rows[1][2] === 'A');
ok('comma separated', parsed.csv.kind === 'table' && parsed.csv.rows[2][1] === '150');
ok('bullets + title + sub item joined', parsed.bullets.kind === 'list' && parsed.bullets.title === '오늘의 요점' && parsed.bullets.rows.length === 3 && parsed.bullets.rows[1][0].includes('\n· 무선 마이크 추천') && parsed.bullets.rows[0][0] === '첫째, 조명이 중요해요');
ok('numbered list', parsed.numbered.kind === 'list' && parsed.numbered.rows.length === 3 && parsed.numbered.rows[0][0] === '대본 쓰기');
ok('arrow steps', parsed.arrow.kind === 'steps' && parsed.arrow.rows.length === 4 && parsed.arrow.rows[3][0] === '업로드');
ok('label: number → bar chart', parsed.nums.kind === 'bars' && parsed.nums.rows[0][0] === '유튜브' && parsed.nums.rows[0][1] === '45%');
ok('"1단계:" lines → steps', parsed.stepsWord.kind === 'steps' && parsed.stepsWord.rows[1][0] === '실행');
ok('empty text → nothing', parsed.empty === null);

// ---- 2. each kind in the preview (wide screen) ----
const kinds = ['table', 'list', 'steps', 'bars', 'pie'];
for (const k of kinds) {
  await win.evaluate((k) => {
    const { store, actions } = window.__moa;
    store.getState().setTime(0);
    store.getState().update((p) => { for (const t of p.tracks) t.clips = []; });
    actions.addBoard(window.__moaBoards.defaultBoard(k));
    store.getState().setTime(3);
  }, k);
  await shot('wide-' + k);
  const ink = await inked();
  ok(`${k} drawn`, ink > 0.08, ink.toFixed(3));
}
// themes
for (const th of ['dark', 'glass', 'paper', 'none']) {
  await win.evaluate((th) => {
    const { store, actions } = window.__moa;
    store.getState().update((p) => { for (const t of p.tracks) t.clips = []; });
    store.getState().setTime(0);
    actions.addBoard(window.__moaBoards.defaultBoard('table', { theme: th, accent: '#12A58C' }));
    store.getState().setTime(3);
  }, th);
  await shot('theme-' + th);
}

// ---- 3. reveal: fewer things drawn early on ----
await win.evaluate(() => {
  const { store, actions } = window.__moa;
  store.getState().update((p) => { for (const t of p.tracks) t.clips = []; });
  store.getState().setTime(0);
  actions.addBoard(window.__moaBoards.defaultBoard('bars', { theme: 'none', step: 0.6 }));
  store.getState().setTime(0.45);
});
await win.waitForTimeout(400);
const early = await inked();
await win.evaluate(() => window.__moa.store.getState().setTime(3.5));
await win.waitForTimeout(400);
const late = await inked();
ok('items appear one by one', late > early * 1.5, `${early.toFixed(3)} → ${late.toFixed(3)}`);

// ---- 4. long pasted content fits on screen; tall screen layouts ----
await win.evaluate(() => {
  const { store, actions } = window.__moa;
  store.getState().update((p) => { for (const t of p.tracks) t.clips = []; });
  store.getState().setTime(0);
  const rows = [['항목', '설명이 꽤 긴 칸', '세 번째 칸', '네 번째']];
  for (let i = 1; i <= 9; i++) rows.push([`${i}번 항목`, '이 칸에는 아주 긴 설명 문장이 들어가 있어서 화면을 넘칠 수 있어요', '값 ' + i, '확인']);
  actions.addBoard(window.__moaBoards.defaultBoard('table', { title: '내용이 많은 표', rows }));
  store.getState().setTime(4);
});
await shot('wide-big-table');
const edge = await win.evaluate(() => {
  const c = document.querySelector('.preview-canvas-wrap canvas');
  const g = c.getContext('2d');
  const col = (x) => { const d = g.getImageData(x, 0, 1, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 40) n++; return n; };
  return col(1) + col(c.width - 2);
});
ok('big table shrinks to fit (screen edges stay clear)', edge === 0, String(edge));

await win.evaluate(() => {
  const { store } = window.__moa;
  store.getState().update((p) => { p.width = 1080; p.height = 1920; });
});
for (const k of ['steps', 'pie', 'list']) {
  await win.evaluate((k) => {
    const { store, actions } = window.__moa;
    store.getState().update((p) => { for (const t of p.tracks) t.clips = []; });
    store.getState().setTime(0);
    actions.addBoard(window.__moaBoards.defaultBoard(k));
    store.getState().setTime(3);
  }, k);
  await shot('tall-' + k);
}

// ---- 5. UI: left tab and right panel ----
await win.evaluate(() => window.__moa.store.getState().update((p) => { p.width = 1920; p.height = 1080; }));
await win.evaluate(() => {
  const { store } = window.__moa;
  store.getState().update((p) => { for (const t of p.tracks) t.clips = []; });
  store.getState().setTime(0);
});
await win.click('.left-tabs button:has-text("표·자료")');
await win.waitForSelector('.board-tab');
await win.fill('.board-paste textarea', '| 메뉴 | 가격 |\n|---|---|\n| 아메리카노 | 4,500원 |\n| 라떼 | 5,000원 |');
await win.click('.board-paste button:has-text("붙여넣은 내용으로")');
await win.waitForSelector('.board-editor');
const added = await win.evaluate(() => {
  const p = window.__moa.store.getState().project;
  return p.tracks.flatMap((t) => t.clips).filter((c) => c.board).map((c) => c.board);
});
ok('pasted table added from the left tab', added.length === 1 && added[0].kind === 'table' && added[0].rows[2][0] === '라떼');
// edit a cell in the right panel
await win.fill('.board-grid tr:nth-child(2) td:nth-child(2) input', '4,000원');
// add a row
await win.click('.board-editor button:has-text("줄 추가")');
const edited = await win.evaluate(() => window.__moa.store.getState().project.tracks.flatMap((t) => t.clips).find((c) => c.board).board);
ok('cell edit + row added', edited.rows[1][1] === '4,000원' && edited.rows.length === 4);
await win.evaluate(() => window.__moa.store.getState().setTime(3));
await win.waitForTimeout(500);
await win.screenshot({ path: path.join(outDir, 'ui-content.png') });
// switch kind to a bar chart: the header row is dropped, prices become values
await win.click('.board-kind-seg button[title="막대 그래프"]');
const conv = await win.evaluate(() => window.__moa.store.getState().project.tracks.flatMap((t) => t.clips).find((c) => c.board).board);
ok('table → bar chart keeps the data', conv.kind === 'bars' && conv.rows[0][0] === '아메리카노' && conv.rows[0][1] === '4,000원');
await win.click('.insp-tabs button:has-text("디자인")');
await win.click('.board-theme:has-text("어둡게")');
await win.waitForTimeout(500);
await win.screenshot({ path: path.join(outDir, 'ui-design.png') });
await win.click('.left-tabs button:has-text("표·자료")');
await win.waitForTimeout(200);
await win.screenshot({ path: path.join(outDir, 'ui-lefttab.png') });

// ---- 6. export shows the board ----
const out = path.join(outDir, 'board.mp4');
const res = await win.evaluate(async (out) => {
  const { store } = window.__moa;
  store.getState().update((p) => { const c = p.tracks.flatMap((t) => t.clips).find((c) => c.board); c.board.kind = 'table'; c.board.rows = [['메뉴', '가격'], ['아메리카노', '4,500원'], ['라떼', '5,000원']]; c.board.theme = 'light'; });
  try { await window.__moaExport(store.getState().project, { outPath: out, width: 960, height: 540, fps: 15, quality: 'low' }, () => {}).promise; return 'ok'; } catch (e) { return String(e?.message ?? e); }
}, out);
ok('export runs', res === 'ok', res);
if (res === 'ok') {
  execFileSync(ff, ['-y', '-loglevel', 'error', '-ss', '3', '-i', out, '-frames:v', '1', path.join(outDir, 'export-frame.png')]);
  const raw = execFileSync(ff, ['-loglevel', 'error', '-ss', '3', '-i', out, '-frames:v', '1', '-vf', 'scale=96:54', '-f', 'rawvideo', '-pix_fmt', 'gray', '-']);
  const bright = [...raw].filter((v) => v > 200).length / raw.length;
  ok('exported frame shows the white card', bright > 0.03, bright.toFixed(3));
}
await app.close();
process.exit(fails ? 1 : 0);
