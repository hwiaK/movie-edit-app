// Small frames along a video clip on the timeline (made once per file by ffmpeg, kept in the cache folder).
import { Media } from '../model/types';
import { mediaUrl } from './util';

export interface Strip { img: HTMLImageElement; count: number; interval: number; cols: number; tileW: number; tileH: number }
const cache = new Map<string, Strip | 'loading' | 'none'>();
const listeners = new Set<() => void>();

export function onFilmstripReady(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

export function getFilmstrip(m: Media): Strip | null {
  if (m.kind !== 'video') return null;
  const c = cache.get(m.playPath);
  if (c && c !== 'loading' && c !== 'none') return c;
  if (c) return null;
  cache.set(m.playPath, 'loading');
  window.moa
    .filmstrip(m.playPath)
    .then((meta) => new Promise<Strip>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve({ img, count: meta.count, interval: meta.interval, cols: meta.cols, tileW: img.naturalWidth / meta.cols, tileH: img.naturalHeight / meta.rows });
      img.onerror = reject;
      img.src = mediaUrl(meta.path);
    }))
    .then((s) => cache.set(m.playPath, s))
    .catch(() => cache.set(m.playPath, 'none'))
    .finally(() => listeners.forEach((fn) => fn()));
  return null;
}
