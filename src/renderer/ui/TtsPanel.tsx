import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../model/store';
import { Clip } from '../model/types';
import { speakNewText, speakTextClips, synth } from '../lib/actions';
import { AI_MODEL_SIZE, AI_VOICES, aiModelReady } from '../lib/aiVoice';
import { mediaUrl, fmtTime } from '../lib/util';
import { Icon } from './icons';

type Voice = { id: string; name: string; lang: string };
let voiceCache: Voice[] | null = null;
const previewCache = new Map<string, string>();

const LANG_NAMES: Record<string, string> = { ko: '한국어', en: '영어', ja: '일본어', zh: '중국어', es: '스페인어', fr: '프랑스어', de: '독일어' };
const SAMPLE: Record<string, string> = {
  ko: '안녕하세요. 이 목소리로 읽어 드릴게요.',
  en: 'Hello! I will read your words in this voice.',
  ja: 'こんにちは。この声で読み上げます。',
  zh: '你好，我会用这个声音为你朗读。',
};

/** same voice listed twice is shown once; quality names in Korean */
function tidy(list: Voice[]): Voice[] {
  const seen = new Set<string>();
  const out: Voice[] = [];
  for (const v of list) {
    const k = v.id + '|' + v.lang;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ ...v, name: v.name.replace(/\((Enhanced|향상됨|향상된 품질)\)/i, '(고품질)').replace(/\((Premium|프리미엄)\)/i, '(최고 품질)') });
  }
  return out;
}

const langOf = (v: Voice) => (v.lang === 'ai' ? 'ai' : v.lang.split(/[_-]/)[0].toLowerCase());
const AI_LIST: Voice[] = AI_VOICES.map((v) => ({ id: v.id, name: v.name + (v.note ? ' · ' + v.note : ''), lang: 'ai' }));
let names: Intl.DisplayNames | null = null;
try { names = new Intl.DisplayNames(['ko'], { type: 'language' }); } catch { /* old runtime */ }
const langName = (l: string) => LANG_NAMES[l] ?? (() => { try { return names?.of(l) ?? l; } catch { return l; } })();

