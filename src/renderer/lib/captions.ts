// Automatic captions: speech recognition with OpenAI Whisper (MIT) running on this computer
// through transformers.js / ONNX Runtime. The model is downloaded once from Hugging Face and kept in the app cache.
import { useStore } from '../model/store';
import { addTrack } from '../model/ops';
import { defaultText, makeClip, projectDuration, TEXT_PRESETS } from '../model/defaults';
import { collectAudio } from '../render/exporter';

const S = () => useStore.getState();

export const ASR_MODELS = [
  { id: 'onnx-community/whisper-base', name: '빠름', size: '약 80MB', note: '짧은 말, 영어에 적당' },
  { id: 'onnx-community/whisper-small', name: '정확 (추천)', size: '약 250MB', note: '한국어 정확도가 훨씬 좋아요' },
];
export const ASR_LANGS = [
  { id: 'korean', name: '한국어' },
  { id: 'english', name: '영어' },
  { id: 'japanese', name: '일본어' },
  { id: 'chinese', name: '중국어' },
  { id: 'auto', name: '자동 감지' },
];

type Chunk = { timestamp: [number, number | null]; text: string };
type Asr = (audio: Float32Array, opts: Record<string, unknown>) => Promise<{ text: string; chunks?: Chunk[] }>;
let loaded: { id: string; asr: Asr; device: string } | null = null;

async function webGPUInfo(): Promise<{ ok: boolean; f16: boolean }> {
  try {
    const gpu = (navigator as unknown as { gpu?: { requestAdapter: () => Promise<{ features: Set<string> } | null> } }).gpu;
    const a = gpu && (await gpu.requestAdapter());
    return { ok: !!a, f16: !!a?.features?.has('shader-f16') };
  } catch {
    return { ok: false, f16: false };
  }
}

async function loadModel(id: string, onProgress: (p: number, label: string) => void): Promise<{ asr: Asr; device: string }> {
  if (loaded?.id === id) return loaded;
  const tf = await import('@huggingface/transformers');
  tf.env.allowLocalModels = false;
  tf.env.useBrowserCache = true;
  const onnx = tf.env.backends.onnx as unknown as { wasm: { wasmPaths: unknown; numThreads?: number } };
  const wasmUrl = (await import('@ort-dist/ort-wasm-simd-threaded.asyncify.wasm?url')).default;
  const mjsUrl = (await import('@ort-dist/ort-wasm-simd-threaded.asyncify.mjs?url')).default;
  onnx.wasm.wasmPaths = { mjs: new URL(mjsUrl, document.baseURI).href, wasm: new URL(wasmUrl, document.baseURI).href };
  if (self.crossOriginIsolated || typeof SharedArrayBuffer !== 'undefined') onnx.wasm.numThreads = Math.min(8, navigator.hardwareConcurrency || 4);
  // download progress over all model files
  const files = new Map<string, { loaded: number; total: number }>();
  const progress_callback = (e: { status: string; file?: string; loaded?: number; total?: number }) => {
    if (e.status === 'progress' && e.file) {
      files.set(e.file, { loaded: e.loaded ?? 0, total: e.total ?? 0 });
      let l = 0, t = 0;
      for (const f of files.values()) { l += f.loaded; t += f.total; }
      if (t > 0) onProgress(l / t, `음성 인식 모델 받는 중… ${(l / 1e6).toFixed(0)} / ${(t / 1e6).toFixed(0)}MB (처음 한 번만)`);
    }
  };
  const gpu = await webGPUInfo();
  const tryLoad = async (device: 'webgpu' | 'wasm') => {
    const dtype = device === 'webgpu'
      ? { encoder_model: gpu.f16 ? 'fp16' : 'fp32', decoder_model_merged: 'q4' }
      : { encoder_model: 'q8', decoder_model_merged: 'q8' };
    const asr = (await tf.pipeline('automatic-speech-recognition', id, { device, dtype, progress_callback } as never)) as unknown as Asr;
    return { asr, device };
  };
  let r: { asr: Asr; device: string };
  if (gpu.ok && !localStorage.getItem('moa.asrWasm')) r = await tryLoad('webgpu').catch((e) => { console.warn('webgpu asr failed, using wasm', e); return tryLoad('wasm'); });
  else r = await tryLoad('wasm');
  loaded = { id, ...r };
  return loaded;
}

