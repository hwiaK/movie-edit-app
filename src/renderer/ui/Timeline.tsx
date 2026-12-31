import { BOARD_KINDS } from '../render/board';
import { EMPTY, fillCss, fillName } from '../render/fills';
import { deletePickedKey, goToKey, KeyProp, keyTimes, MOTION, onKey } from '../lib/keyframes';
import { breakApart, makeCompound, openCompound, timelineScroll } from '../lib/compound';
import { TimelineNav } from './TimelineNav';
import { ClipLookButton, useClipLook } from './ClipLookButton';
import { partsOf } from '../model/compound';
import { applyClipFx } from '../lib/clipFx';
import { applyTextStyle } from '../lib/textStyles';
import { ShortsButton } from './ShortsDialog';
import { AutoCutButton } from './AutoCutButton';
import { AutoEditButton } from './AutoEditDialog';
import { getFilmstrip, onFilmstripReady } from '../lib/filmstrip';
import { addMarkerAtPlayhead, clearMarkers, cutAtBeats, findBeats, fitClipsToBeats } from '../lib/beats';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../model/store';
import { Clip, Marker, Media, Project, Track, TrackKind } from '../model/types';
import { projectDuration, EFFECTS } from '../model/defaults';
import { stickerName as STICKER_NAME } from '../model/stickers';

import { addTrack, cleanupTracks, moveAudioClips, moveTrackTo, trackAccepts, closeGaps, findClip, freeTrack, maxDuration, splitClip, MIN_CLIP, prevAdjacent, resolveOverlaps, followMain, positionPlace, shiftVolumeKeys, snap, snapPoints, sortTrack } from '../model/ops';
import { fmtTime } from '../lib/util';
import { getPeaks, onWaveformReady, PEAKS_PER_SEC } from '../lib/waveform';
import {
  addAllToTimeline, addFill, applyTransition, copySelected, cutSelected, deleteSelected, detachAudio, duplicateSelected, freezeFrame, importMedia, paste,
  replaceClipMedia, reverseClip, saveFrameAsPhoto, selectedIds, setTransitionSpan, setCoverFromFrame, splitAtPlayhead, toggleDisabled,
} from '../lib/actions';
import { afterOf, beforeOf, planTransition, transitionSpans } from '../model/transition';
import { ContextMenu, MenuEntry } from './ContextMenu';
import { copyAttributes, openPasteAttributes } from '../lib/attributes';
import { Icon } from './icons';
import { photoDuration, clipLook, clipScale, setClipScale, ClipLook, MAX_CLIP_SCALE, MIN_CLIP_SCALE } from '../lib/prefs';
import { cssFilter, resolveFilter } from '../render/compositor';
import { dragLine, levelAt, levelText, MAX_VOLUME, putKey, removeKey } from '../model/volume';

const HEAD_W = 150;
const RULER_H = 26;
/** row height from what the track holds (layers can mix videos, text, stickers and effects) */
function rowH(t: Track) {
  const media = t.kind === 'audio' || t.kind === 'video' || t.clips.some((c) => c.mediaId || c.compound || c.fill);
  if (media) {
    if (clipLook() === 'name') return 24;
    return Math.max(24, Math.round((t.height ?? (t.kind === 'audio' ? 44 : 72)) * clipScale()));
  }
  if (t.height) return t.height;
  return t.clips.some((c) => c.sticker) ? 34 : 30;
}
/** track name shown in the header: what it holds, not a fixed category */
function trackLabel(t: Track, isMain: boolean, p: Project) {
  if (t.label) return t.label;
  if (isMain) return '메인';
  if (t.kind === 'audio') return t.name;
  const kinds = new Set(t.clips.map((c) => (c.fill ? '배경' : c.board ? '자료' : c.text ? '텍스트' : c.sticker ? '스티커' : c.effect ? '효과' : p.media.find((m) => m.id === c.mediaId)?.kind === 'image' ? '사진' : '영상')));
  if (kinds.size === 1) return [...kinds][0];
  if (kinds.size === 2 && kinds.has('사진') && kinds.has('영상')) return '영상';
  return '레이어';
}
const SNAP_PX = 14;
/** the kind of row a clip gets when it is put on a row of its own */
const rowKind = (c: Clip, from: Track, main?: Track): TrackKind =>
  c.text || c.board ? 'text' : c.sticker ? 'sticker' : c.effect ? 'effect' : c.mediaId || c.compound || c.fill || from === main ? 'video' : from.kind;

function displayOrder(p: Project) {
  const visual = p.tracks.filter((t) => t.kind !== 'audio').reverse();
  const audio = p.tracks.filter((t) => t.kind === 'audio');
  return [...visual, ...audio];
}

/** the part of the timeline on screen (plus a screen on each side), in px from its start */
interface View { a: number; b: number }
/** pictures and waves up to this wide are drawn whole; longer clips only draw the part on screen */
const WHOLE = 4000;
function shownPart(clip: Clip, zoom: number, view: View, grid = 1) {
  const full = Math.max(1, Math.round(clip.duration * zoom));
  if (full <= WHOLE) return { x0: 0, width: full };
  const at = clip.start * zoom;
  const x0 = Math.max(0, Math.floor(Math.max(0, view.a - at) / grid) * grid);
  return { x0, width: Math.max(1, Math.round(Math.min(full, view.b - at) - x0)) };
}

/** a piece of a file shown inside a clip: the clip itself, or one of the clips inside a compound clip */
interface Part { media: Media; clip: Clip }

// ---------- waveform ----------
function Waveform({ parts, clip, zoom, view, height }: { parts: Part[]; clip: Clip; zoom: number; view: View; height: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [, force] = useState(0);
  useEffect(() => { const off = onWaveformReady(() => force((x) => x + 1)); return () => { off(); }; }, []);
  const { x0, width } = shownPart(clip, zoom, view);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    c.width = width;
    c.height = height;
    const ctx = c.getContext('2d')!;
    // several sounds at once (mic, guitar…): the loudest one at each moment
    const loud = new Float32Array(width);
    for (const { media, clip: pc } of parts) {
      const at = (pc.start - clip.start) * zoom - x0;
      const a = Math.max(0, Math.floor(at)), b = Math.min(width, Math.ceil(at + pc.duration * zoom));
      if (b <= a) continue;
      const peaks = getPeaks(media);
      if (!peaks) continue;
      const per = (pc.speed / zoom) * PEAKS_PER_SEC;
      for (let x = a; x < b; x++) {
        const lt = Math.max(0, (x - at) / zoom);
        const i = Math.floor((pc.in + lt * pc.speed) * PEAKS_PER_SEC);
        let v = 0;
        for (let k = i, end = Math.max(i + 1, Math.floor(i + per)); k < end; k++) if (peaks[k] > v) v = peaks[k];
        if (v > 0) loud[x] = Math.max(loud[x], v * Math.min(MAX_VOLUME, levelAt(pc, lt)));
      }
    }
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    for (let x = 0; x < width; x++) {
      const h = Math.max(1, Math.min(1, loud[x]) * (height - 4));
      ctx.fillRect(x, height / 2 - h / 2, 1, h);
    }
  });
  return <canvas ref={ref} className="wave" style={{ width, height, left: x0 }} />;
}

// ---------- filmstrip (frames along a video clip) ----------
/** how the clip's own effects change its picture (flip, turn, colour), so the strip looks like the result */
interface StripLook { flipH: boolean; flipV: boolean; rot: number; filter: string }
function lookOf(clips: Clip[], height: number): StripLook {
  let flipH = false, flipV = false, rot = 0;
  const fs: string[] = [];
  for (const c of clips) {
    if (c.flipH) flipH = !flipH;
    if (c.flipV) flipV = !flipV;
    rot += c.transform?.rotation ?? 0;
    if (c.filter) {
      const r = resolveFilter(c.filter);
      r.blur *= height / 1080;
      const css = cssFilter(r, 0);
      if (css !== 'none') fs.push(css);
    }
  }
  return { flipH, flipV, rot: ((Math.round(rot) % 360) + 360) % 360, filter: fs.join(' ') || 'none' };
}

