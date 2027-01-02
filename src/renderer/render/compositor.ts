import { Span, transitionSpans } from '../model/transition';
import { boardLayout } from './board';
import { fillPicture } from './fills';
import { mediaUrl } from '../lib/util';
import { personMask } from '../lib/segment';
import { AnimProp, Clip, FilterSettings, Project, TextStyle, Track } from '../model/types';
import { FILTER_PRESETS } from '../model/defaults';
import { defOf, innerView } from '../model/compound';
import { drawTextAtOrigin, isRich, LETTER_INS, loopMods, measureText } from './textArt';
import { withLut } from './lut';
import { applyEffect2, effectShape } from './effects2';
import { clamp, easeInOut, easeOut, easeOutBack, lerp } from '../lib/util';

export interface Drawable {
  img: CanvasImageSource;
  w: number;
  h: number;
  /** already in the colours of its clip's LUT */
  graded?: boolean;
}

export interface SourceProvider {
  /** image for a media or image-sticker clip at timeline time t (may be past the clip end during transitions) */
  visual(clip: Clip, t: number): Drawable | null;
  /** a still image by URL (used for picture backgrounds) */
  image?(src: string): Drawable | null;
}

export interface Box {
  cx: number;
  cy: number;
  w: number;
  h: number;
  rotation: number;
}

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

interface Mods {
  alpha: number;
  dx: number; // fraction of canvas width
  dy: number;
  scale: number;
  rotation: number;
  blur: number; // px at 1080
  chars: number; // 0..1 typewriter
  enter?: { type: string; q: number }; // letters coming in one by one
  clipPath?: (ctx: Ctx, W: number, H: number) => void;
}
const noMods = (): Mods => ({ alpha: 1, dx: 0, dy: 0, scale: 1, rotation: 0, blur: 0, chars: 1 });

// ---------- keyframes ----------
export function propValue(clip: Clip, prop: AnimProp, lt: number): number {
  const kfs = clip.keyframes[prop];
  const base = clip.transform[prop];
  if (!kfs || kfs.length === 0) return base;
  if (lt <= kfs[0].t) return kfs[0].v;
  const last = kfs[kfs.length - 1];
  if (lt >= last.t) return last.v;
  for (let i = 0; i < kfs.length - 1; i++) {
    const a = kfs[i], b = kfs[i + 1];
    if (lt >= a.t && lt <= b.t) {
      const k = b.t === a.t ? 1 : (lt - a.t) / (b.t - a.t);
      return lerp(a.v, b.v, easeInOut(k));
    }
  }
  return base;
}

// ---------- filters ----------
export function resolveFilter(f: FilterSettings) {
  const p = f.preset ? FILTER_PRESETS.find((x) => x.id === f.preset) : undefined;
  const k = p ? f.intensity : 0;
  const pv = p?.values ?? {};
  return {
    brightness: f.brightness + (pv.brightness ?? 0) * k,
    contrast: f.contrast + (pv.contrast ?? 0) * k,
    saturation: f.saturation + (pv.saturation ?? 0) * k,
    temperature: clamp(f.temperature + (pv.temperature ?? 0) * k, -1, 1),
    hue: f.hue + (pv.hue ?? 0) * k,
    blur: f.blur,
    vignette: clamp(f.vignette + (pv.vignette ?? 0) * k, 0, 1),
    sepia: (pv.sepia ?? 0) * k,
    grayscale: (pv.grayscale ?? 0) * k,
  };
}

export function cssFilter(f: ReturnType<typeof resolveFilter>, extraBlurPx: number) {
  const parts: string[] = [];
  if (f.brightness) parts.push(`brightness(${(1 + f.brightness).toFixed(3)})`);
  if (f.contrast) parts.push(`contrast(${(1 + f.contrast).toFixed(3)})`);
  if (f.saturation) parts.push(`saturate(${(1 + f.saturation).toFixed(3)})`);
  if (f.hue) parts.push(`hue-rotate(${f.hue.toFixed(1)}deg)`);
  if (f.sepia) parts.push(`sepia(${f.sepia.toFixed(3)})`);
  if (f.grayscale) parts.push(`grayscale(${f.grayscale.toFixed(3)})`);
  const blur = f.blur * 30 + extraBlurPx;
  if (blur > 0.05) parts.push(`blur(${blur.toFixed(2)}px)`);
  return parts.length ? parts.join(' ') : 'none';
}

// ---------- scratch canvases ----------
const scratch: Record<string, OffscreenCanvas> = {};
function getScratch(name: string, W: number, H: number) {
  let c = scratch[name];
  if (!c || c.width !== W || c.height !== H) {
    c = new OffscreenCanvas(W, H);
    scratch[name] = c;
  }
  const ctx = c.getContext('2d')!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.filter = 'none';
  ctx.clearRect(0, 0, W, H);
  return { c, ctx };
}

let noiseCanvas: OffscreenCanvas | null = null;
function noise() {
  if (noiseCanvas) return noiseCanvas;
  noiseCanvas = new OffscreenCanvas(256, 256);
  const ctx = noiseCanvas.getContext('2d')!;
  const img = ctx.createImageData(256, 256);
  let seed = 1234567;
  for (let i = 0; i < img.data.length; i += 4) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    const v = seed & 255;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return noiseCanvas;
}

// ---------- animations ----------
function applyAnim(m: Mods, type: string, q: number, entering: boolean) {
  // q: 0 = fully hidden side, 1 = fully visible
  const e = easeOut(q);
  const away = 1 - e;
  switch (type) {
    case 'fade': m.alpha *= q; break;
    case 'zoom-in': m.scale *= entering ? lerp(0.5, 1, e) : lerp(1.6, 1, e); m.alpha *= q; break;
    case 'zoom-out': m.scale *= entering ? lerp(1.6, 1, e) : lerp(0.5, 1, e); m.alpha *= q; break;
    case 'pop': m.scale *= Math.max(0.001, easeOutBack(q)); m.alpha *= Math.min(1, q * 2); break;
    case 'slide-left': m.dx += (entering ? 1 : -1) * away * 0.6; m.alpha *= q; break;
    case 'slide-right': m.dx += (entering ? -1 : 1) * away * 0.6; m.alpha *= q; break;
    case 'slide-up': m.dy += (entering ? 1 : -1) * away * 0.5; m.alpha *= q; break;
    case 'slide-down': m.dy += (entering ? -1 : 1) * away * 0.5; m.alpha *= q; break;
    case 'spin': m.rotation += away * (entering ? -180 : 180); m.scale *= Math.max(0.001, e); m.alpha *= q; break;
    // un-blur without fading through black; a slight zoom hides the soft edges blur creates
    case 'blur': m.blur += away * 40; m.scale *= 1 + away * 0.06; break;
    case 'typewriter': m.chars = q; break;
    default: if (LETTER_INS.includes(type)) m.enter = { type, q };
  }
}

