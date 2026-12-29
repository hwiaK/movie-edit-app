// Lines up separate sound recordings with camera videos by listening to both, like the auto-edit tool "진휘영상편집"
// (estimate_offset in edit.py): the loudness curve and the attacks of the two sounds are compared at every possible
// shift (cross-correlation), and the best shift counts only when it clearly beats every other one.
import { spawn } from 'node:child_process';
import { fft } from './beats';

/** curves of one sound, 100 values per second */
export interface Curves { env: Float32Array; hit: Float32Array }
export interface SoundMatch {
  /** indexes into the lists of videos and recordings */
  video: number;
  audio: number;
  /** the video's first moment is this many seconds into the recording (negative: the recording was started later) */
  offset: number;
  /** seconds of recording per second of video: two devices' clocks never run exactly the same */
  speed: number;
  /** how clearly the best shift beats the second best (2 or more = sure) */
  sure: number;
  ok: boolean;
  /** the two sounds drift apart in jumps (a paused recording, lost frames): seconds */
  drift: number;
}

const FR = 100, SR = 16000, HOP = SR / FR;
export const SURE = 2;

/** reads a file's sound and keeps only the two curves (an hour of sound takes about 3 MB) */
export function readCurves(ffmpeg: string, file: string): Promise<Curves> {
  const env: number[] = [], pow: number[] = [];
  let carry: Buffer = Buffer.alloc(0), sum = 0, hi = 0, n = 0, prev = 0;
  return new Promise((resolve, reject) => {
    // first_pts=0: a camera file whose sound starts a moment after its picture keeps that moment
    const p = spawn(ffmpeg, ['-v', 'error', '-i', file, '-vn', '-af', 'aresample=async=1:first_pts=0', '-ac', '1', '-ar', String(SR), '-f', 's16le', 'pipe:1'], { windowsHide: true });
    p.stdout.on('data', (chunk: Buffer) => {
      const buf = carry.length ? Buffer.concat([carry, chunk]) : chunk;
      const usable = buf.length - (buf.length % 2);
      for (let i = 0; i < usable; i += 2) {
        const v = buf.readInt16LE(i) / 32768, d = v - 0.97 * prev;
        prev = v;
        sum += v * v;
        hi += d * d;
        if (++n === HOP) {
          env.push(Math.log(Math.sqrt(sum / HOP) + 1e-4));
          pow.push(Math.log(hi / HOP + 1e-9));
          sum = hi = n = 0;
        }
      }
      carry = buf.subarray(usable);
    });
    p.stderr.on('data', () => {});
    p.on('error', reject);
    p.on('close', () => {
      if (env.length < FR) return reject(new Error('소리를 읽지 못했어요'));
      resolve({ env: flat(env), hit: zeroMean(Float32Array.from(pow, (v, i) => Math.max(0, i ? v - pow[i - 1] : 0))) });
    });
  });
}

function zeroMean(x: Float32Array) {
  let m = 0;
  for (const v of x) m += v;
  m /= x.length || 1;
  return x.map((v) => v - m);
}
/** without the slow changes (over 2 s and more), which look alike at any shift */
function flat(x: number[]): Float32Array {
  const half = FR, c = new Float64Array(x.length + 1);
  for (let i = 0; i < x.length; i++) c[i + 1] = c[i] + x[i];
  return zeroMean(Float32Array.from(x, (v, i) => {
    const a = Math.max(0, i - half), b = Math.min(x.length, i + half + 1);
    return v - (c[b] - c[a]) / (b - a);
  }));
}

/** both curves of one sound in one transform (one as the real part, one as the imaginary part) */
interface Spectrum { re: Float64Array; im: Float64Array }
function spectrum(c: Curves, size: number): Spectrum {
  const re = new Float64Array(size), im = new Float64Array(size);
  const unit = (x: Float32Array) => { let s = 0; for (const v of x) s += v * v; return 1 / (Math.sqrt(s) || 1); };
  const a = unit(c.env), b = unit(c.hit);
  for (let i = 0; i < c.env.length; i++) { re[i] = c.env[i] * a; im[i] = c.hit[i] * b; }
  fft(re, im);
  return { re, im };
}

