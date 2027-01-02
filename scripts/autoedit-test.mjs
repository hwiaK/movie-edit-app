// The automatic edit for talking videos, start to end, without internet: a synthetic Korean lesson with a retake, a
// false start, a filler and pauses; a stand-in recogniser with sloppy word times (like the real one); a fake server in
// place of ChatGPT / Gemini / Ollama. Checks the suggestions, every way to ask an AI, and that the cuts are clean.
// usage: node scripts/autoedit-test.mjs   (needs ffmpeg-static and espeak-ng; builds its media in /tmp/ae)
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { _electron as electron } from 'playwright';
const ffmpeg = createRequire(import.meta.url)('ffmpeg-static');
const ff = (...a) => execFileSync(ffmpeg, ['-v', 'error', '-y', ...a]);
let fails = 0;
const ok = (nm, c, x = '') => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'} ${nm} ${x}`); };

// --- the lesson: [spoken, pause after]
const D = '/tmp/ae';
fs.mkdirSync(D, { recursive: true });
const SAY = [
  ['안녕하세요 오늘은 기타를 배워 보겠습니다.', 1.2],
  ['먼저 왼손으로 코드를', 1.0], // 2 false start
  ['먼저 왼손으로 코드를 잡아 보겠습니다.', 0.8],
  ['음', 0.9], // 4 filler
  ['검지로 일번 줄을 눌러 주세요.', 0.5],
  ['중지로 이번 줄을 눌러 주세요.', 0.6], // 6 said on purpose, alike
  ['이 코드는 아주 자주 쓰는 코두입니다.', 1.1], // 7 retake (wrong)
  ['이 코드는 아주 자주 쓰는 코드입니다.', 1.4],
  ['그럼 다음 시간에 만나요.', 1.0],
];
let at = 0.8;
const truth = [];
const parts = [];
ff('-f', 'lavfi', '-i', 'anullsrc=r=16000:cl=mono', '-t', String(at), `${D}/lead.wav`);
parts.push('lead.wav');
SAY.forEach(([text, pause], i) => {
  execFileSync('espeak-ng', ['-v', 'ko', '-s', '150', '-w', `${D}/s${i}.wav`, text]);
  ff('-i', `${D}/s${i}.wav`, '-af', 'silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse', '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', `${D}/t${i}.wav`);
  const dur = (fs.statSync(`${D}/t${i}.wav`).size - 78) / 32000;
  ff('-f', 'lavfi', '-i', 'anullsrc=r=16000:cl=mono', '-t', String(pause), `${D}/q${i}.wav`);
  parts.push(`t${i}.wav`, `q${i}.wav`);
  truth.push({ text, s: at, e: at + dur });
  at += dur + pause;
});
fs.writeFileSync(`${D}/list.txt`, parts.map((p) => `file '${p}'`).join('\n'));
ff('-f', 'concat', '-i', `${D}/list.txt`, `${D}/voice.wav`);
// a little room noise, as in a real recording
ff('-f', 'lavfi', '-i', `testsrc2=s=640x360:r=30:d=${at}`, '-i', `${D}/voice.wav`, '-f', 'lavfi', '-i', `anoisesrc=c=pink:a=0.002:d=${at}`, '-filter_complex', '[1:a]aresample=48000[v];[2:a]aresample=48000[n];[v][n]amix=inputs=2:normalize=0[a]', '-map', '0:v', '-map', '[a]', '-t', String(at), '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', `${D}/talk.mp4`);

