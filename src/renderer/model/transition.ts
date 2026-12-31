// Transitions sit across a cut: from `before` seconds before it (in the outgoing clip) to `duration - before` seconds
// after it (in the incoming clip). Both videos keep moving, so each needs unused video beyond its cut. Where a file has
// none left, the two clips are overlapped: their ends are trimmed by what is missing and the rest closes up. What was
// trimmed is remembered in `lap`, so a shorter transition (or none) gives it back.
import { AnimSpec, Clip, Keyframe, Project, Track } from './types';
import { MIN_CLIP, closeGaps, findClip, maxDuration, mediaOf, prevAdjacent, resolveOverlaps } from './ops';
import { multiplyKeys } from './volume';

const E = 1e-6;

export interface Span { prev: Clip; clip: Clip; from: number; to: number; /** seconds before / after the cut */ pre: number; post: number }

export const beforeOf = (s: AnimSpec) => Math.min(s.before ?? 0, s.duration);
export const afterOf = (s: AnimSpec) => s.duration - beforeOf(s);

/** the transitions of a track with the times they run */
function spansOf(track: Track, fps: number): Span[] {
  const out: Span[] = [];
  for (const clip of track.clips) {
    const s = clip.transition;
    if (!s || !(s.duration > 0) || clip.disabled || clip.effect) continue;
    const prev = prevAdjacent(track, clip, fps);
    if (!prev || prev.disabled) continue;
    const post = Math.min(afterOf(s), clip.duration);
    const pre = Math.max(0, Math.min(beforeOf(s), prev.duration - (prev.transition ? afterOf(prev.transition) : 0)));
    if (pre + post > E) out.push({ prev, clip, pre, post, from: clip.start - pre, to: clip.start + post });
  }
  return out;
}

const spanCache = new WeakMap<Track, Span[]>();
/** same, remembered per track: only for tracks that are not being changed (what the screen and the export draw) */
export function transitionSpans(track: Track, fps: number): Span[] {
  let s = spanCache.get(track);
  if (!s) spanCache.set(track, (s = spansOf(track, fps)));
  return s;
}

// ---------- sound ----------
/** the sound is blended when the user asked for it, or when the clips were overlapped (their ends would be lost) */
export const blendsSound = (s: AnimSpec) => s.sound ?? !!(s.lap && s.lap.a + s.lap.b > E);

/** how far a clip is seen (and heard, with `inS` / `outS`) beyond its own ends */
export interface Reach { head: number; tail: number; inS: Span | null; outS: Span | null }
export function reachOf(track: Track, c: Clip, fps: number): Reach {
  const r: Reach = { head: 0, tail: 0, inS: null, outS: null };
  for (const s of transitionSpans(track, fps)) {
    if (s.clip !== c && s.prev !== c) continue;
    // one recording running on over the cut: blending it with itself would only make it louder
    const same = !!s.prev.mediaId && s.prev.mediaId === s.clip.mediaId && Math.abs(s.prev.in + s.prev.duration * s.prev.speed - s.clip.in) < 0.02;
    const sound = !same && blendsSound(s.clip.transition!);
    if (s.clip === c) { r.head = s.pre; if (sound) r.inS = s; }
    if (s.prev === c) { r.tail = s.post; if (sound) r.outS = s; }
  }
  return r;
}

/** the blend as a volume line in clip time (equal loudness all the way through) */
export function blendKeys(c: Clip, r: Reach): Keyframe[] | undefined {
  const curve = (at: number, len: number, rise: boolean): Keyframe[] => Array.from({ length: 9 }, (_, i) => ({ t: at + (len * i) / 8, v: Math.sin(((rise ? i : 8 - i) / 8) * (Math.PI / 2)) }));
  let keys: Keyframe[] | undefined;
  if (r.inS) keys = curve(-r.inS.pre, r.inS.pre + r.inS.post, true);
  if (r.outS) keys = multiplyKeys(keys, curve(c.duration - r.outS.pre, r.outS.pre + r.outS.post, false));
  return keys;
}

const soundCache = new WeakMap<Track, Map<Clip, Clip>>();
/** the clip as it is heard: longer than it is on the timeline where a transition blends its sound */
export function sounding(track: Track, c: Clip, fps: number): Clip {
  if (!transitionSpans(track, fps).length) return c;
  let map = soundCache.get(track);
  if (!map) soundCache.set(track, (map = new Map()));
  let n = map.get(c);
  if (n) return n;
  const r = reachOf(track, c, fps);
  if (!r.inS && !r.outS) n = c;
  else {
    const head = r.inS ? Math.min(r.head, c.in / c.speed) : 0, tail = r.outS ? r.tail : 0;
    const keys = multiplyKeys(c.keyframes.volume, blendKeys(c, r));
    n = {
      ...c, start: c.start - head, in: c.in - head * c.speed, duration: c.duration + head + tail,
      fadeIn: r.inS ? 0 : c.fadeIn, fadeOut: r.outS ? 0 : c.fadeOut,
      keyframes: { ...c.keyframes, volume: keys?.map((k) => ({ ...k, t: k.t + head })) },
    };
  }
  map.set(c, n);
  return n;
}

