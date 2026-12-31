import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flatten } from '../model/compound';
import { useStore } from '../model/store';
import type { Project } from '../model/types';
import { Box, renderFrame } from '../render/compositor';
import { ensureProjectFonts } from '../lib/fonts';
import { loadSegmenter, onSegmenterReady } from '../lib/segment';
import { PreviewSources } from '../render/previewSources';
import { ASPECTS, projectDuration } from '../model/defaults';
import { findClip } from '../model/ops';
import { fmtTime } from '../lib/util';
import { setAnimProp } from '../lib/actions';
import { Icon } from './icons';
import { TrimView } from './TrimView';
import { propValue } from '../render/compositor';

export const previewCanvasRef: { current: HTMLCanvasElement | null } = { current: null };
const previewSourcesRef: { current: PreviewSources | null } = { current: null };

/** drops and reloads every video/sound player of the preview (after heavy work that may have upset them) */
export function reloadPreviewMedia() {
  previewSourcesRef.current?.dispose();
  useStore.getState().setTime(useStore.getState().time);
}

/** resting exactly on the end of the video shows its last picture, not the empty moment after it (like Final Cut) */
function shownTime(p: Project, t: number) {
  const end = projectDuration(p);
  return end > 0 && Math.abs(t - end) < 1e-3 ? Math.max(0, end - 0.5 / p.fps) : t;
}

/** the current frame at full project resolution, as PNG bytes */
export async function captureFrame(): Promise<ArrayBuffer | null> {
  const s = useStore.getState();
  const src = previewSourcesRef.current;
  if (!s.project || !src) return null;
  await ensureProjectFonts(flatten(s.project));
  const c = new OffscreenCanvas(s.project.width, s.project.height);
  renderFrame(c.getContext('2d')!, s.project, shownTime(s.project, s.time), src);
  const blob = await c.convertToBlob({ type: 'image/png' });
  return blob.arrayBuffer();
}

/** the picture of one clip alone at time t (no titles or other layers), at full project resolution, as PNG bytes */
export async function captureClip(clipId: string, t: number, withBackground: boolean): Promise<ArrayBuffer | null> {
  const p = useStore.getState().project;
  const src = previewSourcesRef.current;
  const f = p && findClip(p, clipId);
  if (!p || !f || !src) return null;
  const clip = { ...f.clip, transition: undefined, animIn: undefined, animOut: undefined };
  const c = new OffscreenCanvas(p.width, p.height);
  renderFrame(c.getContext('2d')!, { ...p, background: withBackground ? p.background : 'transparent', tracks: [{ ...f.track, hidden: false, clips: [clip] }] }, t, src);
  return (await c.convertToBlob({ type: 'image/png' })).arrayBuffer();
}

// playback clock shared with the rest of the app
const clock = { base: 0, t0: 0, lastSet: -1 };

