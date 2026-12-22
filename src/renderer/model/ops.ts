import { photoDuration } from '../lib/prefs';
import { Clip, Media, Project, Track, TrackKind } from './types';
import { makeClip, makeTrack } from './defaults';
import { uid } from '../lib/util';

export const MIN_CLIP = 0.1;

export function findClip(p: Project, id: string | null) {
  if (!id) return null;
  for (const track of p.tracks) {
    const i = track.clips.findIndex((c) => c.id === id);
    if (i >= 0) return { track, clip: track.clips[i], index: i };
  }
  return null;
}

export const mediaOf = (p: Project, c: Clip | undefined | null): Media | undefined =>
  c?.mediaId ? p.media.find((m) => m.id === c.mediaId) : undefined;

/** longest timeline duration a media clip may have from its current in-point */
export function maxDuration(p: Project, c: Clip) {
  if (c.compound) return (p.compounds?.[c.compound.ref]?.length ?? c.in + c.duration) - c.in;
  const m = mediaOf(p, c);
  if (!m || m.kind === 'image') return Infinity;
  return (m.duration - c.in) / c.speed;
}

export function sortTrack(t: Track) {
  t.clips.sort((a, b) => a.start - b.start);
}

/** keeps `fixedId` where it is and pushes later overlapping clips to the right */
export function resolveOverlaps(t: Track, fixedId: string) {
  const fixed = t.clips.find((c) => c.id === fixedId);
  if (!fixed) return;
  const eps = 1e-4;
  // a clip that starts before the fixed one and overlaps it: snap the fixed clip after it
  for (const c of t.clips) {
    if (c === fixed) continue;
    if (c.start < fixed.start - eps && c.start + c.duration > fixed.start + eps) fixed.start = c.start + c.duration;
  }
  sortTrack(t);
  const idx = t.clips.indexOf(fixed);
  let end = fixed.start + fixed.duration;
  for (let i = idx + 1; i < t.clips.length; i++) {
    const c = t.clips[i];
    if (c.start < end - eps) c.start = end;
    end = c.start + c.duration;
  }
  sortTrack(t);
}

export function trackFor(p: Project, kind: TrackKind, preferId?: string | null): Track {
  if (preferId) {
    const t = p.tracks.find((x) => x.id === preferId && x.kind === kind);
    if (t) return t;
  }
  const existing = p.tracks.find((x) => x.kind === kind);
  if (existing) return existing;
  return addTrack(p, kind);
}

/** visual tracks go above all other visual tracks; audio tracks at the end */
export function addTrack(p: Project, kind: TrackKind, name?: string): Track {
  const t = makeTrack(kind, name);
  p.tracks.push(t);
  return t;
}

/** finds a track of `kind` with free room at [start, start+dur), creating one if needed */
export function freeTrack(p: Project, kind: TrackKind, start: number, dur: number): Track {
  for (const t of p.tracks) {
    if (t.kind !== kind || t.locked) continue;
    if (!t.clips.some((c) => c.start < start + dur - 1e-4 && c.start + c.duration > start + 1e-4)) return t;
  }
  return addTrack(p, kind);
}

export function trackEnd(t: Track) {
  return t.clips.reduce((m, c) => Math.max(m, c.start + c.duration), 0);
}

export function clipForMedia(m: Media, start: number): Clip {
  return makeClip({
    start,
    mediaId: m.id,
    duration: m.kind === 'image' ? photoDuration() : m.duration,
    fit: 'fit',
  });
}

/** split clip at timeline time t; returns id of the new right-hand clip */
export function splitClip(p: Project, id: string, t: number): string | null {
  const f = findClip(p, id);
  if (!f) return null;
  const c = f.clip;
  const lt = t - c.start;
  if (lt < MIN_CLIP || c.duration - lt < MIN_CLIP) return null;
  const right: Clip = structuredClone(c);
  right.id = uid('c_');
  right.start = t;
  right.duration = c.duration - lt;
  right.in = c.in + lt * c.speed;
  right.curve = undefined;
  c.curve = undefined;
  right.transition = undefined;
  right.animIn = undefined;
  right.fadeIn = 0;
  c.duration = lt;
  c.animOut = undefined;
  c.fadeOut = 0;
  // split keyframes between the two halves
  for (const k of Object.keys(c.keyframes) as (keyof Clip['keyframes'])[]) {
    const all = c.keyframes[k] ?? [];
    c.keyframes[k] = all.filter((x) => x.t <= lt);
    right.keyframes[k] = all.filter((x) => x.t >= lt).map((x) => ({ ...x, t: x.t - lt }));
    if (!c.keyframes[k]!.length) delete c.keyframes[k];
    if (!right.keyframes[k]!.length) delete right.keyframes[k];
  }
  f.track.clips.splice(f.index + 1, 0, right);
  return right.id;
}

