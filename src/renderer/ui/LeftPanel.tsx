import React, { useEffect, useRef, useState } from 'react';
import { getFilmstrip } from '../lib/filmstrip';
import { Media } from '../model/types';
import { LeftTab, useStore } from '../model/store';
import { EFFECT_GROUPS, EFFECTS, FILTER_PRESETS, TRANSITIONS } from '../model/defaults';
import { TEXT_GROUPS, TEXT_PRESETS, WORD_STICKERS } from '../model/textLooks';
import { EMOJIS, STICKERS, STICKERS_3D, STICKER_3D_GROUPS, STICKER_GROUPS, stickerUrl } from '../model/stickers';
import { LOOPS } from '../render/textArt';
import { EffectTile, GroupChips, TextTile } from './LookTiles';
import { fmtTime } from '../lib/util';
import {
  addEffect, addMediaToTimeline, addSticker, addText, applyFilterPreset, applyTextPreset, applyTextPresetToCaptions, applyTransition, exportSrt, importMedia, importSrt,
  isRecording, toggleRecording,
} from '../lib/actions';
import { syncFolder } from '../lib/folderSync';
import { findClip } from '../model/ops';
import { AutoEditCard } from './AutoEditDialog';
import { Icon } from './icons';
import { ASR_LANGS, ASR_MODELS, autoCaptions } from '../lib/captions';
import { SaveTemplatePanel } from './TemplatePanels';
import { TtsTab } from './TtsPanel';
import { BoardTab } from './BoardPanel';
import { applyClipFx, clearClipFx, CLIP_FX, CLIP_FX_GROUPS } from '../lib/clipFx';
import { applyTextStyle, applyTextStyleToCaptions, removeTextStyle, renameTextStyle, saveTextStyle, useSavedTextStyles } from '../lib/textStyles';

const TABS: { id: LeftTab; name: string; icon: string }[] = [
  { id: 'media', name: '미디어', icon: 'media' },
  { id: 'audio', name: '오디오', icon: 'audio' },
  { id: 'text', name: '텍스트', icon: 'text' },
  { id: 'board', name: '표·자료', icon: 'board' },
  { id: 'sticker', name: '스티커', icon: 'sticker' },
  { id: 'effect', name: '효과', icon: 'effect' },
  { id: 'transition', name: '전환', icon: 'transition' },
  { id: 'filter', name: '필터', icon: 'filter' },
  { id: 'tts', name: '음성', icon: 'speak' },
  { id: 'template', name: '템플릿', icon: 'template' },
];

/** moving the mouse over a video in the list runs through it (Final Cut's browser skimming) */
function ThumbSkim({ media }: { media: Media }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [at, setAt] = useState<number | null>(null);
  const on = useStore((s) => s.skimOn);
  useEffect(() => {
    const c = ref.current, s = getFilmstrip(media);
    if (!c || at === null || !s) return;
    const i = Math.max(0, Math.min(s.count - 1, Math.floor((at * media.duration) / s.interval)));
    c.width = Math.round(s.tileW);
    c.height = Math.round(s.tileH);
    c.getContext('2d')!.drawImage(s.img, (i % s.cols) * s.tileW, Math.floor(i / s.cols) * s.tileH, s.tileW, s.tileH, 0, 0, c.width, c.height);
  }, [at, media]);
  if (!on) return null;
  return (
    <div
      className="thumb-skim"
      onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setAt(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width))); }}
      onPointerLeave={() => setAt(null)}
    >
      {at !== null && getFilmstrip(media) && <><canvas ref={ref} /><i style={{ left: `${at * 100}%` }} /></>}
    </div>
  );
}