/** best shift of video v against recording a: { lag in frames (recording index - video index), sure, by which curve } */
function bestShift(V: Spectrum, A: Spectrum, nv: number, na: number): { lag: number; sure: number; curve: keyof Curves } {
  const N = V.re.length, re = new Float64Array(N), im = new Float64Array(N);
  // split each packed spectrum into its two curves, multiply A by conj(V) for each, and pack the two results again.
  // The inverse transform is a forward one of the conjugate.
  for (let k = 0; k < N; k++) {
    const j = (N - k) % N;
    const split = (s: Spectrum) => [
      (s.re[k] + s.re[j]) / 2, (s.im[k] - s.im[j]) / 2, // loudness curve
      (s.im[k] + s.im[j]) / 2, (s.re[j] - s.re[k]) / 2, // attacks
    ];
    const [ver, vei, vhr, vhi] = split(V), [aer, aei, ahr, ahi] = split(A);
    const er = aer * ver + aei * vei, ei = aei * ver - aer * vei;
    const hr = ahr * vhr + ahi * vhi, hi = ahi * vhr - ahr * vhi;
    re[k] = er - hi;
    im[k] = -(ei + hr);
  }
  fft(re, im);
  let best = { lag: 0, sure: 0, curve: 'env' as keyof Curves };
  for (const curve of ['env', 'hit'] as const) {
    const at = (lag: number) => { const i = (lag + N) % N; return (curve === 'env' ? re[i] : -im[i]) / N; };
    let top = -Infinity, lag = 0;
    for (let l = -(nv - 1); l < na; l++) { const v = at(l); if (v > top) { top = v; lag = l; } }
    let second = 1e-6;
    for (let l = -(nv - 1); l < na; l++) if (Math.abs(l - lag) >= FR) second = Math.max(second, at(l));
    const sure = top / second;
    if (top > 0 && sure > best.sure) best = { lag, sure, curve };
  }
  return best;
}

const median = (x: number[]) => { const s = [...x].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };

/** exact shift near `lag` for each stretch of the video: [middle of the stretch, shift] in frames, clear ones only */
function localShifts(v: Float32Array, a: Float32Array, lag: number): [number, number][] {
  const from = Math.max(0, -lag), to = Math.min(v.length, a.length - lag), len = to - from;
  const parts = Math.max(1, Math.min(24, Math.floor(len / (30 * FR))));
  // two clocks may differ by up to 0.05 %
  const reach = Math.round(0.1 * FR + len * 0.0005);
  const out: [number, number][] = [];
  for (let k = 0; k < parts; k++) {
    const s = from + Math.floor((k * len) / parts), e = from + Math.floor(((k + 1) * len) / parts);
    const c: number[] = [];
    for (let d = -reach - 1; d <= reach + 1; d++) {
      let ab = 0, aa = 0, vv = 0;
      for (let i = s; i < e; i++) {
        const y = a[i + lag + d];
        if (y === undefined) continue;
        ab += v[i] * y; aa += y * y; vv += v[i] * v[i];
      }
      c.push(ab / (Math.sqrt(aa * vv) || 1));
    }
    let b = 1;
    for (let i = 1; i < c.length - 1; i++) if (c[i] > c[b]) b = i;
    if (c[b] < 0.25) continue;
    // between two frames: the top of a parabola through the three highest values
    const den = c[b - 1] - 2 * c[b] + c[b + 1];
    const frac = den < 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (c[b - 1] - c[b + 1])) / den)) : 0;
    out.push([(s + e) / 2, lag + b - reach - 1 + frac]);
  }
  return out;
}

/** compares every video with every recording */
export async function matchSounds(videos: (Curves | null)[], audios: (Curves | null)[], onStep: (p: number) => void): Promise<SoundMatch[]> {
  const out: SoundMatch[] = [];
  const longest = (l: (Curves | null)[]) => l.reduce((m, c) => Math.max(m, c?.env.length ?? 0), 0);
  let size = 1;
  while (size < longest(videos) + longest(audios)) size *= 2;
  const breathe = () => new Promise((r) => setImmediate(r)); // keep the app answering between the big sums
  const specs: (Spectrum | null)[] = [];
  for (const a of audios) { specs.push(a && spectrum(a, size)); await breathe(); }
  for (let v = 0; v < videos.length; v++) {
    const vc = videos[v];
    if (!vc) continue;
    const vs = spectrum(vc, size);
    for (let a = 0; a < audios.length; a++) {
      const ac = audios[a], as = specs[a];
      if (!ac || !as) continue;
      const b = bestShift(vs, as, vc.env.length, ac.env.length);
      const m: SoundMatch = { video: v, audio: a, offset: b.lag / FR, speed: 1, sure: b.sure, ok: b.sure >= SURE, drift: 0 };
      if (m.ok) {
        const pts = localShifts(vc[b.curve], ac[b.curve], b.lag);
        if (pts.length) {
          // the line through most of the points (median of slopes): a few wrong points don't matter
          const slopes: number[] = [];
          for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) slopes.push((pts[j][1] - pts[i][1]) / (pts[j][0] - pts[i][0]));
          let slope = pts.length >= 4 ? median(slopes) : 0;
          const span = pts[pts.length - 1][0] - pts[0][0];
          // less than 10 ms over the whole video is not a clock difference, only measuring noise
          if (Math.abs(slope * span) < 1) slope = 0;
          const base = median(pts.map(([x, y]) => y - slope * x));
          m.offset = base / FR;
          m.speed = 1 + slope;
          const off = pts.map(([x, y]) => Math.abs(y - slope * x - base) / FR).sort((x, y) => x - y);
          m.drift = off[Math.floor((off.length - 1) * 0.8)];
        }
      }
      out.push(m);
      onStep((v * audios.length + a + 1) / (videos.length * audios.length));
      await breathe();
    }
  }
  return out;
}
