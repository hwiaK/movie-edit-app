// Small live pictures for the text looks and screen effects: drawn by the same code as the video itself,
// still until the mouse is over them, then they move.
import React, { useEffect, useRef } from 'react';
import { TextStyle } from '../model/types';
import { defaultText, EFFECTS, makeClip, makeProject, makeTrack } from '../model/defaults';
import { drawTextAtOrigin, measureText } from '../render/textArt';
import { renderFrame } from '../render/compositor';
import { drawShape } from '../render/shapes';

/** draws once when scrolled into view, and keeps drawing while hovered */
function useTileCanvas(draw: (ctx: CanvasRenderingContext2D, w: number, h: number, t: number) => void, w: number, h: number, ready: () => Promise<unknown>, deps: unknown[], still = 0) {
  const ref = useRef<HTMLCanvasElement>(null);
  const raf = useRef(0);
  const paint = (t: number) => {
    const c = ref.current;
    if (!c) return;
    const k = 2;
    if (c.width !== w * k) { c.width = w * k; c.height = h * k; }
    const ctx = c.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    draw(ctx, w * k, h * k, t);
  };
  useEffect(() => {
    let alive = true;
    const io = new IntersectionObserver((es) => {
      if (!es.some((e) => e.isIntersecting)) return;
      io.disconnect();
      ready().catch(() => null).then(() => alive && paint(still));
    }, { rootMargin: '200px' });
    if (ref.current) io.observe(ref.current);
    return () => { alive = false; io.disconnect(); cancelAnimationFrame(raf.current); };
  }, deps);
  const start = () => {
    const t0 = performance.now();
    const step = (now: number) => { paint((now - t0) / 1000); raf.current = requestAnimationFrame(step); };
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(step);
  };
  const stop = () => { cancelAnimationFrame(raf.current); paint(still); };
  return { ref, start, stop };
}

export function TextTile({ style, text = '가나 Ab', w = 88, h = 52 }: { style: Partial<TextStyle>; text?: string; w?: number; h?: number }) {
  const full = { ...defaultText(text), ...style, content: text } as TextStyle;
  const { ref, start, stop } = useTileCanvas((ctx, W, H, t) => {
    // as large as fits, leaving room for glow and decorations
    const m = measureText(ctx, full, 100);
    const wide = full.deco?.kind === 'hearts3d' ? 2.6 : full.deco || full.box ? 1.75 : 1.05, tall = full.deco || full.box ? 1.75 : 1.25;
    const px = Math.min(46, (100 * W) / (m.w + 100 * (wide - 0.75)), (100 * H) / (100 * tall));
    ctx.translate(W / 2, H / 2);
    drawTextAtOrigin(ctx, full, px, { chars: 1, lt: t });
  }, w, h, () => document.fonts.load(`${full.bold ? 700 : 400} 40px ${full.font}`, text), [JSON.stringify(style), text], 0.6);
  return <canvas ref={ref} className="look-canvas" style={{ width: w, height: h }} onPointerEnter={start} onPointerLeave={stop} />;
}

/** a little scene (sky, sun, hills and a person) so an effect has something to work on */
let scene: HTMLCanvasElement | null = null;
function sampleScene() {
  if (scene) return scene;
  scene = document.createElement('canvas');
  scene.width = 320; scene.height = 240;
  const c = scene.getContext('2d')!;
  const g = c.createLinearGradient(0, 0, 0, 240);
  g.addColorStop(0, '#4c7bd9'); g.addColorStop(0.6, '#f3b48b'); g.addColorStop(1, '#e8896f');
  c.fillStyle = g; c.fillRect(0, 0, 320, 240);
  drawShape(c, 'dot', 248, 66, 24, '#fff1c4');
  c.fillStyle = '#5b5a92'; c.beginPath(); c.moveTo(0, 170); c.quadraticCurveTo(70, 105, 150, 165); c.quadraticCurveTo(230, 115, 320, 175); c.lineTo(320, 240); c.lineTo(0, 240); c.fill();
  c.fillStyle = '#2c3157'; c.beginPath(); c.ellipse(160, 236, 62, 58, 0, 0, Math.PI * 2); c.fill();
  c.fillStyle = '#ffd9bd'; c.beginPath(); c.ellipse(160, 140, 31, 37, 0, 0, Math.PI * 2); c.fill();
  c.fillStyle = '#3a2430'; c.beginPath(); c.ellipse(160, 118, 34, 24, 0, Math.PI, Math.PI * 2); c.fill();
  c.fillRect(126, 114, 68, 9);
  for (const x of [149, 171]) drawShape(c, 'dot', x, 142, 3.4, '#3a2430');
  c.strokeStyle = '#b5534f'; c.lineWidth = 3; c.lineCap = 'round'; c.beginPath(); c.arc(160, 151, 9, 0.3, Math.PI - 0.3); c.stroke();
  return scene;
}
/** moment of the effect that shows it best while still */
const STILL: Record<string, number> = { punch: 0.24, 'zoom-blur': 0.05, flash: 0.08, lightning: 0.03, blink: 0.45, 'spin-in': 0.12, whip: 0.08, split9: 0.55, 'hearts-burst': 0.7, 'mono-flash': 0.1, 'invert-flash': 0.05, polaroid: 1, glitch: 0.42, 'fade-black': 1.7, 'zoom-in': 1.8, 'zoom-out': 0.1, 'to-mono': 1.9, 'from-mono': 0.4, heartbeat: 0.1, 'zoom-pulse': 0.02 };
const DUR = 2.4;
let big: HTMLCanvasElement | null = null;
export function EffectTile({ type, w = 88, h = 66 }: { type: string; w?: number; h?: number }) {
  const { ref, start, stop } = useTileCanvas((ctx, W, H, t) => {
    const p = makeProject('', W, H);
    const v = makeTrack('video'), f = makeTrack('effect');
    v.clips = [makeClip({ duration: 99, mediaId: 'sample', fit: 'fill' })];
    f.clips = [makeClip({ duration: DUR, effect: { type, strength: 0.8 } })];
    p.tracks = [v, f];
    const src = { visual: () => ({ img: sampleScene(), w: 320, h: 240 }) };
    if (EFFECTS.find((e) => e.id === type)?.group !== '꾸미기') return renderFrame(ctx, p, t % DUR, src);
    // small floating shapes: show the middle of a larger frame so they can be seen
    const k = 1.9;
    if (!big) big = document.createElement('canvas');
    if (big.width !== Math.round(W * k)) { big.width = Math.round(W * k); big.height = Math.round(H * k); }
    renderFrame(big.getContext('2d')!, p, t % DUR, src);
    ctx.drawImage(big, (big.width - W) / 2, (big.height - H) / 2, W, H, 0, 0, W, H);
  }, w, h, () => Promise.resolve(), [type], STILL[type] ?? 1.1);
  return <canvas ref={ref} className="look-canvas" style={{ width: '100%', aspectRatio: `${w}/${h}` }} onPointerEnter={start} onPointerLeave={stop} />;
}

