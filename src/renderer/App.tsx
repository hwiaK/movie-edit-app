import React, { useEffect } from 'react';
import { openPasteAttributes } from './lib/attributes';
import { useStore } from './model/store';
import { Home } from './ui/Home';
import { Editor } from './ui/Editor';
import { saveNow, startAutosave } from './lib/persist';
import { UpdateBanner } from './ui/UpdateBanner';
import { dialogOpen, isTextEditing } from './lib/keys';
import { openFind } from './lib/find';
import { copySelected, cutSelected, paste } from './lib/actions';
import { openProjectFile, saveProjectFile } from './lib/projectFile';

/** Edit-menu commands (Cmd/Ctrl+Z, C, X, V, A): text fields get normal editing, otherwise they act on the timeline. */
function onMenuCommand(cmd: string) {
  if (cmd === 'openFile') return void openProjectFile();
  if (cmd === 'saveFile' || cmd === 'saveArchive') return void saveProjectFile(cmd === 'saveArchive');
  if (cmd === 'find') {
    const s = useStore.getState();
    if (s.screen === 'editor' && !s.viewerFull && !dialogOpen()) openFind();
    return;
  }
  if (isTextEditing(document.activeElement)) {
    // a page may not paste by itself (nor copy when a menu asks): the window does it
    window.moa.editText(cmd === 'pasteAttributes' ? 'paste' : cmd);
    return;
  }
  const s = useStore.getState();
  if (s.screen !== 'editor' || s.viewerFull || dialogOpen()) return;
  if (cmd === 'undo') s.undo();
  else if (cmd === 'redo') s.redo();
  else if (cmd === 'copy') copySelected();
  else if (cmd === 'cut') cutSelected();
  else if (cmd === 'paste') paste();
  else if (cmd === 'pasteAttributes') openPasteAttributes();
  else if (cmd === 'selectAll' && s.project && s.mediaFocus) s.setMediaSel(s.project.media.filter((m) => s.leftTab !== 'audio' || m.kind === 'audio').map((m) => m.id));
  else if (cmd === 'selectAll' && s.project) s.setMulti(s.project.tracks.flatMap((t) => t.clips.map((c) => c.id)));
}

export function App() {
  const screen = useStore((s) => s.screen);
  const toast = useStore((s) => s.toast);
  const busy = useStore((s) => s.busy);
  useEffect(() => startAutosave(), []);
  useEffect(() => window.moa.onClosing(saveNow), []);
  useEffect(() => window.moa.onMenuCommand(onMenuCommand), []);
  useEffect(() => {
    // a .moa double-clicked in Finder (before or after the app started)
    window.moa.pendingProjectFile().then((f) => { if (f) openProjectFile(f); });
    return window.moa.onProjectFileOpen((f) => openProjectFile(f));
  }, []);
  return (
    <>
      <div className="app-root">
        <UpdateBanner />
        <div className="app-body">{screen === 'home' ? <Home /> : <Editor />}</div>
      </div>
      {toast && <div className="toast">{toast}</div>}
      {busy && (
        <div className="busy">
          <div className="busy-card">
            <span>{busy.label}</span>
            <div className="progress"><div style={{ width: `${Math.round(busy.progress * 100)}%` }} /></div>
          </div>
        </div>
      )}
    </>
  );
}
