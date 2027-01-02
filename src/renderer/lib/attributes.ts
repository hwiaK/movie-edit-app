import { useStore } from '../model/store';
import { Clip, Project } from '../model/types';
import { afterOf, beforeOf, setTransition } from '../model/transition';
import { closeGaps, findClip, followMain, mediaOf, prevAdjacent, resolveOverlaps, setSpeed } from '../model/ops';

const S = () => useStore.getState();

export type AttrCat =
  | 'transform' | 'fit' | 'filter' | 'chroma' | 'mask' | 'blend' | 'anim' | 'transition' | 'speed' | 'audio' | 'voice' | 'text' | 'effect';

export const ATTR_CATS: { id: AttrCat; name: string; detail: string }[] = [
  { id: 'transform', name: '위치·크기·회전·불투명도', detail: '키프레임 포함' },
  { id: 'fit', name: '화면 채우기·자르기·반전', detail: '' },
  { id: 'filter', name: '필터·조정', detail: 'LUT, 밝기, 대비, 채도 등' },
  { id: 'chroma', name: '크로마키', detail: '' },
  { id: 'mask', name: '마스크', detail: '' },
  { id: 'blend', name: '혼합 모드', detail: '' },
  { id: 'anim', name: '애니메이션', detail: '들어오기·나가기' },
  { id: 'transition', name: '전환', detail: '앞 클립과 붙어 있을 때만' },
  { id: 'speed', name: '속도', detail: '' },
  { id: 'audio', name: '볼륨·페이드', detail: '' },
  { id: 'voice', name: '목소리 효과·잡음 제거', detail: '' },
  { id: 'text', name: '글자 모양', detail: '글꼴, 색, 테두리 등 (내용은 그대로)' },
  { id: 'effect', name: '효과 종류·세기', detail: '' },
];

/** which categories the source clip actually has something for */
export function availableCats(src: Clip, p: Project): AttrCat[] {
  const m = mediaOf(p, src);
  const visual = !src.effect && !(m && m.kind === 'audio');
  const sound = !!m && (m.hasAudio || m.kind === 'audio');
  const out: AttrCat[] = [];
  if (visual) out.push('transform', 'blend', 'mask', 'anim');
  if (visual && src.mediaId) out.push('fit', 'filter', 'chroma');
  if (src.compound) out.push('filter', 'speed', 'audio');
  if (src.fill) out.push('filter');
  if (src.sticker && src.sticker.kind !== 'emoji') out.push('filter');
  if (src.transition) out.push('transition');
  if (src.mediaId && m?.kind !== 'image') out.push('speed');
  if (sound) out.push('audio', 'voice');
  if (src.text) out.push('text');
  if (src.effect) out.push('effect');
  return ATTR_CATS.map((c) => c.id).filter((id) => out.includes(id));
}

/** categories checked by default (the ones the user most likely changed) */
export function defaultCats(src: Clip, p: Project): AttrCat[] {
  const av = availableCats(src, p);
  const changed: AttrCat[] = [];
  const t = src.transform;
  if (t.x !== 0.5 || t.y !== 0.5 || t.scale !== 1 || t.rotation !== 0 || t.opacity !== 1 || Object.keys(src.keyframes).some((k) => k !== 'volume')) changed.push('transform');
  if (src.fit !== 'fit' || src.flipH || src.flipV || src.crop.l || src.crop.r || src.crop.t || src.crop.b) changed.push('fit');
  const f = src.filter;
  if (f.preset || f.lut || f.brightness || f.contrast || f.saturation || f.temperature || f.hue || f.blur || f.vignette) changed.push('filter');
  if (src.chroma) changed.push('chroma');
  if (src.mask) changed.push('mask');
  if (src.blend) changed.push('blend');
  if (src.animIn || src.animOut || src.loop) changed.push('anim');
  if (src.transition) changed.push('transition');
  if (src.speed !== 1) changed.push('speed');
  if (src.volume !== 1 || src.keyframes.volume?.length || src.fadeIn || src.fadeOut) changed.push('audio');
  if (src.voice) changed.push('voice');
  if (src.text) changed.push('text');
  if (src.effect) changed.push('effect');
  const pick = av.filter((c) => changed.includes(c));
  return pick.length ? pick : av;
}

export function copyAttributes() {
  const { project, selectedId } = S();
  const f = project && findClip(project, selectedId);
  if (!f) return S().showToast('설정을 복사할 클립을 먼저 선택해주세요');
  S().setAttrSource(structuredClone(f.clip));
  S().showToast('이 클립의 설정을 복사했어요. 다른 클립을 고르고 "설정 붙여넣기"를 누르세요');
}

export function openPasteAttributes() {
  if (!S().attrSource) return S().showToast('먼저 클립을 고르고 "설정 복사"(⌘C)를 해주세요');
  S().setAttrDialog(true);
}

export type AttrTarget = 'selected' | 'track' | 'visual' | 'text' | 'all';

