import fsp from 'node:fs/promises';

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
  // a recorder's clock against the camera's (a few hundredths of a percent): play it that much faster or slower
  if (speed !== 1 && Math.abs(speed - 1) < 0.002) return ['aresample=384000', `asetrate=${Math.round(384000 * speed)}`, 'aresample=48000'];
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

/** one ffmpeg run mixes at most this many sounds: every sound is an open file (a Mac allows 256) and memory */
export const MIX_BATCH = 40;
/** decode this much before the wanted sound: compressed sound needs a moment to settle after a seek */
const LEAD = 0.5;

/** ffmpeg inputs and filter text that mix `segs` into one WAV of exactly `duration` seconds */
export function buildAudioMix(segs: AudioSegment[], duration: number, float: boolean): { inputs: string[]; filter: string; output: string[] } {
  const inputs: string[] = [];
  const filters: string[] = [];
  const labels: string[] = [];
  segs.forEach((s, i) => {
    // jump straight to the part that is used (decoding a 30 min file from its start for every cut took forever)
    const from = Math.max(0, s.in - LEAD);
    inputs.push('-ss', from.toFixed(4), '-t', (s.out - from + LEAD).toFixed(4), '-i', s.path);
    const len = (s.out - s.in) / s.speed; // length on the timeline
    const chain = [
      // sound that starts a moment after the picture, or has a hole in it, keeps its place (as in the preview)
      'aresample=async=1:first_pts=0',
      `atrim=start=${(s.in - from).toFixed(4)}:end=${(s.out - from).toFixed(4)}`,
      'asetpts=PTS-STARTPTS',
      `aformat=sample_rates=48000:channel_layouts=stereo${float ? ':sample_fmts=flt' : ''}`,
      ...atempoChain(s.speed),
      `volume=${s.volume.toFixed(3)}`,
    ];
    // short audio frames make the level change smoothly instead of in steps
    if (s.keys?.length) chain.push('asetnsamples=n=128:p=0', `volume='${volumeExpr(s.keys)}':eval=frame`);
    if (s.fadeIn > 0) chain.push(`afade=t=in:st=0:d=${s.fadeIn.toFixed(3)}`);
    if (s.fadeOut > 0) chain.push(`afade=t=out:st=${Math.max(0, len - s.fadeOut).toFixed(3)}:d=${s.fadeOut.toFixed(3)}`);
    const at = Math.max(0, Math.round(s.start * 48000));
    chain.push(`adelay=${at}S|${at}S`);
    filters.push(`[${i}:a]${chain.join(',')}[a${i}]`);
    labels.push(`[a${i}]`);
  });
  // a silent base from 0: without it amix starts at the earliest sound, so a mix whose first input
  // starts later (music at 3 s, clips listed out of order) would be shifted to 0
  filters.push(`anullsrc=r=48000:cl=stereo,atrim=0:${duration.toFixed(3)}[base]`);
  filters.push(
    `[base]${labels.join('')}amix=inputs=${segs.length + 1}:normalize=0:dropout_transition=0,apad,atrim=0:${duration.toFixed(3)}[out]`,
  );
  return {
    inputs, filter: filters.join(';\n'),
    output: ['-map', '[out]', '-ar', '48000', '-ac', '2', ...(float ? ['-c:a', 'pcm_f32le'] : []), '-rf64', 'auto'],
  };
}

/**
 * mixes any number of sounds into `outFile` (WAV). A long talking video easily has more than a thousand pieces, so
 * they are mixed in groups first (in floating point: nothing clips), then the groups are put together.
 */
export async function mixAudio(
  segs: AudioSegment[], duration: number, outFile: string,
  run: (args: string[]) => Promise<{ code: number; stderr: string }>, tmpBase: string, float = false,
): Promise<{ code: number; stderr: string }> {
  if (segs.length <= MIX_BATCH) {
    // the filter goes through a file: command lines have a length limit (short on Windows)
    const script = tmpBase + '.txt';
    const m = buildAudioMix(segs, duration, float);
    await fsp.writeFile(script, m.filter);
    const r = await run(['-y', ...m.inputs, '-filter_complex_script', script, ...m.output, outFile]);
    await fsp.unlink(script).catch(() => {});
    return r;
  }
  const sorted = [...segs].sort((a, b) => a.start - b.start);
  const groups: { segs: AudioSegment[]; start: number; len: number; file: string }[] = [];
  for (let i = 0; i < sorted.length; i += MIX_BATCH) {
    const g = sorted.slice(i, i + MIX_BATCH);
    const start = g[0].start;
    const end = Math.min(duration, Math.max(...g.map((s) => s.start + (s.out - s.in) / s.speed)));
    if (end - start < 0.001) continue;
    groups.push({ segs: g.map((s) => ({ ...s, start: s.start - start })), start, len: end - start, file: `${tmpBase}-${groups.length}.wav` });
  }
  let bad: { code: number; stderr: string } | null = null;
  let next = 0;
  const worker = async () => {
    while (next < groups.length && !bad) {
      const g = groups[next++];
      const r = await mixAudio(g.segs, g.len, g.file, run, g.file.replace(/\.wav$/, ''), true);
      if (r.code !== 0) bad = r;
    }
  };
  try {
    await Promise.all([worker(), worker(), worker()]);
    if (bad) return bad;
    return await mixAudio(
      groups.map((g) => ({ path: g.file, in: 0, out: g.len, start: g.start, speed: 1, volume: 1, fadeIn: 0, fadeOut: 0 })),
      duration, outFile, run, tmpBase + '-m', float,
    );
  } finally {
    for (const g of groups) await fsp.unlink(g.file).catch(() => {});
  }
}
