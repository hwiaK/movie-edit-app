// Colour field with a movable colour window: colour square, hue bar, hex code, eyedropper and saved colours.
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const SAVED_KEY = 'moa.savedColors';
const POS_KEY = 'moa.colorWinPos';
const loadSaved = (): string[] => { try { return JSON.parse(localStorage.getItem(SAVED_KEY) || '[]'); } catch { return []; } };
const DEFAULTS = ['#ffffff', '#000000', '#ff3b30', '#ff9500', '#ffcc00', '#34c759', '#00c7be', '#007aff', '#5856d6', '#ff2d55', '#a2845e', '#8e8e93'];

function hexToRgb(h: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(h.trim());
  const n = m ? parseInt(m[1], 16) : 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const rgbToHex = (r: number, g: number, b: number) => '#' + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [((h * 60) + 360) % 360, mx ? d / mx : 0, mx];
}
function hsvToHex(h: number, s: number, v: number) {
  const f = (n: number) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return rgbToHex(f(5) * 255, f(3) * 255, f(1) * 255);
}

export function ColorInput({ value, onChange, onStart, title }: { value: string; onChange: (v: string) => void; onStart?: () => void; title?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="color-swatch-btn" title={title ?? '색 고르기'} style={{ background: value }} onClick={() => { onStart?.(); setOpen(!open); }} />
      {open && <ColorWindow value={value} onChange={onChange} onClose={() => setOpen(false)} />}
    </>
  );
}

function ColorWindow({ value, onChange, onClose }: { value: string; onChange: (v: string) => void; onClose: () => void }) {
  const [hsv, setHsv] = useState(() => rgbToHsv(...hexToRgb(value)));
  const [hex, setHex] = useState(value);
  const [saved, setSaved] = useState<string[]>(loadSaved);
  const [pos, setPos] = useState<{ x: number; y: number }>(() => {
    try { const p = JSON.parse(localStorage.getItem(POS_KEY) || ''); if (p && p.x >= 0 && p.y >= 0 && p.x < window.innerWidth - 80 && p.y < window.innerHeight - 60) return p; } catch { /* default */ }
    return { x: Math.max(10, window.innerWidth - 600), y: 120 };
  });
  // follow outside changes (e.g. undo) when they differ from what we show
  useEffect(() => { if (value.toLowerCase() !== hex.toLowerCase()) { setHex(value); setHsv(rgbToHsv(...hexToRgb(value))); } }, [value]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);
  const apply = (h: number, s: number, v: number) => { setHsv([h, s, v]); const x = hsvToHex(h, s, v); setHex(x); onChange(x); };
  const setFromHex = (x: string) => { if (/^#[0-9a-f]{6}$/i.test(x)) { setHsv(rgbToHsv(...hexToRgb(x))); setHex(x); onChange(x); } };
  const drag = (e: React.PointerEvent, fn: (fx: number, fy: number) => void) => {
    const el = e.currentTarget as HTMLElement;
    const r = el.getBoundingClientRect();
    const go = (ev: { clientX: number; clientY: number }) => fn(Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (ev.clientY - r.top) / r.height)));
    go(e);
    const up = () => { window.removeEventListener('pointermove', go); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', go);
    window.addEventListener('pointerup', up);
  };
  const moveWin = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    const dx = e.clientX - pos.x, dy = e.clientY - pos.y;
    let last = pos;
    const go = (ev: PointerEvent) => { last = { x: Math.max(0, Math.min(window.innerWidth - 60, ev.clientX - dx)), y: Math.max(0, Math.min(window.innerHeight - 40, ev.clientY - dy)) }; setPos(last); };
    const up = () => { window.removeEventListener('pointermove', go); window.removeEventListener('pointerup', up); localStorage.setItem(POS_KEY, JSON.stringify(last)); };
    window.addEventListener('pointermove', go);
    window.addEventListener('pointerup', up);
  };
  const store = (list: string[]) => { setSaved(list); localStorage.setItem(SAVED_KEY, JSON.stringify(list)); };
  const pick = async () => {
    const ED = (window as unknown as { EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> } }).EyeDropper;
    if (!ED) return;
    try { const r = await new ED().open(); setFromHex(r.sRGBHex.length === 7 ? r.sRGBHex : rgbToHex(...(r.sRGBHex.match(/\d+/g) || ['0', '0', '0']).map(Number) as [number, number, number])); } catch { /* cancelled */ }
  };
  const [h, s, v] = hsv;
  return createPortal(
    <div className="color-win" style={{ left: pos.x, top: pos.y }} onPointerDown={(e) => e.stopPropagation()}>
      <div className="cw-head" onPointerDown={moveWin}>
        <span>색 고르기</span>
        <button type="button" className="cw-close" title="닫기 (Esc)" onClick={onClose}>✕</button>
      </div>
      <div className="cw-sv" style={{ background: `hsl(${h}, 100%, 50%)` }} onPointerDown={(e) => drag(e, (fx, fy) => apply(h, fx, 1 - fy))}>
        <div className="cw-sv-white" /><div className="cw-sv-black" />
        <span className="cw-dot" style={{ left: `${s * 100}%`, top: `${(1 - v) * 100}%`, background: hex }} />
      </div>
      <div className="cw-hue" onPointerDown={(e) => drag(e, (fx) => apply(fx * 359.9, s, v))}>
        <span className="cw-hue-dot" style={{ left: `${(h / 360) * 100}%` }} />
      </div>
      <div className="cw-row">
        <span className="cw-now" style={{ background: hex }} />
        <input className="cw-hex" value={hex} spellCheck={false} onChange={(e) => { setHex(e.target.value); setFromHex(e.target.value); }} />
        {'EyeDropper' in window && <button type="button" title="화면에서 색 찍기" onClick={pick}>💧 스포이드</button>}
      </div>
      <div className="cw-label">
        <span>자주 쓰는 색</span>
        <button type="button" onClick={() => store([hex, ...saved.filter((c) => c !== hex)].slice(0, 24))}>+ 지금 색 저장</button>
      </div>
      <div className="cw-grid">
        {saved.length === 0 && <span className="cw-empty">"+ 지금 색 저장"을 누르면 여기에 모여요. 오른쪽 클릭하면 지워요.</span>}
        {saved.map((c) => (
          <button type="button" key={c} className="cw-sw" style={{ background: c }} title={c + ' (오른쪽 클릭: 지우기)'} onClick={() => setFromHex(c)} onContextMenu={(e) => { e.preventDefault(); store(saved.filter((x) => x !== c)); }} />
        ))}
      </div>
      <div className="cw-label"><span>기본 색</span></div>
      <div className="cw-grid">
        {DEFAULTS.map((c) => <button type="button" key={c} className="cw-sw" style={{ background: c }} title={c} onClick={() => setFromHex(c)} />)}
      </div>
    </div>,
    document.body,
  );
}
