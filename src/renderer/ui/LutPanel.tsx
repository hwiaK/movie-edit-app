// "내 LUT" in the filter tab: the user's .cube files as tiles that show the selected clip in each LUT's colours.
import React, { useEffect, useRef, useState } from 'react';
import { useStore } from '../model/store';
import { Clip, Project } from '../model/types';
import { findClip, mediaOf } from '../model/ops';
import { applyLutFilter } from '../lib/actions';
import { addLuts, LutMeta, peekTable, refreshLuts, removeLut, useLuts } from '../lib/luts';
import { gradeWith } from '../render/lut';
import { Icon } from './icons';

/** the LUT a clip wears now, also one put in by an older version (a recoloured copy of the video) */
export const lutOf = (c: Clip | undefined) => c?.filter.lut ?? c?.lut;

/** small pictures already made, by LUT and source picture */
const made = new Map<string, ImageBitmap>();
let queue: Promise<unknown> = Promise.resolve();

/** a colourful stand-in while there is no picture in the project yet */
let sample = '';
function samplePicture() {
  if (sample) return sample;
  const c = document.createElement('canvas');
  c.width = 156; c.height = 120;
  const x = c.getContext('2d')!;
  const sky = x.createLinearGradient(0, 0, 0, 80);
  sky.addColorStop(0, '#5b8fc9'); sky.addColorStop(1, '#f0c9a0');
  x.fillStyle = sky; x.fillRect(0, 0, 156, 80);
  x.fillStyle = '#4d7a4a'; x.fillRect(0, 76, 156, 44);
  x.fillStyle = '#d9a184'; x.beginPath(); x.arc(78, 62, 24, 0, 7); x.fill();
  x.fillStyle = '#b8433f'; x.fillRect(50, 88, 56, 32);
  return (sample = c.toDataURL());
}

function picOf(p: Project | null, c: Clip | undefined): string {
  return (p && c && mediaOf(p, c)?.thumb) || p?.media.find((m) => m.thumb && m.kind !== 'audio')?.thumb || samplePicture();
}

function LutPicture({ id, pic }: { id: string; pic: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = ref.current!;
    let gone = false;
    const key = id + '|' + pic;
    const show = (b: ImageBitmap) => {
      if (gone) return;
      el.width = b.width; el.height = b.height;
      el.getContext('2d')!.drawImage(b, 0, 0);
    };
    // only the tiles in sight are drawn
    const io = new IntersectionObserver((seen) => {
      if (!seen.some((s) => s.isIntersecting)) return;
      io.disconnect();
      queue = queue.then(async () => {
        if (gone) return;
        const hit = made.get(key);
        if (hit) return show(hit);
        const t = await peekTable(id);
        if (!t) return;
        const img = new Image();
        img.src = pic;
        await img.decode();
        const g = gradeWith({ img, w: img.naturalWidth, h: img.naturalHeight }, t, 1);
        const b = await createImageBitmap(g.img as OffscreenCanvas, 0, 0, g.w, g.h);
        made.set(key, b);
        if (made.size > 400) { const [k, old] = made.entries().next().value!; made.delete(k); old.close(); }
        show(b);
      }).catch((e) => console.error(e));
    });
    io.observe(el);
    return () => { gone = true; io.disconnect(); };
  }, [id, pic]);
  return <canvas ref={ref} className="filter-swatch lut-pic" />;
}

export function LutSection() {
  const project = useStore((s) => s.project);
  const selectedId = useStore((s) => s.selectedId);
  const { list, ready } = useLuts();
  const [over, setOver] = useState(false);
  useEffect(() => { refreshLuts(); }, []);
  const clip = project ? findClip(project, selectedId)?.clip : undefined;
  const now = lutOf(clip);
  const pic = picOf(project, clip);

  const add = async (paths?: string[]) => {
    const added = await addLuts(paths);
    if (added.length === 1 && clip) applyLutFilter(added[0]);
  };
  const drop = (e: React.DragEvent) => {
    if (!e.dataTransfer.files.length) return;
    e.preventDefault();
    e.stopPropagation();
    setOver(false);
    const paths = [...e.dataTransfer.files].map((f) => window.moa.pathForFile(f)).filter(Boolean);
    if (paths.length) add(paths);
  };
  const remove = async (l: LutMeta) => {
    if (confirm(`"${l.name}" LUT를 목록에서 뺄까요?\n이미 넣은 클립의 색은 그대로 남아요.`)) await removeLut(l.id);
  };
  return (
    <div
      className={`lut-section ${over ? 'over' : ''}`}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true); } }}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
    >
      <h4>내 LUT</h4>
      <button className="wide-btn lut-add" onClick={() => add()}><Icon name="plus" size={14} /> LUT 파일(.cube) 가져오기</button>
      {ready && !list.length && <p className="hint">가지고 있는 .cube 파일이나 LUT 폴더를 여기로 끌어와도 돼요. 한 번 넣으면 다음 프로젝트에서도 쓸 수 있어요.</p>}
      {!!list.length && (
        <>
          <div className="preset-grid lut-grid">
            <button className={`filter-item ${!now ? 'active' : ''}`} onClick={() => applyLutFilter(null)}>
              <span className="filter-swatch" style={{ background: '#444' }}>없음</span><small>LUT 없음</small>
            </button>
            {list.map((l) => (
              <button key={l.id} className={`filter-item ${now?.id === l.id ? 'active' : ''}`} title={l.name} onClick={() => applyLutFilter(l)} onContextMenu={(e) => { e.preventDefault(); remove(l); }}>
                <LutPicture id={l.id} pic={pic} />
                <small>{l.name}</small>
                <i className="lut-del" title="목록에서 빼기" onClick={(e) => { e.stopPropagation(); remove(l); }}>×</i>
              </button>
            ))}
          </div>
          <button className="wide-btn" disabled={!now} onClick={() => now && applyLutFilter(now, true)}>이 LUT를 모든 클립에 적용</button>
        </>
      )}
    </div>
  );
}
