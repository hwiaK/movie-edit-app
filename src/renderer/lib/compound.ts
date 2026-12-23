// Compound clips, like Final Cut: ⌥G groups the selected clips into one clip, double-click opens it to edit
// the clips inside (the timeline shows a path bar, ⌘[ or the bar goes back), ⇧⌘G breaks it apart again.
import { useStore } from '../model/store';
import { Clip, CompoundDef, Project, Track } from '../model/types';
import { defOf } from '../model/compound';
import { makeClip, makeTrack, projectDuration } from '../model/defaults';
import { cleanupTracks, closeGaps, findClip, freeTrack, resolveOverlaps, sortTrack } from '../model/ops';
import { uid } from './util';

const S = () => useStore.getState();

/** parents of the compound clips that are open, outermost first */
interface Level { parent: Project; clipId: string; past: Project[]; future: Project[]; time: number }
let stack: Level[] = [];
const levels = () => (stack = stack.slice(0, S().nest.length));

const mainOf = (p: { tracks: Track[] }) => p.tracks.find((t) => t.kind === 'video');

/** a track of `kind` with room at [start, start+dur), never the (magnetic) main track */
function freeLayer(p: Project, kind: Track['kind'], start: number, dur: number): Track {
  const main = mainOf(p);
  const t = freeTrack(p, kind, start, dur);
  if (t !== main) return t;
  const n = makeTrack(kind);
  p.tracks.push(n);
  return n;
}

function selectedIds() {
  const s = S();
  return [...new Set([...s.multi, ...(s.selectedId ? [s.selectedId] : [])])];
}

/** ⌥G: the selected clips become one compound clip */
export function makeCompound() {
  const p0 = S().project;
  if (!p0) return;
  const ids = new Set(selectedIds());
  const picked = p0.tracks.flatMap((t) => t.clips.filter((c) => ids.has(c.id)).map((c) => ({ c, t })));
  if (!picked.length) return S().showToast('묶을 클립을 먼저 골라 주세요 (여러 개는 ⌘ 누르고 클릭하거나 드래그로 선택)');
  const a = Math.min(...picked.map((x) => x.c.start));
  const b = Math.max(...picked.map((x) => x.c.start + x.c.duration));
  const main0 = mainOf(p0)!;
  const onMain = picked.some((x) => x.t === main0);
  // the main track is magnetic: only clips next to each other can become one
  if (onMain && main0.clips.some((c) => !ids.has(c.id) && c.start < b - 1e-4 && c.start + c.duration > a + 1e-4)) {
    return S().showToast('메인 트랙에서는 붙어 있는 클립만 묶을 수 있어요. 사이에 있는 클립도 함께 골라 주세요');
  }
  const count = Object.keys(p0.compounds ?? {}).length;
  let newId = '';
  S().update((p) => {
    const main = mainOf(p)!;
    // inner tracks keep the clips' layers; the inner timeline starts at 0
    const inner: Track[] = [];
    const innerMain = makeTrack('video', '메인');
    inner.push(innerMain);
    let dest: Track | null = null;
    for (const t of p.tracks) {
      const mine = t.clips.filter((c) => ids.has(c.id));
      if (!mine.length) continue;
      const it = t === main ? innerMain : { ...makeTrack(t.kind, t.name), muted: t.muted, hidden: t.hidden };
      for (const c of mine) it.clips.push({ ...c, start: c.start - a });
      sortTrack(it);
      if (t !== main) inner.push(it);
      if (!dest && t.kind !== 'audio') dest = t;
      t.clips = t.clips.filter((c) => !ids.has(c.id));
    }
    if (onMain) dest = main;
    if (!dest) dest = p.tracks.find((t) => t.clips.length === 0 && t.kind === 'audio') ?? null;
    const allAudio = picked.every((x) => x.t.kind === 'audio');
    const def: CompoundDef = { id: uid('cp_'), name: `묶음 ${count + 1}`, tracks: inner, length: b - a };
    p.compounds = { ...(p.compounds ?? {}), [def.id]: def };
    const clip = makeClip({ start: a, duration: b - a, in: 0, speed: 1, compound: { ref: def.id } });
    newId = clip.id;
    let target: Track = dest ?? freeLayer(p, allAudio ? 'audio' : 'video', a, b - a);
    if (target !== main && target.clips.some((c) => c.start < b - 1e-4 && c.start + c.duration > a + 1e-4)) target = freeLayer(p, target.kind, a, b - a);
    if (!p.tracks.includes(target)) p.tracks.push(target);
    target.clips.push(clip);
    sortTrack(target);
    if (target === main) closeGaps(main);
    cleanupTracks(p);
  });
  S().select(newId);
  S().showToast(`클립 ${picked.length}개를 하나로 묶었어요. 더블클릭하면 안을 고칠 수 있어요 (풀기 ⇧⌘G)`);
}

