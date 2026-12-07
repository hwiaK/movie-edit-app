// Original sticker artwork for Movie Edit App (hand-written SVG, free to use).
const svg = (body: string, vb = '0 0 200 200') =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" width="400" height="${vb === '0 0 200 200' ? 400 : 200}">${body}</svg>`;

export interface StickerDef {
  id: string;
  name: string;
  group: string;
  svg: string;
}

const star = (cx: number, cy: number, r: number, fill: string, stroke = '#2b2140') => {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const rr = i % 2 ? r * 0.45 : r;
    const a = (Math.PI / 5) * i - Math.PI / 2;
    pts.push(`${(cx + rr * Math.cos(a)).toFixed(1)},${(cy + rr * Math.sin(a)).toFixed(1)}`);
  }
  return `<polygon points="${pts.join(' ')}" fill="${fill}" stroke="${stroke}" stroke-width="6" stroke-linejoin="round"/>`;
};

const heart = (fill: string) =>
  `<path d="M100 172 C40 128 18 98 22 68 C26 40 52 26 74 30 C88 32 96 42 100 52 C104 42 112 32 126 30 C148 26 174 40 178 68 C182 98 160 128 100 172Z" fill="${fill}" stroke="#2b2140" stroke-width="7" stroke-linejoin="round"/><path d="M52 62 C56 50 66 46 74 48" stroke="#fff" stroke-width="8" stroke-linecap="round" fill="none" opacity=".8"/>`;

const label = (text: string, bg: string, fg = '#fff', rot = -6) =>
  svg(
    `<g transform="rotate(${rot} 200 100)"><rect x="24" y="40" width="352" height="120" rx="34" fill="${bg}" stroke="#2b2140" stroke-width="8"/><text x="200" y="124" text-anchor="middle" font-family="Arial Black, Impact, sans-serif" font-weight="900" font-size="72" fill="${fg}">${text}</text></g>`,
    '0 0 400 200',
  );

const bubble = (text: string, bg: string) =>
  svg(
    `<path d="M40 30 H360 Q380 30 380 50 V130 Q380 150 360 150 H140 L90 188 L100 150 H40 Q20 150 20 130 V50 Q20 30 40 30Z" fill="${bg}" stroke="#2b2140" stroke-width="8" stroke-linejoin="round"/><text x="200" y="112" text-anchor="middle" font-family="Pretendard, 'Malgun Gothic', 'Apple SD Gothic Neo', sans-serif" font-weight="800" font-size="58" fill="#2b2140">${text}</text>`,
    '0 0 400 200',
  );

const face = (bg: string, mouth: string, eyes = 'dots') => {
  const e =
    eyes === 'hearts'
      ? `<path d="M62 78 c-10-12 8-22 12-10 c4-12 22-2 12 10 l-12 12z" fill="#ff3d6e"/><path d="M114 78 c-10-12 8-22 12-10 c4-12 22-2 12 10 l-12 12z" fill="#ff3d6e"/>`
      : eyes === 'happy'
        ? `<path d="M60 86 q14-16 28 0" stroke="#2b2140" stroke-width="8" fill="none" stroke-linecap="round"/><path d="M112 86 q14-16 28 0" stroke="#2b2140" stroke-width="8" fill="none" stroke-linecap="round"/>`
        : `<circle cx="74" cy="82" r="10" fill="#2b2140"/><circle cx="126" cy="82" r="10" fill="#2b2140"/>`;
  return svg(
    `<circle cx="100" cy="100" r="82" fill="${bg}" stroke="#2b2140" stroke-width="8"/><circle cx="52" cy="112" r="12" fill="#ff8fa3" opacity=".6"/><circle cx="148" cy="112" r="12" fill="#ff8fa3" opacity=".6"/>${e}${mouth}`,
  );
};

