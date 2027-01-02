// Cut pauses automatically (from the auto-edit tool "진휘영상편집"): find where nobody speaks or plays,
// cut those parts out of the main-track clips and let the magnetic main track close up.
// Same rules as the tool's compute_kept: loudness every 20 ms, short gaps inside words kept,
// tiny blips dropped, a little padding around speech, very short pauses left alone.
import { useStore } from '../model/store';
import { flatten, SEP } from '../model/compound';
import { Clip, Media, Project, Track } from '../model/types';
import { closeGaps, mediaOf, MIN_CLIP, removeClip, trimHead, trimTail } from '../model/ops';
import { checkMissing } from './missing';
import { uid } from './util';

const S = () => useStore.getState();
const HOP = 0.02;

export type CutStrength = 'loose' | 'normal' | 'tight';
// Same numbers as the auto-edit tool's presets (STRENGTH in edit.py). padAfter is a little longer than the tool's
// pad: word endings fade out slowly (ㅂ니다…) and the app often listens to camera sound, not a clip-on mic.
export const CUT_STRENGTHS: { id: CutStrength; name: string; note: string; minCut: number; padBefore: number; padAfter: number }[] = [
  { id: 'loose', name: '느슨', note: '약 0.8초 넘게 쉬는 곳만', minCut: 0.5, padBefore: 0.15, padAfter: 0.15 },
  { id: 'normal', name: '보통', note: '약 0.3초 넘게 쉬는 곳', minCut: 0.12, padBefore: 0.07, padAfter: 0.09 },
  { id: 'tight', name: '바짝', note: '약 0.2초만 쉬어도', minCut: 0.08, padBefore: 0.05, padAfter: 0.06 },
];
const MIN_BLIP = 0.12; // shorter sounds (lip smacks, clicks) are not speech
const MIN_KEEP = 0.3; // shorter leftovers are dropped
const EDGE_FADE = 0.02; // tiny sound fade at each cut, so cuts don't click
const BREATH_LEN = 0.5; // a sound shorter than this that never gets loud is a breath, a sniff or a bump, not a word
const BREATH_DB = 20; // "never gets loud": its peak stays this many dB under the loud speech
const NOWORD_LEN = 1; // with captions: a sound shorter than this with no caption over it is not speech (like the tool)

const NO_SIGNAL = -90; // dB: digital silence, no microphone is this quiet

const n = (sec: number) => Math.ceil(sec / HOP - 1e-9);

function runs(mask: boolean[]): [number, number][] {
  const out: [number, number][] = [];
  let s = -1;
  for (let i = 0; i <= mask.length; i++) {
    const on = i < mask.length && mask[i];
    if (on && s < 0) s = i;
    if (!on && s >= 0) { out.push([s, i]); s = -1; }
  }
  return out;
}
function closeRuns(rs: [number, number][], g: number) {
  const out: [number, number][] = [];
  for (const [s, e] of rs) {
    const last = out[out.length - 1];
    if (last && s - last[1] < g) last[1] = Math.max(e, last[1]);
    else out.push([s, e]);
  }
  return out;
}

/**
 * loudness above which a frame counts as speech, from the recording itself: a third of the way from the room's
 * background noise up to the loud speech. A clip-on mic in a quiet room gives about -50 dB (the auto-edit tool's
 * fixed value); a camera mic in a noisy room gets a higher line so the hum between sentences counts as a pause.
 */
export function levelsOf(db: Float32Array, a: number, b: number) {
  // stretches without any signal (mic switched off, padding) are not the room: they would pull the line under its noise
  const v = Array.from(db.subarray(a, b)).filter((x) => x > NO_SIGNAL).sort((x, y) => x - y);
  if (!v.length) return { thr: -200, loud: -200, floor: -200 };
  let floor = v[Math.floor(v.length * 0.1)];
  let loud = v[Math.floor(v.length * 0.95)];
  if (loud - floor < 15 && floor < -40) {
    // someone talks for only a few seconds of a long clip: the loudest half second tells how loud talking is here
    const top = v[Math.max(0, v.length - 1 - n(0.5))];
    if (top - floor >= 20) loud = top;
  }
  // pauses made silent by a noise gate: what is left is nearly all talking, and its quiet word endings are not noise
  if (v.length < (b - a) * 0.95) floor = Math.min(floor, loud - 35);
  // never under the auto-edit tool's -50 dB when people talk at a normal level: in a very quiet recording the line
  // would sink to -60 dB, and breaths and rustling between the sentences would count as talking
  const thr = Math.min(loud - 12, Math.max(floor + 6, floor + (loud - floor) * 0.35, Math.min(-50, loud - 22)));
  return { thr, loud, floor };
}

