import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { FONTS } from '../model/defaults';
import { BUNDLED_FONTS } from '../model/fontList';
import { familyOf, localFontFamilies } from '../lib/fonts';

type Item = { name: string; value: string };
type Group = 'basic' | 'ko' | 'en' | 'local';
const GROUPS: { id: Group; name: string }[] = [
  { id: 'ko', name: '한글' },
  { id: 'en', name: '영문' },
  { id: 'basic', name: '기본' },
  { id: 'local', name: '내 컴퓨터' },
];

const CATS = [
  { id: '', name: '모두' }, { id: 'gothic', name: '고딕' }, { id: 'title', name: '굵은 제목' }, { id: 'cute', name: '귀여운' }, { id: 'hand', name: '손글씨' }, { id: 'serif', name: '명조' },
];

export function fontLabel(value: string) {
  return FONTS.find((f) => f.value === value)?.name ?? BUNDLED_FONTS.find((f) => f.value === value)?.name ?? familyOf(value);
}

export function FontPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const [group, setGroup] = useState<Group>(() => (BUNDLED_FONTS.find((f) => f.value === value)?.group ?? 'ko') as Group);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [local, setLocal] = useState<string[] | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const findCurrent = useRef(false); // set on opening: bring the font in use into view, once

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [open]);

  const loadLocal = async () => setLocal(await localFontFamilies());
  useEffect(() => { if (open && group === 'local' && local === null) loadLocal(); }, [open, group]);

  const items: Item[] = useMemo(() => {
    let list: Item[];
    if (group === 'basic') list = FONTS;
    else if (group === 'local') list = (local ?? []).map((f) => ({ name: f, value: `"${f}", sans-serif` }));
    else list = BUNDLED_FONTS.filter((f) => f.group === group && (group !== 'ko' || !cat || f.cat === cat));
    const qq = q.trim().toLowerCase();
    return qq ? list.filter((f) => f.name.toLowerCase().includes(qq) || f.value.toLowerCase().includes(qq)) : list;
  }, [group, local, q, cat]);

  const toggle = () => {
    if (!open) {
      findCurrent.current = true;
      // another text may have been selected since: show the group its font is in
      if (!items.some((f) => f.value === value)) {
        const bundled = BUNDLED_FONTS.find((f) => f.value === value);
        if (bundled) setGroup(bundled.group as Group);
        else if (!FONTS.some((f) => f.value === value)) setGroup('local');
        setCat('');
        setQ('');
      }
    }
    setOpen(!open);
  };
  useLayoutEffect(() => {
    if (!open || !findCurrent.current || (group === 'local' && local === null)) return;
    findCurrent.current = false;
    const list = listRef.current;
    const on = list?.querySelector('.font-item.on');
    if (list && on) list.scrollTop += on.getBoundingClientRect().top - list.getBoundingClientRect().top - (list.clientHeight - on.clientHeight) / 2;
  }, [open, items]);

  const sample = group === 'en' ? 'Hello Movie 123' : group === 'local' ? '가나다 Abc 123' : '가나다라 Abc';
  return (
    <div className="font-picker" ref={ref}>
      <button className="font-current" style={{ fontFamily: value }} onClick={toggle}>
        <span>{fontLabel(value)}</span><span className="caret">▾</span>
      </button>
      {open && (
        <div className="font-pop">
          <div className="seg">
            {GROUPS.map((g) => <button key={g.id} className={group === g.id ? 'on' : ''} onClick={() => setGroup(g.id)}>{g.name}</button>)}
          </div>
          {group === 'ko' && <div className="group-chips">{CATS.map((c) => <button key={c.id} className={c.id === cat ? 'on' : ''} onClick={() => setCat(c.id)}>{c.name}</button>)}</div>}
          <input className="font-search" placeholder="글꼴 찾기" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
          <div className="font-list" ref={listRef}>
            {group === 'local' && local === null && <p className="muted">내 컴퓨터 글꼴을 불러오는 중…</p>}
            {group === 'local' && local !== null && local.length === 0 && (
              <p className="muted">컴퓨터 글꼴을 읽지 못했어요. <button className="link" onClick={() => { setLocal(null); loadLocal(); }}>다시 시도</button></p>
            )}
            {items.map((f) => (
              <button key={f.value} className={`font-item ${f.value === value ? 'on' : ''}`} onClick={() => onChange(f.value)}>
                <span className="font-sample" style={{ fontFamily: f.value }}>{sample}</span>
                <span className="font-name">{f.name}</span>
              </button>
            ))}
          </div>
          {group === 'local' && <p className="muted small-note">내 컴퓨터 글꼴은 이 컴퓨터에서만 보여요. 템플릿을 공유하면 다른 사람에겐 기본 글꼴로 나와요.</p>}
        </div>
      )}
    </div>
  );
}