function clipMods(clip: Clip, lt: number): Mods {
  const m = noMods();
  if (clip.animIn && clip.animIn.duration > 0 && lt < clip.animIn.duration) {
    applyAnim(m, clip.animIn.type, clamp(lt / clip.animIn.duration, 0, 1), true);
  }
  if (clip.animOut && clip.animOut.duration > 0 && lt > clip.duration - clip.animOut.duration) {
    applyAnim(m, clip.animOut.type, clamp((clip.duration - lt) / clip.animOut.duration, 0, 1), false);
  }
  return m;
}

function combine(a: Mods, b: Partial<Mods>): Mods {
  return {
    alpha: a.alpha * (b.alpha ?? 1),
    dx: a.dx + (b.dx ?? 0),
    dy: a.dy + (b.dy ?? 0),
    scale: a.scale * (b.scale ?? 1),
    rotation: a.rotation + (b.rotation ?? 0),
    blur: a.blur + (b.blur ?? 0),
    chars: Math.min(a.chars, b.chars ?? 1),
    enter: a.enter ?? b.enter,
    clipPath: b.clipPath ?? a.clipPath,
  };
}

// ---------- text ----------
export function textFontSize(style: TextStyle, W: number, H: number) {
  return style.size * (Math.min(W, H) / 1080);
}

// ---------- one clip ----------
function contentSize(ctx: Ctx, clip: Clip, W: number, H: number, d: Drawable | null) {
  if (clip.board) {
    const l = boardLayout(ctx, clip.board, W, H);
    return { w: l.w, h: l.h };
  }
  if (clip.text) {
    const px = textFontSize(clip.text, W, H);
    const m = measureText(ctx, clip.text, px);
    return { w: m.w + px * 0.6, h: m.h + px * 0.36 };
  }
  if (clip.sticker) {
    const base = Math.min(W, H) * 0.28;
    if (clip.sticker.kind === 'emoji' || !d) return { w: base, h: base };
    const k = base / Math.max(d.w, d.h);
    return { w: d.w * k, h: d.h * k };
  }
  if (!d) return { w: W, h: H };
  const cw = d.w * (1 - clip.crop.l - clip.crop.r);
  const ch = d.h * (1 - clip.crop.t - clip.crop.b);
  const k = clip.fit === 'fill' ? Math.max(W / cw, H / ch) : Math.min(W / cw, H / ch);
  return { w: cw * k, h: ch * k };
}

