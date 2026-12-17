import React, { useState } from 'react';
import { useStore } from '../model/store';
import { BoardData, BoardKind, Clip, Project } from '../model/types';
import { findClip } from '../model/ops';
import { addBoard } from '../lib/actions';
import { AI_PROMPT_TIP, convertRows, defaultBoard } from '../lib/boards';
import { parseBoardText } from '../lib/boardParse';
import { BOARD_KINDS } from '../render/board';
import { Icon } from './icons';

const S = () => useStore.getState();

export const KIND_ICON: Record<BoardKind, string> = { table: 'kTable', list: 'kList', steps: 'kSteps', bars: 'kBars', pie: 'kPie' };

const KIND_HINT: Record<BoardKind, string> = {
  table: '비교·가격·스펙',
  list: '핵심 요약',
  steps: '방법·과정',
  bars: '숫자 비교',
  pie: '비율·구성',
};

/** makes a board from pasted text; returns false (and says why) when nothing usable was found */
export function boardFromText(text: string, base?: Partial<BoardData>): BoardData | null {
  const parsed = parseBoardText(text);
  if (!parsed || !parsed.rows.length) {
    S().showToast('표나 목록으로 바꿀 내용을 찾지 못했어요');
    return null;
  }
  return defaultBoard(parsed.kind, { ...base, kind: parsed.kind, title: parsed.title, rows: parsed.rows });
}

function PasteBox({ onMake, label }: { onMake: (text: string) => void; label: string }) {
  const [text, setText] = useState('');
  const fromClipboard = async () => {
    try {
      const t = await navigator.clipboard.readText();
      if (!t.trim()) return S().showToast('복사해 둔 글이 없어요');
      onMake(t);
    } catch {
      S().showToast('아래 칸에 붙여넣어(⌘V) 주세요');
    }
  };
  return (
    <div className="board-paste">
      <button className="wide-btn primary" onClick={fromClipboard}><Icon name="paste" /> 복사한 내용으로 {label}</button>
      <textarea
        className="text-input"
        rows={5}
        value={text}
        placeholder={'여기에 붙여넣어도 돼요.\n\n예) | 항목 | A | B |\n예) - 첫 번째 요점\n예) 1월: 120'}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.stopPropagation()}
      />
      <button className="wide-btn" disabled={!text.trim()} onClick={() => { onMake(text); setText(''); }}>붙여넣은 내용으로 {label}</button>
    </div>
  );
}