/** `parts` from the bottom layer up; where two overlap the lower one (the main picture) is shown */
function Filmstrip({ parts, clip, zoom, view, height }: { parts: Part[]; clip: Clip; zoom: number; view: View; height: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [, force] = useState(0);
  useEffect(() => { const off = onFilmstripReady(() => force((x) => x + 1)); return off; }, []);
  const { x0, width } = shownPart(clip, zoom, view);
  const near = parts.filter(({ clip: c }) => (c.start - clip.start) * zoom < x0 + width && (c.start + c.duration - clip.start) * zoom > x0);
  const strips = near.map((x) => ({ ...x, strip: getFilmstrip(x.media) }));
  const ready = strips.some((x) => x.strip);
  useEffect(() => {
    const cv = ref.current;
    if (!cv || !ready) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(width * dpr);
    cv.height = Math.round(height * dpr);
    const ctx = cv.getContext('2d')!;
    ctx.scale(dpr, dpr);
    for (const { clip: pc, strip } of [...strips].reverse()) {
      if (!strip) continue;
      const look = lookOf(pc === clip ? [pc] : [pc, clip], height);
      const at = (pc.start - clip.start) * zoom - x0; // where this piece starts on the canvas
      const from = Math.max(0, at), to = Math.min(width, at + pc.duration * zoom);
      if (to - from < 0.5) continue;
      const tw = height * (strip.tileW / strip.tileH);
      ctx.save();
      ctx.beginPath();
      ctx.rect(from, 0, to - from, height);
      ctx.clip();
      for (let x = at + Math.floor((from - at) / tw) * tw; x < to; x += tw) {
        const st = pc.in + ((x - at + tw / 2) / zoom) * pc.speed;
        const i = Math.max(0, Math.min(strip.count - 1, Math.floor(st / strip.interval)));
        const sx = (i % strip.cols) * strip.tileW, sy = Math.floor(i / strip.cols) * strip.tileH;
        if (!look.flipH && !look.flipV && !look.rot && look.filter === 'none') {
          ctx.drawImage(strip.img, sx, sy, strip.tileW, strip.tileH, x, 0, tw, height);
          continue;
        }
        ctx.save();
        ctx.beginPath();
        ctx.rect(x, 0, tw, height);
        ctx.clip();
        ctx.filter = look.filter;
        ctx.translate(x + tw / 2, height / 2);
        if (look.rot) ctx.rotate((look.rot * Math.PI) / 180);
        ctx.scale(look.flipH ? -1 : 1, look.flipV ? -1 : 1);
        // a quarter turn shows the picture standing up inside the tile
        const side = look.rot % 180 !== 0;
        const w = side ? height : tw, h = side ? (height * height) / tw : height;
        ctx.drawImage(strip.img, sx, sy, strip.tileW, strip.tileH, -w / 2, -h / 2, w, h);
        ctx.restore();
      }
      ctx.restore();
    }
  });
  if (!ready) return null;
  return <canvas ref={ref} className="filmstrip" style={{ width, height, left: x0 }} />;
}

// ---------- clip ----------
/** drag the small dot on a clip's sound to fade it in/out (like Final Cut) */
function dragFade(e: React.PointerEvent, clip: Clip, which: 'in' | 'out', zoom: number) {
  e.stopPropagation();
  e.preventDefault();
  const st = useStore.getState();
  st.checkpoint();
  const x0 = e.clientX;
  const orig = which === 'in' ? clip.fadeIn : clip.fadeOut;
  const move = (ev: PointerEvent) => {
    const d = ((ev.clientX - x0) / zoom) * (which === 'in' ? 1 : -1);
    st.update((p) => {
      const f = findClip(p, clip.id);
      if (!f) return;
      const v = Math.round(Math.max(0, Math.min(f.clip.duration / 2, orig + d)) * 100) / 100;
      if (which === 'in') f.clip.fadeIn = v; else f.clip.fadeOut = v;
    }, false);
  };
  const up = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    const c = findClip(useStore.getState().project!, clip.id)?.clip;
    if (c) useStore.getState().showToast(`소리 페이드 ${which === 'in' ? '인' : '아웃'} ${(which === 'in' ? c.fadeIn : c.fadeOut).toFixed(1)}초`);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
}

/** how a keyframe looks: picked (Delete takes it away), or the playhead is on it */
const useKeyLook = (clip: Clip, t: number, kind: 'motion' | 'volume') => useStore((s) => {
  const k = s.keySel;
  if (k?.clipId === clip.id && Math.abs(k.t - t) < 0.5 / s.project!.fps && k.props.some((p) => (p === 'volume') === (kind === 'volume') && clip.keyframes[p]?.some((x) => Math.abs(x.t - k.t) < 0.5 / s.project!.fps))) return 'on picked';
  return onKey(clip, t, s.time, s.project!.fps) ? 'on' : '';
});

/** a keyframe on the clip: lit while the playhead is on it, a click picks it and brings the playhead there */
function KeyMark({ clip, t, zoom }: { clip: Clip; t: number; zoom: number }) {
  const look = useKeyLook(clip, t, 'motion');
  const W = clip.duration * zoom;
  const down = useRef(0);
  return (
    <span
      className={`kf ${look}`} data-key={t} title="누르면 선택돼요 · ⌫ 로 이 키프레임만 지우기"
      // the first and last ones stay fully inside the clip, where they can be pressed
      style={{ left: W > 16 ? Math.max(8, Math.min(W - 8, t * zoom)) : t * zoom }}
      // the press still reaches the clip, so dragging from here moves the clip as before
      onPointerDown={(e) => { down.current = e.clientX; }}
      onClick={(e) => { if (useStore.getState().tool === 'select' && !e.metaKey && !e.ctrlKey && !e.shiftKey && Math.abs(e.clientX - down.current) < 4) goToKey(clip, t, MOTION); }}
    />
  );
}

/** a point on the volume line */
function VolumeKey({ clip, t, ...rest }: { clip: Clip; t: number } & React.HTMLAttributes<HTMLSpanElement>) {
  return <span className={`vol-key ${useKeyLook(clip, t, 'volume')}`} data-key={t} {...rest} />;
}

function ClipView({
  clip, track, project, zoom, view, selected, onPointerDown, onOpen, look, names, rh,
}: {
  clip: Clip; track: Track; project: Project; zoom: number; view: View; selected: boolean; look: ClipLook; names: boolean; rh: number;
  onPointerDown: (e: React.PointerEvent, mode: 'move' | 'left' | 'right') => void;
  onOpen: (e: React.MouseEvent) => void;
}) {
  const m = project.media.find((x) => x.id === clip.mediaId);
  const kind = clip.text || clip.board ? 'text' : clip.sticker ? 'sticker' : clip.effect ? 'effect' : m?.kind === 'audio' || track.kind === 'audio' ? 'audio' : 'video';
  const kfTimes = useMemo(() => keyTimes(clip, MOTION, project.fps), [clip, project.fps]);
  const def = clip.compound ? project.compounds?.[clip.compound.ref] : undefined;
  // what the clip shows; a compound clip shows every picture and sound inside it (like Final Cut)
  const { pics, sounds } = useMemo<{ pics: Part[]; sounds: Part[] }>(() => {
    const own = m ? [{ media: m, clip }] : [];
    if (!clip.compound) return { pics: m?.kind === 'video' && track.kind !== 'audio' ? own : [], sounds: m?.hasAudio || m?.kind === 'audio' ? own : [] };
    const byId = new Map(project.media.map((x) => [x.id, x]));
    const pics: Part[] = [], sounds: Part[] = [];
    for (const { c, t } of partsOf(project, clip.id)) {
      const media = byId.get(c.mediaId ?? '');
      if (!media) continue;
      if (t.kind !== 'audio' && media.kind === 'video') pics.push({ media, clip: c });
      // a muted row outside still shows its waves; rows muted inside do not sound at all
      if ((media.hasAudio || media.kind === 'audio') && (track.muted || !t.muted) && (clip.disabled || !c.disabled)) sounds.push({ media, clip: c });
    }
    return { pics, sounds };
  }, [project, clip, track, m]);
  // clip appearance: how much of the clip the wave under the picture takes
  const share = { wave: 1, audio: 0.7, half: 0.45, video: 0.2, pic: 0, name: 0 }[look];
  const inH = rh - 3; // without the border
  const waveH = kind === 'audio' ? (look === 'name' ? 0 : inH) : share && sounds.length ? Math.max(12, Math.round(inH * share)) : 0;
  const hasWave = kind === 'video' && waveH > 0;
  const picH = look === 'name' ? 0 : inH - (hasWave ? waveH : 0);
  const canFade = (kind === 'audio' ? sounds.length > 0 : hasWave) && waveH > 0 && !track.locked;
  const inner = def ? def.tracks.flatMap((t) => t.clips).map((c) => project.media.find((x) => x.id === c.mediaId)).find((x) => x?.thumb) : undefined;
  const label = clip.gap
    ? '빈 공간'
    : clip.fill
    ? fillName(clip.fill)
    : clip.compound
    ? '⧉ ' + (def?.name ?? '묶음')
    : clip.board
    ? '▦ ' + (clip.board.title || BOARD_KINDS.find((k) => k.id === clip.board!.kind)?.name || '자료')
    : clip.text
    ? clip.text.content.replace(/\n/g, ' ')
    : clip.sticker
      ? clip.sticker.kind === 'emoji' ? clip.sticker.value : STICKER_NAME(clip.sticker.value)
      : clip.effect
        ? EFFECTS.find((e) => e.id === clip.effect!.type)?.name ?? clip.effect.type
        : m?.name ?? '';
  return (
    <div
      className={`clip clip-${kind} ${clip.gap || clip.fill === EMPTY ? 'clip-gap' : clip.fill ? 'clip-fill' : ''} ${clip.compound ? 'clip-compound' : ''} ${clip.disabled ? 'disabled-clip' : ''} ${hasWave ? 'has-wave' : ''} ${selected ? 'selected' : ''} ${track.locked ? 'locked' : ''}`}
      style={{
        left: HEAD_W + clip.start * zoom,
        width: Math.max(4, clip.duration * zoom),
        ['--wave-h' as string]: waveH + 'px',
        backgroundImage: clip.fill && clip.fill !== EMPTY ? fillCss(clip.fill) : picH < 8 ? undefined : kind === 'video' && m?.thumb && !(m.kind === 'video' && getFilmstrip(m)) ? `url(${m.thumb})` : inner?.thumb ? `url(${inner.thumb})` : undefined,
      }}
      onPointerDown={(e) => onPointerDown(e, 'move')}
      onDoubleClick={clip.compound ? (e) => { e.stopPropagation(); onOpen(e); } : undefined}
      title={clip.compound ? '묶음 클립: 더블클릭하면 안을 고칠 수 있어요' : undefined}
      data-clip={clip.id}
    >
      {kind === 'video' && pics.length > 0 && picH >= 8 && <Filmstrip parts={pics} clip={clip} zoom={zoom} view={view} height={picH} />}
      {kind === 'audio' && sounds.length > 0 && waveH > 0 && <Waveform parts={sounds} clip={clip} zoom={zoom} view={view} height={waveH} />}
      {hasWave && <div className="clip-wave" style={{ height: waveH }}><Waveform parts={sounds} clip={clip} zoom={zoom} view={view} height={waveH - 2} /></div>}
      {(names || !(kind === 'video' || kind === 'audio')) && <div className="clip-label">
        {kind === 'text' && <Icon name="text" size={12} />}
        {kind === 'effect' && <Icon name="effect" size={12} />}
        <span>{label}</span>
        {Math.abs(clip.speed - 1) > 0.002 && <em className="badge">{clip.speed}x</em>}
        {clip.volume === 0 && (kind === 'video' || kind === 'audio') && m?.hasAudio && <em className="badge"><Icon name="mute" size={10} /></em>}
        {clip.filter.preset && <em className="badge">필터</em>}
      </div>}
      {clip.fadeIn > 0 && <div className={`fade fade-in ${kind === 'video' ? 'on-wave' : ''}`} style={{ width: clip.fadeIn * zoom }} />}
      {clip.fadeOut > 0 && <div className={`fade fade-out ${kind === 'video' ? 'on-wave' : ''}`} style={{ width: clip.fadeOut * zoom }} />}
      {canFade && clip.duration * zoom > 40 && (
        <>
          <span className={`fade-handle ${kind === 'video' ? 'on-wave' : ''}`} style={{ left: Math.max(7, clip.fadeIn * zoom) }} title="끌어서 소리 페이드 인" onPointerDown={(e) => dragFade(e, clip, 'in', zoom)} />
          <span className={`fade-handle ${kind === 'video' ? 'on-wave' : ''}`} style={{ left: Math.min(clip.duration * zoom - 7, clip.duration * zoom - clip.fadeOut * zoom) }} title="끌어서 소리 페이드 아웃" onPointerDown={(e) => dragFade(e, clip, 'out', zoom)} />
        </>
      )}
      {canFade && clip.duration * zoom > 24 && (
        <VolumeLine clip={clip} zoom={zoom} height={waveH} onMove={(e) => onPointerDown(e, 'move')} />
      )}
      {kfTimes.map((t) => (
        <KeyMark key={t} clip={clip} t={t} zoom={zoom} />
      ))}
      <span className="trim trim-l" onPointerDown={(e) => { e.stopPropagation(); onPointerDown(e, 'left'); }} />
      <span className="trim trim-r" onPointerDown={(e) => { e.stopPropagation(); onPointerDown(e, 'right'); }} />
    </div>
  );
}

/**
 * the volume line over a clip's sound (Final Cut): drag it up or down, ⌥-click adds a point, points can be dragged and
 * a double-click removes one. With a range selected (I / O) only that part changes. A sideways drag still moves the clip.
 */
function VolumeLine({ clip, zoom, height, onMove }: { clip: Clip; zoom: number; height: number; onMove: (e: React.PointerEvent) => void }) {
  const tool = useStore((s) => s.tool);
  const [tip, setTip] = useState<{ x: number; v: number } | null>(null);
  const ref = useRef<SVGSVGElement>(null);
  const W = Math.max(1, clip.duration * zoom);
  const y = (v: number) => 2 + (1 - Math.min(MAX_VOLUME, v) / MAX_VOLUME) * (height - 4);
  const keys = clip.keyframes.volume ?? [];
  const shown = keys.filter((k) => k.t >= -1e-6 && k.t <= clip.duration + 1e-6);
  const pts = [0, ...shown.map((k) => k.t), clip.duration].map((t) => `${(t * zoom).toFixed(1)},${y(levelAt(clip, t)).toFixed(1)}`).join(' ');
  const live = (fn: (c: Clip) => void) => useStore.getState().update((p) => { const c = findClip(p, clip.id)?.clip; if (c) fn(c); }, false);
  const now = () => findClip(useStore.getState().project!, clip.id)?.clip ?? clip;

  const track = (e: React.PointerEvent, start: () => void, step: (dx: number, dy: number) => void, click?: () => void, sideways?: () => void) => {
    e.stopPropagation();
    e.preventDefault();
    (document.activeElement as HTMLElement | null)?.blur?.();
    const x0 = e.clientX, y0 = e.clientY;
    let on = false;
    const stop = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setTip(null);
    };
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - x0, dy = ev.clientY - y0;
      if (!on) {
        if (Math.hypot(dx, dy) < 3) return;
        if (sideways && Math.abs(dx) > Math.abs(dy)) { stop(); return sideways(); }
        on = true;
        useStore.getState().checkpoint();
        start();
      }
      step(dx, dy);
    };
    const up = () => { stop(); if (!on) click?.(); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  // 100 px of mouse travel = the whole scale, finer than the small line itself
  const level = (dy: number) => (-dy / 100) * MAX_VOLUME;

  const onLine = (e: React.PointerEvent) => {
    if (e.button !== 0 || tool !== 'select' || e.metaKey || e.ctrlKey || e.shiftKey) return; // the clip handles it
    const lt = Math.max(0, Math.min(clip.duration, (e.clientX - ref.current!.getBoundingClientRect().left) / zoom));
    const alt = e.altKey;
    const st = useStore.getState();
    st.select(clip.id);
    const r = st.range;
    const a = r ? Math.max(0, r.a - clip.start) : 0, b = r ? Math.min(clip.duration, r.b - clip.start) : 0;
    const range = r && b - a > 0.05 && lt >= a && lt <= b ? { a, b } : null;
    const from = structuredClone(clip);
    track(e, () => {}, (_dx, dy) => {
      live((c) => dragLine(c, from, lt, level(dy), range));
      setTip({ x: lt * zoom, v: levelAt(now(), lt) });
    }, () => {
      if (alt) useStore.getState().update((p) => { const c = findClip(p, clip.id)?.clip; if (c) putKey(c, lt); });
    }, () => onMove(e));
  };
  const onKey = (e: React.PointerEvent, t0: number) => {
    if (e.button !== 0) return;
    const from = structuredClone(clip);
    const i = from.keyframes.volume!.findIndex((k) => k.t === t0);
    const lo = from.keyframes.volume![i - 1]?.t ?? -Infinity, hi = from.keyframes.volume![i + 1]?.t ?? Infinity;
    const v0 = levelAt(from, t0);
    track(e, () => useStore.getState().select(clip.id), (dx, dy) => {
      const t = Math.max(0, lo + 0.02, Math.min(clip.duration, hi - 0.02, t0 + (Math.abs(dx) < 4 ? 0 : dx / zoom)));
      const v = Math.max(0, Math.min(MAX_VOLUME, v0 + level(dy)));
      live((c) => { const k = c.keyframes.volume?.[i]; if (k) { k.t = t; k.v = v / c.volume; } });
      setTip({ x: t * zoom, v });
    }, () => { useStore.getState().select(clip.id); goToKey(clip, t0, ['volume']); });
  };
  return (
    <div className="vol-area" style={{ height }}>
      <svg ref={ref} width={W} height={height} className="vol-svg">
        <polyline className="vol-line" points={pts} />
        <polyline className="vol-hit" points={pts} onPointerDown={onLine}>
          <title>{`볼륨 ${levelText(clip.volume)}\n위아래로 끌면 크기 조절, ⌥ 클릭하면 점 추가`}</title>
        </polyline>
      </svg>
      {shown.map((k) => (
        <VolumeKey
          key={k.t} clip={clip} t={k.t} style={{ left: k.t * zoom, top: y(clip.volume * k.v) }}
          title="끌어서 옮기기 · 누르고 ⌫ 또는 두 번 클릭하면 지우기"
          onPointerDown={(e) => onKey(e, k.t)}
          onDoubleClick={(e) => { e.stopPropagation(); useStore.getState().update((p) => { const c = findClip(p, clip.id)?.clip; if (c) removeKey(c, k.t); }); useStore.setState({ keySel: null }); }}
        />
      ))}
      {tip && <span className="vol-tip" style={{ left: Math.max(0, Math.min(W - 90, tip.x)) }}>{levelText(tip.v)}</span>}
    </div>
  );
}

/** the skimmer: a thin red line under the mouse (Final Cut), orange when it snaps to a cut */
function Skimmer({ zoom, height }: { zoom: number; height: number }) {
  const skim = useStore((s) => s.skim);
  const snapped = useStore((s) => s.skim !== null && s.snapOn && snapPoints(s.project!, null, s.time).some((x) => Math.abs(x - s.skim!) < 1e-6));
  if (skim === null) return null;
  return <div className={`skimmer ${snapped ? 'snapped' : ''}`} style={{ left: HEAD_W + skim * zoom, height }} />;
}

/** range selection (I / O / X), drawn over every track like Final Cut's yellow range */
function RangeBox({ zoom, height }: { zoom: number; height: number }) {
  const r = useStore((s) => s.range);
  if (!r) return null;
  return (
    <div className="tl-range" style={{ left: HEAD_W + r.a * zoom, width: (r.b - r.a) * zoom, height }} title="⌫ 로 이 구간을 잘라내요 (⌥X 로 해제)">
      <span>{(r.b - r.a).toFixed(1)}초</span>
    </div>
  );
}

function Playhead({ zoom, height }: { zoom: number; height: number }) {
  const time = useStore((s) => s.time);
  return <div className="playhead" style={{ left: HEAD_W + time * zoom, height }} />;
}

function Ruler({ zoom, width, view, onScrub, markers, ...drop }: Pick<React.HTMLAttributes<HTMLDivElement>, 'onDragOver' | 'onDragLeave' | 'onDrop'> & { zoom: number; width: number; view: View; onScrub: (e: React.PointerEvent) => void; markers?: Marker[] }) {
  // choose a tick spacing that keeps labels ~80px apart
  const steps = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];
  const major = steps.find((s) => s * zoom >= 80) ?? 600;
  const minor = major / 5;
  const ticks: React.ReactNode[] = [];
  // only the ticks on screen: an hour of video would need tens of thousands
  const last = Math.min(width, view.b) / zoom;
  for (let i = Math.max(0, Math.floor(view.a / zoom / minor)), t = i * minor; t <= last; t = ++i * minor) {
    const isMajor = i % 5 === 0;
    ticks.push(
      <div key={i} className={`tick ${isMajor ? 'major' : ''}`} style={{ left: HEAD_W + t * zoom }}>
        {isMajor && <span>{major < 1 ? t.toFixed(1) + 's' : fmtTime(t)}</span>}
      </div>,
    );
  }
  return (
    <div {...drop} className="ruler" style={{ width: width + HEAD_W, height: RULER_H }} onPointerDown={onScrub}>
      <div className="ruler-corner" style={{ width: HEAD_W }} />
      {ticks}
      {markers?.map((m, i) => m.t * zoom >= view.a && m.t * zoom <= view.b && (
        <div key={'m' + i} className={m.beat ? 'beat-mark' : 'user-mark'} style={{ left: HEAD_W + m.t * zoom }} title={m.beat ? '박자' : '마커 (M으로 지우기)'} />
      ))}
    </div>
  );
}

