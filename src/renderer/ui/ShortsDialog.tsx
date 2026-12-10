import React, { useEffect, useState } from 'react';
import { useStore } from '../model/store';
import { Project } from '../model/types';
import { fmtTime } from '../lib/util';
import { claudeShorts, hasCaptions, makeShorts, ShortPick, suggestShorts } from '../lib/shorts';
import { Icon } from './icons';

const S = () => useStore.getState();

/** timeline toolbar button + the shorts window */
export function ShortsButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="tool-btn" title="긴 영상에서 쇼츠(세로 영상) 만들기" onClick={() => setOpen(true)}><Icon name="ratio" /> 쇼츠 만들기</button>
      {open && <ShortsDialog onClose={() => setOpen(false)} />}
    </>
  );
}

type Row = ShortPick & { on: boolean; key: string };

function ShortsDialog({ onClose }: { onClose: () => void }) {
  const project = useStore((s) => s.project!);
  const [min, setMin] = useState(+(localStorage.getItem('moa.shortsMin') ?? 20));
  const [max, setMax] = useState(+(localStorage.getItem('moa.shortsMax') ?? 60));
  const [rows, setRows] = useState<Row[]>([]);
  const [searched, setSearched] = useState(false);
  const [fill, setFill] = useState(localStorage.getItem('moa.shortsFill') !== '0');
  const [caps, setCaps] = useState(localStorage.getItem('moa.shortsCaps') === '1');
  const [made, setMade] = useState<{ n: number; first?: string } | null>(null);
  const capsReady = hasCaptions(project);

  const find = () => {
    localStorage.setItem('moa.shortsMin', String(min));
    localStorage.setItem('moa.shortsMax', String(max));
    const picks = suggestShorts(project, min, Math.max(min + 5, max));
    setRows((old) => [...old.filter((r) => r.key.startsWith('m')), ...picks.map((p, i) => ({ ...p, on: i < 5, key: 'a' + i + '-' + p.start }))].sort((a, b) => a.start - b.start));
    setSearched(true);
  };

  // optional: Claude picks (user's own API key)
  const [key, setKey] = useState<{ hasKey: boolean; hint: string } | null>(null);
  const [keyBox, setKeyBox] = useState(false);
  const [keyText, setKeyText] = useState('');
  const [asking, setAsking] = useState(false);
  const [claudeErr, setClaudeErr] = useState('');
  useEffect(() => { window.moa.claudeKeyStatus().then(setKey); }, []);
  const saveKey = async (k: string | null) => {
    const st = await window.moa.claudeSetKey(k);
    setKey(st);
    setKeyText('');
    setKeyBox(false);
    return st;
  };
  const askClaude = async (haveKey = !!key?.hasKey) => {
    if (!haveKey) { setKeyBox(true); return; }
    localStorage.setItem('moa.shortsMin', String(min));
    localStorage.setItem('moa.shortsMax', String(max));
    setClaudeErr('');
    setAsking(true);
    try {
      const r = await claudeShorts(project, min, Math.max(min + 5, max));
      if (r.error) { setClaudeErr(r.error); if (/키/.test(r.error)) setKeyBox(true); return; }
      if (!r.picks.length) { setClaudeErr('Claude가 조건에 맞는 구간을 찾지 못했어요. 길이 범위를 넓혀 보세요.'); return; }
      setRows((old) => [...old.filter((x) => x.key.startsWith('m')), ...r.picks.map((p, i) => ({ ...p, on: i < 5, key: 'c' + i + '-' + p.start }))].sort((a, b) => a.start - b.start));
      setSearched(true);
    } finally {
      setAsking(false);
    }
  };
  useEffect(() => { if (capsReady) find(); }, []);

  const addSelection = () => {
    const s = S();
    const ids = new Set([...s.multi, ...(s.selectedId ? [s.selectedId] : [])]);
    const clips = project.tracks.flatMap((t) => t.clips).filter((c) => ids.has(c.id));
    let a: number, b: number;
    if (clips.length) { a = Math.min(...clips.map((c) => c.start)); b = Math.max(...clips.map((c) => c.start + c.duration)); }
    else { a = s.time; b = s.time + 30; }
    setRows((r) => [...r, { start: a, end: b, title: `${project.name} 쇼츠 ${r.length + 1}`, score: 0, on: true, key: 'm' + Date.now() }].sort((x, y) => x.start - y.start));
  };

  // preview: play from the start and stop at the end
  const [playing, setPlaying] = useState<string | null>(null);
  useEffect(() => {
    if (!playing) return;
    const r = rows.find((x) => x.key === playing);
    if (!r) return;
    const off = useStore.subscribe((s) => { if (s.time >= r.end || !s.playing) { if (s.playing) s.setPlaying(false); setPlaying(null); } });
    return off;
  }, [playing]);
  const preview = (r: Row) => {
    if (playing === r.key) { S().setPlaying(false); setPlaying(null); return; }
    S().setTime(r.start);
    S().setPlaying(true);
    setPlaying(r.key);
  };

  const set = (key: string, f: (r: Row) => Row) => setRows((rs) => rs.map((r) => (r.key === key ? f(r) : r)));
  const chosen = rows.filter((r) => r.on);
  const make = async () => {
    S().setPlaying(false);
    localStorage.setItem('moa.shortsFill', fill ? '1' : '0');
    localStorage.setItem('moa.shortsCaps', caps ? '1' : '0');
    S().setBusy({ label: '쇼츠 만드는 중…', progress: 0.5 });
    try {
      const before = new Set(((await window.moa.listProjects()) as { id: string }[]).map((x) => x.id));
      const n = await makeShorts(chosen, { fill, captions: caps });
      const after = (await window.moa.listProjects()) as { id: string; updatedAt: number }[];
      const fresh = after.filter((x) => !before.has(x.id)).sort((a, b) => a.updatedAt - b.updatedAt);
      setMade({ n, first: fresh[0]?.id });
    } finally {
      S().setBusy(null);
    }
  };
  const openFirst = async () => {
    if (!made?.first) return;
    const p = JSON.parse(await window.moa.loadProject(made.first)) as Project;
    onClose();
    S().open(p);
  };

  return (
    <div className="modal-bg" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal shorts-modal">
        <button className="modal-x" onClick={onClose}><Icon name="close" /></button>
        <h2>쇼츠 만들기</h2>
        {made ? (
          <div className="shorts-done">
            <p>쇼츠 <b>{made.n}개</b>를 세로(9:16) 프로젝트로 만들었어요. 첫 화면 '최근 프로젝트'에 있어요.</p>
            <p className="hint">각각 열어서 더 다듬고 내보내면 돼요. 지금 이 프로젝트는 그대로예요.</p>
            <div className="btn-row">
              {made.first && <button className="primary" onClick={openFirst}>첫 번째 쇼츠 열기</button>}
              <button onClick={onClose}>닫기</button>
            </div>
          </div>
        ) : (
          <>
            <p className="hint">골라 둔 구간마다 세로 영상 프로젝트를 하나씩 따로 만들어요. 추천은 자막을 보고, 말이 쉬었다 시작해서 문장이 끝나는 곳을 골라요 (무료, 이 컴퓨터 안에서).</p>
            <div className="shorts-find">
              <label>길이 <input type="number" min={5} value={min} onChange={(e) => setMin(+e.target.value)} /> ~ <input type="number" min={10} value={max} onChange={(e) => setMax(+e.target.value)} /> 초</label>
              <button disabled={!capsReady} onClick={find}><Icon name="sparkle" /> 추천 구간 찾기</button>
              <button className="claude-btn" disabled={!capsReady || asking} onClick={() => askClaude()} title="내 Claude API 키로 Claude가 자막을 읽고 구간과 제목을 골라요 (사용료는 키 주인에게 나와요)"><Icon name="sparkle" /> {asking ? 'Claude가 고르는 중…' : 'Claude로 고르기'}</button>
              <button onClick={addSelection} title="타임라인에서 고른 클립 구간 (없으면 재생 위치부터 30초)"><Icon name="plus" /> 직접 추가</button>
            </div>
            {keyBox && (
              <div className="shorts-note claude-key">
                <b>Claude로 고르기</b>는 내 Claude API 키로 써요. 키는 이 컴퓨터에만 암호화해서 저장돼요.
                <br />사용료는 키를 만든 계정에 나와요 (영상 길이에 따라 한 번에 보통 몇 백 원).
                <div className="btn-row">
                  <input type="password" placeholder="sk-ant-… 키 붙여넣기" value={keyText} onChange={(e) => setKeyText(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
                  <button className="primary" disabled={keyText.trim().length < 10} onClick={async () => { const st = await saveKey(keyText); if (st.hasKey) askClaude(true); }}>저장하고 고르기</button>
                  <button onClick={() => setKeyBox(false)}>닫기</button>
                </div>
                <button className="link" onClick={() => window.moa.claudeOpenConsole()}>키 만들러 가기 (Anthropic 콘솔)</button>
                {key?.hasKey && <button className="link" onClick={() => saveKey(null)}>저장된 키 지우기 ({key.hint})</button>}
              </div>
            )}
            {claudeErr && <p className="hint err">{claudeErr}</p>}
            {key?.hasKey && !keyBox && <p className="hint">Claude 키 저장됨 ({key.hint}) · <button className="link" onClick={() => setKeyBox(true)}>바꾸기</button></p>}
            {!capsReady && (
              <div className="shorts-note">
                추천은 자막을 보고 골라요. 먼저 텍스트 탭에서 <b>자동 자막</b>을 만들어 주세요.
                <button onClick={() => { S().setLeftTab('text'); onClose(); }}>자동 자막 만들러 가기</button>
                <br />자막 없이도 '직접 추가'로 구간을 넣을 수 있어요.
              </div>
            )}
            {searched && capsReady && !rows.some((r) => !r.key.startsWith('m')) && <p className="hint">조건에 맞는 구간을 찾지 못했어요. 길이 범위를 넓혀 보세요.</p>}
            <div className="shorts-list">
              {rows.map((r, i) => (
                <div key={r.key} className={`shorts-row ${r.on ? 'on' : ''}`}>
                  <input type="checkbox" checked={r.on} onChange={() => set(r.key, (x) => ({ ...x, on: !x.on }))} />
                  <button className="voice-play" title="미리 보기" onClick={() => preview(r)}><Icon name={playing === r.key ? 'pause' : 'play'} size={13} /></button>
                  <span className="shorts-time">{fmtTime(r.start)} ~ {fmtTime(r.end)}<small>{Math.round(r.end - r.start)}초{r.key.startsWith('c') ? ' · Claude' : ''}</small></span>
                  <input className="shorts-title" title={r.reason ?? ''} value={r.title} placeholder={`쇼츠 ${i + 1} 제목`} onChange={(e) => set(r.key, (x) => ({ ...x, title: e.target.value }))} onKeyDown={(e) => e.stopPropagation()} />
                  <button className="mini" title="빼기" onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}><Icon name="close" size={12} /></button>
                </div>
              ))}
            </div>
            <div className="shorts-opts">
              <div className="seg">
                <button className={fill ? 'on' : ''} onClick={() => setFill(true)}>세로 꽉 채움 (양옆 잘림)</button>
                <button className={!fill ? 'on' : ''} onClick={() => setFill(false)}>전체 보이게 (위아래 여백)</button>
              </div>
              <label className="check"><input type="checkbox" checked={caps} onChange={(e) => setCaps(e.target.checked)} /> 쇼츠에도 자막 넣기</label>
            </div>
            <button className="wide-btn primary" disabled={!chosen.length} onClick={make}><Icon name="ratio" /> 쇼츠 {chosen.length}개 만들기</button>
          </>
        )}
      </div>
    </div>
  );
}