export function removeClip(p: Project, id: string, ripple = false) {
  const f = findClip(p, id);
  if (!f) return;
  f.track.clips.splice(f.index, 1);
  if (ripple) for (const c of f.track.clips) if (c.start > f.clip.start) c.start = Math.max(0, c.start - f.clip.duration);
  cleanupTracks(p);
}

/**
 * moves a visual track one layer up (+1) or down (-1) among the visual tracks.
 * The main track stays the lowest video track, so other video tracks can't go below it.
 */
export function moveTrackLayer(p: Project, id: string, dir: 1 | -1): boolean {
  const main = p.tracks.find((t) => t.kind === 'video');
  const t = p.tracks.find((x) => x.id === id);
  if (!t || t.kind === 'audio' || t === main) return false;
  const visual = p.tracks.filter((x) => x.kind !== 'audio');
  const i = visual.indexOf(t);
  const j = i + dir;
  if (j < 0 || j >= visual.length) return false;
  const other = visual[j];
  if (other === main && t.kind === 'video') return false;
  const ai = p.tracks.indexOf(t), bi = p.tracks.indexOf(other);
  p.tracks[ai] = other;
  p.tracks[bi] = t;
  return true;
}

/** moves a track to where another track is (dragging a track by its name). The main track stays at the bottom of the picture. */
export function moveTrackTo(p: Project, id: string, targetId: string): boolean {
  const main = p.tracks.find((t) => t.kind === 'video');
  const t = p.tracks.find((x) => x.id === id);
  const o = p.tracks.find((x) => x.id === targetId);
  if (!t || !o || t === o || t === main) return false;
  if ((t.kind === 'audio') !== (o.kind === 'audio')) return false;
  const from = p.tracks.indexOf(t), to = p.tracks.indexOf(o);
  p.tracks.splice(from, 1);
  const oi = p.tracks.indexOf(o);
  // dropping on the main track = lowest layer just above it
  p.tracks.splice(o === main ? oi + 1 : from > to ? oi : oi + 1, 0, t);
  // nothing visual may sit under the main track
  const mi = p.tracks.indexOf(main!);
  const under = p.tracks.slice(0, mi).filter((x) => x.kind !== 'audio');
  if (under.length) {
    p.tracks = p.tracks.filter((x) => !under.includes(x));
    p.tracks.splice(p.tracks.indexOf(main!) + 1, 0, ...under);
  }
  return true;
}

/** can this clip go on that track? Visual clips can share any layer; the main track takes only videos and photos. */
export function trackAccepts(p: Project, track: Track, clip: Clip, fromKind: TrackKind): boolean {
  if (track.locked) return false;
  if ((track.kind === 'audio') !== (fromKind === 'audio')) return false;
  const main = p.tracks.find((t) => t.kind === 'video');
  if (track === main) return !!clip.mediaId && mediaOf(p, clip)?.kind !== 'audio';
  return true;
}

/** remove empty tracks except the main video track */
export function cleanupTracks(p: Project) {
  const main = p.tracks.find((t) => t.kind === 'video');
  p.tracks = p.tracks.filter((t) => t.clips.length > 0 || t === main);
  const usedMedia = new Set<string>();
  for (const t of p.tracks) for (const c of t.clips) if (c.mediaId) usedMedia.add(c.mediaId);
}

export function setSpeed(p: Project, c: Clip, speed: number) {
  const srcLen = c.duration * c.speed;
  c.speed = speed;
  c.duration = Math.max(MIN_CLIP, srcLen / speed);
  const f = findClip(p, c.id);
  if (f) resolveOverlaps(f.track, c.id);
}

export function changeClipStartIfGap(t: Track) {
  sortTrack(t);
}

/** closes gaps on a track (magnetic) */
export function closeGaps(t: Track) {
  sortTrack(t);
  let end = 0;
  for (const c of t.clips) {
    c.start = end;
    end += c.duration;
  }
}

export function snapPoints(p: Project, excludeId: string | null, playhead: number) {
  const pts = [0, playhead];
  for (const m of p.markers ?? []) pts.push(m.t);
  for (const t of p.tracks)
    for (const c of t.clips) {
      if (c.id === excludeId) continue;
      pts.push(c.start, c.start + c.duration);
    }
  return pts;
}

export function snap(value: number, pts: number[], threshold: number) {
  let best = value, bd = threshold;
  for (const s of pts) {
    const d = Math.abs(s - value);
    if (d < bd) { bd = d; best = s; }
  }
  return best;
}

/** previous adjacent clip (for transitions) */
export function prevAdjacent(t: Track, c: Clip, fps: number) {
  return t.clips.find((x) => x !== c && Math.abs(x.start + x.duration - c.start) < 1.5 / fps) ?? null;
}
export function nextAdjacent(t: Track, c: Clip, fps: number) {
  return t.clips.find((x) => x !== c && Math.abs(c.start + c.duration - x.start) < 1.5 / fps) ?? null;
}

