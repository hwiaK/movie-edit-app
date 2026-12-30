// What "쉬는 구간 자르기" would cut out of real recordings, without opening the app: numbers only, changes nothing.
// The video has a voice and a guitar recording that start before it, like after "폴더로 시작".
// usage: node scripts/cut-report.mjs voice.wav guitar.wav <video start in the recordings, s> <video length, s> [src folder of another version]
import { build } from 'esbuild';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const [voice, guitar, offArg, lenArg, src = path.join(root, 'src')] = process.argv.slice(2);
const off = +offArg, len = +lenArg;
globalThis.window = { addEventListener() {} };
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.document = { addEventListener() {}, createElement: () => ({ getContext: () => null, style: {} }) };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cut-report-'));
const load = async (file, name) => {
  await build({ entryPoints: [path.join(src, file)], bundle: true, platform: 'node', format: 'cjs', outfile: path.join(tmp, name), logLevel: 'error', nodePaths: [path.join(root, 'node_modules')] });
  return createRequire(import.meta.url)(path.join(tmp, name));
};
const { keptRanges, otherSounds, without, frameGaps, levelsOf } = await load('renderer/lib/autocut.ts', 'a.cjs');
const { isHiss } = fs.existsSync(path.join(src, 'main/hiss.ts')) ? await load('main/hiss.ts', 'h.cjs') : {};
const H = {}; // breath pieces of each recording
fs.rmSync(tmp, { recursive: true });

const HOP = 0.02;
// the same loudness list as 'media:levels' in src/main/main.ts
function read(f, name) {
  const b = execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-vn', '-ac', '1', '-ar', '16000', '-f', 's16le', 'pipe:1'], { maxBuffer: 2 ** 30 });
  const out = [], air = [], piece = new Float32Array(320);
  for (let i = 0; i + 640 <= b.length; i += 640) {
    let s = 0;
    for (let k = 0; k < 640; k += 2) { const x = b.readInt16LE(i + k) / 32768; s += x * x; piece[k / 2] = x; }
    if (isHiss) air.push(isHiss(piece) ? 1 : 0);
    out.push(20 * Math.log10(Math.sqrt(s / 320) + 1e-7));
  }
  H[name] = Uint8Array.from(air);
  return Float32Array.from(out, (x, i) => Math.max(x, out[i - 1] ?? -200, out[i + 1] ?? -200));
}
const L = { voice: read(voice, 'voice'), guitar: read(guitar, 'guitar') }, names = Object.keys(L);
window.moa = { levels: async (f) => L[f] };
const clip = (id, x = {}) => ({ id, start: 0, duration: len, in: off, speed: 1, volume: 1, keyframes: {}, fadeIn: 0, fadeOut: 0, mediaId: id, ...x });
const c = clip('c', { in: 0, mediaId: undefined, compound: { ref: 'cp' } });
const p = {
  fps: 30, media: names.map((id) => ({ id, kind: 'audio', hasAudio: true, path: id, playPath: id, duration: L[id].length * HOP })),
  compounds: { cp: { id: 'cp', name: '', length: len, tracks: names.map((id) => ({ id: 't' + id, kind: 'audio', clips: [clip(id)] })) } },
  tracks: [{ id: 'm', kind: 'video', clips: [c] }],
};
const sum = (r) => r.reduce((s, [x, y]) => s + y - x, 0);
const say = (r) => `${r.length}/${sum(r).toFixed(0)}s`;
for (const who of names) {
  const a = Math.floor(off / HOP), b = Math.min(L[who].length, Math.ceil((off + len) / HOP));
  const gaps = [];
  let pos = a;
  for (const [s, e] of [...keptRanges(L[who], a, b, 'normal', null, undefined, isHiss && H[who]), [b, b]]) { if (s > pos) gaps.push([pos * HOP - off, s * HOP - off]); pos = Math.max(pos, e); }
  const inner = clip('c/' + who);
  const other = await otherSounds(p, c, { ...inner, clip: inner, t0: 0, t1: len }, 'normal');
  const cut = frameGaps(without(gaps, other), new Set([0, len]), 30);
  let longest = 0, at = 0, prev = 0;
  for (const [s, e] of [...cut, [len, len]]) { if (s - prev > longest) { longest = s - prev; at = prev; } prev = e; }
  if (process.env.CUTS) fs.writeFileSync(`${process.env.CUTS}-${who}.json`, JSON.stringify(cut)); // every cut, video seconds
  const l = levelsOf(L[who], a, b);
  console.log(`listening to ${who}: line ${l.thr.toFixed(1)} noise ${l.floor.toFixed(1)} loud ${l.loud.toFixed(1)} dB | own pauses ${say(gaps)}, other sound ${say(other)}, CUT ${say(cut)}, longest uncut ${longest.toFixed(0)}s at ${at.toFixed(0)}s`);
  console.log('  seconds cut in each tenth:', Array.from({ length: 10 }, (_, k) => sum(cut.filter(([s]) => Math.floor((s / len) * 10) === k)).toFixed(0)).join(' '));
}
