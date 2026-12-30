// Draws styled text: glow, two outlines, block shadow, colour blends, shaped backgrounds, small decorations,
// and letters that move one by one. Used by the preview, the export and the style tiles, so all look the same.
import { LoopSpec, TextStyle } from '../model/types';
import { clamp, easeOut, easeOutBack } from '../lib/util';
import { Ctx, drawShape, drawSprite, glossySprite, shapePath } from './shapes';

export function fontString(style: TextStyle, px: number) {
  return `${style.italic ? 'italic ' : ''}${style.bold ? '700' : '400'} ${px.toFixed(1)}px ${style.font}`;
}

export function measureText(ctx: Ctx, style: TextStyle, px: number) {
  ctx.font = fontString(style, px);
  (ctx as CanvasRenderingContext2D).letterSpacing = `${(style.letterSpacing * px) / 20}px`;
  const lines = style.content.split('\n');
  const widths = lines.map((l) => ctx.measureText(l || ' ').width);
  const lh = px * style.lineHeight;
  return { lines, widths, w: Math.max(1, ...widths), h: lh * lines.length, lh };
}

export function hexToRgba(hex: string, a: number) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

/** repeating movements for texts, stickers and pictures */
export const LOOPS = [
  { id: 'bob', name: '둥실둥실' },
  { id: 'pulse', name: '두근두근' },
  { id: 'swing', name: '갸우뚱' },
  { id: 'jump', name: '통통' },
  { id: 'shake', name: '부들부들' },
  { id: 'spin', name: '빙글빙글' },
  { id: 'flip', name: '뱅그르르' },
  { id: 'blink', name: '깜빡깜빡' },
];
/** movements where each letter moves by itself (texts only) */
export const LETTER_LOOPS = [
  { id: 'wave', name: '글자 물결' },
  { id: 'dance', name: '글자 춤' },
  { id: 'hop', name: '글자 톡톡' },
  { id: 'flicker', name: '네온 깜빡' },
];

export interface LoopMods { dx: number; dy: number; scale: number; sx: number; rotation: number; alpha: number }
/** dx/dy are fractions of the shorter screen side */
export function loopMods(loop: LoopSpec | undefined, lt: number): LoopMods {
  const m: LoopMods = { dx: 0, dy: 0, scale: 1, sx: 1, rotation: 0, alpha: 1 };
  if (!loop) return m;
  const t = lt * loop.speed;
  switch (loop.type) {
    case 'bob': m.dy = Math.sin(t * 2.6) * 0.012; m.rotation = Math.sin(t * 1.7) * 1.5; break;
    case 'pulse': { const p = t % 1; m.scale = 1 + 0.12 * (Math.exp(-p * 7) + 0.7 * (p > 0.24 ? Math.exp(-(p - 0.24) * 8) : 0)); break; }
    case 'swing': m.rotation = Math.sin(t * 4.2) * 8; break;
    case 'jump': { const p = (t * 1.4) % 1; m.dy = -Math.abs(Math.sin(p * Math.PI)) * 0.03; m.scale = p < 0.12 ? 1 - (0.12 - p) * 0.6 : 1; break; }
    case 'shake': m.dx = Math.sin(t * 47) * 0.004; m.dy = Math.cos(t * 39) * 0.004; m.rotation = Math.sin(t * 31) * 1.2; break;
    case 'spin': m.rotation = (t * 120) % 360; break;
    case 'flip': m.sx = Math.cos(t * 3); if (Math.abs(m.sx) < 0.04) m.sx = 0.04; break;
    case 'blink': m.alpha = (t * 1.6) % 1 < 0.62 ? 1 : 0.12; break;
  }
  return m;
}

/** entrances where letters come in one after another */
export const LETTER_INS = ['letters-pop', 'letters-up', 'letters-drop', 'letters-spin', 'letters-fade'];
const isLetterLoop = (t?: string) => !!t && LETTER_LOOPS.some((x) => x.id === t);