function drawClip(
  ctx: Ctx,
  clip: Clip,
  t: number,
  W: number,
  H: number,
  provider: SourceProvider,
  extra: Partial<Mods>,
  boxes?: Map<string, Box>,
) {
  const lt = t - clip.start;
  const m = combine(clipMods(clip, Math.min(lt, clip.duration)), extra);
  if (m.alpha <= 0.001) return;
  const d = clip.compound ? compoundPicture(clip, t, W, H, provider) : clip.fill ? fillPicture(clip.fill, W, H) : clip.text || clip.board || clip.sticker?.kind === 'emoji' ? null : provider.visual(clip, t);
  if (!clip.text && !clip.board && !clip.sticker && !d) return;
  if (clip.sticker && clip.sticker.kind !== 'emoji' && !d) return;

  let x = propValue(clip, 'x', lt) * W + m.dx * W;
  let y = propValue(clip, 'y', lt) * H + m.dy * H;
  let scale = propValue(clip, 'scale', lt) * m.scale;
  let rot = propValue(clip, 'rotation', lt) + m.rotation;
  // repeating movement: drawn only, so the selection frame and its handles stay still
  const lp = loopMods(clip.text ? clip.text.motion : clip.loop, lt);
  const alpha = clamp(propValue(clip, 'opacity', lt), 0, 1) * m.alpha * lp.alpha;
  const size = contentSize(ctx, clip, W, H, d);
  boxes?.set(clip.id, { cx: x, cy: y, w: size.w * scale, h: size.h * scale, rotation: rot });
  x += lp.dx * Math.min(W, H);
  y += lp.dy * Math.min(W, H);
  scale *= lp.scale;
  rot += lp.rotation;

  const rf = resolveFilter(clip.filter);
  const blend = clip.blend && clip.blend !== 'source-over' ? (clip.blend as GlobalCompositeOperation) : null;
  const cut = clip.cutout && clip.mediaId && d ? clip.cutout : null;
  const needsLayer = (!clip.text && !clip.board && (Math.abs(rf.temperature) > 0.01 || rf.vignette > 0.01)) || !!clip.mask || !!blend || !!cut
    // several passes would show through each other while fading
    || (!!clip.text && isRich(clip.text) && alpha < 0.999);
  const blurPx = (m.blur * Math.min(W, H)) / 1080;

  let target: Ctx = ctx;
  let layer: ReturnType<typeof getScratch> | null = null;
  if (needsLayer) {
    layer = getScratch('layer', W, H);
    target = layer.ctx;
  }
  target.save();
  if (m.clipPath) {
    m.clipPath(target, W, H);
    target.clip();
  }
  target.translate(x, y);
  target.rotate((rot * Math.PI) / 180);
  target.scale(scale * lp.sx * (clip.flipH ? -1 : 1), scale * (clip.flipV ? -1 : 1));
  if (!layer) target.globalAlpha = alpha;

  if (clip.board) {
    if (blurPx > 0.05) target.filter = `blur(${blurPx.toFixed(2)}px)`;
    boardLayout(target, clip.board, W, H).draw(target, lt);
  } else if (clip.text) {
    if (blurPx > 0.05) target.filter = `blur(${blurPx.toFixed(2)}px)`;
    drawTextAtOrigin(target, clip.text, textFontSize(clip.text, W, H), { chars: m.chars, lt: Math.max(0, lt), enter: m.enter });
  } else if (clip.sticker?.kind === 'emoji') {
    const px = size.h * 0.85;
    target.font = `${px}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
    target.textAlign = 'center';
    target.textBaseline = 'middle';
    if (blurPx > 0.05) target.filter = `blur(${blurPx.toFixed(2)}px)`;
    target.fillText(clip.sticker.value, 0, px * 0.05);
  } else if (d) {
    target.filter = cssFilter(rf, blurPx);
    // the key colour is looked for in the camera's own colours, so the LUT comes after it
    const keyed = clip.chroma ? chromaKey(d, clip.chroma, clip.crop) : null;
    if (keyed) {
      const src = withLut(keyed, clip.filter.lut);
      target.drawImage(src.img, 0, 0, src.w, src.h, -size.w / 2, -size.h / 2, size.w, size.h);
    } else {
      const pic = withLut(d, clip.filter.lut);
      const sx = pic.w * clip.crop.l, sy = pic.h * clip.crop.t;
      const sw = pic.w * (1 - clip.crop.l - clip.crop.r), sh = pic.h * (1 - clip.crop.t - clip.crop.b);
      target.drawImage(pic.img, sx, sy, sw, sh, -size.w / 2, -size.h / 2, size.w, size.h);
    }
  }
  target.restore();

  let cutMask: OffscreenCanvas | null = null;
  if (layer && cut && d) {
    // person cut-out: keep only what the segmentation model marks as a person
    const sx = d.w * clip.crop.l, sy = d.h * clip.crop.t;
    const sw = d.w * (1 - clip.crop.l - clip.crop.r), sh = d.h * (1 - clip.crop.t - clip.crop.b);
    const vt = (d.img as HTMLVideoElement).currentTime;
    const key = (typeof vt === 'number' ? 'v' + vt.toFixed(3) : 't' + t.toFixed(3)) + `|${sw}x${sh}`;
    cutMask = personMask(clip.id, key, d.img, sx, sy, sw, sh, true);
    if (cutMask) {
      const lc = layer.ctx;
      lc.save();
      lc.globalCompositeOperation = 'destination-in';
      lc.imageSmoothingQuality = 'high';
      if (m.clipPath) { m.clipPath(lc, W, H); lc.clip(); }
      lc.translate(x, y);
      lc.rotate((rot * Math.PI) / 180);
      lc.scale(scale * (clip.flipH ? -1 : 1), scale * (clip.flipV ? -1 : 1));
      lc.filter = `blur(${Math.max(0.6, Math.min(size.w, size.h) / 400).toFixed(2)}px)`;
      lc.drawImage(cutMask, -size.w / 2, -size.h / 2, size.w, size.h);
      lc.restore();
    }
  }

  if (layer && clip.mask) {
    // keep (or cut out) a shape in the clip's own space, with a soft edge
    const mk = clip.mask;
    const lc = layer.ctx;
    lc.save();
    lc.globalCompositeOperation = mk.invert ? 'destination-out' : 'destination-in';
    lc.translate(x, y);
    lc.rotate((rot * Math.PI) / 180);
    lc.scale(scale, scale);
    const fpx = mk.feather * Math.min(size.w, size.h) * 0.12 * scale;
    if (fpx > 0.3) lc.filter = `blur(${fpx.toFixed(1)}px)`;
    lc.translate(mk.x * size.w, mk.y * size.h);
    lc.rotate((mk.rotation * Math.PI) / 180);
    lc.fillStyle = '#000';
    const big = (size.w + size.h) * 4;
    lc.beginPath();
    if (mk.type === 'circle') lc.ellipse(0, 0, Math.max(0.5, (mk.w * size.w) / 2), Math.max(0.5, (mk.h * size.h) / 2), 0, 0, Math.PI * 2);
    else if (mk.type === 'rect') {
      const w = mk.w * size.w, h = mk.h * size.h;
      lc.roundRect(-w / 2, -h / 2, w, h, (Math.min(w, h) / 2) * clamp(mk.round, 0, 1));
    } else if (mk.type === 'linear') lc.rect(-big, 0, big * 2, big);
    else lc.rect(-big, (-mk.h * size.h) / 2, big * 2, mk.h * size.h);
    lc.fill();
    lc.restore();
  }

  if (layer) {
    const lc = layer.ctx;
    lc.save();
    lc.globalCompositeOperation = 'source-atop';
    if (Math.abs(rf.temperature) > 0.01) {
      // white balance by scaling the colour channels (multiply keeps contrast; a plain colour wash made the picture murky)
      const a = Math.min(1, Math.abs(rf.temperature));
      const keep = (k: number) => Math.round(255 * (1 - k * a));
      const tint = getScratch('tint', W, H);
      tint.ctx.drawImage(layer.c, 0, 0);
      tint.ctx.globalCompositeOperation = 'multiply';
      tint.ctx.fillStyle = rf.temperature > 0 ? `rgb(255,${keep(0.1)},${keep(0.32)})` : `rgb(${keep(0.32)},${keep(0.1)},255)`;
      tint.ctx.fillRect(0, 0, W, H);
      tint.ctx.globalCompositeOperation = 'destination-in'; // keep the clip's own transparency
      tint.ctx.drawImage(layer.c, 0, 0);
      lc.globalCompositeOperation = 'copy';
      lc.drawImage(tint.c, 0, 0);
      lc.globalCompositeOperation = 'source-atop';
    }
    if (rf.vignette > 0.01) {
      lc.globalAlpha = 1;
      const g = lc.createRadialGradient(x, y, Math.min(W, H) * 0.25, x, y, Math.hypot(W, H) * 0.6);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(1, `rgba(0,0,0,${(rf.vignette * 0.85).toFixed(3)})`);
      lc.fillStyle = g;
      lc.fillRect(0, 0, W, H);
    }
    lc.restore();
    if (cut && cut.mode === 'blur' && cutMask && d) {
      // portrait mode: the whole frame blurred underneath, the sharp person on top
      ctx.save();
      if (m.clipPath) { m.clipPath(ctx, W, H); ctx.clip(); }
      ctx.globalAlpha = alpha;
      ctx.translate(x, y);
      ctx.rotate((rot * Math.PI) / 180);
      ctx.scale(scale * (clip.flipH ? -1 : 1), scale * (clip.flipV ? -1 : 1));
      ctx.filter = cssFilter(rf, blurPx + (cut.blur * Math.min(W, H)) / 1080 * 30);
      const pic = withLut(d, clip.filter.lut);
      const sx = pic.w * clip.crop.l, sy = pic.h * clip.crop.t;
      const sw = pic.w * (1 - clip.crop.l - clip.crop.r), sh = pic.h * (1 - clip.crop.t - clip.crop.b);
      // keep the blur inside the clip's frame and draw it a bit larger so the edges don't fade out
      ctx.beginPath();
      ctx.rect(-size.w / 2, -size.h / 2, size.w, size.h);
      ctx.clip();
      const k = 1.08;
      ctx.drawImage(pic.img, sx, sy, sw, sh, (-size.w * k) / 2, (-size.h * k) / 2, size.w * k, size.h * k);
      ctx.restore();
    }
    ctx.save();
    ctx.globalAlpha = alpha;
    if (blend) ctx.globalCompositeOperation = blend;
    ctx.drawImage(layer.c, 0, 0);
    ctx.restore();
  }
}

// ---------- chroma key ----------
const hexRgb = (h: string) => {
  const n = parseInt(h.replace('#', '').padEnd(6, '0').slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
/** removes the key colour from a (cropped) source image; returns a canvas with transparency */
function chromaKey(d: Drawable, ck: NonNullable<Clip['chroma']>, crop: Clip['crop']): Drawable | null {
  const sx = d.w * crop.l, sy = d.h * crop.t;
  const sw = d.w * (1 - crop.l - crop.r), sh = d.h * (1 - crop.t - crop.b);
  const k = Math.min(1, 1280 / Math.max(sw, sh));
  const w = Math.max(1, Math.round(sw * k)), h = Math.max(1, Math.round(sh * k));
  const sc = getScratch('chroma', w, h);
  const c = sc.ctx as OffscreenCanvasRenderingContext2D;
  c.drawImage(d.img, sx, sy, sw, sh, 0, 0, w, h);
  const img = c.getImageData(0, 0, w, h);
  const px = img.data;
  let [kr, kg, kb] = hexRgb(ck.color);
  if (ck.auto) {
    // find the actual screen colour: average of the clearly green (or blue) pixels in the frame
    let sr = 0, sg = 0, sb = 0, n = 0;
    const blue = ck.auto === 'blue';
    for (let i = 0; i < px.length; i += 4 * 7) {
      const r = px[i], g = px[i + 1], b = px[i + 2];
      const key = blue ? b : g, o1 = blue ? r : r, o2 = blue ? g : b;
      if (key > 50 && key > o1 * 1.25 + 10 && key > o2 * 1.25 + 10) { sr += r; sg += g; sb += b; n++; }
    }
    if (n > 30) { kr = sr / n; kg = sg / n; kb = sb / n; }
  }
  // compare colours in the chroma plane (ignores brightness, so shadows on the screen are removed too)
  const kcb = -0.169 * kr - 0.331 * kg + 0.5 * kb, kcr = 0.5 * kr - 0.419 * kg - 0.081 * kb;
  const lo = 8 + ck.similarity * 120, hi = lo + 4 + ck.smooth * 90;
  const greenish = kg >= kr && kg >= kb, bluish = kb > kr && kb > kg;
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i], g = px[i + 1], b = px[i + 2];
    const cb = -0.169 * r - 0.331 * g + 0.5 * b, cr = 0.5 * r - 0.419 * g - 0.081 * b;
    const dist = Math.hypot(cb - kcb, cr - kcr);
    if (dist >= hi) continue;
    const a = dist <= lo ? 0 : (dist - lo) / (hi - lo);
    px[i + 3] = px[i + 3] * a;
    // spill suppression: remove the green/blue tint left on edges
    if (greenish && g > Math.max(r, b)) px[i + 1] = Math.max(r, b) + (g - Math.max(r, b)) * a * 0.3;
    else if (bluish && b > Math.max(r, g)) px[i + 2] = Math.max(r, g) + (b - Math.max(r, g)) * a * 0.3;
  }
  c.putImageData(img, 0, 0);
  return { img: sc.c, w, h };
}

// ---------- transitions ----------
type Dir = 'left' | 'right' | 'up' | 'down';
const DIR_VEC: Record<Dir, [number, number]> = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };
/** default direction of the older transition ids */
export function transitionDefaultDir(type: string): Dir {
  if (type === 'slide-up') return 'up';
  if (type === 'wipe-right') return 'right';
  return 'left';
}

function drawTransition(
  ctx: Ctx, span: Span, t: number, W: number, H: number, provider: SourceProvider, boxes?: Map<string, Box>,
) {
  const { prev: a, clip: b } = span;
  const spec = b.transition!;
  const raw = clamp((t - span.from) / (span.to - span.from), 0, 1);
  const p = spec.ease === 'linear' ? raw : spec.ease === 'in' ? raw * raw * raw : spec.ease === 'out' ? 1 - (1 - raw) ** 3 : easeInOut(raw);
  const fill = spec.fill ?? 'prev';
  const dir = (spec.dir ?? transitionDefaultDir(spec.type)) as Dir;
  const [vx, vy] = DIR_VEC[dir] ?? DIR_VEC.left;
  const soft = clamp(spec.soft ?? 0, 0, 1);
  const B = (mods: Partial<Mods>) => drawClip(ctx, b, t, W, H, provider, mods, boxes);
  /** the outgoing side: the previous clip, or a plain colour / blurred copy chosen in the inspector */
  const A = (mods: Partial<Mods>) => {
    if (fill === 'black' || fill === 'white' || fill === 'color') {
      ctx.save();
      ctx.fillStyle = fill === 'color' ? spec.color ?? '#000' : fill === 'black' ? '#000' : '#fff';
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    } else if (fill === 'blur') {
      drawClip(ctx, a, t, W, H, provider, { ...mods, blur: (mods.blur ?? 0) + 45 });
    } else {
      drawClip(ctx, a, t, W, H, provider, mods);
    }
  };
  /** draws B through a soft-edged mask (mask paints opaque where B shows) */
  const maskedB = (mask: (c: OffscreenCanvasRenderingContext2D) => void) => {
    const sc = getScratch('tr-b', W, H);
    drawClip(sc.ctx, b, t, W, H, provider, {}, boxes);
    sc.ctx.globalCompositeOperation = 'destination-in';
    mask(sc.ctx);
    sc.ctx.globalCompositeOperation = 'source-over';
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(sc.c, 0, 0);
    ctx.restore();
  };
  switch (spec.type) {
    case 'dip-black':
    case 'dip-white': {
      if (p < 0.5) A({}); else B({});
      ctx.save();
      ctx.globalAlpha = 1 - Math.abs(p - 0.5) * 2;
      ctx.fillStyle = spec.color ?? (spec.type === 'dip-black' ? '#000' : '#fff');
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
      break;
    }
    case 'slide-left':
    case 'slide-up':
      A({ dx: vx * p, dy: vy * p });
      B({ dx: -vx * (1 - p), dy: -vy * (1 - p) });
      break;
    case 'cover-left':
      A({});
      B({ dx: -vx * (1 - p), dy: -vy * (1 - p) });
      break;
    case 'zoom-in': A({ scale: 1 + p * 0.6 }); B({ scale: lerp(0.8, 1, p), alpha: p }); break;
    case 'zoom-out': A({ scale: 1 + p * 0.1 }); B({ scale: lerp(1.4, 1, p), alpha: p }); break;
    case 'wipe-right': {
      A({});
      // edge travels in direction (vx,vy); soft edge = gradient band
      const horiz = vx !== 0;
      const len = horiz ? W : H;
      const band = soft * len * 0.35;
      const pos = p * (len + band); // leading edge position along the axis
      const forward = horiz ? vx > 0 : vy > 0;
      if (band < 1) {
        B({ clipPath: (c) => {
          c.beginPath();
          const e = p * len;
          if (horiz) c.rect(forward ? 0 : W - e, 0, e, H); else c.rect(0, forward ? 0 : H - e, W, e);
        } });
      } else {
        maskedB((c) => {
          const s0 = forward ? pos - band : len - pos + band;
          const s1 = forward ? pos : len - pos;
          const g = horiz ? c.createLinearGradient(s0, 0, s1, 0) : c.createLinearGradient(0, s0, 0, s1);
          g.addColorStop(0, '#000');
          g.addColorStop(1, 'rgba(0,0,0,0)');
          c.fillStyle = g;
          c.fillRect(0, 0, W, H);
        });
      }
      break;
    }
    case 'circle': {
      A({});
      const R = Math.hypot(W, H) * 0.5;
      const band = soft * R * 0.5;
      const r = p * (R + band);
      if (band < 1) {
        B({ clipPath: (c) => { c.beginPath(); c.arc(W / 2, H / 2, r + 0.5, 0, Math.PI * 2); } });
      } else {
        maskedB((c) => {
          const g = c.createRadialGradient(W / 2, H / 2, Math.max(0, r - band), W / 2, H / 2, Math.max(0.5, r));
          g.addColorStop(0, '#000');
          g.addColorStop(1, 'rgba(0,0,0,0)');
          c.fillStyle = g;
          c.fillRect(0, 0, W, H);
        });
      }
      break;
    }
    case 'heart':
    case 'star':
    case 'diamond': {
      A({});
      const R = Math.hypot(W, H) * (spec.type === 'diamond' ? 0.75 : 1.35) * p;
      B({ clipPath: (c) => effectShape(c, spec.type, W / 2, H / 2 + (spec.type === 'heart' ? R * 0.12 : 0), Math.max(0.5, R)) });
      break;
    }
    case 'clock':
      A({});
      B({ clipPath: (c) => { c.beginPath(); c.moveTo(W / 2, H / 2); c.arc(W / 2, H / 2, Math.hypot(W, H), -Math.PI / 2, -Math.PI / 2 + Math.max(0.0001, p) * Math.PI * 2); c.closePath(); } });
      break;
    case 'blinds': {
      A({});
      const horiz = vx !== 0, n = 8, step = (horiz ? W : H) / n;
      B({ clipPath: (c) => { c.beginPath(); for (let i = 0; i < n; i++) if (horiz) c.rect(i * step, 0, step * p + 0.5, H); else c.rect(0, i * step, W, step * p + 0.5); } });
      break;
    }
    case 'doors':
      A({});
      B({ clipPath: (c) => { c.beginPath(); if (vx !== 0) c.rect((W / 2) * (1 - p), 0, W * p, H); else c.rect(0, (H / 2) * (1 - p), W, H * p); } });
      break;
    case 'zoom-through': {
      // fast push into the old picture, landing in the new one
      const q = p < 0.5 ? p * 2 : (1 - p) * 2;
      if (p < 0.5) A({ scale: 1 + q * q * 1.8, blur: q * 26 }); else B({ scale: 1 + q * q * 0.7, blur: q * 26 });
      break;
    }
    case 'glitch': {
      const k = Math.floor(p * 14);
      if ((p < 0.5) !== (k % 5 === 2)) A({}); else B({});
      if (k % 2 === 0) applyEffect2(ctx, 'glitch', 1, k / 14 + 0.05, 1, W, H, () => { const sc = getScratch('fx', W, H); sc.ctx.drawImage(ctx.canvas as OffscreenCanvas, 0, 0); return sc.c; }, noise);
      break;
    }
    case 'blur': A({ blur: p * 40, scale: 1 + p * 0.06 }); B({ blur: (1 - p) * 40, scale: 1 + (1 - p) * 0.06, alpha: p }); break;
    case 'spin': A({ rotation: p * 120, scale: 1 - p * 0.5, alpha: 1 - p }); B({ rotation: (p - 1) * 120, scale: lerp(0.5, 1, p), alpha: p }); break;
    case 'fade':
    default:
      A({});
      B({ alpha: p });
  }
}

/** the clip shown on a track at time t; while a transition runs, the incoming clip plus the previous one */
export function activeOnTrack(track: Track, t: number, fps: number): { clip: Clip | null; prev: Clip | null; span: Span | null } {
  const span = transitionSpans(track, fps).find((s) => t >= s.from && t < s.to);
  if (span) return { clip: span.clip, prev: span.prev, span };
  const clip = track.clips.find((c) => !c.disabled && !c.effect && t >= c.start && t < c.start + c.duration) ?? null;
  return { clip, prev: null, span: null };
}
/** the clip whose place on the timeline is at t */
function shownOnTrack(track: Track, t: number, fps: number) {
  const { clip, prev } = activeOnTrack(track, t, fps);
  return prev && clip && t < clip.start ? prev : clip;
}

// ---------- effects ----------
function applyEffect(ctx: Ctx, clip: Clip, t: number, W: number, H: number) {
  const fx = clip.effect!;
  const s = fx.strength;
  const lt = t - clip.start;
  const canvas = ctx.canvas as OffscreenCanvas | HTMLCanvasElement;
  const snap = () => {
    const sc = getScratch('fx', W, H);
    sc.ctx.drawImage(canvas, 0, 0);
    return sc.c;
  };
  const redraw = (fn: () => void) => {
    const copy = snap();
    ctx.save();
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    fn();
    ctx.drawImage(copy, 0, 0);
    ctx.restore();
  };
  const prog = Math.min(1, Math.max(0, lt / Math.max(0.01, clip.duration)));
  const ease = prog * prog * (3 - 2 * prog);
  const rnd = (i: number) => { const x = Math.sin(i * 12.9898 + 78.233) * 43758.5453; return x - Math.floor(x); };
  if (applyEffect2(ctx, fx.type, s, lt, clip.duration, W, H, snap, noise)) return;
  switch (fx.type) {
    case 'zoom-in':
    case 'zoom-out': {
      const k = 1 + 0.3 * s * (fx.type === 'zoom-in' ? ease : 1 - ease);
      redraw(() => { ctx.translate(W / 2, H / 2); ctx.scale(k, k); ctx.translate(-W / 2, -H / 2); });
      break;
    }
    case 'to-mono':
    case 'from-mono':
    case 'fade-black': {
      const copy = snap();
      const amt = (fx.type === 'from-mono' ? 1 - ease : ease) * s;
      ctx.save();
      ctx.filter = fx.type === 'fade-black' ? `brightness(${(1 - amt).toFixed(3)})` : `grayscale(${amt.toFixed(3)})`;
      ctx.drawImage(copy, 0, 0);
      ctx.restore();
      break;
    }
    case 'rain': {
      // overcast look: a little darker, cooler and hazier
      ctx.save();
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = `rgba(120,135,160,${(0.45 * s).toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'screen';
      ctx.fillStyle = `rgba(70,80,95,${(0.35 * s).toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
      // three depths of falling streaks: far ones small, faint and slow; near ones long, soft and fast
      const u = Math.min(W, H) / 1080;
      const wind = 0.18;
      const layers = [
        { n: 420, len: 0.035, speed: 1.1, width: 1.0, alpha: 0.22, blur: 0 },
        { n: 200, len: 0.07, speed: 1.8, width: 1.6, alpha: 0.3, blur: 0 },
        { n: 60, len: 0.16, speed: 3.0, width: 3.2, alpha: 0.22, blur: 2.5 },
      ];
      layers.forEach((L, li) => {
        ctx.save();
        if (L.blur) ctx.filter = `blur(${(L.blur * u).toFixed(1)}px)`;
        ctx.strokeStyle = `rgba(215,225,240,${(L.alpha * Math.min(1, 0.4 + s)).toFixed(3)})`;
        ctx.lineWidth = L.width * u;
        ctx.lineCap = 'round';
        ctx.beginPath();
        const n = Math.round(L.n * s);
        const len = H * L.len;
        for (let i = 0; i < n; i++) {
          const seed = i * 3.17 + li * 101;
          const sp = L.speed * (0.85 + rnd(seed) * 0.3);
          const yy = ((rnd(seed + 0.5) + lt * sp) % 1) * (H + len) - len;
          const xx = rnd(seed + 0.25) * (W + H * wind) - H * wind + yy * wind;
          ctx.moveTo(xx, yy);
          ctx.lineTo(xx + len * wind, yy + len);
        }
        ctx.stroke();
        ctx.restore();
      });
      // splashes where drops hit the bottom part of the frame
      ctx.save();
      ctx.strokeStyle = `rgba(220,230,245,${(0.35 * s).toFixed(3)})`;
      ctx.lineWidth = 1.2 * u;
      const fr = Math.floor(lt * 24);
      for (let i = 0; i < Math.round(26 * s); i++) {
        const age = ((lt * 24 + rnd(i * 7.7) * 6) % 6) / 6;
        const sx = rnd(i * 3.3 + Math.floor((lt * 24 + rnd(i * 7.7) * 6) / 6)) * W;
        const sy = H * (0.78 + rnd(i * 5.1 + fr * 0) * 0.2);
        const r = (4 + age * 14) * u;
        ctx.globalAlpha = 1 - age;
        ctx.beginPath();
        ctx.ellipse(sx, sy, r, r * 0.3, 0, Math.PI, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
      break;
    }
    case 'snow': {
      ctx.save();
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      const n = Math.round(260 * s), u = Math.min(W, H) / 1080;
      for (let i = 0; i < n; i++) {
        const r = (3 + rnd(i) * 7) * u;
        const sp = 0.08 + rnd(i + 0.3) * 0.12;
        const y = ((rnd(i + 0.6) + lt * sp) % 1.05) * H * 1.05 - r;
        const x = rnd(i + 0.9) * W + Math.sin(lt * (0.8 + rnd(i)) + i) * 20 * u;
        ctx.globalAlpha = 0.5 + rnd(i + 0.1) * 0.5;
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
      break;
    }
    case 'light-leak': {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const cx = W * (0.15 + 0.7 * (0.5 + 0.5 * Math.sin(lt * 0.7))), cy = H * (0.3 + 0.3 * Math.sin(lt * 0.45 + 1));
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(W, H) * 0.6);
      g.addColorStop(0, `rgba(255,170,60,${(0.75 * s).toFixed(3)})`);
      g.addColorStop(0.45, `rgba(255,70,90,${(0.35 * s).toFixed(3)})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
      break;
    }
    case 'dreamy': {
      const copy = snap();
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = 0.55 * s;
      ctx.filter = `blur(${((Math.min(W, H) / 1080) * 18).toFixed(1)}px) brightness(1.1)`;
      ctx.drawImage(copy, 0, 0);
      ctx.restore();
      break;
    }
    case 'shake': {
      const a = Math.min(W, H) * 0.02 * s;
      redraw(() => ctx.translate(Math.sin(lt * 53) * a, Math.cos(lt * 41) * a));
      break;
    }
    case 'zoom-pulse': {
      const k = 1 + 0.12 * s * Math.exp(-((lt % 0.5) * 10));
      redraw(() => { ctx.translate(W / 2, H / 2); ctx.scale(k, k); ctx.translate(-W / 2, -H / 2); });
      break;
    }
    case 'heartbeat': {
      // "두근-두근": two beats per cycle, each leaving an expanding, fading afterimage
      const period = 0.95;
      const ph = lt % period;
      const pulse = (x: number) => (x < 0 ? 0 : x < 0.06 ? x / 0.06 : Math.exp(-(x - 0.06) * 9));
      const b1 = pulse(ph), b2 = 0.8 * pulse(ph - 0.26);
      const beat = Math.max(b1, b2);
      const copy = snap();
      const k = 1 + 0.09 * s * beat;
      ctx.save();
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, H);
      ctx.translate(W / 2, H / 2); ctx.scale(k, k); ctx.translate(-W / 2, -H / 2);
      ctx.drawImage(copy, 0, 0);
      ctx.restore();
      // afterimages: each beat spawns an echo that grows outward and fades
      for (const [start, amp] of [[0, 1], [0.26, 0.8]] as const) {
        const age = ph - start;
        if (age < 0 || age > 0.55) continue;
        for (let i = 0; i < 3; i++) {
          const a2 = age - i * 0.05;
          if (a2 < 0) continue;
          const ek = 1 + (0.08 + a2 * 0.6) * s;
          ctx.save();
          ctx.globalAlpha = amp * s * 0.5 * (1 - a2 / 0.55) * (1 - i * 0.28);
          ctx.globalCompositeOperation = 'screen';
          ctx.translate(W / 2, H / 2); ctx.scale(ek, ek); ctx.translate(-W / 2, -H / 2);
          ctx.drawImage(copy, 0, 0);
          ctx.restore();
        }
      }
      // red glow at the edges on each beat
      ctx.save();
      const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.hypot(W, H) * 0.55);
      g.addColorStop(0, 'rgba(255,0,60,0)');
      g.addColorStop(1, `rgba(255,20,70,${(0.45 * s * beat).toFixed(3)})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
      break;
    }
    case 'flash': {
      ctx.save();
      ctx.globalAlpha = s * Math.max(0, 1 - (lt % 0.6) / 0.25);
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
      break;
    }
    case 'rgb-split':
    case 'vhs': {
      const off = Math.min(W, H) * 0.012 * s * (fx.type === 'vhs' ? 0.6 + 0.4 * Math.sin(lt * 9) : 1);
      const copy = snap();
      const red = getScratch('fx-r', W, H);
      red.ctx.drawImage(copy, 0, 0);
      red.ctx.globalCompositeOperation = 'multiply';
      red.ctx.fillStyle = '#ff0000';
      red.ctx.fillRect(0, 0, W, H);
      const cyan = getScratch('fx-c', W, H);
      cyan.ctx.drawImage(copy, 0, 0);
      cyan.ctx.globalCompositeOperation = 'multiply';
      cyan.ctx.fillStyle = '#00ffff';
      cyan.ctx.fillRect(0, 0, W, H);
      ctx.save();
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(red.c, off, 0);
      ctx.drawImage(cyan.c, -off, 0);
      ctx.restore();
      if (fx.type === 'vhs') {
        ctx.save();
        ctx.globalAlpha = 0.12 * s;
        ctx.fillStyle = '#000';
        const step = Math.max(2, Math.round(H / 270));
        for (let yy = 0; yy < H; yy += step * 2) ctx.fillRect(0, yy, W, step);
        const band = ((lt * 0.35) % 1) * H;
        ctx.globalAlpha = 0.18 * s;
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, band, W, H * 0.04);
        ctx.restore();
      }
      break;
    }
    case 'grain': {
      // old film look: warm faded colour, flickering exposure, heavy grain, dust and scratches
      const frame = Math.floor(lt * 24);
      const rnd = (n: number) => { const x = Math.sin((frame + 1) * 12.9898 + n * 78.233) * 43758.5453; return x - Math.floor(x); };
      const copy = snap();
      ctx.save();
      ctx.filter = `sepia(${(0.45 * s).toFixed(2)}) contrast(${(1 + 0.1 * s).toFixed(2)}) brightness(${(1 + (rnd(1) - 0.5) * 0.14 * s).toFixed(3)})`;
      ctx.drawImage(copy, 0, 0);
      ctx.restore();
      const n = noise();
      ctx.save();
      ctx.globalAlpha = Math.min(1, 0.55 * s);
      ctx.globalCompositeOperation = 'overlay';
      const pat = ctx.createPattern(n, 'repeat')!;
      const scale = Math.max(1, Math.round(Math.min(W, H) / 540));
      ctx.scale(scale, scale);
      ctx.translate(-Math.floor(rnd(2) * 256), -Math.floor(rnd(3) * 256));
      ctx.fillStyle = pat;
      ctx.fillRect(0, 0, W / scale + 256, H / scale + 256);
      ctx.restore();
      const u = Math.min(W, H) / 1080;
      ctx.save();
      ctx.globalAlpha = 0.8 * s;
      // dust specks
      const dust = Math.round(6 * s);
      for (let i = 0; i < dust; i++) {
        ctx.fillStyle = rnd(10 + i) > 0.5 ? '#111' : '#eee';
        ctx.beginPath();
        ctx.ellipse(rnd(20 + i) * W, rnd(40 + i) * H, (1 + rnd(60 + i) * 4) * u, (1 + rnd(80 + i) * 2.5) * u, rnd(90 + i) * 3, 0, Math.PI * 2);
        ctx.fill();
      }
      // vertical scratches that drift
      const lines = 1 + Math.floor(rnd(5) * 2.5 * s);
      ctx.globalAlpha = 0.35 * s;
      ctx.strokeStyle = '#f4f0e6';
      ctx.lineWidth = Math.max(1, 1.5 * u);
      for (let i = 0; i < lines; i++) {
        const x = ((Math.sin(lt * 0.7 + i * 2.1) * 0.5 + 0.5) * 0.9 + 0.05) * W + (rnd(100 + i) - 0.5) * 6 * u;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x + (rnd(110 + i) - 0.5) * 10 * u, H);
        ctx.stroke();
      }
      ctx.restore();
      // soft dark edges
      ctx.save();
      const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.hypot(W, H) * 0.6);
      vg.addColorStop(0, 'rgba(0,0,0,0)');
      vg.addColorStop(1, `rgba(20,10,0,${(0.55 * s).toFixed(3)})`);
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
      break;
    }
    case 'letterbox': {
      // cinema bars that slide in and out; bars leave a 2.35:1 window on wide frames,
      // and cut deep enough on tall frames to cover more than the black fit bars
      const target = H - W / 2.35;
      const full = Math.min(H * 0.45, Math.max(H * 0.14, Math.min(H * 0.36, target / 2)) * clamp(s / 0.7, 0.2, 1.4));
      const tIn = clamp(lt / 0.45, 0, 1), tOut = clamp((clip.duration - lt) / 0.45, 0, 1);
      const bar = full * easeOut(Math.min(tIn, tOut));
      ctx.save();
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, bar);
      ctx.fillRect(0, H - bar, W, bar);
      ctx.restore();
      break;
    }
    case 'blur-bg': {
      const copy = snap();
      ctx.save();
      ctx.filter = `blur(${((Math.min(W, H) / 1080) * 18 * s).toFixed(1)}px)`;
      ctx.drawImage(copy, 0, 0);
      ctx.restore();
      break;
    }
    case 'mono-flash': {
      if (Math.floor(lt / 0.25) % 2 === 0) {
        const copy = snap();
        ctx.save();
        ctx.filter = `grayscale(${s}) contrast(1.3)`;
        ctx.drawImage(copy, 0, 0);
        ctx.restore();
      }
      break;
    }
  }
}

// ---------- compound clips ----------
// the project being rendered, so a compound clip can build its inner timeline (media list, fps…)
let renderingProject: Project | null = null;
const compoundCanvases = new Map<string, OffscreenCanvas>();
function compoundPicture(clip: Clip, t: number, W: number, H: number, provider: SourceProvider): Drawable | null {
  if (!renderingProject) return null;
  let cv = compoundCanvases.get(clip.id);
  if (!cv || cv.width !== W || cv.height !== H) {
    cv = new OffscreenCanvas(W, H);
    compoundCanvases.set(clip.id, cv);
    // keep only a few (each is a full frame)
    while (compoundCanvases.size > 6) compoundCanvases.delete(compoundCanvases.keys().next().value!);
  }
  const ctx = cv.getContext('2d')!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);
  const parent = renderingProject;
  const length = defOf(parent, clip)?.length ?? Infinity;
  // beyond its ends (in a transition) the inside plays on, or stays on its last picture
  const it = Math.min(length - 0.5 / parent.fps, clip.in + (t - clip.start) * clip.speed);
  renderFrame(ctx, innerView(parent, clip), Math.max(0, it), provider);
  renderingProject = parent;
  return { img: cv, w: W, h: H };
}

/** the picture for a blurred background: the clip's own video or photo, inside a compound clip the lowest one */
function backdropOf(p: Project, clip: Clip, t: number, provider: SourceProvider): Drawable | null {
  if (clip.disabled) return null;
  if (!clip.compound) { const d = clip.mediaId ? provider.visual(clip, t) : null; return d && withLut(d, clip.filter.lut); }
  const v = innerView(p, clip), it = clip.in + (t - clip.start) * clip.speed;
  for (const tr of v.tracks) {
    if (tr.kind === 'audio' || tr.hidden) continue;
    const c = shownOnTrack(tr, it, p.fps);
    const d = c && backdropOf(v, c, it, provider);
    if (d) return d;
  }
  return null;
}

// ---------- frame ----------
export function renderFrame(
  ctx: Ctx,
  project: Project,
  t: number,
  provider: SourceProvider,
  opts: { boxes?: Map<string, Box> } = {},
) {
  const W = ctx.canvas.width, H = ctx.canvas.height;
  renderingProject = project;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.filter = 'none';
  const bg = project.background;
  const bgBlur = bg === 'blur';
  if (bg.startsWith('grad:')) {
    const [c1, c2] = bg.slice(5).split(',');
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, c1 || '#000');
    g.addColorStop(1, c2 || c1 || '#000');
    ctx.fillStyle = g;
  } else ctx.fillStyle = bgBlur || bg.startsWith('media:') ? '#000' : bg;
  ctx.fillRect(0, 0, W, H);
  if (bg.startsWith('media:')) {
    const m = project.media.find((x) => x.id === bg.slice(6));
    const d = m && provider.image ? provider.image(mediaUrl(m.playPath)) : null;
    if (d) {
      const k = Math.max(W / d.w, H / d.h);
      ctx.drawImage(d.img, W / 2 - (d.w * k) / 2, H / 2 - (d.h * k) / 2, d.w * k, d.h * k);
    }
  }

  if (bgBlur) {
    const main = project.tracks.find((tr) => tr.kind === 'video' && !tr.hidden);
    const clip = main ? shownOnTrack(main, t, project.fps) : null;
    const d = clip ? backdropOf(project, clip, t, provider) : null;
    if (d) {
      const k = Math.max(W / d.w, H / d.h) * 1.1;
      ctx.filter = `blur(${((Math.min(W, H) / 1080) * 40).toFixed(1)}px) brightness(0.8)`;
      ctx.drawImage(d.img, 0, 0, d.w, d.h, W / 2 - (d.w * k) / 2, H / 2 - (d.h * k) / 2, d.w * k, d.h * k);
      ctx.filter = 'none';
    }
  }

  for (const track of project.tracks) {
    if (track.kind === 'audio' || track.hidden) continue;
    // any layer can hold any kind of visual clip (video, photo, text, sticker, effect)
    const { clip, span } = activeOnTrack(track, t, project.fps);
    if (clip) {
      if (span) drawTransition(ctx, span, t, W, H, provider, opts.boxes);
      else drawClip(ctx, clip, t, W, H, provider, {}, opts.boxes);
    }
    for (const c of track.clips) if (c.effect && !c.disabled && t >= c.start && t < c.start + c.duration) applyEffect(ctx, c, t, W, H);
  }
  ctx.restore();
}

/** clips that need a video/image source at time t (active clips + clips fading out in a transition) */
export function clipsNeedingSource(project: Project, t: number) {
  const out: Clip[] = [];
  for (const track of project.tracks) {
    if (track.kind === 'audio' || track.hidden) continue;
    const { clip, prev } = activeOnTrack(track, t, project.fps);
    if (clip && (clip.mediaId || (clip.sticker && clip.sticker.kind !== 'emoji'))) out.push(clip);
    if (prev && (prev.mediaId || (prev.sticker && prev.sticker.kind !== 'emoji'))) out.push(prev);
  }
  return out;
}

/** source time (seconds inside the media file) for a media clip at timeline time t */
export function sourceTime(clip: Clip, t: number, mediaDuration: number) {
  const lt = t - clip.start;
  const st = clip.in + lt * clip.speed;
  return clamp(st, 0, Math.max(0, mediaDuration - 0.04));
}
