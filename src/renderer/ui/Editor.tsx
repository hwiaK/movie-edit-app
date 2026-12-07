import React, { useEffect, useState } from 'react';
import { useStore } from '../model/store';
import { LeftPanel } from './LeftPanel';
import { Preview } from './Preview';
import { Inspector } from './Inspector';
import { Timeline } from './Timeline';
import { ExportDialog } from './ExportDialog';
import { Icon, Logo } from './icons';
import { copySelected, deleteSelected, duplicateSelected, paste, splitAtPlayhead } from '../lib/actions';
import { saveNow } from '../lib/persist';

export function Editor() {
  const project = useStore((s) => s.project!);
  const dirty = useStore((s) => s.dirty);
  const [exporting, setExporting] = useState(false);
  const [tlHeight, setTlHeight] = useState(() => Math.round(window.innerHeight * 0.4));
  const startResize = (e: React.PointerEvent) => {
    const y0 = e.clientY, h0 = tlHeight;
    const move = (ev: PointerEvent) => setTlHeight(Math.max(180, Math.min(window.innerHeight - 260, h0 - (ev.clientY - y0))));
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const s = useStore.getState();
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (e.code === 'Space') { e.preventDefault(); s.setPlaying(!s.playing); }
      else if (mod && k === 'z' && !e.shiftKey) { e.preventDefault(); s.undo(); }
      else if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); s.redo(); }
      else if (mod && k === 'c') copySelected();
      else if (mod && k === 'v') paste();
      else if (mod && k === 'd') { e.preventDefault(); duplicateSelected(); }
      else if (mod && k === 's') { e.preventDefault(); saveNow(); }
      else if ((mod && k === 'b') || (!mod && k === 's')) { e.preventDefault(); splitAtPlayhead(); }
      else if (k === 'delete' || k === 'backspace') deleteSelected();
      else if (k === 'arrowleft') s.setTime(Math.max(0, s.time - (e.shiftKey ? 1 : 1 / s.project!.fps)));
      else if (k === 'arrowright') s.setTime(s.time + (e.shiftKey ? 1 : 1 / s.project!.fps));
      else if (k === 'home') s.setTime(0);
      else if (k === 'escape') s.select(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const goHome = async () => {
    await saveNow();
    useStore.getState().close();
  };

  return (
    <div className="editor">
      <header className="topbar">
        <button className="brand" onClick={goHome} title="홈으로">
          <Logo size={26} />
          <Icon name="home" size={16} />
        </button>
        <input
          className="project-name"
          value={project.name}
          onFocus={() => useStore.getState().checkpoint()}
          onChange={(e) => useStore.getState().update((p) => { p.name = e.target.value; }, false)}
        />
        <span className="save-state">{dirty ? '저장 중…' : '저장됨'}</span>
        <span className="grow" />
        <button className="export-btn" onClick={() => setExporting(true)}><Icon name="export" /> 내보내기</button>
      </header>
      <div className="workspace">
        <LeftPanel />
        <Preview />
        <Inspector />
      </div>
      <div className="tl-resizer" onPointerDown={startResize} title="끌어서 크기 조절" />
      <div className="tl-wrap" style={{ height: tlHeight }}><Timeline /></div>
      {exporting && <ExportDialog onClose={() => setExporting(false)} />}
    </div>
  );
}