export function Timeline() {
  const project = useStore((s) => s.project!);
  const zoom = useStore((s) => s.zoom);
  const selectedId = useStore((s) => s.selectedId);
  const multi = useStore((s) => s.multi);
  const skimOn = useStore((s) => s.skimOn);
  const [menu, setMenu] = useState<{ x: number; y: number; clipId: string | null } | null>(null);
  const [marquee, setMarquee] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const { update, select, setTime, setZoom, checkpoint, undo, redo, setLeftTab, selectTransition } = useStore.getState();
  const trSel = useStore((s) => s.trSel);
  const past = useStore((s) => s.past.length);
  const future = useStore((s) => s.future.length);
  const scrollRef = useRef<HTMLDivElement>(null);
  const snapOn = useStore((s) => s.snapOn);
  const setSnapOn = useStore((s) => s.setSnap);
  const fitTick = useStore((s) => s.fitTick);
  const tool = useStore((s) => s.tool);
  const { look, names } = useClipLook(); // rowH reads the height itself
  const setTool = useStore((s) => s.setTool);
  const [bladeX, setBladeX] = useState<number | null>(null);
  // Option/Alt held: the zoom tool zooms out (cursor shows a minus)
  const [altDown, setAltDown] = useState(false);
  useEffect(() => {
    const k = (e: KeyboardEvent) => setAltDown(e.altKey);
    const off = () => setAltDown(false);
    window.addEventListener('keydown', k);
    window.addEventListener('keyup', k);
    window.addEventListener('blur', off);
    return () => { window.removeEventListener('keydown', k); window.removeEventListener('keyup', k); window.removeEventListener('blur', off); };
  }, []);
  const [dropRow, setDropRow] = useState<string | null>(null);
  /** a new row will open right above this row when the dragged clips are let go */
  const [newRow, setNewRow] = useState<{ above: string; ids: string[] } | null>(null);
  // macOS only refreshes the mouse pointer when something under it changes: briefly lay a sheet over
  // the timeline when the tool changes so the new tool's pointer shows right away
  const [cursorKick, setCursorKick] = useState(false);
  useEffect(() => {
    setCursorKick(true);
    const id = setTimeout(() => setCursorKick(false), 80);
    return () => clearTimeout(id);
  }, [tool]);
  const [trackDrag, setTrackDrag] = useState<{ id: string; over: string | null; x: number; y: number; w: number; h: number; dy: number } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  /** drag the bottom edge of a track header to change the row height */
  const onResizeDown = (e: React.PointerEvent, track: Track) => {
    e.stopPropagation();
    e.preventDefault();
    checkpoint();
    const y0 = e.clientY, h0 = rowH(track);
    const move = (ev: PointerEvent) => {
      const media = track.kind !== 'text' || track.clips.some((c) => c.mediaId || c.compound || c.fill);
      const h = Math.round(Math.max(24, Math.min(400, h0 + ev.clientY - y0)) / (media ? clipScale() : 1));
      update((p) => { const t = p.tracks.find((x) => x.id === track.id); if (t) t.height = h; }, false);
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const [snapLine, setSnapLine] = useState<number | null>(null);
  /** drag a track by its name to change the layer order */
  const onHeadDown = (e: React.PointerEvent, track: Track) => {
    if ((e.target as HTMLElement).closest('button,input,.track-resize')) return;
    const main = useStore.getState().project!.tracks.find((t) => t.kind === 'video');
    if (track === main) return;
    e.preventDefault();
    const y0 = e.clientY;
    const rowEl = (e.currentTarget as HTMLElement).closest('.tl-row') as HTMLElement;
    const rb = rowEl.getBoundingClientRect();
    const sb = scrollRef.current!.getBoundingClientRect();
    let moved = false, over: string | null = null;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientY - y0) < 4) return;
      moved = true;
      const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-track]') as HTMLElement | null;
      const p = useStore.getState().project!;
      const o = el ? p.tracks.find((t) => t.id === el.dataset.track) : null;
      over = o && o !== track && (o.kind === 'audio') === (track.kind === 'audio') ? o.id : null;
      setTrackDrag({ id: track.id, over, x: sb.left, y: rb.top + (ev.clientY - y0), w: sb.width, h: rb.height, dy: ev.clientY - y0 });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setTrackDrag(null);
      if (moved && over) update((p) => { moveTrackTo(p, track.id, over!); });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const rows = displayOrder(project);
  const duration = projectDuration(project);
  const [viewW, setViewW] = useState(800);
  const [viewH, setViewH] = useState(300);

  useEffect(() => {
    const el = scrollRef.current!;
    const ro = new ResizeObserver(() => { setViewW(el.clientWidth - HEAD_W); setViewH(el.clientHeight); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const mouseX = useRef<number | null>(null);
  /** another timeline just opened with the mouse here: show the playhead, not the skimmer, until the mouse moves away */
  const skimHold = useRef<number | null>(null);
  // ‹ › between a compound clip and its timeline: each comes back scrolled to where it was
  useEffect(() => {
    timelineScroll.get = () => scrollRef.current?.scrollLeft ?? 0;
    timelineScroll.width = () => (scrollRef.current?.clientWidth ?? 0) - HEAD_W;
    timelineScroll.set = (x) => {
      skimHold.current = mouseX.current;
      requestAnimationFrame(() => { if (scrollRef.current) scrollRef.current.scrollLeft = Math.max(0, x); });
    };
    return () => { timelineScroll.get = () => 0; timelineScroll.set = () => {}; timelineScroll.width = () => 0; };
  }, []);
  // long talking videos have a thousand clips and more: only those near the screen are put on the page
  const [scrollStep, setScrollStep] = useState(0);
  const step = Math.max(200, Math.round(viewW / 2));
  const view = useMemo<View>(() => ({ a: (scrollStep - 2) * step, b: (scrollStep + 5) * step }), [scrollStep, step]);
  const onScreen = (c: Clip) => (c.start + c.duration) * zoom >= view.a && c.start * zoom <= view.b;
  useEffect(() => {
    const el = scrollRef.current!;
    const on = () => setScrollStep(Math.floor(el.scrollLeft / step));
    on();
    el.addEventListener('scroll', on, { passive: true });
    return () => el.removeEventListener('scroll', on);
  }, [step]);
  useEffect(() => { if (fitTick) setZoom(viewW / Math.max(5, duration + 2)); }, [fitTick]);
  const contentW = Math.max(viewW, (duration + 20) * zoom);
  // keep the main track around the middle of the timeline, like Final Cut / CapCut
  const mainTrack = project.tracks.find((t) => t.kind === 'video');
  const aboveMain = rows.slice(0, rows.indexOf(mainTrack!)).reduce((s, r) => s + rowH(r) + 8, 0);
  const spacerH = Math.max(36, Math.round(viewH * 0.4) - RULER_H - aboveMain);
  const totalH = RULER_H + spacerH + rows.reduce((s, r) => s + rowH(r) + 8, 0) + 60;

  // keep the playhead visible while playing
  useEffect(
    () =>
      useStore.subscribe((s) => {
        if (!s.playing) return;
        const el = scrollRef.current;
        if (!el) return;
        const x = s.time * s.zoom;
        if (x > el.scrollLeft + el.clientWidth - HEAD_W - 40 || x < el.scrollLeft) el.scrollLeft = Math.max(0, x - 80);
      }),
    [],
  );

  const timeAt = (clientX: number) => {
    const el = scrollRef.current!;
    const r = el.getBoundingClientRect();
    return Math.max(0, (clientX - r.left + el.scrollLeft - HEAD_W) / zoom);
  };

  const onScrub = (e: React.PointerEvent) => {
    const move = (ev: PointerEvent | React.PointerEvent) => setTime(timeAt(ev.clientX));
    move(e);
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  /** zoom tool click (Option = zoom out), keeping the clicked time under the mouse */
  const zoomAt = (clientX: number, out: boolean) => {
    const el = scrollRef.current!;
    const t = timeAt(clientX);
    const nz = Math.min(600, Math.max(4, zoom * (out ? 1 / 1.6 : 1.6)));
    setZoom(nz);
    requestAnimationFrame(() => { el.scrollLeft = t * nz - (clientX - el.getBoundingClientRect().left - HEAD_W); });
  };
  /** hand tool: drag to scroll */
  const panFrom = (e: React.PointerEvent) => {
    const el = scrollRef.current!;
    const x0 = e.clientX, y0 = e.clientY, sl = el.scrollLeft, st = el.scrollTop;
    const move = (ev: PointerEvent) => { el.scrollLeft = sl - (ev.clientX - x0); el.scrollTop = st - (ev.clientY - y0); };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  /** the cut position for the blade tool: snapped to frames (and to the playhead/cuts when snapping is on) */
  const bladeTime = (clientX: number) => {
    const s = useStore.getState();
    let t = timeAt(clientX);
    if (snapOn) t = snap(t, snapPoints(s.project!, null, s.time), 10 / zoom);
    return Math.round(t * s.project!.fps) / s.project!.fps;
  };

  /** skimming: shows the moment under the mouse without moving the playhead */
  const skimX = useRef<number | null>(null);
  const skimTo = (clientX: number | null) => {
    skimX.current = clientX;
    const s = useStore.getState();
    if (skimHold.current !== null && clientX !== null) {
      if (Math.abs(clientX - skimHold.current) < 8) return s.setSkim(null);
      skimHold.current = null;
    }
    const x = clientX === null ? -1 : clientX - scrollRef.current!.getBoundingClientRect().left;
    if (clientX === null || !s.skimOn || s.playing || x < HEAD_W || tool === 'zoom' || tool === 'hand') return s.setSkim(null);
    let t = timeAt(clientX);
    const end = projectDuration(s.project!);
    if (t > end) return s.setSkim(null);
    const sn = snapOn ? snap(t, snapPoints(s.project!, null, s.time), 5 / zoom) : t;
    t = sn !== t ? sn : Math.floor(t * s.project!.fps) / s.project!.fps;
    s.setSkim(Math.max(0, Math.min(end - 0.5 / s.project!.fps, t)));
  };

  const setTrimView = useStore((s) => s.setTrimView);
  /** two pictures at the cut while an edge of a picture clip is trimmed */
  const showTrim = (id: string, side: 'left' | 'right', leftId: string | undefined, rightId: string | undefined, diff: number) => {
    const p = useStore.getState().project!;
    const pic = (c: Clip | undefined | null) => (c && (c.compound || c.fill || (c.mediaId && p.media.find((m) => m.id === c.mediaId)?.kind !== 'audio') || c.gap) ? c : null);
    if (!pic(findClip(p, id)?.clip) || findClip(p, id)!.track.kind === 'audio') return;
    const L = pic(findClip(p, side === 'right' ? id : leftId ?? null)?.clip), R = pic(findClip(p, side === 'left' ? id : rightId ?? null)?.clip);
    const f = Math.round(diff * p.fps);
    setTrimView({
      left: L && { clip: L, edge: 'last', label: '앞 클립 마지막 장면' }, right: R && { clip: R, edge: 'first', label: '뒤 클립 첫 장면' },
      note: `${f > 0 ? '+' : ''}${f}프레임 (${f > 0 ? '+' : ''}${diff.toFixed(2)}초)`,
    });
  };

  /** Shift-click like Final Cut: everything from the last picked clip to this one (on the tracks in between) */
  const selectRange = (id: string) => {
    const s = useStore.getState();
    const p = s.project!;
    const anchorId = s.selectedId && s.selectedId !== id ? s.selectedId : null;
    const a = anchorId ? findClip(p, anchorId) : null;
    const b = findClip(p, id);
    if (!b) return;
    if (!a) return s.toggleMulti(id);
    const ti = (t: Track) => p.tracks.indexOf(t);
    const t0 = Math.min(ti(a.track), ti(b.track)), t1 = Math.max(ti(a.track), ti(b.track));
    const from = Math.min(a.clip.start, b.clip.start), to = Math.max(a.clip.start + a.clip.duration, b.clip.start + b.clip.duration);
    const ids = p.tracks.slice(t0, t1 + 1).flatMap((t) => t.clips.filter((c) => c.start >= from - 1e-6 && c.start + c.duration <= to + 1e-6).map((c) => c.id));
    const keep = s.multi.filter((x) => !ids.includes(x));
    s.setMulti([...keep, ...ids.filter((x) => x !== id), id]);
    s.showToast(`클립 ${new Set([...keep, ...ids]).size}개 선택`);
  };

  /** rows above or below the visible part come into view while a clip is held at the edge, also when the mouse rests there */
  const edgeScroller = (y0: number, again: (ev: PointerEvent) => void) => {
    let last: PointerEvent | null = null, raf = 0;
    const tick = () => {
      raf = 0;
      const el = scrollRef.current;
      if (!el || !last) return;
      const b = el.getBoundingClientRect(), y = last.clientY, was = el.scrollTop;
      if (y > b.bottom - 24 && y > y0 + 4) el.scrollTop += 6;
      else if (y < b.top + RULER_H + 12 && y < y0 - 4) el.scrollTop -= 6;
      if (el.scrollTop !== was) { again(last); raf ||= requestAnimationFrame(tick); }
    };
    return {
      at: (ev: PointerEvent) => { last = ev; raf ||= requestAnimationFrame(tick); },
      stop: () => { last = null; cancelAnimationFrame(raf); },
    };
  };

  /**
   * Where picture clips dragged from row `own` would land: on a row, or on a new row right above another one.
   * New rows open over the top row (anywhere above it, even outside the timeline), between two rows, and next to a row
   * that has no room at that time. `alone`: nothing stays behind on their own row, so a new row beside it changes nothing.
   */
  const dropFor = (y: number, own: Track, clips: Clip[], alone: boolean, startOf: (c: Clip, away: boolean) => number): { row: string } | { above: string } | { stay: 'top' | null } => {
    const p = useStore.getState().project!;
    const sc = scrollRef.current!;
    const list = displayOrder(p).filter((t) => t.kind !== 'audio');
    const main = p.tracks.find((t) => t.kind === 'video');
    const stay = { stay: null };
    const ownAt = list.findIndex((t) => t.id === own.id);
    const same = (i: number) => alone && own.id !== main?.id && (i === ownAt || i === ownAt + 1);
    const over = (i: number) => (same(i) ? { stay: i === 0 ? 'top' as const : null } : { above: list[i].id });
    const top = sc.getBoundingClientRect().top + RULER_H;
    if (y < top) return over(0);
    for (let i = 0; i < list.length; i++) {
      const t = list[i], r = sc.querySelector(`.tl-row[data-track="${t.id}"]`)?.getBoundingClientRect();
      if (!r) continue;
      const mine = t.id === own.id;
      // the edge of a row belongs to the space between rows; their own row holds clips a little longer
      const edge = mine ? -4 : Math.min(10, r.height * 0.25);
      if (y < r.top + edge) return over(i);
      if (y > r.bottom - (t.id === main?.id ? -4 : edge)) continue;
      if (mine) return { row: t.id };
      const fits = clips.every((c) => trackAccepts(p, t, c, own.kind));
      if (t.id === main?.id) return fits ? { row: t.id } : stay;
      const ids = clips.map((c) => c.id);
      const clash = tool !== 'position' && clips.some((c) => {
        const a = startOf(c, true), b = a + c.duration;
        return t.clips.some((o) => !ids.includes(o.id) && o.start < b - 1e-4 && o.start + o.duration > a + 1e-4);
      });
      if (fits && !clash) return { row: t.id };
      // no room here: a new row on the side the mouse is nearer to
      const upper = y < (r.top + r.bottom) / 2 || same(i + 1) || !list[i + 1];
      return over(upper && !same(i) ? i : i + 1);
    }
    return stay;
  };
  /** puts clips (already taken off their row) on a new row right above `above` */
  const openRow = (p: Project, clips: Clip[], from: Track, above: string) => {
    const main = p.tracks.find((t) => t.kind === 'video');
    const nt = addTrack(p, rowKind(clips[0], from, main));
    p.tracks.pop();
    p.tracks.splice(p.tracks.findIndex((t) => t.id === above) + 1, 0, nt);
    nt.clips.push(...clips);
    sortTrack(nt);
    cleanupTracks(p);
  };

  const onClipDown = (e: React.PointerEvent, clip: Clip, track: Track, mode: 'move' | 'left' | 'right') => {
    if (e.button !== 0) return;
    e.preventDefault();
    (document.activeElement as HTMLElement | null)?.blur?.();
    if (tool === 'zoom') return zoomAt(e.clientX, e.altKey);
    if (tool === 'hand') return panFrom(e);
    if (tool === 'blade') {
      if (track.locked) return;
      const t = bladeTime(e.clientX);
      let newId: string | null = null;
      update((p) => { newId = splitClip(p, clip.id, t); });
      if (newId) select(newId);
      return;
    }
    if (e.metaKey || e.ctrlKey) { useStore.getState().toggleMulti(clip.id); return; }
    if (e.shiftKey) { selectRange(clip.id); return; }
    select(clip.id);
    if (track.locked) return;
    // trim tool (T) like Final Cut: an edge between two main clips rolls the cut, the clip body slips its content
    if (tool === 'trim') {
      const mainT = useStore.getState().project!.tracks.find((t) => t.kind === 'video');
      if (mode !== 'move' && track === mainT) {
        const i = track.clips.findIndex((c) => c.id === clip.id);
        const L = mode === 'right' ? clip : track.clips[i - 1];
        const R = mode === 'right' ? track.clips[i + 1] : clip;
        if (L && R && Math.abs(L.start + L.duration - R.start) < 1e-3) return rollEdit(e, L.id, R.id);
      }
      if (mode === 'move' && (clip.mediaId || clip.compound)) return slipClip(e, clip.id);
    }
    // dragging one clip of a multi-selection moves the whole group in time
    const group = mode === 'move' ? useStore.getState().multi.filter((id) => id !== clip.id) : [];
    if (group.length) return moveGroup(e, clip.id, group);
    if (clip.gap && mode === 'move') return; // empty space can be selected, trimmed and deleted, not moved
    const place0 = track.clips.findIndex((c) => c.id === clip.id);
    const touch = (o: Clip | undefined, cut: number, end: boolean) => (o && Math.abs((end ? o.start + o.duration : o.start) - cut) < 1e-3 ? o.id : undefined);
    const beforeId = touch(track.clips[place0 - 1], clip.start, true), afterId = touch(track.clips[place0 + 1], clip.start + clip.duration, false);
    const x0 = e.clientX, y0 = e.clientY;
    const copyDrag = mode === 'move' && e.altKey;
    const copyId = 'c_' + Math.random().toString(36).slice(2, 12);
    const origTrack = track.id;
    const orig = { start: clip.start, dur: clip.duration, in: clip.in };
    const s = useStore.getState();
    const pts = snapOn ? snapPoints(s.project!, clip.id, s.time) : [];
    const thr = SNAP_PX / zoom;
    const maxD = maxDuration(s.project!, clip);
    let moved = false;
    let trackId = track.id;
    /** a sound: the pointer is on (or under) the "new track" row */
    let toNewTrack = false;
    /** a picture clip: the row right above which a new one opens */
    let above: string | null = null;
    let stayTop = false;
    const alone = !copyDrag && track.clips.length === 1;
    const move = (ev: PointerEvent) => {
      const dt = (ev.clientX - x0) / zoom;
      // counted from where it was picked up: a slow drag straight up starts too
      if (!moved && mode === 'move' && Math.abs(ev.clientX - x0) < 3 && Math.abs(ev.clientY - y0) < 4) return;
      if (!moved) {
        checkpoint();
        moved = true;
        // ⌥-drag copies the clip, like Final Cut: a copy stays where it was
        if (copyDrag) {
          update((p) => {
            const f = findClip(p, clip.id);
            if (!f) return;
            const cp: Clip = structuredClone(f.clip);
            cp.id = copyId;
            f.track.clips.splice(f.index, 0, cp);
          }, false);
        }
      }
      let guide: number | null = null;
      /** where the clip starts; one taken to another row keeps its time unless it is clearly moved sideways too */
      const startAt = (away: boolean) => {
        guide = null;
        const ns = Math.max(0, orig.start + dt);
        if (away && Math.abs(ev.clientX - x0) < SNAP_PX) return orig.start;
        if (!snapOn) return ns;
        const a = snap(ns, pts, thr);
        const b = snap(ns + clip.duration, pts, thr) - clip.duration;
        const da = a !== ns ? Math.abs(a - ns) : Infinity, db = b !== ns ? Math.abs(b - ns) : Infinity;
        if (da <= db && da < Infinity) { guide = a; return Math.max(0, a); }
        if (db < Infinity) { guide = b + clip.duration; return Math.max(0, b); }
        return ns;
      };
      // which row is under the pointer (for moving between tracks)
      let targetId = trackId;
      if (mode === 'move' && track.kind === 'audio') {
        const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-track],[data-newtrack]') as HTMLElement | null;
        const last = scrollRef.current!.querySelector('.new-row')!.getBoundingClientRect();
        const wantNew = el?.dataset.newtrack === 'audio' || ev.clientY > last.top;
        if (wantNew !== toNewTrack) { toNewTrack = wantNew; setDropRow(wantNew ? 'new' : null); }
        if (el?.dataset.track) targetId = el.dataset.track;
      } else if (mode === 'move') {
        const d = dropFor(ev.clientY, track, [clip], alone, (_, away) => startAt(away));
        above = 'above' in d ? d.above : null;
        stayTop = 'stay' in d && d.stay === 'top';
        targetId = 'row' in d ? d.row : origTrack;
        setNewRow((o) => (above === null ? null : o?.above === above ? o : { above, ids: [clip.id] }));
      }
      update((p) => {
        const f = findClip(p, clip.id);
        if (!f) return;
        const c = f.clip;
        if (mode === 'move') {
          c.start = startAt(toNewTrack || above !== null || targetId !== origTrack);
          const tgt = p.tracks.find((t) => t.id === targetId);
          if (tgt && tgt !== f.track && trackAccepts(p, tgt, c, track.kind)) {
            f.track.clips.splice(f.index, 1);
            tgt.clips.push(c);
            sortTrack(tgt);
            trackId = tgt.id;
          }
        } else if (mode === 'left') {
          let ns = orig.start + dt;
          if (snapOn) { const sn = snap(ns, pts, thr); if (sn !== ns) guide = sn; ns = sn; }
          const inBefore = c.in;
          const media = !!c.compound || (!!c.mediaId && p.media.find((m) => m.id === c.mediaId)?.kind !== 'image');
          const minStart = media ? orig.start - orig.in / c.speed : 0;
          ns = Math.max(Math.max(0, minStart), Math.min(ns, orig.start + orig.dur - MIN_CLIP));
          c.start = ns;
          c.duration = orig.dur - (ns - orig.start);
          if (media) { c.in = orig.in + (ns - orig.start) * c.speed; shiftVolumeKeys(c, (c.in - inBefore) / c.speed); }
        } else {
          let ne = orig.start + orig.dur + dt;
          if (snapOn) { const sn = snap(ne, pts, thr); if (sn !== ne) guide = sn; ne = sn; }
          c.duration = Math.max(MIN_CLIP, Math.min(ne - orig.start, orig.dur + (maxD - orig.dur)));
        }
      }, false);
      setSnapLine(guide);
      if (mode !== 'move') {
        const c = findClip(useStore.getState().project!, clip.id)?.clip;
        if (c) showTrim(clip.id, mode, beforeId, afterId, mode === 'left' ? c.start - orig.start : c.duration - orig.dur);
      }
    };
    const edge = edgeScroller(y0, move);
    const onMove = (ev: PointerEvent) => { move(ev); if (moved && mode === 'move') edge.at(ev); };
    const up = () => {
      edge.stop();
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', up);
      setDropRow(null);
      setNewRow(null);
      setSnapLine(null);
      setTrimView(null);
      if (!moved) return;
      const before = useStore.getState().past.at(-1);
      if (tool === 'position' && before && !toNewTrack && !above && !copyDrag) {
        // position tool: nothing else moves; what is under the clip is overwritten and its old place stays empty
        update((p) => positionPlace(before, p, [clip.id], mode === 'move'), false);
        return;
      }
      update((p) => {
        place(p);
        if (copyDrag) {
          // the copy that stayed keeps the original's identity (its captions stay with it); the moved one is new
          const a = findClip(p, clip.id)?.clip, b = findClip(p, copyId)?.clip;
          if (a && b) { a.id = copyId; b.id = clip.id; }
        }
        // titles and captions over the main track move with their picture (Final Cut connected clips)
        if (before) followMain(before, p, new Set([clip.id, copyId]));
      }, false);
      if (copyDrag) { select(copyId); useStore.getState().showToast('복사했어요 (⌥ 끌기)'); }
      else if (stayTop) useStore.getState().showToast('이미 맨 위 줄에 혼자 있어요');
    };
    const place = (p: Project) => {
          const f = findClip(p, clip.id);
          if (!f) return;
          const main = p.tracks.find((t) => t.kind === 'video');
          if (above) {
            const from = f.track;
            from.clips.splice(f.index, 1);
            if (from === main) closeGaps(main);
            openRow(p, [f.clip], from, above);
            return;
          }
          if (f.track === main) {
            // magnetic main track: reorder by position and close gaps
            sortTrack(f.track);
            closeGaps(f.track);
            cleanupTracks(p);
            return;
          }
          if (main && origTrack === main.id) closeGaps(main); // clip left the main track
          const c = f.clip;
          if (mode === 'move' && track.kind === 'audio' && (toNewTrack || f.track.id !== origTrack)) {
            moveAudioClips(p, [c.id], origTrack, toNewTrack ? null : f.track.id);
            return;
          }
          const clash = f.track.clips.some((o) => o !== c && o.start < c.start + c.duration - 1e-4 && o.start + o.duration > c.start + 1e-4);
          if (clash && mode === 'move') {
            // overlapping another clip: stack it on a free layer of the same kind instead of pushing clips away
            f.track.clips.splice(f.index, 1);
            const nt = freeTrack(p, f.track.kind, c.start, c.duration);
            nt.clips.push(c);
            sortTrack(nt);
            cleanupTracks(p);
          } else resolveOverlaps(f.track, clip.id);
          cleanupTracks(p);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', up);
  };

  /** one end of a transition: where it starts in the clip before, or where it ends in the clip after */
  const [trDrag, setTrDrag] = useState<{ id: string; pre: number; post: number } | null>(null);
  const dragTransition = (e: React.PointerEvent, id: string, side: 'pre' | 'post') => {
    e.stopPropagation();
    e.preventDefault();
    if (e.button !== 0) return;
    selectTransition(id);
    setLeftTab('transition');
    const p0 = useStore.getState().project!;
    const f = findClip(p0, id), s = f?.clip.transition;
    if (!f || !s || f.track.locked) return;
    const x0 = e.clientX, pre0 = beforeOf(s), post0 = afterOf(s), hold = side === 'pre' ? 'post' as const : 'pre' as const;
    let now: { pre: number; post: number } | null = null;
    const move = (ev: PointerEvent) => {
      if (!now && Math.abs(ev.clientX - x0) < 3) return;
      const dt = (ev.clientX - x0) / zoom;
      const plan = planTransition(p0, id, side === 'pre' ? Math.max(0, pre0 - dt) : pre0, side === 'post' ? Math.max(0, post0 + dt) : post0, hold);
      if (!plan) return;
      now = { pre: plan.pre, post: plan.post };
      setTrDrag({ id, ...now });
      // the two pictures it runs between: the first of the transition and the last
      const a = plan.prev, b = f.clip;
      const len = Math.max(MIN_CLIP / 2, a.duration + plan.ra - plan.la - plan.pre);
      const skip = plan.lb - plan.rb + plan.post;
      setTrimView({
        left: { clip: { ...a, duration: len }, edge: 'last', label: '전환 시작 (앞 영상)' },
        right: { clip: { ...b, in: b.mediaId || b.compound ? b.in + skip * b.speed : b.in, duration: Math.max(MIN_CLIP, b.duration - skip) }, edge: 'first', label: '전환 끝 (뒤 영상)' },
        note: `앞 영상 끝 ${plan.pre.toFixed(2)}초 + 뒤 영상 처음 ${plan.post.toFixed(2)}초`,
      });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setTrDrag(null);
      setTrimView(null);
      if (now) setTransitionSpan(id, now.pre, now.post, hold);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  /** roll: moves the cut between two neighbouring main clips; the total length (and captions) stay put */
  const rollEdit = (e: React.PointerEvent, leftId: string, rightId: string) => {
    const s0 = useStore.getState();
    const p0 = s0.project!;
    const L0 = findClip(p0, leftId)!.clip, R0 = findClip(p0, rightId)!.clip;
    const lo = -(L0.duration - MIN_CLIP), hiR = R0.duration - MIN_CLIP;
    const maxL = maxDuration(p0, L0) - L0.duration;
    const loR = R0.mediaId || R0.compound ? -R0.in / R0.speed : -Infinity;
    const dMin = Math.max(lo, loR), dMax = Math.min(hiR, maxL);
    const x0 = e.clientX;
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientX - x0) < 3) return;
      if (!moved) { checkpoint(); moved = true; }
      let d = Math.max(dMin, Math.min(dMax, (ev.clientX - x0) / zoom));
      if (snapOn) { const sn = snap(L0.start + L0.duration + d, snapPoints(p0, null, s0.time).filter((x) => Math.abs(x - (L0.start + L0.duration)) > 1e-3), SNAP_PX / zoom); d = Math.max(dMin, Math.min(dMax, sn - L0.start - L0.duration)); }
      update((p) => {
        const L = findClip(p, leftId)?.clip, R = findClip(p, rightId)?.clip;
        if (!L || !R) return;
        L.duration = L0.duration + d;
        R.start = R0.start + d;
        R.duration = R0.duration - d;
        if (R.mediaId || R.compound) { shiftVolumeKeys(R, d - (R.in - R0.in) / R.speed); R.in = R0.in + d * R.speed; }
      }, false);
      showTrim(leftId, 'right', undefined, rightId, d);
      setSnapLine(L0.start + L0.duration + d);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setSnapLine(null);
      setTrimView(null);
      if (moved) { const b = useStore.getState().project!; update((p) => followMain(b, p), false); }
      if (moved) useStore.getState().showToast('롤 편집: 두 클립 사이 컷을 옮겼어요');
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  /** slip: shows an earlier/later part of the clip's video without moving or resizing it */
  const slipClip = (e: React.PointerEvent, id: string) => {
    const p0 = useStore.getState().project!;
    const c0 = findClip(p0, id)!.clip;
    const m = p0.media.find((x) => x.id === c0.mediaId);
    const total = c0.compound ? p0.compounds?.[c0.compound.ref]?.length ?? 0 : m?.duration ?? 0;
    const maxIn = Math.max(0, total - c0.duration * c0.speed);
    const x0 = e.clientX;
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientX - x0) < 3) return;
      if (!moved) { checkpoint(); moved = true; }
      const v = Math.max(0, Math.min(maxIn, c0.in - ((ev.clientX - x0) / zoom) * c0.speed));
      update((p) => { const c = findClip(p, id)?.clip; if (c) { shiftVolumeKeys(c, (v - c.in) / c.speed); c.in = v; } }, false);
      const c = findClip(useStore.getState().project!, id)?.clip;
      const d = (v - c0.in) / c0.speed;
      if (c && p0.tracks.find((t) => t.clips.some((x) => x.id === id))?.kind !== 'audio') setTrimView({ left: { clip: c, edge: 'first', label: '첫 장면' }, right: { clip: c, edge: 'last', label: '마지막 장면' }, note: `${d > 0 ? '+' : ''}${Math.round(d * p0.fps)}프레임 (${d > 0 ? '+' : ''}${d.toFixed(2)}초)` });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setTrimView(null);
      if (moved) { const b = useStore.getState().project!; update((p) => followMain(b, p), false); }
      if (moved) useStore.getState().showToast('슬립: 클립 안의 보이는 부분을 옮겼어요');
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  /** moves several selected clips together (each stays on its own track) */
  const moveGroup = (e: React.PointerEvent, leadId: string, others: string[]) => {
    const x0 = e.clientX, y0 = e.clientY;
    const p0 = useStore.getState().project!;
    const ids = [leadId, ...others];
    const starts = new Map(ids.map((id) => [id, findClip(p0, id)?.clip.start ?? 0]));
    const minStart = Math.min(...starts.values());
    let moved = false;
    // clips of one row can be taken to another row (or a new one) together
    const from = findClip(p0, leadId)!.track;
    const rowMove = !from.locked && ids.every((id) => findClip(p0, id)?.track === from);
    const picture = from.kind !== 'audio';
    const clips = from.clips.filter((c) => ids.includes(c.id));
    const alone = clips.length === from.clips.length;
    let row: string | 'new' | null = null;
    let above: string | null = null;
    let stayTop = false;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientX - x0) < 3 && !(rowMove && Math.abs(ev.clientY - y0) >= 4)) return;
      if (!moved) { checkpoint(); moved = true; }
      const side = Math.max(-minStart, (ev.clientX - x0) / zoom);
      const straight = Math.abs(ev.clientX - x0) < SNAP_PX;
      if (rowMove && picture) {
        const d = dropFor(ev.clientY, from, clips, alone, (c) => starts.get(c.id)! + (straight ? 0 : side));
        above = 'above' in d ? d.above : null;
        stayTop = 'stay' in d && d.stay === 'top';
        row = 'row' in d && d.row !== from.id ? d.row : null;
        setDropRow(row);
        setNewRow((o) => (above === null ? null : o?.above === above ? o : { above, ids }));
      } else if (rowMove) {
        const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-track],[data-newtrack]') as HTMLElement | null;
        const t = p0.tracks.find((x) => x.id === el?.dataset.track);
        const last = scrollRef.current!.querySelector('.new-row')!.getBoundingClientRect();
        row = el?.dataset.newtrack === 'audio' || ev.clientY > last.top ? 'new' : t && t !== from && t.kind === 'audio' && !t.locked ? t.id : null;
        setDropRow(row);
      }
      const dt = (row || above) && straight ? 0 : side;
      update((p) => { for (const id of ids) { const f = findClip(p, id); if (f && !f.track.locked) f.clip.start = starts.get(id)! + dt; } }, false);
    };
    const edge = edgeScroller(y0, move);
    const onMove = (ev: PointerEvent) => { move(ev); if (moved) edge.at(ev); };
    const up = () => {
      edge.stop();
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', up);
      setDropRow(null);
      setNewRow(null);
      if (!moved) { select(leadId); return; }
      if (stayTop) useStore.getState().showToast('이미 맨 위 줄에 따로 있어요');
      if (picture && (row || above)) {
        const before = useStore.getState().past.at(-1);
        update((p) => {
          const src = p.tracks.find((t) => t.id === from.id)!;
          const main = p.tracks.find((t) => t.kind === 'video');
          const taken = src.clips.filter((c) => ids.includes(c.id));
          src.clips = src.clips.filter((c) => !ids.includes(c.id));
          if (src === main) closeGaps(main);
          const dst = p.tracks.find((t) => t.id === row);
          if (above) openRow(p, taken, src, above);
          else if (dst) {
            dst.clips.push(...taken);
            sortTrack(dst);
            if (dst === main) closeGaps(main);
            else for (const c of taken) resolveOverlaps(dst, c.id);
            cleanupTracks(p);
          }
          if (before) followMain(before, p, new Set(ids));
        }, false);
        return;
      }
      if (row) { update((p) => moveAudioClips(p, ids, from.id, row === 'new' ? null : row), false); return; }
      const before = useStore.getState().past.at(-1);
      if (tool === 'position' && before) { update((p) => positionPlace(before, p, ids.filter((id) => !findClip(p, id)?.track.locked), true), false); return; }
      update((p) => {
        const main = p.tracks.find((t) => t.kind === 'video');
        const touched = new Set(ids.map((id) => findClip(p, id)?.track).filter(Boolean));
        for (const t of touched) {
          sortTrack(t!);
          if (t === main) closeGaps(t!);
          else for (const id of ids) if (t!.clips.some((c) => c.id === id)) resolveOverlaps(t!, id);
        }
        if (before) followMain(before, p, new Set(ids));
      }, false);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', up);
  };

  /** empty-area press: a click moves the playhead, a drag draws a selection box */
  const onEmptyDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault(); // no text selection / native drag while drawing the box
    const content = scrollRef.current!.querySelector('.tl-content') as HTMLElement;
    const rect = () => content.getBoundingClientRect();
    const r0 = rect();
    const x0 = e.clientX - r0.left, y0 = e.clientY - r0.top;
    const additive = e.shiftKey || e.metaKey || e.ctrlKey;
    const before = additive ? useStore.getState().multi : [];
    let dragging = false;
    if (!additive) { select(null); useStore.getState().setRange(null); onScrub(e); }
    const move = (ev: PointerEvent) => {
      const r = rect();
      const x1 = ev.clientX - r.left, y1 = ev.clientY - r.top;
      if (!dragging && Math.hypot(x1 - x0, y1 - y0) < 6) return;
      if (!dragging) { dragging = true; setTime(timeAt(e.clientX)); }
      setMarquee({ x0, y0, x1, y1 });
      const L = Math.min(x0, x1), R = Math.max(x0, x1), T = Math.min(y0, y1), B = Math.max(y0, y1);
      const hit: string[] = [];
      // rows from the page, clips from the project: clips far off screen are not on the page
      const p = useStore.getState().project!;
      content.querySelectorAll<HTMLElement>('.tl-row[data-track]').forEach((el) => {
        const b = el.getBoundingClientRect();
        if (b.bottom - r.top <= T || b.top - r.top >= B) return;
        for (const c of p.tracks.find((t) => t.id === el.dataset.track)?.clips ?? []) {
          const cl = HEAD_W + c.start * zoom, cr = cl + Math.max(4, c.duration * zoom);
          if (cr > L && cl < R) hit.push(c.id);
        }
      });
      useStore.getState().setMulti([...new Set([...before, ...hit])]);
    };
    // near the edge the timeline scrolls on by itself, so the box can reach clips that are out of view (like Final Cut)
    let last: PointerEvent | null = null;
    let raf = 0;
    const edge = () => {
      raf = requestAnimationFrame(edge);
      const el = scrollRef.current;
      if (!el || !last || !dragging) return;
      const b = el.getBoundingClientRect();
      const Z = 40;
      const sp = (d: number) => Math.min(30, Math.max(2, d * 0.6));
      let dx = 0, dy = 0;
      if (last.clientX > b.right - Z) dx = sp(last.clientX - (b.right - Z));
      else if (last.clientX < b.left + HEAD_W + Z) dx = -sp(b.left + HEAD_W + Z - last.clientX);
      if (last.clientY > b.bottom - Z) dy = sp(last.clientY - (b.bottom - Z));
      else if (last.clientY < b.top + RULER_H + Z && el.scrollTop > 0) dy = -sp(b.top + RULER_H + Z - last.clientY);
      const sl = el.scrollLeft, st = el.scrollTop;
      if (dx) el.scrollLeft = sl + dx;
      if (dy) el.scrollTop = st + dy;
      if (el.scrollLeft !== sl || el.scrollTop !== st) move(last);
    };
    raf = requestAnimationFrame(edge);
    const track = (ev: PointerEvent) => { last = ev; move(ev); };
    const up = () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', track);
      window.removeEventListener('pointerup', up);
      setMarquee(null);
    };
    window.addEventListener('pointermove', track);
    window.addEventListener('pointerup', up);
  };

  /** the clip after the cut nearest to t on a track */
  const cutNear = (track: Track | null, t: number) => (track && track.kind !== 'audio'
    ? track.clips.filter((c) => !c.gap && (c.mediaId || c.compound || c.fill) && prevAdjacent(track, c, project.fps)).sort((a, b) => Math.abs(a.start - t) - Math.abs(b.start - t))[0] : undefined);
  const onRowDrop = async (e: React.DragEvent, track: Track | null, overlay = false) => {
    e.preventDefault();
    setDropRow(null);
    const t = timeAt(e.clientX);
    const trId = e.dataTransfer.getData('application/x-moa-transition');
    if (trId) {
      setSnapLine(null);
      const c = cutNear(track, t);
      if (!c) return useStore.getState().showToast('영상과 영상이 붙어 있는 곳에 놓아 주세요');
      selectTransition(c.id);
      return applyTransition(trId);
    }
    // a clip effect or a saved text look dropped on a clip
    const fxId = e.dataTransfer.getData('application/x-moa-clipfx');
    const styleId = e.dataTransfer.getData('application/x-moa-textstyle');
    if (fxId || styleId) {
      const hit = track?.clips.find((c) => t >= c.start && t < c.start + c.duration);
      if (!hit) return useStore.getState().showToast('클립 위에 놓아 주세요');
      if (fxId) applyClipFx(fxId, [hit.id]);
      else if (hit.text) applyTextStyle(styleId, [hit.id]);
      else useStore.getState().showToast('글자 스타일은 글자·자막 클립 위에 놓아 주세요');
      useStore.getState().select(hit.id);
      return;
    }
    const fill = e.dataTransfer.getData('application/x-moa-fill');
    if (fill) return addFill(fill, t, track && track.kind !== 'audio' ? track.id : undefined, overlay);
    const ids = e.dataTransfer.getData('application/x-moa-media').split(',').filter(Boolean);
    let list: Media[] = [];
    if (ids.length) list = useStore.getState().project!.media.filter((m) => ids.includes(m.id));
    else if (e.dataTransfer.files.length) {
      const paths = [...e.dataTransfer.files].map((f) => window.moa.pathForFile(f)).filter(Boolean);
      list = await importMedia(paths);
      useStore.getState().setMediaSel([]); // they are in the timeline already
    }
    if (list.length) addAllToTimeline(list, t, track, overlay);
  };

  /** ⌘ (or a pinch) + scroll: longer / shorter in time. ⌥ + scroll: taller / lower clips, waves and pictures */
  const onWheel = (e: WheelEvent) => {
    const el = scrollRef.current!;
    if (e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      const d = e.deltaY || e.deltaX;
      const next = Math.min(MAX_CLIP_SCALE, Math.max(MIN_CLIP_SCALE, clipScale() * Math.exp(-Math.max(-60, Math.min(60, d)) * 0.0025)));
      // the row under the mouse stays under it
      const rowEl = (e.target as HTMLElement).closest?.('.tl-row') as HTMLElement | null;
      const r0 = rowEl?.getBoundingClientRect();
      const part = r0 ? (e.clientY - r0.top) / r0.height : 0;
      setClipScale(next);
      if (rowEl) requestAnimationFrame(() => { const r1 = rowEl.getBoundingClientRect(); el.scrollTop += r1.top + part * r1.height - e.clientY; });
      return;
    }
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    const t = timeAt(e.clientX);
    const nz = Math.min(600, Math.max(4, zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
    setZoom(nz);
    requestAnimationFrame(() => { el.scrollLeft = t * nz - (e.clientX - el.getBoundingClientRect().left - HEAD_W); });
  };
  // added by hand: React's own wheel events can't stop the timeline from scrolling at the same time
  const wheelRef = useRef(onWheel);
  wheelRef.current = onWheel;
  useEffect(() => {
    const el = scrollRef.current!;
    const on = (e: WheelEvent) => wheelRef.current(e);
    el.addEventListener('wheel', on, { passive: false });
    return () => el.removeEventListener('wheel', on);
  }, []);

  const sel = findClip(project, selectedId);
  const selMedia = sel?.clip.mediaId ? project.media.find((m) => m.id === sel.clip.mediaId) : undefined;
  const menuItems = (clipId: string | null): MenuEntry[] => {
    const st = useStore.getState();
    const canPaste = !!st.clipboard?.length;
    if (!clipId) return [
      { label: '붙여넣기', hint: '⌘V', onClick: paste, disabled: !canPaste },
      { label: '여기에 빈 화면 넣기', hint: '⌥W', onClick: () => addFill(EMPTY) },
      { label: '모두 선택', hint: '⌘A', onClick: () => st.setMulti(st.project!.tracks.flatMap((t) => t.clips.map((c) => c.id))) },
      '-',
      { label: '지금 화면을 사진으로 저장', onClick: saveFrameAsPhoto },
      { label: '지금 화면을 커버로 쓰기', onClick: setCoverFromFrame },
      '-',
      { label: '마커 넣기', hint: 'M', onClick: addMarkerAtPlayhead },
      { label: '박자마다 자르기', onClick: cutAtBeats, disabled: !st.project!.markers?.length },
      { label: '클립 길이를 박자에 맞추기', onClick: fitClipsToBeats, disabled: !st.project!.markers?.length },
      { label: '마커·박자 모두 지우기', onClick: () => clearMarkers('all'), disabled: !st.project!.markers?.length },
    ];
    const f = findClip(st.project!, clipId);
    if (!f) return [];
    const many = selectedIds().length > 1;
    const m = st.project!.media.find((x) => x.id === f.clip.mediaId);
    const isVideo = m?.kind === 'video';
    return [
      ...(st.keySel?.clipId === clipId ? [{ label: '이 키프레임 지우기', hint: '⌫', onClick: () => { deletePickedKey(); }, danger: true }, '-' as const] : []),
      { label: '재생 위치에서 자르기', hint: '⌘B', onClick: splitAtPlayhead, disabled: many },
      { label: '복사', hint: '⌘C', onClick: copySelected },
      { label: '잘라내기', hint: '⌘X', onClick: cutSelected },
      { label: '붙여넣기', hint: '⌘V', onClick: paste, disabled: !canPaste },
      { label: '복제', hint: '⌘D', onClick: duplicateSelected },
      { label: '재생 위치에 빈 화면 넣기', hint: '⌥W', onClick: () => addFill(EMPTY) },
      '-',
      { label: '설정 복사', onClick: copyAttributes, disabled: many },
      { label: '설정 붙여넣기…', hint: '⌘⇧V', onClick: openPasteAttributes, disabled: !st.attrSource },
      '-',
      { label: '클립 교체…', onClick: () => replaceClipMedia(clipId), disabled: many || !f.clip.mediaId },
      { label: '이 음악의 박자 찾기', onClick: () => findBeats(clipId), disabled: many || !(m?.hasAudio || m?.kind === 'audio') },
      { label: '소리 분리', onClick: () => detachAudio(clipId), disabled: many || !isVideo || !m?.hasAudio || f.clip.volume === 0 },
      { label: '거꾸로 재생', onClick: () => reverseClip(clipId), disabled: many || !isVideo },
      { label: '정지 화면 만들기', hint: '⌥F', onClick: () => freezeFrame(), disabled: many || !(isVideo || f.clip.compound) },
      { label: f.clip.disabled ? '클립 켜기' : '클립 끄기', hint: 'V', onClick: toggleDisabled },
      '-',
      { label: many ? `${selectedIds().length}개 클립 묶기` : '클립 묶기', hint: '⌥G', onClick: makeCompound },
      ...(f.clip.compound ? [
        { label: '묶음 열어서 고치기', onClick: () => openCompound(clipId, { at: timeAt(menu!.x) }) },
        { label: '묶음 풀기', hint: '⇧⌘G', onClick: () => breakApart() },
      ] : []),
      '-',
      { label: '지금 화면을 사진으로 저장', onClick: saveFrameAsPhoto },
      { label: '지금 화면을 커버로 쓰기', onClick: setCoverFromFrame },
      '-',
      { label: many ? `${selectedIds().length}개 삭제` : st.keySel ? '클립 삭제' : '삭제', hint: st.keySel ? undefined : '⌫', onClick: () => deleteSelected(), danger: true },
    ];
  };

  const toggleTrack = (id: string, key: 'muted' | 'hidden' | 'locked') =>
    update((p) => { const t = p.tracks.find((x) => x.id === id); if (t) t[key] = !t[key]; });

  return (
    <div className="timeline">
      <TimelineNav />
      <div className="tl-toolbar">
        <button className="icon-btn" title="실행 취소 (Ctrl+Z)" disabled={!past} onClick={undo}><Icon name="undo" /></button>
        <button className="icon-btn" title="다시 실행 (Ctrl+Shift+Z)" disabled={!future} onClick={redo}><Icon name="redo" /></button>
        <span className="sep" />
        <div className="tool-pick">
          <button className={tool === 'select' ? 'on' : ''} title="선택 도구 (A)" onClick={() => setTool('select')}>↖ 선택</button>
          <button className={tool === 'trim' ? 'on' : ''} title="트리밍 도구 (T): 두 클립 사이 컷을 끌면 롤 편집, 클립 가운데를 끌면 슬립 (보이는 부분만 바뀜)" onClick={() => setTool('trim')}>][ 트리밍</button>
          <button className={tool === 'position' ? 'on' : ''} title="위치 도구 (P): 다른 클립을 밀지 않고 원하는 자리에 놓아요. 원래 자리는 빈 공간으로 남아요" onClick={() => setTool('position')}><Icon name="position" size={14} /> 위치</button>
          <button className={tool === 'blade' ? 'on' : ''} title="자르기 도구 (B): 클립을 누른 곳에서 잘라요" onClick={() => setTool('blade')}><Icon name="blade" size={15} /> 자르기</button>
          <button className={tool === 'zoom' ? 'on' : ''} title="확대 도구 (Z), ⌥ 누르고 클릭하면 축소" onClick={() => setTool('zoom')}><Icon name="zoomIn" size={14} /></button>
          <button className={tool === 'hand' ? 'on' : ''} title="손 도구 (H)" onClick={() => setTool('hand')}>✋</button>
        </div>
        <span className="sep" />
        <button className="tool-btn" title="분할 (Ctrl/⌘ B)" onClick={splitAtPlayhead}><Icon name="split" /> 분할</button>
        <button className="tool-btn" title="삭제 (Delete)" disabled={!sel && !trSel} onClick={() => { if (!deletePickedKey()) deleteSelected(); }}><Icon name="trash" /> 삭제</button>
        <button className="tool-btn" title="복제 (Ctrl+D)" disabled={!sel} onClick={duplicateSelected}><Icon name="copy" /> 복제</button>
        <span className="sep" />
        <AutoEditButton />
        <AutoCutButton />
        <ShortsButton />
        {sel?.clip.compound && sel.track.kind === 'video' && <button className="tool-btn ctx" title="현재 화면 멈추기" onClick={() => freezeFrame()}><Icon name="freeze" /> 정지 화면</button>}
        {selMedia?.kind === 'video' && sel?.track.kind === 'video' && (
          <>
            <button className="tool-btn ctx" title="현재 화면 멈추기" onClick={() => freezeFrame()}><Icon name="freeze" /> 정지 화면</button>
            <button className="tool-btn ctx" title="거꾸로 재생" onClick={() => reverseClip(sel!.clip.id)}><Icon name="reverse" /> 거꾸로</button>
            {selMedia.hasAudio && <button className="tool-btn ctx" title="소리 분리" onClick={() => detachAudio(sel!.clip.id)}><Icon name="detach" /> 소리 분리</button>}
          </>
        )}
        <span className="grow" />
        <ClipLookButton />
        <button className={`icon-btn ${skimOn ? 'on' : ''}`} title="훑어보기 (S): 마우스를 클립 위로 움직이면 그 장면이 바로 보여요" onClick={() => useStore.getState().setSkimOn(!skimOn)}><Icon name="skim" /></button>
        <button className={`icon-btn ${snapOn ? 'on' : ''}`} title="자석 (N)" onClick={() => setSnapOn(!snapOn)}><Icon name="magnet" /></button>
        <button className="icon-btn" title="축소 (Ctrl/⌘ -)" onClick={() => setZoom(zoom / 1.4)}><Icon name="zoomOut" /></button>
        <input className="zoom" type="range" min={Math.log(4)} max={Math.log(600)} step={0.01} value={Math.log(zoom)} onChange={(e) => setZoom(Math.exp(+e.target.value))} />
        <button className="icon-btn" title="확대 (Ctrl/⌘ =)" onClick={() => setZoom(zoom * 1.4)}><Icon name="zoomIn" /></button>
        <button className="tool-btn" title="전체 보기 (Shift+Z)" onClick={() => setZoom(viewW / Math.max(5, duration + 2))}>맞춤</button>
      </div>
      <div
        className={`tl-scroll tool-${tool} ${altDown ? 'alt-down' : ''}`}
        ref={scrollRef}
        onContextMenu={(e) => {
          e.preventDefault();
          if ((e.target as HTMLElement).closest('.track-head,.ruler')) return;
          const el = (e.target as HTMLElement).closest('[data-clip]') as HTMLElement | null;
          const id = el?.dataset.clip ?? null;
          if (id && !useStore.getState().multi.includes(id)) select(id);
          const mark = (e.target as HTMLElement).closest('[data-key]') as HTMLElement | null;
          const kc = mark && findClip(useStore.getState().project!, id)?.clip;
          const keyProps: KeyProp[] = mark?.classList.contains('vol-key') ? ['volume'] : MOTION;
          if (kc) { select(kc.id); goToKey(kc, +mark!.dataset.key!, keyProps); }
          if (!id) setTime(timeAt(e.clientX));
          setMenu({ x: e.clientX, y: e.clientY, clipId: id });
        }}
        onPointerDown={(e) => {
          // a press anywhere that isn't a clip or a control starts a selection box (also below the last track)
          if ((e.target as HTMLElement).closest('.clip,.tr-btn,.tr-span,.ruler,button,input,.ctx-menu,.track-resize,.track-name,.track-head.draggable')) return;
          onEmptyDown(e);
        }}
        onPointerMove={(e) => { mouseX.current = e.clientX; setBladeX(tool === 'blade' ? bladeTime(e.clientX) : null); skimTo(e.buttons || menu ? null : e.clientX); }}
        onPointerLeave={() => { mouseX.current = skimHold.current = null; setBladeX(null); skimTo(null); }}
        onScroll={() => { if (skimX.current !== null) skimTo(skimX.current); }}
        onPointerDownCapture={(e) => {
          if (tool === 'hand' && !(e.target as HTMLElement).closest('.track-head,.ruler')) { e.stopPropagation(); panFrom(e); }
          else if (tool === 'zoom' && !(e.target as HTMLElement).closest('.track-head,.ruler')) { e.stopPropagation(); zoomAt(e.clientX, e.altKey); }
        }}
      >
        <div className="tl-content" style={{ width: contentW + HEAD_W, height: totalH }}>
          <Ruler
            zoom={zoom} width={contentW} view={view} onScrub={onScrub} markers={project.markers}
            onDragOver={(e) => { e.preventDefault(); setDropRow('above'); }} onDragLeave={() => setDropRow(null)} onDrop={(e) => onRowDrop(e, null, true)}
          />
          <div
            className={`tl-row spacer-row ${dropRow === 'above' ? 'drop' : ''}`}
            style={{ height: spacerH }}
            data-newtrack="visual"
            onDragOver={(e) => { e.preventDefault(); setDropRow('above'); }}
            onDragLeave={() => setDropRow(null)}
            onDrop={(e) => onRowDrop(e, null, true)}
          >
            <div className="track-head" style={{ width: HEAD_W }} />
            {dropRow === 'above' && <div className="row-hint" style={{ left: HEAD_W + 12, top: 'auto', bottom: 4, transform: 'none' }}>여기에 놓으면 맨 위에 새 트랙이 생겨요 (메인 영상 위에 겹쳐요)</div>}
          </div>
          {rows.map((track) => (
            <div
              key={track.id}
              className={`tl-row row-${track.kind} ${track === mainTrack ? "main-row" : ""} ${dropRow === track.id ? 'drop' : ''} ${trackDrag?.id === track.id ? 'track-dragging' : ''} ${trackDrag?.over === track.id ? 'track-over' : ''} ${track.hidden ? 'hidden-track' : ''} ${newRow && track.clips.some((c) => newRow.ids.includes(c.id)) ? 'lifting' : ''}`}
              style={{ height: rowH(track), marginTop: 4, marginBottom: 4 }}
              data-track={track.id}
              onDragOver={(e) => {
                e.preventDefault();
                setDropRow(track.id);
                // a transition goes to the nearest cut: show which one
                if (e.dataTransfer.types.includes('application/x-moa-transition')) setSnapLine(cutNear(track, timeAt(e.clientX))?.start ?? null);
              }}
              onDragLeave={() => { setDropRow(null); setSnapLine(null); }}
              onDrop={(e) => onRowDrop(e, track)}
            >
              <div className={`track-head ${track !== mainTrack ? 'draggable' : ''}`} style={{ width: HEAD_W }} onPointerDown={(e) => onHeadDown(e, track)}>
                {renaming === track.id ? (
                  <input
                    className="track-rename"
                    autoFocus
                    defaultValue={trackLabel(track, track === mainTrack, project)}
                    onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setRenaming(null); e.stopPropagation(); }}
                    onBlur={(e) => {
                      const v = e.target.value.trim();
                      setRenaming(null);
                      update((p) => { const t = p.tracks.find((x) => x.id === track.id); if (t) t.label = v || undefined; });
                    }}
                  />
                ) : (
                  <span className="track-name" title={(track === mainTrack ? '메인 트랙' : '이름을 위아래로 끌면 트랙 순서가 바뀌어요') + ' · 두 번 눌러 이름 바꾸기'} onDoubleClick={() => setRenaming(track.id)}>
                    {track !== mainTrack && <span className="grip">⠿</span>}{trackLabel(track, track === mainTrack, project)}
                  </span>
                )}
                <span className="track-tools">
                  {(track.kind === 'video' || track.kind === 'audio' || track.clips.some((c) => c.mediaId)) && (
                    <button className="mini" title={track.muted ? '소리 켜기' : '음소거'} onClick={() => toggleTrack(track.id, 'muted')}><Icon name={track.muted ? 'mute' : 'volume'} size={13} /></button>
                  )}
                  {track.kind !== 'audio' && (
                    <button className="mini" title={track.hidden ? '보이기' : '숨기기'} onClick={() => toggleTrack(track.id, 'hidden')}><Icon name={track.hidden ? 'eyeOff' : 'eye'} size={13} /></button>
                  )}
                  <button className="mini" title={track.locked ? '잠금 해제' : '잠그기'} onClick={() => toggleTrack(track.id, 'locked')}><Icon name={track.locked ? 'lock' : 'unlock'} size={13} /></button>
                </span>
                <span className="track-resize" title="끌어서 트랙 높이 조절 (두 번 누르면 원래대로)" onPointerDown={(e) => onResizeDown(e, track)} onDoubleClick={() => update((p) => { const t = p.tracks.find((x) => x.id === track.id); if (t) t.height = undefined; })} />
              </div>
              {track.clips.filter(onScreen).map((c) => (
                <ClipView key={c.id} look={look} names={names} rh={rowH(track)} clip={c} track={track} project={project} zoom={zoom} view={view} selected={c.id === selectedId || multi.includes(c.id)} onOpen={(e) => openCompound(c.id, { at: timeAt(e.clientX) })} onPointerDown={(e, mode) => onClipDown(e, c, track, mode)} />
              ))}
              {track.kind === 'video' &&
                track.clips.filter(onScreen).map((c) =>
                  prevAdjacent(track, c, project.fps) ? (
                    <button
                      key={'tr' + c.id}
                      className={`tr-btn ${c.transition ? 'has' : ''}`}
                      style={{ left: HEAD_W + c.start * zoom }}
                      title={c.transition ? '전환 바꾸기' : '전환 넣기'}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={() => { selectTransition(c.id); setLeftTab('transition'); }}
                    >
                      <Icon name="transition" size={9} />
                    </button>
                  ) : null,
                )}
              {track.kind !== 'audio' && transitionSpans(track, project.fps).filter((x) => onScreen(x.clip) || onScreen(x.prev)).map((x) => {
                const d = trDrag?.id === x.clip.id ? trDrag : null;
                const pre = d?.pre ?? x.pre, post = d?.post ?? x.post;
                return (
                  <div
                    key={'span' + x.clip.id}
                    className={`tr-span ${trSel === x.clip.id ? 'selected' : ''} ${track.locked ? 'locked' : ''}`}
                    style={{ left: HEAD_W + (x.clip.start - pre) * zoom, width: Math.max(2, (pre + post) * zoom) }}
                  >
                    <span
                      className="tr-hit" title="화면 전환: 누르면 길이와 색상을 바꿀 수 있어요. 양 끝을 끌면 구간이 바뀌고, ⌫를 누르면 전환만 지워져요"
                      onPointerDown={(e) => { e.stopPropagation(); (document.activeElement as HTMLElement | null)?.blur?.(); if (e.button === 0) { selectTransition(x.clip.id); setLeftTab('transition'); } }}
                    />
                    <span className="tr-end l" onPointerDown={(e) => dragTransition(e, x.clip.id, 'pre')} />
                    <span className="tr-end r" onPointerDown={(e) => dragTransition(e, x.clip.id, 'post')} />
                    {d && <em>{(pre + post).toFixed(2)}초</em>}
                  </div>
                );
              })}
              {track.kind === 'video' && track.clips.length === 0 && (
                <div className="row-hint" style={{ left: HEAD_W + 12 }}>메인 트랙: 사진이나 영상을 여기로 끌어오세요</div>
              )}
            </div>
          ))}
          <div
            className={`tl-row new-row ${dropRow === 'new' ? 'drop' : ''}`}
            style={{ height: 40 }}
            data-newtrack="audio"
            onDragOver={(e) => { e.preventDefault(); setDropRow('new'); }}
            onDragLeave={() => setDropRow(null)}
            onDrop={(e) => onRowDrop(e, null)}
          >
            <div className="track-head" style={{ width: HEAD_W }} />
            <div className="row-hint" style={{ left: HEAD_W + 12 }}>여기에 놓으면 새 트랙이 생겨요</div>
          </div>
          <RangeBox zoom={zoom} height={totalH} />
          <Playhead zoom={zoom} height={totalH} />
          <Skimmer zoom={zoom} height={totalH} />
          {menu && <ContextMenu x={menu.x} y={menu.y} items={menuItems(menu.clipId)} onClose={() => setMenu(null)} />}
          {marquee && (
            <div className="marquee" style={{ left: Math.min(marquee.x0, marquee.x1), top: Math.min(marquee.y0, marquee.y1), width: Math.abs(marquee.x1 - marquee.x0), height: Math.abs(marquee.y1 - marquee.y0) }} />
          )}
          {cursorKick && <div className="cursor-kick" style={{ height: totalH }} />}
          {trackDrag && trackDrag.dy !== 0 && (
            <div className="track-ghost" style={{ left: trackDrag.x, top: trackDrag.y, width: trackDrag.w, height: trackDrag.h }}>
              <span>{trackLabel(project.tracks.find((t) => t.id === trackDrag.id)!, false, project)}</span>
            </div>
          )}
          {newRow && (() => {
            const i = rows.findIndex((t) => t.id === newRow.above);
            if (i < 0) return null;
            const gap = RULER_H + spacerH + rows.slice(0, i).reduce((s, t) => s + rowH(t) + 8, 0);
            const h = i ? 22 : 28;
            return (
              <div className="new-row-mark" data-above={newRow.above} style={{ top: i ? gap - h / 2 : gap - h - 2, height: h }}>
                <i style={i ? { top: h / 2 - 1 } : { bottom: -2 }} />
                <b style={{ width: HEAD_W - 10 }}>＋ 새 줄</b>
                {newRow.ids.map((id) => findClip(project, id)?.clip).map((c) => c && <em key={c.id} style={{ left: HEAD_W + c.start * zoom, width: Math.max(4, c.duration * zoom) }} />)}
              </div>
            );
          })()}
          {snapLine !== null && <div className="snap-line" style={{ left: HEAD_W + snapLine * zoom, height: totalH }} />}
          {bladeX !== null && <div className="blade-line" style={{ left: HEAD_W + bladeX * zoom, height: totalH }} />}
        </div>
      </div>
    </div>
  );
}
