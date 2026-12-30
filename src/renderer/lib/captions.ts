// Automatic captions: speech recognition with OpenAI Whisper (MIT) running on this computer
// through transformers.js / ONNX Runtime. The model is downloaded once from Hugging Face and kept in the app cache.
import { reloadPreviewMedia } from '../ui/Preview';
import { useStore } from '../model/store';
import { addTrack } from '../model/ops';
import { defaultText, makeClip, projectDuration, TEXT_PRESETS } from '../model/defaults';
import { collectAudio } from '../render/exporter';

const S = () => useStore.getState();

export const ASR_MODELS = [
  { id: 'onnx-community/whisper-base', name: '빠름', size: '약 80MB', note: '짧은 말, 영어에 적당' },
  { id: 'onnx-community/whisper-small', name: '정확 (추천)', size: '약 250MB', note: '한국어 정확도가 훨씬 좋아요' },
  { id: 'onnx-community/whisper-large-v3-turbo', name: '아주 정확 (큰 모델)', size: '약 600MB~1GB', note: '가장 정확하지만 받는 데 오래 걸리고 느려요' },
];
export const ASR_LANGS = [
  { id: 'korean', name: '한국어' },
  { id: 'english', name: '영어' },
  { id: 'japanese', name: '일본어' },
  { id: 'chinese', name: '중국어' },
  { id: 'auto', name: '자동 감지' },
];

type Chunk = { timestamp: [number, number | null]; text: string };
type Asr = ((audio: Float32Array, opts: Record<string, unknown>) => Promise<{ text: string; chunks?: Chunk[] }>) & { dispose?: () => Promise<void> };
let loaded: { id: string; asr: Asr; device: string } | null = null;

/** tests only: use a stand-in recogniser instead of downloading a model */
export function useTestRecognizer(fn: Asr) { loaded = { id: 'test', asr: fn, device: 'test' }; }

async function webGPUInfo(): Promise<{ ok: boolean; f16: boolean }> {
  try {
    const gpu = (navigator as unknown as { gpu?: { requestAdapter: () => Promise<{ features: Set<string> } | null> } }).gpu;
    const a = gpu && (await gpu.requestAdapter());
    return { ok: !!a, f16: !!a?.features?.has('shader-f16') };
  } catch {
    return { ok: false, f16: false };
  }
}

/**
 * With word times the library (4.3) hands back what the decoder remembered of each piece and never frees it: about 100 MB
 * of graphics memory for every 25 s of talking, so a long recording filled the memory up and failed.
 */
function freeAfterEach(whisper: { prototype: object }) {
  type Gen = (o: unknown) => Promise<{ past_key_values?: { dispose?: () => Promise<void> } }>;
  const base = Object.getPrototypeOf(whisper.prototype) as { generate: Gen };
  if (Object.prototype.hasOwnProperty.call(base, 'generate')) return;
  const generate = base.generate;
  base.generate = async function (this: unknown, o: unknown) {
    const out = await generate.call(this, o);
    await out?.past_key_values?.dispose?.();
    return out;
  };
}

async function loadModel(id: string, onProgress: (p: number, label: string) => void, noGpu = false): Promise<{ asr: Asr; device: string }> {
  if (loaded?.id === id || loaded?.id === 'test') return loaded!;
  const tf = await import('@huggingface/transformers');
  tf.env.allowLocalModels = false;
  tf.env.useBrowserCache = true;
  freeAfterEach(tf.WhisperForConditionalGeneration);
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
    const big = /large/.test(id);
    const dtype = device === 'webgpu'
      ? { encoder_model: big ? 'q4' : gpu.f16 ? 'fp16' : 'fp32', decoder_model_merged: 'q4' }
      : { encoder_model: 'q8', decoder_model_merged: 'q8' };
    const asr = (await tf.pipeline('automatic-speech-recognition', id, { device, dtype, progress_callback } as never)) as unknown as Asr;
    return { asr, device };
  };
  let r: { asr: Asr; device: string };
  if (gpu.ok && !noGpu && !localStorage.getItem('moa.asrWasm')) r = await tryLoad('webgpu').catch((e) => { console.warn('webgpu asr failed, using wasm', e); return tryLoad('wasm'); });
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

/**
 * Finds the parts of the sound where someone is (probably) talking, from loudness against the background level.
 * Whisper invents text in silence or music-only parts, so only these parts are recognised and kept.
 * shortest: sounds shorter than this (seconds) are left out. A softly said "네" or "안녕하세요" may stand out for less.
 */