/** ⇧⌘G: puts the clips inside back on the timeline */
export function breakApart(clipId?: string) {
  const p0 = S().project;
  if (!p0) return;
  const ids = clipId ? [clipId] : selectedIds();
  const targets = ids.map((id) => findClip(p0, id)?.clip).filter((c): c is Clip => !!c?.compound);
  if (!targets.length) return S().showToast('풀 묶음 클립을 골라 주세요');
  const back: string[] = [];
  S().update((p) => {
    for (const t0 of targets) {
      const f = findClip(p, t0.id);
      if (!f) continue;
      const c = f.clip;
      const main = mainOf(p)!;
      const onMain = f.track === main;
      f.track.clips.splice(f.index, 1);
      const shift = c.start - c.in;
      const from = c.in, to = c.in + c.duration;
      (defOf(p, c)?.tracks ?? []).forEach((it, k) => {
        for (const ic of it.clips) {
          const s = Math.max(ic.start, from), e = Math.min(ic.start + ic.duration, to);
          if (e - s < 0.05) continue;
          const cut = s - ic.start;
          const n: Clip = structuredClone(ic);
          n.id = uid('c_');
          n.start = s + shift;
          n.duration = e - s;
          n.volume = ic.volume * c.volume;
          if (cut > 0) {
            if (n.mediaId || n.compound) n.in = ic.in + cut * ic.speed;
            for (const key of Object.keys(n.keyframes) as (keyof Clip['keyframes'])[]) n.keyframes[key] = n.keyframes[key]!.map((x) => ({ ...x, t: x.t - cut }));
            n.transition = undefined;
          }
          back.push(n.id);
          if (k === 0 && onMain) { main.clips.push(n); continue; }
          const kind = it.kind === 'video' && !(n.mediaId || n.compound) ? (n.text || n.board ? 'text' : it.kind) : it.kind;
          const tr = freeLayer(p, k === 0 ? 'video' : kind, n.start, n.duration);
          if (!p.tracks.includes(tr)) p.tracks.push(tr);
          tr.clips.push(n);
          sortTrack(tr);
        }
      });
      if (onMain) closeGaps(main);
    }
    cleanupTracks(p);
  });
  S().setMulti(back);
  S().showToast('묶음을 풀었어요');
}

/** double-click: edit the clips inside a compound clip */
export function openCompound(clipId: string) {
  const s = S();
  const p = s.project;
  const c = p ? findClip(p, clipId)?.clip : null;
  const def = p && c ? defOf(p, c) : undefined;
  if (!p || !c || !def) return;
  levels();
  stack.push({ parent: p, clipId, past: s.past, future: s.future, time: s.time });
  const inner: Project = { ...p, name: def.name, tracks: structuredClone(def.tracks), markers: [] };
  if (!mainOf(inner)) inner.tracks.unshift(makeTrack('video', '메인'));
  const uses = allClips(p).filter((x) => x.compound?.ref === def.id).length;
  useStore.setState({
    project: inner, past: [], future: [], selectedId: null, multi: [], playing: false, skim: null,
    time: Math.max(0, Math.min(s.time - c.start + c.in, def.length)),
    nest: [...s.nest, def.name],
  });
  if (uses > 1) S().showToast(`이 묶음을 쓰는 클립 ${uses}개에 고친 내용이 모두 들어가요`);
}

function allClips(p: Project): Clip[] {
  return [...p.tracks.flatMap((t) => t.clips), ...Object.values(p.compounds ?? {}).flatMap((d) => d.tracks.flatMap((t) => t.clips))];
}

/** writes the open compound's tracks back into its parent and returns the parent */
function mergeUp(level: Level, inner: Project): Project {
  const parent = structuredClone(level.parent);
  const f = findClip(parent, level.clipId);
  const def = f ? defOf(parent, f.clip) : undefined;
  if (!f || !def) return parent;
  const oldLen = def.length;
  const len = Math.max(0.1, projectDuration(inner));
  // compounds made or changed inside, then this one's new contents
  parent.compounds = { ...(parent.compounds ?? {}), ...structuredClone(inner.compounds ?? {}) };
  parent.compounds[def.id] = { ...def, tracks: structuredClone(inner.tracks), length: len };
  parent.media = inner.media; // media imported while inside
  // every clip that shows this compound follows its new length
  for (const t of [...parent.tracks, ...Object.values(parent.compounds).flatMap((d) => d.tracks)]) {
    let changed = false;
    for (const c of t.clips) {
      if (c.compound?.ref !== def.id) continue;
      const showedEnd = c.in + c.duration >= oldLen - 0.05;
      c.in = Math.min(c.in, Math.max(0, len - 0.1));
      const d = showedEnd && c.id === level.clipId ? len - c.in : Math.min(c.duration, len - c.in);
      if (Math.abs(d - c.duration) > 1e-6) { c.duration = Math.max(0.1, d); changed = true; }
    }
    if (changed && t === mainOf(parent)) closeGaps(t);
  }
  if (f.track !== mainOf(parent)) resolveOverlaps(f.track, f.clip.id);
  parent.updatedAt = Date.now();
  return parent;
}

/** back to the timeline that holds the open compound clip */
export function closeCompound() {
  const ls = levels();
  const level = ls.pop();
  const s = S();
  if (!level || !s.project) return;
  const changed = s.past.length > 0;
  const parent = mergeUp(level, s.project);
  const f = findClip(parent, level.clipId);
  useStore.setState({
    project: parent,
    // the whole edit inside can be undone in one step
    past: changed ? [...level.past, level.parent] : level.past,
    future: changed ? [] : level.future,
    dirty: s.dirty || changed,
    selectedId: f ? level.clipId : null, multi: [], playing: false, skim: null,
    time: level.time,
    nest: s.nest.slice(0, -1),
  });
}

export function closeAllCompounds() {
  while (S().nest.length) closeCompound();
}

/** the project as it would be saved: open compound clips merged back into their parents */
export function rootProject(p: Project): Project {
  const ls = levels();
  let cur = p;
  for (let i = ls.length - 1; i >= 0; i--) cur = mergeUp(ls[i], cur);
  return cur;
}
