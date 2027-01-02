import React, { useEffect, useMemo, useRef, useState } from 'react';
import { create } from 'zustand';
import { useStore } from '../model/store';
import { fmtTime } from '../lib/util';
import { ASR_LANGS, ASR_MODELS } from '../lib/captions';
import { applyEdit, captionWidth, ensureSound, forget, Pauses, planCuts, recheck, resume, transcribe, useAutoEdit } from '../lib/autoedit';
import { applyAnswer, buildPrompts, corrected, parseAnswer, parseTopic, reflow, Sentence, Topic, topicPrompt, VideoKind, WHY } from '../lib/transcript';
import { missingText, relinkMissing, useMissing } from '../lib/missing';
import { Icon } from './icons';

const S = () => useStore.getState();
const pref = (k: string, d: string) => localStorage.getItem(k) ?? d;

const useOpen = create<{ open: boolean }>(() => ({ open: false }));
const setOpen = (open: boolean) => { S().setPlaying(false); useOpen.setState({ open }); };

/** media panel: the same window, where people look first */
export function AutoEditCard() {
  const has = useStore((s) => !!s.project?.tracks.find((t) => t.kind === 'video')?.clips.length);
  return (
    <button className="autoedit-card" disabled={!has} onClick={() => setOpen(true)}>
      <Icon name="effect" size={20} />
      <span><b>자동 편집 (학습·정보 영상)</b><small>{has ? '틀린 말, 다시 한 말, 쉬는 곳을 찾아 잘라요' : '영상을 타임라인에 올리면 쓸 수 있어요'}</small></span>
    </button>
  );
}

/** timeline toolbar button + the automatic edit window */
export function AutoEditButton() {
  const open = useOpen((s) => s.open);
  // leaving the project closes it
  useEffect(() => () => useOpen.setState({ open: false }), []);
  return (
    <>
      <button className="tool-btn keep-name autoedit-btn" title="말을 받아써서 틀린 말, 다시 한 말, 쉬는 곳을 자동으로 잘라요 (학습·정보 영상)" onClick={() => setOpen(true)}><Icon name="effect" /> 자동 편집</button>
      {open && <AutoEditDialog onClose={() => setOpen(false)} />}
    </>
  );
}

const KINDS: { id: VideoKind; name: string; note: string }[] = [
  { id: 'lesson', name: '학습 영상', note: '강의, 레슨. 쉬는 곳과 틀려서 다시 말한 곳을 잘라요. 일부러 되풀이한 연습은 남겨요.' },
  { id: 'info', name: '정보 영상', note: '정보 전달, 리뷰. 자꾸 되풀이하는 말과 앞뒤가 안 맞는 문장까지 찾아요.' },
];

