import React, { useEffect, useState } from 'react';
import { useStore } from '../model/store';
import { LeftPanel } from './LeftPanel';
import { Preview } from './Preview';
import { Inspector } from './Inspector';
import { Timeline } from './Timeline';
import { ExportDialog } from './ExportDialog';
import { Icon, Logo } from './icons';
import {
  applyTransition, copySelected, cutSelected, deleteSelected, duplicateSelected, importMedia, jumpToEdit, paste, splitAtPlayhead, trimToPlayhead,
} from '../lib/actions';
import { projectDuration } from '../model/defaults';
import { saveNow } from '../lib/persist';

export function Editor() {
  const project = useStore((s) => s.project!);
  const dirty = useStore((s) => s.dirty);
  const exporting = useStore((s) => s.exportOpen);
  const setExporting = useStore((s) => s.setExportOpen);
  const [tlHeight, setTlHeight] = useState(() => Math.round(window.innerHeight * 0.4));
  const startResize = (e: React.PointerEvent) => {
    const y0 = e.clientY, h0 = tlHeight;
    const move = (ev: PointerEvent) => setTlHeight(Math.max(180, Math.min(window.innerHeight - 260, h0 - (ev.clientY - y0))));
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  useEffect(() => {
    // Shortcuts follow CapCut (desktop) and Final Cut Pro; Cmd on Mac = Ctrl on Windows.
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const s = useStore.getState();
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      const fps = s.project!.fps;
      const handled = () => e.preventDefault();
      if (e.code === 'Space') { handled(); s.setPlaying(!s.playing); }
      else if (mod && k === 'z' && !e.shiftKey) { handled(); s.undo(); }
      else if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) { handled(); s.redo(); }
      else if (mod && k === 'c') copySelected();
      else if (mod && k === 'x') cutSelected();
      else if (mod && k === 'v') paste();
      else if (mod && k === 'd') { handled(); duplicateSelected(); }
      else if (mod && k === 's') { handled(); saveNow(); }
      else if (mod && k === 'b') { handled(); splitAtPlayhead(); }
      else if (mod && k === 'e') { handled(); s.setExportOpen(true); }
      else if (mod && k === 'i') { handled(); importMedia(); }
      else if (mod && k === 't') { handled(); applyTransition('fade', 0.5); }
      else if (mod && (k === '=' || k === '+')) { handled(); s.setZoom(s.zoom * 1.4); }
      else if (mod && k === '-') { handled(); s.setZoom(s.zoom / 1.4); }
      else if (e.shiftKey && k === 'z') { handled(); s.requestFit(); }
      else if (e.altKey && (e.code === 'BracketLeft')) { handled(); trimToPlayhead('left'); }
      else if (e.altKey && (e.code === 'BracketRight')) { handled(); trimToPlayhead('right'); }
      else if (mod || e.altKey) return;
      else if (k === 'q') trimToPlayhead('left');
      else if (k === 'w') trimToPlayhead('right');
      else if (k === 'n') { s.setSnap(!s.snapOn); s.showToast(s.snapOn ? '자석 끔' : '자석 켬'); }
      else if (k === 'k') s.setPlaying(false);
      else if (k === 'l') s.setPlaying(true);
      else if (k === 'j') { s.setPlaying(false); s.setTime(Math.max(0, s.time - 1)); }
      else if (k === 'delete' || k === 'backspace') deleteSelected();
      else if (k === 'arrowleft') { handled(); s.setTime(Math.max(0, s.time - (e.shiftKey ? 10 : 1) / fps)); }
      else if (k === 'arrowright') { handled(); s.setTime(s.time + (e.shiftKey ? 10 : 1) / fps); }
      else if (k === 'arrowup') { handled(); jumpToEdit(-1); }
      else if (k === 'arrowdown') { handled(); jumpToEdit(1); }
      else if (k === 'home') s.setTime(0);
      else if (k === 'end') s.setTime(projectDuration(s.project!));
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
