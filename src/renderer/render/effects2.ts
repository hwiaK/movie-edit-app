// More screen effects: floating shapes, light, split screens, retro looks and movement. All drawn by the app itself.
// Everything depends only on the time inside the effect, so preview and export match frame by frame.
import { clamp, easeOut } from '../lib/util';
import { Ctx, drawShape, drawSprite, glossySprite, rnd, shapePath } from './shapes';

type Src = OffscreenCanvas;
const TAU = Math.PI * 2;

/** a shape as a clipping path at a place on the screen */
export function effectShape(c: Ctx, kind: string, x: number, y: number, r: number) {
  c.translate(x, y);
  shapePath(c, kind, r);
  c.translate(-x, -y);
}

const small: Record<string, OffscreenCanvas> = {};
function smallCopy(src: Src, w: number, h: number, name: string) {
  let c = small[name];
  if (!c || c.width !== w || c.height !== h) c = small[name] = new OffscreenCanvas(w, h);
  const x = c.getContext('2d')!;
  x.clearRect(0, 0, w, h);
  x.imageSmoothingQuality = 'high';
  x.drawImage(src, 0, 0, w, h);
  return c;
}

/** draws the effect and returns true, or false when it isn't one of these */
export function applyEffect2(ctx: Ctx, type: string, s: number, lt: number, dur: number, W: number, H: number, snap: () => Src, noise: () => Src): boolean {
  const S = Math.min(W, H), u = S / 1080;
  // gently in at the start and out at the end, so shapes don't blink on and off
  const edge = clamp(Math.min(lt / 0.35, (dur - lt) / 0.35), 0, 1);
  const count = (n: number) => Math.max(3, Math.round(n * (0.3 + s) * (W * H > S * S * 1.5 ? 1.25 : 1)));
  /** things that keep rising (dir -1) or falling (dir 1) and swaying */
  const stream = (n: number, dir: 1 | -1, speed: number, sway: number, seed: number, draw: (x: number, y: number, i: number, r: number) => void) => {
    for (let i = 0; i < n; i++) {
      const a = rnd(i * 3.1 + seed), b = rnd(i * 5.7 + seed), c = rnd(i * 7.9 + seed);
      const m = 140 * u;
      const pos = (a + lt * speed * (0.6 + c * 0.8)) % 1;
      const y = dir > 0 ? pos * (H + 2 * m) - m : H + m - pos * (H + 2 * m);
      draw(b * W + Math.sin(lt * (0.8 + a) + i) * sway * S, y, i, c);
    }
  };
  const redraw = (fn: (copy: Src) => void) => {
    const copy = snap();
    ctx.save();
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    fn(copy);
    ctx.restore();
  };
  /** the whole picture turned, moved and zoomed a little */
  const camera = (dx: number, dy: number, zoom: number, rot: number) => redraw((copy) => {
    ctx.translate(W / 2 + dx, H / 2 + dy); ctx.rotate(rot); ctx.scale(zoom, zoom); ctx.drawImage(copy, -W / 2, -H / 2);
  });
  const cover = (copy: Src, x: number, y: number, w: number, h: number) => {
    const k = Math.max(w / W, h / H), sw = w / k, sh = h / k;
    ctx.drawImage(copy, (W - sw) / 2, (H - sh) / 2, sw, sh, x, y, w, h);
  };
  const vignette = (color: string, a: number, from = 0.3) => {
    const g = ctx.createRadialGradient(W / 2, H / 2, S * from, W / 2, H / 2, Math.hypot(W, H) * 0.55);
    g.addColorStop(0, `rgba(${color},0)`); g.addColorStop(1, `rgba(${color},${a.toFixed(3)})`);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  };
  ctx.save();
  switch (type) {
    // ---- floating shapes
    case 'hearts-float': {
      const imgs = [glossySprite('heart', '#ffb3cf', '#ff2f7d', '#b3003f'), glossySprite('heart', '#ffd6e6', '#ff6fa8', '#d61f6b'), glossySprite('heart', '#ff9a9a', '#f01f3c', '#8f0019')];
      ctx.globalAlpha = edge;
      stream(count(20), -1, 0.16, 0.05, 1, (x, y, i, r) => drawSprite(ctx, imgs[i % 3], x, y, S * (0.022 + r * r * 0.085), Math.sin(lt * 1.3 + i) * 0.35, 0.72 + 0.28 * Math.cos(lt * 1.1 + i * 2)));
      break;
    }
    case 'hearts-burst': {
      const imgs = [glossySprite('heart', '#ffb3cf', '#ff2f7d', '#b3003f'), glossySprite('heart', '#ffe0ee', '#ff8fbd', '#e0457f')];
      const cyc = lt % 1.6, n = count(26);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU + rnd(i) * 0.5, d = easeOut(clamp(cyc / 1.1, 0, 1)) * S * (0.35 + rnd(i * 2.2) * 0.5);
        const k = clamp(cyc / 0.15, 0, 1), al = 1 - clamp((cyc - 0.8) / 0.7, 0, 1);
        if (al > 0) drawSprite(ctx, imgs[i % 2], W / 2 + Math.cos(a) * d, H / 2 + Math.sin(a) * d + cyc * cyc * S * 0.08, S * (0.02 + rnd(i * 4) * 0.045) * k, rnd(i * 3) - 0.5, 1, al);
      }
      break;
    }
    case 'petals': {
      ctx.globalAlpha = edge * 0.95;
      const c = ['#ffc9dc', '#ffb0cb', '#ffe3ec'];
      stream(count(38), 1, 0.13, 0.08, 9, (x, y, i, r) => drawShape(ctx, 'petal', x + y * 0.18 - W * 0.08, y, S * (0.011 + r * 0.014), c[i % 3], lt * (0.8 + r) + i, 0.35 + 0.65 * Math.abs(Math.cos(lt * 1.7 + i))));
      break;
    }
    case 'leaves': {
      ctx.globalAlpha = edge;
      const c = ['#e8590c', '#f08c00', '#c92a2a', '#d9a406'];
      stream(count(24), 1, 0.12, 0.1, 21, (x, y, i, r) => drawShape(ctx, 'leaf', x, y, S * (0.018 + r * 0.02), c[i % 4], lt * (0.9 + r) + i, 0.3 + 0.7 * Math.abs(Math.cos(lt * 1.4 + i)), 'rgba(80,30,0,0.35)', 2 * u));
      break;
    }
    case 'confetti': {
      ctx.globalAlpha = edge;
      const c = ['#ff4d6d', '#ffd43b', '#4dabf7', '#51cf66', '#b197fc', '#ff922b'];
      stream(count(95), 1, 0.3, 0.04, 33, (x, y, i, r) => {
        ctx.save(); ctx.translate(x, y); ctx.rotate(lt * (2 + r * 3) + i); ctx.scale(1, Math.cos(lt * (4 + r * 4) + i));
        ctx.fillStyle = c[i % 6];
        const z = S * (0.007 + r * 0.008);
        if (i % 4 === 0) { ctx.beginPath(); ctx.arc(0, 0, z, 0, TAU); ctx.fill(); } else ctx.fillRect(-z, -z * 0.55, z * 2, z * 1.1);
        ctx.restore();
      });
      break;
    }
    case 'bubbles':
      ctx.globalAlpha = edge;
      stream(count(24), -1, 0.13, 0.04, 45, (x, y, i, r) => {
        const z = S * (0.015 + r * r * 0.06);
        const g = ctx.createRadialGradient(x - z * 0.3, y - z * 0.3, z * 0.1, x, y, z);
        g.addColorStop(0, 'rgba(255,255,255,0.12)'); g.addColorStop(0.72, 'rgba(200,235,255,0.1)'); g.addColorStop(0.92, i % 2 ? 'rgba(255,190,240,0.5)' : 'rgba(170,235,255,0.55)'); g.addColorStop(1, 'rgba(255,255,255,0.75)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, z, 0, TAU); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.beginPath(); ctx.ellipse(x - z * 0.42, y - z * 0.45, z * 0.2, z * 0.11, -0.7, 0, TAU); ctx.fill();
      });
      break;
    case 'notes': {
      ctx.globalAlpha = edge;
      const c = ['#ffffff', '#ffd43b', '#ff8fb8', '#91e5ff'];
      stream(count(18), -1, 0.17, 0.06, 57, (x, y, i, r) => drawShape(ctx, 'note', x, y, S * (0.026 + r * 0.03), c[i % 4], Math.sin(lt * 2 + i) * 0.3, 1, 'rgba(0,0,0,0.35)', 5 * u));
      break;
    }
    case 'sparkles':
      for (let i = 0, n = count(34); i < n; i++) {
        const per = 0.9 + rnd(i) * 0.9, ph = lt / per + rnd(i * 2.1), k = Math.sin((ph % 1) * Math.PI), id = i * 13 + Math.floor(ph) * 7;
        const x = rnd(id) * W, y = rnd(id + 0.5) * H, r = S * (0.012 + rnd(id + 0.9) * 0.035) * k;
        if (r < 0.5) continue;
        ctx.shadowColor = i % 3 ? '#fff2b0' : '#ffd1ec'; ctx.shadowBlur = r * 0.9;
        drawShape(ctx, 'sparkle', x, y, r, '#ffffff', 0, 1);
      }
      break;
    case 'gold-dust':
      ctx.globalCompositeOperation = 'lighter';
      stream(count(150), 1, 0.05, 0.03, 71, (x, y, i, r) => {
        ctx.globalAlpha = edge * (0.25 + 0.75 * Math.abs(Math.sin(lt * (1.5 + r * 2) + i)));
        ctx.fillStyle = i % 3 ? '#ffcf5c' : '#fff0c2';
        ctx.beginPath(); ctx.arc(x, y, S * (0.0018 + r * r * 0.0066), 0, TAU); ctx.fill();
      });
      break;
    case 'fireflies':
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0, n = count(26); i < n; i++) {
        const x = (rnd(i) + Math.sin(lt * 0.5 + i) * 0.05) * W, y = (rnd(i * 2.3) + Math.cos(lt * 0.42 + i * 1.7) * 0.06) * H;
        const a = edge * Math.pow(Math.abs(Math.sin(lt * 1.1 + i * 2)), 2), r = S * (0.012 + rnd(i * 3) * 0.016);
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, `rgba(255,255,200,${a})`); g.addColorStop(0.25, `rgba(214,255,110,${a * 0.6})`); g.addColorStop(1, 'rgba(160,255,60,0)');
        ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
      }
      break;
    case 'bokeh': {
      ctx.globalCompositeOperation = 'screen';
      const c = ['255,190,120', '255,140,170', '150,200,255', '255,235,180'];
      for (let i = 0, n = count(20); i < n; i++) {
        const x = ((rnd(i) + lt * 0.012 * (1 + rnd(i * 4))) % 1.1) * W, y = (rnd(i * 2.7) + Math.sin(lt * 0.4 + i) * 0.03) * H, r = S * (0.03 + rnd(i * 5) * 0.075);
        const a = edge * (0.16 + 0.2 * Math.abs(Math.sin(lt * 0.8 + i)));
        const g = ctx.createRadialGradient(x, y, r * 0.2, x, y, r);
        g.addColorStop(0, `rgba(${c[i % 4]},${a * 0.7})`); g.addColorStop(0.88, `rgba(${c[i % 4]},${a})`); g.addColorStop(1, `rgba(${c[i % 4]},0)`);
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
      }
      break;
    }
    case 'shooting-stars':
      ctx.globalCompositeOperation = 'screen';
      for (let i = 0, n = Math.round(4 + 7 * s); i < n; i++) {
        const per = 1.1 + rnd(i) * 1.3, ph = lt / per + rnd(i * 3), k = ph % 1, id = i * 17 + Math.floor(ph) * 5;
        const x = (rnd(id) * 1.3 + 0.1) * W - k * W * 0.7, y = rnd(id + 0.4) * H * 0.55 + k * H * 0.4, len = S * 0.24 * Math.sin(k * Math.PI);
        const g = ctx.createLinearGradient(x, y, x + len, y - len * 0.6);
        g.addColorStop(0, 'rgba(255,255,255,0.95)'); g.addColorStop(1, 'rgba(160,200,255,0)');
        ctx.strokeStyle = g; ctx.lineWidth = 7 * u; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + len, y - len * 0.6); ctx.stroke();
        drawShape(ctx, 'sparkle', x, y, 15 * u * Math.sin(k * Math.PI), '#fff');
      }
      break;
    case 'fireworks': {
      ctx.globalCompositeOperation = 'lighter';
      const c = ['255,90,120', '255,205,80', '110,200,255', '150,255,150', '215,140,255'];
      for (let b = 0, n = Math.round(2 + 4 * s); b < n; b++) {
        const per = 1.5, ph = lt / per + b / n, k = ph % 1, id = b * 11 + Math.floor(ph) * 3;
        const x = (0.15 + rnd(id) * 0.7) * W, y = (0.12 + rnd(id + 0.3) * 0.4) * H, R = S * (0.16 + rnd(id + 0.6) * 0.14) * easeOut(k), col = c[id % 5];
        for (let i = 0; i < 44; i++) {
          const a = (i / 44) * TAU, q = R * (i % 2 ? 1 : 0.62), px = x + Math.cos(a) * q, py = y + Math.sin(a) * q + k * k * S * 0.06;
          const al = (1 - k) * (0.6 + 0.4 * Math.sin(lt * 30 + i));
          ctx.strokeStyle = `rgba(${col},${al.toFixed(3)})`; ctx.lineWidth = 6 * u;
          ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * q * 0.72, y + Math.sin(a) * q * 0.72 + k * k * S * 0.045); ctx.lineTo(px, py); ctx.stroke();
          ctx.fillStyle = `rgba(${col},${al.toFixed(3)})`; ctx.beginPath(); ctx.arc(px, py, 6 * u, 0, TAU); ctx.fill();
        }
      }
      break;
    }
    // ---- emphasis
    case 'speed-lines': {
      const fr = Math.floor(lt * 14), R = Math.hypot(W, H) * 0.56;
      ctx.translate(W / 2, H / 2);
      ctx.fillStyle = `rgba(255,255,255,${(0.55 + 0.4 * s).toFixed(2)})`;
      for (let i = 0; i < 90; i++) {
        const a = (i / 90) * TAU + rnd(fr * 3 + i) * 0.06, r0 = R * (0.62 - 0.16 * s + rnd(fr * 7 + i * 1.3) * 0.26), w = 0.006 + rnd(fr + i * 2.1) * 0.014;
        ctx.beginPath(); ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0); ctx.lineTo(Math.cos(a - w) * R * 1.05, Math.sin(a - w) * R * 1.05); ctx.lineTo(Math.cos(a + w) * R * 1.05, Math.sin(a + w) * R * 1.05); ctx.fill();
      }
      break;
    }
    case 'zoom-blur': {
      const k = Math.exp(-(lt % 1.2) * 3.2) * s;
      if (k < 0.01) break;
      const copy = snap();
      for (let i = 1; i <= 9; i++) {
        const z = 1 + k * 0.05 * i;
        ctx.globalAlpha = 1 / (i + 1);
        ctx.drawImage(copy, W / 2 - (W * z) / 2, H / 2 - (H * z) / 2, W * z, H * z);
      }
      break;
    }
    case 'punch': { // one strong hit at the start, then settles
      const k = Math.exp(-lt * 7) * Math.cos(lt * 26);
      camera(0, 0, 1 + 0.28 * s * Math.max(k, 0), 0.05 * s * k);
      break;
    }
    case 'spotlight': {
      const x = W * (0.5 + 0.02 * Math.sin(lt)), y = H * 0.46, r = S * 0.4;
      const g = ctx.createRadialGradient(x, y, r * 0.72, x, y, r * 1.25);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(0,0,0,${(0.35 + 0.6 * s) * edge})`);
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      break;
    }
    case 'lightning': {
      const per = 1.3, ph = lt % per, id = Math.floor(lt / per);
      const f = ph < 0.08 ? 1 : ph < 0.14 ? 0.15 : ph < 0.24 ? 0.8 : Math.max(0, 0.8 - (ph - 0.24) * 3);
      ctx.fillStyle = `rgba(15,20,50,${(0.4 * s).toFixed(2)})`; ctx.fillRect(0, 0, W, H);
      if (f <= 0) break;
      ctx.fillStyle = `rgba(215,225,255,${(0.5 * f * s).toFixed(3)})`; ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = `rgba(255,255,255,${f})`; ctx.shadowColor = '#9db7ff'; ctx.shadowBlur = 40 * u; ctx.lineJoin = 'round';
      let x = W * (0.2 + rnd(id * 3.3) * 0.6), y = 0;
      const bolt = (x0: number, y0: number, yEnd: number, w: number, seed: number) => {
        ctx.lineWidth = w * u; ctx.beginPath(); ctx.moveTo(x0, y0);
        for (let i = 1; y0 < yEnd; i++) { x0 += (rnd(seed + i) - 0.5) * S * 0.13; y0 += S * 0.055; ctx.lineTo(x0, y0); if (i === 4) { x = x0; y = y0; } }
        ctx.stroke();
      };
      bolt(x, 0, H * 0.8, 8, id * 31); bolt(x, y, y + H * 0.28, 4, id * 31 + 500);
      break;
    }
    case 'invert-flash':
      if (lt % 0.7 < 0.12) { ctx.globalCompositeOperation = 'difference'; ctx.globalAlpha = s < 0.99 ? 0.5 + s / 2 : 1; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H); }
      break;
    case 'blink': { // an eye opening
      const k = lt < 0.25 ? lt / 0.25 * 0.5 : lt < 0.4 ? 0.5 - ((lt - 0.25) / 0.15) * 0.45 : clamp(0.05 + (lt - 0.4) / 0.45, 0, 1);
      if (k >= 1) break;
      const copy = snap();
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
      ctx.beginPath(); ctx.ellipse(W / 2, H / 2, W * (0.6 + k * 0.6), Math.max(0.5, H * 0.95 * k), 0, 0, TAU); ctx.clip();
      ctx.filter = `blur(${((1 - k) * 16 * u).toFixed(1)}px)`; ctx.drawImage(copy, 0, 0);
      break;
    }
    // ---- light and colour
    case 'neon-frame': {
      const m = S * 0.045, hue = (lt * 70) % 360;
      ctx.lineJoin = 'round';
      const g = ctx.createLinearGradient(0, 0, W, H);
      for (let i = 0; i <= 4; i++) g.addColorStop(i / 4, `hsl(${(hue + i * 70) % 360},100%,62%)`);
      ctx.strokeStyle = g; ctx.shadowColor = `hsl(${hue},100%,60%)`; ctx.shadowBlur = 60 * u * (0.4 + s);
      for (const w of [16, 9]) { ctx.lineWidth = w * u; ctx.beginPath(); ctx.roundRect(m, m, W - 2 * m, H - 2 * m, S * 0.05); ctx.stroke(); }
      ctx.shadowColor = 'transparent'; ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 3 * u; ctx.stroke();
      break;
    }
    case 'rainbow': {
      ctx.globalCompositeOperation = 'soft-light'; ctx.globalAlpha = 0.9 * s;
      const d = lt * 0.18, g = ctx.createLinearGradient(0, 0, W, H);
      for (let i = 0; i <= 6; i++) g.addColorStop(i / 6, `hsl(${((i / 6 + d) * 360) % 360},100%,60%)`);
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      break;
    }
    case 'disco': {
      const c = ['255,40,120', '40,160,255', '255,200,40', '120,60,255', '40,255,160'];
      ctx.globalCompositeOperation = 'screen';
      for (let i = 0; i < 5; i++) {
        const a = Math.sin(lt * (1.1 + i * 0.23) + i * 1.8) * 0.75 + Math.PI / 2, x = W * (0.1 + i * 0.2), L = Math.hypot(W, H), hit = 0.55 + 0.45 * Math.sin(lt * 12 + i);
        const g = ctx.createRadialGradient(x, 0, 0, x, 0, L);
        g.addColorStop(0, `rgba(${c[i]},${(0.75 * s * hit).toFixed(3)})`); g.addColorStop(1, `rgba(${c[i]},0)`);
        ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(x, 0); ctx.arc(x, 0, L, a - 0.13, a + 0.13); ctx.fill();
      }
      break;
    }
    case 'sunbeam':
      ctx.globalCompositeOperation = 'screen'; ctx.filter = `blur(${(14 * u).toFixed(1)}px)`;
      for (let i = 0; i < 7; i++) {
        const a = 0.35 + i * 0.17 + Math.sin(lt * 0.35 + i) * 0.03, w = 0.03 + rnd(i) * 0.05, L = Math.hypot(W, H) * 1.1;
        const g = ctx.createRadialGradient(-S * 0.1, -S * 0.1, 0, -S * 0.1, -S * 0.1, L);
        g.addColorStop(0, `rgba(255,232,170,${(0.7 * s * (0.6 + 0.4 * Math.sin(lt * 0.9 + i * 2))).toFixed(3)})`); g.addColorStop(1, 'rgba(255,220,150,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(-S * 0.1, -S * 0.1); ctx.arc(-S * 0.1, -S * 0.1, L, a - w, a + w); ctx.fill();
      }
      break;
    case 'fog':
      ctx.globalCompositeOperation = 'screen';
      for (let i = 0; i < 9; i++) {
        const w = S * (0.55 + rnd(i) * 0.5), x = (((rnd(i * 2) + lt * 0.03 * (i % 2 ? 1 : -1)) % 1) + 1) % 1 * (W + 2 * w) - w, y = H * (0.45 + rnd(i * 3) * 0.6);
        const g = ctx.createRadialGradient(x, y, 0, x, y, w);
        g.addColorStop(0, `rgba(215,222,232,${(0.42 * s * edge).toFixed(3)})`); g.addColorStop(1, 'rgba(215,222,232,0)');
        ctx.fillStyle = g; ctx.fillRect(x - w, y - w, w * 2, w * 2);
      }
      break;
    // ---- split screens
    case 'mirror': {
      const copy = snap();
      ctx.translate(W, 0); ctx.scale(-1, 1);
      ctx.drawImage(copy, 0, 0, W / 2, H, 0, 0, W / 2, H);
      break;
    }
    case 'split2': redraw((c) => { if (W > H) { cover(c, 0, 0, W / 2, H); cover(c, W / 2, 0, W / 2, H); } else { cover(c, 0, 0, W, H / 2); cover(c, 0, H / 2, W, H / 2); } }); break;
    case 'split3': redraw((c) => { for (let i = 0; i < 3; i++) { ctx.filter = i === 1 ? 'none' : `grayscale(${s})`; if (W > H) cover(c, (i * W) / 3, 0, W / 3, H); else cover(c, 0, (i * H) / 3, W, H / 3); } }); break;
    case 'split4': redraw((c) => { for (let i = 0; i < 4; i++) cover(c, (i % 2) * W / 2, Math.floor(i / 2) * H / 2, W / 2, H / 2); }); break;
    case 'split9': redraw((c) => { const n = lt < 0.9 ? Math.floor(lt / 0.1) + 1 : 9; for (let i = 0; i < n; i++) cover(c, (i % 3) * W / 3, Math.floor(i / 3) * H / 3, W / 3, H / 3); }); break;
    case 'kaleido': redraw((c) => {
      const n = 8, R = Math.hypot(W, H) / 2;
      ctx.translate(W / 2, H / 2); ctx.rotate(lt * 0.25);
      for (let i = 0; i < n; i++) {
        ctx.save(); ctx.rotate((i * TAU) / n); if (i % 2) ctx.scale(1, -1);
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, R, -Math.PI / n - 0.004, Math.PI / n + 0.004); ctx.closePath(); ctx.clip();
        ctx.rotate(-lt * 0.15); const z = (R * 2.05) / S; ctx.drawImage(c, (-W * z) / 2, (-H * z) / 2, W * z, H * z); ctx.restore();
      }
    }); break;
    // ---- retro
    case 'glitch': {
      const fr = Math.floor(lt * 12);
      if (rnd(fr * 1.7) > 0.35 + 0.55 * s) break;
      const copy = snap();
      for (let i = 0, n = Math.round(5 + 9 * s); i < n; i++) {
        const y = rnd(fr * 3 + i) * H, h = (0.01 + rnd(fr * 5 + i) * 0.07) * H, dx = (rnd(fr * 7 + i) - 0.5) * W * 0.16 * s;
        ctx.drawImage(copy, 0, y, W, h, dx, y, W, h);
        if (i % 3 === 0) { ctx.save(); ctx.globalCompositeOperation = 'screen'; ctx.fillStyle = i % 2 ? 'rgba(255,0,90,0.45)' : 'rgba(0,240,255,0.45)'; ctx.fillRect(dx, y, W, h * 0.6); ctx.restore(); }
      }
      break;
    }
    case 'pixel': {
      const copy = snap(), n = Math.max(6, S * (0.008 + 0.035 * s));
      const c = smallCopy(copy, Math.max(2, Math.round(W / n)), Math.max(2, Math.round(H / n)), 'pixel');
      ctx.imageSmoothingEnabled = false; ctx.drawImage(c, 0, 0, W, H);
      break;
    }
    case 'halftone': { // comic print: strong colours and dots
      const copy = snap();
      ctx.filter = `contrast(${1 + 0.45 * s}) saturate(${1 + 0.7 * s})`; ctx.drawImage(copy, 0, 0); ctx.filter = 'none';
      const step = Math.max(4, Math.round(9 * u)), d = small.dots?.width === step * 2 ? small.dots : (small.dots = new OffscreenCanvas(step * 2, step * 2));
      const x = d.getContext('2d')!; x.clearRect(0, 0, step * 2, step * 2); x.fillStyle = '#000';
      for (const [a, b] of [[0.5, 0.5], [1.5, 1.5]]) { x.beginPath(); x.arc(a * step, b * step, step * 0.42, 0, TAU); x.fill(); }
      ctx.globalCompositeOperation = 'soft-light'; ctx.globalAlpha = 0.75 * s; ctx.fillStyle = ctx.createPattern(d, 'repeat')!; ctx.fillRect(0, 0, W, H);
      break;
    }
    case 'tv': { // curved old television
      const copy = snap(), roll = lt % 3.1 < 0.12 ? H * 0.05 : 0;
      ctx.filter = `contrast(1.15) saturate(${1 + 0.3 * s}) brightness(1.06)`;
      ctx.drawImage(copy, 0, roll); if (roll) ctx.drawImage(copy, 0, roll - H);
      ctx.filter = 'none';
      ctx.fillStyle = `rgba(0,0,0,${(0.28 * s).toFixed(3)})`;
      const st = Math.max(2, Math.round(H / 240)); for (let y = (Math.floor(lt * 30) % 2) * st; y < H; y += st * 2) ctx.fillRect(0, y, W, st);
      ctx.save(); ctx.globalCompositeOperation = 'overlay'; ctx.globalAlpha = 0.25 * s; const f = Math.floor(lt * 24); ctx.translate(-rnd(f) * 256, -rnd(f + 0.5) * 256); ctx.fillStyle = ctx.createPattern(noise(), 'repeat')!; ctx.fillRect(0, 0, W + 256, H + 256); ctx.restore();
      vignette('0,0,0', 0.75, 0.42);
      ctx.fillStyle = '#0a0a0a'; ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.roundRect(S * 0.012, S * 0.012, W - S * 0.024, H - S * 0.024, S * 0.1); ctx.fill('evenodd');
      break;
    }
    case 'rec': { // camcorder screen
      const m = S * 0.06, q = S * 0.08, t = Math.floor(lt);
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 4 * u; ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 6 * u;
      for (const [x, y, a, b] of [[m, m, 1, 1], [W - m, m, -1, 1], [m, H - m, 1, -1], [W - m, H - m, -1, -1]]) { ctx.beginPath(); ctx.moveTo(x + a * q, y); ctx.lineTo(x, y); ctx.lineTo(x, y + b * q); ctx.stroke(); }
      ctx.beginPath(); ctx.moveTo(W / 2 - 22 * u, H / 2); ctx.lineTo(W / 2 + 22 * u, H / 2); ctx.moveTo(W / 2, H / 2 - 22 * u); ctx.lineTo(W / 2, H / 2 + 22 * u); ctx.stroke();
      ctx.font = `700 ${Math.round(34 * u)}px "Galmuri11", monospace`; ctx.textBaseline = 'middle'; ctx.fillStyle = '#fff'; ctx.textAlign = 'left';
      ctx.fillText('REC', m + 74 * u, m + 42 * u);
      if (lt % 1 < 0.6) { ctx.fillStyle = '#ff2d2d'; ctx.beginPath(); ctx.arc(m + 46 * u, m + 42 * u, 13 * u, 0, TAU); ctx.fill(); ctx.fillStyle = '#fff'; }
      ctx.fillText(`00:${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`, m + 28 * u, H - m - 38 * u);
      const bx = W - m - 100 * u, by = m + 26 * u; ctx.lineWidth = 3 * u; ctx.strokeRect(bx, by, 62 * u, 30 * u); ctx.fillRect(bx + 63 * u, by + 9 * u, 6 * u, 12 * u); for (let i = 0; i < 3; i++) ctx.fillRect(bx + (6 + i * 18) * u, by + 6 * u, 13 * u, 18 * u);
      break;
    }
    case 'film-frame': {
      const b = S * 0.085, hole = b * 0.44, gap = b * 0.95, off = (lt * S * 0.12) % gap, wide = W > H;
      ctx.fillStyle = '#0c0c0c';
      if (wide) { ctx.fillRect(0, 0, W, b); ctx.fillRect(0, H - b, W, b); } else { ctx.fillRect(0, 0, b, H); ctx.fillRect(W - b, 0, b, H); }
      ctx.fillStyle = '#f1ead8';
      for (let p = -gap + off; p < (wide ? W : H) + gap; p += gap) for (const e of [b / 2, (wide ? H : W) - b / 2]) { ctx.beginPath(); if (wide) ctx.roundRect(p, e - hole / 2, hole * 1.15, hole, hole * 0.2); else ctx.roundRect(e - hole / 2, p, hole, hole * 1.15, hole * 0.2); ctx.fill(); }
      break;
    }
    case 'polaroid': redraw((c) => {
      ctx.save(); ctx.filter = `blur(${(26 * u).toFixed(1)}px) brightness(0.7)`; ctx.drawImage(c, -W * 0.05, -H * 0.05, W * 1.1, H * 1.1); ctx.restore();
      const k = easeOut(clamp(lt / 0.45, 0, 1)), w = S * 0.78, h = S * 0.92, m = S * 0.04;
      ctx.translate(W / 2, H / 2 + (1 - k) * H * 0.5); ctx.rotate(-0.05 * k);
      ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 40 * u; ctx.shadowOffsetY = 14 * u;
      ctx.fillStyle = '#fbfaf5'; ctx.fillRect(-w / 2, -h / 2, w, h); ctx.shadowColor = 'transparent';
      ctx.filter = 'contrast(0.94) saturate(0.9) sepia(0.12)'; cover(c, -w / 2 + m, -h / 2 + m, w - 2 * m, w - 2 * m);
    }); break;
    // ---- movement of the whole screen
    case 'wobble': { // under water
      const copy = snap(), n = 72, h = H / n, a = S * 0.018 * s;
      for (let i = 0; i < n; i++) { const dx = Math.sin(lt * 3.2 + i * 0.22) * a; ctx.drawImage(copy, 0, i * h, W, h + 1, dx - a, i * h, W + 2 * a, h + 1); }
      ctx.fillStyle = `rgba(60,170,220,${(0.12 * s).toFixed(3)})`; ctx.fillRect(0, 0, W, H);
      break;
    }
    case 'swing': { const a = Math.sin(lt * 3.4) * 0.06 * s; camera(0, 0, 1 + Math.abs(a) * 1.9 * (Math.max(W, H) / S) + 0.02 * s, a); break; }
    case 'float': camera(Math.sin(lt * 1.3) * S * 0.02 * s, Math.sin(lt * 1.9) * S * 0.02 * s, 1 + 0.06 * s, Math.sin(lt * 1.1) * 0.008 * s); break;
    case 'bounce': { const k = Math.abs(Math.sin(lt * 5.5)); camera(0, -k * S * 0.035 * s, 1 + 0.08 * s, 0); break; }
    case 'spin-in': { const q = easeOut(clamp(lt / 0.8, 0, 1)); if (q < 1) camera(0, 0, 0.15 + 0.85 * q, (1 - q) * -TAU); break; }
    case 'whip': { // quick side swipe at the start
      const q = clamp(lt / 0.5, 0, 1); if (q >= 1) break;
      const e = 1 - easeOut(q), copy = snap(); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
      for (let i = 0; i < 6; i++) { ctx.globalAlpha = 1 / (i + 1); const x = -((e * W + i * e * W * 0.05) % W); ctx.drawImage(copy, x, 0); ctx.drawImage(copy, x + W, 0); }
      break;
    }
    default: ctx.restore(); return false;
  }
  ctx.restore();
  return true;
}
