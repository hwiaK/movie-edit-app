import { BoardData } from '../model/types';
import { clamp, easeOut } from '../lib/util';

// Info boards (table, key points, steps, bar chart, pie chart) drawn straight onto the canvas,
// so they stay sharp at any size, export exactly like the preview and stay editable.

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export interface BoardTheme {
  id: string;
  name: string;
  bg: string;
  bgAlpha: number;
  text: string;
  sub: string;
  line: string;
  stripe: string;
  /** text shadow (for boards with no card behind them) */
  glow?: boolean;
}

export const BOARD_THEMES: BoardTheme[] = [
  { id: 'light', name: '밝게', bg: '#ffffff', bgAlpha: 0.96, text: '#1d2330', sub: '#6b7280', line: 'rgba(0,0,0,0.09)', stripe: 'rgba(0,0,0,0.035)' },
  { id: 'dark', name: '어둡게', bg: '#171a21', bgAlpha: 0.94, text: '#f3f4f6', sub: '#9aa3b2', line: 'rgba(255,255,255,0.09)', stripe: 'rgba(255,255,255,0.045)' },
  { id: 'glass', name: '반투명', bg: '#000000', bgAlpha: 0.5, text: '#ffffff', sub: 'rgba(255,255,255,0.72)', line: 'rgba(255,255,255,0.16)', stripe: 'rgba(255,255,255,0.06)' },
  { id: 'paper', name: '종이', bg: '#fbf5e9', bgAlpha: 0.97, text: '#3b2f22', sub: '#8a7560', line: 'rgba(59,47,34,0.13)', stripe: 'rgba(59,47,34,0.05)' },
  { id: 'none', name: '배경 없음', bg: '#000000', bgAlpha: 0, text: '#ffffff', sub: 'rgba(255,255,255,0.8)', line: 'rgba(255,255,255,0.35)', stripe: 'rgba(255,255,255,0.08)', glow: true },
];

export const BOARD_ACCENTS = ['#3D7BF7', '#12A58C', '#F25F4C', '#F2A93B', '#8B5CF6', '#E8508F', '#1F2937'];

const CHART_COLORS = ['#F2B134', '#E5625E', '#3DBE8B', '#9B6BDF', '#4CC3D9', '#F28FB1', '#A3A847', '#5B8DEF', '#8C6E5D'];

export const BOARD_KINDS: { id: BoardData['kind']; name: string; short: string }[] = [
  { id: 'table', name: '표', short: '표' },
  { id: 'list', name: '요점 정리', short: '요점' },
  { id: 'steps', name: '순서', short: '순서' },
  { id: 'bars', name: '막대 그래프', short: '막대' },
  { id: 'pie', name: '원 그래프', short: '원형' },
];

export function boardTheme(id: string) {
  return BOARD_THEMES.find((t) => t.id === id) ?? BOARD_THEMES[0];
}

function rgb(hex: string) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6), 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rgba(hex: string, a: number) {
  const [r, g, b] = rgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}
