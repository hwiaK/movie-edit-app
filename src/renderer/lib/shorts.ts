// Shorts (from the auto-edit tool "진휘영상편집"): pick 20–60 s parts of the edit and turn each into its own
// vertical (9:16) project. Suggestions are free and on-device: they follow the captions (where a thought
// starts after a pause and ends on a finished sentence, with lots of talking in between).
import { useStore } from '../model/store';
import { Clip, Project, Track } from '../model/types';
import { projectDuration } from '../model/defaults';
import { usedBy } from '../model/compound';
import { uid } from './util';

const S = () => useStore.getState();

export interface ShortPick { start: number; end: number; title: string; score: number; reason?: string }

const ENDS = /[.?!…~]$|[다요죠까네죠군]\s*$|[다요죠까네]\??$/;

function captions(p: Project) {
  return p.tracks.flatMap((t) => (t.hidden ? [] : t.clips)).filter((c) => c.text?.isCaption && !c.disabled && c.text.content.trim())
    .map((c) => ({ s: c.start, e: c.start + c.duration, text: c.text!.content.replace(/\s+/g, ' ').trim() }))
    .sort((a, b) => a.s - b.s);
}

export function hasCaptions(p: Project) {
  return captions(p).length > 0;
}

/** free suggestions from the captions: non-overlapping parts between min and max seconds, best first */
export function suggestShorts(p: Project, min = 20, max = 60, count = 8): ShortPick[] {
  const caps = captions(p);
  if (!caps.length) return [];
  const cands: ShortPick[] = [];
  for (let i = 0; i < caps.length; i++) {
    const gapBefore = i === 0 ? 9 : caps[i].s - caps[i - 1].e;
    // a short should start where a new thought starts: after a pause or a finished sentence
    if (!(gapBefore >= 0.35 || i === 0 || ENDS.test(caps[i - 1].text))) continue;
    let chars = 0, talk = 0;
    for (let j = i; j < caps.length; j++) {
      const len = caps[j].e - caps[i].s;
      if (len > max) break;
      chars += caps[j].text.length;
      talk += caps[j].e - caps[j].s;
      if (len < min) continue;
      const gapAfter = j + 1 < caps.length ? caps[j + 1].s - caps[j].e : 9;
      const ends = ENDS.test(caps[j].text) || gapAfter >= 0.5;
      if (!ends) continue;
      const density = talk / len; // how much of it is talking
      const fit = 1 - Math.abs(len - (min + max) / 2) / max; // prefers the middle of the range
      const score = density * 2 + fit + (gapBefore >= 0.6 ? 0.3 : 0) + (gapAfter >= 0.6 ? 0.3 : 0) + Math.min(1, chars / (len * 6)) * 0.5;
      const start = Math.max(0, caps[i].s - 0.15), end = caps[j].e + 0.3;
      cands.push({ start, end, title: titleFrom(caps.slice(i, j + 1).map((c) => c.text)), score });
    }
  }
  cands.sort((a, b) => b.score - a.score);
  const out: ShortPick[] = [];
  for (const c of cands) {
    if (out.some((o) => c.start < o.end && c.end > o.start)) continue;
    out.push(c);
    if (out.length >= count) break;
  }
  return out.sort((a, b) => a.start - b.start);
}

const CLAUDE_ERRORS: Record<string, string> = {
  nokey: 'Claude API 키를 먼저 넣어 주세요.',
  auth: 'API 키가 맞지 않아요. 키를 다시 확인해 주세요.',
  rate: 'Claude가 지금 바빠요. 잠시 뒤 다시 눌러 주세요.',
  network: '인터넷에 연결되지 않았어요.',
  refusal: 'Claude가 이 영상의 구간을 고르지 못했어요. 무료 추천을 써 주세요.',
  parse: 'Claude 답을 읽지 못했어요. 한 번 더 눌러 주세요.',
};