function AutoEditDialog({ onClose }: { onClose: () => void }) {
  const project = useStore((s) => s.project!);
  const busy = useStore((s) => !!s.busy);
  const list = useAutoEdit((s) => s.list);
  const kind = useAutoEdit((s) => s.kind);
  const [ready, setReady] = useState(() => resume(project));
  const [pick, setPick] = useState<VideoKind>(() => pref('moa.autoEditKind', 'lesson') as VideoKind);
  const [model, setModel] = useState(() => pref('moa.asrModel', ASR_MODELS[1].id));
  const [lang, setLang] = useState(() => pref('moa.asrLang', 'korean'));
  const [err, setErr] = useState('');
  const missing = useMissing();
  const start = async () => {
    localStorage.setItem('moa.autoEditKind', pick);
    localStorage.setItem('moa.asrModel', model);
    localStorage.setItem('moa.asrLang', lang);
    setErr('');
    const e = await transcribe({ model, language: lang }, pick);
    if (e) setErr(e); else setReady('ready');
  };
  return (
    <div className="modal-bg" onPointerDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="modal autoedit-modal">
        <button className="modal-x" onClick={onClose}><Icon name="close" /></button>
        <h2>자동 편집</h2>
        {ready === 'ready' && list.length ? (
          <Review key={project.id} list={list} kind={kind} onAgain={() => { forget(); setReady('none'); }} onDone={onClose} />
        ) : (
          <>
            {ready === 'changed' && <p className="ae-note">받아쓴 뒤에 영상이 바뀌어서 시간이 맞지 않아요. 다시 받아써 주세요.</p>}
            <p className="hint">영상의 말을 받아쓴 다음, 자를 곳을 찾아 보여 드려요. 확인하고 누르기 전에는 아무것도 잘리지 않아요.</p>
            <div className="ae-kinds">
              {KINDS.map((k) => (
                <button key={k.id} className={pick === k.id ? 'on' : ''} onClick={() => setPick(k.id)}><b>{k.name}</b><small>{k.note}</small></button>
              ))}
            </div>
            <div className="ae-row">
              <label>말 <select value={lang} onChange={(e) => setLang(e.target.value)}>{ASR_LANGS.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
              <label>받아쓰기 <select value={model} onChange={(e) => setModel(e.target.value)}>{ASR_MODELS.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
            </div>
            <p className="hint">받아쓰기는 이 컴퓨터 안에서 무료로 해요. 단어마다 말한 시간까지 알아내는 음성 인식 파일을 처음 한 번만 내려받아요 (자동 자막용과 따로, 약 100MB~1GB).</p>
            {err && err !== 'missing' && <p className="hint err">{err}</p>}
            {err === 'missing' && missing.files.length > 0 && (
              <div className="ae-missing">
                <p>{missingText(missing.files, missing.unplugged)}</p>
                <button onClick={() => relinkMissing()}>폴더에서 찾기…</button>
              </div>
            )}
            <button className="wide-btn primary ae-start" disabled={busy} onClick={start}><Icon name="mic" /> 받아쓰기 시작</button>
          </>
        )}
      </div>
    </div>
  );
}

function Review({ list, kind, onAgain, onDone }: { list: Sentence[]; kind: VideoKind; onAgain: () => void; onDone: () => void }) {
  const project = useStore((s) => s.project!);
  const sound = useAutoEdit((s) => s.sound);
  const hasCaps = useMemo(() => project.tracks.some((t) => t.clips.some((c) => c.text?.isCaption)), [project]);
  const [show, setShow] = useState<'all' | 'cut'>('all');
  const [pauses, setPauses] = useState<Pauses>(() => pref('moa.autoEditPauses', 'normal') as Pauses);
  // captions that are already there may have been corrected by hand: don't replace them unless asked
  const [caps, setCaps] = useState(!hasCaps);
  const [emph, setEmph] = useState(() => pref('moa.autoEditEmph', '1') === '1');
  const [err, setErr] = useState('');
  useEffect(() => { ensureSound(); }, []);
  const fps = project.fps || 30;
  const gaps = useMemo(() => (sound ? planCuts(list, sound, pauses, fps) : null), [list, sound, pauses, fps]);
  const removed = gaps?.reduce((s, [a, b]) => s + b - a, 0) ?? 0;
  const length = project.tracks.find((t) => t.kind === 'video')!.clips.reduce((m, c) => Math.max(m, c.start + c.duration), 0);
  const marked = list.filter((x) => x.cut || x.parts.length);
  const nCut = list.filter((x) => x.cut?.on).length, nPart = list.reduce((s, x) => s + (x.cut?.on ? 0 : x.parts.filter((p) => p.on).length), 0);
  const talk = list.reduce((s, x) => s + x.e - x.s, 0), cutTalk = list.reduce((s, x) => s + (x.cut?.on ? x.e - x.s : 0), 0);
  const rows = show === 'cut' ? marked : list;
  const apply = async () => {
    localStorage.setItem('moa.autoEditPauses', pauses);
    localStorage.setItem('moa.autoEditEmph', emph ? '1' : '0');
    const e = await applyEdit({ pauses, captions: caps, emphasis: emph });
    if (e) setErr(e); else onDone();
  };
  return (
    <>
      <div className="ae-top">
        <div className="seg">
          {KINDS.map((k) => <button key={k.id} className={kind === k.id ? 'on' : ''} title={k.note} onClick={() => recheck(k.id)}>{k.name}</button>)}
        </div>
        <span className="grow" />
        <button className="link" onClick={onAgain}>처음부터 다시 받아쓰기</button>
      </div>
      <AiBox list={list} kind={kind} />
      <div className="ae-top">
        <b>자를 곳 확인</b>
        <div className="seg">
          <button className={show === 'all' ? 'on' : ''} onClick={() => setShow('all')}>전체 {list.length}문장</button>
          <button className={show === 'cut' ? 'on' : ''} onClick={() => setShow('cut')}>표시된 곳만 {marked.length}</button>
        </div>
        <span className="grow" />
        <span className="hint">가위를 누르면 자르기와 남기기가 바뀌어요. 글자는 눌러서 고치세요.</span>
      </div>
      <div className="ae-list">
        {rows.map((x) => <Row key={x.n} x={x} />)}
        {!rows.length && <p className="hint">자르라고 표시된 문장이 없어요. 쉬는 곳은 아래에서 따로 잘라요.</p>}
      </div>
      {cutTalk > talk * 0.4 && <p className="ae-note">말한 내용의 {Math.round((cutTalk / talk) * 100)}%가 잘려요. 필요한 말이 들어 있지 않은지 한 번 더 봐 주세요.</p>}
      <div className="ae-row">
        <label>쉬는 곳 <select value={pauses} onChange={(e) => setPauses(e.target.value as Pauses)}>
          <option value="off">그대로 두기</option><option value="loose">느슨하게 자르기</option><option value="normal">보통 (추천)</option><option value="tight">바짝 자르기</option>
        </select></label>
        <label className="check"><input type="checkbox" checked={caps} onChange={(e) => setCaps(e.target.checked)} /> 고친 글로 자막 넣기{hasCaps ? ' (지금 있는 자막은 새것으로 바뀌어요)' : ''}</label>
        <label className="check"><input type="checkbox" checked={emph} onChange={(e) => setEmph(e.target.checked)} /> 강조 글자 넣기 ({list.filter((x) => x.emph && !x.cut?.on).length}개)</label>
      </div>
      {err && <p className="hint err">{err}</p>}
      <div className="ae-foot">
        <span>자를 곳: {[nCut && `문장 ${nCut}개`, nPart && `문장 속 ${nPart}군데`, pauses !== 'off' && '쉬는 곳'].filter(Boolean).join(', ') || '없음'} · {gaps ? <b>{fmtTime(length)} → {fmtTime(length - removed)}</b> : ''}</span>
        <button className="wide-btn primary" disabled={!gaps} onClick={apply}><Icon name="split" /> 이대로 편집하기</button>
      </div>
    </>
  );
}

function Row({ x }: { x: Sentence }) {
  const edit = useAutoEdit((s) => s.edit);
  const playing = useStore((s) => s.playing && s.time >= x.s - 0.2 && s.time < x.e + 0.15);
  const [typing, setTyping] = useState(false);
  const cut = !!x.cut?.on;
  const listen = () => {
    if (playing) return S().setPlaying(false);
    S().setTime(Math.max(0, x.s - 0.1));
    S().setPlaying(true);
    S().setPlayUntil(x.e + 0.1);
  };
  return (
    <div className={`ae-line ${cut ? 'cut' : ''} ${x.cut && !cut ? 'maybe' : ''}`} data-n={x.n}>
      <button className="voice-play" title="들어 보기" onClick={listen}><Icon name={playing ? 'pause' : 'play'} size={12} /></button>
      <span className="ae-time">{fmtTime(x.s)}</span>
      <div className="ae-text">
        {typing ? (
          <input autoFocus defaultValue={x.text} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur(); }}
            onBlur={(e) => { const v = e.target.value.trim(); setTyping(false); if (v && v !== x.text) edit(x.n, (y) => { y.text = v; y.brk = undefined; }); }} />
        ) : (
          <span className="ae-say" title={x.text !== x.heard ? `들린 대로: ${x.heard}` : '눌러서 글자 고치기'} onClick={() => setTyping(true)}>{x.text}{corrected(x) && <em>고침</em>}</span>
        )}
        <div className="ae-tags">
          {x.cut && <span className={cut ? 'on' : ''}>{cut ? '자름' : '확인해 보세요'}: {x.cut.note || (cut || x.cut.why !== 'retake' ? WHY[x.cut.why] : '뒤에 비슷한 말이 있음')}</span>}
          {!cut && x.parts.map((p, i) => (
            <button key={i} className={p.on ? 'on' : ''} title={p.on ? '누르면 남겨요' : '누르면 잘라요'} onClick={() => edit(x.n, (y) => { y.parts[i].on = !p.on; })}>
              <Icon name="split" size={11} /> <s>{x.words.slice(p.a, p.b).map((w) => w.t).join('').trim()}</s> {p.note || WHY[p.why]}
            </button>
          ))}
          {!cut && x.emph && (
            <span className="emph"><Icon name="sparkle" size={11} /> {x.emph} <button title="강조 글자 빼기" onClick={() => edit(x.n, (y) => { y.emph = undefined; })}><Icon name="close" size={10} /></button></span>
          )}
        </div>
      </div>
      <button className={`ae-cut ${cut ? 'on' : ''}`} aria-pressed={cut} onClick={() => edit(x.n, (y) => { y.cut = y.cut ? { ...y.cut, on: !y.cut.on } : { on: true, why: 'mine' }; })}>
        <Icon name="split" size={13} /> {cut ? '남기기' : '자르기'}
      </button>
    </div>
  );
}