// ---------- changing a transition ----------
const moves = (p: Project, c: Clip) => !!c.compound || (!!c.mediaId && !!mediaOf(p, c) && mediaOf(p, c)!.kind !== 'image');
/** unused video before / after what the clip shows, in timeline seconds */
const headRoom = (p: Project, c: Clip) => (moves(p, c) ? Math.max(0, c.in / c.speed) : Infinity);
const tailRoom = (p: Project, c: Clip) => (moves(p, c) ? Math.max(0, maxDuration(p, c) - c.duration) : Infinity);
const outOf = (c: Clip) => c.in + c.duration * c.speed;

interface Plan { prev: Clip; pre: number; post: number; /** trimmed from the outgoing / incoming clip after the change */ la: number; lb: number; /** trimmed now */ ra: number; rb: number }

/**
 * what a transition of `pre` + `post` seconds needs, shortened to what the two clips can give.
 * `hold` = the side that keeps its length while the other one is being dragged.
 */
export function planTransition(p: Project, id: string, pre: number, post: number, hold?: 'pre' | 'post'): Plan | null {
  const f = findClip(p, id);
  const prev = f && prevAdjacent(f.track, f.clip, p.fps);
  if (!f || !prev) return null;
  const c = f.clip, lap = c.transition?.lap;
  // trimmed ends only come back if they were not cut somewhere else since
  const ra = lap && Math.abs(outOf(prev) - lap.out) < 1e-3 ? lap.a / prev.speed : 0;
  const rb = lap && Math.abs(c.in - lap.in) < 1e-3 ? lap.b / c.speed : 0;
  const tail = Math.max(0, tailRoom(p, prev) - ra), head = Math.max(0, headRoom(p, c) - rb);
  const next = f.track.clips.find((x) => x !== c && x.transition && prevAdjacent(f.track, x, p.fps) === c);
  const maxA = prev.duration + ra - (prev.transition && prevAdjacent(f.track, prev, p.fps) ? afterOf(prev.transition) : 0) - MIN_CLIP;
  const maxB = c.duration + rb - (next ? beforeOf(next.transition!) : 0) - MIN_CLIP;
  const up = (x: number) => (x < 1e-4 ? 0 : Math.ceil(x * p.fps - 1e-3) / p.fps);
  const lapA = (b: number) => up(b - tail), lapB = (a: number) => up(a - head);
  const fits = (a: number, b: number) => a + lapA(b) <= maxA + E && b + lapB(a) <= maxB + E;
  const round = (x: number) => Math.round(x * p.fps) / p.fps;
  let a = round(Math.max(0, pre)), b = round(Math.max(0, post));
  if (!fits(a, b)) {
    if (!(hold === 'pre' ? fits(a, 0) : hold === 'post' ? fits(0, b) : false)) hold = undefined;
    const a0 = a, b0 = b;
    let lo = 0, hi = 1;
    const at = (k: number): [number, number] => [hold === 'pre' ? a0 : Math.floor(a0 * k * p.fps + 1e-6) / p.fps, hold === 'post' ? b0 : Math.floor(b0 * k * p.fps + 1e-6) / p.fps];
    for (let i = 0; i < 24; i++) { const k = (lo + hi) / 2; if (fits(...at(k))) lo = k; else hi = k; }
    [a, b] = at(lo);
  }
  return { prev, pre: a, post: b, la: lapA(b), lb: lapB(a), ra, rb };
}

/** seconds for which the outgoing / incoming picture would stand still */
export function standsStill(p: Project, id: string): { prev: number; next: number } {
  const f = findClip(p, id);
  const s = f && spansOf(f.track, p.fps).find((x) => x.clip === f.clip);
  if (!s) return { prev: 0, next: 0 };
  const lack = (need: number, room: number) => (need - room > 1.5 / p.fps ? need - room : 0);
  return { prev: lack(s.post, tailRoom(p, s.prev)), next: lack(s.pre, headRoom(p, s.clip)) };
}

function trimEnds(p: Project, prev: Clip, c: Clip, da: number, db: number) {
  prev.duration -= da;
  c.duration -= db;
  if (moves(p, c)) c.in = Math.max(0, c.in + db * c.speed);
  for (const k of Object.keys(c.keyframes) as (keyof Clip['keyframes'])[]) c.keyframes[k] = c.keyframes[k]!.map((x) => ({ ...x, t: x.t - db }));
  // a re-timed copy of the old length no longer fits its curve
  if (Math.abs(da) > E) prev.curve = undefined;
  if (Math.abs(db) > E) c.curve = undefined;
}

const isMain = (p: Project, t: Track) => t === p.tracks.find((x) => x.kind === 'video');
const rides = (c: Clip) => !c.mediaId || !!c.text || !!c.sticker || !!c.board || !!c.effect;

/**
 * puts a transition before clip `id` (null = takes it away) and overlaps the clips as far as needed.
 * `follow`: titles, stickers and effects after the cut move along (their length stays; pictures and sounds on other
 * tracks are left to followMain, which skips the ids returned here).
 */
