// The volume line of a clip: `volume` (whole clip) times the points in keyframes.volume (straight lines between them).
import { Clip, Keyframe } from './types';

export const MAX_VOLUME = 2;

/** value of the volume points at clip time lt (1 when there are none) */
export function keyGain(keys: Keyframe[] | undefined, lt: number): number {
  if (!keys?.length) return 1;
  if (lt <= keys[0].t) return keys[0].v;
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1], b = keys[i];
    if (lt <= b.t) return b.t - a.t < 1e-6 ? b.v : a.v + ((b.v - a.v) * (lt - a.t)) / (b.t - a.t);
  }
  return keys[keys.length - 1].v;
}

/** loudness of the clip at clip time lt, without fades */
export const levelAt = (c: Clip, lt: number) => c.volume * keyGain(c.keyframes.volume, lt);

/** two volume lines multiplied (a clip inside a compound clip and the compound's own line) */
export function multiplyKeys(a: Keyframe[] | undefined, b: Keyframe[] | undefined): Keyframe[] | undefined {
  if (!a?.length) return b?.length ? b : undefined;
  if (!b?.length) return a;
  const ts = [...new Set([...a, ...b].map((k) => k.t))].sort((x, y) => x - y);
  const out: Keyframe[] = [];
  ts.forEach((t, i) => {
    // the product of two slopes is a curve: a few points in between follow it
    if (i) for (let j = 1; j < 4; j++) { const m = ts[i - 1] + ((t - ts[i - 1]) * j) / 4; out.push({ t: m, v: keyGain(a, m) * keyGain(b, m) }); }
    out.push({ t, v: keyGain(a, t) * keyGain(b, t) });
  });
  return out;
}

export function levelText(v: number) {
  return v <= 0.001 ? '소리 없음' : `${Math.round(v * 100)}% (${v >= 1 ? '+' : ''}${(20 * Math.log10(v)).toFixed(1)} dB)`;
}

/** makes sure the whole-clip volume isn't 0, so points can set a level (a muted clip starts silent) */
function base(c: Clip) {
  if (c.volume > 0.001) return;
  c.volume = 1;
  c.keyframes.volume = [{ t: 0, v: 0 }];
}

/** adds a point on the line (or moves the one already there); v = level, default the current one */
export function putKey(c: Clip, lt: number, v?: number, near = 0.02) {
  const level = v ?? levelAt(c, lt);
  base(c);
  const keys = c.keyframes.volume ?? [];
  const k = keys.find((x) => Math.abs(x.t - lt) < near);
  if (k) k.v = level / c.volume;
  else keys.push({ t: lt, v: level / c.volume });
  keys.sort((a, b) => a.t - b.t);
  c.keyframes.volume = keys;
}

export function removeKey(c: Clip, t: number) {
  const keys = c.keyframes.volume ?? [];
  const left = keys.filter((x) => Math.abs(x.t - t) > 1e-6);
  if (left.length) c.keyframes.volume = left;
  else {
    c.volume = Math.min(MAX_VOLUME, levelAt(c, t));
    delete c.keyframes.volume;
  }
}

/** moves the line up or down by d at clip time lt, starting from `from` (the clip before the drag) */
export function dragLine(c: Clip, from: Clip, lt: number, d: number, range: { a: number; b: number } | null) {
  const clamp = (v: number) => Math.max(0, Math.min(MAX_VOLUME, v));
  c.volume = from.volume;
  if (from.keyframes.volume) c.keyframes.volume = structuredClone(from.keyframes.volume);
  else delete c.keyframes.volume;
  const now = levelAt(from, lt), want = clamp(now + d);
  if (range) {
    // only the selected range: Final Cut adds two points at each end, with a short ramp between them
    const ramp = Math.min(0.15, (range.b - range.a) / 4);
    const a = range.a, b = range.b;
    const edges = [[a, levelAt(from, a)], [b, levelAt(from, b)]] as const;
    const f = now > 0.001 ? want / now : 0;
    const inner = [a + ramp, b - ramp].map((t) => [t, now > 0.001 ? levelAt(from, t) * f : want] as const);
    const mid = (from.keyframes.volume ?? []).filter((k) => k.t > a + ramp + 0.02 && k.t < b - ramp - 0.02).map((k) => [k.t, now > 0.001 ? from.volume * k.v * f : want] as const);
    base(c);
    c.keyframes.volume = (c.keyframes.volume ?? []).filter((k) => k.t < a - 1e-6 || k.t > b + 1e-6);
    for (const [t, v] of [...edges, ...inner, ...mid]) putKey(c, t, clamp(v), 1e-6);
    return;
  }
  const keys = c.keyframes.volume;
  if (!keys?.length) { c.volume = want; return; }
  // between two points both move; before the first or after the last only that one
  base(c);
  const i = keys.findIndex((k) => k.t >= lt);
  const hit = i < 0 ? [keys.length - 1] : i === 0 ? [0] : [i - 1, i];
  for (const h of hit) keys[h].v = clamp(keys[h].v * c.volume + d) / c.volume;
}
