import { addMarkerAtPlayhead } from '../lib/beats';
import { breakApart, closeAllCompounds, closeCompound, makeCompound, nextCompound, reopenCompound } from '../lib/compound';
import React, { useEffect, useState } from 'react';
import { useStore } from '../model/store';
import { LeftPanel } from './LeftPanel';
import { Preview } from './Preview';
import { Inspector } from './Inspector';
import { Timeline } from './Timeline';
import { ExportDialog } from './ExportDialog';
import { AttrPasteDialog } from './AttrPasteDialog';
import { SyncDialog } from './SyncDialog';
import { deletePickedKey, jumpToAnyKey } from '../lib/keyframes';
import { Icon, Logo } from './icons';
import {
  addTitle, applyTransition, bladeAll, changeVolumeDb, deleteLeaveGap, deletePickedTransition, deleteRange, deleteSelected, markClip, markIn, markOut, duplicateSelected, editSelectedMedia, freezeFrame,
  importMedia, jumpToEdit, nudgeSelected, playSelection, shuttle, splitAtPlayhead, toggleDisabled, trimToPlayhead,
} from '../lib/actions';
import { projectDuration } from '../model/defaults';
import { saveNow } from '../lib/persist';
import { addFill } from '../lib/actions';
import { EMPTY } from '../render/fills';
import { openProjectFile, saveProjectFile } from '../lib/projectFile';
import { checkMissing, missingText, relinkMissing, useMissing } from '../lib/missing';
import { baseName } from '../lib/util';
import { ContextMenu } from './ContextMenu';
import { previewZoomKey } from './Preview';
import { dialogOpen, isTextEditing } from '../lib/keys';
import { closeFind, openFind } from '../lib/find';

/** keys that still work in the full screen view */
const WATCH_KEYS = ['Space', 'KeyJ', 'KeyK', 'KeyL', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'Escape'];