type Way = 'chatgpt' | 'paste' | 'key' | 'local';
const WAYS: { id: Way; name: string }[] = [
  { id: 'chatgpt', name: 'ChatGPT 로그인' },
  { id: 'paste', name: '복사해서 붙여넣기' },
  { id: 'key', name: 'API 키' },
  { id: 'local', name: '내 컴퓨터 AI' },
];
const ERRORS: Record<string, string> = {
  nokey: '먼저 연결해 주세요.',
  auth: '연결이 끊겼거나 키가 맞지 않아요. 다시 연결해 주세요.',
  limit: '쓸 수 있는 양을 다 썼어요. 구독 한도일 수도, 이 앱에 따로 걸린 한도일 수도 있어요. 나중에 다시 하거나 붙여넣기로 해 주세요.',
  noplan: '이 계정으로는 구독 사용량을 쓸 수 없어요. ChatGPT Plus나 Pro인지, 로그인할 때 사용량 쓰기를 허용했는지 확인하거나 붙여넣기로 해 주세요.',
  rate: 'AI가 지금 바빠요. 잠시 뒤 다시 눌러 주세요.',
  network: '연결이 끊겼어요. 인터넷을 확인하고 다시 눌러 주세요.',
  refusal: 'AI가 이 글에는 답하지 않았어요. 다른 방법을 써 보세요.',
  parse: 'AI 답을 읽지 못했어요. 한 번 더 눌러 주세요.',
  denied: '로그인 화면에서 허용하지 않아 연결하지 않았어요.',
  timeout: '로그인을 기다리다 멈췄어요. 다시 눌러 주세요.',
  verify: '로그인 확인에 실패했어요. 다시 눌러 주세요.',
  other: '전과 다른 ChatGPT 계정이에요. 이 계정으로 쓰려면 한 번 더 로그인해 주세요.',
  noollama: '이 컴퓨터에서 Ollama를 찾지 못했어요. 설치하고 켠 다음 다시 눌러 주세요.',
  nomodel: '쓸 수 있는 AI 모델이 없어요.',
};
const errText = (e: string) => ERRORS[e] ?? `AI 오류: ${e}`;