/** splits a long sentence into caption-sized lines, sharing its time by length */
function splitLine(text: string, start: number, end: number, maxChars: number) {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if (cur && (cur + ' ' + w).length > maxChars) { lines.push(cur); cur = w; } else cur = cur ? cur + ' ' + w : w;
  }
  if (cur) lines.push(cur);
  const total = lines.reduce((s, l) => s + l.length, 0) || 1;
  const out: { start: number; end: number; text: string }[] = [];
  let t = start;
  for (const l of lines) {
    const d = ((end - start) * l.length) / total;
    out.push({ start: t, end: t + d, text: l });
    t += d;
  }
  return out;
}

export interface CaptionOptions { model: string; language: string }

/** recognises speech on the whole timeline and adds caption clips on a new "자막" track */
export async function autoCaptions(opts: CaptionOptions) {
  const { project } = S();
  if (!project) return;
  const segs = collectAudio(project);
  if (!segs.length) return S().showToast('소리가 있는 클립이 없어요');
  const duration = projectDuration(project);
  const busy = (progress: number, label: string) => S().setBusy({ label, progress });
  try {
    busy(0, '소리 준비하는 중…');
    const pcm = await window.moa.timelinePcm(duration, segs);
    if (!pcm || !pcm.length) return S().showToast('소리를 읽지 못했어요');
    busy(0, '음성 인식 준비 중…');
    const { asr } = await loadModel(opts.model, busy);
    // recognise in 30 s windows so progress can be shown; each window keeps its own timestamps
    const RATE = 16000, WIN = 30 * RATE;
    const items: { start: number; end: number; text: string }[] = [];
    const n = Math.ceil(pcm.length / WIN);
    for (let i = 0; i < n; i++) {
      busy(i / n, `자막 만드는 중… ${Math.round((i / n) * 100)}%`);
      const part = pcm.subarray(i * WIN, Math.min(pcm.length, (i + 1) * WIN));
      // skip silent windows
      let peak = 0;
      for (let k = 0; k < part.length; k += 64) peak = Math.max(peak, Math.abs(part[k]));
      if (peak < 0.01) continue;
      const res = await asr(part, {
        return_timestamps: true,
        task: 'transcribe',
        ...(opts.language !== 'auto' ? { language: opts.language } : {}),
      });
      const off = (i * WIN) / RATE;
      const partLen = part.length / RATE;
      for (const ch of res.chunks ?? [{ timestamp: [0, partLen], text: res.text } as Chunk]) {
        const text = ch.text.trim();
        if (!text || /^[\s.,!?…\-]*$/.test(text) || /^\[.*\]$|^\(.*\)$/.test(text)) continue;
        const s = off + (ch.timestamp[0] ?? 0);
        const e = off + Math.min(partLen, ch.timestamp[1] ?? partLen);
        if (e - s < 0.1) continue;
        items.push({ start: s, end: e, text });
      }
    }
    if (!items.length) return S().showToast('알아들은 말이 없어요');
    const maxChars = project.height > project.width ? 16 : 26;
    const lines = items.flatMap((it) => splitLine(it.text, it.start, it.end, maxChars));
    S().update((p) => {
      const tr = addTrack(p, 'text', '자막');
      const preset = TEXT_PRESETS.find((x) => x.id === 'caption')!;
      for (const it of lines) {
        const c = makeClip({ start: it.start, duration: Math.max(0.3, it.end - it.start), text: { ...defaultText(it.text), ...preset.style, isCaption: true } });
        c.transform.y = 0.84;
        tr.clips.push(c);
      }
      tr.clips.sort((a, b) => a.start - b.start);
      // no overlaps inside the caption track
      for (let i = 1; i < tr.clips.length; i++) {
        const a = tr.clips[i - 1], b = tr.clips[i];
        if (a.start + a.duration > b.start) a.duration = Math.max(0.2, b.start - a.start);
      }
    });
    S().showToast(`자막 ${lines.length}개를 만들었어요. 틀린 글자는 자막을 눌러 고치면 돼요`);
    return lines.length;
  } catch (e) {
    console.error(e);
    S().showToast('자동 자막을 만들지 못했어요: ' + (e instanceof Error ? e.message : String(e)).slice(0, 80));
  } finally {
    S().setBusy(null);
  }
}
