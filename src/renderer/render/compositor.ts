import { AnimProp, Clip, FilterSettings, Project, TextStyle, Track } from '../model/types';
import { FILTER_PRESETS } from '../model/defaults';
import { clamp, easeInOut, easeOut, easeOutBack, lerp } from '../lib/util';

export interface Drawable {
  img: CanvasImageSource;
  w: number;
  h: number;
}

export interface SourceProvider {
  /** image for a media or image-sticker clip at timeline time t (may be past the clip end during transitions) */
  visual(clip: Clip, t: number): Drawable | null;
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

function cssFilter(f: ReturnType<typeof resolveFilter>, extraBlurPx: number) {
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
    clipPath: b.clipPath ?? a.clipPath,
  };
}

// ---------- text ----------
export function textFontSize(style: TextStyle, W: number, H: number) {
  return style.size * (Math.min(W, H) / 1080);
}

function fontString(style: TextStyle, px: number) {
  return `${style.italic ? 'italic ' : ''}${style.bold ? '700' : '400'} ${px.toFixed(1)}px ${style.font}`;
}

function measureText(ctx: Ctx, style: TextStyle, px: number) {
  ctx.font = fontString(style, px);
  (ctx as CanvasRenderingContext2D).letterSpacing = `${(style.letterSpacing * px) / 20}px`;
  const lines = style.content.split('\n');
  const widths = lines.map((l) => ctx.measureText(l || ' ').width);
  const lh = px * style.lineHeight;
  return { lines, widths, w: Math.max(1, ...widths), h: lh * lines.length, lh };
}

function hexToRgba(hex: string, a: number) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** draws text centred at (0,0) in the current transform; returns its box size */
function drawTextAtOrigin(ctx: Ctx, style: TextStyle, px: number, chars: number) {
  const m = measureText(ctx, style, px);
  const pad = px * 0.3;
  const boxW = m.w + pad * 2;
  const boxH = m.h + pad * 1.2;
  if (style.bgOpacity > 0) {
    ctx.fillStyle = hexToRgba(style.bgColor, style.bgOpacity);
    roundRect(ctx, -boxW / 2, -boxH / 2, boxW, boxH, px * 0.22);
    ctx.fill();
  }
  let remaining = chars >= 1 ? Infinity : Math.floor(style.content.replace(/\n/g, '').length * chars);
  ctx.textBaseline = 'middle';
  ctx.textAlign = style.align;
  ctx.lineJoin = 'round';
  const top = -m.h / 2 + m.lh / 2;
  m.lines.forEach((line, i) => {
    if (remaining <= 0) return;
    const text = remaining === Infinity ? line : line.slice(0, remaining);
    if (remaining !== Infinity) remaining -= line.length;
    const x = style.align === 'left' ? -m.w / 2 : style.align === 'right' ? m.w / 2 : 0;
    const y = top + i * m.lh;
    if (style.shadow) {
      ctx.shadowColor = 'rgba(0,0,0,0.55)';
      ctx.shadowBlur = px * 0.12;
      ctx.shadowOffsetY = px * 0.04;
    }
    if (style.strokeWidth > 0) {
      ctx.strokeStyle = style.strokeColor;
      ctx.lineWidth = (style.strokeWidth * px) / 36;
      ctx.strokeText(text, x, y);
      ctx.shadowColor = 'transparent';
    }
    ctx.fillStyle = style.color;
    ctx.fillText(text, x, y);
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
  });
  return { w: boxW, h: boxH };
}

