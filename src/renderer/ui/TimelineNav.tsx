import React from 'react';
import { useStore } from '../model/store';
import { closeCompound, nextCompound, outerName, reopenCompound } from '../lib/compound';
import { projectDuration } from '../model/defaults';
import { fmtTime } from '../lib/util';

const Arrow = ({ d }: { d: string }) => (
  <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
);

function Time() {
  const now = useStore((s) => fmtTime(s.time));
  const all = useStore((s) => fmtTime(projectDuration(s.project!)));
  return <span>{now} / {all}</span>;
}

/** over the timeline, like Final Cut: which timeline is open, ‹ goes out of a compound clip, › back into it */
export function TimelineNav() {
  const name = useStore((s) => s.project!.name);
  const inside = useStore((s) => s.nest.length > 0);
  const next = useStore(() => nextCompound()?.name);
  // the button must not keep the focus: the space bar plays
  const go = (fn: () => void) => (e: React.MouseEvent) => { (e.currentTarget as HTMLElement).blur(); fn(); };
  return (
    <div className={`tl-nav ${inside ? 'tl-path' : ''}`}>
      <button className="nav-back" disabled={!inside} title={inside ? `뒤로: ${outerName() ?? ''} (⌘[)` : '묶음 클립 안에서 밖으로 나올 때 써요 (⌘[)'} onClick={go(closeCompound)}><Arrow d="M15 5l-7 7 7 7" /></button>
      <b title={name}>{name}</b>
      <Time />
      <button className="nav-next" disabled={!next} title={next ? `앞으로: ${next} (⌘])` : '방금 나온 묶음 클립으로 다시 들어갈 때 써요 (⌘])'} onClick={go(reopenCompound)}><Arrow d="M9 5l7 7-7 7" /></button>
    </div>
  );
}
