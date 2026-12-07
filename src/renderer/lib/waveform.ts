import { Media } from '../model/types';
import { mediaUrl } from './util';

/** peaks per second used to draw audio waveforms */
export const PEAKS_PER_SEC = 50;
const cache = new Map<string, Float32Array | 'loading' | 'none'>();
const listeners = new Set<() => void>();
let ctx: AudioContext | null = null;

export function onWaveformReady(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getPeaks(m: Media): Float32Array | null {
  const c = cache.get(m.id);
  if (c instanceof Float32Array) return c;
  if (c) return null;
  cache.set(m.id, 'loading');
  (async () => {
    try {
      const res = await fetch(mediaUrl(m.playPath));
      const len = Number(res.headers.get('content-length') ?? 0);
      if (len > 400 * 1024 * 1024) throw new Error('too big');
      const buf = await res.arrayBuffer();
      ctx ??= new AudioContext();
      const audio = await ctx.decodeAudioData(buf);
      const ch = audio.getChannelData(0);
      const step = Math.max(1, Math.floor(audio.sampleRate / PEAKS_PER_SEC));
      const peaks = new Float32Array(Math.ceil(ch.length / step));
      for (let i = 0; i < peaks.length; i++) {
        let mx = 0;
        const end = Math.min(ch.length, (i + 1) * step);
        for (let j = i * step; j < end; j += 4) mx = Math.max(mx, Math.abs(ch[j]));
        peaks[i] = mx;
      }
      cache.set(m.id, peaks);
    } catch {
      cache.set(m.id, 'none');
    }
    listeners.forEach((f) => f());
  })();
  return null;
}
