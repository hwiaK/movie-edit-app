// Simple, dependency-free beat tracker (after D. Ellis, "Beat tracking by dynamic programming", 2007).

export function fft(re: Float64Array, im: Float64Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr; im[a] += ti;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr; cr = ncr;
      }
    }
  }
}

export interface BeatResult { bpm: number; beats: number[] }

export function detectBeats(x: Float32Array, sr: number): BeatResult {
  const WIN = 1024, HOP = 256;
  const fr = sr / HOP; // onset frames per second
  const frames = Math.max(0, Math.floor((x.length - WIN) / HOP));
  if (frames < fr * 2) return { bpm: 0, beats: [] };
  const win = new Float64Array(WIN).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / WIN));
  const bins = WIN / 2;
  const maxBin = Math.floor((5000 / sr) * WIN); // ignore very high frequencies
  let prev = new Float64Array(bins);
  const env = new Float64Array(frames);
  const re = new Float64Array(WIN), im = new Float64Array(WIN);
  for (let f = 0; f < frames; f++) {
    const off = f * HOP;
    for (let i = 0; i < WIN; i++) { re[i] = x[off + i] * win[i]; im[i] = 0; }
    fft(re, im);
    const cur = new Float64Array(bins);
    let flux = 0;
    for (let k = 1; k < maxBin; k++) {
      cur[k] = Math.log(1 + 100 * Math.hypot(re[k], im[k]));
      const d = cur[k] - prev[k];
      if (d > 0) flux += d;
    }
    env[f] = flux;
    prev = cur;
  }
  // remove the slow trend, keep positive part, normalise
  const half = Math.round(fr * 0.4);
  const csum = new Float64Array(frames + 1);
  for (let i = 0; i < frames; i++) csum[i + 1] = csum[i] + env[i];
  const on = new Float64Array(frames);
  let sd = 0;
  for (let i = 0; i < frames; i++) {
    const a = Math.max(0, i - half), b = Math.min(frames, i + half + 1);
    on[i] = Math.max(0, env[i] - (csum[b] - csum[a]) / (b - a));
    sd += on[i] * on[i];
  }
  sd = Math.sqrt(sd / frames) || 1;
  for (let i = 0; i < frames; i++) on[i] /= sd;

  // tempo: autocorrelation weighted toward ~120 BPM
  const minLag = Math.floor((fr * 60) / 190), maxLag = Math.ceil((fr * 60) / 60);
  let bestLag = Math.round(fr / 2), bestScore = -Infinity;
  const ac = new Float64Array(maxLag + 2);
  for (let lag = minLag; lag <= maxLag + 1; lag++) {
    let s = 0;
    for (let i = lag; i < frames; i++) s += on[i] * on[i - lag];
    ac[lag] = s / (frames - lag);
  }
  for (let lag = minLag; lag <= maxLag; lag++) {
    const bpm = (60 * fr) / lag;
    const w = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 120) / 0.9, 2));
    const sc = ac[lag] * w;
    if (sc > bestScore) { bestScore = sc; bestLag = lag; }
  }
  // refine the period with a parabola through the neighbours
  let period = bestLag;
  const y0 = ac[bestLag - 1] ?? 0, y1 = ac[bestLag], y2 = ac[bestLag + 1] ?? 0;
  const den = y0 - 2 * y1 + y2;
  if (den < 0) period = bestLag + (0.5 * (y0 - y2)) / den;

  // dynamic programming beat placement
  const tight = 100;
  const score = new Float64Array(frames), back = new Int32Array(frames).fill(-1);
  const lo = Math.round(period / 2), hi = Math.round(period * 2);
  for (let t = 0; t < frames; t++) {
    let best = 0, bi = -1;
    for (let tau = t - hi; tau <= t - lo; tau++) {
      if (tau < 0) continue;
      const pen = -tight * Math.pow(Math.log((t - tau) / period), 2);
      const v = score[tau] + pen;
      if (bi < 0 || v > best) { best = v; bi = tau; }
    }
    score[t] = on[t] + (bi >= 0 ? best : 0);
    back[t] = bi;
  }
  // start from the best-scoring frame in the last period
  let t = frames - 1, bestEnd = -Infinity;
  for (let i = Math.max(0, frames - Math.round(period)); i < frames; i++) if (score[i] > bestEnd) { bestEnd = score[i]; t = i; }
  const beats: number[] = [];
  while (t >= 0) { beats.push(t); t = back[t]; }
  beats.reverse();
  // with log compression a sharp attack already shows in the flux as it enters the window (frame start + ~0.7 window)
  const offset = (WIN * 0.7) / sr;
  return { bpm: Math.round(((60 * fr) / period) * 10) / 10, beats: beats.map((f) => Math.round((f / fr + offset) * 1000) / 1000) };
}
