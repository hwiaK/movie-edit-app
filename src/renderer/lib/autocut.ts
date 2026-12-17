// Cut pauses automatically (from the auto-edit tool "진휘영상편집"): find where nobody speaks or plays,
// cut those parts out of the main-track clips and let the magnetic main track close up.
// Same rules as the tool's compute_kept: loudness every 20 ms, short gaps inside words kept,
// tiny blips dropped, a little padding around speech, very short pauses left alone.
import { useStore } from '../model/store';
import { Clip, Media, Project, Track } from '../model/types';
import { closeGaps, findClip, mediaOf, MIN_CLIP, removeClip, splitClip } from '../model/ops';

const S = () => useStore.getState();
const HOP = 0.02;

export type CutStrength = 'loose' | 'normal' | 'tight';
// padBefore is shorter than padAfter: word endings fade out slowly (ㅂ니다…) and need more room than starts
export const CUT_STRENGTHS: { id: CutStrength; name: string; note: string; minCut: number; padBefore: number; padAfter: number }[] = [
  { id: 'loose', name: '느슨', note: '1초 넘게 쉬는 곳만', minCut: 0.5, padBefore: 0.2, padAfter: 0.3 },
  { id: 'normal', name: '보통', note: '약 0.5초 넘게 쉬는 곳', minCut: 0.2, padBefore: 0.12, padAfter: 0.18 },
  { id: 'tight', name: '바짝', note: '약 0.3초만 쉬어도', minCut: 0.1, padBefore: 0.08, padAfter: 0.12 },
];
const MIN_BLIP = 0.12; // shorter sounds (lip smacks, clicks) are not speech
const MIN_KEEP = 0.3; // shorter leftovers are dropped
const EDGE_FADE = 0.02; // tiny sound fade at each cut, so cuts don't click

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

/** loudness above which a frame counts as sound: follows the recording's own noise floor */
function threshold(db: Float32Array, a: number, b: number) {
  const v = Array.from(db.subarray(a, b)).sort((x, y) => x - y);
  if (!v.length) return -50;
  const floor = v[Math.floor(v.length * 0.1)], loud = v[Math.floor(v.length * 0.95)];
  return Math.max(floor + 8, Math.min(loud - 22, -50));
}

/** parts of [a, b) (frame indices) to keep */
export function keptRanges(db: Float32Array, a: number, b: number, strength: CutStrength): [number, number][] {
  const st = CUT_STRENGTHS.find((x) => x.id === strength)!;
  const thr = threshold(db, a, b);
  const mask: boolean[] = [];
  for (let i = a; i < b; i++) mask.push((db[i] ?? -200) > thr);
  const closure = Math.min(0.25, Math.max(0.1, st.minCut + 0.03));
  const voiced = closeRuns(runs(mask), n(closure)).filter(([s, e]) => e - s >= n(MIN_BLIP));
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
  return merged.filter(([s, e]) => e - s >= n(MIN_KEEP)).map(([s, e]) => [s + a, e + a]);
}

/** the sound we listen to for a main clip: its own sound, or (when it is muted) the recording under it */
function soundFor(p: Project, c: Clip): { clip: Clip; media: Media; track: Track } | null {
  const mainTrack = p.tracks.find((t) => t.kind === 'video')!;
  const m = mediaOf(p, c);
  if (m?.hasAudio && c.volume > 0.05 && !mainTrack.muted) return { clip: c, media: m, track: mainTrack };
  // detached sound (separate mic, or a project from the auto-edit tool): the audible clip that overlaps it most
  let best: { clip: Clip; media: Media; track: Track } | null = null, bestOv = 0;
  for (const t of p.tracks) {
    if (t === mainTrack || t.muted || (t.kind !== 'audio' && t.kind !== 'video')) continue;
    for (const o of t.clips) {
      const om = mediaOf(p, o);
      if (!om || o.disabled || o.volume <= 0.05 || !(om.hasAudio || om.kind === 'audio') || o.reversedPath || o.curve) continue;
      const ov = Math.min(c.start + c.duration, o.start + o.duration) - Math.max(c.start, o.start);
      if (ov > bestOv) { bestOv = ov; best = { clip: o, media: om, track: t }; }
    }
  }
  if (best && bestOv >= Math.min(1, c.duration * 0.3)) return best;
  return m?.hasAudio ? { clip: c, media: m, track: mainTrack } : null;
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
      const splittable = !!m && m.kind !== 'image' && !c.text && !c.board && !c.sticker && !c.effect;
      if (!splittable) {
        // shorten by the part that is removed; gone if nothing is left
        const left = c.duration - (Math.min(ce, b) - Math.max(c.start, a));
        if (left < MIN_CLIP) { removeClip(p, c.id); continue; }
        c.start = c.start < a ? c.start : a;
        c.duration = left;
        continue;
      }
      let mid = c.id;
      if (c.start < a - MIN_CLIP) {
        const r = splitClip(p, c.id, a);
        if (!r) continue;
        if (c.fadeOut === 0) c.fadeOut = EDGE_FADE;
        mid = r;
      }
      const f = findClip(p, mid)!;
      if (f.clip.start + f.clip.duration > b + MIN_CLIP) {
        const r = splitClip(p, mid, b);
        if (r) {
          const right = findClip(p, r)!.clip;
          right.start -= len;
          if (right.fadeIn === 0) right.fadeIn = EDGE_FADE;
        }
      }
      removeClip(p, mid);
    }
  }
  if (p.markers) p.markers = p.markers.filter((mk) => mk.t < a || mk.t >= b).map((mk) => (mk.t >= b ? { ...mk, t: mk.t - len } : mk));
}