export function Editor() {
  const project = useStore((s) => s.project!);
  const dirty = useStore((s) => s.dirty);
  const exporting = useStore((s) => s.exportOpen);
  const setExporting = useStore((s) => s.setExportOpen);
  const [tlHeight, setTlHeight] = useState(() => Math.round(window.innerHeight * 0.4));
  const [saveMenu, setSaveMenu] = useState<{ x: number; y: number } | null>(null);
  const startResize = (e: React.PointerEvent) => {
    const y0 = e.clientY, h0 = tlHeight;
    const move = (ev: PointerEvent) => setTlHeight(Math.max(180, Math.min(window.innerHeight - 260, h0 - (ev.clientY - y0))));
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  useEffect(() => {
    // Shortcuts follow Final Cut Pro. On Windows, Ctrl plays the role of Cmd.
    // Cmd+Z / Shift+Cmd+Z / Cmd+C / X / V / A arrive through the app menu (App.tsx).
    const isMac = window.moa.platform === 'darwin';
    const onKey = (e: KeyboardEvent) => {
      // ⌘F also while typing in a text box
      if ((isMac ? e.metaKey : e.ctrlKey) && e.code === 'KeyF' && !e.shiftKey && !e.altKey && !dialogOpen() && !useStore.getState().viewerFull) { e.preventDefault(); openFind(); return; }
      if (isTextEditing(e.target)) return;
      const s = useStore.getState();
      // a window is open on top (export, paste settings…) or something is being made: keys must not edit the timeline
      if (dialogOpen()) {
        if (e.key === 'Escape') { if (s.attrDialog) s.setAttrDialog(false); else if (s.exportOpen && !document.querySelector('.export-modal.running')) s.setExportOpen(false); }
        else if (e.metaKey || e.ctrlKey || e.key === 'Tab') { if (e.key === 'Tab') return; e.preventDefault(); }
        return;
      }
      const cmd = isMac ? e.metaKey : e.ctrlKey;
      const ctrl = isMac && e.ctrlKey; // Control key (Mac only)
      const opt = e.altKey;
      const shift = e.shiftKey;
      const code = e.code;
      const k = e.key.toLowerCase();
      const fps = s.project!.fps;
      const stop = () => e.preventDefault();
      const plain = !cmd && !ctrl && !opt;

      // full screen is for watching: keys that change the hidden timeline do nothing
      if (s.viewerFull && !(cmd && shift && code === 'KeyF') && !(plain && WATCH_KEYS.includes(code))) { if (cmd) stop(); return; }

      // --- with Command ---
      if (cmd && !opt) {
        if (code === 'KeyG' && shift) { stop(); breakApart(); }
        else if (code === 'BracketLeft' && s.nest.length) { stop(); closeCompound(); }
        else if (code === 'BracketRight' && nextCompound()) { stop(); reopenCompound(); }
        else if (code === 'KeyB' && shift) { stop(); s.atSkim(bladeAll); }
        else if (code === 'KeyB') { stop(); s.atSkim(splitAtPlayhead); }
        else if (code === 'KeyD') { stop(); duplicateSelected(); }
        else if (code === 'KeyS') { stop(); saveNow(); }
        else if (code === 'KeyE') { stop(); s.setExportOpen(true); }
        else if (code === 'KeyI') { stop(); importMedia(); }
        else if (code === 'KeyT') { stop(); applyTransition('fade', 0.5); }
        else if (code === 'KeyF' && shift) { stop(); if (!e.repeat) s.setViewerFull(!s.viewerFull); }
        else if (code === 'KeyA' && shift) { stop(); s.select(null); s.setMediaSel([]); }
        else if (code === 'Equal') { stop(); if (!previewZoomKey.current('in')) s.setZoom(s.zoom * 1.4); }
        else if (code === 'Minus') { stop(); if (!previewZoomKey.current('out')) s.setZoom(s.zoom / 1.4); }
        return;
      }
      // --- with Control (Mac) ---
      if (ctrl && !opt) {
        if (code === 'KeyT') { stop(); addTitle(shift); }
        else if (code === 'Equal') { stop(); changeVolumeDb(1); }
        else if (code === 'Minus') { stop(); changeVolumeDb(-1); }
        return;
      }
      // --- with Option ---
      if (opt && !cmd && !ctrl) {
        if (code === 'BracketLeft') { stop(); s.atSkim(() => trimToPlayhead('left')); }
        else if (code === 'BracketRight') { stop(); s.atSkim(() => trimToPlayhead('right')); }
        else if (code === 'KeyF') { stop(); s.atSkim(() => { freezeFrame(); }); }
        else if (code === 'KeyG') { stop(); makeCompound(); }
        else if (code === 'KeyW') { stop(); s.atSkim(() => addFill(EMPTY)); }
        else if (code === 'KeyX') { stop(); s.setRange(null); }
        else if (code === 'Semicolon') { stop(); jumpToAnyKey(-1); }
        else if (code === 'Quote') { stop(); jumpToAnyKey(1); }
        else if (code === 'KeyT' && !isMac) { stop(); addTitle(shift); }
        else if (code === 'Equal' && !isMac) { stop(); changeVolumeDb(1); }
        else if (code === 'Minus' && !isMac) { stop(); changeVolumeDb(-1); }
        return;
      }
      if (!plain) return;

      // --- single keys ---
      if (code === 'Space') { stop(); if (!s.playing && s.skim !== null) s.setTime(s.skim); s.setPlaying(!s.playing); }
      else if (code === 'KeyA') s.setTool('select');
      else if (code === 'KeyT') s.setTool('trim');
      else if (code === 'KeyP') s.setTool('position');
      else if (code === 'KeyS') { s.setSkimOn(!s.skimOn); s.showToast(s.skimOn ? '훑어보기 끔 (S)' : '훑어보기 켬 (S): 마우스를 클립 위로 움직이면 그 장면이 보여요'); }
      else if (code === 'KeyB') s.setTool('blade');
      else if (code === 'KeyZ' && shift) { stop(); if (!previewZoomKey.current('fit')) s.requestFit(); }
      else if (code === 'KeyZ') s.setTool('zoom');
      else if (code === 'KeyH') s.setTool('hand');
      else if (code === 'KeyV') toggleDisabled();
      else if (code === 'KeyM') { stop(); s.atSkim(addMarkerAtPlayhead); }
      else if (code === 'KeyI') { stop(); s.atSkim(markIn); }
      else if (code === 'KeyO') { stop(); s.atSkim(markOut); }
      else if (code === 'KeyX') { stop(); s.atSkim(markClip); }
      else if (code === 'KeyE') editSelectedMedia('append');
      else if (code === 'KeyW') s.atSkim(() => editSelectedMedia('insert'));
      else if (code === 'KeyQ') s.atSkim(() => editSelectedMedia('connect'));
      else if (code === 'KeyD') s.atSkim(() => editSelectedMedia('overwrite'));
      else if (code === 'KeyN') { s.setSnap(!s.snapOn); s.showToast(s.snapOn ? '스냅 끔' : '스냅 켬'); }
      else if (code === 'KeyK') s.setPlaying(false);
      else if (code === 'KeyL') shuttle(1);
      else if (code === 'KeyJ') shuttle(-1);
      else if (code === 'Slash') { stop(); playSelection(); }
      else if (code === 'Comma') { stop(); nudgeSelected(shift ? -10 : -1); }
      else if (code === 'Period') { stop(); nudgeSelected(shift ? 10 : 1); }
      else if (k === 'delete' || k === 'backspace') { stop(); if (e.repeat || deletePickedTransition() || deletePickedKey()) return; if (!shift && deleteRange()) return; if (shift) deleteLeaveGap(); else deleteSelected(); }
      else if (k === 'arrowleft') { stop(); s.setTime(Math.max(0, (s.skim ?? s.time) - (shift ? 10 : 1) / fps)); }
      else if (k === 'arrowright') { stop(); s.setTime((s.skim ?? s.time) + (shift ? 10 : 1) / fps); }
      else if (k === 'arrowup') { stop(); jumpToEdit(-1); }
      else if (k === 'arrowdown') { stop(); jumpToEdit(1); }
      else if (k === 'home') s.setTime(0);
      else if (k === 'end') s.setTime(projectDuration(s.project!));
      else if (k === 'escape') { if (s.viewerFull) s.setViewerFull(false); else { s.select(null); s.setRange(null); s.setMediaSel([]); } }
    };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); closeFind(); };
  }, []);

  // videos that were moved or deleted since the last time: say so instead of showing black
  const missing = useMissing((s) => s.files);
  const unplugged = useMissing((s) => s.unplugged);
  const [hidden, setHidden] = useState('');
  useEffect(() => {
    useMissing.setState({ files: [], unplugged: [] });
    // also when coming back to the app: a disk may have been plugged in or out meanwhile
    const look = () => { if (!useStore.getState().busy) checkMissing().catch(console.error); };
    look();
    window.addEventListener('focus', look);
    return () => window.removeEventListener('focus', look);
  }, [project.id]);

  const goHome = async () => {
    closeAllCompounds();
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
        <button className="ghost save-file-btn" title="프로젝트를 파일로 저장 (파이널컷 보관함처럼)" onClick={(ev) => { const r = (ev.currentTarget as HTMLElement).getBoundingClientRect(); setSaveMenu({ x: r.left, y: r.bottom + 4 }); }}><Icon name="folder" /> 파일로 저장</button>
        {saveMenu && (
          <ContextMenu
            x={saveMenu.x}
            y={saveMenu.y}
            onClose={() => setSaveMenu(null)}
            items={[
              { label: '프로젝트 파일로 저장… (.moa)', hint: '⇧⌘S', onClick: () => saveProjectFile(false) },
              { label: '보관함으로 저장… (영상까지 한 폴더에)', onClick: () => saveProjectFile(true) },
              '-',
              { label: '프로젝트 파일 열기…', hint: '⌘O', onClick: () => openProjectFile() },
            ]}
          />
        )}
        <button className="export-btn" onClick={() => setExporting(true)}><Icon name="export" /> 내보내기</button>
      </header>
      {missing.length > 0 && hidden !== missing.join() && (
        <div className="missing-media">
          <span>{missingText(missing, unplugged)}</span>
          <button className="primary" onClick={() => relinkMissing()}>폴더에서 찾기…</button>
          <button className="ghost" onClick={() => setHidden(missing.join())}>닫기</button>
        </div>
      )}
      <div className="workspace">
        <LeftPanel />
        <Preview />
        <Inspector />
      </div>
      <div className="tl-resizer" onPointerDown={startResize} title="끌어서 크기 조절" />
      <div className="tl-wrap" style={{ height: tlHeight }}><Timeline /></div>
      {exporting && <ExportDialog onClose={() => setExporting(false)} />}
      <AttrPasteDialog />
      <SyncDialog />
    </div>
  );
}