/** splits any track whose clips overlap into several tracks of the same kind (keeps layer order) */
export function separateOverlaps(tracks: Track[]): Track[] {
  const out: Track[] = [];
  for (const t of tracks) {
    const lanes: Track[] = [];
    for (const c of [...t.clips].sort((a, b) => a.start - b.start)) {
      let lane = lanes.find((l) => l.clips.every((o) => o.start + o.duration <= c.start + 1e-4 || o.start >= c.start + c.duration - 1e-4));
      if (!lane) {
        lane = { ...t, id: lanes.length ? uid('t_') : t.id, clips: [] };
        lanes.push(lane);
      }
      lane.clips.push(c);
    }
    if (!lanes.length) lanes.push({ ...t, clips: [] });
    out.push(...lanes);
  }
  return out;
}

/**
 * Final Cut-style connected clips: after the main track changed (trim, move, insert, speed…), clips on the other
 * tracks follow the main-track picture they sat on. A title over a part that was cut away is shortened or removed;
 * everything after moves with its clip. `before` is the project before the change; `skip` = clips moved by hand.
 */
export function followMain(before: Project, p: Project, skip: Set<string> = new Set()) {
  const ob = before.tracks.find((t) => t.kind === 'video');
  const nb = p.tracks.find((t) => t.kind === 'video');
  if (!ob || !nb || !ob.clips.length) return;
  const sig = (cs: Clip[]) => cs.map((c) => `${c.id}:${c.start.toFixed(5)}:${c.duration.toFixed(5)}:${c.in.toFixed(5)}:${c.speed}`).join('|');
  if (sig(ob.clips) === sig(nb.clips)) return;
  const key = (c: Clip) => (c.compound ? 'c:' + c.compound.ref : c.mediaId ? 'm:' + c.mediaId : 'x:' + c.id);
  const oldEnd = Math.max(...ob.clips.map((c) => c.start + c.duration));
  const newEnd = nb.clips.length ? Math.max(...nb.clips.map((c) => c.start + c.duration)) : 0;
  const E = 1e-6;
  /** where the old timeline range [a, b) (inside main clip oc) went: new ranges */
  const mapPart = (oc: Clip, a: number, b: number): [number, number][] => {
    const s1 = oc.in + (a - oc.start) * oc.speed, s2 = oc.in + (b - oc.start) * oc.speed;
    // the same clip, also if it was moved off the main track
    const same = nb.clips.find((c) => c.id === oc.id) ?? p.tracks.flatMap((t) => t.clips).find((c) => c.id === oc.id);
    const cands = nb.clips.filter((c) => key(c) === key(oc));
    if (same && !cands.includes(same)) cands.push(same);
    const out: [number, number][] = [];
    const used: [number, number][] = [];
    // the clip itself first; a copy showing the same picture (duplicate) doesn't count twice
    cands.sort((a, b) => (a.id === oc.id ? -1 : b.id === oc.id ? 1 : a.start - b.start));
    for (const nc of cands) {
      const lo = Math.max(s1, nc.in), hi = Math.min(s2, nc.in + nc.duration * nc.speed);
      if (hi - lo <= E) continue;
      if (used.some(([u, v]) => Math.min(v, hi) - Math.max(u, lo) > E)) continue;
      used.push([lo, hi]);
      out.push([nc.start + (lo - nc.in) / nc.speed, nc.start + (hi - nc.in) / nc.speed]);
    }
    return out;
  };
  const isMedia = (c: Clip) => !!c.mediaId && !c.text && !c.sticker && !c.board && !c.effect;
  for (const t of p.tracks) {
    if (t === nb || t.locked) continue;
    for (const c of [...t.clips]) {
      if (skip.has(c.id)) continue;
      const cs = c.start, ce = c.start + c.duration;
      const parts: [number, number][] = [];
      let covered = 0;
      for (const oc of ob.clips) {
        const a = Math.max(cs, oc.start), b = Math.min(ce, oc.start + oc.duration);
        if (b - a <= E) continue;
        covered += b - a;
        parts.push(...mapPart(oc, a, b));
      }
      if (ce > oldEnd + E) {
        const a = Math.max(cs, oldEnd);
        parts.push([a + (newEnd - oldEnd), ce + (newEnd - oldEnd)]);
        covered += ce - a;
      }
      if (covered <= E) continue; // over empty space before/among nothing: leave it
      if (!parts.length) {
        t.clips.splice(t.clips.indexOf(c), 1);
        continue;
      }
      parts.sort((x, y) => x[0] - y[0]);
      const len = parts.reduce((s, [x, y]) => s + (y - x), 0);
      if (isMedia(c)) {
        // video/sound on other tracks keep their length; they move with where their start went
        c.start = Math.max(0, parts[0][0]);
        continue;
      }
      if (len < MIN_CLIP) { t.clips.splice(t.clips.indexOf(c), 1); continue; }
      c.start = Math.max(0, parts[0][0]);
      c.duration = Math.abs(len - c.duration) < 1e-4 ? c.duration : len;
    }
    sortTrack(t);
  }
  cleanupTracks(p);
}
