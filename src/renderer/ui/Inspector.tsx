import { ColorInput } from './ColorPicker';
import { DECOS, LETTER_LOOPS, LOOPS } from '../render/textArt';
import { applyTextStyle, removeTextStyle, saveTextStyle, useSavedTextStyles } from '../lib/textStyles';
import { clearMarkers, cutAtBeats, findBeats, fitClipsToBeats } from '../lib/beats';
import React, { useEffect, useRef, useState } from 'react';
import { loadSegmenter, onSegmenterReady, segmenterReady } from '../lib/segment';
import { useStore } from '../model/store';
import { levelAt, MAX_VOLUME, putKey, removeKey } from '../model/volume';
import { AnimProp, BoxShape, Clip, MaskSpec, Project, TextStyle } from '../model/types';
import {
  ANIMATIONS_IN, ANIMATIONS_OUT, ASPECTS, EFFECT_GROUPS, EFFECTS, FILTER_PRESETS, TEXT_PRESETS, TRANSITIONS, defaultFilter,
} from '../model/defaults';
import { closeGaps, findClip, maxDuration, mediaOf, prevAdjacent, resolveOverlaps, followMain } from '../model/ops';
import { copyAttributes, openPasteAttributes } from '../lib/attributes';
import { afterOf, beforeOf, blendsSound, standsStill } from '../model/transition';
import { propValue, transitionDefaultDir } from '../render/compositor';
import {
  SPEED_CURVES, VOICE_PRESETS, applyTransition, setTransitionSpan, setClipSpeed, setSpeedCurve, setStabilize, setLut, speakTextClips, applyStyleToAllCaptions, detachAudio, setVoice, hasKeyframeAt, pickBackgroundImage, pickCoverImage, pickFill, replaceClipMedia, saveFrameAsPhoto, setAnimProp, setCoverFromFrame, toggleKeyframe,
} from '../lib/actions';
import { mediaUrl } from '../lib/util';
import { deleteKeys, jumpToKey, keyBeside, KeyProp, keyTimes, MOTION, onKey } from '../lib/keyframes';
import { Icon } from './icons';
import { FontPicker } from './FontPicker';
import { BoardDataEditor } from './BoardPanel';
import { EMPTY, fillName } from '../render/fills';
import { FillPicker } from './BackgroundPanel';
import { BOARD_ACCENTS, BOARD_THEMES } from '../render/board';
import { photoDuration, setPhotoDuration } from '../lib/prefs';

const S = () => useStore.getState();

/** how a value is shown and typed: display = value * k + b, with d decimals and a unit */
interface Unit { k?: number; b?: number; d?: number; u?: string }
const U = {
  pct: { k: 100, d: 0, u: '%' },
  pos: { k: 100, b: -50, d: 0 },
  k100: { k: 100, d: 0 },
  deg: { d: 0, u: '°' },
  int: { d: 0 },
  sec: { d: 1, u: '초' },
  d1: { d: 1 },
  d2: { d: 2 },
} satisfies Record<string, Unit>;

/** number box: type a value (Enter), arrow keys step, or drag left/right on it */
function NumBox({ value, min, max, step, unit, onChange, wide }: {
  value: number; min: number; max: number; step: number; unit: Unit; onChange: (v: number) => void; wide?: boolean;
}) {
  const k = unit.k ?? 1, b = unit.b ?? 0, d = unit.d ?? 2;
  const shown = (value * k + b).toFixed(d);
  const [text, setText] = useState<string | null>(null);
  const clampV = (v: number) => Math.min(max, Math.max(min, v));
  const commit = () => {
    if (text === null) return;
    const n = parseFloat(text.replace(',', '.'));
    setText(null);
    if (!Number.isFinite(n)) return;
    S().checkpoint();
    onChange(clampV((n - b) / k));
  };
  const drag = (e: React.PointerEvent<HTMLInputElement>) => {
    if (document.activeElement === e.currentTarget) return;
    const x0 = e.clientX, v0 = value;
    let moved = false;
    const el = e.currentTarget;
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - x0;
      if (!moved && Math.abs(dx) < 3) return;
      if (!moved) { moved = true; S().checkpoint(); document.body.classList.add('num-dragging'); }
      const per = (max - min) / 300 * (ev.shiftKey ? 0.2 : 1);
      onChange(clampV(Math.round((v0 + dx * per) / step) * step));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      document.body.classList.remove('num-dragging');
      if (!moved) { el.focus(); el.select(); }
    };
    e.preventDefault();
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  return (
    <span className={`num-box ${wide ? 'wide' : ''}`}>
      <input
        type="text" inputMode="decimal" value={text ?? shown}
        onPointerDown={drag}
        onFocus={(e) => setText(e.target.value)}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          else if (e.key === 'Escape') { setText(null); (e.target as HTMLInputElement).blur(); }
          else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const dir = e.key === 'ArrowUp' ? 1 : -1;
            const st = (e.shiftKey ? 10 : 1) * Math.max(step, 1 / k);
            S().checkpoint();
            const nv = clampV(value + dir * st);
            onChange(nv);
            setText((nv * k + b).toFixed(d));
          }
        }}
      />
      {unit.u && <i>{unit.u}</i>}
    </span>
  );
}

