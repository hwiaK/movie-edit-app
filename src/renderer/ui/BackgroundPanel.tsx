// "배경" tab: an empty screen, plain colours, blends, patterns or the user's own photo as a clip of its own.
import React from 'react';
import { useStore } from '../model/store';
import { findClip } from '../model/ops';
import { addFill, pickFill, pickFillPhoto } from '../lib/actions';
import { EMPTY, FILL_COLORS, FILL_GRADIENTS, FILL_PATTERNS, fillCss, isColor } from '../render/fills';
import { ColorInput } from './ColorPicker';
import { Icon } from './icons';

/** the choices; picking one changes the selected background clip, or adds a new one when none is selected */
export function FillPicker() {
  const project = useStore((s) => s.project);
  const selectedId = useStore((s) => s.selectedId);
  const cur = project ? findClip(project, selectedId)?.clip.fill : undefined;
  const drag = (e: React.DragEvent, v: string) => e.dataTransfer.setData('application/x-moa-fill', v);
  const tile = ([v, name]: [string, string]) => (
    <button key={v} className={cur === v ? 'active' : ''} data-fill={v} draggable onDragStart={(e) => drag(e, v)} onClick={() => pickFill(v)}>
      <span className="fill-tile" style={{ backgroundImage: fillCss(v) }} /><small>{name}</small>
    </button>
  );
  return (
    <>
      <h4>색</h4>
      <div className="bg-row fill-colors">
        {FILL_COLORS.map(([v, name]) => (
          <button key={v} className={`swatch ${cur?.toLowerCase() === v ? 'on' : ''}`} data-fill={v} title={name} style={{ background: v }} draggable onDragStart={(e) => drag(e, v)} onClick={() => pickFill(v)} />
        ))}
        <span className="fill-custom">다른 색
          <ColorInput value={isColor(cur) ? cur : '#ff7a59'} onStart={() => { if (cur) useStore.getState().checkpoint(); }} onChange={(v) => pickFill(v, true)} />
        </span>
      </div>
      <h4>그라데이션</h4>
      <div className="preset-grid">{FILL_GRADIENTS.map(tile)}</div>
      <h4>무늬 배경</h4>
      <div className="preset-grid">{FILL_PATTERNS.map(tile)}</div>
      <h4>내 사진</h4>
      <button className="wide-btn" onClick={pickFillPhoto}><Icon name="media" /> 내 사진을 배경으로 넣기</button>
    </>
  );
}

export function BackgroundTab() {
  const project = useStore((s) => s.project);
  const selectedId = useStore((s) => s.selectedId);
  const on = !!(project && findClip(project, selectedId)?.clip.fill);
  return (
    <div className="background-tab">
      <button className="wide-btn primary" draggable onDragStart={(e) => e.dataTransfer.setData('application/x-moa-fill', EMPTY)} onClick={() => addFill(EMPTY)}
        title="아무것도 없는 화면을 재생 위치에 끼워 넣어요 (⌥W)"><Icon name="plus" /> 빈 화면 넣기 <kbd>⌥W</kbd></button>
      <p className="hint">{on
        ? '지금 고른 배경 클립이 누르는 색·무늬로 바뀌어요. 새로 하나 더 넣으려면 타임라인으로 끌어다 놓으세요.'
        : '누르면 재생 위치에 끼워 넣어요. 타임라인으로 끌어다 놓아도 돼요. 길이는 클립 끝을 끌어서 바꿔요.'}</p>
      <FillPicker />
    </div>
  );
}
