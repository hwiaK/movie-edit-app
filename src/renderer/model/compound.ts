// Compound clips (Final Cut ⌥G). A compound clip holds its own tracks; it is drawn by rendering those tracks
// into one picture (so its own position, size, flips and filters apply to the whole group), and its sound is
// the sound of the clips inside. For playback and export the inner clips are also "flattened" onto the parent
// timeline (ids `<compound id>/<inner id>`), so video players, decoders and the audio mix work as before.
import { Clip, CompoundDef, Keyframe, Project, Track } from './types';
import { multiplyKeys } from './volume';

/** the contents of compound clip `c` */
export function defOf(p: { compounds?: Record<string, CompoundDef> }, c: Clip): CompoundDef | undefined {
  return c.compound ? p.compounds?.[c.compound.ref] : undefined;
}

export const SEP = '/';

/**
 * clip `ic` (inner time) seen through window [from, to) of the inner timeline, as a clip of the parent timeline:
 * inner time `from` is at `at`, and the inside plays `speed` times as fast. null if outside the window.
 */
export function clipWindow(ic: Clip, from: number, to: number, at: number, speed: number, prefix: string, hasMedia: boolean): Clip | null {
  const s = Math.max(ic.start, from), e = Math.min(ic.start + ic.duration, to);
  if (e - s < 1e-4) return null;
  const cut = s - ic.start;
  const c: Clip = { ...ic, id: prefix + ic.id, start: at + (s - from) / speed, duration: (e - s) / speed };
  if (cut > 0 || speed !== 1) {
    // keyframes are in clip time: move them with the cut
    if (Object.keys(ic.keyframes).length) {
      const kf: Clip['keyframes'] = {};
      for (const [k, list] of Object.entries(ic.keyframes)) kf[k as keyof Clip['keyframes']] = list!.map((x) => ({ ...x, t: (x.t - cut) / speed }));
      c.keyframes = kf;
    }
  }
  if (speed !== 1) {
    const quick = <T extends { duration: number } | undefined>(x: T): T => (x ? { ...x, duration: x.duration / speed } : x);
    c.speed = ic.speed * speed;
    c.fadeIn = ic.fadeIn / speed;
    c.fadeOut = ic.fadeOut / speed;
    c.transition = quick(ic.transition);
    c.animIn = quick(ic.animIn);
    c.animOut = quick(ic.animOut);
  }
  if (cut > 0) {
    if (hasMedia || ic.compound) c.in = ic.in + cut * ic.speed;
    c.transition = undefined;
    c.animIn = undefined;
    c.fadeIn = 0;
  }
  if (e < ic.start + ic.duration - 1e-4) { c.animOut = undefined; c.fadeOut = 0; }
  return c;
}

const viewCache = new WeakMap<Clip, Project>();

/** the inner timeline of compound clip `c` as a project to render (ids prefixed, transparent background) */
export function innerView(parent: Project, c: Clip): Project {
  let v = viewCache.get(c);
  if (v) return v;
  const prefix = c.id + SEP;
  const def = defOf(parent, c);
  v = {
    ...parent,
    background: 'transparent',
    markers: [],
    tracks: (def?.tracks ?? []).map((t) => ({ ...t, id: prefix + t.id, clips: t.clips.map((ic) => ({ ...ic, id: prefix + ic.id })) })),
  };
  viewCache.set(c, v);
  return v;
}

/** how long the clip after `c` lets it show on in a transition */
function tailOf(t: Track, c: Clip, fps: number) {
  const end = c.start + c.duration;
  const next = t.clips.find((x) => x.transition && Math.abs(x.start - end) < 1.5 / fps && x !== c);
  return next?.transition?.duration ?? 0;
}

/** the compound clip's own loudness over its time: its volume line, its fades, and silence after its end */
function envelope(c: Clip, tail: number): Keyframe[] | undefined {
  let keys = c.keyframes.volume?.length ? c.keyframes.volume : undefined;
  if (c.fadeIn > 0) keys = multiplyKeys(keys, [{ t: 0, v: 0 }, { t: c.fadeIn, v: 1 }]);
  if (c.fadeOut > 0) keys = multiplyKeys(keys, [{ t: c.duration - c.fadeOut, v: 1 }, { t: c.duration, v: 0 }]);
  if (tail > 0) keys = multiplyKeys(keys, [{ t: c.duration, v: 1 }, { t: c.duration + 0.002, v: 0 }]);
  return keys;
}