// --- fake AI servers
const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const { privateKey: wrongKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const b64 = (x) => Buffer.from(x).toString('base64url');
const seen = { authorize: [], token: [], responses: [], revoke: 0, gemini: [], ollama: [] };
let base = '', mode = 'ok', nonce = '', challenge = '', refreshN = 0;
const idToken = (over = {}) => {
  const h = b64(JSON.stringify({ alg: 'RS256', kid: 'k1' })), p = b64(JSON.stringify({ iss: 'https://auth.openai.com', aud: 'oaiapp_test', exp: Date.now() / 1000 + 3600, nonce, sub: 'user_1', email: 'me@example.com', ...over }));
  return `${h}.${p}.${crypto.sign('sha256', Buffer.from(`${h}.${p}`), mode === 'forged' ? wrongKey : privateKey).toString('base64url')}`;
};
const ANSWER = { part: 1, fix: [{ n: 8, text: '이 코드는 아주 자주 쓰는 F 코드입니다.' }, { n: 5, text: '전혀 다른 말을 여기에 새로 지어서 써 버린 문장입니다' }], cut: [{ n: 1, part: '안녕하세요', why: '인사 줄이기' }, { n: 99, part: '', why: '없는 문장' }], emph: [{ n: 8, text: '자주 쓰는 코드' }] };
const srv = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    const u = new URL(req.url, base);
    const json = (o, c = 200) => { res.writeHead(c, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (u.pathname === '/api/accounts/authorize') {
      const q = Object.fromEntries(u.searchParams);
      seen.authorize.push(q);
      nonce = q.nonce; challenge = q.code_challenge;
      const back = new URL(q.redirect_uri);
      if (mode === 'deny') { back.searchParams.set('error', 'access_denied'); back.searchParams.set('state', q.state); } else {
        back.searchParams.set('code', 'code1'); back.searchParams.set('state', q.state); back.searchParams.set('client_id', 'oaiapp_test');
      }
      // someone else's answer with a wrong state must be ignored
      const bad = new URL(back); bad.searchParams.set('state', 'evil');
      return fetch(bad).then((r) => { seen.badState = r.status; res.writeHead(302, { location: back.href }).end(); });
    }
    if (u.pathname === '/api/accounts/oauth/token') {
      const q = Object.fromEntries(new URLSearchParams(body));
      seen.token.push(q);
      if (q.grant_type === 'authorization_code') {
        if (crypto.createHash('sha256').update(q.code_verifier).digest('base64url') !== challenge) return json({ error: 'invalid_grant' }, 400);
        return json({ access_token: 'at1', refresh_token: 'rt1', id_token: idToken(), expires_in: mode === 'short' ? 10 : 3600, scope: mode === 'noplan' ? 'openid email' : 'openid email offline_access resource.invoke chatgpt.tokens.use.direct' });
      }
      refreshN++;
      return mode === 'dead' ? json({ error: 'refresh_token_reused' }, 400) : json({ access_token: 'at2', refresh_token: 'rt2', expires_in: 3600 });
    }
    if (u.pathname === '/.well-known/openid-configuration') return json({ jwks_uri: base + '/jwks', revocation_endpoint: base + '/revoke' });
    if (u.pathname === '/jwks') return json({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1' }] });
    if (u.pathname === '/revoke') { seen.revoke++; return res.writeHead(200).end(); }
    if (u.pathname === '/v1/models') return json({ models: [{ slug: 'hidden', visibility: 'hide' }, { slug: 'gpt-a', display_name: 'GPT A', visibility: 'list' }, { slug: 'gpt-b', display_name: 'GPT B', visibility: 'list' }] });
    if (u.pathname === '/v1/responses') {
      seen.responses.push({ auth: req.headers.authorization, body: JSON.parse(body) });
      if (mode === 'limit') return json({ error: { code: 'subscription_sharing_usage_limit_exceeded' } }, 429);
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const t = '```json\n' + JSON.stringify(ANSWER) + '\n```';
      const ev = (o) => res.write(`event: ${o.type}\ndata: ${JSON.stringify(o)}\n\n`);
      for (let i = 0; i < t.length; i += 7) ev({ type: 'response.output_text.delta', delta: t.slice(i, i + 7) });
      if (mode !== 'broken') ev({ type: 'response.completed', response: {} });
      return res.end();
    }
    if (u.pathname === '/v1beta/models') return json({ models: ['gemini-2.5-flash', 'gemini-3.8-flash', 'gemini-3.5-flash', 'gemini-3.8-flash-image'].map((n) => ({ name: 'models/' + n })) });
    if (u.pathname.startsWith('/v1beta/models/')) {
      seen.gemini.push(u.pathname);
      if (u.pathname.includes('3.8')) return json({ error: { message: 'quota' } }, 429);
      return json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(ANSWER) }] } }] });
    }
    if (u.pathname === '/api/tags') return json({ models: [{ name: 'gemma:test' }] });
    if (u.pathname === '/api/chat') { seen.ollama.push(JSON.parse(body)); const t = JSON.stringify(ANSWER); return res.end([t.slice(0, 40), t.slice(40)].map((c) => JSON.stringify({ message: { content: c } })).join('\n') + '\n'); }
    res.writeHead(404).end();
  });
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
base = `http://127.0.0.1:${srv.address().port}`;

