import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../model/store';
import { canReplace, closeFind, findHits, FindScope, goToHit, Hit, openHit, replaceHits, useFind } from '../lib/find';
import { fmtTime } from '../lib/util';
import { Icon } from './icons';

const ROW = 38;
const SCOPES: [FindScope, string][] = [['all', '전체'], ['text', '자막·글자'], ['media', '영상·소리 파일']];
const KIND_ICON = { text: 'text', board: 'board', media: 'media', other: 'sparkle' } as const;

/** ⌘F: find clips by their words and replace them; sits beside the timeline like Final Cut's index */
export function FindPanel() {
  return useFind((s) => s.open) ? <Inner /> : null;
}

function Inner() {
  const project = useStore((s) => s.project!);
  const nested = useStore((s) => s.nest.length > 0);
  const query = useFind((s) => s.query);
  const tick = useFind((s) => s.tick);
  const [to, setTo] = useState('');
  const [scope, setScope] = useState<FindScope>('all');
  const [exact, setExact] = useState(false);
  const [cur, setCur] = useState<string | null>(null);
  const [scroll, setScroll] = useState({ top: 0, h: 300 });
  const box = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);

  const hits = useMemo(() => findHits(project, query, scope, exact), [project, query, scope, exact]);
  const searching = !!query.trim();
  const at = hits.findIndex((h) => h.key === cur);
  const places = hits.reduce((n, h) => n + h.count, 0);
  const ready = searching ? hits.filter(canReplace) : [];

  useEffect(() => { box.current?.focus(); box.current?.select(); }, [tick]);
  useEffect(() => { useFind.setState({ lit: new Set(searching ? hits.map((h) => h.path[0]) : []) }); }, [hits, searching]);
  useEffect(() => { setCur(null); if (list.current) list.current.scrollTop = 0; }, [query, scope, exact]);
  useEffect(() => {
    const el = list.current!;
    const ro = new ResizeObserver(() => setScroll((s) => ({ ...s, h: el.clientHeight })));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const pick = (h: Hit | undefined, all = hits) => {
    setCur(h?.key ?? null);
    if (!h) return;
    goToHit(h);
    const el = list.current, y = all.indexOf(h) * ROW;
    if (el && (y < el.scrollTop || y + ROW > el.scrollTop + el.clientHeight)) el.scrollTop = y - el.clientHeight / 2 + ROW / 2;
  };
  /** the first one from the playhead on, or the very first */
  const fromHere = (l: Hit[]) => l.find((h) => h.end > useStore.getState().time + 1e-3) ?? l[0];
  const step = (d: 1 | -1) => {
    if (!hits.length) return;
    if (at >= 0) return pick(hits[(at + d + hits.length) % hits.length]);
    if (d > 0) return pick(fromHere(hits));
    const t = useStore.getState().time;
    pick(hits.filter((h) => h.t < t - 1e-3).at(-1) ?? hits[hits.length - 1]);
  };

  const replaceOne = () => {
    if (!ready.length) return;
    const now = ready.findIndex((h) => h.key === cur);
    if (now < 0) return pick(fromHere(ready)); // show it first, change it on the next press
    const later = [...ready.slice(now + 1), ...ready.slice(0, now)].map((h) => h.key);
    replaceHits([ready[now]], query, to, exact);
    const left = findHits(useStore.getState().project!, query, scope, exact);
    const next = later.map((k) => left.find((h) => h.key === k)).find(Boolean);
    if (next) pick(next, left);
    else useStore.getState().showToast('모두 바꿨어요. 더 바꿀 곳이 없어요');
  };
  const replaceAll = () => {
    const shut = hits.filter((h) => h.locked && (h.clip.text || h.clip.board)).length;
    const r = replaceHits(ready, query, to, exact);
    // so that ⌘Z takes back the change, not the typing
    (document.activeElement as HTMLElement | null)?.blur();
    const undo = window.moa.platform === 'darwin' ? '⌘Z' : 'Ctrl+Z';
    useStore.getState().showToast(`클립 ${r.clips}개에서 ${r.places}곳을 바꿨어요 (${undo}로 되돌리기)`
      + (r.empty ? ` · 글자가 모두 지워진 클립 ${r.empty}개` : '') + (shut ? ` · 잠긴 트랙 ${shut}개는 그대로` : ''));
  };
  const keys = (enter: (back: boolean) => void) => (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter') { e.preventDefault(); enter(e.shiftKey); }
    else if (e.key === 'Escape') { e.preventDefault(); closeFind(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); step(e.key === 'ArrowDown' ? 1 : -1); }
  };
  /** buttons give the keyboard back to the timeline */
  const press = (fn: () => void) => (e: React.MouseEvent<HTMLButtonElement>) => { e.currentTarget.blur(); fn(); };

  const first = Math.max(0, Math.floor(scroll.top / ROW) - 4);
  const shown = hits.slice(first, first + Math.ceil(scroll.h / ROW) + 8);
  return (
    <div className="find-panel">
      <div className="find-row">
        <input ref={box} className="find-input" placeholder="찾을 글자" value={query} spellCheck={false}
          onChange={(e) => useFind.setState({ query: e.target.value })} onKeyDown={keys((back) => step(back ? -1 : 1))} />
        <span className="find-count">{searching ? (hits.length ? `${at >= 0 ? at + 1 : '–'} / ${hits.length}` : '없음') : ''}</span>
        <button className="icon-btn" title="이전 (⇧Enter)" disabled={!hits.length} onClick={press(() => step(-1))}>▲</button>
        <button className="icon-btn" title="다음 (Enter)" disabled={!hits.length} onClick={press(() => step(1))}>▼</button>
        <button className="icon-btn find-close" title="닫기 (Esc)" onClick={closeFind}><Icon name="close" size={14} /></button>
      </div>
      <div className="find-row">
        <input className="find-to" placeholder="바꿀 글자 (비우면 지워져요)" value={to} spellCheck={false}
          onChange={(e) => setTo(e.target.value)} onKeyDown={keys(() => replaceOne())} />
        <button className="find-one" title="지금 고른 클립의 글자를 바꾸고 다음으로 가요 (Enter)" disabled={!ready.length} onClick={press(replaceOne)}>바꾸기</button>
        <button className="find-all" title="찾은 자막·글자·표를 한 번에 바꿔요. 파일 이름은 바뀌지 않아요" disabled={!ready.length} onClick={replaceAll}>모두 바꾸기</button>
      </div>
      <div className="find-row find-opts">
        {SCOPES.map(([id, name]) => <button key={id} className={scope === id ? 'on' : ''} onClick={press(() => setScope(id))}>{name}</button>)}
        <button className={exact ? 'on' : ''} title="영어 대문자와 소문자를 구분해서 찾기" onClick={press(() => setExact(!exact))}>Aa</button>
      </div>
      <div className="find-list" ref={list} onScroll={(e) => { const top = e.currentTarget.scrollTop; setScroll((s) => ({ ...s, top })); }}>
        <div style={{ height: hits.length * ROW, position: 'relative' }}>
          {shown.map((h, i) => (
            <div key={h.key} className={`find-hit ${h.key === cur ? 'on' : ''}`} style={{ top: (first + i) * ROW, height: ROW }}
              title={h.inside.length ? '두 번 누르면 묶음 클립 안으로 들어가요' : undefined}
              onClick={() => pick(h)} onDoubleClick={() => { if (h.inside.length) openHit(h); }}>
              <span className="find-time">{fmtTime(h.t, project.fps, true)}</span>
              <Icon name={KIND_ICON[h.kind]} size={13} />
              <span className="find-text"><Line h={h} />{h.inside.length > 0 && <small>⧉ {h.inside.join(' › ')} 안</small>}</span>
              {h.count > 1 && <em>{h.count}곳</em>}
              {h.locked && <Icon name="lock" size={12} />}
            </div>
          ))}
        </div>
        {searching && !hits.length && <p className="hint">이 글자가 들어 있는 클립이 없어요.{nested ? ' 지금은 열어 둔 묶음 클립 안에서만 찾아요.' : ''}</p>}
      </div>
      {searching && hits.length > 0 && (
        <div className="find-foot">
          <span>클립 {hits.length}개 · {places}곳</span>
          <button className="link" title="찾은 클립을 타임라인에서 한꺼번에 골라요" onClick={press(() => useStore.getState().setMulti([...new Set(hits.map((h) => h.path[0]))]))}>모두 선택</button>
        </div>
      )}
    </div>
  );
}

/** the found line on one row, cut so that the words are in view */
function Line({ h }: { h: Hit }) {
  const from = h.at > 14 ? h.at - 10 : 0;
  return <span className="find-line">{from > 0 && '…'}{h.line.slice(from, h.at)}{h.len > 0 && <mark>{h.line.slice(h.at, h.at + h.len)}</mark>}{h.line.slice(h.at + h.len)}</span>;
}
