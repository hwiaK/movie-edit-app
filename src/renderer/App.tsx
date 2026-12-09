import React, { useEffect } from 'react';
import { openPasteAttributes } from './lib/attributes';
import { useStore } from './model/store';
import { Home } from './ui/Home';
import { Editor } from './ui/Editor';
import { startAutosave } from './lib/persist';
import { UpdateBanner } from './ui/UpdateBanner';
import { isTextEditing } from './lib/keys';
import { copySelected, cutSelected, paste } from './lib/actions';

/** Edit-menu commands (Cmd/Ctrl+Z, C, X, V, A): text fields get normal editing, otherwise they act on the timeline. */
function onMenuCommand(cmd: string) {
  if (isTextEditing(document.activeElement)) {
    document.execCommand(cmd === 'pasteAttributes' ? 'paste' : cmd);
    return;
  }
  const s = useStore.getState();
  if (s.screen !== 'editor') return;
  if (cmd === 'undo') s.undo();
  else if (cmd === 'redo') s.redo();
  else if (cmd === 'copy') copySelected();
  else if (cmd === 'cut') cutSelected();
  else if (cmd === 'paste') paste();
  else if (cmd === 'pasteAttributes') openPasteAttributes();
  else if (cmd === 'selectAll' && s.project) s.setMulti(s.project.tracks.flatMap((t) => t.clips.map((c) => c.id)));
}

export function App() {
  const screen = useStore((s) => s.screen);
  const toast = useStore((s) => s.toast);
  const busy = useStore((s) => s.busy);
  useEffect(() => startAutosave(), []);
  useEffect(() => window.moa.onMenuCommand(onMenuCommand), []);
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
