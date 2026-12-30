// Small drawings (heart, star, flower…) shared by the text decorations and the screen effects. All original.
export type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** repeatable "random" number 0..1, so preview and export draw exactly the same picture */
export const rnd = (i: number) => { const x = Math.sin(i * 12.9898 + 78.233) * 43758.5453; return x - Math.floor(x); };

/** path of a shape centred at (0,0) that fits in a circle of radius r */
export function shapePath(ctx: Ctx, kind: string, r: number) {
  ctx.beginPath();
  switch (kind) {
    case 'heart':
      ctx.moveTo(0, r * 0.92);
      ctx.bezierCurveTo(-r * 0.55, r * 0.5, -r, r * 0.12, -r, -r * 0.3);
      ctx.bezierCurveTo(-r, -r * 0.72, -r * 0.7, -r * 0.88, -r * 0.48, -r * 0.88);
      ctx.bezierCurveTo(-r * 0.24, -r * 0.88, -r * 0.08, -r * 0.72, 0, -r * 0.5);
      ctx.bezierCurveTo(r * 0.08, -r * 0.72, r * 0.24, -r * 0.88, r * 0.48, -r * 0.88);
      ctx.bezierCurveTo(r * 0.7, -r * 0.88, r, -r * 0.72, r, -r * 0.3);
      ctx.bezierCurveTo(r, r * 0.12, r * 0.55, r * 0.5, 0, r * 0.92);
      break;
    case 'star':
      for (let i = 0; i < 10; i++) {
        const a = (Math.PI / 5) * i - Math.PI / 2, q = i % 2 ? r * 0.48 : r;
        ctx.lineTo(q * Math.cos(a), q * Math.sin(a));
      }
      break;
    case 'sparkle':
      ctx.moveTo(0, -r);
      ctx.quadraticCurveTo(r * 0.12, -r * 0.12, r * 0.72, 0);
      ctx.quadraticCurveTo(r * 0.12, r * 0.12, 0, r);
      ctx.quadraticCurveTo(-r * 0.12, r * 0.12, -r * 0.72, 0);
      ctx.quadraticCurveTo(-r * 0.12, -r * 0.12, 0, -r);
      break;
    case 'flower':
      for (let i = 0; i < 5; i++) {
        const a = (Math.PI * 2 * i) / 5 - Math.PI / 2;
        ctx.moveTo(r * 0.56 * Math.cos(a) + r * 0.44, r * 0.56 * Math.sin(a));
        ctx.arc(r * 0.56 * Math.cos(a), r * 0.56 * Math.sin(a), r * 0.44, 0, Math.PI * 2);
      }
      break;
    case 'petal':
      ctx.moveTo(0, r);
      ctx.bezierCurveTo(-r * 0.9, r * 0.3, -r * 0.6, -r * 0.8, -r * 0.12, -r * 0.95);
      ctx.lineTo(0, -r * 0.72);
      ctx.lineTo(r * 0.12, -r * 0.95);
      ctx.bezierCurveTo(r * 0.6, -r * 0.8, r * 0.9, r * 0.3, 0, r);
      break;
    case 'leaf':
      ctx.moveTo(0, -r);
      ctx.quadraticCurveTo(r * 0.85, -r * 0.1, 0, r);
      ctx.quadraticCurveTo(-r * 0.85, -r * 0.1, 0, -r);
      break;
    case 'crown':
      ctx.moveTo(-r, r * 0.6);
      ctx.lineTo(-r, -r * 0.35);
      ctx.lineTo(-r * 0.45, r * 0.08);
      ctx.lineTo(0, -r * 0.7);
      ctx.lineTo(r * 0.45, r * 0.08);
      ctx.lineTo(r, -r * 0.35);
      ctx.lineTo(r, r * 0.6);
      break;
    case 'note':
      ctx.ellipse(-r * 0.3, r * 0.62, r * 0.36, r * 0.27, -0.35, 0, Math.PI * 2);
      ctx.moveTo(r * 0.03, r * 0.55);
      ctx.lineTo(r * 0.03, -r * 0.95);
      ctx.quadraticCurveTo(r * 0.2, -r * 0.45, r * 0.62, -r * 0.3);
      ctx.quadraticCurveTo(r * 0.4, -r * 0.5, r * 0.16, -r * 0.45);
      ctx.lineTo(r * 0.16, r * 0.55);
      break;
    case 'diamond':
      ctx.moveTo(0, -r); ctx.lineTo(r, 0); ctx.lineTo(0, r); ctx.lineTo(-r, 0);
      break;
    default:
      ctx.arc(0, 0, r, 0, Math.PI * 2);
  }
  ctx.closePath();
}

export function drawShape(ctx: Ctx, kind: string, x: number, y: number, r: number, fill: string, rot = 0, sx = 1, line?: string, lw = 0) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.scale(sx, 1);
  shapePath(ctx, kind, r);
  if (line && lw) { ctx.strokeStyle = line; ctx.lineWidth = lw; ctx.lineJoin = 'round'; ctx.stroke(); }
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.restore();
}

/** a shiny balloon-like heart (or other shape), drawn once per colour and reused */
const glossy = new Map<string, OffscreenCanvas>();
export function glossySprite(kind: string, light: string, main: string, deep: string) {
  const key = [kind, light, main, deep].join();
  let c = glossy.get(key);
  if (c) return c;
  const S = 256, r = 108;
  c = new OffscreenCanvas(S, S);
  const x = c.getContext('2d')!;
  x.translate(S / 2, S / 2);
  const g = x.createRadialGradient(-r * 0.35, -r * 0.45, r * 0.08, 0, 0, r * 1.25);
  g.addColorStop(0, light);
  g.addColorStop(0.42, main);
  g.addColorStop(1, deep);
  shapePath(x, kind, r);
  x.fillStyle = g;
  x.fill();
  x.save();
  x.clip();
  // darker lower edge and a soft rim light make it look round
  x.shadowColor = deep; x.shadowBlur = 34; x.shadowOffsetX = -14; x.shadowOffsetY = -20;
  x.lineWidth = 16; x.strokeStyle = deep; x.globalAlpha = 0.55;
  shapePath(x, kind, r + 8);
  x.stroke();
  x.restore();
  x.save();
  x.filter = 'blur(5px)';
  x.fillStyle = 'rgba(255,255,255,0.85)';
  x.beginPath();
  x.ellipse(-r * 0.5, -r * 0.48, r * 0.2, r * 0.11, -0.7, 0, Math.PI * 2);
  x.fill();
  x.restore();
  glossy.set(key, c);
  return c;
}
export function drawSprite(ctx: Ctx, img: OffscreenCanvas, x: number, y: number, r: number, rot = 0, sx = 1, alpha = 1) {
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.scale(sx, 1);
  const k = r * (128 / 108);
  ctx.drawImage(img, -k, -k, k * 2, k * 2);
  ctx.restore();
}