/** optional: ask Claude (user's own API key) to pick parts + titles. Picks are snapped to caption edges. */
export async function claudeShorts(p: Project, min: number, max: number, count = 8): Promise<{ picks: ShortPick[]; error?: string }> {
  const caps = captions(p);
  if (!caps.length) return { picks: [] };
  const r = await window.moa.claudePickShorts({ name: p.name, captions: caps, min, max, count });
  if (r.error) return { picks: [], error: CLAUDE_ERRORS[r.error] ?? `Claude 오류: ${r.error}` };
  const end = projectDuration(p);
  const out: ShortPick[] = [];
  for (const k of r.picks ?? []) {
    if (!(k.end > k.start)) continue;
    // snap to the nearest caption start / end so a short never cuts a word
    const a = caps.reduce((best, c) => (Math.abs(c.s - k.start) < Math.abs(best.s - k.start) ? c : best), caps[0]).s;
    const b = caps.reduce((best, c) => (Math.abs(c.e - k.end) < Math.abs(best.e - k.end) ? c : best), caps[0]).e;
    if (b - a < 2) continue;
    const pick = { start: Math.max(0, a - 0.15), end: Math.min(end, b + 0.3), title: (k.title || '').slice(0, 40), score: 0, reason: k.reason };
    if (out.some((o) => pick.start < o.end && pick.end > o.start)) continue;
    out.push(pick);
  }
  return { picks: out.sort((x, y) => x.start - y.start) };
}

/** first sentence, shortened: a starting point the user edits */
function titleFrom(texts: string[]) {
  // first caption line (two if the first is very short), cut at the first sentence end
  let first = texts[0] ?? '';
  if (first.length < 8 && texts[1]) first += ' ' + texts[1];
  first = first.split(/(?<=[.?!])\s+/)[0] ?? first;
  return first.length > 28 ? first.slice(0, 26).trim() + '…' : first;
}

/** the part [a, b) of project p as a new vertical project */
export function shortProject(p: Project, a: number, b: number, title: string, opt: { fill: boolean; captions: boolean }): Project {
  const now = Date.now();
  const tracks: Track[] = [];
  const picked: Clip[] = [];
  for (const t of p.tracks) {
    const clips: Clip[] = [];
    for (const c of t.clips) {
      const cs = c.start, ce = c.start + c.duration;
      if (ce <= a + 0.01 || cs >= b - 0.01) continue;
      if (c.text?.isCaption && !opt.captions) continue;
      const ns = Math.max(cs, a), ne = Math.min(ce, b);
      const k: Clip = JSON.parse(JSON.stringify(c));
      k.id = uid('c_');
      const cut = ns - cs;
      k.start = ns - a;
      k.duration = ne - ns;
      if (c.mediaId || c.compound) k.in = c.in + cut * c.speed;
      if (cut > 0) { k.fadeIn = 0; k.transition = undefined; k.animIn = undefined; }
      if (ce > b) { k.fadeOut = 0; k.animOut = undefined; }
      for (const key of Object.keys(k.keyframes) as (keyof Clip['keyframes'])[]) {
        k.keyframes[key] = (k.keyframes[key] ?? []).map((f) => ({ ...f, t: f.t - cut })).filter((f) => key === 'volume' || (f.t >= -0.001 && f.t <= k.duration + 0.001));
      }
      if (k.mediaId && !k.text && !k.sticker && opt.fill && t.kind === 'video') k.fit = 'fill';
      if (k.text?.isCaption) { k.transform.y = 0.72; k.text.size = Math.round(k.text.size * 1.15); }
      picked.push(k);
      clips.push(k);
    }
    if (clips.length || t.kind === 'video') tracks.push({ ...t, id: uid('t_'), clips });
  }
  const used = usedBy(p, picked);
  const compounds: NonNullable<Project['compounds']> = {};
  for (const id of used.compounds) {
    const d = structuredClone(p.compounds![id]);
    // the picture inside is drawn in the new tall shape: fill it there too
    if (opt.fill) for (const t of d.tracks) if (t.kind === 'video') for (const c of t.clips) if (c.mediaId || c.compound) c.fit = 'fill';
    compounds[id] = d;
  }
  return {
    ...p,
    id: uid('p_'),
    name: title.trim() || `${p.name} 쇼츠`,
    width: 1080,
    height: 1920,
    tracks,
    compounds,
    media: p.media.filter((m) => used.media.has(m.id) || m.id === p.cover || p.background === 'media:' + m.id),
    markers: (p.markers ?? []).filter((m) => m.t >= a && m.t < b).map((m) => ({ ...m, t: m.t - a })),
    createdAt: now,
    updatedAt: now,
    thumbnail: null,
  };
}

/** saves each pick as its own project in the app's list; returns how many */
export async function makeShorts(picks: ShortPick[], opt: { fill: boolean; captions: boolean }) {
  const p = S().project;
  if (!p || !picks.length) return 0;
  const total = projectDuration(p);
  let n = 0;
  for (const pk of picks) {
    const a = Math.max(0, pk.start), b = Math.min(total, pk.end);
    if (b - a < 1) continue;
    const sp = shortProject(p, a, b, pk.title, opt);
    await window.moa.saveProject(sp.id, JSON.stringify(sp));
    n++;
  }
  return n;
}
