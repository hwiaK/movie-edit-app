// While a cut is being trimmed the preview shows two pictures side by side, like Final Cut:
// the last frame before the cut and the first frame after it.
import React, { useEffect, useRef } from 'react';
import { useStore } from '../model/store';
import { flatten } from '../model/compound';
import { Clip, Project } from '../model/types';
import { renderFrame } from '../render/compositor';
import { onLutReady } from '../lib/luts';
import { PreviewSources } from '../render/previewSources';

export interface TrimSide { clip: Clip; /** which end of the clip to show */ edge: 'first' | 'last'; label: string }
export interface TrimViewState { left: TrimSide | null; right: TrimSide | null; note: string }

/** a tiny project holding only that clip, without its animations, to draw one exact frame of it */
function single(p: Project, side: TrimSide): { p: Project; t: number } {
  const clip: Clip = { ...side.clip, transition: undefined, animIn: undefined, animOut: undefined, disabled: false };
  const t = side.edge === 'first' ? clip.start + 1e-4 : Math.max(clip.start, clip.start + clip.duration - 0.9 / p.fps);
  return { p: { ...p, markers: [], background: '#000000', tracks: [{ id: 'trim', kind: 'video', name: '', clips: [clip], muted: true, hidden: false, locked: false }] }, t };
}

function Pane({ side, which }: { side: TrimSide | null; which: 'left' | 'right' }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const src = useRef<PreviewSources | null>(null);
  const cur = useRef(side);
  cur.current = side;
  const project = useStore((s) => s.project!);
  const draw = () => {
    const c = ref.current, s = cur.current, pr = useStore.getState().project;
    if (!c || !src.current || !pr) return;
    const ctx = c.getContext('2d')!;
    if (!s || s.clip.gap) { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, c.width, c.height); return; }
    const one = single(pr, s);
    src.current.sync(flatten(one.p), one.t, false, 1, { keep: null });
    renderFrame(ctx, one.p, one.t, src.current);
  };
  useEffect(() => {
    const ps = new PreviewSources();
    ps.onUpdate = () => requestAnimationFrame(draw);
    src.current = ps;
    draw();
    const offLut = onLutReady(ps.onUpdate);
    return () => { offLut(); src.current = null; ps.dispose(); };
  }, []);
  useEffect(draw);
  const k = Math.min(1, 640 / Math.max(project.width, project.height));
  return (
    <figure className={`trim-pane trim-pane-${which}`}>
      <canvas ref={ref} width={Math.round(project.width * k)} height={Math.round(project.height * k)} />
      <figcaption>{side?.label ?? '클립 없음'}</figcaption>
    </figure>
  );
}

export function TrimView() {
  const v = useStore((s) => s.trimView);
  if (!v) return null;
  return (
    <div className="trim-view">
      <div className="trim-panes">
        <Pane side={v.left} which="left" />
        <Pane side={v.right} which="right" />
      </div>
      <div className="trim-note">{v.note}</div>
    </div>
  );
}
