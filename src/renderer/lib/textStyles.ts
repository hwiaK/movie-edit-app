// Saved title / caption looks ("내 자막 스타일"), like saved titles in Final Cut:
// save a text clip's look and place once, then double-click it in the text tab (or drag it onto a text clip)
// to give the selected text clips that look. With nothing selected, double-click adds a new text in that style.
import { useEffect, useState } from 'react';
import { useStore } from '../model/store';
import { Clip, Project } from '../model/types';
import { findClip } from '../model/ops';
import { SavedTextStyle, savedTextStyles, setSavedTextStyles } from './prefs';
import { addText } from './actions';

const S = () => useStore.getState();

export function saveTextStyle(clip: Clip, name?: string): SavedTextStyle | null {
  if (!clip.text) return null;
  const list = savedTextStyles();
  const { content: _c, isCaption: _i, ...style } = clip.text;
  const st: SavedTextStyle = {
    id: 's' + Date.now().toString(36),
    name: (name ?? '').trim() || `${clip.text.isCaption ? '자막' : '타이틀'} 스타일 ${list.length + 1}`,
    style,
    pos: { x: clip.transform.x, y: clip.transform.y, scale: clip.transform.scale },
  };
  setSavedTextStyles([...list, st]);
  window.dispatchEvent(new Event('moa-text-styles'));
  return st;
}

export function renameTextStyle(id: string, name: string) {
  setSavedTextStyles(savedTextStyles().map((x) => (x.id === id ? { ...x, name: name.trim() || x.name } : x)));
  window.dispatchEvent(new Event('moa-text-styles'));
}

export function removeTextStyle(id: string) {
  setSavedTextStyles(savedTextStyles().filter((x) => x.id !== id));
  window.dispatchEvent(new Event('moa-text-styles'));
}

function put(c: Clip, st: SavedTextStyle) {
  c.text = { ...c.text!, ...st.style, content: c.text!.content, isCaption: c.text!.isCaption };
  if (st.pos) {
    c.transform.x = st.pos.x;
    c.transform.y = st.pos.y;
    c.transform.scale = st.pos.scale;
    // a saved place wins over old position keyframes
    delete c.keyframes.x;
    delete c.keyframes.y;
    delete c.keyframes.scale;
  }
}

export function selectedTextIds(p: Project) {
  const s = S();
  return [...new Set([...s.multi, ...(s.selectedId ? [s.selectedId] : [])])].filter((id) => !!findClip(p, id)?.clip.text);
}

/** gives the selected text clips (or `clipIds`) the saved look; adds a new text when none is selected */
export function applyTextStyle(id: string, clipIds?: string[]) {
  const st = savedTextStyles().find((x) => x.id === id);
  const p = S().project;
  if (!st || !p) return;
  const ids = clipIds ?? selectedTextIds(p);
  if (!ids.length) {
    addText('plain', '텍스트를 입력하세요');
    const nid = S().selectedId;
    if (nid) S().update((q) => { const c = findClip(q, nid)?.clip; if (c) put(c, st); }, false);
    return S().showToast(`"${st.name}" 모양으로 새 글자를 넣었어요`);
  }
  S().update((q) => { for (const cid of ids) { const c = findClip(q, cid)?.clip; if (c?.text) put(c, st); } });
  S().showToast(`"${st.name}" 적용${ids.length > 1 ? ` (${ids.length}개)` : ''}`);
}

/** every caption in the project gets the saved look */
export function applyTextStyleToCaptions(id: string) {
  const p = S().project;
  if (!p) return;
  const ids = p.tracks.flatMap((t) => t.clips).filter((c) => c.text?.isCaption).map((c) => c.id);
  if (!ids.length) return S().showToast('자막이 없어요');
  applyTextStyle(id, ids);
}

export function useSavedTextStyles() {
  const [list, setList] = useState<SavedTextStyle[]>(savedTextStyles);
  useEffect(() => {
    const on = () => setList(savedTextStyles());
    window.addEventListener('moa-text-styles', on);
    return () => window.removeEventListener('moa-text-styles', on);
  }, []);
  return list;
}

