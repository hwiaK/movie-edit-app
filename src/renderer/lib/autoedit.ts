// Automatic edit for talking videos (lessons, information): listen → transcript with word times → suggestions
// (on-device rules, then an AI the user picks) → the user checks the list → everything is cut in one go.
// The words say *what* to cut, the loudness of the sound says exactly *where*, so cuts land in the quiet between words.
import { create } from 'zustand';
import { useStore } from '../model/store';
import { Clip, Project } from '../model/types';
import { addTrack } from '../model/ops';
import { defaultText, makeClip, projectDuration, TEXT_PRESETS } from '../model/defaults';
import { CUT_STRENGTHS, CutStrength, frameGaps, keptRanges, levelsOf, otherSounds, removeGaps, soundsFor, without } from './autocut';
import { checkMissing } from './missing';
import { HISS_N, isHiss } from '../../main/hiss';
import { CaptionOptions, freeRecognizer, isInvented, recognize, speechRegions, WORD_MIN } from './captions';
import { captionLines } from './captionLines';
import { findMistakes, joinUnfinished, makeSentences, Sentence, settleRepeats, timedText, VideoKind, Word } from './transcript';

const S = () => useStore.getState();
const HOP = 0.02, RATE = 16000;
export type Pauses = CutStrength | 'off';

interface Sound {
  pcm: Float32Array;
  /** loudness every 20 ms of the timeline */
  db: Float32Array;
  /** stretches that come from one recording (their loudness can be compared), timeline seconds */
  ranges: { t0: number; t1: number }[];
  /** clip starts and ends */
  edges: Set<number>;
  /** where a second recording (a guitar line) can be heard, timeline seconds */
  played?: [number, number][];
  /** 20 ms pieces that are only air (breaths), see main/hiss.ts */
  hiss?: Uint8Array;
}
interface State {
  projectId: string | null;
  /** what the timeline looked like when it was listened to: other cuts since then make the times wrong */
  sig: string;
  kind: VideoKind;
  list: Sentence[];
  sound: Sound | null;
  set: (s: Partial<State>) => void;
  /** changes one sentence */
  edit: (n: number, f: (x: Sentence) => void) => void;
}
const KEEP = 'moa.autoEdit';
export const useAutoEdit = create<State>((set, get) => ({
  projectId: null, sig: '', kind: 'lesson', list: [], sound: null,
  set: (s) => { set(s); keep(); },
  edit: (n, f) => {
    set({ list: get().list.map((x) => { if (x.n !== n) return x; const y = structuredClone(x); f(y); return y; }) });
    keep();
  },
}));
/** remembered until it is used: people leave the app to ask their AI, and may close it meanwhile */
function keep() {
  const { projectId, sig, kind, list } = useAutoEdit.getState();
  try {
    if (projectId && list.length) localStorage.setItem(KEEP, JSON.stringify({ projectId, sig, kind, list }));
    else localStorage.removeItem(KEEP);
  } catch { localStorage.removeItem(KEEP); }
}

const signature = (p: Project) => {
  const text = p.tracks.filter((t) => t.kind === 'video' || t.kind === 'audio').map((t) => (t.muted ? 'm' : '') + t.clips.map((c) => [c.mediaId ?? c.compound, c.start.toFixed(3), c.duration.toFixed(3), c.in.toFixed(3), c.speed, c.volume > 0.05, !!c.disabled].join()).join(';')).join('|');
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(36) + text.length;
};

/** the list made for this project earlier, if it still fits the timeline */
export function resume(p: Project): 'ready' | 'changed' | 'none' {
  const st = useAutoEdit.getState();
  if (st.projectId !== p.id || !st.list.length) {
    try {
      const k = JSON.parse(localStorage.getItem(KEEP) ?? 'null') as Pick<State, 'projectId' | 'sig' | 'kind' | 'list'> | null;
      if (k?.projectId !== p.id || !k.list?.length) return 'none';
      useAutoEdit.setState({ ...k, sound: null });
    } catch { return 'none'; }
  }
  return useAutoEdit.getState().sig === signature(p) ? 'ready' : 'changed';
}
export const forget = () => useAutoEdit.getState().set({ projectId: null, sig: '', list: [], sound: null });

