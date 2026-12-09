// Natural "AI voices": Supertonic 3 by Supertone (model under BigScience OpenRAIL-M, sample code MIT),
// run on this computer with ONNX Runtime (WebAssembly). The model (~400MB) is downloaded from Hugging Face
// on first use and kept in the app cache. Commercial use is allowed; the licence asks that content made with
// it says that the voice is machine generated (e.g. "AI 음성 사용" in the video description).
import type * as OrtNS from 'onnxruntime-web';

const REV = 'aafc6e32416a594460b32413efc49d7fe4ce6d46';
const BASE = `https://huggingface.co/supertone-oss-archive/supertonic-3/resolve/${REV}/`;
const CACHE = 'moa-aivoice-v3';
const MODEL_FILES: [string, number][] = [
  ['onnx/duration_predictor.onnx', 3700147],
  ['onnx/text_encoder.onnx', 36416150],
  ['onnx/vector_estimator.onnx', 256534781],
  ['onnx/vocoder.onnx', 101424195],
  ['onnx/tts.json', 8253],
  ['onnx/unicode_indexer.json', 277676],
];
const TOTAL = MODEL_FILES.reduce((a, [, n]) => a + n, 0);

export type AiVoice = { id: string; style: string; name: string; note: string };
export const AI_VOICES: AiVoice[] = [
  { id: 'ai:F1', style: 'F1', name: '여자 1', note: '' },
  { id: 'ai:F2', style: 'F2', name: '여자 2', note: '' },
  { id: 'ai:F3', style: 'F3', name: '여자 3', note: '' },
  { id: 'ai:F4', style: 'F4', name: '여자 4', note: '' },
  { id: 'ai:F5', style: 'F5', name: '여자 5', note: '' },
  { id: 'ai:M1', style: 'M1', name: '남자 1', note: '' },
  { id: 'ai:M2', style: 'M2', name: '남자 2', note: '' },
  { id: 'ai:M3', style: 'M3', name: '남자 3', note: '' },
  { id: 'ai:M4', style: 'M4', name: '남자 4', note: '' },
  { id: 'ai:M5', style: 'M5', name: '남자 5', note: '' },
];
export const isAiVoice = (id: string) => id.startsWith('ai:');
export const AI_MODEL_SIZE = '약 400MB';

type Cfg = { ae: { sample_rate: number; base_chunk_size: number }; ttl: { chunk_compress_factor: number; latent_dim: number } };
type Engine = {
  ort: typeof OrtNS;
  cfg: Cfg;
  indexer: number[];
  dp: OrtNS.InferenceSession;
  enc: OrtNS.InferenceSession;
  est: OrtNS.InferenceSession;
  voc: OrtNS.InferenceSession;
};
let engine: Engine | null = null;
let loading: Promise<Engine> | null = null;
const styles = new Map<string, { ttl: OrtNS.Tensor; dp: OrtNS.Tensor }>();

type Progress = (p: number, label: string) => void;

/** true once every model file is in the cache (no download needed) */
export async function aiModelReady(): Promise<boolean> {
  if (engine) return true;
  try {
    const c = await caches.open(CACHE);
    for (const [f] of MODEL_FILES) if (!(await c.match(BASE + f))) return false;
    return true;
  } catch { return false; }
}

async function getFile(url: string, expect: number, onBytes: (n: number) => void): Promise<ArrayBuffer> {
  const c = await caches.open(CACHE);
  const hit = await c.match(url);
  if (hit) { const b = await hit.arrayBuffer(); onBytes(b.byteLength); return b; }
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`AI 목소리 파일을 받지 못했어요 (${res.status})`);
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.byteLength;
    onBytes(got);
  }
  if (expect > 1000 && got < expect * 0.99) throw new Error('AI 목소리 파일이 중간에 끊겼어요. 다시 해 주세요.');
  const buf = new Uint8Array(got);
  let o = 0;
  for (const p of parts) { buf.set(p, o); o += p.byteLength; }
  await c.put(url, new Response(buf, { headers: { 'content-type': 'application/octet-stream' } }));
  return buf.buffer;
}