/**
 * cuts the pauses out of main-track clips (the selected ones, or all of them).
 * Every other track is cut the same way, so separate voice tracks, captions and music stay in sync.
 */
export async function cutPauses(strength: CutStrength, onlySelected: boolean) {
  const p0 = S().project;
  if (!p0) return;
  const main = p0.tracks.find((t) => t.kind === 'video');
  if (!main) return;
  const sel = new Set([...S().multi, ...(S().selectedId ? [S().selectedId!] : [])]);
  const targets = main.clips
    .filter((c) => (!onlySelected || sel.has(c.id)) && !c.disabled && !c.reversedPath && !c.curve)
    .map((c) => ({ c, snd: soundFor(p0, c) }))
    .filter((x) => x.snd);
  if (!targets.length) return S().showToast(onlySelected ? '메인 트랙에서 소리가 있는 영상 클립을 골라 주세요' : '메인 트랙에 소리가 있는 영상이 없어요');
  // pauses to remove, in timeline seconds
  const gapsAll: [number, number][] = [];
  try {
    for (let i = 0; i < targets.length; i++) {
      const { c } = targets[i];
      const { clip: sc, media: m } = targets[i].snd!;
      S().setBusy({ label: `쉬는 구간 찾는 중… ${i + 1}/${targets.length} ${m.name}`, progress: i / targets.length });
      const db = await window.moa.levels(sc.voice?.file || m.playPath || m.path);
      // the part of the sound clip that lies under this main clip, in source frames
      const t0 = Math.max(c.start, sc.start), t1 = Math.min(c.start + c.duration, sc.start + sc.duration);
      if (t1 - t0 < 1) continue;
      const srcAt = (t: number) => sc.in + (t - sc.start) * sc.speed;
      const toT = (f: number) => Math.min(t1, Math.max(t0, sc.start + (f * HOP - sc.in) / sc.speed));
      const a = Math.floor(srcAt(t0) / HOP), b = Math.min(db.length, Math.ceil(srcAt(t1) / HOP));
      if (b - a < n(1)) continue;
      const kept = keptRanges(db, a, b, strength);
      let pos = a;
      for (const [s, e] of [...kept, [b, b] as [number, number]]) {
        if (s > pos) gapsAll.push([toT(pos), toT(s)]);
        pos = Math.max(pos, e);
      }
    }
  } catch (e) {
    console.error(e);
    S().setBusy(null);
    return S().showToast('소리를 읽지 못했어요');
  }
  S().setBusy(null);
  const gaps = gapsAll.filter(([s, e]) => e - s >= 0.05).sort((x, y) => x[0] - y[0]);
  const total = gaps.reduce((s, [a, b]) => s + b - a, 0);
  if (!gaps.length) return S().showToast('자를 만한 쉬는 구간이 없어요');
  S().update((p) => {
    // from the last pause to the first, so earlier times stay valid
    for (let i = gaps.length - 1; i >= 0; i--) rippleDelete(p, gaps[i][0], gaps[i][1]);
    closeGaps(p.tracks.find((t) => t.kind === 'video')!);
  });
  S().select(null);
  S().showToast(`쉬는 곳 ${gaps.length}군데, 모두 ${total.toFixed(1)}초를 잘랐어요 (되돌리기 ⌘Z)`);
}