/** the noise of a whole recording: its quietest moments, dB */
function hissOf(db: Float32Array) {
  const v = db.filter((x) => x > NO_SIGNAL).sort();
  return v.length ? v[Math.floor(v.length * 0.02)] : -200;
}

/**
 * parts of [a, b) (frame indices) to keep.
 * words: optional, frames (same indexing as db) where captions say someone talks; short sounds outside them are dropped.
 * spoken: optional, 1 = beside a word that was heard (exact word times), 2 = the word itself: quiet word starts and endings
 *   there are kept.
 * hiss: optional, frames that are only air: breaths right beside or between words are cut too.
 */
export function keptRanges(db: Float32Array, a: number, b: number, strength: CutStrength, words?: Uint8Array | null, spoken?: Uint8Array, hiss?: Uint8Array | null): [number, number][] {
  const st = CUT_STRENGTHS.find((x) => x.id === strength)!;
  const { thr, loud, floor } = levelsOf(db, a, b);
  const mask: boolean[] = [];
  for (let i = a; i < b; i++) mask.push((db[i] ?? -200) > thr);
  let raw = runs(mask);
  // only trust the captions when they cover most of the talking here (not when just a few lines were added by hand)
  if (words) {
    let voiced = 0, covered = 0;
    for (let i = 0; i < mask.length; i++) if (mask[i]) { voiced++; if (words[i + a]) covered++; }
    if (!voiced || covered < voiced * 0.7) words = null;
  }
  const peak = (s: number, e: number) => { let m = -200; for (let i = s + a; i < e + a; i++) m = Math.max(m, db[i] ?? -200); return m; };
  if (words) {
    // talking is many short sounds: a whole stretch of them without a word is speech the captions missed, so it stays.
    // With exact word times also a short one as loud as the talking: a stray cough is better than a lost word
    const missed = closeRuns(raw, n(0.25)).filter(([s, e]) => (e - s >= n(NOWORD_LEN) || (!!spoken && e - s >= n(0.2) && peak(s, e) > loud - 10)) && !words!.subarray(s + a, e + a).some((x) => x > 0));
    raw = raw.filter(([s, e]) => e - s >= n(NOWORD_LEN) || words!.subarray(s + a, e + a).some((x) => x > 0) || missed.some((m) => s >= m[0] && e <= m[1]));
  }
  if (words && spoken) {
    // a word fades in and out below the line ("…ㅂ니다"): follow it down a little, 0.3 s at most. (Not
    // down to the room noise: in a quiet room that is 20 dB lower, and the echo of every word stayed as a pause.)
    const low = Math.min(thr, Math.max(floor + 4, floor + (loud - floor) * 0.18, thr - 4));
    const more = (i: number) => i >= 0 && i < mask.length && (db[i + a] ?? -200) > low && spoken[i + a] > 0;
    for (const r of raw) {
      for (let k = 0; k < n(0.3) && more(r[0] - 1); k++) r[0]--;
      for (let k = 0; k < n(0.3) && more(r[1]); k++) r[1]++;
    }
    raw = closeRuns(raw, 1);
  }
  const closure = Math.min(0.25, Math.max(0.1, st.minCut + 0.03));
  const voiced = closeRuns(raw, n(closure))
    .filter(([s, e]) => e - s >= n(MIN_BLIP))
    // breaths, sniffs and mouth noises between sentences: short and never as loud as words
    .filter(([s, e]) => e - s >= n(BREATH_LEN) || peak(s, e) > Math.max(thr + 6, loud - BREATH_DB));
  if (!spoken) {
    // without exact word times: follow a fading word ending ("…ㅂ니다") down below the line, as long as it only gets quieter
    const room = Array.from(db.subarray(a, b)).sort((x, y) => x - y)[Math.floor((b - a) * 0.3)] ?? -90;
    const low = Math.max(thr - 6, room + 6);
    for (const r of voiced) {
      let m = Infinity;
      for (let k = 0; k < n(0.3) && r[1] < b - a && db[r[1] + a] > low && db[r[1] + a] <= m + 3; k++) { m = Math.min(m, db[r[1] + a]); r[1]++; }
      for (let k = 0; k < n(0.25) && r[0] > 0 && db[r[0] - 1 + a] > low; k++) r[0]--;
    }
  }
  const len = b - a, pb = n(st.padBefore), pa = n(st.padAfter), mc = n(st.minCut);
  let merged: [number, number][] = [];
  for (const [s0, e0] of voiced) {
    const s = Math.max(0, s0 - pb), e = Math.min(len, e0 + pa);
    const last = merged[merged.length - 1];
    if (last && s <= last[1]) last[1] = Math.max(e, last[1]);
    else merged.push([s, e]);
  }
  merged = closeRuns(merged, mc);
  if (merged.length) {
    if (merged[0][0] < mc) merged[0][0] = 0;
    if (len - merged[merged.length - 1][1] < mc) merged[merged.length - 1][1] = len;
  }
  merged = cutQuiet(merged);
  return merged.filter(([s, e]) => e - s >= n(MIN_KEEP)).map(([s, e]) => [s + a, e + a]);

  /** pauses that are not silent (a breath, rustling, room echo), so they ended up inside the kept parts: like the tool */
  function cutQuiet(kept: [number, number][]) {
    const talk = Array.from(db.subarray(a, b)).filter((x) => x > thr).sort((x, y) => x - y);
    if (!talk.length) return kept;
    const speech = talk[Math.floor(talk.length * 0.75)];
    const mask: boolean[] = [];
    for (let i = a; i < b; i++) mask.push(db[i] < speech - 13);
    const cuts: [number, number][] = [];
    for (const [s0, e] of closeRuns(runs(mask), n(0.06))) {
      // a short sound right behind the talking is the word's own ending ("…ks", a soft "…다"): the pause starts after it
      let s = s0, till = s0;
      for (let i = s0; i < Math.min(e, s0 + n(0.4)) && i - till <= n(0.08); i++) if (db[i + a] > thr) till = i + 1;
      if (till - s0 < n(0.3)) s = till;
      // only between louder talking: a sentence said softly on its own ("연주를 하는 거죠") is a kept part itself and stays
      let air = 0;
      if (hiss) for (let i = s; i < e; i++) if (hiss[i + a] && db[i + a] > floor + 4) air++;
      const cut: [number, number] | null =
        strength !== 'loose' && e - s >= n(0.24) && air > (e - s) / 2 ? [s + n(0.06), e - n(0.1)]
        : e - s >= n(strength === 'loose' ? 0.75 : 0.3) && kept.some(([x, y]) => x < s0 && e < y) ? [s + n(0.1), e - n(0.15)] : null;
      if (cut && !(spoken && spoken.subarray(cut[0] + a, cut[1] + a).some((x) => x > 1))) cuts.push(cut);
    }
    const mk = n(MIN_KEEP), out: [number, number][] = [];
    for (const [s, e] of kept) {
      const cs = cuts.map(([x, y]) => [Math.max(x, s), Math.min(y, e)] as [number, number]).filter(([x, y]) => y > x);
      let cur = s;
      cs.forEach(([x, y], i) => {
        // never leave a crumb of a word between two cuts
        const left = x - cur, right = (cs[i + 1]?.[0] ?? e) - y;
        if ((left > 0 && left < mk) || (right > 0 && right < mk)) return;
        if (left > 0) out.push([cur, x]);
        cur = y;
      });
      if (cur < e) out.push([cur, e]);
    }
    return out;
  }
}