export function setTransition(p: Project, id: string, spec: (Omit<AnimSpec, 'duration' | 'before' | 'lap'> & { pre: number; post: number }) | null, opt: { hold?: 'pre' | 'post'; follow?: boolean } = {}): boolean {
  const f = findClip(p, id);
  const plan = planTransition(p, id, spec?.pre ?? 0, spec?.post ?? 0, opt.hold);
  if (!f || !plan) return false;
  const c = f.clip, { prev } = plan;
  // too short for even two frames: no transition fits here
  const none = !spec || plan.pre + plan.post < 2 / p.fps - E;
  const early = new Set(c.transition?.lap?.on ?? []);
  const on: string[] = [];
  let short = c.transition?.lap?.short;
  const la = none ? 0 : plan.la, lb = none ? 0 : plan.lb;
  const da = la - plan.ra, db = lb - plan.rb, shift = da + db, cut = c.start;
  if (Math.abs(da) > E || Math.abs(db) > E) {
    trimEnds(p, prev, c, da, db);
    if (isMain(p, f.track)) {
      closeGaps(f.track);
      if (opt.follow && short) {
        for (const x of p.tracks.flatMap((t) => t.clips)) if (short[x.id] && Math.abs(x.duration - short[x.id][1]) < 1e-6) x.duration = short[x.id][0];
        short = undefined;
      }
      if (opt.follow) for (const t of p.tracks) {
        if (t === f.track || t.locked) continue;
        const late = t.clips.filter((x) => rides(x) && (x.start >= cut - 1e-3 || early.has(x.id)));
        for (const x of late) x.start = Math.max(0, x.start - shift);
        // a caption at the end of one clip makes room for the one at the start of the next
        const first = late.sort((x, y) => x.start - y.start)[0];
        const old = first && t.clips.filter((x) => rides(x) && !late.includes(x)).sort((x, y) => x.start - y.start).at(-1);
        if (old && old.start + old.duration > first.start + 1e-4) {
          const len = Math.max(MIN_CLIP, first.start - old.start);
          (short ??= {})[old.id] = [old.duration, len];
          old.duration = len;
        }
        on.push(...late.filter((x) => x.start < c.start - 1e-3).map((x) => x.id));
      }
    } else {
      // other tracks: the clips joined to this one move along, nothing else does
      let end = cut + c.duration + db;
      const chain = [c];
      for (const x of f.track.clips.filter((x) => x !== c && x.start > cut).sort((x, y) => x.start - y.start)) {
        if (Math.abs(x.start - end) > 1.5 / p.fps) break;
        chain.push(x);
        end = x.start + x.duration;
      }
      for (const x of chain) x.start -= x === c ? da : shift;
      resolveOverlaps(f.track, chain[chain.length - 1].id);
    }
  }
  else on.push(...early);
  if (none) c.transition = undefined;
  else {
    const { pre: _a, post: _b, ...rest } = spec!;
    c.transition = { ...rest, duration: plan.pre + plan.post, before: plan.pre };
    if (la + lb > E) c.transition.lap = { a: la * prev.speed, b: lb * c.speed, prev: prev.id, out: outOf(prev), in: c.in, on: on.length ? on : undefined, short };
  }
  return !none;
}

/** ids that setTransition(…, {follow}) moves by itself */
export const ridingIds = (p: Project) => new Set(p.tracks.flatMap((t) => t.clips.filter(rides).map((c) => c.id)));

/**
 * after clips were moved, deleted or trimmed: ends that were overlapped with a neighbour that is gone come back, and
 * transitions whose clips no longer have enough video get it again. Returns whether anything changed.
 */
export function settleTransitions(p: Project): boolean {
  let changed = false;
  for (const t of p.tracks) {
    if (t.kind === 'audio') continue;
    for (const c of [...t.clips]) {
      const lap = c.transition?.lap;
      if (!lap || prevAdjacent(t, c, p.fps)?.id === lap.prev) continue;
      const old = findClip(p, lap.prev);
      if (old && lap.a > 0 && Math.abs(outOf(old.clip) - lap.out) < 1e-3) {
        old.clip.duration += lap.a / old.clip.speed;
        if (isMain(p, old.track)) closeGaps(old.track); else resolveOverlaps(old.track, old.clip.id);
      }
      if (lap.b > 0 && Math.abs(c.in - lap.in) < 1e-3) {
        trimEnds(p, { ...c }, c, 0, -lap.b / c.speed);
        if (isMain(p, t)) closeGaps(t); else resolveOverlaps(t, c.id);
      }
      delete c.transition!.lap;
      changed = true;
    }
    for (const c of [...t.clips]) {
      const s = c.transition;
      if (!s || s.before === undefined) continue; // older ones and templates keep their timing
      const still = standsStill(p, c.id);
      if (!still.prev && !still.next) continue;
      const { duration: _d, before: _b, lap: _l, ...look } = s;
      setTransition(p, c.id, { ...look, pre: beforeOf(s), post: afterOf(s) });
      changed = true;
    }
  }
  return changed;
}
