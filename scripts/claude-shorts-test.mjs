// "Claude로 고르기": a fake Claude API server (ANTHROPIC_BASE_URL) checks the request and answers with picks.
// Checks: no key → key box; key saved; request has model/fallbacks/schema/captions; picks snap to captions; bad key → message.
import http from 'node:http';
import fs from 'node:fs';
import { _electron as electron } from 'playwright';
const [file = '/tmp/ac/long.mp4'] = process.argv.slice(2);
let last = null, mode = 'ok';
const srv = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    last = { url: req.url, headers: req.headers, body: JSON.parse(body || '{}') };
    if (mode === 'auth') { res.writeHead(401, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } })); }
    const picks = { picks: [
      { start: 40.2, end: 75.9, title: '손 모양부터 잡는 법', reason: '처음부터 따라 하기 쉬워요' },
      { start: 1.3, end: 33.0, title: 'F 마이너 3초 요약', reason: '첫 문장이 훅이에요' },
      { start: 50, end: 60, title: '겹치는 구간', reason: 'overlap' },
    ] };
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ id: 'msg_test', type: 'message', role: 'assistant', model: 'claude-opus-5-5', stop_reason: 'end_turn', stop_sequence: null,
      content: [{ type: 'text', text: JSON.stringify(picks) }], usage: { input_tokens: 10, output_tokens: 10 } }));
  });
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const port = srv.address().port;
const ud = '/tmp/moa-claudedata-' + Date.now();
const app = await electron.launch({ args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', '.'],
  env: { ...process.env, MOA_USER_DATA: ud, ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}` } });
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
  let t = 1;
  const lines = ['오늘은 F 마이너 코드를 배워 볼게요', '먼저 손 모양을 잡아 볼까요', '검지로 1번 줄을 눌러 줍니다', '이제 소리를 내 봅니다', '잘 되셨나요?'];
  for (let k = 0; t < 145; k++) { store.getState().setTime(t); actions.addText('caption', lines[k % lines.length], true); t += 2.6 + ((k % 5) === 4 ? 2.5 : 0.25); }
  store.getState().select(null);
}, file);
await win.click('.tl-toolbar button:has-text("쇼츠 만들기")');
await win.waitForSelector('.shorts-modal');
await win.click('.claude-btn');
ok('no key → key box', await win.isVisible('.claude-key'));
ok('nothing sent without key', last === null);
await win.fill('.claude-key input', 'sk-ant-test-key-1234');
await win.click('.claude-key button.primary');
await win.waitForSelector('.shorts-row small:has-text("Claude")', { timeout: 15000 });
const rows = await win.$$eval('.shorts-row', (l) => l.map((r) => r.querySelector('.shorts-time').textContent + ' | ' + r.querySelector('.shorts-title').value));
console.log(rows.join('\n'));
const b = last.body;
ok('request: model + fallbacks + schema', b.model === 'claude-opus-5-5' && b.fallbacks === 'default' && b.output_config?.format?.type === 'json_schema' && /server-side-fallback-2026-07-01/.test(last.headers['anthropic-beta'] ?? ''), JSON.stringify({ m: b.model, f: b.fallbacks, beta: last.headers['anthropic-beta'] }));
ok("request: key + captions", last.headers.authorization === 'Bearer sk-ant-test-key-1234' && /\[1\.0-3\.5\] 오늘은 F 마이너/.test(b.messages[0].content));
ok('two picks, overlap dropped', rows.length === 2, String(rows.length));
ok('titles from Claude', rows.some((r) => r.includes('F 마이너 3초 요약')) && rows.some((r) => r.includes('손 모양부터')));
const picks = await win.evaluate(() => [...document.querySelectorAll('.shorts-row .shorts-time')].map((e) => e.textContent));
ok('snapped to caption start', /^00:00/.test(picks[0]), picks.join(' / '));
const raw = fs.readFileSync(ud + '/claude-key.bin');
ok('key file exists', raw.length > 0, raw.includes('sk-ant-test') ? '(plain text: no OS keychain here)' : '(encrypted)');
await win.screenshot({ path: '/tmp/ac/claude-shorts.png' });
mode = 'auth';
await win.click('.claude-btn');
await win.waitForSelector('.hint.err', { timeout: 15000 });
const err = await win.textContent('.hint.err');
ok('bad key message', /키가 맞지 않아요/.test(err), err);
ok('rows kept after error', (await win.$$('.shorts-row')).length === 2);
await win.click('.claude-key button.link:has-text("지우기")');
await win.waitForTimeout(300);
ok('key removed', !fs.existsSync(ud + '/claude-key.bin'));
await win.click('.shorts-modal .wide-btn.primary');
await win.waitForSelector('.shorts-done', { timeout: 20000 });
const names = await win.evaluate(async () => (await window.moa.listProjects()).map((x) => x.name));
ok('shorts named by Claude titles', names.includes('F 마이너 3초 요약'), names.join(', '));
await app.close();
srv.close();
process.exit(fails ? 1 : 0);