/** readable text colour on top of a colour */
export function onColor(hex: string) {
  const [r, g, b] = rgb(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.62 ? '#111827' : '#ffffff';
}

export function chartColors(accent: string, n: number) {
  // the accent first, then palette colours that are easy to tell apart from it
  const [ar, ag, ab] = rgb(accent);
  const far = (c: string) => { const [r, g, b] = rgb(c); return Math.hypot(r - ar, g - ag, b - ab) > 90; };
  const list = [accent, ...CHART_COLORS.filter(far)];
  return Array.from({ length: n }, (_, i) => list[i % list.length]);
}

export function numberOf(s: string | undefined) {
  const v = parseFloat(String(s ?? '').replace(/,/g, '').replace(/[^0-9.\-]/g, ''));
  return Number.isFinite(v) ? v : 0;
}

function font(b: BoardData, px: number, weight = 500) {
  return `${weight} ${px.toFixed(1)}px ${b.font}`;
}

function rr(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** splits text into lines no wider than maxW (breaks at spaces; very long words by letter) */
export function wrapText(ctx: Ctx, text: string, maxW: number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    const words = para.split(/(\s+)/).filter((w) => w.length);
    let line = '';
    const push = () => { if (line.trim() || !out.length) out.push(line.trim()); line = ''; };
    for (const w of words) {
      const test = line + w;
      if (ctx.measureText(test).width <= maxW || !line.trim()) {
        if (ctx.measureText(test).width <= maxW) { line = test; continue; }
        // a single word wider than the line: break it by letter
        for (const ch of w) {
          if (ctx.measureText(line + ch).width > maxW && line) push();
          line += ch;
        }
        continue;
      }
      push();
      line = /^\s+$/.test(w) ? '' : w;
      if (ctx.measureText(line).width > maxW) {
        const long = line; line = '';
        for (const ch of long) {
          if (ctx.measureText(line + ch).width > maxW && line) push();
          line += ch;
        }
      }
    }
    push();
  }
  return out.length ? out : [''];
}

interface Layout { w: number; h: number; draw: (ctx: Ctx, lt: number) => void }

/** how far item i has appeared (0..1) at clip-local time lt */
function appear(b: BoardData, i: number, lt: number) {
  if (!b.reveal) return 1;
  return easeOut(clamp((lt - 0.2 - i * Math.max(0.05, b.step)) / 0.4, 0, 1));
}

function withItem(ctx: Ctx, a: number, fs: number, fn: () => void) {
  if (a <= 0.001) return;
  ctx.save();
  ctx.globalAlpha *= a;
  ctx.translate(0, (1 - a) * fs * 0.6);
  fn();
  ctx.restore();
}

function layout(ctx: Ctx, b: BoardData, W: number, H: number, fs: number): Layout {
  const th = boardTheme(b.theme);
  const pad = th.bgAlpha > 0 ? fs * 0.95 : fs * 0.3;
  const maxInner = W * 0.9 - pad * 2;
  const titleFs = fs * 1.3;
  ctx.font = font(b, titleFs, 800);
  const title = b.title.trim();
  const titleLines = title ? wrapText(ctx, title, Math.min(maxInner, fs * 22)) : [];
  const titleW = titleLines.length ? Math.max(...titleLines.map((l) => ctx.measureText(l).width)) + fs * 0.6 : 0;
  const titleH = titleLines.length ? titleLines.length * titleFs * 1.25 + fs * 0.75 : 0;
  const rows = b.rows.filter((r) => r.some((c) => String(c ?? '').trim()));

  let body: { w: number; h: number; draw: (ctx: Ctx, x: number, y: number, w: number, lt: number) => void };

  if (b.kind === 'table') {
    const cols = Math.max(1, ...rows.map((r) => r.length));
    const grid = rows.map((r) => Array.from({ length: cols }, (_, j) => String(r[j] ?? '')));
    const padX = fs * 0.75, rowH = fs * 1.95;
    const colW = Array.from({ length: cols }, (_, j) => Math.max(fs * 2, ...grid.map((r, i) => {
      ctx.font = font(b, fs, i === 0 ? 800 : 500);
      return Math.max(...r[j].split('\n').map((l) => ctx.measureText(l).width));
    })) + padX * 2);
    const lineCount = grid.map((r) => Math.max(1, ...r.map((c) => c.split('\n').length)));
    const rowHs = lineCount.map((n) => rowH + (n - 1) * fs * 1.25);
    const tw = colW.reduce((a, c) => a + c, 0);
    body = {
      w: tw,
      h: rowHs.reduce((a, c) => a + c, 0),
      draw: (ctx, x, y, w, lt) => {
        const k = w / tw;
        const cw = colW.map((c) => c * k);
        let yy = y;
        grid.forEach((r, i) => {
          const h = rowHs[i];
          const a = i === 0 ? 1 : appear(b, i - 1, lt);
          withItem(ctx, a, fs, () => {
            if (i === 0) {
              ctx.fillStyle = b.accent;
              rr(ctx, x, yy, w, h, fs * 0.35);
              ctx.fill();
            } else if (i % 2 === 0) {
              ctx.fillStyle = th.stripe;
              ctx.fillRect(x, yy, w, h);
            }
            if (i > 1) {
              ctx.fillStyle = th.line;
              ctx.fillRect(x, yy, w, Math.max(1, fs * 0.04));
            }
            let xx = x;
            r.forEach((cell, j) => {
              ctx.font = font(b, fs, i === 0 ? 800 : j === 0 ? 700 : 500);
              ctx.fillStyle = i === 0 ? onColor(b.accent) : th.text;
              ctx.textAlign = j === 0 ? 'left' : 'center';
              const lines = cell.split('\n');
              const tx = j === 0 ? xx + padX : xx + cw[j] / 2;
              lines.forEach((l, li) => ctx.fillText(l, tx, yy + h / 2 + (li - (lines.length - 1) / 2) * fs * 1.25));
              xx += cw[j];
            });
          });
          yy += h;
        });
      },
    };
  } else if (b.kind === 'list' || (b.kind === 'steps' && !(W >= H && rows.length <= 5))) {
    // key points (numbered badges) or steps going down (badges joined by a line)
    const steps = b.kind === 'steps';
    const badge = fs * 1.5, gap = fs * 0.7, itemGap = steps ? fs * 0.95 : fs * 0.6;
    const textMax = Math.min(maxInner - badge - gap, fs * 24);
    const items = rows.map((r) => {
      ctx.font = font(b, fs, 600);
      const lines = wrapText(ctx, String(r[0] ?? ''), textMax);
      return { lines, w: Math.max(...lines.map((l) => ctx.measureText(l).width)), h: Math.max(badge, lines.length * fs * 1.35 + (steps ? fs * 0.85 : 0)) };
    });
    body = {
      w: badge + gap + Math.max(fs * 4, ...items.map((it) => it.w)),
      h: items.reduce((a, it) => a + it.h, 0) + Math.max(0, items.length - 1) * itemGap,
      draw: (ctx, x, y, _w, lt) => {
        let yy = y;
        const centres: number[] = [];
        items.forEach((it) => { centres.push(yy + badge / 2); yy += it.h + itemGap; });
        if (steps && items.length > 1) {
          // the line joining the step circles grows as steps appear
          const last = items.length - 1;
          let reach = 0;
          for (let i = 1; i <= last; i++) reach = Math.max(reach, i - 1 + appear(b, i, lt));
          const y1 = centres[0] + (centres[last] - centres[0]) * (reach / last);
          ctx.fillStyle = rgba(b.accent, 0.45);
          ctx.fillRect(x + badge / 2 - fs * 0.07, centres[0], fs * 0.14, Math.max(0, y1 - centres[0]));
        }
        yy = y;
        items.forEach((it, i) => {
          withItem(ctx, appear(b, i, lt), fs, () => {
            ctx.fillStyle = b.accent;
            ctx.beginPath();
            if (steps) ctx.arc(x + badge / 2, yy + badge / 2, badge / 2, 0, Math.PI * 2);
            else rr(ctx, x, yy, badge, badge, badge * 0.3);
            ctx.fill();
            ctx.fillStyle = onColor(b.accent);
            ctx.font = font(b, fs * 0.85, 800);
            ctx.textAlign = 'center';
            ctx.fillText(String(i + 1), x + badge / 2, yy + badge / 2 + fs * 0.03);
            ctx.textAlign = 'left';
            let ty = yy + badge / 2 - ((steps ? 0 : it.lines.length - 1) * fs * 1.35) / 2;
            if (steps) {
              ctx.font = font(b, fs * 0.62, 800);
              ctx.fillStyle = b.accent;
              ctx.fillText(`STEP ${i + 1}`, x + badge + gap, yy + fs * 0.32);
              ty = yy + fs * 0.85 + fs * 0.6;
            }
            ctx.font = font(b, fs, 600);
            ctx.fillStyle = th.text;
            it.lines.forEach((l, li) => ctx.fillText(l, x + badge + gap, ty + li * fs * 1.35));
          });
          yy += it.h + itemGap;
        });
      },
    };
  } else if (b.kind === 'steps') {
    // steps side by side with arrows (wide screens)
    const n = rows.length;
    const arrow = fs * 1.4;
    const boxW = Math.max(fs * 5, Math.min(fs * 8, (maxInner - arrow * (n - 1)) / Math.max(1, n)));
    const padIn = fs * 0.5;
    const items = rows.map((r) => {
      ctx.font = font(b, fs * 0.9, 600);
      return wrapText(ctx, String(r[0] ?? ''), boxW - padIn * 2);
    });
    const circle = fs * 1.5;
    const boxH = padIn * 2 + circle + fs * 0.5 + Math.max(1, ...items.map((l) => l.length)) * fs * 1.2;
    body = {
      w: n * boxW + (n - 1) * arrow,
      h: boxH,
      draw: (ctx, x, y, _w, lt) => {
        items.forEach((lines, i) => {
          const bx = x + i * (boxW + arrow);
          withItem(ctx, appear(b, i, lt), fs, () => {
            ctx.fillStyle = rgba(b.accent, th.bgAlpha > 0 ? 0.12 : 0.35);
            rr(ctx, bx, y, boxW, boxH, fs * 0.45);
            ctx.fill();
            ctx.fillStyle = b.accent;
            ctx.beginPath();
            ctx.arc(bx + boxW / 2, y + padIn + circle / 2, circle / 2, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = onColor(b.accent);
            ctx.font = font(b, fs * 0.85, 800);
            ctx.textAlign = 'center';
            ctx.fillText(String(i + 1), bx + boxW / 2, y + padIn + circle / 2 + fs * 0.03);
            ctx.fillStyle = th.text;
            ctx.font = font(b, fs * 0.9, 600);
            lines.forEach((l, li) => ctx.fillText(l, bx + boxW / 2, y + padIn + circle + fs * 0.5 + fs * 0.6 + li * fs * 1.2));
            if (i < n - 1) {
              const ax = bx + boxW + arrow / 2, ay = y + boxH / 2, s = fs * 0.32;
              ctx.strokeStyle = b.accent;
              ctx.lineWidth = fs * 0.14;
              ctx.lineCap = 'round';
              ctx.lineJoin = 'round';
              ctx.beginPath();
              ctx.moveTo(ax - s * 0.6, ay - s);
              ctx.lineTo(ax + s * 0.5, ay);
              ctx.lineTo(ax - s * 0.6, ay + s);
              ctx.stroke();
            }
          });
        });
      },
    };
  } else if (b.kind === 'bars') {
    const data = rows.map((r) => ({ label: String(r[0] ?? ''), shown: String(r[1] ?? ''), v: Math.max(0, numberOf(r[1])) }));
    const max = Math.max(1e-9, ...data.map((d) => d.v));
    ctx.font = font(b, fs, 600);
    const labelW = Math.max(fs, ...data.map((d) => ctx.measureText(d.label).width));
    ctx.font = font(b, fs * 0.9, 800);
    const valW = Math.max(fs, ...data.map((d) => ctx.measureText(d.shown).width));
    const gap = fs * 0.6;
    const barMax = Math.max(fs * 6, Math.min(fs * 14, maxInner - labelW - valW - gap * 2));
    const rowH = fs * 1.75;
    const colors = data.map((d) => (d.v === max ? b.accent : rgba(b.accent, 0.55)));
    body = {
      w: labelW + gap + barMax + gap + valW,
      h: data.length * rowH,
      draw: (ctx, x, y, _w, lt) => {
        data.forEach((d, i) => {
          const a = appear(b, i, lt);
          if (a <= 0.001) return;
          const cy = y + i * rowH + rowH / 2;
          ctx.save();
          ctx.globalAlpha *= Math.min(1, a * 2);
          ctx.font = font(b, fs, 600);
          ctx.fillStyle = th.text;
          ctx.textAlign = 'right';
          ctx.fillText(d.label, x + labelW, cy);
          ctx.fillStyle = th.stripe;
          rr(ctx, x + labelW + gap, cy - fs * 0.5, barMax, fs, fs * 0.3);
          ctx.fill();
          const bw = Math.max(fs * 0.3, (barMax * d.v) / max) * a;
          ctx.fillStyle = colors[i];
          rr(ctx, x + labelW + gap, cy - fs * 0.5, bw, fs, fs * 0.3);
          ctx.fill();
          ctx.font = font(b, fs * 0.9, 800);
          ctx.textAlign = 'left';
          ctx.fillStyle = th.text;
          ctx.globalAlpha *= a;
          ctx.fillText(d.shown, x + labelW + gap + bw + gap * 0.6, cy);
          ctx.restore();
        });
      },
    };
  } else {
    // pie (donut) with a legend beside it, or under it on tall screens
    const data = rows.map((r) => ({ label: String(r[0] ?? ''), v: Math.max(0, numberOf(r[1])) }));
    const sum = data.reduce((a, d) => a + d.v, 0) || 1;
    const colors = chartColors(b.accent, data.length);
    const R = fs * 4.2;
    const lineH = fs * 1.55;
    ctx.font = font(b, fs, 600);
    const pctOf = (v: number) => `${Math.round((v / sum) * 100)}%`;
    const legW = fs * 1.2 + Math.max(fs * 3, ...data.map((d) => ctx.measureText(`${d.label}  ${pctOf(d.v)}`).width));
    const side = W >= H;
    const legH = data.length * lineH;
    body = {
      w: side ? R * 2 + fs * 1.6 + legW : Math.max(R * 2, legW),
      h: side ? Math.max(R * 2, legH) : R * 2 + fs * 1.2 + legH,
      draw: (ctx, x, y, w, lt) => {
        const cx = side ? x + R : x + w / 2;
        const cy = side ? y + Math.max(R, legH / 2) : y + R;
        let a0 = -Math.PI / 2;
        data.forEach((d, i) => {
          const sweep = (d.v / sum) * Math.PI * 2;
          const a = appear(b, i, lt);
          if (a > 0.001 && sweep > 0) {
            ctx.fillStyle = colors[i];
            ctx.beginPath();
            ctx.arc(cx, cy, R, a0, a0 + sweep * a);
            ctx.arc(cx, cy, R * 0.56, a0 + sweep * a, a0, true);
            ctx.closePath();
            ctx.fill();
          }
          a0 += sweep;
        });
        const lx = side ? x + R * 2 + fs * 1.6 : x + (w - legW) / 2;
        const ly = side ? cy - legH / 2 : y + R * 2 + fs * 1.2;
        data.forEach((d, i) => {
          withItem(ctx, appear(b, i, lt), fs, () => {
            const yy = ly + i * lineH + lineH / 2;
            ctx.fillStyle = colors[i];
            rr(ctx, lx, yy - fs * 0.35, fs * 0.7, fs * 0.7, fs * 0.18);
            ctx.fill();
            ctx.textAlign = 'left';
            ctx.font = font(b, fs, 600);
            ctx.fillStyle = th.text;
            ctx.fillText(d.label, lx + fs * 1.2, yy);
            const lw = ctx.measureText(d.label + '  ').width;
            ctx.font = font(b, fs, 800);
            ctx.fillStyle = th.sub;
            ctx.fillText(pctOf(d.v), lx + fs * 1.2 + lw, yy);
          });
        });
      },
    };
  }

  const innerW = Math.max(body.w, titleW, fs * 6);
  const w = innerW + pad * 2;
  const h = pad * 2 + titleH + body.h;
  return {
    w, h,
    draw: (ctx, lt) => {
      ctx.save();
      ctx.textBaseline = 'middle';
      const x0 = -w / 2, y0 = -h / 2;
      if (th.bgAlpha > 0) {
        if (th.bgAlpha > 0.6) {
          ctx.shadowColor = 'rgba(0,0,0,0.28)';
          ctx.shadowBlur = fs * 0.9;
          ctx.shadowOffsetY = fs * 0.25;
        }
        ctx.fillStyle = rgba(th.bg, th.bgAlpha);
        rr(ctx, x0, y0, w, h, fs * 0.6);
        ctx.fill();
        ctx.shadowColor = 'transparent';
        ctx.shadowBlur = 0;
        ctx.shadowOffsetY = 0;
      }
      if (th.glow) {
        ctx.shadowColor = 'rgba(0,0,0,0.6)';
        ctx.shadowBlur = fs * 0.25;
        ctx.shadowOffsetY = fs * 0.05;
      }
      if (titleLines.length) {
        ctx.fillStyle = b.accent;
        rr(ctx, x0 + pad, y0 + pad + titleFs * 0.15, fs * 0.22, titleLines.length * titleFs * 1.25 - titleFs * 0.3, fs * 0.11);
        ctx.fill();
        ctx.font = font(b, titleFs, 800);
        ctx.fillStyle = th.text;
        ctx.textAlign = 'left';
        titleLines.forEach((l, i) => ctx.fillText(l, x0 + pad + fs * 0.6, y0 + pad + titleFs * 0.625 + i * titleFs * 1.25));
      }
      body.draw(ctx, x0 + pad + (innerW - body.w) / 2 * (b.kind === 'table' ? 0 : 1), y0 + pad + titleH, b.kind === 'table' ? innerW : body.w, lt);
      ctx.restore();
    },
  };
}

/** lays the board out at its size, shrinking it until it fits on the screen */
export function boardLayout(ctx: Ctx, b: BoardData, W: number, H: number): Layout {
  let fs = (b.size * Math.min(W, H)) / 1080;
  let l = layout(ctx, b, W, H, fs);
  for (let i = 0; i < 3; i++) {
    const k = Math.min(1, (W * 0.94) / l.w, (H * 0.94) / l.h);
    if (k > 0.985) break;
    fs *= k * 0.99;
    l = layout(ctx, b, W, H, fs);
  }
  return l;
}