export function BoardTab() {
  const [copied, setCopied] = useState(false);
  return (
    <div className="board-tab">
      <p className="hint">영상에 보여줄 표·요점 정리·그래프를 만들어요. 넣은 뒤 오른쪽 패널에서 내용과 디자인을 바꿀 수 있어요.</p>
      <div className="board-kinds">
        {BOARD_KINDS.map((k) => (
          <button key={k.id} className={`board-kind kind-${k.id}`} onClick={() => addBoard(defaultBoard(k.id))}>
            <Icon name={KIND_ICON[k.id]} size={26} />
            <b>{k.name}</b>
            <small>{KIND_HINT[k.id]}</small>
          </button>
        ))}
      </div>
      <h4>붙여넣어 만들기</h4>
      <p className="hint">ChatGPT·Claude 같은 AI 채팅의 답, 엑셀·구글 시트·Numbers에서 복사한 칸, 메모장의 목록을 그대로 붙여넣으면 알맞은 모양으로 바꿔 줘요.</p>
      <PasteBox label="만들기" onMake={(t) => { const b = boardFromText(t); if (b) addBoard(b); }} />
      <div className="board-tip">
        <b>AI 채팅에 이렇게 부탁해 보세요</b>
        <p>"(내용)을 영상에 넣을 표로 정리해 줘. 마크다운 표 하나로만 답해 줘."</p>
        <p className="muted">요점이면 "5줄 목록으로", 그래프면 "항목: 숫자 형식으로"라고 하면 돼요.</p>
        <button onClick={async () => { await navigator.clipboard.writeText(AI_PROMPT_TIP).catch(() => null); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
          <Icon name="copy" size={13} /> {copied ? '복사했어요' : '부탁 문장 복사'}
        </button>
      </div>
    </div>
  );
}

// ---------- editing a board (right panel) ----------

function setBoard(id: string, fn: (b: BoardData, c: Clip, p: Project) => void, history = true) {
  S().update((p) => { const f = findClip(p, id); if (f?.clip.board) fn(f.clip.board, f.clip, p); }, history);
}

/** text box that records one undo step per editing session */
function Cell({ value, onChange, placeholder, wide }: { value: string; onChange: (v: string) => void; placeholder?: string; wide?: boolean }) {
  return (
    <input
      className={`board-cell ${wide ? 'wide' : ''}`}
      value={value}
      placeholder={placeholder}
      onFocus={() => S().checkpoint()}
      onKeyDown={(e) => e.stopPropagation()}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

export function BoardDataEditor({ clip }: { clip: Clip }) {
  const b = clip.board!;
  const [paste, setPaste] = useState(false);
  const live = (fn: (b: BoardData) => void) => setBoard(clip.id, fn, false);
  const step = (fn: (b: BoardData) => void) => setBoard(clip.id, fn, true);
  const cols = Math.max(1, ...b.rows.map((r) => r.length));
  const two = b.kind === 'bars' || b.kind === 'pie';

  return (
    <div className="board-editor">
      <div className="board-kind-seg">
        {BOARD_KINDS.map((k) => (
          <button key={k.id} className={k.id === b.kind ? 'on' : ''} title={k.name} onClick={() => step((x) => { x.rows = convertRows(x.kind, k.id, x.rows); x.kind = k.id; })}>
            <Icon name={KIND_ICON[k.id]} size={16} />
            <span>{k.short}</span>
          </button>
        ))}
      </div>
      <label className="field">
        <span>제목</span>
        <Cell wide value={b.title} placeholder="제목 (비워 두면 안 보여요)" onChange={(v) => live((x) => { x.title = v; })} />
      </label>

      {b.kind === 'table' ? (
        <div className="board-grid-wrap">
          <table className="board-grid">
            <tbody>
              {b.rows.map((r, i) => (
                <tr key={i} className={i === 0 ? 'head' : ''}>
                  {Array.from({ length: cols }, (_, j) => (
                    <td key={j}><Cell value={r[j] ?? ''} placeholder={i === 0 ? '제목칸' : ''} onChange={(v) => live((x) => { while (x.rows[i].length < cols) x.rows[i].push(''); x.rows[i][j] = v; })} /></td>
                  ))}
                  <td className="row-del">
                    {b.rows.length > 1 && <button title="이 줄 지우기" onClick={() => step((x) => { x.rows.splice(i, 1); })}>×</button>}
                  </td>
                </tr>
              ))}
              <tr className="col-dels">
                {Array.from({ length: cols }, (_, j) => (
                  <td key={j}>{cols > 1 && <button title="이 칸(세로줄) 지우기" onClick={() => step((x) => { x.rows.forEach((r) => r.splice(j, 1)); })}>×</button>}</td>
                ))}
                <td />
              </tr>
            </tbody>
          </table>
          <div className="btn-row">
            <button onClick={() => step((x) => { x.rows.push(Array(cols).fill('')); })}><Icon name="plus" size={13} /> 줄 추가</button>
            <button onClick={() => step((x) => { x.rows.forEach((r, i) => { while (r.length < cols) r.push(''); r.push(i === 0 ? '새 칸' : ''); }); })}><Icon name="plus" size={13} /> 칸 추가</button>
          </div>
        </div>
      ) : (
        <div className="board-items">
          {b.rows.map((r, i) => (
            <div key={i} className="board-item">
              <span className="num">{i + 1}</span>
              <Cell wide={!two} value={r[0] ?? ''} placeholder={two ? '이름' : '내용'} onChange={(v) => live((x) => { x.rows[i][0] = v; })} />
              {two && <Cell value={r[1] ?? ''} placeholder="숫자" onChange={(v) => live((x) => { x.rows[i][1] = v; })} />}
              <button title="위로" disabled={i === 0} onClick={() => step((x) => { const [it] = x.rows.splice(i, 1); x.rows.splice(i - 1, 0, it); })}>↑</button>
              <button title="지우기" disabled={b.rows.length <= 1} onClick={() => step((x) => { x.rows.splice(i, 1); })}>×</button>
            </div>
          ))}
          <button className="wide-btn" onClick={() => step((x) => { x.rows.push(two ? ['', '0'] : ['']); })}><Icon name="plus" size={13} /> 항목 추가</button>
        </div>
      )}

      <button className="wide-btn" onClick={() => setPaste(!paste)}>{paste ? '붙여넣기 닫기' : '복사한 내용으로 바꾸기…'}</button>
      {paste && (
        <PasteBox label="바꾸기" onMake={(t) => {
          const parsed = boardFromText(t);
          if (!parsed) return;
          step((x) => { x.kind = parsed.kind; x.rows = parsed.rows; if (parsed.title) x.title = parsed.title; });
          setPaste(false);
        }} />
      )}
    </div>
  );
}