function MediaTab({ audioOnly = false }: { audioOnly?: boolean }) {
  const media = useStore((s) => s.project!.media).filter((m) => (audioOnly ? m.kind === 'audio' : true));
  const selectedMediaId = useStore((s) => s.selectedMediaId);
  const selectMedia = useStore((s) => s.selectMedia);
  const [over, setOver] = useState(false);
  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setOver(false);
    const paths = [...e.dataTransfer.files].map((f) => window.moa.pathForFile(f)).filter(Boolean);
    if (paths.length) await importMedia(paths);
  };
  return (
    <div
      className={`media-tab ${over ? 'over' : ''}`}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true); } }}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
    >
      <button className="import-btn" onClick={() => importMedia()}>
        <Icon name="plus" size={20} />
        <span>{audioOnly ? '음악·효과음 가져오기' : '사진·영상 가져오기'}</span>
        <small>파일을 여기로 끌어와도 돼요</small>
      </button>
      {!audioOnly && (
        <button className="wide-btn folder-btn" onClick={() => syncFolder()} title="폴더를 끌어다 놓아도 돼요">
          <Icon name="folder" /> 폴더 가져와서 소리·영상 싱크 맞추기
        </button>
      )}
      {!audioOnly && <AutoEditCard />}
      <div className="media-grid">
        {media.map((m) => (
          <div
            key={m.id}
            className={`media-item kind-${m.kind} ${selectedMediaId === m.id ? 'sel' : ''}`}
            onClick={() => selectMedia(m.id)}
            draggable
            onDragStart={(e) => e.dataTransfer.setData('application/x-moa-media', m.id)}
            onDoubleClick={() => addMediaToTimeline(m)}
            title={m.name}
          >
            <div className="media-thumb" style={{ backgroundImage: m.thumb ? `url(${m.thumb})` : undefined }}>
              {m.kind === 'video' && <ThumbSkim media={m} />}
              {m.kind === 'audio' && <Icon name="audio" size={26} />}
              {m.kind !== 'image' && <span className="dur">{fmtTime(m.duration)}</span>}
              <button className="add" title="타임라인에 추가" onClick={() => addMediaToTimeline(m)}><Icon name="plus" size={14} /></button>
            </div>
            <div className="media-name">{m.name}</div>
          </div>
        ))}
      </div>
      {!media.length && <p className="muted center">아직 가져온 파일이 없어요</p>}
    </div>
  );
}

function AudioTab() {
  const [rec, setRec] = useState(isRecording());
  return (
    <div>
      <button className={`wide-btn ${rec ? 'rec' : ''}`} onClick={async () => setRec(await toggleRecording())}>
        <Icon name={rec ? 'record' : 'mic'} /> {rec ? '녹음 중… 눌러서 끝내기' : '목소리 녹음 (재생 위치에 추가)'}
      </button>
      <p className="hint">영상의 소리만 따로 쓰려면 영상 클립을 선택하고 타임라인 위의 "소리 분리"를 누르세요.</p>
      <MediaTab audioOnly />
    </div>
  );
}

