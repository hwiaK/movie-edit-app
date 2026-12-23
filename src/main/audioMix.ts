export interface AudioSegment {
  path: string;
  /** source in/out points, seconds */
  in: number;
  out: number;
  /** position on the timeline, seconds */
  start: number;
  speed: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
  /** volume line: multiplier of `volume` at seconds from the clip's start */
  keys?: { t: number; v: number }[];
}

/** atempo only accepts 0.5..2 per stage (older builds), so chain stages. */
export function atempoChain(speed: number): string[] {
  const out: string[] = [];
  let s = speed;
  while (s > 2) { out.push('atempo=2'); s /= 2; }
  while (s < 0.5) { out.push('atempo=0.5'); s /= 0.5; }
  if (Math.abs(s - 1) > 1e-4) out.push(`atempo=${s.toFixed(5)}`);
  return out;
}

/** ffmpeg expression for the volume line (a balanced tree of ifs: long lines would nest too deep otherwise) */
export function volumeExpr(keys: { t: number; v: number }[]): string {
  const n = (x: number) => x.toFixed(4);
  const seg = (lo: number, hi: number): string => {
    if (lo === hi) {
      if (lo === 0) return n(keys[0].v);
      if (lo === keys.length) return n(keys[lo - 1].v);
      const a = keys[lo - 1], b = keys[lo], d = b.t - a.t;
      if (d < 1e-4 || Math.abs(b.v - a.v) < 1e-5) return n(b.v);
      return `${n(a.v)}+(${n(b.v - a.v)})*(t-(${n(a.t)}))/${n(d)}`;
    }
    const mid = Math.floor((lo + hi) / 2);
    return `if(lt(t,${n(keys[mid].t)}),${seg(lo, mid)},${seg(mid + 1, hi)})`;
  };
  return seg(0, keys.length);
}

/** Builds ffmpeg args that mix every audio segment into one WAV of exactly `duration` seconds. */
export function buildAudioMixArgs(segs: AudioSegment[], duration: number, outFile: string): string[] {
  const args = ['-y'];
  const filters: string[] = [];
  const labels: string[] = [];
  segs.forEach((s, i) => {
    args.push('-i', s.path);
    const len = (s.out - s.in) / s.speed; // length on the timeline
    const chain = [
      `atrim=start=${s.in.toFixed(4)}:end=${s.out.toFixed(4)}`,
      'asetpts=PTS-STARTPTS',
      'aformat=sample_rates=48000:channel_layouts=stereo',
      ...atempoChain(s.speed),
      `volume=${s.volume.toFixed(3)}`,
    ];
    // short audio frames make the level change smoothly instead of in steps
    if (s.keys?.length) chain.push('asetnsamples=n=128:p=0', `volume='${volumeExpr(s.keys)}':eval=frame`);
    if (s.fadeIn > 0) chain.push(`afade=t=in:st=0:d=${s.fadeIn.toFixed(3)}`);
    if (s.fadeOut > 0) chain.push(`afade=t=out:st=${Math.max(0, len - s.fadeOut).toFixed(3)}:d=${s.fadeOut.toFixed(3)}`);
    const ms = Math.max(0, Math.round(s.start * 1000));
    chain.push(`adelay=${ms}|${ms}`);
    filters.push(`[${i}:a]${chain.join(',')}[a${i}]`);
    labels.push(`[a${i}]`);
  });
  // a silent base from 0: without it amix starts at the earliest sound, so a mix whose first input
  // starts later (music at 3 s, clips listed out of order) would be shifted to 0
  filters.push(`anullsrc=r=48000:cl=stereo,atrim=0:${duration.toFixed(3)}[base]`);
  filters.push(
    `[base]${labels.join('')}amix=inputs=${segs.length + 1}:normalize=0:dropout_transition=0,apad,atrim=0:${duration.toFixed(3)}[out]`,
  );
  args.push('-filter_complex', filters.join(';'), '-map', '[out]', '-ar', '48000', '-ac', '2', outFile);
  return args;
}