/** only the talking: the main video's own sound, or the separate recording under it. Music tracks stay out of it */
async function listen(p: Project): Promise<Sound | null> {
  const main = p.tracks.find((t) => t.kind === 'video');
  const clips = [...(main?.clips ?? [])].filter((c) => !c.disabled && !c.reversedPath && !c.curve).sort((a, b) => a.start - b.start);
  const segs: Parameters<typeof window.moa.timelinePcm>[1] = [];
  const ranges: (Sound['ranges'][0] & { from: string })[] = [];
  const edges = new Set<number>();
  const played: [number, number][] = [];
  for (const c of clips) {
    for (const snd of soundsFor(p, c)) {
      const { clip: o, t0, t1 } = snd;
      segs.push({ path: o.voice?.file || snd.media.playPath, in: o.in + (t0 - o.start) * o.speed, out: o.in + (t1 - o.start) * o.speed, start: t0, speed: o.speed, volume: 1, fadeIn: 0, fadeOut: 0 });
      played.push(...(await otherSounds(p, c, snd, 'normal')));
      edges.add(t0).add(t1).add(c.start).add(c.start + c.duration);
      const last = ranges[ranges.length - 1];
      if (last && last.from === snd.media.id && t0 - last.t1 < 0.05) last.t1 = t1;
      else ranges.push({ t0, t1, from: snd.media.id });
    }
  }
  if (!ranges.length) return null;
  const pcm = await window.moa.timelinePcm(projectDuration(p), segs);
  if (!pcm?.length) return null;
  const hop = RATE * HOP, db = new Float32Array(Math.floor(pcm.length / hop)), hiss = new Uint8Array(db.length);
  for (let i = 0; i < db.length; i++) {
    let s = 0;
    for (let k = i * hop; k < (i + 1) * hop; k++) s += pcm[k] * pcm[k];
    db[i] = 20 * Math.log10(Math.sqrt(s / hop) + 1e-7);
    hiss[i] = isHiss(pcm.subarray(i * hop, i * hop + HISS_N)) ? 1 : 0;
  }
  return { pcm, db, hiss, ranges, edges, played };
}

const frames = (s: Sound, r: { t0: number; t1: number }) => [Math.floor(r.t0 / HOP), Math.min(s.db.length, Math.ceil(r.t1 / HOP))] as const;
function lineAt(s: Sound, t: number) {
  const r = s.ranges.find((x) => t >= x.t0 && t <= x.t1) ?? s.ranges[0];
  return levelsOf(s.db, ...frames(s, r)).thr;
}
/** runs of frames in [a, b) that are loud (or quiet), [start, end) */
function runsIn(db: Float32Array, a: number, b: number, thr: number, loud: boolean) {
  const out: [number, number][] = [];
  let s = -1;
  for (let i = Math.max(0, a); i <= Math.min(b, db.length); i++) {
    const on = i < b && i < db.length && db[i] > thr === loud;
    if (on && s < 0) s = i;
    if (!on && s >= 0) { out.push([s, i]); s = -1; }
  }
  return out;
}

/** the recogniser stretches words over the pauses beside them: pull each one in to where the sound really is */
export function tightenWords(words: Word[], s: Sound): Word[] {
  const thr = s.ranges.map((r) => { const l = levelsOf(s.db, ...frames(s, r)); return { r, t: l.thr, loud: l.loud }; });
  const given = words.map((w) => ({ ...w }));
  const out = given.map((w, i) => {
    const { t, loud: high } = thr.find((x) => w.s >= x.r.t0 - 0.1 && w.s <= x.r.t1) ?? thr[0];
    const loud = runsIn(s.db, Math.floor(w.s / HOP), Math.ceil(w.e / HOP), t, true);
    const joined: [number, number][] = [];
    for (const r of loud) { const l = joined[joined.length - 1]; if (l && r[0] - l[1] < 0.2 / HOP) l[1] = r[1]; else joined.push([...r]); }
    if (!joined.length) return w;
    const longest = (rs: [number, number][]) => rs.reduce((a, b) => (b[1] - b[0] > a[1] - a[0] ? b : a));
    // the word before a pause was timed over the next one too ("나옵니다 … 음"): the last sound is the next word's when that
    // word got no time of its own, or when the sound runs on into it and is too short for this word
    const next = given[i + 1], end = joined[joined.length - 1], letters = w.t.replace(/[^\p{L}\p{N}]/gu, '').length;
    const shared = !!next && (next.e - next.s < 0.08 || ((s.db[Math.ceil(w.e / HOP)] ?? -99) > t && (end[1] - end[0]) * HOP < 0.13 * letters));
    if (shared && joined.length > 1 && next.s - w.e < 0.1 && joined[0][1] - joined[0][0] >= Math.max(0.16 / HOP, (end[1] - end[0]) * 0.6)) {
      const last = joined.pop()!;
      next.s = Math.max(w.s, last[0] * HOP);
      next.e = Math.max(next.e, last[1] * HOP);
      w = { ...w, e: joined[joined.length - 1][1] * HOP };
    }
    // sound that begins and ends within the word is the word itself; sound that runs on belongs to its neighbour
    const own = joined.length < 2 ? [] : joined.filter(([a, b]) => a * HOP > w.s + 0.03 && b * HOP < w.e - 0.03 && b - a >= 0.16 / HOP && s.db.subarray(a, b).some((x) => x > high - 15));
    const best = longest(own.length ? own : joined);
    return { t: w.t, s: Math.max(w.s, best[0] * HOP), e: Math.min(w.e, best[1] * HOP), from: w.s, to: w.e };
  });
  // the first word after a pause is now and then timed too late: it starts where the talking starts
  // (ㅎ, ㅅ and ㅋ inside a word are quiet for up to a tenth of a second)
  out.forEach((w, i) => {
    const before = i ? out[i - 1].e : 0;
    if (w.s - before < 0.1) return;
    const { t } = thr.find((x) => w.s >= x.r.t0 - 0.1 && w.s <= x.r.t1) ?? thr[0];
    const stop = Math.max(Math.ceil((before + 0.04) / HOP), Math.floor((w.s - 0.6) / HOP));
    let at = Math.round(w.s / HOP);
    for (let k = at - 1, still = 0; k >= stop && still < 7; k--) { if (s.db[k] > t && !s.hiss?.[k]) { at = k; still = 0; } else still++; }
    w.s = Math.min(w.s, at * HOP);
  });
  return out;
}

