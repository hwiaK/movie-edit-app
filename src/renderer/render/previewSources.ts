import { Clip, Media, Project, Track } from '../model/types';
import { Drawable, SourceProvider, activeOnTrack, sourceTime } from './compositor';
import { mediaUrl } from '../lib/util';
import { sounding, transitionSpans } from '../model/transition';
import { levelAt, MAX_VOLUME } from '../model/volume';
import { stickerUrl } from '../model/stickers';

/** Loads images once and keeps them. Shared by preview and export. */
export class ImageCache {
  private images = new Map<string, HTMLImageElement>();
  onLoad: () => void = () => {};

  get(src: string): Drawable | null {
    let img = this.images.get(src);
    if (!img) {
      img = new Image();
      img.decoding = 'async';
      if (!src.startsWith('data:')) img.crossOrigin = 'anonymous';
      img.onload = () => this.onLoad();
      img.src = src;
      this.images.set(src, img);
    }
    if (!img.complete || !img.naturalWidth) return null;
    return { img, w: img.naturalWidth, h: img.naturalHeight };
  }

  async preload(srcs: string[]) {
    await Promise.all(
      srcs.map(
        (s) =>
          new Promise<void>((res) => {
            this.get(s);
            const img = this.images.get(s)!;
            if (img.complete) return res();
            img.addEventListener('load', () => res(), { once: true });
            img.addEventListener('error', () => res(), { once: true });
          }),
      ),
    );
  }
}

export function stickerSrc(clip: Clip): string | null {
  if (!clip.sticker) return null;
  if (clip.sticker.kind === 'svg') return stickerUrl(clip.sticker.value);
  if (clip.sticker.kind === 'image') return mediaUrl(clip.sticker.value);
  return null;
}

const LOOKAHEAD = 2.5; // seconds: preload clips starting soon
const PREROLL = 0.25; // seconds: start upcoming clips this early, muted
const RELEASE = 8; // seconds: release clips this far away

/** Keeps <video>/<audio> elements in sync with the playhead for real-time preview. */
export class PreviewSources implements SourceProvider {
  private videos = new Map<string, HTMLVideoElement>();
  /** for tests: every media element currently playing or ready */
  elements(): HTMLMediaElement[] { return [...this.videos.values(), ...this.audios.values()]; }
  /** players that are being brought back on time */
  private catching = new WeakSet<HTMLMediaElement>();
  private hasFrame = new WeakSet<HTMLMediaElement>();
  private audios = new Map<string, HTMLAudioElement>();
  readonly images = new ImageCache();
  image(src: string) { return this.images.get(src); }
  private project: Project | null = null;
  onUpdate: () => void = () => {};
  onMediaError: (m: Media) => void = () => {};

  constructor() {
    this.images.onLoad = () => this.onUpdate();
  }

  private media(c: Clip): Media | undefined {
    return this.project?.media.find((m) => m.id === c.mediaId);
  }

  visual(clip: Clip, t: number): Drawable | null {
    const ss = stickerSrc(clip);
    if (ss) return this.images.get(ss);
    const m = this.media(clip);
    if (!m) return null;
    if (m.kind === 'image') return this.images.get(mediaUrl(m.playPath));
    if (m.kind !== 'video') return null;
    const v = this.videos.get(clip.id);
    // while a video seeks its readyState drops, but it still holds the last frame: keep drawing it (no black flashes)
    if (!v || !v.videoWidth || !this.hasFrame.has(v)) return null;
    return { img: v, w: v.videoWidth, h: v.videoHeight };
  }

  private makeElement<T extends HTMLMediaElement>(el: T, m: Media, file = m.playPath): T {
    el.preload = 'auto';
    el.crossOrigin = 'anonymous';
    el.dataset.file = file;
    el.src = mediaUrl(file);
    el.addEventListener('loadeddata', () => { this.hasFrame.add(el); this.onUpdate(); });
    el.addEventListener('seeked', () => this.onUpdate());
    el.addEventListener('error', () => this.onMediaError(m));
    return el;
  }

  private release(map: Map<string, HTMLMediaElement>, id: string) {
    const el = map.get(id);
    if (!el) return;
    el.pause();
    const amp = this.amps.get(el);
    if (amp) { amp.src.disconnect(); amp.gain.disconnect(); this.amps.delete(el); }
    el.removeAttribute('src');
    el.load();
    map.delete(id);
  }