/** the clips a paste will change */
export function targetIds(p: Project, target: AttrTarget, srcId: string, selected: string[]): string[] {
  const all = p.tracks.flatMap((t) => t.clips.map((c) => ({ c, t })));
  let list: { c: Clip; t: (typeof p.tracks)[number] }[];
  if (target === 'selected') list = all.filter((x) => selected.includes(x.c.id));
  else if (target === 'track') {
    const tr = p.tracks.find((t) => t.clips.some((c) => c.id === srcId));
    list = all.filter((x) => x.t === tr);
  } else if (target === 'visual') list = all.filter((x) => (x.t.kind === 'video') && mediaOf(p, x.c)?.kind !== 'audio');
  else if (target === 'text') list = all.filter((x) => !!x.c.text);
  else list = all.filter((x) => !x.c.effect);
  return list.filter((x) => x.c.id !== srcId && !x.t.locked).map((x) => x.c.id);
}

/** copies the chosen settings from the source clip onto every target */
export function pasteAttributes(ids: string[], cats: AttrCat[]) {
  const src = S().attrSource;
  if (!src || !ids.length || !cats.length) return;
  let n = 0;
  S().update((p) => {
    const main = p.tracks.find((t) => t.kind === 'video');
    const touched = new Set<(typeof p.tracks)[number]>();
    for (const id of ids) {
      const f = findClip(p, id);
      if (!f) continue;
      const c = f.clip;
      const m = mediaOf(p, c);
      const clone = <T,>(v: T): T => (v === undefined ? v : structuredClone(v));
      const isVisual = !c.effect && m?.kind !== 'audio';
      if (cats.includes('transform') && isVisual) {
        c.transform = clone(src.transform);
        c.keyframes = { ...clone(src.keyframes), volume: c.keyframes.volume };
        if (!c.keyframes.volume) delete c.keyframes.volume;
      }
      if (cats.includes('fit') && c.mediaId && m?.kind !== 'audio') {
        c.fit = src.fit; c.flipH = src.flipH; c.flipV = src.flipV; c.crop = clone(src.crop);
      }
      if (cats.includes('filter') && (c.mediaId || c.sticker || c.compound || c.fill) && m?.kind !== 'audio') c.filter = clone(src.filter);
      if (cats.includes('chroma') && c.mediaId && m?.kind !== 'audio') c.chroma = clone(src.chroma);
      if (cats.includes('mask') && isVisual) c.mask = clone(src.mask);
      if (cats.includes('blend') && isVisual) c.blend = src.blend;
      if (cats.includes('anim') && isVisual) {
        c.animIn = src.animIn && { ...src.animIn, duration: Math.min(src.animIn.duration, c.duration / 2) };
        c.animOut = src.animOut && { ...src.animOut, duration: Math.min(src.animOut.duration, c.duration / 2) };
        if (!c.text && !src.text) c.loop = clone(src.loop);
      }
      if (cats.includes('transition') && f.track.kind !== 'audio' && (!!c.mediaId || !!c.compound || !!c.fill) && prevAdjacent(f.track, c, p.fps)) {
        const { duration: _d, before: _b, lap: _l, ...look } = src.transition ?? { type: '', duration: 0 };
        setTransition(p, c.id, src.transition ? { ...clone(look), pre: beforeOf(src.transition), post: afterOf(src.transition) } : null);
        touched.add(f.track);
      }
      if (cats.includes('speed') && (c.mediaId || c.compound) && m?.kind !== 'image' && c.speed !== src.speed) {
        setSpeed(p, c, src.speed);
        touched.add(f.track);
      }
      if (cats.includes('audio') && (c.compound || (m && (m.hasAudio || m.kind === 'audio')))) {
        c.volume = src.volume;
        if (src.keyframes.volume) c.keyframes.volume = clone(src.keyframes.volume); else delete c.keyframes.volume;
        c.fadeIn = Math.min(src.fadeIn, c.duration / 2);
        c.fadeOut = Math.min(src.fadeOut, c.duration / 2);
      }
      if (cats.includes('voice') && m && (m.hasAudio || m.kind === 'audio')) {
        // the processed sound file belongs to one media file: same media can share it, others need a new copy
        if (!src.voice) c.voice = undefined;
        else if (c.mediaId === src.mediaId) c.voice = clone(src.voice);
        else pendingVoice.push({ id: c.id, preset: src.voice.preset, denoise: src.voice.denoise });
      }
      if (cats.includes('text') && c.text && src.text) {
        c.text = { ...structuredClone(src.text), content: c.text.content, isCaption: c.text.isCaption };
      }
      if (cats.includes('effect') && c.effect && src.effect) c.effect = clone(src.effect);
      n++;
    }
    for (const t of touched) { if (t === main) { closeGaps(t); followMain(S().project!, p); } else for (const c of t.clips) resolveOverlaps(t, c.id); }
  });
  const jobs = pendingVoice.splice(0);
  S().showToast(`${n}개 클립에 설정을 붙여넣었어요`);
  if (jobs.length) {
    import('./actions').then(async ({ setVoice }) => {
      for (const j of jobs) await setVoice(j.id, j.preset, j.denoise);
    });
  }
}
const pendingVoice: { id: string; preset: string; denoise: boolean }[] = [];