export function Preview() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [css, setCss] = useState({ w: 0, h: 0, k: 1 });
  /** centre guide lines while moving something (like Final Cut / CapCut) */
  const [guide, setGuide] = useState<{ v: boolean; h: boolean } | null>(null);
  /** grid lines over the picture, kept on this computer */
  const [grid, setGrid] = useState(() => localStorage.getItem('moa.previewGrid') === '1');
  const toggleGrid = () => setGrid((g) => { localStorage.setItem('moa.previewGrid', g ? '0' : '1'); return !g; });
  const project = useStore((s) => s.project!);
  const selectedId = useStore((s) => s.selectedId);
  const playing = useStore((s) => s.playing);
  const boxesRef = useRef(new Map<string, Box>());
  const srcRef = useRef<PreviewSources | null>(null);
  const drawRef = useRef<() => void>(() => {});

  // fit the canvas into the available area keeping the project's aspect ratio
  useLayoutEffect(() => {
    const el = wrapRef.current!;
    const fit = () => {
      const r = el.getBoundingClientRect();
      const aspect = project.width / project.height;
      let w = r.width - 24, h = w / aspect;
      if (h > r.height - 24) { h = r.height - 24; w = h * aspect; }
      w = Math.max(10, Math.floor(w)); h = Math.max(10, Math.floor(h));
      const dpr = window.devicePixelRatio || 1;
      const cw = Math.min(project.width, Math.round(w * dpr));
      const c = canvasRef.current!;
      c.width = cw;
      c.height = Math.round(cw / aspect);
      setCss({ w, h, k: w / c.width });
      drawRef.current();
    };
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    fit();
    return () => ro.disconnect();
  }, [project.width, project.height]);

  useEffect(() => {
    const src = new PreviewSources();
    srcRef.current = src;
    previewSourcesRef.current = src;
    (window as unknown as { __moaMediaEls: () => HTMLMediaElement[] }).__moaMediaEls = () => src.elements();
    (window as unknown as { __moaPreviewGain: () => number }).__moaPreviewGain = () => src.maxGain();
    previewCanvasRef.current = canvasRef.current;
    let pending = false;
    const draw = () => {
      const s = useStore.getState();
      const c = canvasRef.current;
      if (!s.project || !c) return;
      const ctx = c.getContext('2d')!;
      // skimming shows the moment under the mouse; the playhead stays where it is
      const skimming = !s.playing && s.skim !== null;
      const t = skimming ? s.skim! : s.playing ? s.time : shownTime(s.project, s.time);
      src.sync(flatten(s.project), t, s.playing, s.playRate, skimming ? { keep: s.time } : undefined);
      boxesRef.current.clear();
      renderFrame(ctx, s.project, t, src, { boxes: boxesRef.current });
      const b = s.selectedId ? boxesRef.current.get(s.selectedId) ?? null : null;
      setBox((old) => (old && b && old.cx === b.cx && old.cy === b.cy && old.w === b.w && old.h === b.h && old.rotation === b.rotation ? old : b));
    };
    const request = () => {
      if (pending) return;
      pending = true;
      requestAnimationFrame(() => { pending = false; draw(); });
    };
    drawRef.current = request;
    src.onUpdate = request;
    src.onMediaError = (m) => useStore.getState().showToast(`재생할 수 없는 파일: ${m.name}`);
    const unsub = useStore.subscribe((s, prev) => {
      if (s.playing && (s.playRate !== prev.playRate || (s.time !== prev.time && s.time !== clock.lastSet))) {
        // the user moved the playhead while playing
        clock.base = performance.now();
        clock.t0 = s.time;
      }
      if (s.project !== prev.project || s.time !== prev.time || s.skim !== prev.skim || s.selectedId !== prev.selectedId || s.playing !== prev.playing) request();
    });
    request();
    // web fonts load lazily: redraw once a font used by a text clip has arrived
    const onFonts = () => request();
    document.fonts?.addEventListener?.('loadingdone', onFonts);
    const s0 = useStore.getState();
    if (s0.project) ensureProjectFonts(flatten(s0.project)).then(request);
    // the person-segmentation model loads on demand; redraw once it is ready
    const offSeg = onSegmenterReady(request);
    const needSeg = (p: typeof s0.project) => !!p && p.tracks.some((t) => t.clips.some((c) => c.cutout));
    if (needSeg(s0.project)) loadSegmenter();
    const unsubSeg = useStore.subscribe((s, prev) => { if (s.project !== prev.project && needSeg(s.project)) loadSegmenter(); });
    return () => {
      document.fonts?.removeEventListener?.('loadingdone', onFonts);
      offSeg();
      unsubSeg();
      unsub();
      src.dispose();
    };
  }, []);

  // playback loop
  useEffect(() => {
    if (!playing) {
      srcRef.current?.pauseAll();
      return;
    }
    const s0 = useStore.getState();
    const dur = projectDuration(s0.project!);
    if (s0.time >= dur - 0.05 && s0.playUntil === null) s0.setTime(0);
    clock.base = performance.now();
    clock.t0 = useStore.getState().time;
    let raf = 0;
    const tick = () => {
      const s = useStore.getState();
      const t = clock.t0 + ((performance.now() - clock.base) / 1000) * s.playRate;
      const d = Math.min(projectDuration(s.project!), s.playUntil ?? Infinity);
      if (t >= d) {
        clock.lastSet = d;
        s.setTime(d);
        s.setPlaying(false);
        return;
      }
      clock.lastSet = t;
      s.setTime(t);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  // ---------- direct manipulation on the canvas ----------
  const toCanvas = (e: React.PointerEvent | PointerEvent) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / css.k, y: (e.clientY - r.top) / css.k };
  };

  const hitTest = (x: number, y: number) => {
    const entries = [...boxesRef.current.entries()].reverse(); // topmost first
    for (const [id, b] of entries) {
      const a = (-b.rotation * Math.PI) / 180;
      const dx = x - b.cx, dy = y - b.cy;
      const lx = dx * Math.cos(a) - dy * Math.sin(a), ly = dx * Math.sin(a) + dy * Math.cos(a);
      if (Math.abs(lx) <= b.w / 2 && Math.abs(ly) <= b.h / 2) return id;
    }
    return null;
  };

  const startDrag = (e: React.PointerEvent, mode: 'move' | 'scale' | 'rotate', b: Box | null = box) => {
    e.stopPropagation();
    e.preventDefault();
    const s = useStore.getState();
    const id = s.selectedId;
    const box = b;
    if (!id || !box) return;
    const f = findClip(s.project!, id);
    if (!f || f.track.locked) return;
    const c = f.clip;
    const lt = s.time - c.start;
    const W = canvasRef.current!.width, H = canvasRef.current!.height;
    const start = toCanvas(e);
    const x0 = propValue(c, 'x', lt), y0 = propValue(c, 'y', lt), sc0 = propValue(c, 'scale', lt), r0 = propValue(c, 'rotation', lt);
    const d0 = Math.hypot(start.x - box.cx, start.y - box.cy);
    const a0 = Math.atan2(start.y - box.cy, start.x - box.cx);
    s.checkpoint();
    const move = (ev: PointerEvent) => {
      const p = toCanvas(ev);
      if (mode === 'move') {
        let nx = x0 + (p.x - start.x) / W, ny = y0 + (p.y - start.y) / H;
        // snap to centre lines
        if (Math.abs(nx - 0.5) < 0.012) nx = 0.5;
        if (Math.abs(ny - 0.5) < 0.012) ny = 0.5;
        setGuide({ v: nx === 0.5, h: ny === 0.5 });
        setAnimProp(id, 'x', nx, false);
        setAnimProp(id, 'y', ny, false);
      } else if (mode === 'scale') {
        const d = Math.hypot(p.x - box.cx, p.y - box.cy);
        setAnimProp(id, 'scale', Math.max(0.05, Math.min(10, sc0 * (d / Math.max(1, d0)))), false);
      } else {
        const a = Math.atan2(p.y - box.cy, p.x - box.cx);
        let r = r0 + ((a - a0) * 180) / Math.PI;
        const snapTo = Math.round(r / 45) * 45;
        if (Math.abs(r - snapTo) < 3) r = snapTo;
        setAnimProp(id, 'rotation', Math.round(r * 10) / 10, false);
      }
    };
    if (mode === 'move') setGuide({ v: Math.abs(x0 - 0.5) < 1e-4, h: Math.abs(y0 - 0.5) < 1e-4 });
    const up = () => {
      setGuide(null);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const onCanvasDown = (e: React.PointerEvent) => {
    const p = toCanvas(e);
    const id = hitTest(p.x, p.y);
    useStore.getState().select(id);
    if (id) startDrag(e, 'move', boxesRef.current.get(id) ?? null);
  };

  const time = useStore((s) => s.time);
  const skim = useStore((s) => s.skim);
  const dur = projectDuration(project);
  const setPlaying = useStore((s) => s.setPlaying);
  const setTime = useStore((s) => s.setTime);

  return (
    <div className={`preview ${useStore((s) => s.viewerFull) ? 'viewer-full' : ''}`}>
      <div className="preview-stage" ref={wrapRef}>
        <TrimView />
        <div className="preview-canvas-wrap" style={{ width: css.w, height: css.h }}>
          <canvas ref={canvasRef} style={{ width: css.w, height: css.h }} onPointerDown={onCanvasDown} onDoubleClick={() => document.getElementById('text-content-input')?.focus()} />
          {grid && (
            <div className="pv-grid" aria-hidden>
              {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => <i key={'v' + i} className={`gv ${i === 5 ? 'mid' : ''}`} style={{ left: `${i * 10}%` }} />)}
              {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => <i key={'h' + i} className={`gh ${i === 5 ? 'mid' : ''}`} style={{ top: `${i * 10}%` }} />)}
              {[1, 2].map((i) => <i key={'tv' + i} className="gv third" style={{ left: `${(i * 100) / 3}%` }} />)}
              {[1, 2].map((i) => <i key={'th' + i} className="gh third" style={{ top: `${(i * 100) / 3}%` }} />)}
              {Array.from({ length: 21 }, (_, i) => <b key={'rx' + i} className="tick tx" style={{ left: `${i * 5}%` }} data-n={i % 2 === 0 ? i * 5 : undefined} />)}
              {Array.from({ length: 21 }, (_, i) => <b key={'ry' + i} className="tick ty" style={{ top: `${i * 5}%` }} data-n={i % 2 === 0 && i > 0 && i < 20 ? i * 5 : undefined} />)}
            </div>
          )}
          {guide && (
            <div className="pv-guides" aria-hidden>
              <i className={`gv ${guide.v ? 'on' : ''}`} style={{ left: '50%' }} />
              <i className={`gh ${guide.h ? 'on' : ''}`} style={{ top: '50%' }} />
            </div>
          )}
          {box && selectedId && (
            <div
              className="sel-box"
              style={{
                left: box.cx * css.k, top: box.cy * css.k, width: box.w * css.k, height: box.h * css.k,
                transform: `translate(-50%,-50%) rotate(${box.rotation}deg)`,
              }}
              onPointerDown={(e) => startDrag(e, 'move')}
              onDoubleClick={() => document.getElementById('text-content-input')?.focus()}
            >
              <span className="h h-tl" onPointerDown={(e) => startDrag(e, 'scale')} />
              <span className="h h-tr" onPointerDown={(e) => startDrag(e, 'scale')} />
              <span className="h h-bl" onPointerDown={(e) => startDrag(e, 'scale')} />
              <span className="h h-br" onPointerDown={(e) => startDrag(e, 'scale')} />
              <span className="h-rot" title="회전" onPointerDown={(e) => startDrag(e, 'rotate')}><Icon name="reverse" size={12} /></span>
            </div>
          )}
        </div>
      </div>
      <div className="transport">
        <span className={`tc ${skim !== null ? 'skimming' : ''}`}>{fmtTime(skim ?? time, project.fps, true)} <em>/ {fmtTime(dur, project.fps, true)}</em></span>
        <div className="transport-mid">
          <button className="icon-btn" title="이전 프레임 (←)" onClick={() => setTime(Math.max(0, time - 1 / project.fps))}><Icon name="prevFrame" /></button>
          <button className="play-btn" title="재생/정지 (Space)" onClick={() => setPlaying(!playing)}><Icon name={playing ? 'pause' : 'play'} size={20} /></button>
          <button className="icon-btn" title="다음 프레임 (→)" onClick={() => setTime(time + 1 / project.fps)}><Icon name="nextFrame" /></button>
        </div>
        <span className="tc-right">
          <button className={`icon-btn grid-btn ${grid ? 'on' : ''}`} title="눈금 보기 (격자·가운데선)" onClick={toggleGrid}>#</button>
          <label className="ratio-pick" title="화면 비율 (언제든 바꿀 수 있어요)">
            <Icon name="ratio" size={15} />
            <select
              value={ASPECTS.find((a) => Math.abs(a.w / a.h - project.width / project.height) < 0.01)?.id ?? 'custom'}
              onChange={(e) => {
                const a = ASPECTS.find((x) => x.id === e.target.value);
                if (a) useStore.getState().update((p) => { p.width = a.w; p.height = a.h; });
              }}
            >
              {ASPECTS.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
              {!ASPECTS.some((a) => Math.abs(a.w / a.h - project.width / project.height) < 0.01) && <option value="custom">{project.width}×{project.height}</option>}
            </select>
          </label>
        </span>
      </div>
    </div>
  );
}