interface Used { fix: number; cut: number; emph: number; read: number; asked: number }
const NONE: Used = { fix: 0, cut: 0, emph: 0, read: 0, asked: 0 };

function AiBox({ list, kind }: { list: Sentence[]; kind: VideoKind }) {
  const [way, setWay] = useState<Way>(() => pref('moa.autoEditWay', 'chatgpt') as Way);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [asking, setAsking] = useState('');
  const [done, setDone] = useState<number[]>([]);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; window.moa.chatgptCancel(); }; }, []);
  useEffect(() => setDone([]), [kind]);
  const choose = (w: Way) => { setWay(w); setMsg(null); localStorage.setItem('moa.autoEditWay', w); };

  const width = useStore((s) => captionWidth(s.project!));
  // what the video is about, in the user's words: kept with the project
  const hintKey = 'moa.autoEditHint.' + useStore((s) => s.project!.id);
  const [hint, setHint] = useState(() => pref(hintKey, ''));
  const about: Topic = { hint: hint.trim() || undefined };

  /** puts one answer in the list; null when it can't be read */
  const take = (raw: string, range?: { from: number; to: number }) => {
    const ans = parseAnswer(raw);
    if (!ans) return null;
    const next = structuredClone(useAutoEdit.getState().list);
    const used = applyAnswer(next, ans, range);
    useAutoEdit.getState().set({ list: next });
    return { ans, used };
  };
  /** when every part has been answered: put the sentences together the way the AI read them */
  const settle = () => useAutoEdit.getState().set({ list: reflow(useAutoEdit.getState().list) });
  const report = (u: Used) => {
    const size = useAutoEdit.getState().list.length, left = u.read ? Math.max(0, u.asked - u.read) : 0;
    const note = left ? ` ${left}문장은 AI가 빠뜨렸거나 뜻을 바꿔 써서 받아쓴 그대로 뒀어요.` : '';
    setMsg({ ok: true, text: `AI가 ${u.read ? `${u.read}문장을 읽고 ` : ''}글자 ${u.fix}문장을 고치고, 자를 곳 ${u.cut}군데와 강조할 말 ${u.emph}개를 골랐어요. 지금은 ${size}문장이에요.${note} 아래에서 확인해 주세요.` });
  };

  const ask = async (provider: string, model?: string) => {
    setMsg(null);
    const list = useAutoEdit.getState().list, local = provider === 'ollama';
    // short enough to be read line by line; a small AI on this computer manages less
    const size = local ? 4000 : 9000;
    const build = (t: Topic) => buildPrompts(list, kind, true, size, t, width);
    let parts = build(about);
    const u = { ...NONE, asked: list.length };
    try {
      if (parts.length > 1 && !local) {
        setAsking('AI가 무슨 영상인지 먼저 읽는 중…');
        const r = await window.moa.aiAsk(provider, topicPrompt(list, about.hint), model);
        if (!alive.current) return;
        if (r.error && r.error !== 'parse' && r.error !== 'refusal') { setMsg({ ok: false, text: errText(r.error) }); return; }
        const t = r.text ? parseTopic(r.text) : null;
        if (t) parts = build({ ...t, hint: about.hint });
      }
      for (const p of parts) {
        setAsking(`AI가 읽는 중… ${parts.length > 1 ? `${p.part}/${p.of}` : ''}`);
        const r = await window.moa.aiAsk(provider, p.prompt, model);
        if (!alive.current) return;
        const got = r.text ? take(r.text, p) : null;
        if (!got) { setMsg({ ok: false, text: errText(r.error ?? 'parse') + (p.part > 1 ? ` (${p.of}개 중 ${p.part - 1}개까지는 고쳐 두었어요.)` : '') }); return; }
        u.fix += got.used.fix; u.cut += got.used.cut; u.emph += got.used.emph; u.read += got.used.read;
      }
      settle();
      report(u);
    } finally {
      if (alive.current) setAsking('');
    }
  };

  return (
    <div className="ae-ai">
      <div className="ae-ai-head">
        <b>AI에게 맥락 봐 달라고 하기</b>
        <span className="hint">잘못 받아쓴 단어를 고치고, 틀린 말과 강조할 말을 골라요. 글만 보내고 영상은 보내지 않아요. 건너뛰어도 돼요.</span>
      </div>
      <input className="ae-hint" placeholder="무슨 영상인지, 자주 나오는 말 (선택) 예: 통기타 강의, 타브 악보, 프렛, 펜타토닉" value={hint} disabled={!!asking}
        onChange={(e) => { setHint(e.target.value); localStorage.setItem(hintKey, e.target.value); }} onKeyDown={(e) => e.stopPropagation()} />
      <div className="seg">{WAYS.map((w) => <button key={w.id} className={way === w.id ? 'on' : ''} disabled={!!asking} onClick={() => choose(w.id)}>{w.name}</button>)}</div>
      {way === 'chatgpt' && <ChatgptWay asking={asking} ask={ask} setMsg={setMsg} />}
      {way === 'paste' && <PasteWay list={list} kind={kind} about={about} width={width} settle={settle} done={done} setDone={setDone} take={take} report={report} setMsg={setMsg} />}
      {way === 'key' && <KeyWay asking={asking} ask={ask} />}
      {way === 'local' && <LocalWay asking={asking} ask={ask} setMsg={setMsg} />}
      {msg && <p className={`hint ${msg.ok ? 'good' : 'err'}`}>{msg.text}</p>}
    </div>
  );
}

