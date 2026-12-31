// Basic clip effects, like Final Cut's effects browser: flip, rotate, black & white, blur…
// They change the clip itself (not a separate effect layer). Click a tile to apply it to the selected clips,
// double-click works the same, or drag it onto a clip in the timeline. Pressing it again turns it off.
import { useStore } from '../model/store';
import { Clip, Project } from '../model/types';
import { findClip, mediaOf } from '../model/ops';

const S = () => useStore.getState();

export interface ClipFx {
  id: string;
  name: string;
  group: string;
  /** shown on the tile (css for the sample picture) */
  sample: string;
  on: (c: Clip) => boolean;
  toggle: (c: Clip) => void;
}

const near = (a: number, b: number) => Math.abs(a - b) < 1e-3;
const adj = (id: string, name: string, group: string, sample: string, key: 'brightness' | 'contrast' | 'saturation' | 'temperature' | 'blur' | 'vignette', value: number): ClipFx => ({
  id, name, group, sample,
  on: (c) => near(c.filter[key], value),
  toggle: (c) => { c.filter[key] = near(c.filter[key], value) ? 0 : value; },
});

export const CLIP_FX: ClipFx[] = [
  { id: 'flip-h', name: '좌우 뒤집기', group: '기본', sample: 'transform: scaleX(-1)', on: (c) => c.flipH, toggle: (c) => { c.flipH = !c.flipH; } },
  { id: 'flip-v', name: '상하 뒤집기', group: '기본', sample: 'transform: scaleY(-1)', on: (c) => c.flipV, toggle: (c) => { c.flipV = !c.flipV; } },
  {
    id: 'rotate', name: '90° 돌리기', group: '기본', sample: 'transform: rotate(90deg)',
    on: (c) => !near(((c.transform.rotation % 360) + 360) % 360, 0),
    toggle: (c) => { const r = (Math.round(c.transform.rotation / 90) * 90 + 90) % 360; c.transform.rotation = r > 180 ? r - 360 : r; },
  },
  { id: 'fill', name: '화면 꽉 채우기', group: '기본', sample: 'transform: scale(1.35)', on: (c) => c.fit === 'fill', toggle: (c) => { c.fit = c.fit === 'fill' ? 'fit' : 'fill'; } },
  {
    id: 'zoom', name: '살짝 확대', group: '기본', sample: 'transform: scale(1.15)',
    on: (c) => near(c.transform.scale, 1.15), toggle: (c) => { c.transform.scale = near(c.transform.scale, 1.15) ? 1 : 1.15; },
  },
  adj('bw', '흑백', '색', 'filter: grayscale(1)', 'saturation', -1),
  adj('vivid', '색 진하게', '색', 'filter: saturate(1.6)', 'saturation', 0.35),
  adj('bright', '밝게', '색', 'filter: brightness(1.3)', 'brightness', 0.15),
  adj('dark', '어둡게', '색', 'filter: brightness(0.7)', 'brightness', -0.15),
  adj('contrast', '또렷하게', '색', 'filter: contrast(1.35)', 'contrast', 0.2),
  adj('warm', '따뜻하게', '색', 'filter: sepia(0.35) saturate(1.2)', 'temperature', 0.35),
  adj('cool', '차갑게', '색', 'filter: hue-rotate(-20deg) saturate(1.1)', 'temperature', -0.35),
  adj('blur', '흐리게', '흐림·테두리', 'filter: blur(2px)', 'blur', 0.35),
  adj('vignette', '가장자리 어둡게', '흐림·테두리', 'box-shadow: inset 0 0 14px 6px rgba(0,0,0,.85)', 'vignette', 0.6),
];
export const CLIP_FX_GROUPS = [...new Set(CLIP_FX.map((f) => f.group))];

/** clips the effect can go on: pictures and videos (also stickers and boards), not sound or titles */
function visual(p: Project, c: Clip) {
  const m = mediaOf(p, c);
  return !!(c.sticker || c.board || c.compound || c.fill || (m && m.kind !== 'audio'));
}

/** the selected clips that can take a clip effect */
export function fxTargets(p: Project): string[] {
  const s = S();
  const ids = [...new Set([...s.multi, ...(s.selectedId ? [s.selectedId] : [])])];
  return ids.filter((id) => { const f = findClip(p, id); return f && visual(p, f.clip); });
}

/** applies (or, when every target already has it, removes) an effect */
export function applyClipFx(id: string, clipIds?: string[]) {
  const fx = CLIP_FX.find((f) => f.id === id);
  const p = S().project;
  if (!fx || !p) return;
  const ids = clipIds ?? fxTargets(p);
  if (!ids.length) return S().showToast('효과를 넣을 영상이나 사진 클립을 먼저 골라 주세요 (클립에 끌어다 놓아도 돼요)');
  const clips = ids.map((x) => findClip(p, x)?.clip).filter(Boolean) as Clip[];
  const allOn = fx.id !== 'rotate' && clips.every((c) => fx.on(c));
  S().update((q) => {
    for (const cid of ids) {
      const c = findClip(q, cid)?.clip;
      if (!c || !visual(q, c)) continue;
      if (fx.id === 'rotate' || fx.on(c) === allOn) fx.toggle(c);
    }
  });
  S().showToast(fx.id === 'rotate' ? `90° 돌렸어요` : `${fx.name} ${allOn ? '껐어요' : '넣었어요'}${ids.length > 1 ? ` (클립 ${ids.length}개)` : ''}`);
}

/** removes all basic effects from the selected clips */
export function clearClipFx() {
  const p = S().project;
  if (!p) return;
  const ids = fxTargets(p);
  if (!ids.length) return S().showToast('영상이나 사진 클립을 먼저 골라 주세요');
  S().update((q) => {
    for (const cid of ids) {
      const c = findClip(q, cid)?.clip;
      if (!c) continue;
      c.flipH = false; c.flipV = false; c.transform.rotation = 0; c.transform.scale = 1;
      Object.assign(c.filter, { brightness: 0, contrast: 0, saturation: 0, temperature: 0, blur: 0, vignette: 0 });
    }
  });
  S().showToast('기본 효과를 모두 지웠어요');
}
