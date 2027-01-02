import { Clip, Media, Project } from '../model/types';
import { projectDuration } from '../model/defaults';
import { ensureProjectFonts } from '../lib/fonts';
import { ensureLuts } from '../lib/luts';
import { loadSegmenter } from '../lib/segment';
import { Drawable, SourceProvider, clipsNeedingSource, renderFrame } from './compositor';
import { ImageCache, stickerSrc } from './previewSources';
import { mediaUrl } from '../lib/util';
import { findClip } from '../model/ops';
import { reachOf, sounding } from '../model/transition';
import { flatten } from '../model/compound';

export interface ExportOptions {
  outPath: string;
  width: number;
  height: number;
  fps: number;
  quality: 'high' | 'medium' | 'low';
  format?: 'mp4' | 'gif';
}

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/** Decodes video clips frame-by-frame through ffmpeg so the export is exact and independent of playback speed. */
class ExportSources implements SourceProvider {
  images = new ImageCache();
  image(src: string) { return this.images.get(src); }
  private decoders = new Map<string, {
    id: string; canvas: OffscreenCanvas; w: number; h: number; index: number; ended: boolean; tail: number; t0: number; graded: boolean;
  }>();
  constructor(private project: Project, private fps: number, private W: number, private H: number) {}

  private media(c: Clip): Media | undefined {
    return this.project.media.find((m) => m.id === c.mediaId);
  }

  visual(clip: Clip, _t: number): Drawable | null {
    const ss = stickerSrc(clip);
    if (ss) return this.images.get(ss);
    const m = this.media(clip);
    if (!m) return null;
    if (m.kind === 'image') return this.images.get(mediaUrl(m.playPath));
    const d = this.decoders.get(clip.id);
    if (!d || d.index < 0) return null;
    return { img: d.canvas, w: d.w, h: d.h, graded: d.graded };
  }

  /** advance decoders so every clip needed at time t has its frame ready */
  async prepare(t: number) {
    const needed = clipsNeedingSource(this.project, t);
    for (const c of needed) {
      const m = this.media(c);
      if (!m || m.kind !== 'video') continue;
      let d = this.decoders.get(c.id);
      if (!d) {
        const f = findClip(this.project, c.id);
        const reach = f ? reachOf(f.track, c, this.project.fps) : null;
        // a transition shows the clip before its start and after its end
        const tail = reach?.tail ?? 0, head = Math.min(reach?.head ?? 0, c.in / c.speed);
        const long = Math.max(this.W, this.H) * 1.25;
        const k = Math.min(1, long / Math.max(m.width, m.height));
        const w = even(m.width * k), h = even(m.height * k);
        // ffmpeg puts the LUT on (full colour depth), unless the original colours are still needed for a colour key
        const lut = c.chroma ? undefined : c.filter.lut;
        const id = c.id + '-' + Math.random().toString(36).slice(2, 7);
        await window.moa.decoderOpen(id, {
          path: m.playPath, in: c.in - head * c.speed, sourceLen: (c.duration + head + tail) * c.speed + 0.1, speed: c.speed, fps: this.fps, width: w, height: h, lut,
        });
        d = { id, canvas: new OffscreenCanvas(w, h), w, h, index: -1, ended: false, tail, t0: c.start - head, graded: !!lut };
        this.decoders.set(c.id, d);
      }
      const want = Math.floor((t - d.t0) * this.fps + 1e-6);
      while (d.index < want && !d.ended) {
        const frame = await window.moa.decoderRead(d.id);
        if (!frame) { d.ended = true; break; }
        d.index++;
        if (d.index >= want) {
          const img = new ImageData(new Uint8ClampedArray(frame.buffer as ArrayBuffer, frame.byteOffset, frame.byteLength), d.w, d.h);
          d.canvas.getContext('2d')!.putImageData(img, 0, 0);
        }
      }
    }
    // close decoders whose clip is finished
    for (const [clipId, d] of this.decoders) {
      const f = findClip(this.project, clipId);
      if (!f || t > f.clip.start + f.clip.duration + d.tail + 0.5) {
        await window.moa.decoderClose(d.id);
        this.decoders.delete(clipId);
      }
    }
  }

