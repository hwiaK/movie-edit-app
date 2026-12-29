import { Media } from '../model/types';
import { baseName, kindFromPath, mediaUrl, uid } from './util';
import { useStore } from '../model/store';

function loadVideo(src: string): Promise<HTMLVideoElement | null> {
  return new Promise((resolve) => {
    const v = document.createElement('video');
    v.preload = 'auto';
    v.muted = true;
    v.crossOrigin = 'anonymous';
    const done = (ok: boolean) => {
      clearTimeout(timer);
      resolve(ok ? v : null);
    };
    const timer = setTimeout(() => done(false), 15000);
    v.onloadeddata = () => done(v.videoWidth > 0);
    v.onerror = () => done(false);
    v.src = src;
  });
}

function canPlaySound(src: string) {
  return new Promise<boolean>((resolve) => {
    const a = new Audio();
    const done = (ok: boolean) => { clearTimeout(timer); a.onloadeddata = a.onerror = null; a.removeAttribute('src'); resolve(ok); };
    const timer = setTimeout(() => done(true), 8000); // slow disk: leave the file as it is
    a.preload = 'auto';
    a.onloadeddata = () => done(true);
    a.onerror = () => done(false);
    a.src = src;
  });
}

function seek(v: HTMLVideoElement, t: number) {
  return new Promise<void>((res) => {
    const timer = setTimeout(res, 3000);
    v.onseeked = () => { clearTimeout(timer); res(); };
    v.currentTime = t;
  });
}

function thumbFrom(src: CanvasImageSource, w: number, h: number) {
  const H = 120;
  const W = Math.max(1, Math.round((w / h) * H));
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  c.getContext('2d')!.drawImage(src, 0, 0, W, H);
  return c.toDataURL('image/jpeg', 0.75);
}

export async function videoThumb(path: string, at: number) {
  const v = await loadVideo(mediaUrl(path));
  if (!v) return undefined;
  await seek(v, at);
  const t = thumbFrom(v, v.videoWidth, v.videoHeight);
  v.removeAttribute('src');
  v.load();
  return t;
}

/** probes, converts if needed, and builds Media records for local files */
export async function importFiles(paths: string[]): Promise<Media[]> {
  const out: Media[] = [];
  const { setBusy, showToast } = useStore.getState();
  for (let i = 0; i < paths.length; i++) {
    let path = paths[i];
    const name = baseName(path);
    setBusy({ label: `가져오는 중: ${name}`, progress: i / paths.length });
    try {
      const kind = kindFromPath(path);
      if (/\.hei[cf]$/i.test(path)) path = await window.moa.convertHeic(path);
      const info = await window.moa.probe(path);
      const media: Media = {
        id: uid('m_'), path, playPath: path, name, kind,
        duration: info.duration, width: info.width, height: info.height, hasAudio: info.hasAudio,
      };
      if (kind === 'image') {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.src = mediaUrl(path);
        await img.decode();
        media.width = img.naturalWidth;
        media.height = img.naturalHeight;
        media.duration = 0;
        media.thumb = thumbFrom(img, img.naturalWidth, img.naturalHeight);
      } else if (kind === 'video') {
        if (!info.hasVideo) {
          media.kind = 'audio';
        } else {
          let v = await loadVideo(mediaUrl(path));
          if (!v) {
            // format the built-in player can't decode: make a compatible copy
            const off = window.moa.onProxyProgress((p) => {
              if (p.file === path) setBusy({ label: `호환 파일로 변환 중: ${name}`, progress: p.progress });
            });
            try {
              media.playPath = await window.moa.makeProxy(path);
            } finally {
              off();
            }
            v = await loadVideo(mediaUrl(media.playPath));
          }
          if (v) {
            if (!isFinite(media.duration) || media.duration <= 0) media.duration = v.duration;
            media.width = v.videoWidth;
            media.height = v.videoHeight;
            v.removeAttribute('src');
            v.load();
          }
          media.thumb = await videoThumb(media.playPath, Math.min(1, media.duration / 3));
        }
      }
      if (kind === 'audio' && !(await canPlaySound(mediaUrl(path)))) media.playPath = await window.moa.audioCopy(path);
      if (media.kind === 'audio' && (!media.duration || !isFinite(media.duration))) {
        const a = new Audio(mediaUrl(media.playPath));
        await new Promise((r) => { a.onloadedmetadata = r; a.onerror = r; });
        if (isFinite(a.duration)) media.duration = a.duration;
      }
      if (media.kind !== 'image' && !(media.duration > 0)) throw new Error('길이를 알 수 없는 파일');
      out.push(media);
    } catch (e) {
      console.error(e);
      const why = String((e as Error)?.message ?? '').replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
      showToast(/HEIC/.test(why) ? why : `가져오지 못했어요: ${name}`);
    }
  }
  setBusy(null);
  return out;
}