  /** louder than 100%: a player can't do that by itself, so its sound goes through an amplifier from then on */
  private ctx: AudioContext | null = null;
  private amps = new Map<HTMLMediaElement, { src: MediaElementAudioSourceNode; gain: GainNode }>();
  private setLevel(el: HTMLMediaElement, v: number) {
    let amp = this.amps.get(el);
    if (v > 1 && !amp) {
      try {
        this.ctx ??= new AudioContext({ latencyHint: 'interactive' });
        const src = this.ctx.createMediaElementSource(el), gain = this.ctx.createGain();
        src.connect(gain).connect(this.ctx.destination);
        amp = { src, gain };
        this.amps.set(el, amp);
      } catch (e) { console.error(e); }
    }
    if (amp && this.ctx?.state === 'suspended') this.ctx.resume().catch(() => {});
    if (amp) amp.gain.gain.value = Math.max(1, v);
    el.volume = Math.min(1, v);
  }
  /** for tests: the strongest amplification in use now (1 = none) */
  maxGain() { return Math.max(1, ...[...this.amps.values()].map((a) => a.gain.gain.value)); }

  /** volume including fades, 0..2 (1 = as recorded) */
  private volumeAt(c: Clip, track: Track, t: number) {
    if (track.muted) return 0;
    const lt = t - c.start;
    let v = levelAt(c, lt);
    if (c.fadeIn > 0 && lt < c.fadeIn) v *= Math.max(0, lt / c.fadeIn);
    if (c.fadeOut > 0 && lt > c.duration - c.fadeOut) v *= Math.max(0, (c.duration - lt) / c.fadeOut);
    return Math.min(MAX_VOLUME, Math.max(0, v));
  }