/** step 1: listen to the video and write down what is said, with the time of every word */
export async function transcribe(opts: CaptionOptions, kind: VideoKind): Promise<string | null> {
  if (!S().project) return null;
  const busy = (progress: number, label: string) => S().setBusy({ label, progress });
  try {
    busy(0, '소리 준비하는 중…');
    if ((await checkMissing(true)).length) return 'missing';
    const p = S().project!; // files found again may have changed it
    const sound = await listen(p);
    if (!sound) return '메인 트랙에 말소리가 있는 영상을 먼저 넣어 주세요.';
    const regions = speechRegions(sound.pcm, RATE, WORD_MIN);
    if (!regions.length) return '말소리를 찾지 못했어요.';
    const heard = await recognize(sound.pcm, opts, true, busy, '받아쓰는 중…');
    const voiced = (a: number, b: number) => regions.reduce((s, r) => s + Math.max(0, Math.min(b, r[1]) - Math.max(a, r[0])), 0);
    const words = tightenWords(heard.map((h) => ({ t: h.text, s: h.start, e: h.end })), sound);
    // made-up text: over silence, faster than anyone talks, or the well-known sign-off lines
    const list = makeSentences(settleRepeats(words)).filter((x) => {
      const len = Math.max(0.01, x.e - x.s), v = voiced(x.s, x.e);
      return /[\p{L}\p{N}]/u.test(x.heard) && v >= Math.min(0.3, len * 0.25) && x.heard.length / len < 30 && !(isInvented(x.heard) && v < len * 0.6);
    }).map((x, i) => ({ ...x, n: i + 1 }));
    if (!list.length) return '알아들은 말이 없어요.';
    findMistakes(list, kind);
    useAutoEdit.getState().set({ projectId: p.id, sig: signature(p), kind, list: joinUnfinished(list), sound });
    return null;
  } catch (e) {
    console.error(e);
    return '받아쓰지 못했어요: ' + (e instanceof Error ? e.message : String(e)).slice(0, 700);
  } finally {
    await freeRecognizer();
    S().setBusy(null);
  }
}

/** looks for mistakes again (after changing the kind of video); what the AI or the user decided stays */
export function recheck(kind: VideoKind) {
  const list = structuredClone(useAutoEdit.getState().list);
  const own = (w: string) => w === 'ai' || w === 'mine';
  for (const x of list) { if (x.cut && !own(x.cut.why)) x.cut = null; x.parts = x.parts.filter((c) => own(c.why)); }
  const kept = new Map(list.map((x) => [x.n, x.cut]));
  findMistakes(list, kind);
  for (const x of list) x.cut = kept.get(x.n) ?? x.cut;
  useAutoEdit.getState().set({ kind, list });
}