async function loadEngine(onProgress: Progress): Promise<Engine> {
  if (engine) return engine;
  if (loading) return loading;
  loading = (async () => {
    const ort = (await import('onnxruntime-web/webgpu')) as unknown as typeof OrtNS;
    const wasmUrl = (await import('@ort-dist/ort-wasm-simd-threaded.asyncify.wasm?url')).default;
    const mjsUrl = (await import('@ort-dist/ort-wasm-simd-threaded.asyncify.mjs?url')).default;
    ort.env.wasm.wasmPaths = { mjs: new URL(mjsUrl, document.baseURI).href, wasm: new URL(wasmUrl, document.baseURI).href };
    if (self.crossOriginIsolated || typeof SharedArrayBuffer !== 'undefined') ort.env.wasm.numThreads = Math.min(8, navigator.hardwareConcurrency || 4);
    const done = new Map<string, number>();
    const bump = (f: string) => (n: number) => {
      done.set(f, n);
      let sum = 0;
      for (const v of done.values()) sum += v;
      onProgress(Math.min(0.97, sum / TOTAL), `AI 목소리 받는 중… ${(sum / 1e6).toFixed(0)} / ${(TOTAL / 1e6).toFixed(0)}MB (처음 한 번만)`);
    };
    const bufs: Record<string, ArrayBuffer> = {};
    for (const [f, n] of MODEL_FILES) bufs[f] = await getFile(BASE + f, n, bump(f));
    onProgress(0.98, 'AI 목소리 준비 중…');
    const dec = new TextDecoder();
    const cfg = JSON.parse(dec.decode(bufs['onnx/tts.json'])) as Cfg;
    const indexer = JSON.parse(dec.decode(bufs['onnx/unicode_indexer.json'])) as number[];
    const opts: OrtNS.InferenceSession.SessionOptions = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' };
    const mk = (f: string) => ort.InferenceSession.create(new Uint8Array(bufs[f]), opts);
    const dp = await mk('onnx/duration_predictor.onnx');
    const enc = await mk('onnx/text_encoder.onnx');
    const est = await mk('onnx/vector_estimator.onnx');
    const voc = await mk('onnx/vocoder.onnx');
    engine = { ort, cfg, indexer, dp, enc, est, voc };
    return engine;
  })();
  try { return await loading; } finally { loading = null; }
}

async function getStyle(e: Engine, name: string) {
  const s = styles.get(name);
  if (s) return s;
  const buf = await getFile(BASE + `voice_styles/${name}.json`, 0, () => {});
  const j = JSON.parse(new TextDecoder().decode(buf)) as { style_ttl: { dims: number[]; data: unknown[] }; style_dp: { dims: number[]; data: unknown[] } };
  const t = (x: { dims: number[]; data: unknown[] }) => new e.ort.Tensor('float32', Float32Array.from((x.data as number[]).flat(Infinity) as number[]), x.dims);
  const st = { ttl: t(j.style_ttl), dp: t(j.style_dp) };
  styles.set(name, st);
  return st;
}

const LANGS = ['en', 'ko', 'ja', 'ar', 'bg', 'cs', 'da', 'de', 'el', 'es', 'et', 'fi', 'fr', 'hi', 'hr', 'hu', 'id', 'it', 'lt', 'lv', 'nl', 'pl', 'pt', 'ro', 'ru', 'sk', 'sl', 'sv', 'tr', 'uk', 'vi'];
export function guessLang(text: string): string {
  if (/[가-힣]/.test(text)) return 'ko';
  if (/[぀-ヿ]/.test(text)) return 'ja';
  if (/[Ѐ-ӿ]/.test(text)) return 'ru';
  return 'en';
}

/** same clean-up the reference implementation does */
function prep(text: string, lang: string): string {
  let t = text.normalize('NFKD');
  t = t.replace(/[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{1F700}-\u{1F77F}\u{1F780}-\u{1F7FF}\u{1F800}-\u{1F8FF}\u{1F900}-\u{1F9FF}\u{1FA00}-\u{1FA6F}\u{1FA70}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{1F1E6}-\u{1F1FF}]+/gu, '');
  const rep: Record<string, string> = { '–': '-', '‑': '-', '—': '-', '_': ' ', '“': '"', '”': '"', '‘': "'", '’': "'", '´': "'", '`': "'", '[': ' ', ']': ' ', '|': ' ', '/': ' ', '#': ' ', '→': ' ', '←': ' ' };
  for (const [k, v] of Object.entries(rep)) t = t.split(k).join(v);
  t = t.replace(/[♥☆♡©\\]/g, '');
  t = t.replace(/ ([,.!?;:'])/g, '$1');
  t = t.replace(/""+/g, '"').replace(/''+/g, "'");
  t = t.replace(/\s+/g, ' ').trim();
  if (!/[.!?;:,'"')\]}…。」』】〉》›»]$/.test(t)) t += '.';
  return `<${LANGS.includes(lang) ? lang : 'en'}>${t}</${LANGS.includes(lang) ? lang : 'en'}>`;
}

function chunks(text: string, maxLen: number): string[] {
  const out: string[] = [];
  for (const para of text.trim().split(/\n\s*\n+/).map((p) => p.trim()).filter(Boolean)) {
    const sentences = para.replace(/\n/g, ' ').split(/(?<=[.!?。！？])\s+/);
    let cur = '';
    for (const s of sentences) {
      if (cur.length + s.length + 1 <= maxLen) cur += (cur ? ' ' : '') + s;
      else { if (cur) out.push(cur); cur = s; }
    }
    if (cur) out.push(cur);
  }
  // very long sentence without stops: cut at commas/spaces
  return out.flatMap((c) => {
    if (c.length <= maxLen * 1.5) return [c];
    const parts: string[] = [];
    let rest = c;
    while (rest.length > maxLen) {
      let cut = Math.max(rest.lastIndexOf(',', maxLen), rest.lastIndexOf(' ', maxLen));
      if (cut < maxLen / 3) cut = maxLen;
      parts.push(rest.slice(0, cut + 1).trim());
      rest = rest.slice(cut + 1);
    }
    if (rest.trim()) parts.push(rest.trim());
    return parts;
  });
}