export function speechRegions(pcm: Float32Array, rate = 16000, shortest = 0.25) {
  const FR = Math.round(rate * 0.02); // 20 ms frames
  const n = Math.floor(pcm.length / FR);
  const rms = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let k = i * FR; k < (i + 1) * FR; k++) s += pcm[k] * pcm[k];
    rms[i] = Math.sqrt(s / FR);
  }
  const sorted = Float32Array.from(rms).sort();
  const floor = sorted[Math.floor(n * 0.1)] || 0;
  const loud = sorted[Math.floor(n * 0.95)] || 0;
  const thr = Math.max(0.004, floor * 2, loud * 0.08);
  const on = Array.from(rms, (v) => v > thr);
  // close short pauses inside speech, then drop blips
  const fill = Math.round(0.35 / 0.02), minLen = Math.round(shortest / 0.02);
  const regions: [number, number][] = [];
  let i = 0;
  while (i < n) {
    if (!on[i]) { i++; continue; }
    let j = i;
    while (j < n) {
      if (on[j]) { j++; continue; }
      let k = j;
      while (k < n && !on[k] && k - j < fill) k++;
      if (k < n && on[k] && k - j < fill) j = k; else break;
    }
    if (j - i >= minLen) regions.push([Math.max(0, i * 0.02 - 0.2), Math.min(pcm.length / rate, j * 0.02 + 0.25)]);
    i = j;
  }
  // steady sound everywhere (e.g. talking over constant music): nothing stands out, so treat all of it as possible speech
  if (!regions.length && loud > 0.01) regions.push([0, pcm.length / rate]);
  return regions;
}

/** text Whisper is known to invent on silence (from subtitle-laden training data) */
const HALLUCINATIONS = [
  /시청(해 ?주셔서|해주셔서) 감사(합니다|해요)/, /구독(과|이랑)? ?좋아요/, /좋아요와 구독/, /MBC 뉴스/, /자막 ?(제공|by)/i, /다음 (영상|시간)에 (만나요|뵙겠습니다)/,
  /^thanks? (you )?for watching/i, /^please subscribe/i, /^subtitles by/i, /^(♪|\.\.\.)+$/,
];

export const isInvented = (text: string) => HALLUCINATIONS.some((re) => re.test(text));

/** the same recogniser, exported so that it also tells when each word was said */
const wordModel = (id: string) => id + '_timestamped';

/** the shortest sound worth listening to when every word counts */
export const WORD_MIN = 0.12;

export interface CaptionOptions { model: string; language: string }

/** a heard piece: a phrase, or a single word (with its leading space) when recognised word by word */
export interface Heard { start: number; end: number; text: string }

/** the best place to split a long stretch of talking: the quietest moment between a and b (seconds) */
function quietestIn(pcm: Float32Array, a: number, b: number, rate: number) {
  const w = Math.round(rate * 0.1), step = Math.round(rate * 0.02);
  let best = b, low = Infinity;
  for (let i = Math.floor(a * rate); i + w <= Math.min(pcm.length, b * rate); i += step) {
    let s = 0;
    for (let k = i; k < i + w; k++) s += pcm[k] * pcm[k];
    if (s < low) { low = s; best = (i + w / 2) / rate; }
  }
  return best;
}

/**
 * recognises the talking in 16 kHz sound. words = true gives every word with its own time (needs a model made for
 * that, see wordModel); otherwise phrases.
 */
