import React, { useMemo, useState } from 'react';
import { useStore } from '../model/store';
import { ATTR_CATS, AttrCat, AttrTarget, availableCats, defaultCats, pasteAttributes, targetIds } from '../lib/attributes';
import { selectedIds } from '../lib/actions';
import { mediaOf } from '../model/ops';
import { Icon } from './icons';

/** choose which settings to paste and onto which clips */
export function AttrPasteDialog() {
  const open = useStore((s) => s.attrDialog);
  const src = useStore((s) => s.attrSource);
  const project = useStore((s) => s.project);
  if (!open || !src || !project) return null;
  return <Inner key={src.id} />;
}

function Inner() {
  const src = useStore((s) => s.attrSource)!;
  const project = useStore((s) => s.project)!;
  const close = () => useStore.getState().setAttrDialog(false);
  const avail = useMemo(() => availableCats(src, project), [src]);
  const [cats, setCats] = useState<AttrCat[]>(() => defaultCats(src, project));
  const sel = selectedIds().filter((id) => id !== src.id);
  const [target, setTarget] = useState<AttrTarget>(sel.length ? 'selected' : 'track');
  const ids = targetIds(project, target, src.id, sel);
  const srcName = src.text ? `텍스트 "${src.text.content.slice(0, 12)}"` : src.effect ? '효과' : mediaOf(project, src)?.name ?? '클립';
  const TARGETS: { id: AttrTarget; name: string; show: boolean }[] = [
    { id: 'selected', name: `선택한 클립 (${sel.length}개)`, show: true },
    { id: 'track', name: '같은 트랙의 모든 클립', show: true },
    { id: 'visual', name: '메인·겹친 영상과 사진 전부', show: !src.text && !src.effect },
    { id: 'text', name: '모든 텍스트·자막', show: !!src.text },
    { id: 'all', name: '모든 클립', show: true },
  ];
  const toggle = (c: AttrCat) => setCats((x) => (x.includes(c) ? x.filter((y) => y !== c) : [...x, c]));
  return (
    <div className="modal-bg" onPointerDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="modal attr-modal">
        <button className="modal-x" onClick={close}><Icon name="close" /></button>
        <h2>설정 붙여넣기</h2>
        <p className="muted">복사한 클립: {srcName}</p>
        <h4>붙여넣을 설정</h4>
        <div className="attr-cats">
          {ATTR_CATS.filter((c) => avail.includes(c.id)).map((c) => (
            <label key={c.id} className="check">
              <input type="checkbox" checked={cats.includes(c.id)} onChange={() => toggle(c.id)} />
              <span>{c.name}{c.detail && <small className="muted"> · {c.detail}</small>}</span>
            </label>
          ))}
        </div>
        <div className="btn-row">
          <button onClick={() => setCats(avail)}>모두 선택</button>
          <button onClick={() => setCats([])}>모두 해제</button>
        </div>
        <h4>어디에 붙여넣을까요?</h4>
        <div className="attr-targets">
          {TARGETS.filter((t) => t.show).map((t) => (
            <label key={t.id} className="check">
              <input type="radio" name="attr-target" checked={target === t.id} onChange={() => setTarget(t.id)} /> {t.name}
            </label>
          ))}
        </div>
        {target === 'selected' && !sel.length && <p className="hint">타임라인에서 Shift나 ⌘를 누른 채 클릭하면 여러 클립을 고를 수 있어요.</p>}
        <button className="wide-btn primary" disabled={!ids.length || !cats.length} onClick={() => { pasteAttributes(ids, cats); close(); }}>
          {ids.length}개 클립에 붙여넣기
        </button>
      </div>
    </div>
  );
}
