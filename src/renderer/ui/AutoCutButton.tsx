import React, { useEffect, useRef, useState } from 'react';
import { useStore } from '../model/store';
import { CUT_STRENGTHS, CutStrength, cutPauses } from '../lib/autocut';
import { Icon } from './icons';

/** timeline toolbar: "쉬는 구간 자르기" with strength and scope */
export function AutoCutButton() {
  const [open, setOpen] = useState(false);
  const [strength, setStrength] = useState<CutStrength>(() => (localStorage.getItem('moa.cutStrength') as CutStrength) || 'normal');
  const hasSel = useStore((s) => !!s.selectedId || s.multi.length > 0);
  const [onlySel, setOnlySel] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener('pointerdown', off);
    return () => window.removeEventListener('pointerdown', off);
  }, [open]);
  // always starts with the whole track: a clip just put on the timeline stays selected, and only that one was cut
  useEffect(() => { if (open) setOnlySel(false); }, [open]);
  return (
    <div className="autocut" ref={ref}>
      <button className={`tool-btn keep-name ${open ? 'on' : ''}`} title="말이나 소리가 없는 구간을 자동으로 잘라요" onClick={() => setOpen(!open)}>
        <Icon name="sparkle" /> 쉬는 구간 자르기
      </button>
      {open && (
        <div className="autocut-pop">
          <h4>말 없는 구간 자동 자르기</h4>
          <p className="hint">메인 트랙 영상의 소리를 듣고, 쉬는 곳을 잘라 붙여요. 자막·음악 같은 다른 트랙도 같이 당겨져요.</p>
          <div className="autocut-strength">
            {CUT_STRENGTHS.map((s) => (
              <button key={s.id} className={strength === s.id ? 'on' : ''} onClick={() => { setStrength(s.id); localStorage.setItem('moa.cutStrength', s.id); }}>
                <b>{s.name}{s.id === 'normal' ? ' (추천)' : ''}</b>
                <small>{s.note}</small>
              </button>
            ))}
          </div>
          <div className="seg">
            <button className={!onlySel ? 'on' : ''} onClick={() => setOnlySel(false)}>메인 트랙 전체</button>
            <button className={onlySel ? 'on' : ''} disabled={!hasSel} title={hasSel ? '' : '먼저 타임라인에서 클립을 골라 주세요'} onClick={() => setOnlySel(true)}>고른 클립만</button>
          </div>
          <button className="wide-btn primary" onClick={() => { setOpen(false); cutPauses(strength, onlySel && hasSel); }}>
            <Icon name="split" /> 자르기
          </button>
          <p className="hint">자동 자막을 먼저 만들어 두면 말이 아닌 소리(숨소리·잡음)를 더 정확히 골라 잘라요. 마음에 안 들면 ⌘Z로 되돌린 뒤 강도를 바꿔 보세요.</p>
        </div>
      )}
    </div>
  );
}
