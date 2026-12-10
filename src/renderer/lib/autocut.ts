// Cut pauses automatically (from the auto-edit tool "진휘영상편집"): find where nobody speaks or plays,
// cut those parts out of the main-track clips and let the magnetic main track close up.
// Same rules as the tool's compute_kept: loudness every 20 ms, short gaps inside words kept,
// tiny blips dropped, a little padding around speech, very short pauses left alone.
import { useStore } from '../model/store';
import { Clip, Project } from '../model/types';
import { closeGaps, findClip, mediaOf, MIN_CLIP, removeClip, splitClip } from '../model/ops';

const S = () => useStore.getState();
const HOP = 0.02;

export type CutStrength = 'loose' | 'normal' | 'tight';
export const CUT_STRENGTHS: { id: CutStrength; name: string; note: string; minCut: number; pad: number }[] = [
  { id: 'loose', name: '느슨', note: '0.8초 넘게 쉬는 곳만', minCut: 0.5, pad: 0.15 },
  { id: 'normal', name: '보통', note: '약 0.3초 넘게 쉬는 곳', minCut: 0.12, pad: 0.07 },
  { id: 'tight', name: '바짝', note: '약 0.2초만 쉬어도', minCut: 0.08, pad: 0.05 },
];
const MIN_BLIP = 0.12; // shorter sounds (lip smacks, clicks) are not speech
const MIN_KEEP = 0.3; // shorter leftovers are dropped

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
  const len = b - a, pad = n(st.pad), mc = n(st.minCut);
  let merged: [number, number][] = [];
  for (const [s0, e0] of voiced) {
    const s = Math.max(0, s0 - pad), e = Math.min(len, e0 + pad);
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

/**
 * cuts the pauses out of main-track clips (the selected ones, or all of them).
 * Clips on other tracks move left with the main track so captions and music stay where they were.
 */
export async function cutPauses(strength: CutStrength, onlySelected: boolean) {
  const p0 = S().project;
  if (!p0) return;
  const main = p0.tracks.find((t) => t.kind === 'video');
  if (!main) return;
  const sel = new Set([...S().multi, ...(S().selectedId ? [S().selectedId!] : [])]);
  const targets = main.clips.filter((c) => (!onlySelected || sel.has(c.id)) && !c.disabled && mediaOf(p0, c)?.hasAudio && !c.reversedPath && !c.curve);
  if (!targets.length) return S().showToast(onlySelected ? '메인 트랙에서 소리가 있는 영상 클립을 골라 주세요' : '메인 트랙에 소리가 있는 영상이 없어요');
  // gaps to remove, in timeline seconds, per clip
  const plan: { id: string; gaps: [number, number][] }[] = [];
  try {
    for (let i = 0; i < targets.length; i++) {
      const c = targets[i];
      const m = mediaOf(p0, c)!;
      S().setBusy({ label: `쉬는 구간 찾는 중… ${i + 1}/${targets.length} ${m.name}`, progress: i / targets.length });
      const db = await window.moa.levels(m.playPath || m.path);
      const a = Math.floor(c.in / HOP), b = Math.min(db.length, Math.ceil((c.in + c.duration * c.speed) / HOP));
      if (b - a < n(1)) continue;
      const kept = keptRanges(db, a, b, strength);
      const gaps: [number, number][] = [];
      let pos = a;
      for (const [s, e] of [...kept, [b, b] as [number, number]]) {
        if (s > pos) gaps.push([pos, s]);
        pos = Math.max(pos, e);
      }
      // to timeline time
      const toT = (f: number) => c.start + Math.min(c.duration, Math.max(0, (f * HOP - c.in) / c.speed));
      const tg = gaps.map(([s, e]) => [toT(s), toT(e)] as [number, number]).filter(([s, e]) => e - s >= 0.05);
      if (tg.length) plan.push({ id: c.id, gaps: tg });
    }
  } catch (e) {
    console.error(e);
    S().setBusy(null);
    return S().showToast('소리를 읽지 못했어요');
  }
  S().setBusy(null);
  const all = plan.flatMap((x) => x.gaps).sort((x, y) => x[0] - y[0]);
  const total = all.reduce((s, [a, b]) => s + b - a, 0);
  if (!all.length) return S().showToast('자를 만한 쉬는 구간이 없어요');
  S().update((p) => {
    for (const { id, gaps } of plan) applyGaps(p, id, gaps);
    const mt = p.tracks.find((t) => t.kind === 'video')!;
    closeGaps(mt);
    // everything else follows the main track (like clips connected to it in Final Cut)
    const removedBefore = (t: number) => all.reduce((s, [a, b]) => s + Math.max(0, Math.min(b, t) - a), 0);
    for (const t of p.tracks) {
      if (t === mt) continue;
      for (const c of t.clips) c.start = Math.max(0, c.start - removedBefore(c.start));
    }
    if (p.markers) p.markers = p.markers.map((mk) => ({ ...mk, t: Math.max(0, mk.t - removedBefore(mk.t)) }));
  });
  S().select(null);
  S().showToast(`쉬는 곳 ${all.length}군데, 모두 ${total.toFixed(1)}초를 잘랐어요 (되돌리기 ⌘Z)`);
}

/** removes timeline ranges `gaps` (sorted, inside the clip) from clip `id` by splitting */
function applyGaps(p: Project, id: string, gaps: [number, number][]) {
  // from the last gap to the first, so the left part always keeps the original id
  for (let i = gaps.length - 1; i >= 0; i--) {
    const f = findClip(p, id);
    if (!f) return;
    const c: Clip = f.clip;
    const [ga, gb] = gaps[i];
    const end = c.start + c.duration;
    if (gb < end - MIN_CLIP) splitClip(p, id, gb); // right part keeps playing after the gap
    const cur = findClip(p, id)!.clip;
    if (ga > cur.start + MIN_CLIP) {
      const mid = splitClip(p, id, ga);
      if (mid) removeClip(p, mid);
    } else {
      // the gap starts the clip: drop this piece; earlier gaps can't exist
      removeClip(p, id);
      return;
    }
  }
}
