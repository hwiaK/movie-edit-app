// Full-screen backgrounds drawn by the app itself: plain colours, colour blends and patterns (no picture files needed).
// A clip's `fill` is 'none' (an empty screen), '#rrggbb', 'grad:#a,#b[,#c]' or 'pat:<id>'.

type Ctx = OffscreenCanvasRenderingContext2D;
export const EMPTY = 'none';

export const FILL_COLORS: [string, string][] = [
  ['#000000', '검정'], ['#ffffff', '흰색'], ['#8e8e93', '회색'], ['#1e1b2e', '짙은 남색'], ['#f5efe6', '아이보리'],
  ['#ff6b6b', '빨강'], ['#ff922b', '주황'], ['#ffd43b', '노랑'], ['#69db7c', '초록'], ['#38d9a9', '민트'],
  ['#4dabf7', '파랑'], ['#1c4fd8', '진파랑'], ['#9775fa', '보라'], ['#ffa8c5', '분홍'], ['#a2845e', '갈색'],
];

export const FILL_GRADIENTS: [string, string][] = [
  ['grad:#ff9a8b,#ff6a88', '산호'], ['grad:#a18cd1,#fbc2eb', '라벤더'], ['grad:#84fab0,#8fd3f4', '바다 민트'],
  ['grad:#f6d365,#fda085', '노을'], ['grad:#30cfd0,#330867', '깊은 바다'], ['grad:#232526,#414345', '진회색'],
  ['grad:#ffecd2,#fcb69f', '복숭아'], ['grad:#0f2027,#203a43,#2c5364', '밤'], ['grad:#ff5f6d,#ffc371,#fff1c1', '아침 해'],
];

const RAD = Math.PI * 2;
/** the same "random" number for the same place every time, so preview and export match */
const rnd = (i: number) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const base = (c: Ctx, W: number, H: number, color: string) => { c.fillStyle = color; c.fillRect(0, 0, W, H); };
/** lines every `step`, laid out from the middle so both edges look alike */
function lines(c: Ctx, W: number, H: number, step: number, color: string, w: number, dirs: 'h' | 'v' | 'hv') {
  c.fillStyle = color;
  if (dirs !== 'h') for (let x = (W / 2) % step; x < W; x += step) c.fillRect(x - w / 2, 0, w, H);
  if (dirs !== 'v') for (let y = (H / 2) % step; y < H; y += step) c.fillRect(0, y - w / 2, W, w);
}

interface Pattern { id: string; name: string; draw: (c: Ctx, W: number, H: number, u: number) => void }
/** u = 1/1080 of the short side */
const PATTERNS: Pattern[] = [
  { id: 'grid', name: '모눈종이', draw: (c, W, H, u) => { base(c, W, H, '#fbfaf5'); lines(c, W, H, 60 * u, '#d5e0ec', 2.5 * u, 'hv'); } },
  { id: 'note', name: '줄 공책', draw: (c, W, H, u) => { base(c, W, H, '#fffdf4'); lines(c, W, H, 84 * u, '#bcd4ea', 3 * u, 'h'); c.fillStyle = '#f2a0a0'; c.fillRect(110 * u, 0, 4 * u, H); } },
  { id: 'board', name: '칠판', draw: (c, W, H, u) => {
    base(c, W, H, '#2c4a3e');
    for (let i = 0; i < 26; i++) {
      const x = rnd(i) * W, y = rnd(i + 50) * H, r = (160 + rnd(i + 90) * 260) * u;
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(255,255,255,.05)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
    }
  } },
  { id: 'blueprint', name: '설계도', draw: (c, W, H, u) => { base(c, W, H, '#14478a'); lines(c, W, H, 40 * u, 'rgba(255,255,255,.1)', 2 * u, 'hv'); lines(c, W, H, 200 * u, 'rgba(255,255,255,.25)', 3 * u, 'hv'); } },
  { id: 'dots', name: '물방울', draw: (c, W, H, u) => {
    base(c, W, H, '#ffe3ec'); c.fillStyle = '#ff9fbd';
    const s = 110 * u;
    for (let r = 0, y = s / 2; y < H + s; y += s / 2, r++) for (let x = r % 2 ? s / 2 : 0; x < W + s; x += s) { c.beginPath(); c.arc(x, y, 16 * u, 0, RAD); c.fill(); }
  } },
  { id: 'check', name: '체크', draw: (c, W, H, u) => {
    base(c, W, H, '#ffffff'); c.fillStyle = 'rgba(92,164,235,.35)';
    const s = 90 * u;
    for (let x = 0; x < W; x += s * 2) c.fillRect(x, 0, s, H);
    for (let y = 0; y < H; y += s * 2) c.fillRect(0, y, W, s);
  } },
  { id: 'stripe', name: '사선 줄무늬', draw: (c, W, H, u) => {
    base(c, W, H, '#ffe066'); c.fillStyle = '#ffd43b';
    const s = 80 * u;
    for (let x = -H; x < W; x += s * 2) { c.beginPath(); c.moveTo(x, H); c.lineTo(x + s, H); c.lineTo(x + s + H, 0); c.lineTo(x + H, 0); c.fill(); }
  } },
  { id: 'rays', name: '햇살', draw: (c, W, H) => {
    base(c, W, H, '#ff8787'); c.fillStyle = '#ffa8a8';
    const n = 16, R = Math.hypot(W, H);
    for (let i = 0; i < n; i++) { c.beginPath(); c.moveTo(W / 2, H / 2); c.arc(W / 2, H / 2, R, (i / n) * RAD, ((i + 0.5) / n) * RAD); c.fill(); }
  } },
  { id: 'stars', name: '별밤', draw: (c, W, H, u) => {
    const g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#0b1033'); g.addColorStop(1, '#3b2a6b');
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    for (let i = 0; i < 170; i++) {
      c.fillStyle = `rgba(255,255,255,${(0.35 + rnd(i + 700) * 0.65).toFixed(2)})`;
      c.beginPath(); c.arc(rnd(i) * W, rnd(i + 300) * H, (1.2 + rnd(i + 500) ** 4 * 5) * u, 0, RAD); c.fill();
    }
  } },
];
export const FILL_PATTERNS: [string, string][] = PATTERNS.map((p) => ['pat:' + p.id, p.name]);