async function inferOne(e: Engine, text: string, lang: string, st: { ttl: OrtNS.Tensor; dp: OrtNS.Tensor }, steps: number, speed: number): Promise<Float32Array> {
  const { ort, cfg } = e;
  const s = prep(text, lang);
  const ids = Array.from(s).map((ch) => e.indexer[ch.charCodeAt(0)] ?? 0);
  const L = ids.length;
  const textIds = new ort.Tensor('int64', BigInt64Array.from(ids.map((x) => BigInt(Math.max(0, x)))), [1, L]);
  const textMask = new ort.Tensor('float32', new Float32Array(L).fill(1), [1, 1, L]);
  const dur = (await e.dp.run({ text_ids: textIds, style_dp: st.dp, text_mask: textMask })).duration.data as Float32Array;
  const seconds = dur[0] / speed;
  const emb = (await e.enc.run({ text_ids: textIds, style_ttl: st.ttl, text_mask: textMask })).text_emb;
  const sr = cfg.ae.sample_rate;
  const chunk = cfg.ae.base_chunk_size * cfg.ttl.chunk_compress_factor;
  const wavLen = Math.floor(seconds * sr);
  const T = Math.max(1, Math.floor((wavLen + chunk - 1) / chunk));
  const D = cfg.ttl.latent_dim * cfg.ttl.chunk_compress_factor;
  let lat = new Float32Array(D * T);
  for (let i = 0; i < lat.length; i++) {
    const u1 = Math.max(1e-10, Math.random()), u2 = Math.random();
    lat[i] = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  }
  const latMask = new ort.Tensor('float32', new Float32Array(T).fill(1), [1, 1, T]);
  const total = new ort.Tensor('float32', Float32Array.of(steps), [1]);
  for (let k = 0; k < steps; k++) {
    const r = await e.est.run({
      noisy_latent: new ort.Tensor('float32', lat, [1, D, T]),
      text_emb: emb, style_ttl: st.ttl, text_mask: textMask, latent_mask: latMask, total_step: total,
      current_step: new ort.Tensor('float32', Float32Array.of(k), [1]),
    });
    lat = Float32Array.from(r.denoised_latent.data as Float32Array);
  }
  const wav = (await e.voc.run({ latent: new ort.Tensor('float32', lat, [1, D, T]) })).wav_tts.data as Float32Array;
  return wav.subarray(0, Math.min(wav.length, wavLen || wav.length));
}

function wavFile(samples: Float32Array, sr: number): ArrayBuffer {
  const b = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(b);
  const w = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true);
  v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 32767, true);
  return b;
}

/**
 * speaks `text` with an AI voice into a WAV file on disk and returns its path.
 * rate 1 = normal (the model's own pace is slightly quick, 1.05 in its reference code).
 */
export async function aiSpeak(text: string, voiceId: string, rate: number, onProgress: Progress = () => {}, quality: 'preview' | 'final' = 'final'): Promise<string> {
  const v = AI_VOICES.find((x) => x.id === voiceId) ?? AI_VOICES[0];
  const e = await loadEngine(onProgress);
  const st = await getStyle(e, v.style);
  const lang = guessLang(text);
  const parts = chunks(text, lang === 'ko' || lang === 'ja' ? 120 : 300);
  const sr = e.cfg.ae.sample_rate;
  const gap = new Float32Array(Math.floor(0.3 * sr));
  const pieces: Float32Array[] = [];
  for (let i = 0; i < parts.length; i++) {
    onProgress(i / parts.length, parts.length > 1 ? `AI 목소리 만드는 중… ${i + 1}/${parts.length}` : 'AI 목소리 만드는 중…');
    if (i) pieces.push(gap);
    pieces.push(await inferOne(e, parts[i], lang, st, quality === 'preview' ? 5 : 8, 1.05 * rate));
  }
  const n = pieces.reduce((a, p) => a + p.length, 0);
  const all = new Float32Array(n);
  let o = 0;
  for (const p of pieces) { all.set(p, o); o += p.length; }
  return window.moa.writeBinary(`aivoice-${v.style}-${Date.now()}.wav`, wavFile(all, sr));
}

/** frees the model memory (it comes back from the cache next time) */
export async function releaseAiVoice() {
  const e = engine;
  engine = null;
  styles.clear();
  if (e) for (const s of [e.dp, e.enc, e.est, e.voc]) await s.release().catch(() => {});
}