/** round dial for angles: drag around the circle (Shift = 15° steps) */
function Dial({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const down = (e: React.PointerEvent) => {
    e.preventDefault();
    S().checkpoint();
    const set = (ev: { clientX: number; clientY: number; shiftKey: boolean }) => {
      const r = ref.current!.getBoundingClientRect();
      let a = (Math.atan2(ev.clientY - (r.top + r.height / 2), ev.clientX - (r.left + r.width / 2)) * 180) / Math.PI + 90;
      if (a > 180) a -= 360;
      if (ev.shiftKey) a = Math.round(a / 15) * 15;
      else a = Math.round(a);
      onChange(a);
    };
    set(e);
    const move = (ev: PointerEvent) => set(ev);
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  return (
    <div className="dial" ref={ref} onPointerDown={down} onDoubleClick={() => { S().checkpoint(); onChange(0); }} title="돌려서 각도 조절 (Shift = 15° 단위, 두 번 클릭 = 0°)">
      <div className="dial-hand" style={{ transform: `rotate(${value}deg)` }} />
    </div>
  );
}

type Nav = { prev: boolean; next: boolean; go: (dir: -1 | 1) => void };

/** ‹ › between the keyframes of these properties */
function keyNav(clip: Clip, props: KeyProp[], time: number, fps: number): Nav {
  return {
    prev: keyBeside(clip, props, -1, time, fps) !== undefined,
    next: keyBeside(clip, props, 1, time, fps) !== undefined,
    go: (dir) => jumpToKey(clip.id, props, dir),
  };
}

function KeyArrow({ nav, dir, keys = '' }: { nav: Nav; dir: -1 | 1; keys?: string }) {
  return (
    <button
      type="button" className="kf-go" disabled={dir < 0 ? !nav.prev : !nav.next}
      title={(dir < 0 ? '이전 키프레임으로' : '다음 키프레임으로') + keys}
      // the button must not keep the focus: the space bar plays
      onClick={(e) => { e.currentTarget.blur(); nav.go(dir); }}
    >
      <svg width={11} height={11} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3.4} strokeLinecap="round" strokeLinejoin="round"><path d={dir < 0 ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'} /></svg>
    </button>
  );
}

/** all keyframes of the clip's motion: how many there are, which one the playhead is on */
function KeyframeBar({ clip, time, fps }: { clip: Clip; time: number; fps: number }) {
  const ts = keyTimes(clip, MOTION, fps);
  if (!ts.length) return null;
  const at = ts.findIndex((t) => onKey(clip, t, time, fps));
  const nav = keyNav(clip, MOTION, time, fps);
  return (
    <div className={`kf-bar ${at >= 0 ? 'on' : ''}`}>
      <Icon name="diamond" size={13} />
      <span>키프레임</span>
      <KeyArrow nav={nav} dir={-1} keys=" (⌥;)" />
      <b>{at >= 0 ? `${at + 1} / ${ts.length}` : `${ts.length}개`}</b>
      <KeyArrow nav={nav} dir={1} keys=" (⌥')" />
      <button type="button" className="kf-go kf-del" disabled={at < 0} title={at < 0 ? '‹ › 로 키프레임에 가면 지울 수 있어요' : '이 키프레임 지우기 (⌫)'} onClick={(e) => { e.currentTarget.blur(); useStore.setState({ keySel: null }); deleteKeys(clip.id, ts[at], MOTION); }}><Icon name="trash" size={13} /></button>
    </div>
  );
}

function Slider({
  label, value, min, max, step = 0.01, onChange, unit = U.d2, kf, dial,
}: {
  label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void;
  unit?: Unit; kf?: { active: boolean; has: boolean; onToggle: () => void; nav: Nav }; dial?: boolean;
}) {
  return (
    <div className={`slider-row ${dial ? 'dial-row' : ''}`}>
      <span className="sl-label">{label}</span>
      {dial ? (
        <>
          <Dial value={value} onChange={onChange} />
          <span className="dial-quick">
            <button type="button" title="왼쪽으로 90° 돌리기" onClick={() => { S().checkpoint(); onChange(((value - 90 + 540) % 360) - 180); }}>↺ 90°</button>
            <button type="button" title="오른쪽으로 90° 돌리기" onClick={() => { S().checkpoint(); onChange(((value + 90 + 540) % 360) - 180); }}>↻ 90°</button>
          </span>
        </>
      ) : (
        <input
          type="range" min={min} max={max} step={step} value={value}
          onPointerDown={() => S().checkpoint()}
          onChange={(e) => onChange(+e.target.value)}
        />
      )}
      <NumBox value={value} min={min} max={max} step={step} unit={unit} onChange={onChange} />
      {kf && (
        <span className={`kf-set ${kf.has ? 'has' : ''}`}>
        <KeyArrow nav={kf.nav} dir={-1} />
        <button
          type="button"
          className={`kf-btn ${kf.active ? 'on' : ''} ${kf.has ? 'has' : ''}`}
          title={kf.active ? '키프레임 삭제' : '이 위치에 키프레임 추가'}
          onClick={(e) => { e.preventDefault(); kf.onToggle(); }}
        >
          <Icon name="diamond" size={13} />
        </button>
        <KeyArrow nav={kf.nav} dir={1} />
        </span>
      )}
    </div>
  );
}

function Seg<T extends string>({ value, options, onChange }: { value: T; options: { v: T; l: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="seg">
      {options.map((o) => (
        <button key={o.v} className={o.v === value ? 'on' : ''} onClick={() => onChange(o.v)}>{o.l}</button>
      ))}
    </div>
  );
}

/** update helper for the selected clip; `live` = while dragging a slider (history recorded on pointer down) */
function edit(id: string, fn: (c: Clip, p: Project) => void, live = true) {
  S().update((p) => { const f = findClip(p, id); if (f) fn(f.clip, p); }, !live);
}

function TransformSection({ clip, project, time }: { clip: Clip; project: Project; time: number }) {
  const lt = Math.min(clip.duration, Math.max(0, time - clip.start));
  const inside = time >= clip.start && time <= clip.start + clip.duration;
  const kf = (prop: AnimProp) => ({
    active: inside && hasKeyframeAt(clip, prop, lt, project.fps),
    has: !!clip.keyframes[prop]?.length,
    nav: keyNav(clip, [prop], time, project.fps),
    onToggle: () => (inside ? toggleKeyframe(clip.id, prop) : S().showToast('재생 위치를 이 클립 안으로 옮겨주세요')),
  });
  const isMedia = !!clip.mediaId;
  return (
    <section>
      <h4>위치·크기 <small className="muted">◆ = 키프레임 (시간에 따라 움직이기)</small></h4>
      <KeyframeBar clip={clip} time={time} fps={project.fps} />
      <Slider label="크기" value={propValue(clip, 'scale', lt)} min={0.05} max={5} onChange={(v) => setAnimProp(clip.id, 'scale', v, false)} unit={U.pct} kf={kf('scale')} />
      <Slider label="가로 위치" value={propValue(clip, 'x', lt)} min={-0.5} max={1.5} onChange={(v) => setAnimProp(clip.id, 'x', v, false)} unit={U.pos} kf={kf('x')} />
      <Slider label="세로 위치" value={propValue(clip, 'y', lt)} min={-0.5} max={1.5} onChange={(v) => setAnimProp(clip.id, 'y', v, false)} unit={U.pos} kf={kf('y')} />
      <Slider label="회전" value={propValue(clip, 'rotation', lt)} min={-180} max={180} step={1} onChange={(v) => setAnimProp(clip.id, 'rotation', v, false)} unit={U.deg} dial kf={kf('rotation')} />
      <Slider label="불투명도" value={propValue(clip, 'opacity', lt)} min={0} max={1} onChange={(v) => setAnimProp(clip.id, 'opacity', v, false)} unit={U.pct} kf={kf('opacity')} />
      <div className="btn-row">
        <button onClick={() => edit(clip.id, (c) => { c.flipH = !c.flipH; }, false)}>좌우 반전</button>
        <button onClick={() => edit(clip.id, (c) => { c.flipV = !c.flipV; }, false)}>상하 반전</button>
        <button onClick={() => edit(clip.id, (c) => { c.transform = { x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1 }; c.keyframes = c.keyframes.volume ? { volume: c.keyframes.volume } : {}; }, false)}>초기화</button>
      </div>
      {isMedia && (
        <>
          <div className="btn-row"><button onClick={() => replaceClipMedia(clip.id)}>클립 교체 (다른 사진·영상으로)</button></div>
          <h4>화면 채우기</h4>
          <Seg value={clip.fit} options={[{ v: 'fit', l: '맞춤 (전체 보이기)' }, { v: 'fill', l: '채우기 (꽉 차게)' }]} onChange={(v) => edit(clip.id, (c) => { c.fit = v; }, false)} />
          <CutoutSection clip={clip} project={project} />
          {(clip.stab || mediaOf(project, clip)?.kind === 'video') && (
            <>
              <h4>손떨림 보정</h4>
              <div className="anim-chips">
                {['끄기', '약하게', '보통', '강하게'].map((name, i) => (
                  <button key={i} className={(clip.stab?.level ?? 0) === i ? 'on' : ''} onClick={() => setStabilize(clip.id, i)}>{name}</button>
                ))}
              </div>
              <p className="hint">걸으면서 찍은 영상처럼 흔들리는 화면을 부드럽게 잡아 줘요. 가장자리가 살짝 확대될 수 있어요.</p>
            </>
          )}
          <ChromaSection clip={clip} />
          <h4>자르기 (크롭)</h4>
          <Slider label="왼쪽" value={clip.crop.l} min={0} max={0.45} onChange={(v) => edit(clip.id, (c) => { c.crop.l = v; })} unit={U.pct} />
          <Slider label="오른쪽" value={clip.crop.r} min={0} max={0.45} onChange={(v) => edit(clip.id, (c) => { c.crop.r = v; })} unit={U.pct} />
          <Slider label="위" value={clip.crop.t} min={0} max={0.45} onChange={(v) => edit(clip.id, (c) => { c.crop.t = v; })} unit={U.pct} />
          <Slider label="아래" value={clip.crop.b} min={0} max={0.45} onChange={(v) => edit(clip.id, (c) => { c.crop.b = v; })} unit={U.pct} />
        </>
      )}
      <h4>혼합 모드</h4>
      <select className="full-select" value={clip.blend ?? 'source-over'} onChange={(e) => edit(clip.id, (c) => { c.blend = e.target.value === 'source-over' ? undefined : e.target.value; }, false)}>
        {BLENDS.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
      </select>
      <MaskSection clip={clip} />
    </section>
  );
}

const BLENDS = [
  { id: 'source-over', name: '보통' },
  { id: 'multiply', name: '곱하기 (어둡게 겹치기)' },
  { id: 'screen', name: '스크린 (밝게 겹치기)' },
  { id: 'overlay', name: '오버레이' },
  { id: 'soft-light', name: '소프트 라이트' },
  { id: 'hard-light', name: '하드 라이트' },
  { id: 'darken', name: '어둡게' },
  { id: 'lighten', name: '밝게' },
  { id: 'color-dodge', name: '색상 닷지' },
  { id: 'color-burn', name: '색상 번' },
  { id: 'difference', name: '차이' },
  { id: 'exclusion', name: '제외' },
  { id: 'hue', name: '색조' },
  { id: 'saturation', name: '채도' },
  { id: 'color', name: '색상' },
  { id: 'luminosity', name: '광도' },
];

const MASKS: { id: MaskSpec['type']; name: string }[] = [
  { id: 'circle', name: '원' },
  { id: 'rect', name: '네모' },
  { id: 'linear', name: '선형' },
  { id: 'mirror', name: '띠' },
];
function MaskSection({ clip }: { clip: Clip }) {
  const mk = clip.mask;
  const set = (fn: (m: MaskSpec) => void, live = true) => edit(clip.id, (c) => { if (c.mask) fn(c.mask); }, live);
  return (
    <>
      <h4>마스크 (모양대로 보이기)</h4>
      <div className="anim-chips">
        <button className={!mk ? 'on' : ''} onClick={() => edit(clip.id, (c) => { c.mask = undefined; }, false)}>없음</button>
        {MASKS.map((m) => (
          <button key={m.id} className={mk?.type === m.id ? 'on' : ''} onClick={() => edit(clip.id, (c) => {
            c.mask = { x: 0, y: 0, w: 0.6, h: m.id === 'mirror' ? 0.4 : 0.6, rotation: 0, round: 0, feather: 0.2, invert: false, ...c.mask, type: m.id };
          }, false)}>{m.name}</button>
        ))}
      </div>
      {mk && (
        <>
          <Slider label="가로 위치" value={mk.x} min={-0.5} max={0.5} onChange={(v) => set((m) => { m.x = v; })} unit={U.k100} />
          <Slider label="세로 위치" value={mk.y} min={-0.5} max={0.5} onChange={(v) => set((m) => { m.y = v; })} unit={U.k100} />
          {mk.type !== 'linear' && mk.type !== 'mirror' && <Slider label="너비" value={mk.w} min={0.05} max={1.5} onChange={(v) => set((m) => { m.w = v; })} unit={U.pct} />}
          {mk.type !== 'linear' && <Slider label="높이" value={mk.h} min={0.05} max={1.5} onChange={(v) => set((m) => { m.h = v; })} unit={U.pct} />}
          <Slider label="회전" value={mk.rotation} min={-180} max={180} step={1} onChange={(v) => set((m) => { m.rotation = v; })} unit={U.deg} dial />
          {mk.type === 'rect' && <Slider label="둥근 모서리" value={mk.round} min={0} max={1} onChange={(v) => set((m) => { m.round = v; })} unit={U.pct} />}
          <Slider label="부드럽게" value={mk.feather} min={0} max={1} onChange={(v) => set((m) => { m.feather = v; })} unit={U.pct} />
          <label className="check"><input type="checkbox" checked={mk.invert} onChange={(e) => set((m) => { m.invert = e.target.checked; }, false)} /> 반대로 (모양 안쪽을 지우기)</label>
        </>
      )}
    </>
  );
}

function CutoutSection({ clip, project }: { clip: Clip; project: Project }) {
  const cut = clip.cutout;
  const ready = useSegReady(!!cut);
  const onMain = project.tracks.find((t) => t.kind === 'video')?.clips.includes(clip);
  return (
    <>
      <h4>배경 지우기 (사람 자동 인식)</h4>
      <div className="anim-chips">
        <button className={!cut ? 'on' : ''} onClick={() => edit(clip.id, (c) => { c.cutout = undefined; }, false)}>끄기</button>
        <button className={cut?.mode === 'remove' ? 'on' : ''} onClick={() => edit(clip.id, (c) => { c.cutout = { blur: 0.5, ...c.cutout, mode: 'remove' }; }, false)}>배경 지우기</button>
        <button className={cut?.mode === 'blur' ? 'on' : ''} onClick={() => edit(clip.id, (c) => { c.cutout = { blur: 0.5, ...c.cutout, mode: 'blur' }; }, false)}>배경만 흐리게</button>
      </div>
      {cut && !ready && <p className="hint">사람을 찾는 기능을 준비하는 중이에요…</p>}
      {cut?.mode === 'blur' && <Slider label="흐림 정도" value={cut.blur} min={0} max={1} onChange={(v) => edit(clip.id, (c) => { c.cutout!.blur = v; })} unit={U.pct} />}
      {cut?.mode === 'remove' && (
        <>
          <p className="hint">{onMain
            ? '지운 자리에 깔 배경을 고르세요. 영상을 배경으로 쓰려면 배경 영상을 메인에, 이 클립을 그 위 층으로 옮기면 돼요.'
            : '지운 자리에는 아래 층(메인 영상 등)이 보여요.'}</p>
          {onMain && (
            <div className="bg-row">
              {['#000000', '#ffffff', '#00b140', '#4dabf7', '#ffd43b'].map((c) => (
                <button key={c} className={`swatch ${project.background === c ? 'on' : ''}`} style={{ background: c }} onClick={() => S().update((p) => { p.background = c; })} />
              ))}
              {['#ff9a8b,#ff6a88', '#a18cd1,#fbc2eb', '#84fab0,#8fd3f4'].map((g) => (
                <button key={g} className={`swatch ${project.background === 'grad:' + g ? 'on' : ''}`} style={{ background: `linear-gradient(135deg, ${g})` }} onClick={() => S().update((p) => { p.background = 'grad:' + g; })} />
              ))}
              <button className={project.background.startsWith('media:') ? 'on' : ''} onClick={pickBackgroundImage}>사진…</button>
            </div>
          )}
        </>
      )}
    </>
  );
}

function useSegReady(want: boolean) {
  const [ready, setReady] = useState(segmenterReady());
  useEffect(() => {
    if (!want || ready) return;
    const off = onSegmenterReady(() => setReady(segmenterReady()));
    loadSegmenter();
    return () => { off(); };
  }, [want, ready]);
  return ready;
}

function ChromaSection({ clip }: { clip: Clip }) {
  const ck = clip.chroma;
  const set = (fn: (c: NonNullable<Clip['chroma']>) => void, live = true) => edit(clip.id, (c) => { if (c.chroma) fn(c.chroma); }, live);
  return (
    <>
      <h4>크로마키 (초록·파란 배경 지우기)</h4>
      <div className="anim-chips">
        <button className={!ck ? 'on' : ''} onClick={() => edit(clip.id, (c) => { c.chroma = undefined; }, false)}>끄기</button>
        <button className={ck?.auto === 'green' ? 'on' : ''} onClick={() => edit(clip.id, (c) => { c.chroma = { similarity: 0.4, smooth: 0.25, ...c.chroma, color: '#00b140', auto: 'green' }; }, false)}>초록 배경</button>
        <button className={ck?.auto === 'blue' ? 'on' : ''} onClick={() => edit(clip.id, (c) => { c.chroma = { similarity: 0.4, smooth: 0.25, ...c.chroma, color: '#0047bb', auto: 'blue' }; }, false)}>파란 배경</button>
        <label className={`chip-color ${ck && !ck.auto ? 'on' : ''}`}>직접 고르기 <ColorInput value={ck?.color ?? '#00b140'} onStart={() => S().checkpoint()} onChange={(v) => edit(clip.id, (c) => { c.chroma = { similarity: 0.4, smooth: 0.25, ...c.chroma, color: v, auto: undefined }; })} /></label>
      </div>
      {ck && (
        <>
          <Slider label="지우는 범위" value={ck.similarity} min={0} max={1} onChange={(v) => set((c) => { c.similarity = v; })} unit={U.pct} />
          <Slider label="경계 부드럽게" value={ck.smooth} min={0} max={1} onChange={(v) => set((c) => { c.smooth = v; })} unit={U.pct} />
          <p className="hint">초록이 덜 지워지면 "지우는 범위"를 올려 주세요. 지운 자리에는 아래 트랙의 영상이 보여요. 메인 트랙 영상이면 배경색이 보이니, 크로마키 영상은 다른 영상 위 트랙에 올려 쓰세요.</p>
        </>
      )}
    </>
  );
}

function MyTextStyles({ clip }: { clip: Clip }) {
  const list = useSavedTextStyles();
  return (
    <div className="my-styles">
      <h4>내 스타일 <small className="muted">텍스트 탭에서 더블클릭해도 돼요</small></h4>
      <div className="preset-chips">
        {list.map((st) => (
          <span key={st.id} className="my-style">
            <button style={{ fontFamily: st.style.font, color: st.style.color, WebkitTextStroke: st.style.strokeWidth ? `0.5px ${st.style.strokeColor}` : undefined, background: st.style.bgOpacity > 0.05 ? st.style.bgColor : undefined }}
              onClick={() => applyTextStyle(st.id, [clip.id])}>{st.name}</button>
            <button className="x" title="지우기" onClick={() => removeTextStyle(st.id)}>×</button>
          </span>
        ))}
        <button className="add-style" onClick={() => { saveTextStyle(clip); S().showToast('지금 글자 모양과 위치를 "내 스타일"에 저장했어요'); }}>+ 지금 모양 저장</button>
      </div>
    </div>
  );
}

function SpeakBox({ clip }: { clip: Clip }) {
  return (
    <div className="speak-box">
      <button className="wide-btn" onClick={() => { S().select(clip.id); S().setLeftTab('tts'); }}>🔊 이 글자를 목소리로 읽기 (음성 탭 열기)</button>
    </div>
  );
}

const BOX_SHAPES: { v: BoxShape; l: string }[] = [
  { v: 'round', l: '둥근 상자' }, { v: 'lines', l: '줄마다' }, { v: 'pill', l: '알약' }, { v: 'sharp', l: '네모' }, { v: 'slant', l: '기울인' }, { v: 'under', l: '형광펜' }, { v: 'bar', l: '옆줄' }, { v: 'speech', l: '말풍선' }, { v: 'card', l: '겹친 카드' }, { v: 'tape', l: '테이프' },
];

/** glow, second outline, colour blend, block shadow, decorations and movement of a text */
function TextDecor({ t, set }: { t: TextStyle; set: (fn: (c: Clip) => void, live?: boolean) => void }) {
  const tx = (fn: (x: TextStyle) => void, live = false) => set((c) => fn(c.text!), live);
  const color = (value: string, fn: (x: TextStyle, v: string) => void) => <ColorInput value={value} onStart={() => S().checkpoint()} onChange={(v) => tx((x) => fn(x, v), true)} />;
  const loops = [...LOOPS, ...LETTER_LOOPS];
  return (
    <div className="text-decor">
      <div className="decor-row">
        <label className="check"><input type="checkbox" checked={!!t.glow} onChange={(e) => tx((x) => { x.glow = e.target.checked ? { color: '#ff3d86', size: 0.32, strength: 3 } : undefined; })} /> 번지는 빛</label>
        {t.glow && color(t.glow.color, (x, v) => { x.glow!.color = v; })}
      </div>
      {t.glow && <Slider label="번지는 정도" value={t.glow.size} min={0.05} max={0.8} onChange={(v) => tx((x) => { x.glow!.size = v; }, true)} unit={U.pct} />}
      <div className="decor-row">
        <label className="check"><input type="checkbox" checked={!!t.stroke2} onChange={(e) => tx((x) => { x.stroke2 = e.target.checked ? { color: '#ffffff', width: 6 } : undefined; })} /> 바깥 테두리 한 겹 더</label>
        {t.stroke2 && color(t.stroke2.color, (x, v) => { x.stroke2!.color = v; })}
      </div>
      {t.stroke2 && <Slider label="바깥 두께" value={t.stroke2.width} min={0.5} max={20} step={0.5} onChange={(v) => tx((x) => { x.stroke2!.width = v; }, true)} unit={U.d1} />}
      <div className="decor-row">
        <label className="check"><input type="checkbox" checked={!!t.gradient} onChange={(e) => tx((x) => { x.gradient = e.target.checked ? { colors: ['#fff3a0', '#ff5fa2'], dir: 'down' } : undefined; })} /> 색 섞기</label>
        {t.gradient && t.gradient.colors.map((col, i) => <React.Fragment key={i}>{color(col, (x, v) => { x.gradient!.colors[i] = v; })}</React.Fragment>)}
        {t.gradient && <button onClick={() => tx((x) => { x.gradient!.dir = x.gradient!.dir === 'down' ? 'right' : 'down'; })}>{t.gradient.dir === 'down' ? '↓' : '→'}</button>}
      </div>
      <div className="decor-row">
        <label className="check"><input type="checkbox" checked={!!t.solid} onChange={(e) => tx((x) => { x.solid = e.target.checked ? { color: '#111111', dx: 4, dy: 5 } : undefined; })} /> 입체 그림자</label>
        {t.solid && color(t.solid.color, (x, v) => { x.solid!.color = v; })}
      </div>
      <div className="decor-row"><span>꾸미기</span>
        <select value={t.deco?.kind ?? ''} onChange={(e) => tx((x) => { x.deco = e.target.value ? { kind: e.target.value, color: x.deco?.color ?? '#ff8dbb' } : undefined; })}>
          <option value="">없음</option>
          {DECOS.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
        {t.deco && color(t.deco.color, (x, v) => { x.deco!.color = v; })}
      </div>
      <div className="decor-row"><span>움직임</span>
        <select value={t.motion?.type ?? ''} onChange={(e) => tx((x) => { x.motion = e.target.value ? { type: e.target.value, speed: x.motion?.speed ?? 1 } : undefined; })}>
          <option value="">없음</option>
          {loops.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
      </div>
      {t.motion && <Slider label="움직임 빠르기" value={t.motion.speed} min={0.2} max={3} step={0.05} onChange={(v) => tx((x) => { x.motion!.speed = v; }, true)} unit={U.d1} />}
      <div className="decor-row"><span>배경 모양</span>
        <select value={t.box?.shape ?? 'round'} onChange={(e) => tx((x) => { x.box = { ...x.box, shape: e.target.value as BoxShape }; if (x.bgOpacity < 0.05) x.bgOpacity = 0.8; })}>
          {BOX_SHAPES.map((b) => <option key={b.v} value={b.v}>{b.l}</option>)}
        </select>
      </div>
    </div>
  );
}

function TextSection({ clip }: { clip: Clip }) {
  const t = clip.text!;
  const set = (fn: (c: Clip) => void, live = false) => edit(clip.id, fn, live);
  return (
    <section>
      <textarea
        id="text-content-input"
        className="text-input"
        value={t.content}
        rows={3}
        onFocus={() => S().checkpoint()}
        onChange={(e) => set((c) => { c.text!.content = e.target.value; }, true)}
      />
      <button className="wide-btn" onClick={() => S().setLeftTab('text')}>🎨 글자 모양 고르기 ({TEXT_PRESETS.length}가지)</button>
      <MyTextStyles clip={clip} />
      <SpeakBox clip={clip} />
      <div className="field font-field">
        <span>글꼴</span>
        <FontPicker value={t.font} onChange={(v) => set((c) => { c.text!.font = v; })} />
      </div>
      <Slider label="글자 크기" value={t.size} min={16} max={300} step={1} onChange={(v) => set((c) => { c.text!.size = v; }, true)} unit={U.int} />
      <div className="btn-row">
        <button className={t.bold ? 'on' : ''} onClick={() => set((c) => { c.text!.bold = !c.text!.bold; })}><b>굵게</b></button>
        <button className={t.italic ? 'on' : ''} onClick={() => set((c) => { c.text!.italic = !c.text!.italic; })}><i>기울임</i></button>
        <button className={t.shadow ? 'on' : ''} onClick={() => set((c) => { c.text!.shadow = !c.text!.shadow; })}>그림자</button>
      </div>
      <Seg value={t.align} options={[{ v: 'left', l: '왼쪽' }, { v: 'center', l: '가운데' }, { v: 'right', l: '오른쪽' }]} onChange={(v) => set((c) => { c.text!.align = v; })} />
      <div className="color-row">
        <label>글자색 <ColorInput value={t.color} onStart={() => S().checkpoint()} onChange={(v) => set((c) => { c.text!.color = v; }, true)} /></label>
        <label>테두리 <ColorInput value={t.strokeColor} onStart={() => S().checkpoint()} onChange={(v) => set((c) => { c.text!.strokeColor = v; }, true)} /></label>
        <label>배경 <ColorInput value={t.bgColor} onStart={() => S().checkpoint()} onChange={(v) => set((c) => { c.text!.bgColor = v; }, true)} /></label>
      </div>
      <Slider label="테두리 두께" value={t.strokeWidth} min={0} max={20} step={0.5} onChange={(v) => set((c) => { c.text!.strokeWidth = v; }, true)} unit={U.d1} />
      <TextDecor t={t} set={set} />
      <Slider label="배경 진하기" value={t.bgOpacity} min={0} max={1} onChange={(v) => set((c) => { c.text!.bgOpacity = v; }, true)} unit={U.pct} />
      <Slider label="자간" value={t.letterSpacing} min={-4} max={20} step={0.5} onChange={(v) => set((c) => { c.text!.letterSpacing = v; }, true)} unit={U.d1} />
      <Slider label="줄 간격" value={t.lineHeight} min={0.8} max={2.5} onChange={(v) => set((c) => { c.text!.lineHeight = v; }, true)} unit={U.d2} />
      <label className="check">
        <input type="checkbox" checked={!!t.isCaption} onChange={(e) => set((c) => { c.text!.isCaption = e.target.checked; })} /> 자막으로 표시 (SRT 내보내기에 포함)
      </label>
      {t.isCaption && <button className="wide-btn" onClick={() => applyStyleToAllCaptions(clip.id)}>이 스타일을 모든 자막에 적용</button>}
    </section>
  );
}

function BoardStyleSection({ clip }: { clip: Clip }) {
  const b = clip.board!;
  const set = (fn: (c: Clip) => void, live = false) => edit(clip.id, fn, live);
  return (
    <section className="board-style">
      <h4>배경</h4>
      <div className="board-themes">
        {BOARD_THEMES.map((t) => (
          <button key={t.id} className={`board-theme ${t.id === b.theme ? 'on' : ''}`} onClick={() => set((c) => { c.board!.theme = t.id; })}>
            <span style={{ background: t.bgAlpha ? t.bg : 'repeating-conic-gradient(#555 0 25%, #333 0 50%) 0 0/10px 10px', opacity: t.bgAlpha ? Math.max(0.6, t.bgAlpha) : 1, color: t.text }}>가</span>
            <small>{t.name}</small>
          </button>
        ))}
      </div>
      <h4>강조 색</h4>
      <div className="board-accents">
        {BOARD_ACCENTS.map((a) => (
          <button key={a} className={a.toLowerCase() === b.accent.toLowerCase() ? 'on' : ''} style={{ background: a }} title={a} onClick={() => set((c) => { c.board!.accent = a; })} />
        ))}
        <ColorInput value={b.accent} title="다른 색 고르기" onStart={() => S().checkpoint()} onChange={(v) => set((c) => { c.board!.accent = v; }, true)} />
      </div>
      <div className="field font-field">
        <span>글꼴</span>
        <FontPicker value={b.font} onChange={(v) => set((c) => { c.board!.font = v; })} />
      </div>
      <Slider label="글자 크기" value={b.size} min={20} max={90} step={1} onChange={(v) => set((c) => { c.board!.size = v; }, true)} unit={U.int} />
      <label className="check">
        <input type="checkbox" checked={b.reveal} onChange={(e) => set((c) => { c.board!.reveal = e.target.checked; })} /> 한 줄씩 차례로 나타나기
      </label>
      {b.reveal && <Slider label="나타나는 간격" value={b.step} min={0.1} max={3} step={0.1} onChange={(v) => set((c) => { c.board!.step = v; }, true)} unit={U.sec} />}
      <p className="hint">위치와 크기는 화면에서 끌어서 바꾸거나 "화면" 탭에서 조절하세요.</p>
    </section>
  );
}

function AudioSection({ clip, project, time }: { clip: Clip; project: Project; time: number }) {
  const m = mediaOf(project, clip);
  const inside = time >= clip.start && time <= clip.start + clip.duration;
  const lt = Math.min(clip.duration, Math.max(0, time - clip.start));
  const keys = clip.keyframes.volume;
  const here = inside ? keys?.find((k) => Math.abs(k.t - lt) < 1 / project.fps) : undefined;
  if (!clip.compound && !(m && (m.hasAudio || m.kind === 'audio'))) return <p className="muted">이 클립에는 소리가 없어요.</p>;
  return (
    <section>
      <Slider
        label="볼륨" value={Math.min(MAX_VOLUME, levelAt(clip, lt))} min={0} max={MAX_VOLUME} unit={U.pct}
        onChange={(v) => edit(clip.id, (c, p) => { if (c.keyframes.volume) putKey(c, lt, v, 1 / p.fps); else c.volume = v; })}
        kf={{
          active: !!here, has: !!keys?.length, nav: keyNav(clip, ['volume'], time, project.fps),
          onToggle: () => (inside ? edit(clip.id, (c) => { if (here) removeKey(c, here.t); else putKey(c, lt); }, false) : S().showToast('재생 위치를 이 클립 안으로 옮겨주세요')),
        }}
      />
      <p className="hint">타임라인에서 소리 위의 노란 선을 위아래로 끌어도 돼요. ⌥ 누르고 선을 클릭하면 점이 생겨서 중간부터 크기를 바꿀 수 있어요.</p>
      {!!keys?.length && <div className="btn-row"><button onClick={() => edit(clip.id, (c) => { delete c.keyframes.volume; }, false)}>볼륨 점 모두 지우기</button></div>}
      <Slider label="페이드 인" value={clip.fadeIn} min={0} max={Math.min(5, clip.duration / 2)} step={0.1} onChange={(v) => edit(clip.id, (c) => { c.fadeIn = v; })} unit={U.sec} />
      <Slider label="페이드 아웃" value={clip.fadeOut} min={0} max={Math.min(5, clip.duration / 2)} step={0.1} onChange={(v) => edit(clip.id, (c) => { c.fadeOut = v; })} unit={U.sec} />
      <div className="btn-row">
        <button onClick={() => edit(clip.id, (c) => { c.volume = c.volume === 0 ? 1 : 0; }, false)}>{clip.volume === 0 ? '소리 켜기' : '음소거'}</button>
        {m?.kind === 'video' && project.tracks.find((t) => t.clips.includes(clip))?.kind === 'video' && (
          <button onClick={() => detachAudio(clip.id)}>소리 분리</button>
        )}
      </div>
      {clip.compound && <p className="hint">묶음 전체의 소리예요. 목소리 효과나 잡음 없애기는 묶음을 더블클릭해서 안에 있는 소리에 넣어 주세요.</p>}
      {m && <>
      <h4>목소리 바꾸기</h4>
      <div className="anim-chips">
        {VOICE_PRESETS.map((v) => (
          <button key={v.id} className={(clip.voice?.preset ?? 'none') === v.id ? 'on' : ''} onClick={() => setVoice(clip.id, v.id, !!clip.voice?.denoise)}>{v.name}</button>
        ))}
      </div>
      <label className="check">
        <input type="checkbox" checked={!!clip.voice?.denoise} onChange={(e) => setVoice(clip.id, clip.voice?.preset ?? 'none', e.target.checked)} /> 잡음 없애기 (바람·웅웅 소리 줄이기)
      </label>
      <BeatBox clip={clip} project={project} />
      </>}
    </section>
  );
}

function BeatBox({ clip, project }: { clip: Clip; project: Project }) {
  const [every, setEvery] = useState<1 | 2 | 4>(1);
  const beats = (project.markers ?? []).filter((m) => m.beat).length;
  return (
    <div className="beat-box">
      <h4>박자 맞추기</h4>
      <p className="muted">음악의 박자를 찾아 타임라인 위에 점으로 표시해요. 그다음 메인 영상을 박자마다 자르거나, 사진·영상 길이를 박자에 딱 맞출 수 있어요.</p>
      <div className="anim-chips">
        {([[1, '모든 박자'], [2, '2박마다'], [4, '4박마다']] as const).map(([v, name]) => (
          <button key={v} className={every === v ? 'on' : ''} onClick={() => setEvery(v)}>{name}</button>
        ))}
      </div>
      <div className="btn-row">
        <button className="primary" onClick={() => findBeats(clip.id, every)}>♪ 박자 찾기</button>
        {beats > 0 && <button onClick={() => clearMarkers('beat')}>박자 지우기</button>}
      </div>
      {beats > 0 && (
        <div className="btn-row">
          <button onClick={fitClipsToBeats}>클립 길이를 박자에 맞추기</button>
          <button onClick={cutAtBeats}>박자마다 자르기</button>
        </div>
      )}
    </div>
  );
}

const SPEEDS = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 5];
function CurveIcon({ points }: { points: number[] }) {
  const W = 56, H = 22, lg = (v: number) => Math.log2(v) / 2.2;
  const d = points.map((v, i) => `${i ? 'L' : 'M'}${((i / (points.length - 1)) * W).toFixed(1)},${(H / 2 - lg(v) * (H / 2 - 2)).toFixed(1)}`).join(' ');
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="curve-ico">
      <line x1={0} x2={W} y1={H / 2} y2={H / 2} stroke="currentColor" strokeOpacity={0.25} strokeDasharray="2 2" />
      <path d={d} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinejoin="round" />
    </svg>
  );
}

function SpeedCurves({ clip, project }: { clip: Clip; project: Project }) {
  const m = mediaOf(project, clip);
  const isVideo = clip.curve || m?.kind === 'video';
  if (!isVideo) return null;
  const cur = clip.curve?.preset ?? 'none';
  return (
    <>
      <h4>속도 곡선</h4>
      <div className="curve-grid">
        {SPEED_CURVES.map((c) => (
          <button key={c.id} className={cur === c.id ? 'on' : ''} onClick={() => setSpeedCurve(clip.id, c.id)} title={c.name}>
            <CurveIcon points={c.points} />
            <span>{c.name}</span>
          </button>
        ))}
      </div>
      <p className="hint">빨라졌다 느려졌다 하는 속도를 한 번에 넣어요. 곡선이 위로 가면 빠르게, 아래로 가면 느리게 재생돼요.</p>
    </>
  );
}

function SpeedSection({ clip, project }: { clip: Clip; project: Project }) {
  if (clip.curve) return <section><SpeedCurves clip={clip} project={project} /></section>;
  return (
    <section>
      <div className="speed-chips">
        {SPEEDS.map((s) => (
          <button key={s} className={Math.abs(clip.speed - s) < 1e-3 ? 'on' : ''} onClick={() => setClipSpeed(clip.id, s)}>{s}x</button>
        ))}
      </div>
      <div className="slider-row">
        <span className="sl-label">직접 설정</span>
        <input type="range" min={-3.32} max={3.32} step={0.01} value={Math.log2(clip.speed)} onPointerDown={() => S().checkpoint()} onKeyDown={() => S().checkpoint()}
          onChange={(e) => setClipSpeed(clip.id, Math.pow(2, +e.target.value), true)} />
        <NumBox value={clip.speed} min={0.1} max={10} step={0.05} unit={{ d: 2, u: 'x' }}
          onChange={(v) => setClipSpeed(clip.id, v, true)} />
      </div>
      <p className="hint">속도를 바꾸면 클립 길이도 함께 바뀌어요. 소리는 음 높이를 유지한 채 빨라지거나 느려져요.</p>
      <SpeedCurves clip={clip} project={project} />
    </section>
  );
}

function AnimSection({ clip }: { clip: Clip }) {
  const isText = !!clip.text;
  const maxD = Math.max(0.2, Math.min(3, clip.duration / 2));
  return (
    <section>
      <h4>등장</h4>
      <div className="anim-chips">
        <button className={!clip.animIn ? 'on' : ''} onClick={() => edit(clip.id, (c) => { c.animIn = undefined; }, false)}>없음</button>
        {ANIMATIONS_IN.filter((a) => isText || (a.id !== 'typewriter' && !a.id.startsWith('letters-'))).map((a) => (
          <button key={a.id} className={clip.animIn?.type === a.id ? 'on' : ''} onClick={() => edit(clip.id, (c) => { c.animIn = { type: a.id, duration: Math.min(c.animIn?.duration ?? 0.5, maxD) }; }, false)}>{a.name}</button>
        ))}
      </div>
      {clip.animIn && <Slider label="길이" value={clip.animIn.duration} min={0.1} max={maxD} step={0.05} onChange={(v) => edit(clip.id, (c) => { c.animIn!.duration = v; })} unit={U.sec} />}
      <h4>퇴장</h4>
      <div className="anim-chips">
        <button className={!clip.animOut ? 'on' : ''} onClick={() => edit(clip.id, (c) => { c.animOut = undefined; }, false)}>없음</button>
        {ANIMATIONS_OUT.map((a) => (
          <button key={a.id} className={clip.animOut?.type === a.id ? 'on' : ''} onClick={() => edit(clip.id, (c) => { c.animOut = { type: a.id, duration: Math.min(c.animOut?.duration ?? 0.5, maxD) }; }, false)}>{a.name}</button>
        ))}
      </div>
      {clip.animOut && <Slider label="길이" value={clip.animOut.duration} min={0.1} max={maxD} step={0.05} onChange={(v) => edit(clip.id, (c) => { c.animOut!.duration = v; })} unit={U.sec} />}
      {isText ? <p className="hint">계속 움직이게 하려면 "텍스트" 칸의 "움직임"을 고르세요.</p> : (
        <>
          <h4>계속 움직이기</h4>
          <div className="anim-chips">
            <button className={!clip.loop ? 'on' : ''} onClick={() => edit(clip.id, (c) => { c.loop = undefined; }, false)}>없음</button>
            {LOOPS.map((a) => (
              <button key={a.id} className={clip.loop?.type === a.id ? 'on' : ''} onClick={() => edit(clip.id, (c) => { c.loop = { type: a.id, speed: c.loop?.speed ?? 1 }; }, false)}>{a.name}</button>
            ))}
          </div>
          {clip.loop && <Slider label="빠르기" value={clip.loop.speed} min={0.2} max={3} step={0.05} onChange={(v) => edit(clip.id, (c) => { c.loop!.speed = v; })} unit={U.d1} />}
        </>
      )}
    </section>
  );
}

function LutBox({ clip, project }: { clip: Clip; project: Project }) {
  const [luts, setLuts] = useState<{ id: string; name: string }[]>([]);
  const [strength, setStrength] = useState(clip.lut?.strength ?? 1);
  useEffect(() => { window.moa.lutList().then(setLuts).catch(() => {}); }, []);
  const isVideo = clip.lut || mediaOf(project, clip)?.kind === 'video';
  if (!isVideo) return null;
  const add = async () => {
    try {
      const added = await window.moa.lutImport();
      setLuts(await window.moa.lutList());
      if (added[0]) setLut(clip.id, added[0], strength);
    } catch (e) { S().showToast(String((e as Error).message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')); }
  };
  return (
    <div className="lut-box">
      <h4>LUT (카메라 색 되살리기)</h4>
      <p className="hint">DJI D-Log M, 아이폰 Apple Log처럼 "로그"로 찍어 회색빛으로 탁한 영상에 써요. 카메라 회사에서 받은 .cube 파일을 한 번 불러오면 계속 쓸 수 있어요. 일반 모드로 찍은 영상에는 필요 없어요.</p>
      <div className="anim-chips">
        <button className={!clip.lut ? 'on' : ''} onClick={() => setLut(clip.id, null)}>끄기</button>
        {luts.map((l) => (
          <button key={l.id} className={clip.lut?.id === l.id ? 'on' : ''} title="오른쪽 클릭: 목록에서 지우기" onClick={() => setLut(clip.id, l, strength)}
            onContextMenu={async (e) => { e.preventDefault(); if (confirm(`"${l.name}" LUT를 목록에서 지울까요?`)) { await window.moa.lutRemove(l.id); setLuts(await window.moa.lutList()); } }}>
            {l.name}
          </button>
        ))}
        <button onClick={add}>+ LUT 불러오기…</button>
      </div>
      <div className="anim-chips">
        <span className="muted" style={{ alignSelf: 'center' }}>세기</span>
        {[0.5, 0.75, 1].map((k) => (
          <button key={k} className={Math.abs(strength - k) < 0.01 ? 'on' : ''} onClick={() => { setStrength(k); if (clip.lut) setLut(clip.id, { id: clip.lut.id, name: clip.lut.name }, k); }}>{Math.round(k * 100)}%</button>
        ))}
      </div>
    </div>
  );
}

function FilterSection({ clip, project }: { clip: Clip; project: Project }) {
  const f = clip.filter;
  return (
    <section>
      <LutBox clip={clip} project={project} />
      <h4>필터</h4>
      <div className="preset-chips">
        <button className={!f.preset ? 'on' : ''} onClick={() => edit(clip.id, (c) => { c.filter.preset = null; }, false)}>원본</button>
        {FILTER_PRESETS.map((p) => (
          <button key={p.id} className={f.preset === p.id ? 'on' : ''} onClick={() => edit(clip.id, (c) => { c.filter.preset = p.id; }, false)}>
            <i className="dot" style={{ background: p.swatch }} />{p.name}
          </button>
        ))}
      </div>
      {f.preset && <Slider label="필터 세기" value={f.intensity} min={0} max={1} onChange={(v) => edit(clip.id, (c) => { c.filter.intensity = v; })} unit={U.pct} />}
      <h4>조정</h4>
      <Slider label="밝기" value={f.brightness} min={-1} max={1} onChange={(v) => edit(clip.id, (c) => { c.filter.brightness = v; })} unit={U.k100} />
      <Slider label="대비" value={f.contrast} min={-1} max={1} onChange={(v) => edit(clip.id, (c) => { c.filter.contrast = v; })} unit={U.k100} />
      <Slider label="채도" value={f.saturation} min={-1} max={1} onChange={(v) => edit(clip.id, (c) => { c.filter.saturation = v; })} unit={U.k100} />
      <Slider label="색온도" value={f.temperature} min={-1} max={1} onChange={(v) => edit(clip.id, (c) => { c.filter.temperature = v; })} unit={U.k100} />
      <Slider label="색조" value={f.hue} min={-180} max={180} step={1} onChange={(v) => edit(clip.id, (c) => { c.filter.hue = v; })} unit={U.deg} />
      <Slider label="흐림" value={f.blur} min={0} max={1} onChange={(v) => edit(clip.id, (c) => { c.filter.blur = v; })} unit={U.k100} />
      <Slider label="비네팅" value={f.vignette} min={0} max={1} onChange={(v) => edit(clip.id, (c) => { c.filter.vignette = v; })} unit={U.k100} />
      <button className="wide-btn" onClick={() => edit(clip.id, (c) => { c.filter = { ...defaultFilter(), preset: c.filter.preset, intensity: c.filter.intensity }; }, false)}>조정값 초기화</button>
    </section>
  );
}

function TransitionSection({ clip, project }: { clip: Clip; project: Project }) {
  const track = project.tracks.find((t) => t.clips.includes(clip))!;
  if (track.kind === 'audio' || !(clip.mediaId || clip.compound || clip.fill) || !prevAdjacent(track, clip, project.fps)) {
    return <p className="muted">전환은 바로 앞에 붙어 있는 클립이 있을 때 넣을 수 있어요.</p>;
  }
  const tr = clip.transition;
  const pre = tr ? beforeOf(tr) : 0, post = tr ? afterOf(tr) : 0;
  const still = standsStill(project, clip.id);
  const top = Math.max(3, Math.ceil(pre), Math.ceil(post));
  const lap = tr?.lap ? tr.lap.a + tr.lap.b : 0;
  return (
    <section>
      {tr && (
        <>
          <h4>전환 구간</h4>
          <Slider label="앞 영상 끝" value={pre} min={0} max={top} step={0.05} onChange={(v) => setTransitionSpan(clip.id, v, post, 'post', false)} unit={U.sec} />
          <Slider label="뒤 영상 처음" value={post} min={0} max={top} step={0.05} onChange={(v) => setTransitionSpan(clip.id, pre, v, 'pre', false)} unit={U.sec} />
          <Slider label="전체 길이" value={tr.duration} min={0.1} max={top * 2} step={0.05} onChange={(v) => setTransitionSpan(clip.id, (v * pre) / tr.duration, (v * post) / tr.duration, undefined, false)} unit={U.sec} />
          <p className="muted">앞 영상이 끝나기 {pre.toFixed(2)}초 전부터 뒤 영상 {post.toFixed(2)}초까지 이어져요. 타임라인에서 회색 전환 칸의 양 끝을 끌어도 돼요.</p>
          {(still.prev > 0 || still.next > 0) && (
            <p className="muted tr-still">{still.prev > 0 ? '앞' : '뒤'} 영상에 남은 장면이 없어서 전환하는 동안 멈춰 보여요.{' '}
              <button onClick={() => { S().checkpoint(); setTransitionSpan(clip.id, tr.duration / 2, tr.duration / 2, undefined, false); }}>멈춤 없애기</button>
            </p>
          )}
          {lap > 0 && <p className="muted">남은 장면이 없어서 두 클립을 {lap.toFixed(2)}초 겹쳤어요. 전환을 빼거나 줄이면 되돌아와요.</p>}
          <label className="check"><input type="checkbox" checked={blendsSound(tr)} onChange={(e) => edit(clip.id, (c) => { c.transition!.sound = e.target.checked; }, false)} /> 소리도 함께 섞기</label>
        </>
      )}
      {tr && (tr.type.startsWith('dip-') || tr.fill === 'color') && (
        <>
          <h4>색상</h4>
          <ColorInput onStart={() => S().checkpoint()} value={tr.color ?? (tr.type === 'dip-white' ? '#ffffff' : '#000000')} onChange={(v) => edit(clip.id, (c) => { c.transition!.color = v; })} />
        </>
      )}
      {tr && (
        <>
          <h4>움직임</h4>
          <div className="seg">
            {([[undefined, '부드럽게'], ['linear', '일정하게'], ['in', '빨라지게'], ['out', '느려지게']] as const).map(([id, name]) => (
              <button key={name} className={tr.ease === id ? 'on' : ''} onClick={() => edit(clip.id, (c) => { c.transition!.ease = id; }, false)}>{name}</button>
            ))}
          </div>
        </>
      )}
      {tr && !tr.type.startsWith('dip-') && (
        <>
          <h4>바탕</h4>
          <div className="seg">
            {([['prev', '앞 영상'], ['black', '검정'], ['white', '흰색'], ['blur', '흐림'], ['color', '색 고르기']] as const).map(([id, name]) => (
              <button key={id} className={(tr.fill ?? 'prev') === id ? 'on' : ''} onClick={() => edit(clip.id, (c) => { c.transition!.fill = id; }, false)}>{name}</button>
            ))}
          </div>
        </>
      )}
      {tr && ['slide-left', 'slide-up', 'cover-left', 'wipe-right', 'blinds', 'doors'].includes(tr.type) && (
        <>
          <h4>방향</h4>
          <div className="seg">
            {([['left', '←'], ['right', '→'], ['up', '↑'], ['down', '↓']] as const).map(([id, name]) => (
              <button key={id} className={(tr.dir ?? transitionDefaultDir(tr.type)) === id ? 'on' : ''} onClick={() => edit(clip.id, (c) => { c.transition!.dir = id; }, false)}>{name}</button>
            ))}
          </div>
        </>
      )}
      {tr && ['wipe-right', 'circle'].includes(tr.type) && (
        <Slider label="경계 부드럽게" value={tr.soft ?? 0} min={0} max={1} onChange={(v) => edit(clip.id, (c) => { c.transition!.soft = v; })} unit={U.pct} />
      )}
      {tr && (
        <div className="btn-row"><button onClick={() => { applyTransition(tr.type, undefined, true, clip.id); }}>모든 클립 사이에 적용</button></div>
      )}
      {tr && <h4>종류 바꾸기</h4>}
      <div className="anim-chips">
        <button className={!tr ? 'on' : ''} onClick={() => applyTransition(null, undefined, false, clip.id)}>없음</button>
        {TRANSITIONS.map((t) => (
          <button key={t.id} className={tr?.type === t.id ? 'on' : ''} onClick={() => applyTransition(t.id, undefined, false, clip.id)}>{t.name}</button>
        ))}
      </div>
    </section>
  );
}

function EffectSection({ clip }: { clip: Clip }) {
  return (
    <section>
      {EFFECT_GROUPS.map((g) => (
        <React.Fragment key={g}>
          <h5 className="fx-group">{g}</h5>
          <div className="anim-chips">
            {EFFECTS.filter((e) => e.group === g).map((e) => (
              <button key={e.id} className={clip.effect?.type === e.id ? 'on' : ''} onClick={() => edit(clip.id, (c) => { c.effect!.type = e.id; }, false)}>{e.name}</button>
            ))}
          </div>
        </React.Fragment>
      ))}
      <Slider label="세기" value={clip.effect!.strength} min={0} max={1} onChange={(v) => edit(clip.id, (c) => { c.effect!.strength = v; })} unit={U.pct} />
    </section>
  );
}

const GRADIENTS = ['#ff9a8b,#ff6a88', '#a18cd1,#fbc2eb', '#84fab0,#8fd3f4', '#f6d365,#fda085', '#30cfd0,#330867', '#232526,#414345'];

function CoverPicker({ project }: { project: Project }) {
  const m = project.media.find((x) => x.id === project.cover);
  return (
    <div className="cover-row">
      {m ? <img className="cover-thumb" src={mediaUrl(m.playPath)} alt="" /> : <div className="cover-thumb empty">없음</div>}
      <div className="cover-btns">
        <button onClick={setCoverFromFrame}>지금 화면으로</button>
        <button onClick={pickCoverImage}>사진 고르기…</button>
        {m && <button onClick={() => S().update((p) => { p.cover = undefined; })}>지우기</button>}
        <p className="hint">내보낼 때 영상 썸네일로 들어가고, 같은 폴더에 커버 사진도 따로 저장돼요.</p>
      </div>
    </div>
  );
}

function PhotoLength() {
  const [v, setV] = useState(photoDuration);
  return <Slider label="사진 길이" value={v} min={0.5} max={15} step={0.5} onChange={(x) => { setV(x); setPhotoDuration(x); }} unit={U.sec} />;
}

function ProjectSection({ project }: { project: Project }) {
  const aspect = ASPECTS.find((a) => Math.abs(a.w / a.h - project.width / project.height) < 0.01)?.id ?? 'custom';
  return (
    <section>
      <h3>프로젝트 설정</h3>
      <label className="field">
        <span>화면 비율</span>
        <select value={aspect} onChange={(e) => { const a = ASPECTS.find((x) => x.id === e.target.value); if (a) S().update((p) => { p.width = a.w; p.height = a.h; }); }}>
          {ASPECTS.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
          {aspect === 'custom' && <option value="custom">사용자 지정</option>}
        </select>
      </label>
      <label className="field">
        <span>프레임 (fps)</span>
        <select value={project.fps} onChange={(e) => S().update((p) => { p.fps = +e.target.value; })}>
          {[24, 25, 30, 50, 60].map((f) => <option key={f} value={f}>{f}</option>)}
        </select>
      </label>
      <h4>배경</h4>
      <p className="hint">영상 전체의 빈 곳(화면 비율이 안 맞는 가장자리, 빈 화면)에 깔려요. 한 장면만 넣으려면 왼쪽 "배경" 탭을 쓰세요.</p>
      <div className="bg-row">
        <button className={project.background === 'blur' ? 'on' : ''} onClick={() => S().update((p) => { p.background = 'blur'; })}>흐린 배경</button>
        {['#000000', '#ffffff', '#1e1b2e', '#ff6b6b', '#ffd43b', '#4dabf7', '#69db7c'].map((c) => (
          <button key={c} className={`swatch ${project.background === c ? 'on' : ''}`} style={{ background: c }} onClick={() => S().update((p) => { p.background = c; })} />
        ))}
        <ColorInput value={project.background.startsWith('#') ? project.background : '#000000'} onStart={() => S().checkpoint()} onChange={(v) => S().update((p) => { p.background = v; }, false)} />
      </div>
      <div className="bg-row">
        {GRADIENTS.map((g) => (
          <button key={g} className={`swatch ${project.background === 'grad:' + g ? 'on' : ''}`} style={{ background: `linear-gradient(135deg, ${g})` }} title="그라데이션" onClick={() => S().update((p) => { p.background = 'grad:' + g; })} />
        ))}
        <button className={project.background.startsWith('media:') ? 'on' : ''} onClick={pickBackgroundImage}>사진으로…</button>
      </div>
      <h4>커버 (썸네일)</h4>
      <CoverPicker project={project} />
      <h4>사진 기본 길이</h4>
      <PhotoLength />
      <div className="btn-row"><button onClick={saveFrameAsPhoto}>지금 화면을 사진으로 저장</button></div>
      <p className="hint">클립을 선택하면 여기에서 크기, 색, 속도, 애니메이션 등을 바꿀 수 있어요.</p>
      <div className="shortcuts">
        <h4>단축키</h4>
        <p className="hint">파이널컷 프로와 같은 키예요. 윈도우에서는 ⌘ 대신 Ctrl, ⌃ 대신 Alt를 써요.</p>
        <ul>
          <li><b>도구</b> <kbd>A</kbd> 선택 · <kbd>T</kbd> 트리밍 · <kbd>P</kbd> 위치 (밀지 않고 놓기) · <kbd>B</kbd> 자르기 · <kbd>Z</kbd> 확대 · <kbd>H</kbd> 손</li>
          <li><b>미리보기</b> (마우스를 미리보기 위에 두고) <kbd>⌘=</kbd><kbd>⌘-</kbd> 크게/작게 · <kbd>⇧Z</kbd> 맞춤</li>
          <li><b>재생</b> <kbd>Space</kbd> · <kbd>J</kbd><kbd>K</kbd><kbd>L</kbd> (L 여러 번 = 빠르게) · <kbd>/</kbd> 선택 클립 재생</li>
          <li><b>이동</b> <kbd>←</kbd><kbd>→</kbd> 1프레임 (<kbd>⇧</kbd> 10) · <kbd>↑</kbd><kbd>↓</kbd> 이전/다음 편집점 · <kbd>⌥;</kbd><kbd>⌥'</kbd> 이전/다음 키프레임 · <kbd>Home</kbd><kbd>End</kbd></li>
          <li><b>자르기</b> <kbd>⌘B</kbd> 재생 위치 · <kbd>⇧⌘B</kbd> 모든 트랙 · <kbd>⌥[</kbd><kbd>⌥]</kbd> 앞/뒤 잘라내기</li>
          <li><b>넣기</b> (왼쪽 미디어 선택 후) <kbd>E</kbd> 뒤에 붙이기 · <kbd>W</kbd> 끼워넣기 · <kbd>Q</kbd> 위에 겹치기 · <kbd>D</kbd> 덮어쓰기</li>
          <li><b>클립</b> <kbd>V</kbd> 끄기/켜기 · <kbd>Delete</kbd> 삭제 · <kbd>⇧Delete</kbd> 빈자리 남기고 삭제 · <kbd>,</kbd><kbd>.</kbd> 1프레임 밀기 (메인은 앞뒤 클립이 맞춰져요)</li>
          <li><b>편집</b> <kbd>⌘Z</kbd> · <kbd>⇧⌘Z</kbd> · <kbd>⌘X</kbd><kbd>⌘C</kbd><kbd>⌘V</kbd> · <kbd>⌘D</kbd> 복제</li>
          <li><b>기타</b> <kbd>⌘T</kbd> 디졸브 · <kbd>⌃T</kbd> 제목 · <kbd>⌃⇧T</kbd> 하단 자막 · <kbd>⌥F</kbd> 정지 화면 · <kbd>⌥W</kbd> 빈 화면 · <kbd>⌃=</kbd><kbd>⌃-</kbd> 볼륨</li>
          <li><b>보기</b> <kbd>⌘=</kbd><kbd>⌘-</kbd> 확대/축소 · <kbd>⇧Z</kbd> 전체 · <kbd>N</kbd> 스냅 · <kbd>S</kbd> 훑어보기 · <kbd>⇧⌘F</kbd> 전체 화면</li>
          <li><b>파일</b> <kbd>⌘I</kbd> 가져오기 · <kbd>⌘E</kbd> 내보내기 · <kbd>⌘S</kbd> 저장</li>
        </ul>
      </div>
    </section>
  );
}

type Tab = 'fill' | 'basic' | 'board' | 'boardStyle' | 'text' | 'audio' | 'speed' | 'anim' | 'filter' | 'transition' | 'effect';

/** clip length, typed in seconds */
function DurationBox({ clip, project }: { clip: Clip; project: Project }) {
  const max = Math.max(0.1, maxDuration(project, clip));
  return (
    <span className="dur-box" title="클립 길이 (초)">
      <NumBox value={clip.duration} min={0.1} max={Math.min(max, 3600)} step={0.1} unit={U.sec} onChange={(v) => S().update((p) => {
        const f = findClip(p, clip.id);
        if (!f) return;
        f.clip.duration = v;
        if (f.track === p.tracks.find((t) => t.kind === 'video')) { closeGaps(f.track); followMain(S().project!, p); }
        else resolveOverlaps(f.track, clip.id);
      }, false)} />
    </span>
  );
}

export function Inspector() {
  const project = useStore((s) => s.project!);
  const selectedId = useStore((s) => s.selectedId);
  // while playing, refresh the panel a few times per second only
  const time = useStore((s) => (s.playing ? Math.floor(s.time * 4) / 4 : s.time));
  const [tab, setTab] = useState<Tab>('basic');
  // a newly selected info board opens on its content
  const isBoard = !!findClip(project, selectedId)?.clip.board;
  useEffect(() => { if (isBoard) setTab('board'); }, [selectedId, isBoard]);
  const isFill = !!findClip(project, selectedId)?.clip.fill;
  useEffect(() => { if (isFill) setTab('fill'); }, [selectedId, isFill]);
  const trSel = useStore((s) => s.trSel);
  const attrSource = useStore((s) => s.attrSource);
  const f = findClip(project, selectedId);
  const cut = findClip(project, trSel);
  if (cut) {
    const tr = cut.clip.transition;
    return (
      <div className="inspector insp-transition">
        <div className="insp-head"><h3>화면 전환{tr ? `: ${TRANSITIONS.find((x) => x.id === tr.type)?.name ?? ''}` : ''}</h3></div>
        <div className="insp-body"><TransitionSection clip={cut.clip} project={project} /></div>
      </div>
    );
  }
  if (!f) return <div className="inspector"><ProjectSection project={project} /></div>;
  if (f.clip.gap) {
    return (
      <div className="inspector">
        <div className="insp-head"><h3>빈 공간</h3><DurationBox clip={f.clip} project={project} /></div>
        <p className="hint">위치 도구(P)로 만든 빈자리예요. 지우면(⌫) 뒤 클립이 당겨져요. 아래에서 색이나 무늬를 고르면 그 배경으로 채워져요.</p>
        <div className="insp-body"><section><FillPicker /></section></div>
      </div>
    );
  }
  const c = f.clip;
  const m = mediaOf(project, c);
  const tabs: { id: Tab; name: string }[] = [];
  if (c.effect) tabs.push({ id: 'effect', name: '효과' });
  else if (f.track.kind === 'audio') tabs.push({ id: 'audio', name: '오디오' }, { id: 'speed', name: '속도' });
  else {
    if (c.board) tabs.push({ id: 'board', name: '내용' }, { id: 'boardStyle', name: '디자인' });
    if (c.fill) tabs.push({ id: 'fill', name: '배경' });
    if (c.text) tabs.push({ id: 'text', name: '텍스트' });
    if (c.fill !== EMPTY) tabs.push({ id: 'basic', name: '화면' });
    if (c.compound || (m && m.kind === 'video')) tabs.push({ id: 'audio', name: '오디오' }, { id: 'speed', name: '속도' });
    if (c.fill !== EMPTY) tabs.push({ id: 'anim', name: '애니메이션' });
    if (c.mediaId || c.compound || (c.fill && c.fill !== EMPTY) || c.sticker?.kind === 'image' || c.sticker?.kind === 'svg') tabs.push({ id: 'filter', name: '필터·조정' });
    if (c.mediaId || c.compound || c.fill) tabs.push({ id: 'transition', name: '전환' });
  }
  const active = tabs.find((t) => t.id === tab) ? tab : tabs[0].id;
  const title = c.fill ? fillName(c.fill) : c.board ? '표·자료' : c.text ? '텍스트' : c.sticker ? '스티커' : c.effect ? '효과' : c.compound ? project.compounds?.[c.compound.ref]?.name ?? '묶음' : m?.name ?? '클립';
  return (
    <div className="inspector">
      <div className="insp-head">
        <h3 title={title}>{title}</h3>
        <DurationBox clip={c} project={project} />
      </div>
      <div className="attr-bar">
        <button onClick={copyAttributes} title="이 클립의 설정 복사 (⌘C)"><Icon name="copy" size={13} /> 설정 복사</button>
        <button onClick={openPasteAttributes} disabled={!attrSource} title="복사한 설정을 다른 클립에 붙여넣기 (⌘⇧V)"><Icon name="paste" size={13} /> 설정 붙여넣기…</button>
      </div>
      <div className="insp-tabs">
        {tabs.map((t) => (
          <button key={t.id} className={t.id === active ? 'on' : ''} onClick={() => setTab(t.id)}>{t.name}</button>
        ))}
      </div>
      <div className="insp-body">
        {active === 'fill' && <section><p className="hint">{c.fill === EMPTY ? '아무것도 없는 화면이에요. 색이나 무늬를 고르면 그 배경으로 바뀌어요.' : '다른 색이나 무늬를 누르면 바로 바뀌어요.'}</p>{c.fill !== EMPTY && <button className="wide-btn" onClick={() => pickFill(EMPTY)}>빈 화면으로 비우기</button>}<FillPicker /></section>}
        {active === 'basic' && <TransformSection clip={c} project={project} time={time} />}
        {active === 'text' && <TextSection clip={c} />}
        {active === 'board' && <BoardDataEditor clip={c} />}
        {active === 'boardStyle' && <BoardStyleSection clip={c} />}
        {active === 'audio' && <AudioSection clip={c} project={project} time={time} />}
        {active === 'speed' && <SpeedSection clip={c} project={project} />}
        {active === 'anim' && <AnimSection clip={c} />}
        {active === 'filter' && <FilterSection clip={c} project={project} />}
        {active === 'transition' && <TransitionSection clip={c} project={project} />}
        {active === 'effect' && <EffectSection clip={c} />}
      </div>
    </div>
  );
}