const HEX = /^#[0-9a-f]{6}$/i;
export const isColor = (fill: string | undefined): fill is string => !!fill && HEX.test(fill);

const cache = new Map<string, OffscreenCanvas>();
/** the background as a picture of W x H, or null for an empty screen (also for a value we don't know). `zoom` = pattern size */
export function fillPicture(fill: string, W: number, H: number, zoom = 1): { img: OffscreenCanvas; w: number; h: number } | null {
  const key = `${fill}|${W}x${H}x${zoom}`;
  let cv = cache.get(key);
  if (!cv) {
    const pat = fill.startsWith('pat:') ? PATTERNS.find((p) => p.id === fill.slice(4)) : undefined;
    const colors = fill.startsWith('grad:') ? fill.slice(5).split(',') : [];
    const blend = colors.length > 1 && colors.every((c) => HEX.test(c));
    if (!pat && !blend && !isColor(fill)) return null;
    cv = new OffscreenCanvas(W, H);
    const c = cv.getContext('2d')!;
    if (pat) pat.draw(c, W, H, (zoom * Math.min(W, H)) / 1080);
    else if (blend) {
      const g = c.createLinearGradient(0, 0, W, H);
      colors.forEach((x, i) => g.addColorStop(i / (colors.length - 1), x));
      c.fillStyle = g;
      c.fillRect(0, 0, W, H);
    } else base(c, W, H, fill);
    // a colour dragged in the colour window makes many: keep only the last few (each is a full frame)
    while (cache.size >= 6) cache.delete(cache.keys().next().value!);
    cache.set(key, cv);
  }
  return { img: cv, w: W, h: H };
}

const thumbs = new Map<string, string>();
/** the same picture for a CSS background (tiles in the panels, clips in the timeline) */
export function fillCss(fill: string): string | undefined {
  if (isColor(fill)) return `linear-gradient(${fill}, ${fill})`;
  let url = thumbs.get(fill);
  if (url === undefined) {
    const d = fillPicture(fill, 320, 180, 3); // patterns drawn larger, or they can't be made out
    url = '';
    if (d) {
      const c = document.createElement('canvas');
      c.width = 160; c.height = 90;
      c.getContext('2d')!.drawImage(d.img, 0, 0, 160, 90);
      url = `url(${c.toDataURL()})`;
    }
    thumbs.set(fill, url);
  }
  return url || undefined;
}

export function fillName(fill: string): string {
  if (fill === EMPTY) return '빈 화면';
  return [...FILL_COLORS, ...FILL_GRADIENTS, ...FILL_PATTERNS].find(([v]) => v === fill.toLowerCase())?.[1] ?? '색 배경';
}