export interface Heard { clip: Clip; media: Media; t0: number; t1: number }

/**
 * the sounds we listen to for a main clip, in timeline order: its own sound, or (when it is muted) the recordings under
 * it. A long video often has several recordings, or one that covers only a part of it: the recording that overlaps it
 * most comes first, and the others are used where that one has nothing.
 */
export function soundsFor(p: Project, c: Clip): Heard[] {
  const mainTrack = p.tracks.find((t) => t.kind === 'video')!;
  const end = c.start + c.duration;
  const own = mediaOf(p, c);
  const whole = (): Heard[] => (own?.hasAudio ? [{ clip: c, media: own, t0: c.start, t1: end }] : []);
  if (!c.compound && own?.hasAudio && c.volume > 0.05 && !mainTrack.muted) return whole();
  // inside a compound clip (e.g. original video + its mic), or detached sound (separate mic, or a project from the auto-edit tool)
  const tracks = c.compound ? flatten(p).tracks : p.tracks.filter((t) => t !== mainTrack && (t.kind === 'audio' || t.kind === 'video'));
  const found: (Heard & { ov: number })[] = [];
  for (const t of tracks) {
    if (t.muted) continue;
    for (const o of t.clips) {
      const m = mediaOf(p, o);
      if ((c.compound && !o.id.startsWith(c.id + SEP)) || !m || o.disabled || o.volume <= 0.05 || !(m.hasAudio || m.kind === 'audio') || o.reversedPath || o.curve) continue;
      const t0 = Math.max(c.start, o.start), t1 = Math.min(end, o.start + o.duration);
      if (t1 > t0) found.push({ clip: o, media: m, t0, t1, ov: t1 - t0 });
    }
  }
  found.sort((x, y) => y.ov - x.ov);
  if (!c.compound && !(found[0]?.ov >= Math.min(1, c.duration * 0.3))) return whole();
  const out: Heard[] = [];
  let free: [number, number][] = [[c.start, end]];
  for (const { clip, media, t0, t1 } of found) {
    for (const [s, e] of free) {
      const a = Math.max(s, t0), b = Math.min(e, t1);
      if (b - a >= 0.05) out.push({ clip, media, t0: a, t1: b });
    }
    free = without(free, [[t0, t1]]);
  }
  return out.sort((x, y) => x.t0 - y.t0);
}