/** where to cut for the chosen sentences, parts and pauses: sorted, separate, on whole frames */
export function planCuts(list: Sentence[], s: Sound, pauses: Pauses, fps: number): [number, number][] {
  const st = CUT_STRENGTHS.find((x) => x.id === (pauses === 'off' ? 'normal' : pauses))!;
  const words = list.flatMap((x) => x.words.map((w, i) => {
    // a filler with hardly any sound of its own, right against the next word: there is nothing to cut but that word
    const after = x.words[i + 1], ghost = !!after && w.e - w.s < 0.08 && after.s - w.e < 0.05;
    return { ...w, cut: !!x.cut?.on || x.parts.some((c) => c.on && i >= c.a && i < c.b && !(ghost && c.why === 'filler')) };
  }));
  const gaps: [number, number][] = [];
  const mid = (w: Word) => (w.s + w.e) / 2;
  // the quiet spot between a kept word and a cut word (within a second of the cut word)
  const quiet = (a: number, b: number, side: 'start' | 'end') => {
    const fa = Math.floor(a / HOP), fb = Math.max(fa + 1, Math.ceil(b / HOP));
    const run = runsIn(s.db, fa, fb, lineAt(s, (a + b) / 2), false).filter((r) => r[1] - r[0] >= 2).sort((x, y) => y[1] - y[0] - (x[1] - x[0]))[0];
    if (run) {
      const r0 = run[0] * HOP, r1 = run[1] * HOP;
      if (side === 'start') return run[0] <= fa ? r0 : Math.min(r1, r0 + st.padAfter);
      return run[1] >= fb ? r1 : Math.max(r0, r1 - st.padBefore);
    }
    // no pause between them: the softest moment
    let k = fa;
    for (let i = fa; i < fb; i++) if ((s.db[i] ?? 0) < (s.db[k] ?? 0)) k = i;
    return (k + 0.5) * HOP;
  };
  for (let i = 0; i < words.length; i++) {
    if (!words[i].cut) continue;
    let j = i;
    while (j + 1 < words.length && words[j + 1].cut) j++;
    const first = words[i], last = words[j], prev = words[i - 1], next = words[j + 1];
    const a = quiet(Math.max(prev ? mid(prev) : 0, first.s - 1), mid(first), 'start');
    const b = quiet(mid(last), Math.min(next ? mid(next) : s.db.length * HOP, last.e + 1), 'end');
    if (b > a) gaps.push([a, b]);
    i = j;
  }
  if (pauses !== 'off') {
    const near = new Uint8Array(s.db.length), spoken = new Uint8Array(s.db.length);
    for (const w of words) {
      // also where the recogniser had put the word: speech there that it was not pulled in to is still speech
      near.fill(1, Math.max(0, Math.floor((Math.min(w.s, w.from ?? w.s) - 0.12) / HOP)), Math.ceil((Math.max(w.e, w.to ?? w.e) + 0.12) / HOP));
      // up to half a second past the word: its ending may be too soft for the line it was measured with
      spoken.fill(1, Math.max(0, Math.floor((w.s - 0.1) / HOP)), Math.ceil((w.e + 0.3) / HOP));
    }
    for (const w of words) {
      spoken.fill(2, Math.max(0, Math.floor(w.s / HOP)), Math.ceil(w.e / HOP));
    }
    const quietGaps: [number, number][] = [];
    for (const r of s.ranges) {
      const [a, b] = frames(s, r);
      let pos = r.t0;
      for (const [x, y] of keptRanges(s.db, a, b, pauses, near, spoken, s.hiss)) {
        if (x * HOP > pos + 1e-6) quietGaps.push([pos, Math.min(r.t1, x * HOP)]);
        pos = Math.max(pos, Math.min(r.t1, y * HOP));
      }
      if (r.t1 > pos + 1e-6) quietGaps.push([pos, r.t1]);
    }
    // a guitar playing on its own is no pause
    gaps.push(...without(quietGaps, s.played ?? []));
  }
  gaps.sort((x, y) => x[0] - y[0]);
  const out: [number, number][] = [];
  const kept = words.filter((w) => !w.cut);
  for (const g of gaps) {
    const l = out[out.length - 1];
    // a scrap between two cuts with no word in it would only flash by
    if (l && (g[0] <= l[1] || (g[0] - l[1] < 0.3 && !kept.some((w) => mid(w) > l[1] && mid(w) < g[0])))) l[1] = Math.max(l[1], g[1]);
    else out.push([...g]);
  }
  return frameGaps(out, s.edges, fps);
}