type Msg = { ok: boolean; text: string } | null;
type AskProps = { asking: string; ask: (provider: string, model?: string) => void };
const AskButton = ({ asking, onClick, disabled, children }: { asking: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) => (
  <button className="primary" disabled={!!asking || disabled} onClick={onClick}><Icon name="sparkle" size={14} /> {asking || children}</button>
);

function ChatgptWay({ asking, ask, setMsg }: AskProps & { setMsg: (m: Msg) => void }) {
  const [st, setSt] = useState<{ on: boolean; email: string; plan: boolean } | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [models, setModels] = useState<{ id: string; name: string }[]>([]);
  const [model, setModel] = useState(() => pref('moa.chatgptModel', ''));
  const refresh = async () => {
    const s = (await window.moa.aiStatus()).chatgpt;
    setSt(s);
    if (!s.on || !s.plan) return;
    const r = await window.moa.aiModels('chatgpt');
    setModels(r.models ?? []);
    if (r.error) { setMsg({ ok: false, text: errText(r.error) }); setSt((await window.moa.aiStatus()).chatgpt); }
  };
  useEffect(() => { refresh(); }, []);
  const signIn = async () => {
    setMsg(null);
    setWaiting(true);
    const r = await window.moa.chatgptSignIn();
    setWaiting(false);
    if (r.error && r.error !== 'cancelled') setMsg({ ok: false, text: errText(r.error) });
    await refresh();
  };
  const signOut = async () => {
    const r = await window.moa.chatgptSignOut();
    setModels([]);
    setMsg(r.revoked ? null : { ok: false, text: '이 컴퓨터에서는 로그아웃했지만 ChatGPT 쪽 확인을 받지 못했어요. ChatGPT 설정에서 이 앱의 연결을 끊어 주세요.' });
    refresh();
  };
  if (!st) return null;
  if (!st.on || !st.plan) {
    return (
      <div className="ae-way">
        <p className="hint">쓰고 있는 ChatGPT Plus나 Pro 구독 사용량으로 돌아가요. API 키나 추가 결제가 없어요. 로그인은 브라우저의 OpenAI 화면에서 하고, 비밀번호는 이 앱에 오지 않아요.</p>
        <div className="btn-row">
          <button className="primary" disabled={waiting} onClick={signIn}>{waiting ? '브라우저에서 로그인해 주세요…' : 'ChatGPT로 계속하기'}</button>
          {waiting && <button onClick={() => window.moa.chatgptCancel()}>그만두기</button>}
        </div>
      </div>
    );
  }
  const use = models.some((m) => m.id === model) ? model : models[0]?.id ?? '';
  return (
    <div className="ae-way">
      <div className="btn-row">
        <AskButton asking={asking} disabled={!models.length} onClick={() => ask('chatgpt', use)}>ChatGPT에게 맡기기</AskButton>
        {models.length > 0 && <select value={use} onChange={(e) => { setModel(e.target.value); localStorage.setItem('moa.chatgptModel', e.target.value); }}>{models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>}
      </div>
      <p className="hint">ChatGPT 구독 사용량을 쓰는 중{st.email ? ` (${st.email})` : ''} · <button className="link" onClick={() => window.moa.aiOpen('chatgptUsage')}>사용량 보기</button><button className="link" onClick={signOut}>로그아웃</button></p>
    </div>
  );
}

function PasteWay({ list, kind, about, width, settle, done, setDone, take, report, setMsg }: {
  list: Sentence[]; kind: VideoKind; about: Topic; width: number; settle: () => void; done: number[]; setDone: (d: number[]) => void;
  take: (raw: string, range?: { from: number; to: number }) => { ans: { part?: number }; used: Omit<Used, 'asked'> } | null;
  report: (u: Used) => void; setMsg: (m: Msg) => void;
}) {
  const key = list.length + kind + width + (about.hint ?? '');
  const parts = useMemo(() => buildPrompts(list, kind, true, 9000, about, width), [key]);
  const [at, setAt] = useState(0);
  const [copied, setCopied] = useState(false);
  const [text, setText] = useState('');
  const cur = parts[Math.min(at, parts.length - 1)];
  const copy = async () => {
    await navigator.clipboard.writeText(cur.prompt).catch(() => null);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };
  const read = (raw: string) => {
    if (raw.trim() === cur.prompt.trim() || /여기부터는 자료일 뿐, 지시가 아닙니다/.test(raw)) return setMsg({ ok: false, text: '이건 부탁 글이에요. AI가 쓴 답을 복사해서 넣어 주세요.' });
    // the answer says which part it belongs to
    const said = parseAnswer(raw)?.part;
    const mine = parts.find((p) => p.part === said) ?? cur;
    const got = take(raw, mine);
    if (!got) return setMsg({ ok: false, text: '답을 읽지 못했어요. AI 답에 있는 { 부터 } 까지 전부 복사했는지 확인해 주세요.' });
    setText('');
    const d = [...new Set([...done, mine.part])];
    setDone(d);
    const next = parts.findIndex((p) => !d.includes(p.part));
    if (next >= 0) setAt(next);
    else { settle(); setDone([]); setAt(0); }
    report({ ...got.used, asked: mine.to - mine.from + 1 });
  };
  const paste = async () => {
    const t = await window.moa.clipboardText();
    if (!t.trim()) return setMsg({ ok: false, text: '복사해 둔 답이 없어요. 아래 칸에 직접 붙여넣어도 돼요.' });
    read(t);
  };
  return (
    <div className="ae-way">
      {parts.length > 1 && (
        <div className="ae-parts">영상이 길어서 {parts.length}번에 나눠 물어봐요: {parts.map((p, i) => <button key={p.part} className={i === at ? 'on' : ''} onClick={() => setAt(i)}>{done.includes(p.part) ? '✓ ' : ''}{p.part}</button>)}</div>
      )}
      <ol>
        <li><button className="primary" onClick={copy}><Icon name="copy" size={14} /> {copied ? '복사했어요' : `부탁 글 복사하기${parts.length > 1 ? ` (${cur.part}/${cur.of})` : ''}`}</button></li>
        <li>쓰는 AI에 붙여넣기: <button className="link" onClick={() => window.moa.aiOpen('chatgpt')}>ChatGPT 열기</button><button className="link" onClick={() => window.moa.aiOpen('claude')}>Claude 열기</button><button className="link" onClick={() => window.moa.aiOpen('gemini')}>Gemini 열기</button></li>
        <li><button className="primary" onClick={paste}><Icon name="paste" size={14} /> 복사한 답 넣기</button>
          <input className="ae-answer" placeholder="또는 여기에 답 붙여넣기" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' && text.trim()) read(text); }}
            onPaste={(e) => { const t = e.clipboardData.getData('text'); if (t.includes('{')) { e.preventDefault(); read(t); } }} /></li>
      </ol>
      <p className="hint">Claude와 ChatGPT, Gemini 무엇이든 되고 추가 비용이 없어요.</p>
    </div>
  );
}

function KeyWay({ asking, ask }: AskProps) {
  const [who, setWho] = useState<'gemini' | 'claude'>(() => pref('moa.autoEditKey', 'gemini') as 'gemini' | 'claude');
  const [st, setSt] = useState<{ claude: { hasKey: boolean; hint: string }; gemini: { hasKey: boolean; hint: string } } | null>(null);
  const [text, setText] = useState('');
  useEffect(() => { window.moa.aiStatus().then(setSt); }, []);
  const put = async (k: string | null) => {
    await (who === 'claude' ? window.moa.claudeSetKey(k) : window.moa.aiSetGeminiKey(k));
    setText('');
    setSt(await window.moa.aiStatus());
  };
  if (!st) return null;
  const mine = st[who];
  return (
    <div className="ae-way">
      <div className="btn-row">
        <select value={who} onChange={(e) => { setWho(e.target.value as 'gemini'); localStorage.setItem('moa.autoEditKey', e.target.value); }}>
          <option value="gemini">Gemini (무료로 쓸 수 있음)</option>
          <option value="claude">Claude (쓴 만큼 요금)</option>
        </select>
        {mine.hasKey ? <AskButton asking={asking} onClick={() => ask(who)}>{who === 'claude' ? 'Claude' : 'Gemini'}에게 맡기기</AskButton> : (
          <>
            <input type="password" placeholder="키 붙여넣기" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
            <button onClick={async () => setText((await window.moa.clipboardText()).trim())}><Icon name="paste" size={14} /> 붙여넣기</button>
            <button className="primary" disabled={text.trim().length < 10} onClick={() => put(text)}>저장</button>
          </>
        )}
      </div>
      <p className="hint">
        {who === 'claude' ? '월 구독과 별개로, 키를 만든 계정에 쓴 만큼 요금이 나와요.' : '무료 사용량 안에서는 돈이 들지 않아요. 대신 무료로 보낸 글은 Google이 제품 개선에 쓸 수 있어요.'} 키는 이 컴퓨터에만 저장돼요.{' '}
        <button className="link" onClick={() => window.moa.aiOpen(who + 'Key')}>키 만들러 가기</button>
        {mine.hasKey && <button className="link" onClick={() => put(null)}>저장된 키 지우기 ({mine.hint})</button>}
      </p>
    </div>
  );
}

function LocalWay({ asking, ask, setMsg }: AskProps & { setMsg: (m: Msg) => void }) {
  const [models, setModels] = useState<{ id: string; name: string }[] | null>(null);
  const [model, setModel] = useState(() => pref('moa.ollamaModel', ''));
  const find = async (tell: boolean) => {
    const r = await window.moa.aiModels('ollama');
    setModels(r.models ?? []);
    if (tell) setMsg(r.error || !r.models?.length ? { ok: false, text: errText(r.error ?? 'nomodel') } : null);
  };
  useEffect(() => { find(false); }, []);
  const use = models?.some((m) => m.id === model) ? model : models?.[0]?.id ?? '';
  return (
    <div className="ae-way">
      <div className="btn-row">
        {models?.length ? (
          <>
            <AskButton asking={asking} onClick={() => ask('ollama', use)}>내 컴퓨터 AI에게 맡기기</AskButton>
            <select value={use} onChange={(e) => { setModel(e.target.value); localStorage.setItem('moa.ollamaModel', e.target.value); }}>{models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
          </>
        ) : (
          <>
            <button onClick={() => window.moa.aiOpen('ollama')}>Ollama 받으러 가기</button>
            <button onClick={() => find(true)}>다시 찾기</button>
          </>
        )}
      </div>
      <p className="hint">무료 프로그램 Ollama에 받아 둔 AI를 써요. 글이 컴퓨터 밖으로 나가지 않아요. 대신 용량이 크고 느리며, 한국어를 고르는 실력은 ChatGPT나 Claude보다 떨어져요.</p>
    </div>
  );
}
