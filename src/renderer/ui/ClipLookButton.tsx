import React, { useEffect, useRef, useState } from 'react';
import { useStore } from '../model/store';
import { ClipLook, clipLook, clipNames, clipScale, MAX_CLIP_SCALE, MIN_CLIP_SCALE, setClipLook, setClipNames, setClipScale } from '../lib/prefs';

/** the clip appearance choices; redraws when one changes */
export function useClipLook() {
  const read = () => ({ look: clipLook(), scale: clipScale(), names: clipNames() });
  const [v, setV] = useState(read);
  useEffect(() => {
    const on = () => setV(read());
    window.addEventListener('moa-clip-look', on);
    return () => window.removeEventListener('moa-clip-look', on);
  }, []);
  return v;
}

/** share of the wave (from the bottom) in each choice; null = names only */
const LOOKS: { id: ClipLook; name: string; wave: number | null }[] = [
  { id: 'wave', name: '파형만', wave: 1 },
  { id: 'audio', name: '파형 크게', wave: 0.7 },
  { id: 'half', name: '반반', wave: 0.45 },
  { id: 'video', name: '영상 크게', wave: 0.2 },
  { id: 'pic', name: '영상만', wave: 0 },
  { id: 'name', name: '이름만 (가장 얇게)', wave: null },
];
const BARS = [0.5, 0.9, 0.6, 1, 0.45, 0.8, 0.55];

function LookIcon({ wave }: { wave: number | null }) {
  const h = (wave ?? 0) * 16;
  return (
    <svg width={28} height={22} viewBox="0 0 28 22">
      <rect x={2} y={2} width={24} height={18} rx={2} fill="none" stroke="currentColor" strokeWidth={1.6} />
      {wave === null ? <path d="M5 6h9" stroke="currentColor" strokeWidth={2} /> : <rect x={3} y={3} width={22} height={16 - h} fill="currentColor" opacity={0.45} />}
      {h > 0 && BARS.map((b, i) => <rect key={i} x={4.6 + i * 2.9} y={19 - b * h} width={1.5} height={b * h} fill="currentColor" />)}
    </svg>
  );
}

/** timeline toolbar: "클립 모양" like Final Cut's clip appearance window */
export function ClipLookButton() {
  const [open, setOpen] = useState(false);
  const { look, scale, names } = useClipLook();
  const zoom = useStore((s) => s.zoom);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener('pointerdown', off);
    return () => window.removeEventListener('pointerdown', off);
  }, [open]);
  const alt = window.moa.platform === 'darwin' ? '⌥(옵션)' : 'Alt';
  const cmd = window.moa.platform === 'darwin' ? '⌘(커맨드)' : 'Ctrl';
  return (
    <div className="look-box" ref={ref}>
      <button className={`tool-btn clip-look-btn ${open ? 'on' : ''}`} title="클립 모양: 클립 높이, 파형과 영상 미리보기의 크기" onClick={(e) => { e.currentTarget.blur(); setOpen(!open); }}>
        <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} style={{ verticalAlign: '-3px' }}><rect x={3} y={4} width={18} height={16} rx={2} /><path d="M3 12h18M7 18v-3M11 18v-4M15 18v-2M18 18v-4M8 4v8M16 4v8" /></svg> 클립 모양
      </button>
      {open && (
        <div className="look-pop">
          <label className="look-slide"><span>가로 길이</span>
            <input className="look-zoom" type="range" min={Math.log(4)} max={Math.log(600)} step={0.01} value={Math.log(zoom)} onChange={(e) => useStore.getState().setZoom(Math.exp(+e.target.value))} />
          </label>
          <div className="look-modes">
            {LOOKS.map((l) => <button key={l.id} data-look={l.id} className={look === l.id ? 'on' : ''} title={l.name} onClick={() => setClipLook(l.id)}><LookIcon wave={l.wave} /></button>)}
          </div>
          <label className="look-slide"><span>클립 높이</span>
            <input className="look-height" type="range" disabled={look === 'name'} min={Math.log(MIN_CLIP_SCALE)} max={Math.log(MAX_CLIP_SCALE)} step={0.01} value={Math.log(scale)} onChange={(e) => setClipScale(Math.exp(+e.target.value))} onDoubleClick={() => setClipScale(1)} />
          </label>
          <label className="check"><input type="checkbox" checked={names} onChange={(e) => setClipNames(e.target.checked)} /> 클립 이름 보기</label>
          <p className="hint">타임라인에서 {alt} 누르고 스크롤하면 클립 높이가, {cmd} 누르고 스크롤하면 가로 길이가 바뀌어요.</p>
        </div>
      )}
    </div>
  );
}