/** inner clips of compound `c` placed on the parent timeline (recursively), with the compound's volume and on/off */
function flatTracks(p: Project, c: Clip, parentTrack: Track): Track[] {
  const prefix = c.id + SEP;
  const def = defOf(p, c);
  const out: Track[] = [];
  const tail = tailOf(parentTrack, c, p.fps);
  const env = envelope(c, tail);
  const to = c.in + (c.duration + tail) * c.speed;
  for (const t of def?.tracks ?? []) {
    const clips: Clip[] = [];
    let nested: Track[] = [];
    for (const ic0 of t.clips) {
      if (ic0.start >= to || ic0.start + ic0.duration + tail * c.speed <= c.in) continue;
      const hasMedia = !!ic0.mediaId && p.media.find((m) => m.id === ic0.mediaId)?.kind !== 'image';
      // a transition after the compound's very end: its last clips stay on screen a little longer
      const ic = tail > 0 && ic0.start + ic0.duration >= def!.length - 0.05 ? { ...ic0, duration: ic0.duration + tail * c.speed } : ic0;
      const w = clipWindow(ic, c.in, to, c.start, c.speed, prefix, hasMedia);
      if (!w) continue;
      w.volume = ic.volume * c.volume;
      if (env) {
        const at = w.start - c.start;
        w.keyframes = { ...w.keyframes, volume: multiplyKeys(w.keyframes.volume, env.map((k) => ({ ...k, t: k.t - at }))) };
      }
      if (c.disabled) w.disabled = true;
      if (w.compound) nested = nested.concat(flatTracks(p, w, t));
      else clips.push(w);
    }
    out.push({ ...t, id: prefix + t.id, clips, muted: t.muted || parentTrack.muted, hidden: t.hidden || parentTrack.hidden }, ...nested);
  }
  return out;
}

const flatCache = new WeakMap<Project, Project>();

/** the project with every compound clip's inner clips added as extra tracks (for players, decoders, audio) */
export function flatten(p: Project): Project {
  if (!p.tracks.some((t) => t.clips.some((c) => c.compound))) return p;
  let f = flatCache.get(p);
  if (f) return f;
  const tracks: Track[] = [];
  for (const t of p.tracks) {
    tracks.push({ ...t, clips: t.clips.filter((c) => !c.compound) });
    for (const c of t.clips) if (c.compound) tracks.push(...flatTracks(p, c, t));
  }
  f = { ...p, tracks };
  flatCache.set(p, f);
  return f;
}

export function hasCompound(p: Project) {
  return p.tracks.some((t) => t.clips.some((c) => c.compound));
}

const partsCache = new WeakMap<Project, Map<string, { c: Clip; t: Track }[]>>();
/** the flattened clips inside compound clip `id` */
export function partsOf(p: Project, id: string): { c: Clip; t: Track }[] {
  const f = flatten(p);
  let map = partsCache.get(f);
  if (!map) {
    map = new Map();
    for (const t of f.tracks) for (const c of t.clips) {
      const i = c.id.indexOf(SEP);
      if (i < 0) continue;
      const k = c.id.slice(0, i);
      const list = map.get(k);
      if (list) list.push({ c, t }); else map.set(k, [{ c, t }]);
    }
    partsCache.set(f, map);
  }
  return map.get(id) ?? [];
}

/** ids of every media file and compound that these clips use, also inside compound clips */
export function usedBy(p: Project, clips: Clip[]) {
  const media = new Set<string>(), compounds = new Set<string>();
  const add = (c: Clip) => {
    for (const id of [c.mediaId, c.lut?.mediaId, c.stab?.mediaId, c.curve?.mediaId]) if (id) media.add(id);
    if (c.compound && !compounds.has(c.compound.ref)) {
      compounds.add(c.compound.ref);
      defOf(p, c)?.tracks.forEach((t) => t.clips.forEach(add));
    }
  };
  clips.forEach(add);
  return { media, compounds };
}
