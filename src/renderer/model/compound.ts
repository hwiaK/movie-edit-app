// Compound clips (Final Cut ⌥G). A compound clip holds its own tracks; it is drawn by rendering those tracks
// into one picture (so its own position, size, flips and filters apply to the whole group), and its sound is
// the sound of the clips inside. For playback and export the inner clips are also "flattened" onto the parent
// timeline (ids `<compound id>/<inner id>`), so video players, decoders and the audio mix work as before.
import { Clip, CompoundDef, Project, Track } from './types';
import { multiplyKeys } from './volume';

/** the contents of compound clip `c` */
export function defOf(p: { compounds?: Record<string, CompoundDef> }, c: Clip): CompoundDef | undefined {
  return c.compound ? p.compounds?.[c.compound.ref] : undefined;
}

export const SEP = '/';

/** clip `ic` (inner time) seen through window [from, to) of the inner timeline, moved by `shift`; null if outside */
function clipWindow(ic: Clip, from: number, to: number, shift: number, prefix: string, hasMedia: boolean): Clip | null {
  const s = Math.max(ic.start, from), e = Math.min(ic.start + ic.duration, to);
  if (e - s < 1e-4) return null;
  const cut = s - ic.start;
  const c: Clip = { ...ic, id: prefix + ic.id, start: s + shift, duration: e - s };
  if (cut > 0) {
    if (hasMedia || ic.compound) c.in = ic.in + cut * ic.speed;
    // keyframes are in clip time: move them with the cut
    if (Object.keys(ic.keyframes).length) {
      const kf: Clip['keyframes'] = {};
      for (const [k, list] of Object.entries(ic.keyframes)) kf[k as keyof Clip['keyframes']] = list!.map((x) => ({ ...x, t: x.t - cut }));
      c.keyframes = kf;
    }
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

/** inner clips of compound `c` placed on the parent timeline (recursively), with the compound's volume and on/off */
function flatTracks(p: Project, c: Clip, parentTrack: Track): Track[] {
  const prefix = c.id + SEP;
  const shift = c.start - c.in;
  const out: Track[] = [];
  for (const t of defOf(p, c)?.tracks ?? []) {
    const clips: Clip[] = [];
    let nested: Track[] = [];
    for (const ic of t.clips) {
      const hasMedia = !!ic.mediaId && p.media.find((m) => m.id === ic.mediaId)?.kind !== 'image';
      const w = clipWindow(ic, c.in, c.in + c.duration, shift, prefix, hasMedia);
      if (!w) continue;
      w.volume = ic.volume * c.volume;
      if (c.keyframes.volume?.length) {
        const at = w.start - c.start;
        w.keyframes = { ...w.keyframes, volume: multiplyKeys(w.keyframes.volume, c.keyframes.volume.map((k) => ({ ...k, t: k.t - at }))) };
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
