// Which 20 ms pieces of a recording are only air (breathing in, "쉬익"): hardly any low sound compared with the high.
// Same measure as the auto-edit tool's hiss_frames: 80-1000 Hz against 2000 Hz and up, less than 15 dB apart.
export const HISS_N = 320; // samples per piece at 16 kHz
const N = 512, BITS = 9;
const win = Float64Array.from({ length: HISS_N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (HISS_N - 1)));
const cos = Float64Array.from({ length: N / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / N));
const sin = Float64Array.from({ length: N / 2 }, (_, i) => Math.sin((2 * Math.PI * i) / N));
const rev = Uint16Array.from({ length: N }, (_, i) => { let r = 0; for (let b = 0; b < BITS; b++) if (i & (1 << b)) r |= 1 << (BITS - 1 - b); return r; });
const re = new Float64Array(N), im = new Float64Array(N);

/** x: HISS_N samples (-1..1) at 16 kHz */
export function isHiss(x: ArrayLike<number>): boolean {
  im.fill(0);
  for (let i = 0; i < N; i++) re[rev[i]] = i < HISS_N ? x[i] * win[i] : 0;
  for (let size = 2; size <= N; size *= 2) {
    const half = size / 2, step = N / size;
    for (let s = 0; s < N; s += size) for (let k = 0; k < half; k++) {
      const a = s + k, b = a + half, c = cos[k * step], d = sin[k * step];
      const tr = re[b] * c + im[b] * d, ti = im[b] * c - re[b] * d;
      re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
    }
  }
  let lo = 0, hi = 0;
  for (let k = 0; k <= N / 2; k++) {
    const hz = (k * 16000) / N, p = re[k] * re[k] + im[k] * im[k];
    if (hz >= 80 && hz < 1000) lo += p; else if (hz >= 2000) hi += p;
  }
  return 10 * Math.log10(lo + 1e-12) - 10 * Math.log10(hi + 1e-12) < 15;
}