export const STICKERS: StickerDef[] = [
  { id: 'star-gold', name: '별', group: '모양', svg: svg(star(100, 104, 86, '#ffd43b')) },
  { id: 'stars-trio', name: '반짝 별', group: '모양', svg: svg(star(70, 120, 56, '#ffe066') + star(150, 60, 36, '#ff9ecb') + star(158, 150, 24, '#8ce99a')) },
  { id: 'heart-red', name: '하트', group: '모양', svg: svg(heart('#ff4d6d')) },
  { id: 'heart-pink', name: '분홍 하트', group: '모양', svg: svg(heart('#ff9ecb')) },
  {
    id: 'sparkle', name: '반짝', group: '모양',
    svg: svg(`<path d="M100 10 C108 70 130 92 190 100 C130 108 108 130 100 190 C92 130 70 108 10 100 C70 92 92 70 100 10Z" fill="#fff6bf" stroke="#2b2140" stroke-width="6" stroke-linejoin="round"/><path d="M160 20 C163 38 170 44 186 46 C170 49 163 56 160 72 C157 56 150 49 134 46 C150 44 157 38 160 20Z" fill="#a5d8ff" stroke="#2b2140" stroke-width="4"/>`),
  },
  {
    id: 'burst', name: '팡!', group: '모양',
    svg: svg(`<polygon points="100,8 118,62 172,30 142,82 196,100 142,118 172,170 118,138 100,192 82,138 28,170 58,118 4,100 58,82 28,30 82,62" fill="#ff922b" stroke="#2b2140" stroke-width="6" stroke-linejoin="round"/><text x="100" y="118" text-anchor="middle" font-family="Arial Black, Impact, sans-serif" font-size="46" font-weight="900" fill="#fff">WOW</text>`),
  },
  {
    id: 'arrow-right', name: '화살표', group: '모양',
    svg: svg(`<path d="M20 80 H120 V40 L186 100 L120 160 V120 H20Z" fill="#4dabf7" stroke="#2b2140" stroke-width="8" stroke-linejoin="round"/>`),
  },
  {
    id: 'arrow-curve', name: '휘어진 화살표', group: '모양',
    svg: svg(`<path d="M30 160 C40 80 100 50 150 60" stroke="#2b2140" stroke-width="22" fill="none" stroke-linecap="round"/><path d="M30 160 C40 80 100 50 150 60" stroke="#ff6b6b" stroke-width="12" fill="none" stroke-linecap="round"/><path d="M134 30 L184 62 L130 92Z" fill="#ff6b6b" stroke="#2b2140" stroke-width="6" stroke-linejoin="round"/>`),
  },
  {
    id: 'circle-mark', name: '동그라미 강조', group: '모양',
    svg: svg(`<ellipse cx="100" cy="100" rx="84" ry="62" fill="none" stroke="#ff3b3b" stroke-width="10" transform="rotate(-8 100 100)"/><path d="M30 80 C40 40 150 30 176 76" stroke="#ff3b3b" stroke-width="8" fill="none" stroke-linecap="round"/>`),
  },
  { id: 'face-smile', name: '웃음', group: '얼굴', svg: face('#ffd43b', `<path d="M64 120 q36 36 72 0" stroke="#2b2140" stroke-width="8" fill="none" stroke-linecap="round"/>`) },
  { id: 'face-love', name: '반함', group: '얼굴', svg: face('#ffc9de', `<path d="M70 124 q30 26 60 0" stroke="#2b2140" stroke-width="8" fill="#fff" stroke-linecap="round"/>`, 'hearts') },
  { id: 'face-lol', name: '빵터짐', group: '얼굴', svg: face('#ffe066', `<path d="M58 112 H142 Q138 160 100 160 Q62 160 58 112Z" fill="#2b2140"/><path d="M78 140 Q100 128 122 140 Q112 156 100 156 Q88 156 78 140Z" fill="#ff6b81"/>`, 'happy') },
  { id: 'face-wow', name: '놀람', group: '얼굴', svg: face('#a5d8ff', `<ellipse cx="100" cy="134" rx="16" ry="20" fill="#2b2140"/>`) },
  { id: 'face-cool', name: '쿨', group: '얼굴', svg: svg(`<circle cx="100" cy="100" r="82" fill="#b2f2bb" stroke="#2b2140" stroke-width="8"/><path d="M40 72 H160 V84 Q156 110 128 108 Q108 106 104 84 H96 Q92 106 72 108 Q44 110 40 84Z" fill="#2b2140"/><path d="M76 132 q26 12 48 -6" stroke="#2b2140" stroke-width="8" fill="none" stroke-linecap="round"/>`) },
  { id: 'bubble-hi', name: '안녕!', group: '말풍선', svg: bubble('안녕!', '#ffffff') },
  { id: 'bubble-omg', name: '대박', group: '말풍선', svg: bubble('대박', '#fff3bf') },
  { id: 'bubble-yum', name: '맛있다', group: '말풍선', svg: bubble('맛있다', '#ffe3e3') },
  { id: 'bubble-q', name: '???', group: '말풍선', svg: bubble('???', '#d0ebff') },
  { id: 'label-new', name: 'NEW', group: '라벨', svg: label('NEW', '#ff4d6d') },
  { id: 'label-sale', name: 'SALE', group: '라벨', svg: label('SALE', '#fab005', '#2b2140', 5) },
  { id: 'label-best', name: 'BEST', group: '라벨', svg: label('BEST', '#7048e8') },
  { id: 'label-hot', name: 'HOT', group: '라벨', svg: label('HOT', '#fd7e14') },
  { id: 'label-subscribe', name: '구독', group: '라벨', svg: label('구독 ♥', '#e03131', '#fff', 0) },
  { id: 'label-like', name: '좋아요', group: '라벨', svg: label('좋아요 👍', '#1c7ed6', '#fff', 0) },
  {
    id: 'cake', name: '케이크', group: '기념일',
    svg: svg(`<rect x="36" y="96" width="128" height="78" rx="12" fill="#ffd8a8" stroke="#2b2140" stroke-width="7"/><path d="M36 118 q16 14 32 0 q16 14 32 0 q16 14 32 0 q16 14 32 0" fill="none" stroke="#ff8fa3" stroke-width="10"/><rect x="92" y="56" width="16" height="40" rx="4" fill="#74c0fc" stroke="#2b2140" stroke-width="5"/><path d="M100 22 q14 18 0 30 q-14 -12 0 -30Z" fill="#ffd43b" stroke="#2b2140" stroke-width="4"/>`),
  },
  {
    id: 'balloon', name: '풍선', group: '기념일',
    svg: svg(`<path d="M100 140 Q96 170 110 196" stroke="#2b2140" stroke-width="4" fill="none"/><ellipse cx="100" cy="78" rx="56" ry="66" fill="#ff6b6b" stroke="#2b2140" stroke-width="7"/><path d="M92 142 L108 142 L100 132Z" fill="#ff6b6b" stroke="#2b2140" stroke-width="5"/><ellipse cx="78" cy="52" rx="10" ry="18" fill="#fff" opacity=".7"/>`),
  },
  {
    id: 'pin', name: '위치 핀', group: '여행',
    svg: svg(`<path d="M100 190 C60 130 36 104 36 72 A64 64 0 0 1 164 72 C164 104 140 130 100 190Z" fill="#ff6b6b" stroke="#2b2140" stroke-width="8" stroke-linejoin="round"/><circle cx="100" cy="72" r="24" fill="#fff" stroke="#2b2140" stroke-width="6"/>`),
  },
  {
    id: 'plane', name: '비행기', group: '여행',
    svg: svg(`<path d="M20 112 L180 40 Q196 36 188 52 L110 176 L92 124 Z" fill="#e7f5ff" stroke="#2b2140" stroke-width="7" stroke-linejoin="round"/><path d="M92 124 L180 44" stroke="#2b2140" stroke-width="6"/><path d="M20 112 L92 124" stroke="#2b2140" stroke-width="6"/>`),
  },
  {
    id: 'sun', name: '해', group: '여행',
    svg: svg(`<g stroke="#2b2140" stroke-width="6" stroke-linecap="round">${Array.from({ length: 12 }, (_, i) => {
      const a = (i * Math.PI) / 6;
      return `<line x1="${100 + 62 * Math.cos(a)}" y1="${100 + 62 * Math.sin(a)}" x2="${100 + 88 * Math.cos(a)}" y2="${100 + 88 * Math.sin(a)}"/>`;
    }).join('')}</g><circle cx="100" cy="100" r="48" fill="#ffd43b" stroke="#2b2140" stroke-width="7"/>`),
  },
  {
    id: 'camera', name: '카메라', group: '여행',
    svg: svg(`<rect x="20" y="58" width="160" height="112" rx="20" fill="#ced4da" stroke="#2b2140" stroke-width="7"/><path d="M66 58 L80 34 H120 L134 58Z" fill="#adb5bd" stroke="#2b2140" stroke-width="6" stroke-linejoin="round"/><circle cx="100" cy="114" r="36" fill="#343a40" stroke="#2b2140" stroke-width="6"/><circle cx="100" cy="114" r="18" fill="#74c0fc"/><circle cx="156" cy="80" r="7" fill="#ff6b6b"/>`),
  },
  {
    id: 'paw', name: '발바닥', group: '동물',
    svg: svg(`<ellipse cx="100" cy="132" rx="46" ry="38" fill="#ffa8a8" stroke="#2b2140" stroke-width="7"/><ellipse cx="48" cy="84" rx="18" ry="24" fill="#ffa8a8" stroke="#2b2140" stroke-width="6"/><ellipse cx="80" cy="54" rx="18" ry="24" fill="#ffa8a8" stroke="#2b2140" stroke-width="6"/><ellipse cx="120" cy="54" rx="18" ry="24" fill="#ffa8a8" stroke="#2b2140" stroke-width="6"/><ellipse cx="152" cy="84" rx="18" ry="24" fill="#ffa8a8" stroke="#2b2140" stroke-width="6"/>`),
  },
  {
    id: 'dumbbell', name: '아령', group: '운동',
    svg: svg(`<rect x="60" y="88" width="80" height="24" rx="8" fill="#868e96" stroke="#2b2140" stroke-width="6"/><rect x="22" y="56" width="40" height="88" rx="10" fill="#495057" stroke="#2b2140" stroke-width="6"/><rect x="138" y="56" width="40" height="88" rx="10" fill="#495057" stroke="#2b2140" stroke-width="6"/>`),
  },
  {
    id: 'fire', name: '불꽃', group: '운동',
    svg: svg(`<path d="M100 192 C50 192 30 152 42 116 C52 86 80 76 76 34 C112 54 124 84 118 108 C130 98 136 86 134 70 C166 98 172 140 152 166 C140 184 122 192 100 192Z" fill="#ff922b" stroke="#2b2140" stroke-width="7" stroke-linejoin="round"/><path d="M100 184 C78 184 68 166 74 148 C80 132 96 128 96 108 C114 122 124 140 118 160 C126 156 130 148 130 140 C140 158 132 184 100 184Z" fill="#ffd43b"/>`),
  },
];

export const STICKER_GROUPS = Array.from(new Set(STICKERS.map((s) => s.group)));

export const EMOJIS = ['😀', '😂', '🥹', '😍', '😎', '🤔', '😮', '😭', '😡', '👍', '👏', '🙏', '💪', '🔥', '✨', '🎉', '❤️', '💯', '⭐', '🌈', '☀️', '🌸', '🍕', '☕', '🎂', '🎁', '🐶', '🐱', '✈️', '📍', '📸', '🎵'];

const urlCache = new Map<string, string>();
export function stickerUrl(id: string) {
  let u = urlCache.get(id);
  if (!u) {
    const def = STICKERS.find((s) => s.id === id);
    if (!def) return '';
    u = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(def.svg);
    urlCache.set(id, u);
  }
  return u;
}