/**
 * where the other recordings inside a compound clip (a guitar line beside the voice, the camera's sound where nothing
 * was recorded) can be heard, in timeline seconds: a pause in the talking is no pause while something is played.
 * Like the auto-edit tool's "both", with its -55 dB line for instruments.
 */
export async function otherSounds(p: Project, c: Clip, main: Heard, strength: CutStrength): Promise<[number, number][]> {
  if (!c.compound) return [];
  const st = CUT_STRENGTHS.find((x) => x.id === strength)!;
  const out: [number, number][] = [];
  for (const t of flatten(p).tracks) {
    if (t.muted) continue;
    for (const o of t.clips) {
      const m = mediaOf(p, o);
      if (o.id === main.clip.id || !o.id.startsWith(c.id + SEP) || !m || o.disabled || o.volume <= 0.05 || !(m.hasAudio || m.kind === 'audio') || o.reversedPath || o.curve) continue;
      // the camera's own sound next to a recording of the same thing says nothing new
      if (t.kind === 'video' && main.t0 < o.start + o.duration && main.t1 > o.start) continue;
      const db = await window.moa.levels(o.voice?.file || m.playPath || m.path);
      const a = Math.max(0, Math.floor(o.in / HOP)), b = Math.min(db.length, Math.ceil((o.in + o.duration * o.speed) / HOP));
      const { loud, floor } = levelsOf(db, a, b);
      if (b - a < n(0.2) || loud < -45) continue; // nothing but hiss
      // never under the recording's own noise: a hissing or noisy second mic would count as playing all the time
      const thr = Math.max(-55, hissOf(db) + 6, Math.min(floor + 6, loud - 25));
      const mask: boolean[] = [];
      for (let i = a; i < b; i++) mask.push(db[i] > thr);
      for (const [s, e] of closeRuns(runs(mask), n(0.25))) {
        if (e - s < n(MIN_BLIP)) continue;
        const at = (f: number) => Math.min(o.start + o.duration, Math.max(o.start, o.start + ((f + a) * HOP - o.in) / o.speed));
        // only as far as `main` is listened to: elsewhere this recording may be the one listened to
        const from = Math.max(main.t0, at(s) - st.padBefore), to = Math.min(main.t1, at(e) + st.padAfter);
        if (to > from) out.push([from, to]);
      }
    }
  }
  return out;
}

/** takes the ranges `keep` out of the ranges `gaps` */
export function without(gaps: [number, number][], keep: [number, number][]): [number, number][] {
  let out = gaps;
  for (const [a, b] of keep) out = out.flatMap(([s, e]) => (b <= s || a >= e ? [[s, e]] : [[s, a], [b, e]].filter(([x, y]) => y - x > 1e-6)) as [number, number][]);
  return out;
}