/** true when the text is drawn in several passes (then fading needs its own layer) */
export const isRich = (s: TextStyle) => !!(s.glow || s.stroke2 || s.solid || s.gradient || s.box || s.deco || s.hollow);

const seg = new Intl.Segmenter('ko', { granularity: 'grapheme' });
const letters = (s: string) => Array.from(seg.segment(s), (x) => x.segment);

interface Glyph {
  s: string;
  /** anchor in text space (left edge, or per alignment for whole lines) */
  x: number; y: number;
  /** this line's extent, for left-to-right colour blends */
  l: number; w: number;
  /** half width of the letter: it turns and grows around its middle */
  half: number;
  dx: number; dy: number; scale: number; rot: number; alpha: number;
}

function boxPath(ctx: Ctx, shape: string, x: number, y: number, w: number, h: number, px: number) {
  ctx.beginPath();
  if (shape === 'sharp' || shape === 'under') ctx.rect(x, y, w, h);
  else if (shape === 'pill') ctx.roundRect(x - h * 0.15, y, w + h * 0.3, h, h / 2);
  else if (shape === 'slant') {
    const k = h * 0.22;
    ctx.moveTo(x + k * 0.4, y); ctx.lineTo(x + w + k, y); ctx.lineTo(x + w - k * 0.4, y + h); ctx.lineTo(x - k, y + h); ctx.closePath();
  } else if (shape === 'tape') {
    // torn paper tape: zigzag ends
    const n = 7, z = px * 0.09;
    ctx.moveTo(x, y); ctx.lineTo(x + w, y);
    for (let i = 1; i <= n; i++) ctx.lineTo(x + w + (i % 2 ? z : 0), y + (h * i) / n);
    ctx.lineTo(x, y + h);
    for (let i = n - 1; i >= 0; i--) ctx.lineTo(x - (i % 2 ? z : 0), y + (h * i) / n);
    ctx.closePath();
  } else if (shape === 'speech') {
    const r = Math.min(px * 0.42, h / 2), tx = x + w * 0.24, q = px * 0.4;
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.lineTo(tx + q * 0.8, y + h); ctx.lineTo(tx - q * 0.25, y + h + q); ctx.lineTo(tx, y + h);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  } else ctx.roundRect(x, y, w, h, px * 0.22);
}

function drawBox(ctx: Ctx, style: TextStyle, px: number, m: ReturnType<typeof measureText>, boxW: number, boxH: number) {
  const b = style.box, shape = b?.shape ?? 'round';
  const fill = hexToRgba(style.bgColor, style.bgOpacity);
  const lw = ((b?.lineWidth ?? 4) * px) / 36;
  const paint = (x: number, y: number, w: number, h: number) => {
    if (style.bgOpacity > 0) {
      if (b?.color2 && shape !== 'card') {
        const g = ctx.createLinearGradient(x, 0, x + w, 0);
        g.addColorStop(0, fill); g.addColorStop(1, hexToRgba(b.color2, style.bgOpacity));
        ctx.fillStyle = g;
      } else ctx.fillStyle = fill;
      ctx.fill();
    }
    if (b?.line) { ctx.strokeStyle = b.line; ctx.lineWidth = lw; ctx.lineJoin = 'round'; ctx.stroke(); }
  };
  if (shape === 'lines' || shape === 'under') {
    const pad = px * (shape === 'under' ? 0.08 : 0.24);
    m.lines.forEach((line, i) => {
      if (!line.trim()) return;
      const w = m.widths[i] + pad * 2;
      const x = style.align === 'left' ? -m.w / 2 - pad : style.align === 'right' ? m.w / 2 + pad - w : -w / 2;
      const mid = -m.h / 2 + m.lh * (i + 0.5);
      const [y, h] = shape === 'under' ? [mid + px * 0.08, px * 0.42] : [mid - px * 0.64, px * 1.28];
      boxPath(ctx, shape === 'under' ? 'under' : 'round', x, y, w, h, px);
      paint(x, y, w, h);
    });
    return;
  }
  const x = -boxW / 2, y = -boxH / 2;
  if (shape === 'bar') {
    if (style.bgOpacity > 0) { ctx.beginPath(); ctx.rect(x, y, boxW, boxH); ctx.fillStyle = fill; ctx.fill(); }
    ctx.fillStyle = b?.line ?? '#ffd43b';
    ctx.fillRect(x - px * 0.1, y, px * 0.14, boxH);
    return;
  }
  if (shape === 'card' && b?.color2) {
    ctx.fillStyle = b.color2;
    ctx.beginPath(); ctx.roundRect(x + px * 0.14, y + px * 0.14, boxW, boxH, px * 0.16); ctx.fill();
  }
  boxPath(ctx, shape === 'card' ? 'round' : shape, x, y, boxW, boxH, px);
  paint(x, y, boxW, boxH);
}