/** the second picture of a transition: a night city, unlike the first scene in colour and shapes */
let night: HTMLCanvasElement | null = null;
function nightScene() {
  if (night) return night;
  night = document.createElement('canvas');
  night.width = 320; night.height = 240;
  const c = night.getContext('2d')!;
  const g = c.createLinearGradient(0, 0, 0, 240);
  g.addColorStop(0, '#0d3b3f'); g.addColorStop(1, '#22a08a');
  c.fillStyle = g; c.fillRect(0, 0, 320, 240);
  drawShape(c, 'dot', 78, 62, 26, '#e9fff4');
  for (const [x, y, w] of [[14, 130, 58], [82, 96, 52], [144, 140, 62], [216, 76, 48], [270, 118, 44]]) {
    c.fillStyle = '#082a30'; c.fillRect(x, y, w, 240 - y);
    c.fillStyle = '#ffd84d';
    for (let wy = y + 14; wy < 226; wy += 26) for (let wx = x + 9; wx < x + w - 12; wx += 18) c.fillRect(wx, wy, 9, 12);
  }
  return night;
}
/** how far along each transition tells most about itself while still (0..1) */
const TR_STILL: Record<string, number> = { 'dip-black': 0.36, 'dip-white': 0.38, 'cover-left': 0.45, 'zoom-in': 0.55, 'zoom-out': 0.36, circle: 0.42, heart: 0.38, star: 0.4, diamond: 0.42, clock: 0.42, blur: 0.47, spin: 0.4, 'zoom-through': 0.4, glitch: 0.47 };
const TR_BEFORE = 0.2, TR_LEN = 1, TR_LOOP = 1.8; // first picture, change, then the second picture for a moment
/** a magnifier with + or −: still, the two zooms look too much like a plain dissolve */
function zoomSign(c: CanvasRenderingContext2D, W: number, H: number, plus: boolean) {
  const r = H * 0.15, x = W / 2 - r * 0.3, y = H / 2 - r * 0.3;
  const sign = () => {
    c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2);
    c.moveTo(x + r * 0.71, y + r * 0.71); c.lineTo(x + r * 1.55, y + r * 1.55);
    c.moveTo(x - r * 0.45, y); c.lineTo(x + r * 0.45, y);
    if (plus) { c.moveTo(x, y - r * 0.45); c.lineTo(x, y + r * 0.45); }
    c.stroke();
  };
  c.save();
  c.fillStyle = 'rgba(0,0,0,.45)'; c.beginPath(); c.arc(W / 2, H / 2, r * 2, 0, Math.PI * 2); c.fill();
  c.lineCap = 'round'; c.strokeStyle = '#fff'; c.lineWidth = r * 0.26; sign();
  c.restore();
}
export function TransitionTile({ type, w = 88, h = 66 }: { type: string; w?: number; h?: number }) {
  const still = TR_BEFORE + TR_LEN * (TR_STILL[type] ?? 0.5);
  const { ref, start, stop } = useTileCanvas((ctx, W, H, t) => {
    const p = makeProject('', W, H);
    const v = makeTrack('video');
    v.clips = [
      makeClip({ duration: TR_BEFORE, mediaId: 'a', fit: 'fill' }),
      makeClip({ start: TR_BEFORE, duration: 99, mediaId: 'b', fit: 'fill', transition: { type, duration: TR_LEN } }),
    ];
    p.tracks = [v];
    renderFrame(ctx, p, t % TR_LOOP, { visual: (c) => ({ img: c.mediaId === 'a' ? sampleScene() : nightScene(), w: 320, h: 240 }) });
    if (t === still && (type === 'zoom-in' || type === 'zoom-out')) zoomSign(ctx, W, H, type === 'zoom-in');
  }, w, h, () => Promise.resolve(), [type], still);
  return <canvas ref={ref} className="look-canvas" style={{ width: '100%', aspectRatio: `${w}/${h}` }} onPointerEnter={start} onPointerLeave={stop} />;
}

export function GroupChips({ groups, value, onChange }: { groups: string[]; value: string; onChange: (g: string) => void }) {
  return (
    <div className="group-chips">
      {groups.map((g) => <button key={g} className={g === value ? 'on' : ''} onClick={() => onChange(g)}>{g}</button>)}
    </div>
  );
}
