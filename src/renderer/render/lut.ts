// Draws a picture through a LUT (3D colour table) on the graphics chip, so a look or its strength changes at once
// while playing. Exports give the LUT of a video clip to ffmpeg instead (full colour depth, see exporter.ts).
import { LutUse } from '../model/types';
import { LutTable, lutTable } from '../lib/luts';
import type { Drawable } from './compositor';

const LONGEST = 4096; // px: bigger photos are made smaller first
const KEEP = 24; // tables kept on the graphics chip

const VERT = `#version 300 es
out vec2 uv;
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  uv = vec2((p.x + 1.0) / 2.0, (1.0 - p.y) / 2.0);
  gl_Position = vec4(p, 0.0, 1.0);
}`;
const FRAG = `#version 300 es
precision highp float;
precision highp sampler3D;
in vec2 uv;
uniform sampler2D pic;
uniform sampler3D lut;
uniform float size, strength;
out vec4 color;
void main() {
  vec4 c = texture(pic, uv);
  vec3 g = texture(lut, c.rgb * ((size - 1.0) / size) + 0.5 / size).rgb;
  vec3 o = clamp(mix(c.rgb, g, strength), 0.0, 1.0);
  color = vec4(o * c.a, c.a);
}`;

interface Chip {
  canvas: OffscreenCanvas; gl: WebGL2RenderingContext; pic: WebGLTexture;
  size: WebGLUniformLocation | null; strength: WebGLUniformLocation | null;
  tables: Map<LutTable, WebGLTexture>;
}
let chip: Chip | null = null;
let noChip = false;

function open(): Chip | null {
  if (chip && !chip.gl.isContextLost()) return chip;
  chip = null;
  if (noChip) return null;
  const canvas = new OffscreenCanvas(16, 16);
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false });
  if (!gl) { noChip = true; return null; }
  const prog = gl.createProgram()!;
  for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    gl.attachShader(prog, s);
  }
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { if (!gl.isContextLost()) { console.error(gl.getProgramInfoLog(prog)); noChip = true; } return null; }
  gl.useProgram(prog);
  gl.uniform1i(gl.getUniformLocation(prog, 'pic'), 0);
  gl.uniform1i(gl.getUniformLocation(prog, 'lut'), 1);
  const pic = gl.createTexture()!;
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, pic);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  chip = { canvas, gl, pic, size: gl.getUniformLocation(prog, 'size'), strength: gl.getUniformLocation(prog, 'strength'), tables: new Map() };
  return chip;
}

function bindTable(c: Chip, t: LutTable) {
  const { gl, tables } = c;
  gl.activeTexture(gl.TEXTURE1);
  let tex = tables.get(t);
  if (tex) { tables.delete(t); tables.set(t, tex); gl.bindTexture(gl.TEXTURE_3D, tex); return; }
  tex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_3D, tex);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_3D, k, v);
  gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB16F, t.size, t.size, t.size, 0, gl.RGB, gl.FLOAT, t.data);
  tables.set(t, tex);
  if (tables.size > KEEP) { const [old, oldTex] = tables.entries().next().value!; gl.deleteTexture(oldTex); tables.delete(old); }
}

/** the same on the processor, for computers where the graphics chip can't be used (slow, but the colour is right) */
function bySoftware(d: Drawable, w: number, h: number, t: LutTable, strength: number): Drawable {
  const c = new OffscreenCanvas(w, h), ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(d.img, 0, 0, w, h);
  const im = ctx.getImageData(0, 0, w, h), px = im.data, n = t.size, T = t.data, s = (n - 1) / 255;
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i] * s, g = px[i + 1] * s, b = px[i + 2] * s;
    const r0 = Math.min(n - 2, r | 0), g0 = Math.min(n - 2, g | 0), b0 = Math.min(n - 2, b | 0);
    const fr = r - r0, fg = g - g0, fb = b - b0, o = ((b0 * n + g0) * n + r0) * 3, dg = n * 3, db = n * n * 3;
    for (let k = 0; k < 3; k++) {
      const p = o + k;
      const a = (T[p] * (1 - fr) + T[p + 3] * fr) * (1 - fg) + (T[p + dg] * (1 - fr) + T[p + dg + 3] * fr) * fg;
      const q = p + db;
      const e = (T[q] * (1 - fr) + T[q + 3] * fr) * (1 - fg) + (T[q + dg] * (1 - fr) + T[q + dg + 3] * fr) * fg;
      px[i + k] = px[i + k] * (1 - strength) + (a * (1 - fb) + e * fb) * 255 * strength;
    }
  }
  ctx.putImageData(im, 0, 0);
  return { img: c, w, h };
}

/** the picture in the LUT's colours. The result is overwritten by the next call: draw it right away */
export function gradeWith(d: Drawable, t: LutTable, strength: number): Drawable {
  const k = Math.min(1, LONGEST / Math.max(d.w, d.h));
  const w = Math.max(1, Math.round(d.w * k)), h = Math.max(1, Math.round(d.h * k));
  const c = open();
  if (!c) return bySoftware(d, w, h, t, strength);
  let img = d.img;
  if (k < 1) {
    const small = new OffscreenCanvas(w, h), x = small.getContext('2d')!;
    x.imageSmoothingQuality = 'high';
    x.drawImage(img, 0, 0, w, h);
    img = small;
  }
  const { gl, canvas } = c;
  // one canvas for every size: it only grows, and the picture sits in its top left corner
  if (canvas.width < w || canvas.height < h) { canvas.width = Math.max(canvas.width, w); canvas.height = Math.max(canvas.height, h); }
  gl.viewport(0, canvas.height - h, w, h);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, c.pic);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img as TexImageSource);
  bindTable(c, t);
  gl.uniform1f(c.size, t.size);
  gl.uniform1f(c.strength, strength);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  return { img: canvas, w, h };
}

/** photos don't change: their result is kept instead of being sent to the graphics chip for every frame */
const stills = new WeakMap<object, { key: string; out: Drawable }>();

export function withLut(d: Drawable, use: LutUse | undefined): Drawable {
  if (!use || d.graded || use.strength <= 0) return d;
  const t = lutTable(use.id);
  if (!t) return d;
  if (!(d.img instanceof HTMLImageElement)) return gradeWith(d, t, use.strength);
  const key = use.id + '|' + use.strength, hit = stills.get(d.img);
  if (hit?.key === key) return hit.out;
  const g = gradeWith(d, t, use.strength);
  const c = new OffscreenCanvas(g.w, g.h);
  c.getContext('2d')!.drawImage(g.img, 0, 0, g.w, g.h, 0, 0, g.w, g.h);
  const out = { img: c, w: g.w, h: g.h };
  stills.set(d.img, { key, out });
  return out;
}
