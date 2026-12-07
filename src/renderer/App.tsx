import React, { useEffect } from 'react';
import { useStore } from './model/store';
import { Home } from './ui/Home';
import { Editor } from './ui/Editor';
import { startAutosave } from './lib/persist';
import { UpdateBanner } from './ui/UpdateBanner';

export function App() {
  const screen = useStore((s) => s.screen);
  const toast = useStore((s) => s.toast);
  const busy = useStore((s) => s.busy);
  useEffect(() => startAutosave(), []);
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