  /**
   * `skim`: only looking (skimming, trim view), so no sound players and no loading ahead; players near `keep`
   * (the playhead) stay ready
   */
  sync(project: Project, t: number, playing: boolean, rate = 1, skim?: { keep: number | null }) {
    this.project = project;
    const alive = new Set<string>();
    for (const track of project.tracks) {
      const visualTrack = track.kind !== 'audio';
      const { clip: act, prev } = visualTrack ? activeOnTrack(track, t, project.fps) : { clip: null, prev: null };
      const pres = new Map((visualTrack ? transitionSpans(track, project.fps) : []).map((s) => [s.clip, s.pre]));
      for (const c of track.clips) {
        const m = this.media(c);
        if (!m || m.kind === 'image') continue;
        const near = skim ? t >= c.start - 0.05 && t < c.start + c.duration + 0.05 : c === prev || (t > c.start - LOOKAHEAD && t < c.start + c.duration + 1);
        const isFar = (x: number) => x < c.start - RELEASE || x > c.start + c.duration + RELEASE;
        const far = isFar(t) && !(skim && skim.keep !== null && !isFar(skim.keep));
        const isVideo = m.kind === 'video' && visualTrack;
        const map = isVideo ? this.videos : this.audios;
        if (skim && !far && (!isVideo || (!near && this.videos.has(c.id)))) {
          // leave it as it is, ready for when the playhead takes over again
          map.get(c.id)?.pause();
          alive.add(c.id).add('fx:' + c.id);
          continue;
        }
        if (far) {
          this.release(map, c.id);
          continue;
        }
        alive.add(c.id);
        const active = !c.disabled && (isVideo ? c === act || c === prev : t >= c.start && t < c.start + c.duration);
        // where the clip is first seen (a transition shows it before its place) and how it sounds (blended or not)
        const pre = pres.get(c) ?? 0, seen = c.start - pre, seenIn = Math.max(0, c.in - pre * c.speed);
        const snd = visualTrack ? sounding(track, c, project.fps) : c;
        const heard = t >= snd.start - 1e-6 && t < snd.start + snd.duration;
        const hasSound = m.hasAudio || m.kind === 'audio';
        // with a voice effect the sound comes from a processed copy, played by a separate audio element
        const fxFile = c.voice?.file;
        const soundFile = isVideo ? fxFile : fxFile ?? m.playPath;
        const drive = (el: HTMLMediaElement, withSound: boolean) => {
          // pre-roll: a clip that starts soon already plays (silent, unseen) a moment before its start, so at the cut
          // it is running and in sync instead of waking up late (cut pauses make many back-to-back clips)
          const lead = Math.min(PREROLL, seenIn / Math.max(0.01, c.speed));
          if (playing && !active && !c.disabled && lead >= 0.05 && t < seen && t >= seen - LOOKAHEAD) {
            const from = seenIn - lead * c.speed;
            const want = t >= seen - lead ? seenIn - (seen - t) * c.speed : from;
            this.setLevel(el, 0);
            el.muted = true;
            el.playbackRate = Math.min(16, Math.max(0.0625, c.speed * rate));
            if (t >= seen - lead) {
              if (el.paused) { el.currentTime = want; el.play().catch(() => {}); }
              else if (Math.abs(el.currentTime - want) > 0.25 * rate) el.currentTime = want;
            } else {
              if (!el.paused) el.pause();
              if (el.readyState >= 1 && Math.abs(el.currentTime - want) > 0.02 && !el.seeking) el.currentTime = want;
            }
            return;
          }
          // a finished clip waits at its last frame (seeking it along with the playhead made every past clip decode)
          const st = sourceTime(c, active ? t : Math.min(Math.max(t, seen), c.start + c.duration), m.duration);
          const level = active && withSound && heard ? this.volumeAt(snd, track, t) : 0;
          this.setLevel(el, level);
          el.muted = !active || !withSound || level === 0;
          let speed = c.speed * rate;
          if (playing && active) {
            if (el.paused) {
              el.currentTime = st;
              el.play().catch(() => {});
              this.catching.delete(el);
            } else {
              const late = (st - el.currentTime) / rate;
              if (Math.abs(late) > 0.25) { el.currentTime = st; this.catching.delete(el); }
              else if (!el.seeking) {
                // a player that woke up late runs a little faster until it is back on time: a separate
                // recording must stay on the lips (more than 0.04 s off starts it, less than 0.01 s ends it)
                if (Math.abs(late) > 0.04) this.catching.add(el);
                else if (Math.abs(late) < 0.01) this.catching.delete(el);
                if (this.catching.has(el)) speed *= 1 + Math.max(-0.06, Math.min(0.06, late * 1.5));
              }
            }
          } else {
            if (!el.paused) el.pause();
            if (el.readyState >= 1 && Math.abs(el.currentTime - st) > 0.5 / project.fps && !el.seeking) el.currentTime = st;
          }
          speed = Math.min(16, Math.max(0.0625, speed));
          if (el.playbackRate !== speed) el.playbackRate = speed;
        };
        let el = map.get(c.id) as HTMLMediaElement | undefined;
        if (el && !isVideo && el.dataset.file !== soundFile) { this.release(map, c.id); el = undefined; }
        // the clip now plays another file (stabilized, speed curve, LUT, replaced clip…): load the new one
        if (el && isVideo && el.dataset.file !== m.playPath) { this.release(map, c.id); el = undefined; }
        if (!el && near) {
          el = isVideo ? this.makeElement(document.createElement('video'), m) : this.makeElement(new Audio(), m, soundFile);
          if (isVideo) (el as HTMLVideoElement).playsInline = true;
          map.set(c.id, el);
        }
        if (!el) continue;
        drive(el, hasSound && !(isVideo && fxFile));
        if (isVideo) {
          const key = 'fx:' + c.id;
          let fx = this.audios.get(key);
          if (fx && fx.dataset.file !== fxFile) { this.release(this.audios, key); fx = undefined; }
          if (fxFile && hasSound) {
            alive.add(key);
            if (!fx) { fx = this.makeElement(new Audio(), m, fxFile); this.audios.set(key, fx); }
            drive(fx, true);
          }
        }
      }
    }
    for (const id of [...this.videos.keys()]) if (!alive.has(id)) this.release(this.videos, id);
    for (const id of [...this.audios.keys()]) if (!alive.has(id)) this.release(this.audios, id);
  }

  pauseAll() {
    for (const v of this.videos.values()) v.pause();
    for (const a of this.audios.values()) a.pause();
  }

  dispose() {
    this.ctx?.close().catch(() => {});
    this.ctx = null;
    for (const id of [...this.videos.keys()]) this.release(this.videos, id);
    for (const id of [...this.audios.keys()]) this.release(this.audios, id);
  }
}
