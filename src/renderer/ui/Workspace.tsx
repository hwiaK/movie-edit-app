import React, { useRef, useState } from 'react';
import { DEFAULT_PANELS, panelWidths, setPanelWidths } from '../lib/prefs';
import { LeftPanel } from './LeftPanel';
import { Preview } from './Preview';
import { Inspector } from './Inspector';

// made once: dragging a divider changes only the widths, the panels themselves are not drawn again
const left = <LeftPanel />, preview = <Preview />, right = <Inspector />;

/** narrowest the panels and the preview get (the same numbers are in app.css) */
const MIN_PANEL = { left: 300, right: 290 }, MIN_PREVIEW = 330;

/** the upper half of the editor: left panel | preview | settings, with dividers to drag */
export function Workspace() {
  const [w, setW] = useState(panelWidths);
  const box = useRef<HTMLDivElement>(null);

  const start = (side: 'left' | 'right') => (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const bar = e.currentTarget;
    const width = (sel: string) => box.current!.querySelector(sel)!.getBoundingClientRect().width;
    // what is on screen now (a small window squeezes the panels below their saved width)
    const now = { left: width('.left-panel'), right: width('.inspector') };
    const max = Math.max(now[side], now[side] + width('.preview-stage') - MIN_PREVIEW);
    const x0 = e.clientX;
    let last = w, moved = false;
    const move = (ev: PointerEvent) => {
      const d = ev.clientX - x0;
      if (!moved && Math.abs(d) < 2) return;
      moved = true;
      last = { ...now, [side]: Math.round(Math.max(MIN_PANEL[side], Math.min(max, now[side] + (side === 'left' ? d : -d)))) };
      setW(last);
    };
    const end = () => {
      bar.removeEventListener('pointermove', move);
      bar.removeEventListener('lostpointercapture', end);
      document.body.classList.remove('num-dragging');
      if (moved) setPanelWidths(last);
    };
    bar.setPointerCapture(e.pointerId);
    bar.addEventListener('pointermove', move);
    bar.addEventListener('lostpointercapture', end);
    document.body.classList.add('num-dragging');
  };
  const reset = (side: 'left' | 'right') => () => {
    const next = { ...w, [side]: DEFAULT_PANELS[side] };
    setW(next);
    setPanelWidths(next);
  };
  const bar = (side: 'left' | 'right') => (
    <div className={`panel-resizer ${side}`} onPointerDown={start(side)} onDoubleClick={reset(side)} title="끌어서 크기 조절 (두 번 누르면 원래대로)" />
  );

  return (
    <div className="workspace" ref={box} style={{ '--left-w': `${w.left}px`, '--right-w': `${w.right}px` } as React.CSSProperties}>
      {left}
      {bar('left')}
      {preview}
      {bar('right')}
      {right}
    </div>
  );
}