// ---------- one clip ----------
function contentSize(ctx: Ctx, clip: Clip, W: number, H: number, d: Drawable | null) {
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
  const d = clip.text || clip.sticker?.kind === 'emoji' ? null : provider.visual(clip, t);
  if (!clip.text && !clip.sticker && !d) return;
  if (clip.sticker && clip.sticker.kind !== 'emoji' && !d) return;

  const x = propValue(clip, 'x', lt) * W + m.dx * W;
  const y = propValue(clip, 'y', lt) * H + m.dy * H;
  const scale = propValue(clip, 'scale', lt) * m.scale;
  const rot = propValue(clip, 'rotation', lt) + m.rotation;
  const alpha = clamp(propValue(clip, 'opacity', lt), 0, 1) * m.alpha;
  const size = contentSize(ctx, clip, W, H, d);
  boxes?.set(clip.id, { cx: x, cy: y, w: size.w * scale, h: size.h * scale, rotation: rot });

  const rf = resolveFilter(clip.filter);
  const needsLayer = !clip.text && (Math.abs(rf.temperature) > 0.01 || rf.vignette > 0.01);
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
  target.scale(scale * (clip.flipH ? -1 : 1), scale * (clip.flipV ? -1 : 1));
  if (!layer) target.globalAlpha = alpha;

  if (clip.text) {
    if (blurPx > 0.05) target.filter = `blur(${blurPx.toFixed(2)}px)`;
    drawTextAtOrigin(target, clip.text, textFontSize(clip.text, W, H), m.chars);
  } else if (clip.sticker?.kind === 'emoji') {
    const px = size.h * 0.85;
    target.font = `${px}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
    target.textAlign = 'center';
    target.textBaseline = 'middle';
    if (blurPx > 0.05) target.filter = `blur(${blurPx.toFixed(2)}px)`;
    target.fillText(clip.sticker.value, 0, px * 0.05);
  } else if (d) {
    target.filter = cssFilter(rf, blurPx);
    const sx = d.w * clip.crop.l, sy = d.h * clip.crop.t;
    const sw = d.w * (1 - clip.crop.l - clip.crop.r), sh = d.h * (1 - clip.crop.t - clip.crop.b);
    target.drawImage(d.img, sx, sy, sw, sh, -size.w / 2, -size.h / 2, size.w, size.h);
  }
  target.restore();

  if (layer) {
    const lc = layer.ctx;
    lc.save();
    lc.globalCompositeOperation = 'source-atop';
    if (Math.abs(rf.temperature) > 0.01) {
      lc.globalAlpha = Math.abs(rf.temperature) * 0.28;
      lc.fillStyle = rf.temperature > 0 ? '#ff8a1f' : '#1f7bff';
      lc.fillRect(0, 0, W, H);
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
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.drawImage(layer.c, 0, 0);
    ctx.restore();
  }
}

// ---------- transitions ----------
function drawTransition(
  ctx: Ctx, a: Clip, b: Clip, t: number, W: number, H: number, provider: SourceProvider, boxes?: Map<string, Box>,
) {
  const spec = b.transition!;
  const p = easeInOut(clamp((t - b.start) / spec.duration, 0, 1));
  const A = (mods: Partial<Mods>) => drawClip(ctx, a, t, W, H, provider, mods);
  const B = (mods: Partial<Mods>) => drawClip(ctx, b, t, W, H, provider, mods, boxes);
  switch (spec.type) {
    case 'dip-black':
    case 'dip-white': {
      if (p < 0.5) A({}); else B({});
      ctx.save();
      ctx.globalAlpha = 1 - Math.abs(p - 0.5) * 2;
      ctx.fillStyle = spec.type === 'dip-black' ? '#000' : '#fff';
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
      break;
    }
    case 'slide-left': A({ dx: -p }); B({ dx: 1 - p }); break;
    case 'slide-up': A({ dy: -p }); B({ dy: 1 - p }); break;
    case 'cover-left': A({}); B({ dx: 1 - p }); break;
    case 'zoom-in': A({ scale: 1 + p * 0.6 }); B({ scale: lerp(0.8, 1, p), alpha: p }); break;
    case 'zoom-out': A({ scale: 1 + p * 0.1 }); B({ scale: lerp(1.4, 1, p), alpha: p }); break;
    case 'wipe-right':
      A({});
      B({ clipPath: (c) => { c.beginPath(); c.rect(0, 0, W * p, H); } });
      break;
    case 'circle':
      A({});
      B({ clipPath: (c) => { c.beginPath(); c.arc(W / 2, H / 2, Math.hypot(W, H) * 0.5 * p + 0.5, 0, Math.PI * 2); } });
      break;
    case 'blur': A({ blur: p * 40, scale: 1 + p * 0.06 }); B({ blur: (1 - p) * 40, scale: 1 + (1 - p) * 0.06, alpha: p }); break;
    case 'spin': A({ rotation: p * 120, scale: 1 - p * 0.5, alpha: 1 - p }); B({ rotation: (p - 1) * 120, scale: lerp(0.5, 1, p), alpha: p }); break;
    case 'fade':
    default:
      A({});
      B({ alpha: p });
  }
}

/** the clip shown on a track at time t, plus the previous clip when a transition is running */
export function activeOnTrack(track: Track, t: number, fps: number) {
  const clip = track.clips.find((c) => !c.disabled && t >= c.start && t < c.start + c.duration);
  if (!clip) return { clip: null as Clip | null, prev: null as Clip | null };
  let prev: Clip | null = null;
  if (clip.transition && clip.transition.duration > 0 && t < clip.start + clip.transition.duration) {
    prev = track.clips.find((c) => c !== clip && !c.disabled && Math.abs(c.start + c.duration - clip.start) < 1.5 / fps) ?? null;
  }
  return { clip, prev };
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
  switch (fx.type) {
    case 'shake': {
      const a = Math.min(W, H) * 0.02 * s;
      redraw(() => ctx.translate(Math.sin(lt * 53) * a, Math.cos(lt * 41) * a));
      break;
    }
    case 'zoom-pulse':
    case 'heartbeat': {
      const beat = fx.type === 'heartbeat'
        ? Math.max(Math.exp(-((lt % 1) * 14)), 0.7 * Math.exp(-(((lt % 1) - 0.22 + 1) % 1) * 14))
        : Math.exp(-((lt % 0.5) * 10));
      const k = 1 + 0.12 * s * beat;
      redraw(() => { ctx.translate(W / 2, H / 2); ctx.scale(k, k); ctx.translate(-W / 2, -H / 2); });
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
      const n = noise();
      ctx.save();
      ctx.globalAlpha = 0.22 * s;
      ctx.globalCompositeOperation = 'overlay';
      const pat = ctx.createPattern(n, 'repeat')!;
      const ox = Math.floor((Math.sin(lt * 97) * 0.5 + 0.5) * 256);
      const oy = Math.floor((Math.cos(lt * 71) * 0.5 + 0.5) * 256);
      ctx.translate(-ox, -oy);
      ctx.fillStyle = pat;
      ctx.fillRect(0, 0, W + 256, H + 256);
      ctx.restore();
      break;
    }
    case 'letterbox': {
      const bar = H * 0.12 * s;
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

// ---------- frame ----------
export function renderFrame(
  ctx: Ctx,
  project: Project,
  t: number,
  provider: SourceProvider,
  opts: { boxes?: Map<string, Box> } = {},
) {
  const W = ctx.canvas.width, H = ctx.canvas.height;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.filter = 'none';
  const bgBlur = project.background === 'blur';
  ctx.fillStyle = bgBlur ? '#000' : project.background;
  ctx.fillRect(0, 0, W, H);

  if (bgBlur) {
    const main = project.tracks.find((tr) => tr.kind === 'video' && !tr.hidden);
    const { clip } = main ? activeOnTrack(main, t, project.fps) : { clip: null };
    const d = clip && clip.mediaId ? provider.visual(clip, t) : null;
    if (d) {
      const k = Math.max(W / d.w, H / d.h) * 1.1;
      ctx.filter = `blur(${((Math.min(W, H) / 1080) * 40).toFixed(1)}px) brightness(0.8)`;
      ctx.drawImage(d.img, W / 2 - (d.w * k) / 2, H / 2 - (d.h * k) / 2, d.w * k, d.h * k);
      ctx.filter = 'none';
    }
  }

  for (const track of project.tracks) {
    if (track.kind === 'audio' || track.hidden) continue;
    if (track.kind === 'effect') {
      for (const c of track.clips) if (c.effect && !c.disabled && t >= c.start && t < c.start + c.duration) applyEffect(ctx, c, t, W, H);
      continue;
    }
    const { clip, prev } = activeOnTrack(track, t, project.fps);
    if (!clip) continue;
    if (prev) drawTransition(ctx, prev, clip, t, W, H, provider, opts.boxes);
    else drawClip(ctx, clip, t, W, H, provider, {}, opts.boxes);
  }
  ctx.restore();
}

/** clips that need a video/image source at time t (active clips + clips fading out in a transition) */
export function clipsNeedingSource(project: Project, t: number) {
  const out: Clip[] = [];
  for (const track of project.tracks) {
    if (track.kind === 'audio' || track.kind === 'effect' || track.hidden) continue;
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
