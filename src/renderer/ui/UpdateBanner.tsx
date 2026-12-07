import React, { useEffect, useState } from 'react';
import { saveNow } from '../lib/persist';
import { Icon } from './icons';

type Info = Awaited<ReturnType<typeof window.moa.checkUpdate>>;

/** Checks for a new version on start (and every few hours) and updates with one click. */
export function UpdateBanner() {
  const [info, setInfo] = useState<Info>(null);
  const [hidden, setHidden] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const check = () => window.moa.checkUpdate().then(setInfo).catch(() => {});
    check();
    const t = setInterval(check, 4 * 3600 * 1000);
    const off = window.moa.onUpdateProgress(setProgress);
    return () => { clearInterval(t); off(); };
  }, []);

  if (!info || hidden) return null;
  const install = async () => {
    setError('');
    setProgress(0);
    try {
      await saveNow();
      await window.moa.installUpdate(info);
    } catch (e) {
      setProgress(null);
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <div className="update-banner">
      <Icon name="sparkle" size={16} />
      {progress === null ? (
        <>
          <span>새 버전 <b>{info.version}</b>이 나왔어요.</span>
          <button className="primary sm" onClick={install}>지금 업데이트</button>
          <button className="sm" onClick={() => setHidden(true)}>나중에</button>
          {error && <span className="err">{error}</span>}
        </>
      ) : (
        <>
          <span>업데이트 받는 중… {Math.round(progress * 100)}% · 끝나면 앱이 자동으로 다시 열려요</span>
          <div className="progress mini-progress"><div style={{ width: `${progress * 100}%` }} /></div>
        </>
      )}
    </div>
  );
}