function AutoCaptionBox() {
  const [model, setModel] = useState(() => localStorage.getItem('moa.asrModel') ?? ASR_MODELS[1].id);
  const [lang, setLang] = useState(() => localStorage.getItem('moa.asrLang') ?? 'korean');
  return (
    <div className="auto-cap">
      <div className="auto-cap-row">
        <select value={lang} onChange={(e) => { setLang(e.target.value); localStorage.setItem('moa.asrLang', e.target.value); }}>
          {ASR_LANGS.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
        <select value={model} onChange={(e) => { setModel(e.target.value); localStorage.setItem('moa.asrModel', e.target.value); }}>
          {ASR_MODELS.map((m) => <option key={m.id} value={m.id}>{m.name} · {m.size}</option>)}
        </select>
      </div>
      <button className="wide-btn primary" onClick={() => autoCaptions({ model, language: lang })}>✨ 자동 자막 만들기</button>
      <p className="hint">영상 속 말을 듣고 자막을 만들어 줘요. 모두 이 컴퓨터 안에서 처리되고 영상이 밖으로 나가지 않아요. 처음 한 번만 음성 인식 파일을 내려받아요({ASR_MODELS.find((m) => m.id === model)?.size}).</p>
    </div>
  );
}

function TextTab() {
  const [group, setGroup] = useState(TEXT_GROUPS[1]);
  const [last, setLast] = useState<string | null>(null);
  const project = useStore((s) => s.project);
  const selectedId = useStore((s) => s.selectedId);
  const onText = !!(project && findClip(project, selectedId)?.clip.text);
  const pick = (id: string) => {
    setLast(id);
    if (!applyTextPreset(id)) addText(id, id === 'caption' ? '자막을 입력하세요' : '텍스트');
  };
  return (
    <div>
      <button className="wide-btn primary" onClick={() => addText('plain')}><Icon name="plus" /> 기본 텍스트 추가</button>
      <h4>글자 모양 <small className="muted">{TEXT_PRESETS.length}가지</small></h4>
      <p className="hint">{onText ? '누르면 고른 글자의 모양이 바뀌어요.' : '누르면 재생 위치에 새 글자가 들어가요. 글자를 먼저 고르면 그 글자의 모양이 바뀌어요.'} 마우스를 올리면 움직임이 보여요.</p>
      <GroupChips groups={TEXT_GROUPS} value={group} onChange={setGroup} />
      <div className="preset-grid text-presets looks">
        {TEXT_PRESETS.filter((p) => p.group === group).map((p) => (
          <button key={p.id} className={`text-preset ${last === p.id ? 'active' : ''}`} data-look={p.id} onClick={() => pick(p.id)}>
            <TextTile style={p.style} />
            <small>{p.name}</small>
          </button>
        ))}
      </div>
      <button className="wide-btn" disabled={!last} onClick={() => last && applyTextPresetToCaptions(last)}
        title="크기와 위치는 그대로 두고 모양만 바꿔요">이 모양을 모든 자막에 입히기</button>
      <MyStylesBrowser />
      <h4>자막</h4>
      <AutoCaptionBox />
      <button className="wide-btn" onClick={() => addText('caption', '자막을 입력하세요', true)}><Icon name="plus" /> 재생 위치에 자막 추가</button>
      <div className="row2">
        <button className="wide-btn" onClick={importSrt} title="SRT·VTT 파일. 미디어 칸이나 타임라인에 끌어다 놓아도 돼요">자막 파일 불러오기</button>
        <button className="wide-btn" onClick={exportSrt}>SRT 내보내기</button>
      </div>
    </div>
  );
}

/** saved title / caption looks: double-click = apply to the selected text clips (or add a new text) */
function MyStylesBrowser() {
  const list = useSavedTextStyles();
  const project = useStore((s) => s.project);
  const selectedId = useStore((s) => s.selectedId);
  const selText = project ? findClip(project, selectedId)?.clip : null;
  const [picked, setPicked] = useState<string | null>(null);
  const [naming, setNaming] = useState<string | null>(null);
  const cur = list.find((x) => x.id === picked);
  return (
    <div className="my-styles-browser">
      <h4>내 자막·타이틀 스타일</h4>
      {!list.length && <p className="hint">자막이나 글자를 원하는 모양·위치로 만든 뒤 아래 "지금 모양 저장"을 누르세요. 다음부터는 여기서 더블클릭만 하면 그 모양으로 바뀌어요.</p>}
      <div className="preset-grid text-presets">
        {list.map((st) => (
          <button key={st.id} className={`text-preset my-style-tile ${picked === st.id ? 'active' : ''}`} draggable title="더블클릭: 고른 글자에 적용 (없으면 새로 넣기) · 타임라인 글자 위로 끌어다 놓기"
            onDragStart={(e) => e.dataTransfer.setData('application/x-moa-textstyle', st.id)}
            onClick={() => setPicked(st.id)} onDoubleClick={() => applyTextStyle(st.id)}>
            <TextTile style={st.style} />
            {naming === st.id ? (
              <input autoFocus defaultValue={st.name} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') { renameTextStyle(st.id, e.currentTarget.value); setNaming(null); } if (e.key === 'Escape') setNaming(null); }}
                onBlur={(e) => { renameTextStyle(st.id, e.currentTarget.value); setNaming(null); }} />
            ) : <small>{st.name}</small>}
          </button>
        ))}
      </div>
      <div className="row2">
        <button className="wide-btn" disabled={!selText?.text} title={selText?.text ? '고른 글자의 모양과 위치를 저장해요' : '타임라인에서 글자나 자막을 먼저 고르세요'}
          onClick={() => { if (selText) { const st = saveTextStyle(selText); if (st) { setPicked(st.id); setNaming(st.id); } } }}>+ 지금 모양 저장</button>
        <button className="wide-btn" disabled={!cur} onClick={() => cur && applyTextStyleToCaptions(cur.id)}>모든 자막에 적용</button>
      </div>
      {cur && (
        <div className="row2">
          <button className="wide-btn" onClick={() => setNaming(cur.id)}>이름 바꾸기</button>
          <button className="wide-btn" onClick={() => { removeTextStyle(cur.id); setPicked(null); }}>지우기</button>
        </div>
      )}
    </div>
  );
}

const STICKER_TABS = [...new Set(['예능 글자', ...STICKER_3D_GROUPS, ...STICKER_GROUPS, '이모지'])];

function StickerTab() {
  const [group, setGroup] = useState(STICKER_3D_GROUPS[0]);
  const [loop, setLoop] = useState('');
  const [q, setQ] = useState('');
  const addImage = async () => {
    const paths = await window.moa.openMedia();
    for (const p of paths) addSticker('image', /\.hei[cf]$/i.test(p) ? await window.moa.convertHeic(p).catch(() => p) : p, loop);
  };
  const qq = q.trim();
  const d3 = STICKERS_3D.filter((s) => (qq ? s.name.includes(qq) || s.ch === qq || s.group.includes(qq) : s.group === group));
  const flat = STICKERS.filter((s) => (qq ? s.name.includes(qq) : s.group === group));
  const words = WORD_STICKERS.filter((w) => (qq ? w.text.includes(qq) : group === '예능 글자'));
  const none = !d3.length && !flat.length && !words.length;
  return (
    <div>
      <button className="wide-btn" onClick={addImage}><Icon name="plus" /> 내 이미지로 스티커 만들기</button>
      <input className="sticker-search" placeholder="스티커 찾기 (예: 하트, 강아지)" value={q} onChange={(e) => setQ(e.target.value)} />
      {!qq && <GroupChips groups={STICKER_TABS} value={group} onChange={setGroup} />}
      {group !== '예능 글자' || qq ? (
        <label className="loop-pick">움직임
          <select value={loop} onChange={(e) => setLoop(e.target.value)}>
            <option value="">없음</option>
            {LOOPS.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </label>
      ) : <p className="hint">넣은 뒤 오른쪽 패널에서 글자를 마음대로 바꿀 수 있어요.</p>}
      {words.length > 0 && (
        <div className="preset-grid looks">
          {words.map((w) => (
            <button key={w.text} className="text-preset" title={w.text} onClick={() => addText(w.look, w.text)}>
              <TextTile style={TEXT_PRESETS.find((p) => p.id === w.look)!.style} text={w.text} />
            </button>
          ))}
        </div>
      )}
      <div className="sticker-grid">
        {d3.map((s) => (
          <button key={s.id} className={`sticker-item ${loop ? 'loop-' + loop : ''}`} title={s.name} onClick={() => addSticker('svg', s.id, loop)}><img src={stickerUrl(s.id)} alt={s.name} loading="lazy" /></button>
        ))}
        {flat.map((s) => (
          <button key={s.id} className={`sticker-item ${loop ? 'loop-' + loop : ''}`} title={s.name} onClick={() => addSticker('svg', s.id, loop)}><img src={stickerUrl(s.id)} alt={s.name} loading="lazy" /></button>
        ))}
      </div>
      {!qq && group === '이모지' && (
        <div className="sticker-grid emoji">
          {EMOJIS.map((e) => <button key={e} className="sticker-item" onClick={() => addSticker('emoji', e, loop)}>{e}</button>)}
        </div>
      )}
      {qq && none && <p className="muted center">"{qq}" 스티커를 찾지 못했어요</p>}
    </div>
  );
}

/** "transform: scaleX(-1)" → { transform: 'scaleX(-1)' } */
const cssOf = (decl: string): React.CSSProperties => {
  const [k, v] = decl.split(/:(.+)/);
  return { [k.trim().replace(/-([a-z])/g, (_, c) => c.toUpperCase())]: v.trim() } as React.CSSProperties;
};

function ClipFxTiles() {
  const project = useStore((s) => s.project);
  const selectedId = useStore((s) => s.selectedId);
  const sel = project ? findClip(project, selectedId)?.clip : null;
  return (
    <>
      <h4>클립 효과 <small className="muted">영상·사진에 바로</small></h4>
      <p className="hint">클립을 고르고 효과를 누르거나 더블클릭하세요. 타임라인의 클립 위로 끌어다 놓아도 돼요. 한 번 더 누르면 꺼져요.</p>
      {CLIP_FX_GROUPS.map((g) => (
        <div key={g}>
          <h5 className="fx-group">{g}</h5>
          <div className="preset-grid">
            {CLIP_FX.filter((f) => f.group === g).map((f) => (
              <button key={f.id} className={`clipfx-item ${sel && f.on(sel) ? 'active' : ''}`} draggable
                onDragStart={(e) => e.dataTransfer.setData('application/x-moa-clipfx', f.id)}
                onClick={(e) => { if (e.detail === 1) applyClipFx(f.id); }}>
                <span className="clipfx-swatch"><i style={cssOf(f.sample)}>가</i></span>
                <small>{f.name}</small>
              </button>
            ))}
          </div>
        </div>
      ))}
      <button className="wide-btn" onClick={clearClipFx}>고른 클립의 기본 효과 모두 지우기</button>
    </>
  );
}

function EffectTab() {
  const [group, setGroup] = useState(EFFECT_GROUPS[0]);
  return (
    <div>
      <h4>화면 효과 <small className="muted">{EFFECTS.length}가지 · 따로 한 겹 올리기</small></h4>
      <p className="hint">재생 위치에 2초 길이로 들어가고, 그 아래 모든 화면에 적용돼요. 마우스를 올리면 움직임이 보여요.</p>
      <GroupChips groups={EFFECT_GROUPS} value={group} onChange={setGroup} />
      <div className="preset-grid">
        {EFFECTS.filter((e) => e.group === group).map((e) => (
          <button key={e.id} className={`fx-item fx-${e.id}`} onClick={() => addEffect(e.id)}>
            <EffectTile type={e.id} />
            <small>{e.name}</small>
          </button>
        ))}
      </div>
      <ClipFxTiles />
    </div>
  );
}

function TransitionTab() {
  // select stable references only (a fresh object each time would re-render forever)
  const project = useStore((s) => s.project);
  const selectedId = useStore((s) => s.selectedId);
  const sel = project ? findClip(project, selectedId) : null;
  const current = sel?.clip.transition?.type ?? null;
  return (
    <div>
      <p className="hint">타임라인에서 두 클립 사이의 <Icon name="transition" size={11} /> 버튼을 누른 뒤 전환을 고르세요.</p>
      <div className="preset-grid">
        <button className={`tr-item ${current === null && sel ? 'active' : ''}`} onClick={() => applyTransition(null)}>
          <span className="tr-swatch none">없음</span><small>없음</small>
        </button>
        {TRANSITIONS.map((t) => (
          <button key={t.id} className={`tr-item ${current === t.id ? 'active' : ''}`} onClick={() => applyTransition(t.id)}>
            <span className={`tr-swatch tr-${t.id}`}><i /><b /></span>
            <small>{t.name}</small>
          </button>
        ))}
      </div>
      <button className="wide-btn" disabled={!current} onClick={() => applyTransition(current, sel?.clip.transition?.duration ?? 0.6, true)}>
        이 전환을 모든 클립 사이에 적용
      </button>
    </div>
  );
}

function FilterTab() {
  // select stable references only (a fresh object each time would re-render forever)
  const project = useStore((s) => s.project);
  const selectedId = useStore((s) => s.selectedId);
  const sel = project ? findClip(project, selectedId) : null;
  const current = sel?.clip.filter.preset ?? null;
  return (
    <div>
      <p className="hint">영상이나 사진 클립을 선택하고 필터를 고르세요. 세기는 오른쪽 패널에서 조절해요.</p>
      <div className="preset-grid">
        <button className={`filter-item ${!current ? 'active' : ''}`} onClick={() => applyFilterPreset(null)}>
          <span className="filter-swatch" style={{ background: '#444' }}>없음</span><small>원본</small>
        </button>
        {FILTER_PRESETS.map((f) => (
          <button key={f.id} className={`filter-item ${current === f.id ? 'active' : ''}`} onClick={() => applyFilterPreset(f.id)}>
            <span className="filter-swatch" style={{ background: f.swatch }} />
            <small>{f.name}</small>
          </button>
        ))}
      </div>
      <button className="wide-btn" disabled={!current} onClick={() => applyFilterPreset(current, true)}>이 필터를 모든 클립에 적용</button>
    </div>
  );
}

export function LeftPanel() {
  const tab = useStore((s) => s.leftTab);
  const setTab = useStore((s) => s.setLeftTab);
  return (
    <div className="left-panel">
      <nav className="left-tabs">
        {TABS.map((t) => (
          <button key={t.id} className={tab === t.id ? 'active' : ''} onClick={() => setTab(t.id)}>
            <Icon name={t.icon} size={20} />
            <span>{t.name}</span>
          </button>
        ))}
      </nav>
      <div className="left-body">
        {tab === 'media' && <MediaTab />}
        {tab === 'audio' && <AudioTab />}
        {tab === 'text' && <TextTab />}
        {tab === 'board' && <BoardTab />}
        {tab === 'sticker' && <StickerTab />}
        {tab === 'effect' && <EffectTab />}
        {tab === 'transition' && <TransitionTab />}
        {tab === 'filter' && <FilterTab />}
        {tab === 'tts' && <TtsTab />}
        {tab === 'template' && <SaveTemplatePanel />}
      </div>
    </div>
  );
}