export async function recognize(pcm: Float32Array, opts: CaptionOptions, words: boolean, busy: (p: number, label: string) => void, what = '자막 만드는 중…'): Promise<Heard[]> {
  const model = words ? wordModel(opts.model) : opts.model;
  busy(0, '음성 인식 준비 중…');
  let { asr, device } = await loadModel(model, busy);
  // only recognise where someone talks: group speech parts into windows of up to 25 s
  const RATE = 16000;
  const regions = speechRegions(pcm, RATE, words ? WORD_MIN : undefined);
  if (!regions.length) return [];
  const groups: [number, number][] = [];
  for (const r of regions) {
    const g = groups[groups.length - 1];
    if (g && r[0] - g[1] < 1.2 && r[1] - g[0] <= 25) g[1] = r[1];
    else {
      // talking without a pause for long: split at the quietest moment, not in the middle of a word
      let t = r[0];
      while (r[1] - t > 28) { const m = quietestIn(pcm, t + 18, t + 26, RATE); groups.push([t, m]); t = m; }
      groups.push([t, r[1]]);
    }
  }
  const speechIn = (a: number, b: number) => regions.reduce((s, r) => s + Math.max(0, Math.min(b, r[1]) - Math.max(a, r[0])), 0);
  const items: Heard[] = [];
  const ask = {
    return_timestamps: words ? 'word' : true,
    task: 'transcribe',
    ...(opts.language !== 'auto' ? { language: opts.language } : {}),
  };
  // Graphics chips fail now and then, also in the middle of a long recording. Then start afresh on the chip and go on from
  // the same place; when it fails again soon after, the processor does the rest (slower, but it gets there).
  let runs = 0, failedAt = -Infinity, slow = false;
  const hear = async (from: number, to: number) => {
    for (;;) {
      runs++;
      try {
        return await asr(pcm.slice(Math.floor(from * RATE), Math.ceil(to * RATE)), ask);
      } catch (e) {
        if (device !== 'webgpu') throw e;
        console.warn('webgpu recognition failed', e);
        slow = runs - failedAt < 20 || runs === 1;
        failedAt = runs;
        const old = loaded;
        loaded = null;
        // a broken chip session may never answer again: don't wait for it
        await Promise.race([Promise.resolve(old?.asr.dispose?.()).catch(() => {}), new Promise((res) => setTimeout(res, 3000))]);
        ({ asr, device } = await loadModel(model, busy, slow));
        slow = device !== 'webgpu';
      }
    }
  };
  const toWords = (res: { chunks?: Chunk[] }, from: number, len: number) => {
    const out: Heard[] = [];
    for (const ch of res.chunks ?? []) {
      if (!ch.text.trim()) continue;
      const s = from + Math.min(len, ch.timestamp[0] ?? 0);
      const e = from + Math.min(len, ch.timestamp[1] ?? (ch.timestamp[0] ?? 0) + 0.4);
      // the first word of a window has no space before it
      out.push({ start: s, end: Math.max(s, e), text: !out.length && !/^\s/.test(ch.text) ? ' ' + ch.text : ch.text });
    }
    return out;
  };
  const peak = (r: [number, number]) => {
    let m = 0;
    for (let i = Math.floor(r[0] * RATE); i + 320 <= Math.min(pcm.length, r[1] * RATE); i += 320) { let q = 0; for (let k = i; k < i + 320; k++) q += pcm[k] * pcm[k]; m = Math.max(m, Math.sqrt(q / 320)); }
    return m;
  };
  const peaks = regions.map(peak).sort((a, b) => a - b), loud = peaks[Math.floor(peaks.length * 0.5)];
  for (let i = 0; i < groups.length; i++) {
    busy(i / groups.length, `${what} ${Math.round((i / groups.length) * 100)}%${slow ? ' (그래픽 칩 대신 프로세서로 하는 중, 더 오래 걸려요)' : ''}`);
    const [g0, g1] = groups[i];
    const res = await hear(g0, g1);
    const partLen = g1 - g0;
    if (words) {
      let got = toWords(res, g0, partLen);
      // When someone says the same thing twice, the recogniser likes to write it once and skip the other, or to melt
      // the two into one. Then a stretch of talking has too few words: listen to that stretch again on its own
      const bare = (t: string) => t.replace(/[^\p{L}\p{N}]/gu, '');
      const hum = (t: string) => /^[음흠엄어으응]+$/.test(t);
      // nobody takes longer than this for one word
      const endOf = (w: Heard) => Math.min(w.end, w.start + 0.3 + 0.22 * w.text.trim().length);
      const good = (list: Heard[], len: number) => { const t = list.map((w) => w.text).join('').trim(); return !!bare(t) && !isInvented(t) && t.length / len <= 25; };
      for (const r of regions) {
        if (r[0] < g0 - 0.01 || r[1] > g1 + 0.01) continue;
        // regions reach a little past the sound (see speechRegions)
        const s0 = r[0] + 0.2, s1 = r[1] - 0.25;
        // a word that ends after this stretch was said after it: its start is only stretched back over the skipped part
        const later = (w: Heard) => w.start < r[1] && w.end > r[1] + 0.1;
        const inside = () => got.filter((w) => (w.start + w.end) / 2 >= r[0] && w.end <= r[1] + 0.1);
        const here = inside();
        const missing = s1 - s0 - here.reduce((t, w) => t + endOf(w) - w.start, 0);
        // a word drawn out over far more sound than it can fill: two tries melted into one there
        const drawn = missing > 0.3 && here.some((w) => Math.min(w.end, s1) - Math.max(w.start, s0) > endOf(w) - w.start + 0.4);
        // a short word on its own ("안녕하세요.") may be skipped too; a breath is not loud enough for one
        if (here.length || missing < 0.2 || peak(r) < loud * 0.1) { if (missing < Math.max(0.5, (s1 - s0) * 0.3) && !drawn) continue; }
        // (this stretch is all there was in the window: asking again would give the same)
        const again = r[0] <= g0 + 0.01 && r[1] >= g1 - 0.01 ? [] : toWords(await hear(r[0], r[1]), r[0], r[1] - r[0]);
        const size = (l: Heard[]) => l.map((w) => w.text).join('').trim().length;
        if (size(again) > size(here) && good(again, r[1] - r[0])) {
          // the word before or after the pause may have been timed across it: don't write it twice
          // (it may be written differently: "배워보겠습니다" / "보겠습니다", "흠" / "음")
          const said = again.map((w) => bare(w.text)).filter(Boolean), first = said[0], last = said[said.length - 1];
          const same = (long: string, w: string, end: boolean) => !!w && (long === w || (hum(long) && hum(w)) || (w.length >= 3 && (end ? long.endsWith(w) : long.startsWith(w))));
          const twice = (w: Heard) => (later(w) && same(last, bare(w.text), true)) || (w.start < r[0] && w.end > r[0] + 0.1 && same(first, bare(w.text), false)) || (hum(last) && hum(bare(w.text)) && w.start >= r[1] && w.start < r[1] + 0.6);
          got = [...got.filter((w) => !here.includes(w) && !twice(w)).map((w) => (later(w) ? { ...w, start: r[1] } : w)), ...again].sort((x, y) => x.start - y.start);
        }
        // said twice with hardly a pause between: the second is still missing. Listen to just the part without words
        const now = inside();
        const marks = [s0, ...now.flatMap((w) => [w.start, endOf(w)]), s1];
        let hole: [number, number] = [0, 0];
        for (let k = 0; k < marks.length; k += 2) if (marks[k + 1] - marks[k] > hole[1] - hole[0]) hole = [marks[k], marks[k + 1]];
        if (!now.length || hole[1] - hole[0] < 0.7 || peak(hole) < loud * 0.3) continue;
        const more = toWords(await hear(Math.max(0, hole[0] - 0.05), hole[1] + 0.2), Math.max(0, hole[0] - 0.05), hole[1] - hole[0] + 0.25);
        if (!good(more, hole[1] - hole[0])) continue;
        got = [...got.map((w) => (now.includes(w) && w.end > hole[0] && w.start < hole[0] ? { ...w, end: Math.max(w.start, hole[0]) } : w)), ...more].sort((x, y) => x.start - y.start);
      }
      items.push(...got);
      continue;
    }
    for (const ch of res.chunks ?? [{ timestamp: [0, partLen], text: res.text } as Chunk]) {
      const text = ch.text.trim();
      if (!text || /^[\s.,!?…\-]*$/.test(text) || /^\[.*\]$|^\(.*\)$/.test(text)) continue;
      let s = g0 + (ch.timestamp[0] ?? 0);
      let e = g0 + Math.min(partLen, ch.timestamp[1] ?? partLen);
      if (e - s < 0.1) continue;
      // typical invented sign-off lines: keep them only when clearly spoken
      if (isInvented(text) && speechIn(s, e) < (e - s) * 0.6) continue;
      // text over (mostly) silence is invented: drop it; otherwise trim it to the talking part
      if (speechIn(s, e) < Math.min(0.3, (e - s) * 0.25)) continue;
      const inside = regions.filter((r) => r[1] > s && r[0] < e);
      if (inside.length) { s = Math.max(s, inside[0][0]); e = Math.min(e, inside[inside.length - 1][1]); }
      if (e - s < 0.1) continue;
      // the same line over and over is a known failure: keep it once
      const last = items[items.length - 1];
      if (last && last.text === text && s - last.end < 1) { last.end = e; continue; }
      items.push({ start: s, end: e, text });
    }
  }
  return items;
}

/** frees the recogniser's memory (graphics memory too): the model stays saved on disk, so the next run loads quickly */
export async function freeRecognizer() {
  if (loaded && loaded.id !== 'test') { const l = loaded; loaded = null; await l.asr.dispose?.().catch(() => {}); }
  // the preview's video/sound players can stall after such heavy work: start them fresh
  reloadPreviewMedia();
}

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
    if (!speechRegions(pcm).length) return S().showToast('말소리를 찾지 못했어요');
    const items = await recognize(pcm, opts, false, busy);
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
    await freeRecognizer();
    S().setBusy(null);
  }
}