  async close() {
    for (const d of this.decoders.values()) await window.moa.decoderClose(d.id);
    this.decoders.clear();
  }
}

export function collectAudio(project0: Project) {
  const project = flatten(project0);
  const segs = [];
  const media = new Map(project.media.map((m) => [m.id, m]));
  for (const track of project.tracks) {
    if (track.muted) continue;
    for (const clip of track.clips) {
      const c = track.kind === 'audio' ? clip : sounding(track, clip, project.fps);
      const m = media.get(c.mediaId ?? '');
      if (c.disabled || !m || m.kind === 'image' || !(m.hasAudio || m.kind === 'audio') || c.volume <= 0) continue;
      segs.push({
        path: c.voice?.file ?? m.playPath, in: c.in, out: c.in + c.duration * c.speed, start: c.start, speed: c.speed,
        volume: c.volume, fadeIn: c.fadeIn, fadeOut: c.fadeOut, keys: c.keyframes.volume,
      });
    }
  }
  return segs;
}

export interface ExportHandle {
  promise: Promise<void>;
  cancel: () => void;
}

export function runExport(project: Project, opts: ExportOptions, onProgress: (p: number) => void): ExportHandle {
  let cancelled = false;
  const promise = (async () => {
    const duration = projectDuration(project);
    if (duration <= 0) throw new Error('타임라인이 비어 있어요');
    const W = even(opts.width), H = even(opts.height);
    // compound clips: their inner clips need decoders, pictures, fonts and sound too
    const flat = flatten(project);
    const src = new ExportSources(flat, opts.fps, W, H);
    // preload all still images
    const imgs: string[] = [];
    for (const t of flat.tracks)
      for (const c of t.clips) {
        const ss = stickerSrc(c);
        if (ss) imgs.push(ss);
        const m = project.media.find((x) => x.id === c.mediaId);
        if (m?.kind === 'image') imgs.push(mediaUrl(m.playPath));
      }
    if (project.background.startsWith('media:')) {
      const bm = project.media.find((x) => x.id === project.background.slice(6));
      if (bm) imgs.push(mediaUrl(bm.playPath));
    }
    await src.images.preload(imgs);
    await ensureProjectFonts(flat);
    const lost = await ensureLuts(project);
    if (lost.length) throw new Error(`LUT 파일이 없어요: ${lost.join(', ')}. 필터 탭에서 다시 가져오거나 클립에서 LUT를 빼 주세요`);
    if (flat.tracks.some((t) => t.clips.some((c) => c.cutout))) await loadSegmenter();

    await window.moa.exportStart({
      outPath: opts.outPath, width: W, height: H, fps: opts.fps, duration, quality: opts.quality, audio: collectAudio(flat),
      cover: project.media.find((m) => m.id === project.cover)?.path,
      sources: project.media.flatMap((m) => [m.path, m.playPath]),
      format: opts.format ?? 'mp4',
    });
    const canvas = new OffscreenCanvas(W, H);
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const total = Math.ceil(duration * opts.fps);
    try {
      for (let i = 0; i < total; i++) {
        if (cancelled) throw new Error('cancelled');
        const t = i / opts.fps;
        await src.prepare(t);
        renderFrame(ctx, project, t, src);
        const data = ctx.getImageData(0, 0, W, H).data;
        await window.moa.exportFrame(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
        if (i % 5 === 0) onProgress(i / total);
      }
      await src.close();
      await window.moa.exportFinish();
      onProgress(1);
    } catch (e) {
      await src.close();
      await window.moa.exportCancel();
      throw e;
    }
  })();
  return { promise, cancel: () => { cancelled = true; } };
}
