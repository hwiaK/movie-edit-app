import { Media } from '../model/types';

/** peaks per second used to draw audio waveforms (computed by ffmpeg in the main process) */
export const PEAKS_PER_SEC = 50;
const cache = new Map<string, Float32Array | 'loading' | 'none'>();
const listeners = new Set<() => void>();

export function onWaveformReady(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** files that couldn't be read before are read again (their disk is back) */
export function retryPeaks() {
  for (const [k, v] of cache) if (v === 'none') cache.delete(k);
  listeners.forEach((fn) => fn());
}

export function getPeaks(m: Media): Float32Array | null {
  if (!(m.hasAudio || m.kind === 'audio')) return null;
  const c = cache.get(m.id);
  if (c instanceof Float32Array) return c;
  if (c) return null;
  cache.set(m.id, 'loading');
  window.moa
    .peaks(m.playPath)
    .then((bytes) => {
      const f = new Float32Array(bytes.length);
      let max = 1;
      for (let i = 0; i < bytes.length; i++) max = Math.max(max, bytes[i]);
      // normalise so quiet recordings are still visible
      for (let i = 0; i < bytes.length; i++) f[i] = bytes[i] / max;
      cache.set(m.id, f.length ? f : 'none');
    })
    .catch(() => cache.set(m.id, 'none'))
    .finally(() => listeners.forEach((fn) => fn()));
  return null;
}