/** the "음성" tab: hear voices, then make speech from new words or from text already on the timeline */
export function TtsTab() {
  const project = useStore((s) => s.project!);
  const selectedId = useStore((s) => s.selectedId);
  const multi = useStore((s) => s.multi);
  const [voices, setVoices] = useState<Voice[]>(voiceCache ?? []);
  const [loading, setLoading] = useState(!voiceCache);
  const [voice, setVoice] = useState(localStorage.getItem('moa.ttsVoice') ?? '');
  const [rate, setRate] = useState(+(localStorage.getItem('moa.ttsRate') ?? 1));
  const [lang, setLang] = useState<string>(() => ((localStorage.getItem('moa.ttsVoice') ?? 'ai:').startsWith('ai:') ? 'ai' : 'ko'));
  const [aiReady, setAiReady] = useState<boolean | null>(null);
  const [mode, setMode] = useState<'write' | 'existing'>('write');
  const [text, setText] = useState('');
  const [withCaption, setWithCaption] = useState(true);
  const [playing, setPlaying] = useState<string | null>(null);
  const [makingPreview, setMakingPreview] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (!voiceCache) window.moa.ttsVoices().then((v) => { voiceCache = tidy(v); setVoices(voiceCache); setLoading(false); }).catch(() => setLoading(false));
    aiModelReady().then(setAiReady);
    return () => { audio.current?.pause(); };
  }, []);

  const langs = useMemo(() => {
    const set = new Map<string, number>();
    for (const v of voices) set.set(langOf(v), (set.get(langOf(v)) ?? 0) + 1);
    return [...set.entries()].sort((a, b) => (a[0] === 'ko' ? -1 : b[0] === 'ko' ? 1 : a[0] === 'en' ? -1 : b[0] === 'en' ? 1 : b[1] - a[1]));
  }, [voices]);
  const all = [...AI_LIST, ...voices];
  const shown = lang === 'ai' ? AI_LIST : voices.filter((v) => lang === 'all' || langOf(v) === lang).sort((a, b) => a.name.localeCompare(b.name));
  const chosen = all.some((v) => v.id === voice) ? voice : AI_LIST[0].id;

  const pick = (id: string) => { setVoice(id); localStorage.setItem('moa.ttsVoice', id); };
  const remember = () => { localStorage.setItem('moa.ttsVoice', chosen); localStorage.setItem('moa.ttsRate', String(rate)); };

  /** plays a short sample (or the typed words) in that voice */
  const preview = async (v: Voice, say?: string, tag = v.id) => {
    if (playing === tag) { audio.current?.pause(); setPlaying(null); return; }
    audio.current?.pause();
    const sample = say?.trim() || SAMPLE[langOf(v) === 'ai' ? 'ko' : langOf(v)] || SAMPLE.en;
    const firstAi = v.lang === 'ai' && !aiReady;
    const key = `${v.id}|${rate}|${sample}`;
    try {
      let file = previewCache.get(key);
      if (!file) {
        setMakingPreview(tag);
        file = await synth(sample, v.id, rate, firstAi ? (p, label) => useStore.getState().setBusy({ label, progress: p }) : undefined, 'preview');
        previewCache.set(key, file);
        if (firstAi) setAiReady(true);
      }
      const a = new Audio(mediaUrl(file));
      audio.current = a;
      a.onended = () => setPlaying((p) => (p === tag ? null : p));
      setPlaying(tag);
      await a.play();
    } catch (e) {
      console.error(e);
      setPlaying(null);
      useStore.getState().showToast('이 목소리는 미리 듣지 못했어요');
    } finally {
      setMakingPreview(null);
      if (firstAi) useStore.getState().setBusy(null);
    }
  };

  // text clips already in the project, in time order
  const textClips = useMemo(() => {
    const out: Clip[] = [];
    for (const t of project.tracks) for (const c of t.clips) if (c.text?.content.trim()) out.push(c);
    return out.sort((a, b) => a.start - b.start);
  }, [project]);
  const [checked, setChecked] = useState<string[]>(() => {
    const sel = [...new Set([...(multi ?? []), ...(selectedId ? [selectedId] : [])])];
    return sel.filter((id) => textClips.some((c) => c.id === id));
  });
  useEffect(() => {
    // a text clip chosen on the timeline is ticked here too
    const sel = [...new Set([...(multi ?? []), ...(selectedId ? [selectedId] : [])])].filter((id) => textClips.some((c) => c.id === id));
    if (sel.length) { setChecked(sel); setMode('existing'); }
  }, [selectedId, multi.join(',')]);
  const live = checked.filter((id) => textClips.some((c) => c.id === id));
  const toggle = (id: string) => setChecked((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]));

  const chosenVoice = all.find((v) => v.id === chosen);
  const firstChecked = textClips.find((c) => live.includes(c.id))?.text?.content ?? '';
  const ownText = mode === 'write' ? text : firstChecked;
  const listenBtn = (say: string, tag: string, label: string) => (
    <button className="wide-btn" disabled={!say.trim() || !chosenVoice} onClick={() => chosenVoice && preview(chosenVoice, say, tag)}>
      {makingPreview === tag ? '만드는 중…' : playing === tag ? <><Icon name="pause" size={14} /> 멈추기</> : <><Icon name="play" size={14} /> {label}</>}
    </button>
  );


  return (
    <div className="tts-tab">
      <h4>1. 목소리 고르기</h4>
      <div className="anim-chips tts-langs">
        <button className={lang === 'ai' ? 'on' : ''} onClick={() => setLang('ai')}>✨ AI 목소리 {AI_LIST.length}</button>
        {langs.slice(0, 6).map(([l, n]) => (
          <button key={l} className={lang === l ? 'on' : ''} onClick={() => setLang(l)}>{langName(l)} {n}</button>
        ))}
        {voices.length > 0 && <button className={lang === 'all' ? 'on' : ''} onClick={() => setLang('all')}>컴퓨터 목소리 전체 {voices.length}</button>}
      </div>
      {lang === 'ai' ? (
        <p className="hint tts-note">
          사람처럼 자연스러운 목소리예요(Supertonic 3, 한국어·영어 등). 상업용으로 써도 되지만, 영상 설명에 'AI 음성 사용'이라고 적어 주세요.
          {aiReady ? ' 준비 완료 ✓' : ` 처음 한 번 ${AI_MODEL_SIZE}를 받아요.`}
        </p>
      ) : (
        <p className="hint tts-note">{loading ? '컴퓨터 목소리를 불러오는 중… ' : ''}컴퓨터에 들어 있는 목소리는 애플·MS 약관상 개인용(비상업)으로만 쓰는 게 안전해요.</p>
      )}
      <div className="voice-list">
        {shown.map((v) => (
          <div key={v.id} className={`voice-row ${chosen === v.id ? 'on' : ''}`} onClick={() => pick(v.id)}>
            <button
              className="voice-play"
              title="미리 듣기"
              onClick={(e) => { e.stopPropagation(); pick(v.id); preview(v, ownText); }}
            >
              {makingPreview === v.id ? '…' : <Icon name={playing === v.id ? 'pause' : 'play'} size={14} />}
            </button>
            <span className="voice-name">{v.name}</span>
            <span className="voice-lang">{v.lang === 'ai' ? 'AI' : v.lang.replace('_', '-')}</span>
            {chosen === v.id && <Icon name="check" size={14} />}
          </div>
        ))}
      </div>
      <div className="slider-row">
        <span className="sl-label">빠르기</span>
        <input type="range" min={0.5} max={2} step={0.05} value={rate} onChange={(e) => setRate(+e.target.value)} />
        <span className="sl-val">{rate.toFixed(2)}x</span>
      </div>

      <h4>2. 무엇을 읽을까요?</h4>
      <div className="seg tts-mode">
        <button className={mode === 'write' ? 'on' : ''} onClick={() => setMode('write')}>새로 글 쓰기</button>
        <button className={mode === 'existing' ? 'on' : ''} onClick={() => setMode('existing')}>있는 텍스트 읽기</button>
      </div>

      {mode === 'write' ? (
        <div className="tts-write">
          <textarea className="text-input" rows={5} placeholder="읽어 줄 글을 써 주세요" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
          <label className="check"><input type="checkbox" checked={withCaption} onChange={(e) => setWithCaption(e.target.checked)} /> 화면에 자막으로도 넣기</label>
          <div className="row2">
            {listenBtn(text, 'own', '미리 듣기')}
            <button className="wide-btn primary" disabled={!text.trim()} onClick={() => { audio.current?.pause(); setPlaying(null); remember(); speakNewText(text, chosen, rate, withCaption); }}>
              <Icon name="plus" /> 변환하기
            </button>
          </div>
          <p className="hint">미리 들어 보고 마음에 들면 '변환하기'를 누르세요. 재생 위치에 목소리가 들어가요. 목소리 목록의 ▶도 지금 쓴 글로 읽어 줘요.</p>
        </div>
      ) : (
        <div className="tts-existing">
          {textClips.length === 0 ? (
            <p className="muted">아직 타임라인에 텍스트나 자막이 없어요.</p>
          ) : (
            <>
              <div className="row2">
                <button className="wide-btn" onClick={() => setChecked(textClips.map((c) => c.id))}>모두 고르기</button>
                <button className="wide-btn" onClick={() => setChecked([])}>모두 풀기</button>
              </div>
              <div className="tts-clip-list">
                {textClips.map((c) => (
                  <label key={c.id} className={`tts-clip ${live.includes(c.id) ? 'on' : ''}`}>
                    <input type="checkbox" checked={live.includes(c.id)} onChange={() => toggle(c.id)} />
                    <span className="tts-time">{fmtTime(c.start)}</span>
                    <span className="tts-text">{c.text!.content}</span>
                  </label>
                ))}
              </div>
              <div className="row2">
                {listenBtn(firstChecked, 'checked', '미리 듣기')}
                <button className="wide-btn primary" disabled={!live.length} onClick={() => { audio.current?.pause(); setPlaying(null); remember(); speakTextClips(live, chosen, rate); }}>
                  <Icon name="plus" /> {live.length}개 변환하기
                </button>
              </div>
              <p className="hint">미리 듣기는 체크한 것 중 첫 번째 글을 읽어 줘요. 변환하면 각 글자가 시작하는 자리에 목소리가 들어가요.</p>
            </>
          )}
        </div>
      )}
      <p className="hint">모두 이 컴퓨터 안에서 만들어서 돈이 들지 않아요.</p>
    </div>
  );
}