/**
 * removes the timeline range [a, b) from every track and pulls everything after it left (ripple delete).
 * Video/audio clips are split so their sound stays in sync; titles, captions and stickers are shortened or moved.
 */
export function rippleDelete(p: Project, a: number, b: number) {
  const len = b - a;
  for (const t of p.tracks) {
    for (const c of [...t.clips]) {
      const ce = c.start + c.duration;
      if (ce <= a + 1e-6) continue;
      if (c.start >= b - 1e-6) { c.start -= len; continue; }
      const m = mediaOf(p, c);
      const splittable = (!!c.compound || (!!m && m.kind !== 'image')) && !c.text && !c.board && !c.sticker && !c.effect;
      if (!splittable) {
        // shorten by the part that is removed; gone if nothing is left
        const left = c.duration - (Math.min(ce, b) - Math.max(c.start, a));
        if (left < MIN_CLIP) { removeClip(p, c.id); continue; }
        c.start = c.start < a ? c.start : a;
        c.duration = left;
        continue;
      }
      // exact cuts at any length (splitClip refuses parts under MIN_CLIP, which would drop or desync a track)
      const left = a - c.start, right = ce - b;
      if (left <= 1e-6 && right <= 1e-6) { removeClip(p, c.id); continue; }
      if (right > 1e-6) {
        const r: Clip = left > 1e-6 ? structuredClone(c) : c;
        if (r !== c) {
          r.id = uid('c_');
          r.transition = undefined;
          r.animIn = undefined;
          t.clips.splice(t.clips.indexOf(c) + 1, 0, r);
        }
        trimHead(r, b - c.start);
        r.start = a;
        if (r.fadeIn < EDGE_FADE) r.fadeIn = EDGE_FADE;
      }
      if (left > 1e-6) {
        trimTail(c, left);
        if (c.fadeOut < EDGE_FADE) c.fadeOut = EDGE_FADE;
      }
    }
  }
  if (p.markers) p.markers = p.markers.filter((mk) => mk.t < a || mk.t >= b).map((mk) => (mk.t >= b ? { ...mk, t: mk.t - len } : mk));
}

/**
 * cuts on whole video frames (like the tool's frame-exact cuts): no half frames, no doubled or skipped frame at a cut.
 * Rounds outwards from the speech, so the kept parts only grow. edges: clip starts/ends, where a cut goes right to it.
 */
export function frameGaps(gaps: [number, number][], edges: Set<number>, fps: number): [number, number][] {
  // a pause that runs from one recording into the next is one pause
  return closeRuns([...gaps].sort((x, y) => x[0] - y[0]).map(([s, e]) => [s, e]), 1e-6)
    .map(([s, e]) => [edges.has(s) ? s : Math.ceil(s * fps - 1e-6) / fps, edges.has(e) ? e : Math.floor(e * fps + 1e-6) / fps] as [number, number])
    // a single-frame cut only makes the picture twitch: leave those
    .filter(([s, e]) => e - s >= Math.max(0.06, 2 / fps) - 1e-6);
}

/** takes the (sorted, separate) time ranges out of every track */
export function removeGaps(p: Project, gaps: [number, number][]) {
  // from the last one to the first, so earlier times stay valid
  for (let i = gaps.length - 1; i >= 0; i--) rippleDelete(p, gaps[i][0], gaps[i][1]);
  closeGaps(p.tracks.find((t) => t.kind === 'video')!);
}

/**
 * cuts the pauses out of main-track clips (the selected ones, or all of them).
 * Every other track is cut the same way, so separate voice tracks, captions and music stay in sync.
 */
