// Person segmentation for "배경 지우기" (no green screen needed).
// Uses Google's MediaPipe selfie multiclass model (Apache-2.0), bundled with the app and run on this computer.
import { FilesetResolver, ImageSegmenter } from '@mediapipe/tasks-vision';

let segmenter: ImageSegmenter | null = null;
let loading: Promise<ImageSegmenter | null> | null = null;
let failed = false;
const listeners = new Set<() => void>();

export const segmenterReady = () => !!segmenter;
export const onSegmenterReady = (fn: () => void) => { listeners.add(fn); return () => listeners.delete(fn); };

async function create(delegate: 'GPU' | 'CPU') {
  const base = new URL('./', document.baseURI).href;
  const fileset = await FilesetResolver.forVisionTasks(base + 'mediapipe');
  return ImageSegmenter.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: base + 'models/selfie_multiclass_256x256.tflite', delegate },
    runningMode: 'IMAGE',
    outputCategoryMask: false,
    outputConfidenceMasks: true,
  });
}

/** loads the model once (GPU first, CPU if the GPU path is not available) */
export function loadSegmenter(): Promise<ImageSegmenter | null> {
  if (segmenter) return Promise.resolve(segmenter);
  if (failed) return Promise.resolve(null);
  if (!loading) {
    loading = (async () => {
      try {
        segmenter = await (localStorage.getItem('moa.segCpu') ? create('CPU') : create('GPU').catch(() => create('CPU')));
      } catch (e) {
        console.error('segmenter', e);
        failed = true;
        segmenter = null;
      }
      listeners.forEach((f) => f());
      return segmenter;
    })();
  }
  return loading;
}

const input = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(2, 2) : null;
const cache = new Map<string, { key: string; mask: OffscreenCanvas; prev: Float32Array | null }>();

/**
 * soft person mask (white = person, transparent = background) for the cropped source rect,
 * returned as a small canvas to be drawn stretched over the clip. `key` identifies the frame (cached).
 */
export function personMask(
  clipId: string, key: string, img: CanvasImageSource, sx: number, sy: number, sw: number, sh: number, smooth: boolean,
): OffscreenCanvas | null {
  if (!segmenter || !input) return null;
  const hit = cache.get(clipId);
  if (hit && hit.key === key) return hit.mask;
  // feed a moderate size image: the model works at 256x256 anyway
  const k = Math.min(1, 512 / Math.max(sw, sh));
  const w = Math.max(1, Math.round(sw * k)), h = Math.max(1, Math.round(sh * k));
  if (input.width !== w || input.height !== h) { input.width = w; input.height = h; }
  const ic = input.getContext('2d')!;
  ic.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
  let out: OffscreenCanvas | null = null;
  try {
    const res = segmenter.segment(input as unknown as HTMLCanvasElement);
    const bg = res.confidenceMasks?.[0];
    if (bg) {
      const mw = bg.width, mh = bg.height;
      const f = bg.getAsFloat32Array();
      // temporal smoothing between neighbouring frames keeps edges from flickering
      const prev = smooth && hit?.prev && hit.prev.length === f.length ? hit.prev : null;
      const alpha = new Float32Array(f.length);
      const data = new ImageData(mw, mh);
      for (let i = 0; i < f.length; i++) {
        let a = 1 - f[i];
        if (prev) a = a * 0.65 + prev[i] * 0.35;
        alpha[i] = a;
        // sharpen the soft edge a little
        const s = Math.min(1, Math.max(0, (a - 0.25) / 0.5));
        data.data[i * 4] = data.data[i * 4 + 1] = data.data[i * 4 + 2] = 255;
        data.data[i * 4 + 3] = s * 255;
      }
      const mask = hit?.mask && hit.mask.width === mw && hit.mask.height === mh ? hit.mask : new OffscreenCanvas(mw, mh);
      mask.getContext('2d')!.putImageData(data, 0, 0);
      cache.set(clipId, { key, mask, prev: alpha });
      out = mask;
    }
    res.close();
  } catch (e) {
    console.error('segment', e);
  }
  return out;
}