/** the sound, listened to again if it is not in memory (the list was kept from an earlier start of the app) */
export async function ensureSound(): Promise<Sound | null> {
  const p = S().project, st = useAutoEdit.getState();
  if (!p) return null;
  if (st.sound) return st.sound;
  S().setBusy({ label: '소리 준비하는 중…', progress: 0.3 });
  try {
    const sound = await listen(p);
    useAutoEdit.setState({ sound });
    return sound;
  } catch (e) {
    console.error(e);
    return null;
  } finally {
    S().setBusy(null);
  }
}

/** letters in one caption line */
export const captionWidth = (p: Project) => (p.height > p.width ? 16 : 26);

export interface ApplyOptions { pauses: Pauses; captions: boolean; emphasis: boolean }

/** last step: cut everything that is switched on, and add captions and big words. One undo takes it all back */
export async function applyEdit(o: ApplyOptions): Promise<string | null> {
  const p0 = S().project, { list } = useAutoEdit.getState();
  if (!p0 || !list.length) return '먼저 받아쓰기를 해 주세요.';
  if (useAutoEdit.getState().sig !== signature(p0)) return '받아쓴 뒤에 영상이 바뀌었어요. 다시 받아써 주세요.';
  const sound = await ensureSound();
  if (!sound) return '소리를 읽지 못했어요.';
  const gaps = planCuts(list, sound, o.pauses, p0.fps || 30);
  const kept = list.filter((x) => !x.cut?.on);
  if (!kept.length) return '모든 문장이 자르기로 되어 있어요. 남길 문장을 켜 주세요.';
  // where a moment of the old timeline ends up
  const to = (t: number) => t - gaps.reduce((s, [a, b]) => s + Math.max(0, Math.min(t, b) - a), 0);
  const lines: { s: number; e: number; text: string }[] = [];
  if (o.captions) for (const x of kept) {
    for (const l of captionLines(timedText(x), captionWidth(p0))) {
      // a touch early reads better than late, but not over the line before
      const s = Math.max(lines[lines.length - 1]?.e ?? 0, to(l.s) - 0.06);
      lines.push({ s, e: Math.max(s, to(l.e)), text: l.text });
    }
  }
  // each line stays until the next one comes, unless there is a real pause
  lines.forEach((l, i) => { const n = lines[i + 1]; l.e = n && n.s - l.e < 0.6 ? Math.max(l.s + 0.05, n.s) : Math.max(l.s + 0.3, l.e + 0.15); if (n && l.e > n.s) l.e = Math.max(l.s + 0.05, n.s); });
  const total = gaps.reduce((s, [a, b]) => s + b - a, 0);
  S().update((p) => {
    if (o.captions) for (const t of p.tracks) if (t.kind === 'text') t.clips = t.clips.filter((c) => !c.text?.isCaption);
    removeGaps(p, gaps);
    const end = projectDuration(p);
    if (lines.length) {
      const old = p.tracks.find((t) => t.kind === 'text' && t.name === '자막' && !t.clips.length && !t.locked);
      const tr = old ?? addTrack(p, 'text', '자막');
      const style = TEXT_PRESETS.find((x) => x.id === 'caption')!.style;
      for (const l of lines) {
        const c = makeClip({ start: l.s, duration: Math.max(0.05, Math.min(end, l.e) - l.s), text: { ...defaultText(l.text), ...style, isCaption: true } });
        c.transform.y = 0.84;
        tr.clips.push(c);
      }
    }
    const big = o.emphasis ? kept.filter((x) => x.emph?.trim()) : [];
    if (big.length) {
      const tr = addTrack(p, 'text', '강조');
      const style = TEXT_PRESETS.find((x) => x.id === 'yellow')!.style;
      big.forEach((x, i) => {
        const s = to(x.s), next = big[i + 1] ? to(big[i + 1].s) : end;
        const d = Math.min(next - s, end - s, Math.max(1.6, Math.min(4, to(x.e) - s)));
        if (d < 0.4) return;
        const c = makeClip({ start: s, duration: d, text: { ...defaultText(x.emph!.trim()), ...style, size: 96 } });
        c.transform.y = 0.17;
        c.animIn = { type: 'pop', duration: 0.3 };
        c.animOut = { type: 'fade', duration: 0.2 };
        tr.clips.push(c);
      });
    }
  });
  S().select(null);
  S().setTime(0);
  forget();
  S().showToast(`${gaps.length}군데, 모두 ${total.toFixed(1)}초를 잘랐어요 (되돌리기 ⌘Z)`);
  return null;
}

