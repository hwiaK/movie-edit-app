import { photoDuration } from '../lib/prefs';
import { Clip, Media, Project, Track, TrackKind } from './types';
import { makeClip, makeTrack } from './defaults';
import { uid } from '../lib/util';
import { settleTransitions } from './transition';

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
  if (c.compound) return ((p.compounds?.[c.compound.ref]?.length ?? c.in + c.duration * c.speed) - c.in) / c.speed;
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

/**
 * after one clip was made longer on a layer: its neighbours stay where they are. Where it would run into one, it goes
 * to the next row up (sounds: down), like Final Cut, and back to its own row `homeId` once it fits there again.
 * Only clips joined to it by a transition still make room, so the transition is kept.
 */
export function liftLonger(p: Project, id: string, homeId: string) {
  const f = findClip(p, id);
  if (!f) return;
  const c = f.clip;
  const home = p.tracks.find((t) => t.id === homeId) ?? f.track;
  const hits = (t: Track) => t.clips.filter((o) => o !== c && o.start < c.start + c.duration - 1e-4 && o.start + o.duration > c.start + 1e-4);
  const clash = hits(home);
  if (clash.length && f.track !== home && !hits(f.track).length) return;
  let to = home;
  if (clash.length) {
    const next = home.clips.filter((o) => o !== c && o.start > c.start).sort((a, b) => a.start - b.start)[0];
    if (c.transition || next?.transition) return resolveOverlaps(home, id);
    const at = p.tracks.indexOf(home);
    // the nearest row of the same kind with room; a row of another kind is not jumped over, so the layers keep their order
    let row: Track | undefined;
    for (const t of p.tracks.slice(at + 1)) {
      if (t.kind !== home.kind) break;
      if (!t.locked && !t.hidden === !home.hidden && !t.muted === !home.muted && !hits(t).length) { row = t; break; }
    }
    if (!row) {
      row = { ...makeTrack(home.kind), muted: home.muted, hidden: home.hidden, height: home.height };
      p.tracks.splice(at + 1, 0, row);
    }
    to = row;
  }
  if (to === f.track) return;
  f.track.clips = f.track.clips.filter((o) => o !== c);
  to.clips.push(c);
  sortTrack(to);
  cleanupTracks(p);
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

/** moves the clip's keyframes when its first d seconds are cut away (volume points stay, even outside the clip) */
export function cutKeys(c: Clip, d: number) {
  for (const k of Object.keys(c.keyframes) as (keyof Clip['keyframes'])[]) {
    const ks = (c.keyframes[k] ?? []).map((x) => ({ ...x, t: x.t - d })).filter((x) => k === 'volume' || x.t >= 0);
    if (ks.length) c.keyframes[k] = ks; else delete c.keyframes[k];
  }
}
/** keeps the volume points on their sound when only the in-point moves by d seconds of timeline time */
export function shiftVolumeKeys(c: Clip, d: number) {
  if (c.keyframes.volume) c.keyframes.volume = c.keyframes.volume.map((x) => ({ ...x, t: x.t - d }));
}

/** drops the first d seconds of a clip (keeps its place; caller moves it) */
export function trimHead(c: Clip, d: number) {
  c.in += d * c.speed;
  c.start += d;
  c.duration -= d;
  c.curve = undefined;
  c.fadeIn = 0;
  cutKeys(c, d);
}
/** keeps only the first len seconds of a clip */
export function trimTail(c: Clip, len: number) {
  c.duration = len;
  c.curve = undefined;
  c.animOut = undefined;
  c.fadeOut = 0;
  for (const k of Object.keys(c.keyframes) as (keyof Clip['keyframes'])[]) {
    const ks = (c.keyframes[k] ?? []).filter((x) => k === 'volume' || x.t <= len);
    if (ks.length) c.keyframes[k] = ks; else delete c.keyframes[k];
  }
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
    c.keyframes[k] = all.filter((x) => k === 'volume' || x.t <= lt);
    right.keyframes[k] = all.filter((x) => k === 'volume' || x.t >= lt).map((x) => ({ ...x, t: x.t - lt }));
    if (!c.keyframes[k]!.length) delete c.keyframes[k];
    if (!right.keyframes[k]!.length) delete right.keyframes[k];
  }
  // the transition after this clip now belongs to its second half
  for (const x of f.track.clips) if (x.transition?.lap?.prev === c.id) x.transition.lap.prev = right.id;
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

/**
 * puts sound clips that came from track `fromId` on track `targetId`. When something already plays there at that time
 * they get their own row just past it, so dragging one long recording over another swaps the two rows.
 * targetId null = a row of their own at the very bottom.
 */
export function moveAudioClips(p: Project, ids: string[], fromId: string, targetId: string | null) {
  const src = p.tracks.find((t) => t.id === fromId);
  const dst = targetId ? p.tracks.find((t) => t.id === targetId) : undefined;
  if (!src || src === dst || src.kind !== 'audio' || (dst && dst.kind !== 'audio')) return;
  const clips: Clip[] = [];
  for (const t of p.tracks) {
    if (t.kind !== 'audio') continue;
    clips.push(...t.clips.filter((c) => ids.includes(c.id)));
    t.clips = t.clips.filter((c) => !ids.includes(c.id));
  }
  const clash = dst && clips.some((c) => dst.clips.some((o) => o.start < c.start + c.duration - 1e-4 && o.start + o.duration > c.start + 1e-4));
  if (dst && !clash) {
    dst.clips.push(...clips);
    sortTrack(dst);
  } else {
    const down = !dst || p.tracks.indexOf(src) < p.tracks.indexOf(dst);
    // the whole row moves when nothing stays behind on it (keeps its name, height and mute)
    const row = src.clips.length ? { ...makeTrack('audio'), muted: src.muted, height: src.height } : src;
    row.clips.push(...clips);
    sortTrack(row);
    p.tracks = p.tracks.filter((t) => t !== row);
    p.tracks.splice(dst ? p.tracks.indexOf(dst) + (down ? 1 : 0) : p.tracks.length, 0, row);
  }
  cleanupTracks(p);
}

/** can this clip go on that track? Visual clips can share any layer; the main track takes only videos, photos and backgrounds. */
export function trackAccepts(p: Project, track: Track, clip: Clip, fromKind: TrackKind): boolean {
  if (track.locked) return false;
  if (clip.gap) return false;
  if ((track.kind === 'audio') !== (fromKind === 'audio')) return false;
  const main = p.tracks.find((t) => t.kind === 'video');
  if (track === main) return !!clip.compound || !!clip.fill || (!!clip.mediaId && mediaOf(p, clip)?.kind !== 'audio');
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
  const k = c.speed / speed;
  if (c.keyframes.volume) c.keyframes.volume = c.keyframes.volume.map((x) => ({ ...x, t: x.t * k }));
  c.speed = speed;
  c.duration = Math.max(MIN_CLIP, srcLen / speed);
  c.fadeIn = Math.min(c.fadeIn, c.duration / 2);
  c.fadeOut = Math.min(c.fadeOut, c.duration / 2);
  const f = findClip(p, c.id);
  if (f) resolveOverlaps(f.track, c.id);
}

/**
 * after a clip's length changed (speed, another video…): the magnetic main track closes up and what sits on it
 * follows; on other tracks later clips make room. `before` = the project before the change.
 */
export function settleLength(before: Project, p: Project, clipId: string) {
  const f = findClip(p, clipId);
  if (!f) return;
  if (f.track === p.tracks.find((t) => t.kind === 'video')) {
    closeGaps(f.track);
    followMain(before, p);
  } else resolveOverlaps(f.track, clipId);
}

/** puts clips next to each other into the main track at time t (between two clips, or inside one that is split) */
export function insertMain(p: Project, clips: Clip[], t: number) {
  const main = trackFor(p, 'video');
  const hit = main.clips.find((x) => t > x.start + 0.01 && t < x.start + x.duration - 0.01);
  if (hit) splitClip(p, hit.id, t);
  let at = Math.min(t, trackEnd(main));
  const i = main.clips.findIndex((x) => x.start >= at - 0.011);
  for (const c of clips) { c.start = at; at += c.duration; }
  main.clips.splice(i < 0 ? main.clips.length : i, 0, ...clips);
  // the order is already right; sorting by the old times would mix them up
  let end = 0;
  for (const c of main.clips) { c.start = end; end += c.duration; }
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

// ---------- position tool (Final Cut P): clips stay where they are put, nothing else moves ----------

/** clears [a, b) on a track: clips there are shortened, split or removed; nothing moves */
export function carve(t: Track, a: number, b: number) {
  const E = 1e-6;
  for (const c of [...t.clips]) {
    const s = c.start, e = c.start + c.duration;
    if (e <= a + E || s >= b - E) continue;
    const left = a - s, right = e - b;
    if (right > E) {
      const r: Clip = left > E ? structuredClone(c) : c;
      if (r !== c) { r.id = uid('c_'); t.clips.push(r); }
      trimHead(r, b - s);
      r.transition = undefined;
      r.animIn = undefined;
    }
    if (left > E) trimTail(c, left);
    else if (right <= E) t.clips.splice(t.clips.indexOf(c), 1);
  }
  sortTrack(t);
}

/** fills empty space on the main track with gap clips, so the magnetic track keeps it */
export function fillGaps(t: Track) {
  sortTrack(t);
  while (t.clips.at(-1)?.gap) t.clips.pop();
  const out: Clip[] = [];
  let end = 0;
  for (const c of t.clips) {
    const last = out.at(-1);
    if (c.start - end > 1e-4) {
      if (last?.gap) last.duration = c.start - last.start;
      else out.push(makeClip({ start: end, duration: c.start - end, gap: true }));
    }
    const prev = out.at(-1);
    if (c.gap && prev?.gap) prev.duration = c.start + c.duration - prev.start;
    else out.push(c);
    end = c.start + c.duration;
  }
  t.clips = out;
}

/**
 * settles clips that were moved or trimmed with the position tool: they overwrite what is under them, and the space
 * they left on the main track stays empty. Titles etc. on a moved main clip go along; everything else stays.
 */
export function positionPlace(before: Project, p: Project, ids: string[], moved: boolean) {
  const main = p.tracks.find((t) => t.kind === 'video');
  if (!main) return;
  const set = new Set(ids);
  const items = ids.map((id) => findClip(p, id)).filter((f) => !!f).map((f) => ({ track: f!.track, clip: f!.clip }));
  for (const { track, clip } of items) track.clips.splice(track.clips.indexOf(clip), 1);
  if (moved) {
    const oldMain = before.tracks.find((t) => t.kind === 'video')!;
    const shifts = items.filter((x) => x.track === main).map((x) => ({ o: oldMain.clips.find((c) => c.id === x.clip.id), n: x.clip })).filter((x) => x.o);
    for (const t of p.tracks) {
      if (t === main || t.locked) continue;
      const went: Clip[] = [];
      for (const c of t.clips) {
        if (set.has(c.id)) continue;
        const h = shifts.find(({ o }) => c.start >= o!.start - 1e-6 && c.start < o!.start + o!.duration - 1e-6);
        if (h) { c.start = Math.max(0, c.start + h.n.start - h.o!.start); went.push(c); }
      }
      // a title that lands on another one goes to a free layer instead of pushing it away
      for (const c of went) {
        if (!t.clips.some((o) => o !== c && !went.includes(o) && o.start < c.start + c.duration - 1e-4 && o.start + o.duration > c.start + 1e-4)) continue;
        t.clips.splice(t.clips.indexOf(c), 1);
        freeTrack(p, t.kind, c.start, c.duration).clips.push(c);
      }
      sortTrack(t);
    }
  }
  for (const { track, clip } of items) {
    carve(track, clip.start, clip.start + clip.duration);
    track.clips.push(clip);
    sortTrack(track);
  }
  fillGaps(main);
  cleanupTracks(p);
}

/**
 * slide: moves a main clip between its neighbours without changing the total length (Final Cut , and .).
 * Returns the distance actually moved.
 */
export function slideClip(p: Project, id: string, d: number): number {
  const f = findClip(p, id);
  if (!f) return 0;
  const L = f.track.clips[f.index - 1], R = f.track.clips[f.index + 1];
  if (!L) return 0;
  const moving = (c: Clip) => !!c.compound || (!!c.mediaId && mediaOf(p, c)?.kind !== 'image');
  let lo = -(L.duration - MIN_CLIP), hi = maxDuration(p, L) - L.duration;
  if (R) {
    hi = Math.min(hi, R.duration - MIN_CLIP);
    if (moving(R)) lo = Math.max(lo, -R.in / R.speed);
  }
  const m = Math.max(Math.min(lo, 0), Math.min(Math.max(hi, 0), d));
  if (Math.abs(m) < 1e-6) return 0;
  L.duration += m;
  f.clip.start += m;
  if (R) {
    R.start += m;
    R.duration -= m;
    if (moving(R)) { R.in += m * R.speed; shiftVolumeKeys(R, m); }
  }
  return m;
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
  settleTransitions(p);
  const ob = before.tracks.find((t) => t.kind === 'video');
  const nb = p.tracks.find((t) => t.kind === 'video');
  if (!ob || !nb || !ob.clips.length) return;
  const sig = (cs: Clip[]) => cs.map((c) => `${c.id}:${c.start.toFixed(5)}:${c.duration.toFixed(5)}:${c.in.toFixed(5)}:${c.speed}`).join('|');
  if (sig(ob.clips) === sig(nb.clips)) return;
  const key = (c: Clip) => (c.compound ? 'c:' + c.compound.ref : c.mediaId ? 'm:' + c.mediaId : c.fill ? 'f:' + c.fill : 'x:' + c.id);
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
  const moving = (c: Clip) => p.media.find((m) => m.id === c.mediaId)?.kind !== 'image';
  /** sound (or picture) taken from the same moment of the same file as the main clip under it, e.g. detached audio */
  const linked = (c: Clip, oc: Clip) => !!c.mediaId && c.mediaId === oc.mediaId && Math.abs(c.speed - oc.speed) < 1e-6
    && Math.abs((c.in - c.start * c.speed) - (oc.in - oc.start * oc.speed)) < 0.02;
  for (const t of p.tracks) {
    if (t === nb || t.locked) continue;
    for (const c of [...t.clips]) {
      if (skip.has(c.id)) continue;
      const cs = c.start, ce = c.start + c.duration;
      const over = ob.clips.filter((oc) => Math.min(ce, oc.start + oc.duration) - Math.max(cs, oc.start) > 1e-3);
      if (isMedia(c) && over.length && ce <= oldEnd + 0.05 && over.every((oc) => linked(c, oc))) {
        // detached sound is cut exactly like its picture
        const pieces: Clip[] = [];
        for (const oc of over) {
          const oe = oc.start + oc.duration;
          const nc = nb.clips.find((x) => x.id === oc.id);
          for (const [x, y] of mapPart(oc, Math.max(cs, oc.start), Math.min(ce, oe))) {
            const host = nb.clips.find((h) => h.mediaId === oc.mediaId && x >= h.start - E && y <= h.start + h.duration + E)
              ?? p.tracks.flatMap((q) => q.clips).find((h) => h.id === oc.id) ?? oc;
            let s = x, e = y;
            // an end that sat on the picture's end stays on it, also when the picture is made longer again
            if (nc && host === nc && Math.abs(cs - oc.start) < 1e-3) s = nc.start;
            if (nc && host === nc && Math.abs(ce - oe) < 0.05) e = nc.start + nc.duration;
            const n: Clip = structuredClone(c);
            n.speed = host.speed;
            n.start = s;
            n.duration = e - s;
            n.in = Math.max(0, host.in + (s - host.start) * host.speed + (c.in - c.start * c.speed) - (oc.in - oc.start * oc.speed));
            const k = c.speed / n.speed;
            if (n.keyframes.volume) n.keyframes.volume = n.keyframes.volume.map((q) => ({ ...q, t: (q.t - (n.in - c.in) / c.speed) * k }));
            if (s > x + E || n.in > c.in + 1e-3) n.fadeIn = 0;
            if (n.in + n.duration * n.speed < c.in + c.duration * c.speed - 1e-3) n.fadeOut = 0;
            if (n.duration >= MIN_CLIP / 2) pieces.push(n);
          }
        }
        pieces.sort((x, y) => x.start - y.start);
        // neighbours that still run on without a cut stay one clip
        const joined: Clip[] = [];
        for (const n of pieces) {
          const l = joined.at(-1);
          if (l && Math.abs(l.start + l.duration - n.start) < 1e-3 && l.speed === n.speed && Math.abs(l.in + l.duration * l.speed - n.in) < 1e-3) {
            l.duration = n.start + n.duration - l.start;
            l.fadeOut = n.fadeOut;
          } else joined.push(n);
        }
        joined.forEach((n, i) => { n.id = i ? uid('c_') : c.id; });
        t.clips.splice(t.clips.indexOf(c), 1, ...joined);
        continue;
      }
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
        // a picture or sound that sits on one main clip is shortened with it; music and anything longer keeps its length
        const oc = over.length === 1 && cs >= over[0].start - 1e-3 && ce <= over[0].start + over[0].duration + 1e-3 ? over[0] : null;
        const nc = oc && nb.clips.find((x) => x.id === oc.id);
        if (oc && nc && nc.speed === oc.speed && parts.length === 1 && len < c.duration - 1e-3 && len >= MIN_CLIP) {
          const head = Math.max(0, nc.in - (oc.in + (cs - oc.start) * oc.speed)) / oc.speed;
          if (head > 1e-3) { const keep = c.in; trimHead(c, head); if (!moving(c)) c.in = keep; }
          if (c.duration > len + 1e-3) trimTail(c, len);
        }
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