const ud = '/tmp/moa-aedata-' + Date.now();
const app = await electron.launch({ args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', '.'], env: { ...process.env, MOA_USER_DATA: ud, MOA_AI_TEST_BASE: base } });
const win = await app.firstWindow();
await win.setViewportSize({ width: 1440, height: 900 });
win.on('pageerror', (e) => { fails++; console.log('[pageerror]', e.stack); });
await win.waitForSelector('.home');
await win.click('.big-create');
await win.waitForSelector('.editor');

// --- text rules on their own
const unit = await win.evaluate(() => {
  const { makeSentences, findMistakes, parseAnswer, buildPrompts, settleRepeats } = window.__moaAutoEdit;
  const mk = (lines) => { let t = 0; return makeSentences(lines.flatMap((l) => { const w = l.split(' ').map((x, i) => ({ t: (i ? ' ' : ' ') + x, s: (t += 0.3), e: t + 0.28 })); t += 1; return w; })); };
  const cuts = (lines, kind) => { const l = mk(lines); findMistakes(l, kind); return l.map((x) => (x.cut ? (x.cut.on ? 'C' : 'm') : '-') + x.parts.filter((p) => p.on).length).join(' '); };
  return {
    parallel: cuts(['검지로 1번 줄을 눌러 주세요.', '검지로 2번 줄을 눌러 주세요.'], 'lesson'),
    fingers: cuts(['검지로 줄을 눌러 주세요.', '중지로 줄을 눌러 주세요.'], 'lesson'),
    count: cuts(['하나 둘 셋 넷', '하나 둘 셋 넷'], 'lesson'),
    twice: cuts(['오늘은 기타를 오늘은 기타를 배워 봅시다.'], 'lesson'),
    cue: cuts(['이 회사는 작년에 백억', '아 다시 말할게요', '이 회사는 작년에 이백억을 벌었습니다.'], 'info'),
    hanging: cuts(['첫 번째는 빛을.', '첫 번째는 빛의 방향을 확인하는 것입니다.'], 'lesson'),
    reworded: cuts(['오늘 배운 세 가지를', '오늘 배운 내용을 정리해 보겠습니다.'], 'lesson'),
    goesOn: cuts(['기타를 이렇게 잡고', '기타를 이렇게 치면 소리가 납니다.'], 'lesson'),
    again: cuts(['이제 줄을 튕겨 보세요.', '다시 해 볼게요.', '소리가 잘 나죠.'], 'lesson'),
    hums: cuts(['응 음.', '응.', '맞아요.'], 'lesson'),
    // half a second between the tries and no full stop
    close: (() => { let t = 0; const l = makeSentences('첫번째는 빛을 | 첫번째는 빛의 방향을 봅니다'.split(' ').flatMap((w) => { if (w === '|') { t += 0.5; return []; } const s = t; t += 0.3; return [{ t: ' ' + w, s, e: t }]; })); findMistakes(l, 'lesson'); return l.map((x) => (x.cut?.on ? 'C' : '-') + x.heard).join('/'); })(),
    // "나옵니다" timed over the pause and the "음" after it
    over: (() => {
      const db = new Float32Array(200).fill(-70); db.fill(-20, 20, 60); db.fill(-20, 130, 149);
      return [2.98, 2.86].map((x) => window.__moaAutoEdit.tightenWords([['얼굴이', 0.4, 0.8], ['나옵니다', 0.8, x], ['음', x, 2.98]].map(([t, s, e]) => ({ t, s, e })), { db, pcm: new Float32Array(0), ranges: [{ t0: 0, t1: 4 }], edges: new Set() }).map((w) => `${w.t}@${w.s.toFixed(1)}-${w.e.toFixed(1)}`).join(' ')).join('/');
    })(),
    english: cuts(['I am playing guitar.', 'It is a nice morning.'], 'info'),
    far: cuts(['물을 하루에 이 리터 드세요 건강에 좋아요.', '운동도 중요합니다.', '잠도 푹 자야 해요.', '밥은 천천히 드세요.', '스트레스를 줄이세요.', '물을 하루에 이 리터 드세요 건강에 좋아요.'], 'info'),
    // times as the large Whisper model gave them: "목을" of the first try landed after the pause
    moved: (() => {
      const l = makeSentences(settleRepeats([['먼저', 4.86, 5.04], ['왼손으로', 5.04, 5.44], ['기타의', 5.48, 5.8], ['목을', 6.98, 7.2], ['먼저', 7.2, 7.48], ['왼손으로', 7.48, 8.06], ['기타의', 8.12, 8.48], ['목을', 8.48, 8.84], ['편하게', 8.84, 9.24]].map(([t, s, e]) => ({ t: ' ' + t, s, e }))));
      findMistakes(l, 'lesson');
      return l.map((x) => `${x.cut?.on ? 'C' : '-'}${x.heard}@${x.s}`).join('/');
    })(),
    parse: [parseAnswer('네! 여기 있어요 {참고}\n```json\n{"part":1,"fix":[],"cut":[{"n":"3","part":"","why":"중복 } 문장"},],"emph":[]}\n```\n도움이 되셨길')?.cut.length, parseAnswer('{“fix”: [], “cut”: [{“n”: 2, “why”: “x”}]}')?.cut[0].n, parseAnswer('없어요')],
    // what the AI sends back: every line, corrected, with places to break, and lines that belong together
    ai: (() => {
      const { applyAnswer, reflow, timedText, captionLines } = window.__moaAutoEdit;
      const l = mk(['에프 코두를 자브면 소리가 나는데', '줄이 안 울려요 그럼 손목을 조금 내려 주세요', '이건 그대로 둡니다.']);
      const used = applyAnswer(l, parseAnswer(JSON.stringify({ part: 1, lines: [{ n: 1, text: 'F 코드를 잡으면 / 소리가 나는데', next: true }, { n: 2, text: '줄이 안 울려요. 그럼 손목을 / 조금 내려 주세요.' }, { n: 3, text: '완전히 새로 지어낸 다른 이야기를 길게 씁니다.' }], cut: [], emph: [] })));
      const r = reflow(l);
      return { used, text: r.map((x) => `${x.n} ${x.text}`), last: r[1].s > r[0].e && r[1].words[0].t.trim(), lines: r.flatMap((x) => captionLines(timedText(x), 26).map((y) => y.text)) };
    })(),
    joined: (() => { const l = mk(['이제 손목을', '조금만 내려 주세요.', '좋아요.']); findMistakes(l, 'lesson'); return window.__moaAutoEdit.joinUnfinished(l).map((x) => `${x.n} ${x.heard}`).join('/'); })(),
    breaks: ['그래서 왼손 검지를 이용해서 첫 번째 줄을 눌러 주시면 소리가 훨씬 깨끗하게 날 수 있습니다.', '기타를 처음 배우는 분들이 제일 많이 하는 실수가 바로 이겁니다.'].map((t) => window.__moaAutoEdit.captionLines(t.split(' ').map((text, i) => ({ text, s: i * 0.3, e: i * 0.3 + 0.28 })), 26).map((x) => x.text)),
    topic: [window.__moaAutoEdit.parseTopic('```json\n{"topic":"기타","terms":["타브"],"wrong":[{"heard":"탑","right":"타브"},{"heard":1}]}\n```'), buildPrompts(mk(['탑을 보세요.']), 'lesson', true, 600, { hint: '통기타', terms: ['타브'], wrong: [{ heard: '탑', right: '타브' }] })[0].prompt],
    parts: buildPrompts(mk(Array.from({ length: 60 }, (_, i) => `문장 번호 ${i} 입니다 그래서 이렇게 말합니다.`)), 'info', true, 600).map((p) => [p.from, p.to]),
  };
});
ok('steps that differ on purpose are not cut', !/C/.test(unit.parallel + unit.fingers), unit.parallel + ' / ' + unit.fingers);
ok('word on the wrong side of the pause put back', unit.moved === 'C먼저 왼손으로 기타의 목을@4.86/-먼저 왼손으로 기타의 목을 편하게@6.98', unit.moved);
ok('counting in is not cut', !/C/.test(unit.count), unit.count);
ok('words said twice: first try cut', unit.twice === '-1', unit.twice);
ok('failed try + "다시 말할게요" cut', unit.cue === 'C0 C0 -0', unit.cue);
ok('unfinished try cut, whatever full stop it got', unit.hanging === 'C0 -0' && unit.reworded === 'C0 -0', unit.hanging + ' / ' + unit.reworded);
ok('a sentence that goes on, or is shown again, is not cut', !/C/.test(unit.goesOn + unit.again), unit.goesOn + ' / ' + unit.again);
ok('"응 음" cut, "응" alone not', unit.hums === 'C0 -0 -0', unit.hums);
ok('new try after half a second is its own sentence', unit.close === 'C첫번째는 빛을/-첫번째는 빛의 방향을 봅니다', unit.close);
ok('a sound after the pause goes to the word after it', unit.over === Array(2).fill('얼굴이@0.4-0.8 나옵니다@0.8-1.2 음@2.6-3.0').join('/'), unit.over);
ok('English "-ing" is no NG', !/[Cm]/.test(unit.english), unit.english);
ok('same point much later: only shown', /m0$/.test(unit.far) && !/C/.test(unit.far), unit.far);
ok('answers with chatter, commas, curly quotes', unit.parse[0] === 1 && unit.parse[1] === 2 && unit.parse[2] === null, JSON.stringify(unit.parse));
ok('AI: words corrected, invented line refused', unit.ai.used.fix === 2 - 1 && unit.ai.used.read === 2 && unit.ai.used.skipped === 1 && unit.ai.text[0].includes('F 코드를 잡으면'), JSON.stringify(unit.ai));
ok('AI: lines joined and split at the ends of sentences', unit.ai.text.length === 3 && unit.ai.text[0].endsWith('울려요.') && unit.ai.text[1] === '2 그럼 손목을 조금 내려 주세요.' && unit.ai.last === '그럼');
ok('a stop in the middle of a sentence does not end it', unit.joined === '1 이제 손목을 조금만 내려 주세요./2 좋아요.', unit.joined);
ok('caption lines end at natural places', unit.breaks.flat().every((x) => x.length <= 26 && x.length > 5 && !/(첫|번째|제일|훨씬|바로|배우는)$/.test(x) && !/^(수|주시면|번째|줄을|있습니다)/.test(x)), JSON.stringify(unit.breaks));
ok('topic and terms go into the question', unit.topic[0].wrong.length === 1 && /통기타/.test(unit.topic[1]) && /탑 → 타브/.test(unit.topic[1]), JSON.stringify(unit.topic[0]));
ok('long transcript is split without gaps', unit.parts.length > 2 && unit.parts.every((p, i) => i === 0 || p[0] === unit.parts[i - 1][1] + 1), JSON.stringify(unit.parts));

// --- a file whose sound begins half a second after its picture: a beep 1 s into the sound is at 1.5 s of the video
ff('-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=30:d=6', '-itsoffset', '0.5', '-f', 'lavfi', '-i', "aevalsrc='0.5*sin(2*PI*440*t)*between(t,1,1.2)':s=48000:d=5", '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', `${D}/late.mp4`);
const beep = await win.evaluate(async (f) => {
  const first = (v, hop, lim) => v.findIndex((x) => x > lim) * hop;
  const seg = (a) => ({ path: f, in: a, out: 5, start: 0, speed: 1, volume: 1, fadeIn: 0, fadeOut: 0 });
  return [first(await window.moa.timelinePcm(6, [seg(0)]), 1 / 16000, 0.1), 1 + first(await window.moa.timelinePcm(6, [seg(1)]), 1 / 16000, 0.1), first(await window.moa.levels(f), 0.02, -20)];
}, `${D}/late.mp4`);
ok('sound that starts late in the file keeps its place', beep.every((x) => Math.abs(x - 1.5) < 0.05), beep.map((x) => x.toFixed(2)).join(' '));

// --- the whole way
await win.evaluate(async ([file, truth]) => {
  const { actions, store } = window.__moa;
  const [m] = await actions.importMedia([file]);
  actions.addMediaToTimeline(m, 0);
  store.getState().select(null);
  let full = null;
  const real = window.__moaCollectAudio;
  window.__moaCaptions.useTestRecognizer(async (part, opts) => {
    if (opts.return_timestamps !== 'word') throw new Error('words wanted');
    full ??= await window.moa.timelinePcm(m.duration, real(store.getState().project));
    // where this window lies in the whole sound
    const step = 4000;
    let off = 0, best = Infinity;
    const probe = part.subarray(step, step + 1600);
    for (let o = 0; o + part.length <= full.length + 1600; o++) { let d = 0; for (let k = 0; k < 1600 && d < best; k += 8) d += Math.abs((full[o + step + k] ?? 0) - probe[k]); if (d < best) { best = d; off = o; } }
    const t0 = off / 16000, t1 = t0 + part.length / 16000;
    const chunks = [];
    let prevEnd = 0;
    const here = truth.filter((x) => x.s >= t0 - 0.3 && x.s <= t1);
    for (const x of here) {
      // like Whisper: of a sentence said twice only the first is written down, unless it is heard on its own
      if (here.length > 1 && x === truth[7]) continue;
      const ws = x.text.split(' '), tot = ws.join('').length;
      let c = 0;
      ws.forEach((w, i) => {
        const s = x.s + ((x.e - x.s) * c) / tot; c += w.length;
        const e = x.s + ((x.e - x.s) * c) / tot;
        // like Whisper: the first word after a pause starts right after the word before it
        chunks.push({ text: ' ' + w, timestamp: [i === 0 ? prevEnd : s - t0, e - t0] });
        prevEnd = e - t0;
      });
    }
    return { text: '', chunks };
  });
}, [`${D}/talk.mp4`, truth]);
await win.click('.autoedit-btn');
await win.waitForSelector('.autoedit-modal');
await win.screenshot({ path: `${D}/1-start.png` });
await win.click('.ae-start');
await win.waitForSelector('.ae-line', { timeout: 60000 });
const state = () => win.evaluate(() => window.__moaAutoEdit.useAutoEdit.getState().list.map((x) => ({ n: x.n, s: x.s, e: x.e, text: x.text, cut: x.cut, parts: x.parts, emph: x.emph })));
let l = await state();
console.log(l.map((x) => `${x.n} ${x.s.toFixed(2)}-${x.e.toFixed(2)} ${x.cut ? (x.cut.on ? 'CUT' : 'maybe') + ':' + x.cut.why : ''} ${x.text}`).join('\n'));
ok('nine sentences', l.length === 9, String(l.length));
ok('word times pulled in from the pauses', l.every((x, i) => Math.abs(x.s - truth[i].s) < 0.15), l.map((x, i) => (x.s - truth[i].s).toFixed(2)).join(' '));
ok('false start, filler and retake marked', [2, 4, 7].every((n) => l[n - 1].cut?.on) && l.filter((x) => x.cut?.on).length === 3);

// ChatGPT: refused, forged, without plan use, then fine
await win.waitForSelector('.ae-way');
const signIn = async (m) => { mode = m; await win.click('.ae-way button:has-text("ChatGPT로 계속하기")'); };
await signIn('deny');
await win.waitForSelector('.hint.err');
ok('refused at the sign-in page', /허용하지 않아/.test(await win.textContent('.ae-ai .hint.err')));
await signIn('forged');
await win.waitForFunction(() => /확인에 실패/.test(document.querySelector('.ae-ai .hint.err')?.textContent ?? ''));
ok('forged identity is turned away', !(await win.evaluate(() => window.moa.aiStatus())).chatgpt.on);
await signIn('noplan');
await win.waitForFunction(() => /사용량을 쓸 수 없어요/.test(document.querySelector('.ae-ai .hint.err')?.textContent ?? ''));
await win.screenshot({ path: `${D}/2-review.png` });
await signIn('short');
await win.waitForSelector('button:has-text("ChatGPT에게 맡기기"):not([disabled])');
const q0 = seen.authorize[0], qn = seen.authorize.at(-1);
ok('sign-in request as documented', q0.client_id === 'dynamic_agent_client' && q0.agent_name_hint === 'Movie Edit App' && /^urn:uuid:/.test(q0.ext_agent_host_id) && /^http:\/\/127\.0\.0\.1:\d+\/auth\/callback$/.test(q0.redirect_uri) && q0.code_challenge_method === 'S256' && q0.resource === 'https://api.openai.com/v1');
ok('later sign-in reuses the app id and computer id', qn.client_id === 'oaiapp_test' && !qn.agent_name_hint && qn.ext_agent_host_id === q0.ext_agent_host_id);
ok('answer with a wrong state ignored', seen.badState === 404, String(seen.badState));
mode = 'limit';
await win.click('button:has-text("ChatGPT에게 맡기기")');
await win.waitForFunction(() => /다 썼어요/.test(document.querySelector('.ae-ai .hint.err')?.textContent ?? ''));
mode = 'broken';
await win.click('button:has-text("ChatGPT에게 맡기기")');
await win.waitForFunction(() => /끊겼어요/.test(document.querySelector('.ae-ai .hint.err')?.textContent ?? ''));
ok('half an answer is not used', (await state())[7].text === SAY[7][0]);
mode = 'ok';
await win.click('button:has-text("ChatGPT에게 맡기기")');
await win.waitForSelector('.ae-ai .hint.good');
const rq = seen.responses.at(-1);
ok('question as documented (store off, stream on, refreshed token once)', rq.body.store === false && rq.body.stream === true && rq.body.model === 'gpt-a' && rq.auth === 'Bearer at2' && refreshN === 1 && !('temperature' in rq.body), `refresh ${refreshN}`);
l = await state();
ok('correction used, invented sentence refused', l[7].text.includes('F 코드') && l[4].text === SAY[4][0]);
ok('part of a sentence marked', l[0].parts.length === 1 && l[0].parts[0].a === 0 && l[0].parts[0].b === 1);
ok('emphasis noted', l[7].emph === '자주 쓰는 코드');
ok('tokens are not in the page', !(await win.evaluate(() => JSON.stringify(localStorage))).includes('rt2'));

// the other ways
const other = await win.evaluate(async () => { await window.moa.aiSetGeminiKey('test-key-123456'); return [await window.moa.aiAsk('gemini', 'x'), await window.moa.aiAsk('ollama', '가'.repeat(9000)), await window.moa.aiAsk('claude', 'x')]; });
ok('Gemini: newest free model that answers', !!other[0].text && seen.gemini.join() === '/v1beta/models/gemini-3.8-flash:generateContent,/v1beta/models/gemini-3.5-flash:generateContent', seen.gemini.join());
ok('Ollama: whole answer, enough room', JSON.parse(other[1].text).part === 1 && seen.ollama[0].options.num_ctx >= 13500);
ok('Claude without key asks for one', other[2].error === 'nokey');
await win.click('.ae-ai .seg button:has-text("복사해서 붙여넣기")');
await win.click('button:has-text("부탁 글 복사하기")');
const copied = await win.evaluate(() => navigator.clipboard.readText()).catch(() => '');
ok('prompt copied', /2\| 먼저 왼손으로 코드를/.test(copied) && /강의\(학습\)/.test(copied));
await win.click('button:has-text("복사한 답 넣기")');
await win.waitForFunction(() => /부탁 글이에요/.test(document.querySelector('.ae-ai .hint.err')?.textContent ?? ''));
await win.evaluate((t) => navigator.clipboard.writeText(t), '알겠습니다.\n```json\n{"part":1,"fix":[],"cut":[],"emph":[{"n":3,"text":"왼손 코드"}]}\n```');
await win.click('button:has-text("복사한 답 넣기")');
await win.waitForSelector('.ae-ai .hint.good');
ok('pasted answer used', (await state())[2].emph === '왼손 코드');
await win.screenshot({ path: `${D}/3-paste.png` });

// closing the window keeps the work; cut and restore by hand
await win.click('.autoedit-modal .modal-x');
await win.click('.autoedit-btn');
await win.waitForSelector('.ae-line');
ok('still there after closing', (await state())[2].emph === '왼손 코드');
await win.click('.ae-line[data-n="9"] .ae-cut');
await win.click('.ae-line[data-n="9"] .ae-cut');
ok('cut and keep by hand', (await state())[8].cut.on === false);
const undoBefore = await win.evaluate(() => window.__moa.store.getState().past.length);
await win.click('button:has-text("이대로 편집하기")');
await win.waitForSelector('.autoedit-modal', { state: 'detached' });
const r = await win.evaluate(() => {
  const p = window.__moa.store.getState().project;
  return {
    v: p.tracks.find((t) => t.kind === 'video').clips.map((c) => ({ s: c.start, i: c.in, d: c.duration })),
    caps: p.tracks.flatMap((t) => t.clips).filter((c) => c.text?.isCaption).map((c) => ({ s: c.start, d: c.duration, t: c.text.content })),
    big: p.tracks.flatMap((t) => t.clips).filter((c) => c.text && !c.text.isCaption).map((c) => ({ s: c.start, d: c.duration, t: c.text.content })),
    past: window.__moa.store.getState().past.length, fps: p.fps,
  };
});
console.log('kept:', r.v.map((c) => `${c.i.toFixed(2)}-${(c.i + c.d).toFixed(2)}`).join(' '));
console.log('captions:', r.caps.map((c) => `[${c.s.toFixed(2)}+${c.d.toFixed(2)}] ${c.t}`).join(' | '));
const has = (t) => r.v.some((c) => t >= c.i - 1e-3 && t <= c.i + c.d + 1e-3);
const share = (a, b) => { let n = 0, k = 0; for (let t = a; t < b; t += 0.01) { n++; if (has(t)) k++; } return k / n; };
const keptS = [3, 5, 6, 8, 9], cutS = [2, 4, 7];
ok('kept sentences are whole', keptS.every((n) => share(truth[n - 1].s + 0.02, truth[n - 1].e - 0.04) > 0.995), keptS.map((n) => share(truth[n - 1].s + 0.02, truth[n - 1].e - 0.04).toFixed(3)).join(' '));
ok('cut sentences are gone completely', cutS.every((n) => share(truth[n - 1].s, truth[n - 1].e) === 0), cutS.map((n) => share(truth[n - 1].s, truth[n - 1].e).toFixed(3)).join(' '));
const pausesLeft = truth.slice(0, -1).map((x, i) => share(x.e, truth[i + 1].s) * (truth[i + 1].s - x.e));
ok('pauses short', pausesLeft.every((x) => x < 0.4), pausesLeft.map((x) => x.toFixed(2)).join(' '));
ok('whole frames', r.v.every((c) => Math.abs(c.s * r.fps - Math.round(c.s * r.fps)) < 1e-3));
ok('captions: corrected, without what was cut', r.caps.map((c) => c.t).join(' ').includes('F 코드입니다') && !/안녕하세요|코두/.test(r.caps.map((c) => c.t).join(' ')));
// every caption sits on its own sentence
const where = (t) => { const c = r.v.find((x) => t >= x.s - 1e-6 && t < x.s + x.d); return c ? c.i + t - c.s : -1; };
ok('captions on time', r.caps.every((c) => { const x = truth.find((y, i) => !cutS.includes(i + 1) && (y.text.includes(c.t.split(' ').at(-1).slice(0, 3)) || (i === 7 && /코드/.test(c.t) && /자주|F/.test(c.t)))); const t = where(c.s + 0.03); return truth.some((y) => t > y.s - 0.2 && t < y.e + 0.1) && !!x; }));
ok('captions do not overlap', r.caps.every((c, i) => i === 0 || c.s >= r.caps[i - 1].s + r.caps[i - 1].d - 1e-6));
ok('two big words', r.big.length === 2, r.big.map((b) => b.t).join());
ok('one undo takes it all back', r.past === undoBefore + 1);
await win.evaluate(() => { window.__moa.store.getState().setTime(window.__moa.store.getState().project.tracks.flatMap((t) => t.clips).find((c) => c.text?.content === '왼손 코드').start + 1); });
await win.waitForTimeout(700);
await win.screenshot({ path: `${D}/4-done.png` });

// signing out, and a sign-in that OpenAI has ended
const out = await win.evaluate(() => window.moa.chatgptSignOut());
ok('signed out here and there', out.revoked && seen.revoke === 1 && !(await win.evaluate(() => window.moa.aiStatus())).chatgpt.on);
mode = 'short';
await win.evaluate(() => window.moa.chatgptSignIn());
mode = 'dead';
const dead = await win.evaluate(() => window.moa.aiAsk('chatgpt', 'x'));
ok('ended sign-in: asks to sign in again', dead.error === 'auth' && !(await win.evaluate(() => window.moa.aiStatus())).chatgpt.on, dead.error);
await app.close();
srv.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
