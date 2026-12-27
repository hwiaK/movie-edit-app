import React, { useEffect, useRef, useState } from 'react';
import { closeAllCompounds } from '../lib/compound';
import { useStore } from '../model/store';
import { collectAudio, runExport, ExportHandle } from '../render/exporter';
import { projectDuration } from '../model/defaults';
import { fmtTime } from '../lib/util';
import { findMissing } from '../lib/projectFile';
import { Icon } from './icons';

const RES = [
  { id: 720, label: '720p (빠름)' },
  { id: 1080, label: '1080p (추천)' },
  { id: 1440, label: '2K' },
  { id: 2160, label: '4K' },
];

export function ExportDialog({ onClose }: { onClose: () => void }) {
  const project = useStore((s) => s.project!);
  // the export is always the whole project, also when a compound clip is open
  useEffect(() => { if (useStore.getState().nest.length) closeAllCompounds(); }, []);
  const [format, setFormat] = useState<'mp4' | 'gif' | 'mp3'>('mp4');
  const [res, setRes] = useState(1080);
  const [fps, setFps] = useState(project.fps);
  const [gifRes, setGifRes] = useState(480);
  const [gifFps, setGifFps] = useState(15);
  const [quality, setQuality] = useState<'high' | 'medium' | 'low'>('high');
  const [state, setState] = useState<'idle' | 'running' | 'done' | 'error'>('idle');
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const [outPath, setOutPath] = useState('');
  const [missing, setMissing] = useState(0);
  useEffect(() => { findMissing(project).then((l) => setMissing(l.length)); }, []);
  const handle = useRef<ExportHandle | null>(null);
  const started = useRef(0);

  // the short side of the video gets the chosen resolution
  const short = Math.min(project.width, project.height);
  const k = (format === 'gif' ? gifRes : res) / short;
  const W = Math.round((project.width * k) / 2) * 2;
  const H = Math.round((project.height * k) / 2) * 2;
  const dur = projectDuration(project);

  const start = async () => {
    const out = await window.moa.saveExportDialog(`${project.name}.${format}`);
    if (!out) return;
    setOutPath(out);
    setState('running');
    setProgress(0);
    useStore.getState().setPlaying(false);
    started.current = performance.now();
    try {
      if (format === 'mp3') {
        handle.current = null;
        setProgress(0.5);
        await window.moa.exportAudioOnly(out, dur, collectAudio(project));
      } else {
        handle.current = runExport(
          project,
          { outPath: out, width: W, height: H, fps: format === 'gif' ? gifFps : fps, quality, format },
          setProgress,
        );
        await handle.current.promise;
      }
      setState('done');
    } catch (e) {
      if (String(e).includes('cancelled')) setState('idle');
      else { setError(String(e instanceof Error ? e.message : e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')); setState('error'); }
    }
  };

  const elapsed = (performance.now() - started.current) / 1000;
  const eta = progress > 0.02 ? (elapsed / progress) * (1 - progress) : 0;

  return (
    <div className="modal-bg">
      <div className={`modal export-modal ${state}`}>
        {state !== 'running' && <button className="modal-x" onClick={onClose}><Icon name="close" /></button>}
        <h2>내보내기</h2>
        {state === 'idle' && (
          <>
            <div className="seg">
              <button className={format === 'mp4' ? 'on' : ''} onClick={() => setFormat('mp4')}>영상 (MP4)</button>
              <button className={format === 'gif' ? 'on' : ''} onClick={() => setFormat('gif')}>움짤 (GIF)</button>
              <button className={format === 'mp3' ? 'on' : ''} onClick={() => setFormat('mp3')}>소리만 (MP3)</button>
            </div>
            {format === 'gif' && (
              <>
                <label className="field">
                  <span>크기</span>
                  <select value={gifRes} onChange={(e) => setGifRes(+e.target.value)}>
                    {[240, 320, 480, 720].map((r) => <option key={r} value={r}>{r}p{r === 480 ? ' (추천)' : ''}</option>)}
                  </select>
                </label>
                <label className="field">
                  <span>프레임</span>
                  <select value={gifFps} onChange={(e) => setGifFps(+e.target.value)}>
                    {[10, 12, 15, 20, 24].map((f) => <option key={f} value={f}>{f} fps</option>)}
                  </select>
                </label>
                <p className="muted">{W}×{H} · {fmtTime(dur)} · GIF (소리 없음, 계속 반복)</p>
                <p className="hint">GIF는 길면 파일이 아주 커져요. 10초 이하를 추천해요.</p>
              </>
            )}
            {format === 'mp3' && <p className="muted">{fmtTime(dur)} · MP3 192kbps · 모든 클립의 소리를 합쳐서 저장해요</p>}
            {format === 'mp4' && <>
            <label className="field">
              <span>해상도</span>
              <select value={res} onChange={(e) => setRes(+e.target.value)}>
                {RES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
              </select>
            </label>
            <label className="field">
              <span>프레임</span>
              <select value={fps} onChange={(e) => setFps(+e.target.value)}>
                {[24, 25, 30, 50, 60].map((f) => <option key={f} value={f}>{f} fps</option>)}
              </select>
            </label>
            <label className="field">
              <span>화질</span>
              <select value={quality} onChange={(e) => setQuality(e.target.value as 'high')}>
                <option value="high">높음 (파일 큼)</option>
                <option value="medium">보통</option>
                <option value="low">낮음 (파일 작음)</option>
              </select>
            </label>
            <p className="muted">{W}×{H} · {fmtTime(dur)} · MP4 (H.264)</p>
            </>}
            {missing > 0 && <p className="err export-missing">원본 파일 {missing}개를 찾을 수 없어요. 그대로 내보내면 그 부분은 검은 화면이나 무음이 돼요.</p>}
            <p className="hint">워터마크 없이 저장돼요. 인터넷 연결도 필요 없어요.</p>
            <button className="wide-btn primary big" disabled={dur <= 0} onClick={start}><Icon name="export" /> 내보내기 시작</button>
          </>
        )}
        {state === 'running' && (
          <>
            <div className="progress"><div style={{ width: `${progress * 100}%` }} /></div>
            <p>{Math.round(progress * 100)}% {eta > 0 && <span className="muted">· 약 {fmtTime(eta)} 남음</span>}</p>
            {handle.current && <button className="wide-btn" onClick={() => handle.current?.cancel()}>취소</button>}
          </>
        )}
        {state === 'done' && (
          <>
            <p className="ok"><Icon name="check" /> 저장했어요!</p>
            <p className="muted path">{outPath}</p>
            <button className="wide-btn primary" onClick={() => window.moa.showItem(outPath)}><Icon name="folder" /> 폴더에서 보기</button>
            <button className="wide-btn" onClick={onClose}>닫기</button>
          </>
        )}
        {state === 'error' && (
          <>
            <p className="err">내보내기에 실패했어요.</p>
            <pre className="err-detail">{error}</pre>
            <button className="wide-btn" onClick={() => setState('idle')}>다시 시도</button>
          </>
        )}
      </div>
    </div>
  );
}