export const DECOS = [
  { id: 'hearts', name: '하트' },
  { id: 'hearts3d', name: '입체 하트' },
  { id: 'sparkle', name: '반짝이' },
  { id: 'stars', name: '별' },
  { id: 'flowers', name: '꽃' },
  { id: 'notes', name: '음표' },
  { id: 'crown', name: '왕관' },
  { id: 'cat', name: '고양이 귀' },
  { id: 'bunny', name: '토끼 귀' },
  { id: 'ticks', name: '강조선' },
  { id: 'quotes', name: '따옴표' },
  { id: 'corners', name: '모서리' },
  { id: 'wave', name: '물결 밑줄' },
  { id: 'lines', name: '위아래 줄' },
];

function drawDeco(ctx: Ctx, style: TextStyle, px: number, w: number, h: number, lt: number, front: boolean) {
  const { kind, color } = style.deco!;
  const L = -w / 2, R = w / 2, T = -h / 2, B = h / 2, u = px;
  const behind = kind === 'cat' || kind === 'bunny';
  if (behind === front) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const beat = (i: number) => 1 + 0.12 * Math.sin(lt * 4 + i * 1.9);
  // [x, y, size, tilt]: a cluster at the top left and the bottom right
  const spots: [number, number, number, number][] = [
    [L - u * 0.12, T - u * 0.02, 0.2, -0.35], [L + u * 0.2, T - u * 0.28, 0.12, 0.25], [L - u * 0.36, T + u * 0.3, 0.09, -0.6],
    [R + u * 0.1, B + u * 0.02, 0.19, 0.3], [R - u * 0.24, B + u * 0.24, 0.11, -0.2], [R + u * 0.32, B - u * 0.32, 0.08, 0.5],
  ];
  const scatter = (shape: string, k = 1) => spots.forEach(([x, y, r, rot], i) => drawShape(ctx, shape, x, y, u * r * k * beat(i), color, rot + Math.sin(lt * 2 + i) * 0.12));
  switch (kind) {
    case 'hearts': scatter('heart'); break;
    case 'stars': scatter('star', 1.1); break;
    case 'notes': scatter('note', 1.4); break;
    case 'sparkle': spots.forEach(([x, y, r], i) => { ctx.globalAlpha = 1; drawShape(ctx, 'sparkle', x, y, u * r * 1.7 * (0.72 + 0.4 * Math.abs(Math.sin(lt * 2.4 + i * 1.3 + 0.8))), color); }); break;
    case 'flowers': spots.forEach(([x, y, r, rot], i) => { drawShape(ctx, 'flower', x, y, u * r * 1.25, color, rot + lt * 0.5); drawShape(ctx, 'dot', x, y, u * r * 0.38, i % 2 ? '#fff3bf' : '#ffd43b'); }); break;
    case 'hearts3d': {
      const img = glossySprite('heart', '#ffc2dc', color, '#a3003f');
      const at: [number, number, number, number][] = [[L - u * 0.35, T + u * 0.05, 0.42, -0.3], [L + u * 0.05, T - u * 0.4, 0.22, 0.2], [R + u * 0.38, B - u * 0.1, 0.38, 0.3], [R + u * 0.15, T - u * 0.25, 0.2, 0.15]];
      at.forEach(([x, y, r, rot], i) => drawSprite(ctx, img, x, y + Math.sin(lt * 2 + i * 1.7) * u * 0.07, u * r, rot + Math.sin(lt * 1.6 + i) * 0.12));
      break;
    }
    case 'crown':
      drawShape(ctx, 'crown', L + u * 0.1, T - u * 0.2, u * 0.34, color, -0.3 + Math.sin(lt * 3) * 0.06, 1, '#5c3a00', u * 0.07);
      break;
    case 'cat':
    case 'bunny':
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.translate(side * Math.min(w * 0.33, w / 2 - u * 0.45), T + u * 0.06);
        ctx.rotate(side * 0.16 + Math.sin(lt * 3 + side) * 0.05);
        ctx.fillStyle = style.bgOpacity > 0 ? style.bgColor : color;
        ctx.beginPath();
        if (kind === 'cat') { ctx.moveTo(-u * 0.34, 0); ctx.quadraticCurveTo(-u * 0.2, -u * 0.5, side * u * 0.08, -u * 0.62); ctx.quadraticCurveTo(u * 0.26, -u * 0.4, u * 0.34, 0); }
        else ctx.ellipse(0, -u * 0.4, u * 0.22, u * 0.6, 0, 0, Math.PI * 2);
        ctx.fill();
        if (style.box?.line) { ctx.strokeStyle = style.box.line; ctx.lineWidth = ((style.box.lineWidth ?? 4) * px) / 36; ctx.stroke(); }
        ctx.fillStyle = color;
        ctx.beginPath();
        if (kind === 'cat') { ctx.moveTo(-u * 0.16, 0); ctx.lineTo(side * u * 0.05, -u * 0.38); ctx.lineTo(u * 0.16, 0); }
        else ctx.ellipse(0, -u * 0.4, u * 0.1, u * 0.42, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      break;
    case 'ticks':
      ctx.strokeStyle = color; ctx.lineWidth = u * 0.09;
      for (const [cx, cy, s] of [[L, T, -1], [R, T, 1]] as const) for (let i = 0; i < 3; i++) {
        const a = -Math.PI / 2 + s * (0.25 + i * 0.5), r1 = u * 0.12, r2 = u * (0.36 + 0.05 * Math.sin(lt * 8 + i));
        ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2); ctx.stroke();
      }
      break;
    case 'quotes':
      ctx.fillStyle = color;
      for (const [x, y, s] of [[L - u * 0.12, T - u * 0.02, 1], [R + u * 0.12, B + u * 0.02, -1]] as const) for (const o of [0, 0.32]) {
        ctx.save(); ctx.translate(x - s * u * (0.32 - o), y); ctx.scale(s, s);
        ctx.beginPath(); ctx.arc(0, 0, u * 0.13, 0, Math.PI * 2); ctx.moveTo(-u * 0.13, 0); ctx.quadraticCurveTo(-u * 0.13, -u * 0.3, u * 0.1, -u * 0.36); ctx.quadraticCurveTo(-u * 0.02, -u * 0.2, u * 0.02, -u * 0.08); ctx.closePath(); ctx.fill();
        ctx.restore();
      }
      break;
    case 'corners':
      ctx.strokeStyle = color; ctx.lineWidth = u * 0.07; ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
      for (const [x, y, sx, sy] of [[L, T, 1, 1], [R, T, -1, 1], [L, B, 1, -1], [R, B, -1, -1]] as const) {
        const o = u * 0.12, len = u * 0.36;
        ctx.beginPath(); ctx.moveTo(x - sx * o + sx * len, y - sy * o); ctx.lineTo(x - sx * o, y - sy * o); ctx.lineTo(x - sx * o, y - sy * o + sy * len); ctx.stroke();
      }
      break;
    case 'wave':
      ctx.strokeStyle = color; ctx.lineWidth = u * 0.09;
      ctx.beginPath();
      for (let x = L + u * 0.2; x <= R - u * 0.2; x += u * 0.05) { const y = B + u * 0.04 + Math.sin((x / u) * 9 + lt * 4) * u * 0.07; if (x === L + u * 0.2) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
      ctx.stroke();
      break;
    case 'lines':
      ctx.fillStyle = color;
      ctx.fillRect(L, T - u * 0.08, w, Math.max(1, u * 0.045)); ctx.fillRect(L, B + u * 0.04, w, Math.max(1, u * 0.045));
      break;
  }
  ctx.restore();
}

export interface TextAnim { chars: number; lt: number; enter?: { type: string; q: number } }

/** draws text centred at (0,0) in the current transform; returns its box size */
export function drawTextAtOrigin(ctx: Ctx, style: TextStyle, px: number, anim: TextAnim = { chars: 1, lt: 0 }) {
  const m = measureText(ctx, style, px);
  const { chars, lt } = anim;
  const pad = px * 0.3;
  const boxW = m.w + pad * 2, boxH = m.h + pad * 1.2;
  if (style.deco) drawDeco(ctx, style, px, boxW, boxH, lt, false);
  if (style.bgOpacity > 0 || style.box) drawBox(ctx, style, px, m, boxW, boxH);

  const motion = isLetterLoop(style.motion?.type) ? style.motion! : null;
  const enter = anim.enter && anim.enter.q < 1 ? anim.enter : null;
  const split = !!motion || !!enter;
  let remaining = chars >= 1 ? Infinity : Math.floor(style.content.replace(/\n/g, '').length * chars);
  ctx.textBaseline = 'middle';
  ctx.textAlign = split ? 'left' : style.align;
  ctx.lineJoin = 'round';
  const top = -m.h / 2 + m.lh / 2;
  const glyphs: Glyph[] = [];
  m.lines.forEach((line, i) => {
    if (remaining <= 0) return;
    const text = remaining === Infinity ? line : line.slice(0, remaining);
    if (remaining !== Infinity) remaining -= line.length;
    const y = top + i * m.lh, w = m.widths[i];
    const l = style.align === 'left' ? -m.w / 2 : style.align === 'right' ? m.w / 2 - w : -w / 2;
    const plain = { y, l, w, dx: 0, dy: 0, scale: 1, rot: 0, alpha: 1 };
    if (!split) return void glyphs.push({ ...plain, s: text, x: style.align === 'left' ? -m.w / 2 : style.align === 'right' ? m.w / 2 : 0, half: 0 });
    let before = '';
    for (const ch of letters(text)) {
      const x = l + (before ? ctx.measureText(before).width : 0);
      before += ch;
      if (ch.trim()) glyphs.push({ ...plain, s: ch, x, half: (l + ctx.measureText(before).width - x) / 2 });
    }
  });
  if (motion) {
    const t = lt * motion.speed;
    glyphs.forEach((g, i) => {
      if (motion.type === 'wave') g.dy = Math.sin(t * 5 - i * 0.6) * px * 0.13;
      else if (motion.type === 'dance') { g.rot = Math.sin(t * 6 + i * Math.PI) * 0.16; g.dy = -Math.abs(Math.sin(t * 6 + i * 0.5)) * px * 0.08; }
      else if (motion.type === 'hop') { const n = glyphs.length + 4, p = (t * 9 - i + n * 100) % n; if (p < 2) { const k = Math.sin((p / 2) * Math.PI); g.dy = -k * px * 0.28; g.scale = 1 + k * 0.12; } }
      else if (motion.type === 'flicker') { const p = (t + i * 0.37) % 2.6; g.alpha = (p > 0.1 && p < 0.16) || (p > 0.24 && p < 0.34) ? 0.25 : 1; }
    });
  }
  if (enter) {
    const over = 4, n = glyphs.length;
    glyphs.forEach((g, i) => {
      const q = clamp((enter.q * (n + over) - i) / over, 0, 1), e = easeOut(q);
      g.alpha *= Math.min(1, q * 2);
      if (enter.type === 'letters-pop') g.scale *= Math.max(0.001, easeOutBack(q));
      else if (enter.type === 'letters-up') g.dy += (1 - e) * px * 0.8;
      else if (enter.type === 'letters-drop') g.dy -= (1 - easeOutBack(q)) * px * 1.1;
      else if (enter.type === 'letters-spin') { g.rot -= (1 - e) * 2.4; g.scale *= Math.max(0.001, e); }
    });
  }

  // shadows ignore the canvas zoom, so scale them by hand
  const tf = ctx.getTransform(), zoom = Math.hypot(tf.a, tf.b) || 1;
  const unit = px / 36;
  const each = (fn: (g: Glyph, x: number, y: number) => void) => {
    for (const g of glyphs) {
      if (g.alpha < 0.01) continue;
      if (!g.dx && !g.dy && g.scale === 1 && !g.rot && g.alpha === 1) { fn(g, g.x, g.y); continue; }
      ctx.save();
      ctx.globalAlpha *= g.alpha;
      ctx.translate(g.x + g.half + g.dx, g.y + g.dy);
      ctx.rotate(g.rot);
      ctx.scale(g.scale, g.scale);
      fn(g, -g.half, 0);
      ctx.restore();
    }
  };
  const noShadow = () => { ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0; };
  const outer = style.strokeWidth + (style.stroke2?.width ?? 0);
  const stroke = (width: number, color: string) => { ctx.strokeStyle = color; ctx.lineWidth = width * unit; };

  if (style.solid) {
    // block letters: the whole outline repeated along the shadow direction
    const { color, dx, dy } = style.solid;
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 1.2));
    ctx.fillStyle = color;
    stroke(Math.max(outer, 0.01), color);
    for (let i = steps; i > 0; i--) each((g, x, y) => {
      const ox = (dx * unit * i) / steps, oy = (dy * unit * i) / steps;
      if (outer > 0) ctx.strokeText(g.s, x + ox, y + oy);
      if (!style.hollow) ctx.fillText(g.s, x + ox, y + oy);
    });
  }
  if (style.glow) {
    const { color, size, strength } = style.glow;
    stroke(outer + 3, color);
    ctx.shadowColor = color;
    for (let i = 0; i < Math.max(1, Math.round(strength)); i++) {
      ctx.shadowBlur = px * size * zoom * (i ? 0.45 : 1);
      each((g, x, y) => ctx.strokeText(g.s, x, y));
    }
    noShadow();
  }
  // the ordinary soft shadow belongs to whatever is drawn first
  let shadow = style.shadow;
  const withShadow = (fn: () => void) => {
    if (shadow) { ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = px * 0.12; ctx.shadowOffsetY = px * 0.04; }
    fn();
    if (shadow) noShadow();
    shadow = false;
  };
  if (style.stroke2) withShadow(() => { stroke(outer, style.stroke2!.color); each((g, x, y) => ctx.strokeText(g.s, x, y)); });
  if (style.strokeWidth > 0) withShadow(() => { stroke(style.strokeWidth, style.strokeColor); each((g, x, y) => ctx.strokeText(g.s, x, y)); });
  if (!style.hollow) withShadow(() => each((g, x, y) => {
    if (style.gradient && style.gradient.colors.length > 1) {
      const { colors, dir } = style.gradient;
      const x0 = x + (g.l - g.x); // left edge of the line, in this letter's own space
      const gr = dir === 'right' ? ctx.createLinearGradient(x0, 0, x0 + g.w, 0) : ctx.createLinearGradient(0, y - px * 0.5, 0, y + px * 0.5);
      colors.forEach((c, i) => gr.addColorStop(i / (colors.length - 1), c));
      ctx.fillStyle = gr;
    } else ctx.fillStyle = style.color;
    ctx.fillText(g.s, x, y);
  }));
  if (style.deco) drawDeco(ctx, style, px, boxW, boxH, lt, true);
  return { w: boxW, h: boxH };
}
export { shapePath };