export async function cutPauses(strength: CutStrength, onlySelected: boolean) {
  if (S().project && (await checkMissing(true)).length) return S().showToast('원본 파일을 찾을 수 없어서 소리를 들을 수 없어요. 화면 맨 위의 안내를 봐 주세요');
  const p0 = S().project;
  if (!p0) return;
  const main = p0.tracks.find((t) => t.kind === 'video');
  if (!main) return;
  const sel = new Set([...S().multi, ...(S().selectedId ? [S().selectedId!] : [])]);
  const targets = main.clips
    .filter((c) => (!onlySelected || sel.has(c.id)) && !c.disabled && !c.reversedPath && !c.curve)
    .flatMap((c) => soundsFor(p0, c).map((snd) => ({ c, snd })));
  if (!targets.length) return S().showToast(onlySelected ? '메인 트랙에서 소리가 있는 영상 클립을 골라 주세요' : '메인 트랙에 소리가 있는 영상이 없어요');
  // clips that can't be listened to are named in the message at the end, so nobody wonders why they are still whole
  const skipped = main.clips.filter((c) => (!onlySelected || sel.has(c.id)) && (c.compound || mediaOf(p0, c)?.kind === 'video') && !targets.some((x) => x.c === c)).length;
  // pauses to remove, in timeline seconds
  const gapsAll: [number, number][] = [];
  const edges = new Set<number>(); // clip starts/ends: a pause running into one is cut right to it, not to a frame
  try {
    for (let i = 0; i < targets.length; i++) {
      const { c, snd } = targets[i];
      const { clip: sc, media: m, t0, t1 } = snd; // the part of the sound clip that lies under this main clip
      S().setBusy({ label: `쉬는 구간 찾는 중… ${i + 1}/${targets.length} ${m.name}`, progress: i / targets.length });
      const db = await window.moa.levels(sc.voice?.file || m.playPath || m.path);
      if (t1 - t0 < 1) continue;
      const srcAt = (t: number) => sc.in + (t - sc.start) * sc.speed;
      const toT = (f: number) => Math.min(t1, Math.max(t0, sc.start + (f * HOP - sc.in) / sc.speed));
      const a = Math.floor(srcAt(t0) / HOP), b = Math.min(db.length, Math.ceil(srcAt(t1) / HOP));
      if (b - a < n(1)) continue;
      // captions already on the timeline tell us where words are (the tool uses its speech recognition the same way)
      let words: Uint8Array | null = null;
      const caps = p0.tracks.filter((t) => t.kind === 'text').flatMap((t) => t.clips.filter((x) => x.text?.isCaption));
      if (caps.some((x) => x.start < t1 && x.start + x.duration > t0)) {
        words = new Uint8Array(db.length);
        for (const x of caps) {
          const f0 = Math.max(0, Math.floor(srcAt(Math.max(t0, x.start - 0.12)) / HOP));
          const f1 = Math.min(db.length, Math.ceil(srcAt(Math.min(t1, x.start + x.duration + 0.12)) / HOP));
          if (f1 > f0) words.fill(1, f0, f1);
        }
      }
      const kept = keptRanges(db, a, b, strength, words, undefined, await window.moa.hiss(sc.voice?.file || m.playPath || m.path));
      let pos = a;
      const mine: [number, number][] = [];
      for (const [s, e] of [...kept, [b, b] as [number, number]]) {
        if (s > pos) mine.push([toT(pos), toT(s)]);
        pos = Math.max(pos, e);
      }
      // the sound ends a moment before the picture (or starts a moment after): take that sliver too
      const cs = c.start, ce = c.start + c.duration;
      if (mine.length && Math.abs(mine[mine.length - 1][1] - t1) < 1e-6 && ce - t1 < 0.3) mine[mine.length - 1][1] = ce;
      if (mine.length && Math.abs(mine[0][0] - t0) < 1e-6 && t0 - cs < 0.3) mine[0][0] = cs;
      gapsAll.push(...without(mine, await otherSounds(p0, c, snd, strength)));
      edges.add(t0).add(t1).add(cs).add(ce);
    }
  } catch (e) {
    console.error(e);
    S().setBusy(null);
    return S().showToast('소리를 읽지 못했어요');
  }
  S().setBusy(null);
  const gaps = frameGaps(gapsAll, edges, p0.fps || 30);
  const total = gaps.reduce((s, [a, b]) => s + b - a, 0);
  if (!gaps.length) return S().showToast('자를 만한 쉬는 구간이 없어요');
  S().update((p) => removeGaps(p, gaps));
  S().select(null);
  S().showToast(`${onlySelected ? '고른 클립에서 ' : ''}쉬는 곳 ${gaps.length}군데, 모두 ${total.toFixed(1)}초를 잘랐어요${skipped ? `. 소리가 없거나, 꺼졌거나, 거꾸로·속도 곡선인 영상 ${skipped}개는 그대로 뒀어요` : ''} (되돌리기 ⌘Z)`);
}
